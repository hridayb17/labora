// Phase 4 tests (jsdom) — run with:
//   node --test tests/phase4.test.js
// Covers the Phase 4 contract:
//   * pH meter: two-point calibration maths (slope/offset vs the ideal
//     Nernst slope), temperature compensation, sample measurement and
//     reading stability; measuring without calibrating is refused
//   * analytical balance: tare, weighing by difference, 0.1 mg
//     precision, overload and open-door instability
//   * distillation: defined ethanol/water model, heat control, fraction
//     composition by temperature band
//   * chromatography: defined Rf values, polarity order, spot
//     visualisation and Rf measurement
//   * Lab Builder: save/duplicate/reopen round-trip, conceptual-only
//     equipment refused as simulated, defined samples only
//   * new departments (Environmental Science, Food Science) in the
//     instrument library and Lab Concepts filters
//   * no invented data: every registry entry carries a model type and
//     stated assumptions; conceptual entries have no operations
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeWindow(extraHtml) {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="instrument-list"></div><div id="instrument-stage"></div>' +
    '<div id="builder"></div><div id="concepts"></div>' +
    (extraHtml || '') +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show() {}, makeDraggable() {}, dropZone() {},
  };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'registry.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'instruments.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'concepts.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'builder.js'), 'utf8'), window);
  return window;
}

function stage(window) { return window.document.querySelector('#instrument-stage'); }
function stageText(window) { return stage(window).textContent; }
function click(window, sel) {
  const el = window.document.querySelector(sel);
  assert.ok(el, 'missing element: ' + sel);
  el.click();
  return el;
}
function setInput(window, sel, value) {
  const el = window.document.querySelector(sel);
  assert.ok(el, 'missing input: ' + sel);
  el.value = String(value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  return el;
}
function setRange(window, sel, value) {
  const el = window.document.querySelector(sel);
  assert.ok(el, 'missing range: ' + sel);
  el.value = String(value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  return el;
}

/* ================= pH meter ================= */

test('pH model: ideal Nernst slope, electrode voltage and two-point calibration', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.ok(Math.abs(M.idealSlopeAtTemp(25) - 59.16) < 1e-9, 'ideal slope at 25 C is 59.16');
  assert.ok(Math.abs(M.idealSlopeAtTemp(35) - 61.14) < 0.01, 'slope at 35 C should be ~61.14, got ' + M.idealSlopeAtTemp(35));
  assert.ok(M.idealSlopeAtTemp(15) < M.idealSlopeAtTemp(25), 'slope grows with temperature');
  // Defined electrode: offset +8 mV, true slope 57.5 mV/pH at 25 C.
  assert.equal(M.electrodeVoltage(7, 25), 8);
  assert.ok(Math.abs(M.electrodeVoltage(4, 25) - 180.5) < 1e-9, 'V at pH 4 should be 180.5 mV');
  assert.ok(Math.abs(M.electrodeVoltage(10, 25) - (-164.5)) < 1e-9, 'V at pH 10 should be -164.5 mV');
  // Two-point calibration from the pH 7 and pH 4 buffers recovers it.
  const cal = M.phCalibrate({ ph: 7, mv: 8 }, { ph: 4, mv: 180.5 }, 25);
  assert.ok(Math.abs(cal.slope - 57.5) < 1e-9, 'calibrated slope should be 57.5, got ' + cal.slope);
  assert.ok(Math.abs(cal.offset - 8) < 1e-9, 'calibrated offset should be 8 mV');
  assert.ok(Math.abs(cal.slopePct - 97.19) < 0.05, 'slope should be ~97.2% of ideal, got ' + cal.slopePct);
  assert.equal(M.phSlopeVerdict(cal.slopePct), 'good');
  assert.equal(M.phSlopeVerdict(92), 'ageing');
  assert.equal(M.phSlopeVerdict(85), 'replace');
  // Reading a sample back through the calibration recovers its true pH.
  const vVinegar = M.electrodeVoltage(2.40, 25);
  assert.ok(Math.abs(M.phFromVoltage(vVinegar, cal) - 2.40) < 1e-9, 'vinegar should read 2.40');
});

test('pH UI: calibrate with two buffers, measure a sample, wait for stability', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('phmeter');
  assert.ok(stageText(window).includes('Fully interactive'), 'pH meter must show its model type');
  assert.ok(stageText(window).includes('Assumptions'), 'pH meter must show assumptions');
  assert.ok(stageText(window).includes('59.16'), 'ideal Nernst slope must be shown');
  // Measuring without calibrating is refused.
  click(window, '.act-measure');
  assert.ok(document.querySelector('.ph-fb').textContent.includes('Calibrate first'), 'must refuse an uncalibrated reading');
  // Calibrate: pH 7 then pH 4.
  click(window, '[data-buffer="7"]');
  click(window, '[data-buffer="4"]');
  const cal = document.querySelector('.cal-out').textContent;
  assert.ok(cal.includes('57.50'), 'calibrated slope should be 57.50 mV/pH, got: ' + cal);
  assert.ok(cal.includes('8.0 mV') || cal.includes('8.00'), 'calibrated offset should be 8 mV, got: ' + cal);
  assert.ok(cal.includes('good'), 'electrode at 97% of ideal should be good');
  // Measure vinegar (defined pH 2.40): first reading is still settling.
  click(window, '[data-sample="vinegar"]');
  click(window, '.act-measure');
  assert.ok(stageText(window).includes('stabilising'), 'reading must start unsettled');
  // Wait three times: drift 0.06 -> 0.03 -> 0.015 -> 0.0075 (< 0.01, stable).
  click(window, '.act-wait');
  click(window, '.act-wait');
  click(window, '.act-wait');
  assert.ok(document.querySelector('.ph-fb').textContent.includes('stable'), 'third wait should stabilise the reading');
  assert.ok(stageText(window).includes('2.40'), 'stable vinegar reading should be 2.40, got: ' + stageText(window).slice(0, 500));
  // Changing temperature invalidates the calibration.
  setRange(window, '.in-temp', 30);
  assert.ok(document.querySelector('.cal-out').textContent.includes('No buffers measured yet'), 'temperature change must clear the calibration');
  assert.ok(document.querySelector('.ph-fb').textContent.includes('Calibrate again'), 'temperature change must say so');
});

