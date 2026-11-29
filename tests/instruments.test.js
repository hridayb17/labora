// Deepened Virtual Lab instruments tests (jsdom) — run with:
//   node --test tests/instruments.test.js
// Covers the Step 2 contract:
//   * microscope: magnification per objective, focus/illumination states,
//     stage movement, specimens, identification quiz
//   * micropipette: P20/P200/P1000 ranges, tip requirement, volume tracking
//   * titration: equivalence point of the defined model, live curve,
//     endpoint vs equivalence, unknown-concentration calculation
//   * gel: migration model, ladder-based band-size estimation, lanes/notes
//   * spectrophotometer: Beer–Lambert, blank requirement, calibration R²
//   * every panel shows its registry model type + assumptions
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="instrument-list"></div><div id="instrument-stage"></div>' +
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
function setRange(window, sel, value) {
  const el = window.document.querySelector(sel);
  assert.ok(el, 'missing range: ' + sel);
  el.value = String(value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  return el;
}
function setInput(window, sel, value) {
  const el = window.document.querySelector(sel);
  assert.ok(el, 'missing input: ' + sel);
  el.value = String(value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  return el;
}

test('render: equipment library shows all 29 registry instruments, open export kept (manuals.js uses it)', () => {
  const window = makeWindow();
  window.LaboraInstruments.render();
  // The library is the whole registry, not just the 14 Virtual Lab
  // instruments: 13 fully-interactive + 1 simplified distillation in
  // the Virtual Lab, 3 simplified (Play Lab), 12 conceptual-only,
  // each labelled with its real model type.
  assert.equal(window.document.querySelectorAll('#instrument-list .ins-card').length, 29);
  assert.equal(window.document.querySelectorAll('#instrument-list .ins-card .badge').length, 29);
  assert.ok(window.document.querySelector('#ins-q'), 'search box present');
  assert.ok(window.document.querySelectorAll('.ins-filter').length >= 8, 'category filters present');
  assert.equal(typeof window.LaboraInstruments.open, 'function');
  assert.ok(window.LaboraInstruments.Models, 'Models must be exported for tests');
});

test('library: conceptual instruments are labelled, not launchable; search and filters work', () => {
  const window = makeWindow();
  window.LaboraInstruments.render();
  const hplc = Array.prototype.slice.call(window.document.querySelectorAll('#instrument-list .ins-card'))
    .filter((c) => /HPLC/.test(c.textContent))[0];
  assert.ok(hplc, 'HPLC card present');
  assert.match(hplc.textContent, /Conceptual only/);
  assert.doesNotMatch(hplc.textContent, /Open →/, 'conceptual instruments get no launch button');
  // Organic Chemistry gets equal weight: chromatography, distillation, NMR, IR.
  const orgBtn = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .filter((b) => b.getAttribute('data-cat') === 'Organic Chemistry')[0];
  orgBtn.click();
  const shown = window.document.querySelectorAll('#instrument-list .ins-card');
  assert.equal(shown.length, 4, 'Organic Chemistry shows chromatography, distillation, NMR and IR');
  // Search narrows to the matching instrument (back on All first).
  const allBtn = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .filter((b) => b.getAttribute('data-cat') === 'All')[0];
  allBtn.click();
  const q = window.document.querySelector('#ins-q');
  q.value = 'titration';
  q.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(window.document.querySelectorAll('#instrument-list .ins-card').length, 1);
  assert.match(window.document.querySelector('#instrument-list .ins-card').textContent, /Titration/);
  // Bioinformatics honestly has no instrument yet.
  const bioBtn = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .filter((b) => b.getAttribute('data-cat') === 'Bioinformatics')[0];
  bioBtn.click();
  assert.match(window.document.querySelector('#ins-grid').textContent, /No instruments in this category yet/);
});

test('library: opening an instrument records it as recently used', () => {
  const window = makeWindow();
  window.LaboraInstruments.render();
  window.LaboraInstruments.open('titration');
  // Cross-realm array: compare serialised, not by prototype.
  assert.equal(JSON.stringify(Array.from(window.Labora.state.progress.recentInstruments)), JSON.stringify(['titration']));
  window.LaboraInstruments.render();
  assert.match(window.document.querySelector('#instrument-list').textContent, /Recently used/);
  assert.match(window.document.querySelector('#instrument-list').textContent, /Titration/);
});

test('registry: deepened instruments list their new operations', () => {
  const window = makeWindow();
  const R = window.LaboraRegistry;
  for (const id of ['microscope', 'pipette', 'spectro', 'titration', 'gel']) {
    const rec = R.get(id);
    assert.equal(rec.modelType, 'fully-interactive', id);
    assert.ok(rec.supportedOperations.length >= 4, id + ' ops: ' + rec.supportedOperations.length);
    assert.ok(rec.assumptions && rec.assumptions.length > 10, id + ' needs assumptions');
  }
  assert.ok(R.get('pipette').supportedOperations.some((o) => o.includes('P20')));
  assert.ok(R.get('spectro').supportedOperations.some((o) => /blank/i.test(o)));
  assert.ok(R.get('titration').supportedOperations.some((o) => /endpoint/i.test(o)));
});

test('microscope model: magnification, focus and illumination states', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.equal(M.totalMagnification(4), 40);
  assert.equal(M.totalMagnification(10), 100);
  assert.equal(M.totalMagnification(40), 400);
  assert.equal(M.totalMagnification(100), 1000);
  assert.equal(M.fieldOfViewUm(400), 45);
  assert.equal(M.focusState(50, 50), 'sharp');
  assert.equal(M.focusState(50, 60), 'slightly blurry');
  assert.equal(M.focusState(0, 0), 'blurry');
  assert.equal(M.focusState(50, 90), 'blurry');
  assert.equal(M.illuminationState(10), 'too dim');
  assert.equal(M.illuminationState(60), 'good');
  assert.equal(M.illuminationState(95), 'washed out');
});

test('microscope UI: objectives, focus blur, stage, specimens, quiz', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('microscope');
  assert.ok(stageText(window).includes('Fully interactive'), 'model-type badge missing');
  assert.ok(stageText(window).includes('Assumptions'), 'assumptions missing');
  assert.ok(stageText(window).includes('400×'), 'default 40x objective should give 400x total');
  click(window, '[data-obj="100"]');
  assert.ok(stageText(window).includes('1000×'), '100x objective should give 1000x total, got: ' + stageText(window).slice(0, 400));
  assert.ok(stageText(window).includes('18 µm'), 'field of view at 1000x should be 18 µm');
  // Focus: coarse to 0 blurs the view.
  setRange(window, '.in-coarse', 0);
  assert.ok(stageText(window).includes('blurry'), 'coarse focus 0 should be blurry');
  const inner = document.querySelector('.ins-scope-inner');
  assert.ok(inner.style.filter.includes('blur('), 'view should carry a blur filter');
  assert.ok(!inner.style.filter.startsWith('blur(0'), 'blur should be non-zero, got: ' + inner.style.filter);
  setRange(window, '.in-coarse', 50);
  assert.ok(stageText(window).includes('sharp'), 'focus back at 50/50 should be sharp');
  // Illumination too dim.
  setRange(window, '.in-illum', 5);
  assert.ok(stageText(window).includes('too dim'), 'illumination 5% should be too dim');
  setRange(window, '.in-illum', 60);
  // Stage movement.
  click(window, '[data-move="1,0"]');
  click(window, '[data-move="1,0"]');
  assert.ok(stageText(window).includes('Stage: x 2'), 'stage should have moved to x 2');
  // Specimen switch shows labelled structures.
  click(window, '[data-specimen="elodea"]');
  assert.ok(document.querySelector('.ins-scope-inner').innerHTML.includes('Chloroplast'), 'Elodea view must label chloroplasts');
  assert.ok(stageText(window).includes('Elodea leaf'));
  // Identification quiz: wrong then right.
  click(window, '.quiz-toggle');
  assert.ok(stageText(window).includes('Unknown specimen'), 'quiz must hide the specimen name');
  click(window, '[data-quiz="onion"]');
  assert.ok(stageText(window).includes('Not quite'), 'wrong quiz answer must say so');
  click(window, '[data-quiz="elodea"]');
  assert.ok(stageText(window).includes('Correct'), 'right quiz answer must say so');
});

