// Lab Concepts library tests (jsdom) — run with:
//   node --test tests/concepts.test.js
// Covers the v2.1.0 Lab Concepts library contract:
//   * renders synchronously into #concepts (module health check)
//   * search + discipline + technique/concept filters work
//   * entries with no simulation are labelled honestly, never as working
//   * every deep link targets a real Labora destination
//   * organic chemistry has the same depth as the bio entries
//     (formulas + worked examples, not just a label)
//   * the new Toolkit calculators reproduce the concepts' worked examples
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="concepts"></div><div id="toast"></div></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  window.__shown = [];
  window.__openedInstrument = null;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show(sec, sub) { window.__shown.push([sec, sub]); },
    makeDraggable() {}, dropZone() {},
  };
  window.LaboraInstruments = { open(id) { window.__openedInstrument = id; } };
  window.LaboraPlay = { open(id) { window.__openedGame = id; } };
  window.LaboraExperiments = { open(id) { window.__openedExp = id; } };
  window.LaboraAnalyze = { openMol(id) { window.__openedMol = id; } };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'concepts.js'), 'utf8'), window);
  return window;
}
function q(window, sel) { return window.document.querySelector(sel); }
function qa(window, sel) { return Array.prototype.slice.call(window.document.querySelectorAll(sel)); }
function cards(window) { return qa(window, '.concept-card'); }
function setSearch(window, text) {
  const el = q(window, '#concepts-q');
  el.value = text;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}