test('pH UI: single-point calibration warns that the slope is assumed ideal', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('phmeter');
  click(window, '[data-buffer="7"]');
  click(window, '.act-measure');
  assert.ok(document.querySelector('.ph-fb').textContent.includes('Only one buffer'), 'single-point calibration must warn');
  assert.ok(stageText(window).includes('Measured pH'), 'a single-point reading is still shown, labelled as assumed');
});

/* ================= Analytical balance ================= */

test('balance model: tare, weighing by difference, overload, door-open', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.equal(M.BALANCE_CAPACITY_G, 220);
  assert.equal(M.BALANCE_READABILITY_G, 0.0001);
  assert.equal(M.balanceNet(14.8456, 12.3456), 2.5);
  assert.equal(M.balanceByDifference(14.8456, 12.3456), 2.5);
  assert.equal(M.balanceByDifference(50.1234, 45.6789), 4.4445);
  assert.equal(M.balanceState(220.0001, false), 'overload');
  assert.equal(M.balanceState(220, false), 'stable');
  assert.equal(M.balanceState(10, true), 'unstable');
  assert.equal(M.balanceState(10, false), 'stable');
  // Defined items have the stated masses.
  assert.equal(M.BALANCE_ITEMS.boat.mass, 12.3456);
  assert.equal(M.BALANCE_ITEMS.nacl.mass, 2.5);
});

test('balance UI: tare, open door warns, weighing by difference works', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('balance');
  assert.ok(stageText(window).includes('Fully interactive'));
  assert.ok(stageText(window).includes('220.0000 g'), 'capacity must be stated');
  // Put the boat on the pan and tare it.
  click(window, '[data-item="boat"]');
  assert.ok(stageText(window).includes('12.3456 g'), 'boat mass must show');
  click(window, '.act-tare');
  assert.ok(stageText(window).includes('0.0000 g'), 'tared display should read 0.0000 g');
  // Add the NaCl sample: display is the sample only.
  click(window, '[data-item="nacl"]');
  assert.ok(stageText(window).includes('2.5000 g'), 'tared sample should read 2.5000 g');
  // Open the door: no precise mass is shown.
  click(window, '.act-door');
  assert.ok(stageText(window).includes('unstable'), 'open door must warn');
  assert.ok(stageText(window).includes('— unstable —'), 'open door must hide the precise mass');
  click(window, '.act-door'); // close again
  // Weighing by difference: boat + sample, then transfer the sample out.
  click(window, '.act-zero'); // clear the tare so gross is shown
  click(window, '.act-diff-a');
  assert.ok(document.querySelector('.bal-fb').textContent.includes('14.8456'), 'container + sample should record 14.8456 g');
  click(window, '.act-diff-b');
  assert.ok(document.querySelector('.bal-fb').textContent.includes('2.5000'), 'sample by difference should be 2.5000 g, got: ' + document.querySelector('.bal-fb').textContent);
});

/* ================= Distillation ================= */