test('micropipette model: P20/P200/P1000 ranges', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.equal(M.PIPETTES.P20.min, 2);
  assert.equal(M.PIPETTES.P20.max, 20);
  assert.equal(M.PIPETTES.P200.min, 20);
  assert.equal(M.PIPETTES.P200.max, 200);
  assert.equal(M.PIPETTES.P1000.min, 100);
  assert.equal(M.PIPETTES.P1000.max, 1000);
  assert.equal(M.pipetteInRange('P200', 150), true);
  assert.equal(M.pipetteInRange('P200', 250), false);
  assert.equal(M.pipetteInRange('P200', 10), false);
  assert.equal(M.pipetteInRange('P20', 2), true);
  assert.equal(M.pipetteInRange('P1000', 1000), true);
});

test('micropipette UI: tip requirement, range enforcement, volume tracking', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('pipette');
  assert.ok(stageText(window).includes('Fully interactive'));
  // Cannot aspirate without a tip.
  click(window, '.act-asp');
  assert.ok(document.querySelector('.pip-fb').textContent.includes('tip'), 'aspirating without a tip must warn about the tip');
  assert.ok(stageText(window).includes('Total aspirated: 0 µL'));
  // Attach tip, aspirate 100 µL (default P200 dial), dispense into Tube A.
  click(window, '.tip-attach');
  click(window, '.act-asp');
  assert.ok(stageText(window).includes('Total aspirated: 100 µL'), 'total aspirated should be 100 µL');
  assert.ok(stageText(window).includes('In tip now: 100 µL'));
  click(window, '.act-disp');
  assert.ok(stageText(window).includes('Total dispensed: 100 µL'));
  assert.equal(document.querySelector('.tube-dest-vol[data-dest="0"]').textContent, '100 µL');
  assert.equal(document.querySelector('.tube-source-vol').textContent, '1400 µL');
  // Out-of-range volume blocks aspirating.
  setInput(window, '.in-vol-num', 500);
  assert.ok(stageText(window).includes('Outside the P200 range'), '500 µL on a P200 must be flagged');
  click(window, '.act-asp');
  assert.ok(document.querySelector('.pip-fb').textContent.includes('outside the P200 range'), 'blocked aspirate must explain the range');
  assert.ok(stageText(window).includes('Total aspirated: 100 µL'), 'blocked aspirate must not change the total');
  // P1000 accepts 500 µL.
  click(window, '[data-model="P1000"]');
  assert.ok(stageText(window).includes('Within the P1000 range'));
  click(window, '.act-asp');
  assert.ok(stageText(window).includes('Total aspirated: 600 µL'), 'P1000 aspirate of 500 µL should add to the total');
  // Ejecting a full tip is blocked.
  click(window, '.tip-eject');
  assert.ok(document.querySelector('.pip-fb').textContent.includes('still holds'));
});