function setDiscipline(window, value) {
  const el = q(window, '#concepts-disc');
  el.value = value;
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

test('library renders synchronously: search, filters and every entry', () => {
  const window = makeWindow();
  window.LaboraConcepts.render();
  const host = q(window, '#concepts');
  assert.ok(host.innerHTML.trim().length > 0, '#concepts populated');
  assert.ok(q(window, '#concepts-q'), 'search box present');
  assert.ok(q(window, '#concepts-disc'), 'discipline filter present');
  const total = window.LaboraConcepts.CONCEPTS.length;
  assert.ok(total >= 30, 'at least 30 entries, got ' + total);
  assert.equal(cards(window).length, total, 'all entries shown with no filter');
  // Every entry is well-formed: title, summary, links, kind, discipline.
  for (const c of window.LaboraConcepts.CONCEPTS) {
    assert.ok(c.title && c.summary && c.links && c.links.length, 'entry incomplete: ' + c.id);
    assert.ok(['technique', 'concept'].indexOf(c.kind) !== -1, 'bad kind: ' + c.id);
    assert.ok(c.disciplines.length, 'no discipline: ' + c.id);
    for (const l of c.links) {
      assert.ok(['instrument', 'game', 'experiment', 'mol', 'toolkit', 'section', 'concept'].indexOf(l.type) !== -1, 'bad link type in ' + c.id);
    }
  }
});

test('search and filters narrow the list', () => {
  const window = makeWindow();
  window.LaboraConcepts.render();
  setSearch(window, 'titration');
  assert.ok(cards(window).some((el) => el.id === 'concept-titration'), 'titration found by search');
  assert.ok(cards(window).length < window.LaboraConcepts.CONCEPTS.length, 'search narrows the list');
  setSearch(window, '');
  setDiscipline(window, 'Organic Chemistry');
  const shown = cards(window).map((el) => el.id.replace('concept-', ''));
  assert.ok(shown.length >= 10, 'organic chemistry has real depth, got ' + shown.length);
  for (const id of shown) {
    const c = window.LaboraConcepts.byId(id);
    assert.ok(c.disciplines.indexOf('Organic Chemistry') !== -1, id + ' shown under the wrong discipline');
  }
  // Technique / concept toggle.
  const techBtn = qa(window, '[data-kind]').filter((b) => b.getAttribute('data-kind') === 'technique')[0];
  techBtn.click();
  const techs = cards(window).map((el) => el.id.replace('concept-', ''));
  assert.ok(techs.length > 0, 'techniques shown');
  for (const id of techs) assert.equal(window.LaboraConcepts.byId(id).kind, 'technique');
  // No match: honest empty state with a way back.
  setSearch(window, 'zzz-no-such-concept');
  assert.match(q(window, '#concepts-list').textContent, /No concepts match/);
  q(window, '#concepts-clear').click();
  assert.equal(cards(window).length, window.LaboraConcepts.CONCEPTS.length, 'clear restores the full list');
});

test('entries without a simulation say so plainly, with a closest tool', () => {
  const window = makeWindow();
  window.LaboraConcepts.render();
  const noSim = window.LaboraConcepts.CONCEPTS.filter((c) => !c.sim);
  assert.ok(noSim.length > 0, 'some entries are honestly explanation-only');
  for (const c of noSim) {
    const card = q(window, '#concept-' + c.id);
    assert.ok(card, 'missing card: ' + c.id);
    assert.match(card.textContent, /No interactive simulation yet/, c.id + ' must be labelled explanation-only');
    assert.match(card.textContent, /Closest available tool/, c.id + ' must link a closest tool');
    assert.doesNotMatch(card.textContent, /Open →|Play .* →/, c.id + ' must not offer a launch button');
  }
  // …and entries WITH a simulation say so and offer a real destination.
  const withSim = window.LaboraConcepts.CONCEPTS.filter((c) => c.sim);
  assert.ok(withSim.length > 0);
  assert.match(q(window, '#concept-' + withSim[0].id).textContent, /Interactive in Labora/);
});

test('deep links reach their destination', () => {
  const window = makeWindow();
  window.LaboraConcepts.render();
  const card = q(window, '#concept-titration');
  const insBtn = Array.prototype.slice.call(card.querySelectorAll('[data-clink="instrument"]'))[0];
  assert.ok(insBtn, 'titration card links an instrument');
  insBtn.click();
  assert.equal(window.__openedInstrument, 'titration', 'instrument link opens the Titration instrument');
  assert.deepEqual(window.__shown[window.__shown.length - 1], ['lab', undefined]);
  const molBtn = Array.prototype.slice.call(card.querySelectorAll('[data-clink="mol"]'))[0];
  molBtn.click();
  assert.equal(window.__openedMol, 'titration', 'mol link opens the titration animation');
  // Related-concept link jumps within the library.
  const relBtn = Array.prototype.slice.call(q(window, '#concept-pipetting').querySelectorAll('[data-clink="concept"]'))[0];
  relBtn.click();
  assert.ok(q(window, '#concept-dilutions'), 'related link lands on the related concept');
});

test('organic chemistry has the same depth as the bio entries', () => {
  const window = makeWindow();
  window.LaboraConcepts.render();
  // Formulas + worked examples, not just a label.
  for (const id of ['stoichiometry', 'limiting', 'yield', 'titration', 'chromatography', 'extraction']) {
    const card = q(window, '#concept-' + id);
    assert.ok(card, 'missing ochem card: ' + id);
    assert.ok(card.querySelector('.concept-formula'), id + ' must show a formula with a worked example');
  }
  // Explanation-only ochem, labelled as such.
  for (const id of ['recrystallization', 'ir', 'nmr', 'mechanisms']) {
    const card = q(window, '#concept-' + id);
    assert.match(card.textContent, /No interactive simulation yet/, id + ' must be labelled explanation-only');
  }
  // Distillation is simulated since Phase 4 (simplified model).
  const distCard = q(window, '#concept-distillation');
  assert.match(distCard.textContent, /Interactive in Labora/, 'distillation must now be interactive');
  assert.ok(distCard.textContent.includes('Distillation Apparatus instrument'), 'distillation must link to its instrument');
  // The worked examples check out: stoichiometry 5.00 g NaCl -> 0.0856 mol.
  assert.match(q(window, '#concept-stoichiometry').textContent, /0\.0856 mol/);
  assert.match(q(window, '#concept-limiting').textContent, /35\.7 g/);
  assert.match(q(window, '#concept-yield').textContent, /79\.8%/);
  assert.match(q(window, '#concept-chromatography').textContent, /0\.40/);
  assert.match(q(window, '#concept-titration').textContent, /25\.0 mL/);
});

test('new Toolkit calculators reproduce the concepts worked examples', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="gel-scan"></div><div id="r-lab"></div><div id="mol-list"></div><div id="mol-stage"></div>' +
    '<div id="toolkit"></div><div id="quiz"></div><div id="toast"></div></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP() {}, saveNote() {},
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show() {}, makeDraggable() {}, dropZone() {},
  };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'analyze.js'), 'utf8'), window);
  window.LaboraAnalyze.render();
  // Stoichiometry defaults are the limiting-reagent worked example.
  const stoichBtn = q(window, '[data-calc="stoich"]');
  assert.ok(stoichBtn, 'stoichiometry calculator present');
  stoichBtn.click();
  const stoichOut = q(window, '#tk-card-stoich .tk-out').textContent;
  assert.match(stoichOut, /Limiting reagent: A/);
  assert.match(stoichOut, /35\.7 g/);
  // Percent yield defaults are the yield worked example.
  const yieldBtn = q(window, '[data-calc="yield"]');
  assert.ok(yieldBtn, 'percent yield calculator present');
  yieldBtn.click();
  assert.match(q(window, '#tk-card-yield .tk-out').textContent, /79\.8%/);
  // Toolkit cards carry deep-link ids for the Concepts library.
  assert.ok(q(window, '#tk-card-dilution'), 'toolkit cards have deep-link ids');
  assert.ok(q(window, '#tk-card-molarity'), 'toolkit cards have deep-link ids');
});