test('distillation model: head temperature, fractions by band, azeotrope excluded', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.equal(M.DISTILL_MIXTURE_ML, 100);
  assert.equal(M.DISTILL_ETHANOL_ML, 50);
  assert.equal(M.DISTILL_BP_ETHANOL, 78.4);
  assert.equal(M.DISTILL_BP_WATER, 100);
  assert.equal(M.distillHeadTemp(0), 20);
  assert.equal(M.distillHeadTemp(100), 100);
  assert.equal(M.distillFraction(70), null, 'below 78.4 C nothing distils');
  assert.equal(M.distillFraction(78.4).ethanolPct, 90, '78.4-85 C fraction is ethanol-rich');
  assert.equal(M.distillFraction(84.9).ethanolPct, 90);
  assert.equal(M.distillFraction(85).ethanolPct, 50, '85-95 C fraction is mixed');
  assert.equal(M.distillFraction(94.9).ethanolPct, 50);
  assert.equal(M.distillFraction(95).ethanolPct, 5, '95-100 C fraction is water-rich');
  assert.equal(M.distillFraction(100).ethanolPct, 5);
  // No fraction ever claims pure ethanol: the azeotrope is not modelled.
  for (const t of [78.4, 80, 85, 90, 95, 100]) {
    assert.ok(M.distillFraction(t).ethanolPct < 100, 'no fraction may claim pure ethanol');
  }
});

test('distillation UI: heat, collect fractions, totals track the pot', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('distillation');
  assert.ok(stageText(window).includes('Simplified'), 'distillation must show its simplified model type');
  assert.ok(stageText(window).includes('azeotrope'), 'the azeotrope limit must be stated in the panel');
  // Cold still: nothing distils.
  click(window, '.act-collect');
  assert.ok(document.querySelector('.dist-fb').textContent.includes('Nothing distils yet'), 'cold still must collect nothing');
  // Heat to ~79.5 C (70% power): ethanol-rich fraction.
  setRange(window, '.in-power', 70);
  assert.ok(stageText(window).includes('79.5'), '70% power should give a 79.5 C still head');
  click(window, '.act-collect');
  assert.ok(document.querySelector('.dist-fb').textContent.includes('4.50 mL ethanol'), '5 mL at 90% ethanol is 4.50 mL ethanol');
  assert.ok(stageText(window).includes('95.0 mL'), 'pot should have 95.0 mL left');
  // Heat to 100 C: water-rich fraction.
  setRange(window, '.in-power', 100);
  click(window, '.act-collect');
  assert.ok(document.querySelector('.dist-fb').textContent.includes('0.25 mL ethanol'), '5 mL at 5% ethanol is 0.25 mL ethanol');
  assert.ok(stageText(window).includes('Fraction 2'), 'second fraction must be listed');
});

/* ================= Chromatography ================= */

test('chromatography model: defined Rf values, polarity order, spot distances', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  const byId = {};
  M.CHROM_COMPOUNDS.forEach((c) => { byId[c.id] = c; });
  assert.equal(byId.caffeine.rf, 0.25);
  assert.equal(byId.acetaminophen.rf, 0.35);
  assert.equal(byId.aspirin.rf, 0.55);
  assert.equal(byId.ibuprofen.rf, 0.75);
  // Polarity order: most polar travels least far on silica.
  assert.ok(byId.caffeine.rf < byId.acetaminophen.rf, 'caffeine is more polar than acetaminophen');
  assert.ok(byId.acetaminophen.rf < byId.aspirin.rf);
  assert.ok(byId.aspirin.rf < byId.ibuprofen.rf, 'ibuprofen is least polar');
  assert.equal(M.chromSpotDistance(0.25, 8), 2);
  assert.equal(M.chromSpotDistance(0.75, 8), 6);
  assert.equal(M.chromRf(2, 8), 0.25);
  assert.equal(M.chromRf(6, 8), 0.75);
  assert.equal(M.chromRf(3, 0), null, 'no solvent front means no Rf');
});

test('chromatography UI: plate spots, click to measure Rf, manual Rf', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('chrom');
  assert.ok(stageText(window).includes('Fully interactive'));
  assert.ok(stageText(window).includes('Rf 0.25'), 'defined Rf values must be listed');
  assert.ok(document.querySelector('.chrom-plate svg'), 'plate must be drawn');
  assert.equal(document.querySelectorAll('[data-spot]').length, 4, 'four compound spots on the plate');
  // Click the caffeine spot: Rf 0.25 at an 8.0 cm front.
  document.querySelector('[data-spot="caffeine"]').dispatchEvent(new window.Event('click', { bubbles: true }));
  const fb = document.querySelector('.chrom-fb').textContent;
  assert.ok(fb.includes('Caffeine'), 'clicking the spot must name the compound');
  assert.ok(fb.includes('= 0.25'), 'caffeine Rf must measure 0.25, got: ' + fb);
  // Move the solvent front to 10 cm: spots move, Rf stays the same.
  setRange(window, '.in-front', 10);
  assert.ok(stageText(window).includes('2.50 cm'), 'caffeine spot at a 10 cm front is 2.50 cm');
  // Manual measurement: 3.2 cm spot on an 8.0 cm front is Rf 0.40.
  setRange(window, '.in-front', 8);
  setInput(window, '.in-spot', 3.2);
  click(window, '.act-rf');
  assert.ok(document.querySelector('.chrom-fb').textContent.includes('= 0.40'), 'manual Rf should be 0.40, got: ' + document.querySelector('.chrom-fb').textContent);
  // A spot past the front is impossible.
  setInput(window, '.in-spot', 9);
  click(window, '.act-rf');
  assert.ok(document.querySelector('.chrom-fb').textContent.includes('impossible'), 'Rf > 1 must be flagged');
});