test('titration model: equivalence point at 25.0 mL for the defined system', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.equal(M.equivalenceVolume(25, 0.1, 0.1), 25);
  assert.ok(Math.abs(M.titrPH(0, 25, 0.1, 0.1) - 1) < 1e-9, 'pH of 0.1 M HCl should be 1.0');
  assert.equal(M.titrPH(25, 25, 0.1, 0.1), 7);
  assert.ok(M.titrPH(12.5, 25, 0.1, 0.1) < 7, 'before equivalence pH < 7');
  assert.ok(M.titrPH(30, 25, 0.1, 0.1) > 7, 'after equivalence pH > 7');
  assert.equal(M.unknownAcidConc(25, 0.1, 25), 0.1);
  assert.equal(M.DROP_ML, 0.05);
});

test('titration UI: drops, live curve, endpoint vs equivalence, calculation', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('titration');
  assert.ok(stageText(window).includes('Fully interactive'));
  click(window, '.act-drop');
  assert.ok(stageText(window).includes('0.05 mL'), 'one drop should add 0.05 mL');
  assert.ok(document.querySelector('.titr-curve svg polyline'), 'curve should plot logged points');
  assert.ok(stageText(window).includes('Equivalence 25.0 mL'), 'curve must mark the equivalence point');
  // Stream to exactly the equivalence point: 0.05 + 24.95 = 25.00 after
  // 25 stream clicks would overshoot, so reset then stream 25 times.
  click(window, '.act-reset');
  for (let i = 0; i < 25; i++) click(window, '.act-stream');
  assert.ok(stageText(window).includes('At the equivalence point'), '25.0 mL should be the equivalence point, got: ' + stageText(window).slice(0, 300));
  assert.ok(stageText(window).includes('pH: 7.00'));
  // One more drop takes it past equivalence and pink.
  click(window, '.act-drop');
  assert.ok(document.querySelector('.flask-state').textContent.includes('PINK'), 'indicator should be pink past pH 8.2');
  click(window, '.act-endpoint');
  assert.ok(document.querySelector('.endpoint-out').textContent.includes('25.05 mL'), 'endpoint should record 25.05 mL');
  assert.ok(document.querySelector('.endpoint-out').textContent.includes('Spot on'), 'endpoint 0.05 mL from equivalence is spot on (within 0.1 mL)');
  // Overshoot further: 2 more mL past equivalence must say so.
  click(window, '.act-stream');
  click(window, '.act-stream');
  click(window, '.act-endpoint');
  assert.ok(document.querySelector('.endpoint-out').textContent.includes('past'), 'endpoint 2.05 mL past equivalence must say so');
  // Calculation exercise: C = 0.1 × 27.05 ÷ 25 = 0.1082.
  setInput(window, '.calc-answer', 0.1082);
  click(window, '.calc-check');
  assert.ok(document.querySelector('.calc-fb').textContent.includes('Correct'), '0.1082 mol/L should be correct');
  setInput(window, '.calc-answer', 0.05);
  click(window, '.calc-check');
  assert.ok(document.querySelector('.calc-fb').textContent.includes('Not quite'), '0.05 mol/L should be wrong');
  // Log is saved to the Notebook.
  const before = window.Labora.state.notes.length;
  click(window, '.act-save-log');
  assert.equal(window.Labora.state.notes.length, before + 1);
  assert.ok(window.Labora.state.notes[0].body.includes('25.00 mL'));
});

test('gel model: migration distances and ladder-based size estimation', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.equal(M.gelDistance(100), 95);
  assert.ok(Math.abs(M.gelDistance(1000) - 57) < 0.01, '1000 bp should migrate ~57, got ' + M.gelDistance(1000));
  assert.ok(M.gelDistance(100) > M.gelDistance(5000), 'smaller fragments migrate further');
  const ladder = [100, 250, 500, 750, 1000, 1500, 2000, 3000];
  for (const bp of [200, 450, 650, 1200, 1800, 2800]) {
    const est = M.estimateSizeFromLadder(M.gelDistance(bp), ladder);
    assert.ok(Math.abs(est.bp - bp) / bp < 0.01, bp + ' bp estimated as ' + est.bp);
    assert.equal(est.extrapolated, false);
  }
  const outside = M.estimateSizeFromLadder(M.gelDistance(5000), ladder);
  assert.equal(outside.extrapolated, true, '5000 bp is outside the ladder range');
});

test('gel UI: loading lanes, running, band sizing, annotations, questions', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('gel');
  assert.ok(stageText(window).includes('Fully interactive'));
  // Ladder labels visible before running.
  assert.ok(stageText(window).includes('100 bp'), 'ladder sizes must be labelled');
  // Clicking a band before running prompts to run first.
  click(window, '.act-run');
  assert.equal(document.querySelectorAll('.gel-band').length, 8, 'ladder alone should show 8 bands after running');
  // Load a restriction digest into lane 2 and re-run.
  const sel = document.querySelector('select[data-lane="1"]');
  sel.value = 'digest';
  click(window, '[data-load="1"]');
  assert.ok(document.querySelector('[data-status="1"]').textContent.includes('Restriction digest'));
  click(window, '.act-run');
  assert.equal(document.querySelectorAll('.gel-band').length, 11, 'ladder (8) + digest (3) = 11 bands');
  // Click the 650 bp digest band: estimate should match.
  document.querySelector('.gel-band[data-bp="650"]').click();
  const est = document.querySelector('.gel-estimate').textContent;
  assert.ok(est.includes('≈ 650 bp'), 'band estimate should be ≈ 650 bp, got: ' + est);
  assert.ok(est.includes('True size'), 'estimate should show the true size for feedback');
  // Lane annotation shows under the lane.
  setInput(window, '[data-note="1"]', 'my digest');
  assert.ok(document.querySelectorAll('.ins-gel-lane-label')[1].textContent.includes('my digest'), 'lane note should appear under lane 2');
  // Interpretation questions: lane 1 (ladder) has the largest fragment (3000 bp) and most bands (8).
  click(window, '[data-q="q1"][data-lane="0"]');
  assert.ok(document.querySelector('.q-fb-q1').textContent.includes('Correct'), 'Q1 answer lane 1 should be correct');
  click(window, '[data-q="q2"][data-lane="1"]');
  assert.ok(document.querySelector('.q-fb-q2').textContent.includes('Not quite'), 'Q2 answer lane 2 should be wrong (ladder has more bands)');
  click(window, '[data-q="q2"][data-lane="0"]');
  assert.ok(document.querySelector('.q-fb-q2').textContent.includes('Correct'), 'Q2 answer lane 1 should be correct');
});