/* ================= Registry & departments ================= */

test('registry: distillation + environmental/food entries, honest labels', () => {
  const window = makeWindow();
  const R = window.LaboraRegistry;
  assert.equal(R.INSTRUMENTS.length, 28, 'registry should hold 28 instruments');
  const dist = R.get('distillation');
  assert.equal(dist.modelType, 'simplified');
  assert.equal(dist.section, 'lab');
  assert.ok(dist.assumptions.includes('azeotrope'), 'distillation must state the azeotrope limit');
  assert.ok(dist.supportedOperations.length >= 3);
  // The three deepened instruments list their new operations.
  assert.ok(R.get('phmeter').supportedOperations.some((o) => /calibrat/i.test(o)));
  assert.ok(R.get('phmeter').supportedOperations.some((o) => /temperature/i.test(o)));
  assert.ok(R.get('balance').supportedOperations.some((o) => /difference/i.test(o)));
  assert.ok(R.get('balance').supportedOperations.some((o) => /overload/i.test(o)));
  assert.ok(R.get('chrom').supportedOperations.some((o) => /polarity/i.test(o)));
  // New conceptual entries: no operations, not simulated.
  for (const id of ['do-meter', 'turbidity-meter', 'refractometer', 'moisture-analyser']) {
    const rec = R.get(id);
    assert.ok(rec, id + ' must exist');
    assert.equal(rec.modelType, 'conceptual', id);
    assert.equal(rec.supportedOperations.length, 0, id + ' must have no operations');
    assert.equal(R.isSimulated(id), false, id + ' must not be simulated');
  }
  assert.equal(R.get('do-meter').discipline, 'environmental science');
  assert.equal(R.get('refractometer').discipline, 'food science');
  // Aliases resolve the new instruments by name.
  assert.equal(R.byName('distillation').id, 'distillation');
  assert.equal(R.byName('dissolved oxygen meter').id, 'do-meter');
  assert.equal(R.byName('refractometer').id, 'refractometer');
});

test('registry: no invented data — every entry has a model type and assumptions', () => {
  const window = makeWindow();
  for (const rec of window.LaboraRegistry.INSTRUMENTS) {
    assert.ok(['fully-interactive', 'simplified', 'conceptual'].includes(rec.modelType), rec.id + ' needs a model type');
    assert.ok(rec.assumptions && rec.assumptions.length > 10, rec.id + ' needs stated assumptions');
    assert.ok(rec.description && rec.description.length > 5, rec.id + ' needs a description');
    assert.ok(rec.discipline, rec.id + ' needs a discipline');
    if (rec.modelType === 'conceptual') {
      assert.equal(rec.supportedOperations.length, 0, rec.id + ': conceptual means no operations');
      assert.equal(rec.section, '', rec.id + ': conceptual means no section');
    } else {
      assert.ok(rec.supportedOperations.length > 0, rec.id + ': simulated means real operations');
    }
  }
});

test('library filters: Environmental Science and Food Science listed with 2 each', () => {
  const window = makeWindow();
  window.LaboraInstruments.render();
  const cats = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .map((b) => b.getAttribute('data-cat'));
  assert.ok(cats.includes('Environmental Science'), 'Environmental Science filter must exist');
  assert.ok(cats.includes('Food Science'), 'Food Science filter must exist');
  const envBtn = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .filter((b) => b.getAttribute('data-cat') === 'Environmental Science')[0];
  envBtn.click();
  const envCards = window.document.querySelectorAll('#instrument-list .ins-card');
  assert.equal(envCards.length, 2, 'Environmental Science shows the DO meter and turbidity meter');
  assert.ok(envCards[0].textContent.includes('Conceptual only'), 'environmental entries must be labelled conceptual');
  const foodBtn = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .filter((b) => b.getAttribute('data-cat') === 'Food Science')[0];
  foodBtn.click();
  assert.equal(window.document.querySelectorAll('#instrument-list .ins-card').length, 2, 'Food Science shows the refractometer and moisture analyser');
  // Conceptual instruments still get no launch button.
  assert.doesNotMatch(window.document.querySelector('#instrument-list').textContent, /Open →/);
});

/* ================= Lab Builder ================= */

function sampleLab() {
  return {
    id: 'customlab-test-1', name: 'Measuring pH and mass', description: 'Calibrate, weigh, measure.',
    department: 'Analytical Chemistry',
    equipment: ['phmeter', 'balance'],
    samples: { phmeter: 'vinegar', balance: 'nacl' },
    objectives: ['Calibrate a pH meter with two buffers'],
    checkpoints: [{ q: 'What pH does distilled water read?', a: '7.00' }],
    steps: [
      { instrumentId: 'phmeter', action: 'Measure the pH 7.00 buffer', expected: 'The meter reads about 7.00' },
      { instrumentId: 'balance', action: 'Weigh the NaCl sample by difference', expected: 'The sample is 2.5000 g' },
    ],
    createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z',
  };
}

test('builder: canAddEquipment refuses conceptual-only, allows simulated', () => {
  const window = makeWindow();
  const B = window.LaboraBuilder;
  assert.equal(B.canAddEquipment('phmeter'), true);
  assert.equal(B.canAddEquipment('distillation'), true);
  assert.equal(B.canAddEquipment('gram-stain'), true, 'simplified Play Lab equipment is simulated');
  assert.equal(B.canAddEquipment('hplc'), false);
  assert.equal(B.canAddEquipment('do-meter'), false);
  assert.equal(B.canAddEquipment('refractometer'), false);
  assert.equal(B.canAddEquipment('moisture-analyser'), false);
  assert.equal(B.canAddEquipment('not-a-real-instrument'), false);
  const choices = B.equipmentChoices();
  assert.ok(choices.simulated.length >= 16, 'simulated list must include all real instruments');
  assert.ok(choices.conceptual.length >= 12, 'conceptual list must include all explanation-only instruments');
  assert.ok(choices.simulated.every((r) => r.modelType !== 'conceptual'));
  assert.ok(choices.conceptual.every((r) => r.modelType === 'conceptual'));
});

test('builder: samples come only from the defined list per instrument', () => {
  const window = makeWindow();
  const B = window.LaboraBuilder;
  assert.ok(B.samplesFor('phmeter').some((s) => s.id === 'vinegar'));
  assert.ok(B.samplesFor('chrom').some((s) => s.id === 'aspirin'));
  assert.ok(B.samplesFor('distillation').some((s) => s.id === 'ethanol-water'));
  assert.equal(JSON.stringify(B.samplesFor('hplc')), JSON.stringify([]), 'conceptual instruments have no defined samples');
  assert.equal(JSON.stringify(B.samplesFor('nope')), JSON.stringify([]));
  assert.ok(B.DEPARTMENTS.includes('Environmental Science'));
  assert.ok(B.DEPARTMENTS.includes('Food Science'));
});

test('builder: sanitise / validate / duplicate round-trip', () => {
  const window = makeWindow();
  const B = window.LaboraBuilder;
  const lab = sampleLab();
  const clean = B.sanitiseLab(JSON.parse(JSON.stringify(lab)));
  // Cross-realm objects: compare serialised, not by prototype.
  assert.equal(JSON.stringify(clean), JSON.stringify(lab), 'a valid lab must survive sanitising unchanged');
  assert.equal(JSON.stringify(B.validateLab(clean)), JSON.stringify([]), 'a valid lab must have no problems');
  // Sanitising drops what is not allowed: a conceptual instrument, a
  // step on equipment that is not on the bench, an invented sample.
  const dirty = JSON.parse(JSON.stringify(lab));
  dirty.equipment.push('hplc', 'phmeter'); // conceptual + duplicate
  dirty.samples.phmeter = 'invented-sample';
  dirty.steps.push({ instrumentId: 'gel', action: 'Run it', expected: 'Bands' });
  const cleaned = B.sanitiseLab(dirty);
  assert.equal(JSON.stringify(cleaned.equipment), JSON.stringify(['phmeter', 'balance']), 'conceptual equipment and duplicates must be dropped');
  assert.equal(JSON.stringify(cleaned.samples), JSON.stringify({ balance: 'nacl' }), 'invented samples must be dropped');
  assert.equal(cleaned.steps.length, 2, 'steps on equipment not on the bench must be dropped');
  // Validation catches the gaps.
  assert.ok(B.validateLab({ name: '', equipment: [], steps: [] }).length >= 3, 'an empty lab must fail validation');
  assert.ok(B.validateLab({ name: 'x', equipment: ['phmeter'], steps: [{ instrumentId: 'gel', action: 'a', expected: 'e' }] })
    .some((p) => /not on the bench/.test(p)), 'a step off the bench must be flagged');
  assert.equal(B.sanitiseLab({ name: '' }), null, 'a nameless lab cannot be saved');
  assert.equal(B.sanitiseLab(null), null);
  // Duplicate: new id, "(copy)" in the name, same content.
  const copy = B.duplicateLab(lab);
  assert.notEqual(copy.id, lab.id);
  assert.ok(copy.name.includes('(copy)'), 'duplicate must be marked as a copy');
  assert.equal(JSON.stringify(copy.equipment), JSON.stringify(lab.equipment));
  assert.equal(JSON.stringify(copy.steps), JSON.stringify(lab.steps));
  assert.notEqual(copy, lab);
});