test('spectrophotometer model: Beer–Lambert and linear fit', () => {
  const window = makeWindow();
  const M = window.LaboraInstruments.Models;
  assert.equal(M.beerLambertC(0.75, 0.02, 1), 37.5);
  assert.equal(M.beerLambertC(1.0, 0.02, 1), 50);
  assert.equal(M.dnaA260(50), 1);
  const fit = M.linearFit([{ x: 10, y: 0.21 }, { x: 25, y: 0.49 }, { x: 50, y: 1.01 }, { x: 100, y: 1.98 }]);
  assert.ok(Math.abs(fit.slope - 0.0197) < 0.001, 'slope should be ~0.0197, got ' + fit.slope);
  assert.ok(fit.r2 > 0.999, 'R² should exceed 0.999, got ' + fit.r2);
  const perfect = M.linearFit([{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 4 }]);
  assert.equal(perfect.r2, 1);
});

test('spectrophotometer UI: blank requirement, reading, calibration curve', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraInstruments.open('spectro');
  assert.ok(stageText(window).includes('Fully interactive'));
  // Reading without blanking is refused.
  click(window, '.act-read');
  assert.ok(document.querySelector('.ins-out').textContent.includes('Blank the instrument first'), 'must warn when not blanked');
  // Blank (blank cuvette is the default), then read the unknown at 260 nm.
  click(window, '.act-blank');
  assert.ok(document.querySelector('.blank-status').textContent.includes('Blanked at 260 nm'));
  click(window, '[data-cuv="unknown"]');
  click(window, '.act-read');
  const out = document.querySelector('.ins-out').textContent;
  assert.ok(out.includes('A = 0.750'), 'unknown A260 should be 0.750, got: ' + out);
  assert.ok(out.includes('37.5 µg/mL'), 'unknown should be 37.5 µg/mL by Beer–Lambert');
  assert.ok(out.includes('1.80'), 'A260/A280 ratio should be 1.80 for pure DNA');
  // Changing wavelength clears the blank.
  click(window, '[data-wl="280"]');
  assert.ok(document.querySelector('.blank-status').textContent.includes('Not blanked'), 'changing wavelength must clear the blank');
  // Calibration curve at 260 nm: re-blank, build, read unknown from curve.
  click(window, '[data-wl="260"]');
  click(window, '[data-cuv="blank"]');
  click(window, '.act-blank');
  click(window, '.act-cal');
  const cal = document.querySelector('.cal-out').textContent;
  assert.ok(cal.includes('R² = 0.9998'), 'calibration R² should be 0.9998, got: ' + cal);
  assert.ok(document.querySelector('.cal-out svg'), 'calibration curve should plot');
  click(window, '.act-unknown');
  assert.ok(document.querySelector('.cal-fb').textContent.includes('37.5 µg/mL'), 'curve estimate should be ≈37.5 µg/mL');
});

test('generic panels also show model type + assumptions', () => {
  const window = makeWindow();
  window.LaboraInstruments.open('chrom');
  assert.ok(stageText(window).includes('Fully interactive'), 'chromatography panel must show its model type');
  assert.ok(stageText(window).includes('Assumptions'), 'chromatography panel must show assumptions');
  assert.ok(stageText(window).includes('Rf ='), 'chromatography compute must still work');
  window.LaboraInstruments.open('enzyme');
  assert.ok(stageText(window).includes('Fully interactive'));
});