test('builder: checkpoint answers are checked like the existing quizzes', () => {
  const window = makeWindow();
  const B = window.LaboraBuilder;
  const ck = { q: 'What pH does distilled water read?', a: '7.00' };
  assert.equal(B.checkAnswer(ck, '7.00'), true);
  assert.equal(B.checkAnswer(ck, ' 7.00 '), true, 'surrounding spaces must not matter');
  assert.equal(B.checkAnswer(ck, 'The meter reads 7.00'), true, 'an answer containing the expected value passes');
  assert.equal(B.checkAnswer(ck, '7'), false, 'a too-short partial answer must not pass');
  assert.equal(B.checkAnswer(ck, '3.50'), false);
  assert.equal(B.checkAnswer(ck, ''), false);
  assert.equal(B.checkAnswer({ q: 'x', a: 'ethanol boils first' }, 'Ethanol boils first'), true, 'matching is case-insensitive');
});

test('builder UI: create, save, duplicate, reopen and play a custom lab', () => {
  const window = makeWindow();
  const { document } = window;
  const B = window.LaboraBuilder;
  B.render();
  assert.ok(document.querySelector('#builder').textContent.includes('Simulation boundary'), 'the boundary note must be visible');
  assert.ok(document.querySelector('#builder').textContent.includes('No custom labs yet'), 'empty state must say so');
  // Conceptual equipment is listed but cannot be added.
  click(window, '[data-act="new"]');
  const hplcBtn = Array.prototype.slice.call(document.querySelectorAll('#builder button'))
    .filter((b) => /HPLC/.test(b.textContent))[0];
  assert.ok(hplcBtn, 'HPLC must be listed in the builder');
  assert.equal(hplcBtn.disabled, true, 'conceptual equipment must be disabled in the builder');
  assert.ok(/conceptual/.test(hplcBtn.textContent), 'conceptual equipment must be labelled');
  // Build the lab through the form.
  setInput(window, '#bl-name', 'Measuring pH and mass');
  setInput(window, '#bl-desc', 'Calibrate, weigh, measure.');
  click(window, '[data-add-ins="phmeter"]');
  click(window, '[data-add-ins="balance"]');
  assert.equal(document.querySelectorAll('.bl-bench-item').length, 2, 'bench should hold two instruments');
  // Reorder with the fallback buttons: balance moves up first.
  click(window, '[data-bench-up="1"]');
  assert.ok(document.querySelector('.bl-bench-item').textContent.includes('Balance'), 'balance should move to the top of the bench');
  // Samples: pick vinegar for the pH meter.
  const phSel = document.querySelector('[data-sample-for="phmeter"]');
  phSel.value = 'vinegar';
  phSel.dispatchEvent(new window.Event('change', { bubbles: true }));
  // Objective, checkpoint, step.
  setInput(window, '#bl-obj-in', 'Calibrate a pH meter with two buffers');
  click(window, '[data-act="add-obj"]');
  setInput(window, '#bl-ck-q', 'What pH does distilled water read?');
  setInput(window, '#bl-ck-a', '7.00');
  click(window, '[data-act="add-ck"]');
  setInput(window, '#bl-step-action', 'Measure the pH 7.00 buffer');
  setInput(window, '#bl-step-exp', 'The meter reads about 7.00');
  click(window, '[data-act="add-step"]');
  setInput(window, '#bl-step-action', 'Weigh the NaCl sample by difference');
  setInput(window, '#bl-step-exp', 'The sample is 2.5000 g');
  click(window, '[data-act="add-step"]');
  // Save: back on the list, one lab, persisted to localStorage.
  click(window, '[data-act="save"]');
  assert.equal(B.list().length, 1, 'one lab must be saved');
  assert.ok(document.querySelector('#builder').textContent.includes('Measuring pH and mass'));
  const stored = JSON.parse(window.localStorage.getItem(B.LS_KEY));
  assert.equal(stored.length, 1, 'lab must persist to localStorage');
  assert.deepEqual(stored[0].equipment, ['balance', 'phmeter'], 'bench order must persist');
  assert.equal(stored[0].samples.phmeter, 'vinegar', 'sample choice must persist');
  // Duplicate: two labs, the copy marked as such.
  click(window, '[data-dup]');
  assert.equal(B.list().length, 2, 'duplicating must add a second lab');
  assert.ok(B.list().some((l) => /\(copy\)/.test(l.name)), 'the copy must be named as a copy');
  // Reopen the original in the editor: its content is intact.
  const origId = B.list().filter((l) => !/\(copy\)/.test(l.name))[0].id;
  document.querySelector('[data-edit="' + origId + '"]').click();
  assert.equal(document.querySelector('#bl-name').value, 'Measuring pH and mass', 'reopening must restore the name');
  assert.equal(document.querySelectorAll('.bl-bench-item').length, 2, 'reopening must restore the bench');
  click(window, '[data-act="cancel"]');
  // Play it: mark the steps done, answer the checkpoint, save the result.
  document.querySelector('[data-play="' + origId + '"]').click();
  assert.ok(document.querySelector('#builder').textContent.includes('Simulation boundary'), 'the player must repeat the boundary');
  assert.ok(document.querySelector('#builder').textContent.includes('Vinegar'), 'the player must show the chosen sample');
  click(window, '[data-step-done="0"]');
  click(window, '[data-step-done="1"]');
  assert.ok(document.querySelector('#builder').textContent.includes('All steps done'), 'both steps done must unlock the checkpoints');
  setInput(window, '[data-ck-answer="0"]', '7.00');
  click(window, '[data-ck-check="0"]');
  assert.ok(document.querySelector('#builder').textContent.includes('Correct'), 'the right checkpoint answer must pass');
  const notesBefore = window.Labora.state.notes.length;
  const xpBefore = window.Labora.state.xp;
  click(window, '[data-act="save-result"]');
  assert.equal(window.Labora.state.notes.length, notesBefore + 1, 'playing a lab must save a result to the Notebook');
  assert.ok(window.Labora.state.notes[0].title.includes('Measuring pH and mass'));
  assert.equal(window.Labora.state.xp, xpBefore + 15, 'completing a custom lab earns XP');
});

test('builder UI: saving an incomplete lab is refused with reasons', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraBuilder.render();
  click(window, '[data-act="new"]');
  click(window, '[data-act="save"]');
  const problems = document.querySelector('.bl-edit-problems').textContent;
  assert.ok(problems.includes('Give the lab a name'), 'an unnamed lab must be refused');
  assert.ok(problems.includes('Add at least one piece'), 'a lab with no equipment must be refused');
  assert.ok(problems.includes('Add at least one workflow step'), 'a lab with no steps must be refused');
  assert.equal(window.LaboraBuilder.list().length, 0, 'nothing must be saved');
});

/* ================= Clean load from the real index.html ================= */

test('clean load from the real index.html: Lab Builder section, hosts and module all present, no banner', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /id="sec-builder"/, 'Lab Builder page section exists');
  assert.match(html, /id="builder"/, 'Lab Builder host exists');
  assert.match(html, /builder\.js\?v=2\.1\.2/, 'builder script is tagged with the current version');
  assert.match(html, /data-nav="builder"/, 'Lab Builder is in the navigation');
  assert.match(html, /v2\.1\.2 — 2026-11-28/, 'footer still shows v2.1.2 — the version was not bumped');
  assert.doesNotMatch(html, /2\.2\.0/, 'no 2.2.0 version tag anywhere yet');

  const dom = new JSDOM(html, { url: 'http://localhost:3000/', runScripts: 'dangerously' });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html2) { const d = window.document.createElement('div'); d.innerHTML = html2.trim(); return d.firstElementChild; },
    show(sec) { window.__lastSection = sec; },
    makeDraggable() {}, dropZone() {},
  };
  window.LaboraAuth = { user: null };
  vm.createContext(window);
  for (const f of ['core.js', 'registry.js', 'playlab.js', 'instruments.js', 'experiments.js', 'analyze.js', 'daily.js', 'work.js', 'manuals.js', 'exams.js', 'courses.js', 'workflow.js', 'concepts.js', 'builder.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), window);
  }
  for (const name of ['LaboraPlay', 'LaboraInstruments', 'LaboraExperiments', 'LaboraAnalyze', 'LaboraManuals', 'LaboraExams', 'LaboraCourses', 'LaboraWorkflow', 'LaboraDaily', 'LaboraWork', 'LaboraConcepts', 'LaboraBuilder']) {
    window[name].render();
  }
  const host = window.document.querySelector('#builder');
  assert.ok(host && host.innerHTML.trim().length > 0, '#builder populated from the real page');
  assert.match(host.textContent, /Simulation boundary/, 'builder boundary note renders');
  const ins = window.document.querySelector('#instrument-list');
  assert.ok(ins && ins.innerHTML.trim().length > 0, '#instrument-list populated');
  assert.ok(ins.textContent.includes('Distillation Apparatus'), 'distillation appears in the library');
  assert.ok(ins.textContent.includes('Environmental Science'), 'new departments appear in the library');
  const banner = window.document.querySelector('#load-error');
  assert.ok(!banner || banner.style.display === 'none' || banner.innerHTML.trim() === '', 'no load-error banner shown');
});

/* ================= Server round-trip: /api/custom-labs ================= */

const os = require('node:os');
const { spawn } = require('node:child_process');

async function waitForHealth(port, tries) {
  for (let i = 0; i < (tries || 50); i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/api/health');
      if (r.ok) return;
    } catch (_) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not come up on port ' + port);
}

test('server: custom-labs endpoint round-trip incl. 401 when logged out and conceptual refusal', { timeout: 60000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'labora-builder-test-'));
  const port = 18743;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(port),
      LABORA_DB_PATH: path.join(tmp, 'test.db'),
      JWT_SECRET: 'test-secret-for-phase4-custom-labs',
    }),
    stdio: 'ignore',
  });
  t.after(() => { try { child.kill(); } catch (_) { /* already gone */ } });
  await waitForHealth(port);

  // Logged out: both verbs are 401.
  let r = await fetch('http://127.0.0.1:' + port + '/api/custom-labs');
  assert.equal(r.status, 401);
  r = await fetch('http://127.0.0.1:' + port + '/api/custom-labs', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ labs: [] }),
  });
  assert.equal(r.status, 401);

  // Sign up, keep the session cookie.
  r = await fetch('http://127.0.0.1:' + port + '/api/auth/signup', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'builder-test@example.com', password: 'testpass123', name: 'Tester' }),
  });
  assert.equal(r.status, 201);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.indexOf('labora_session=') === 0, 'session cookie issued');
  const auth = { 'Content-Type': 'application/json', Cookie: cookie };

  // Empty at first.
  r = await fetch('http://127.0.0.1:' + port + '/api/custom-labs', { headers: auth });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).labs, []);

  // Invalid payloads are rejected, nothing saved.
  r = await fetch('http://127.0.0.1:' + port + '/api/custom-labs', {
    method: 'PUT', headers: auth, body: JSON.stringify({ labs: 'not-an-array' }),
  });
  assert.equal(r.status, 400);
  r = await fetch('http://127.0.0.1:' + port + '/api/custom-labs', {
    method: 'PUT', headers: auth, body: JSON.stringify({ labs: [{ name: 'no id' }] }),
  });
  assert.equal(r.status, 400, 'lab without an id rejected');

  // Round-trip: save a lab; read it back verbatim. A conceptual
  // instrument smuggled into the equipment list is dropped by the
  // server validator, never stored as simulated equipment.
  const labs = [Object.assign({}, sampleLab(), {
    equipment: ['phmeter', 'balance', 'hplc'],
    samples: { phmeter: 'vinegar', balance: 'nacl', hplc: 'x' },
  })];
  r = await fetch('http://127.0.0.1:' + port + '/api/custom-labs', {
    method: 'PUT', headers: auth, body: JSON.stringify({ labs }),
  });
  assert.equal(r.status, 200);
  assert.equal(typeof (await r.json()).updatedAt, 'number');
  r = await fetch('http://127.0.0.1:' + port + '/api/custom-labs', { headers: auth });
  assert.equal(r.status, 200);
  const back = await r.json();
  assert.equal(back.labs.length, 1);
  assert.equal(back.labs[0].name, 'Measuring pH and mass');
  assert.deepEqual(back.labs[0].equipment, ['phmeter', 'balance'], 'HPLC must be dropped server-side');
  assert.deepEqual(back.labs[0].samples, { phmeter: 'vinegar', balance: 'nacl' });
  assert.equal(back.labs[0].steps.length, 2);
  assert.equal(back.labs[0].checkpoints[0].a, '7.00');
  // builder.js is served as a public file.
  r = await fetch('http://127.0.0.1:' + port + '/builder.js');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /LaboraBuilder/);
});

test('concepts: new departments in the filter, honest new entries, distillation simulated', () => {
  const window = makeWindow();
  const C = window.LaboraConcepts;
  assert.ok(C.CONCEPTS.some((c) => c.id === 'water-quality'), 'water quality entry must exist');
  assert.ok(C.CONCEPTS.some((c) => c.id === 'food-analysis'), 'food analysis entry must exist');
  const wq = C.CONCEPTS.filter((c) => c.id === 'water-quality')[0];
  assert.equal(wq.sim, false, 'water quality must be honestly explanation-only');
  assert.ok(wq.disciplines.includes('Environmental Science'));
  const fa = C.CONCEPTS.filter((c) => c.id === 'food-analysis')[0];
  assert.equal(fa.sim, false, 'food analysis must be honestly explanation-only');
  assert.ok(fa.disciplines.includes('Food Science'));
  const dist = C.CONCEPTS.filter((c) => c.id === 'distillation')[0];
  assert.equal(dist.sim, true, 'distillation is now simulated');
  assert.ok(dist.links.some((l) => l.type === 'instrument' && l.id === 'distillation'), 'distillation must link to its instrument');
  // The discipline filter lists the new departments and filters by them.
  window.LaboraConcepts.render();
  const opts = Array.prototype.slice.call(window.document.querySelectorAll('#concepts-disc option'))
    .map((o) => o.value);
  assert.ok(opts.includes('Environmental Science'), 'concepts filter must list Environmental Science');
  assert.ok(opts.includes('Food Science'), 'concepts filter must list Food Science');
  const disc = window.document.querySelector('#concepts-disc');
  disc.value = 'Environmental Science';
  disc.dispatchEvent(new window.Event('change', { bubbles: true }));
  const shown = window.document.querySelectorAll('.concept-card');
  assert.equal(shown.length, 1, 'Environmental Science shows only the water quality entry');
  assert.ok(shown[0].textContent.includes('Water quality'));
  disc.value = 'Food Science';
  disc.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(window.document.querySelectorAll('.concept-card').length, 1, 'Food Science shows only the food analysis entry');
});
