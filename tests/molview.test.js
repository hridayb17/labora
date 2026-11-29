// Molecular View 2.0 tests (jsdom) — run with:
//   node --test tests/molview.test.js
// Covers the Phase 2 part 1 contract:
//   * 5 view switcher buttons render; each view lists its animations
//   * 18 animations, every stage labelled "Educational schematic"
//   * playback controls (play/pause, replay, speed, progress) and
//     step-by-step explanations render and navigate
//   * openMol deep-links from a lab/instrument to the right animation,
//     starting from the instrument's synced state where one exists
//   * instrument runs write sync state; experiment + manual links exist
//   * no Lab AI surface is added (no AI endpoint, chat or generated text)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeWindow() {
  // No pretendToBeVisual: jsdom then has no requestAnimationFrame, so the
  // animation loop stays a static frame — playback state is still testable
  // synchronously and the test process cannot be kept alive by rAF.
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="mol-list"></div><div id="mol-stage"></div>' +
    '<div id="gel-scan"></div><div id="r-lab"></div><div id="toolkit"></div><div id="quiz"></div>' +
    '<div id="instrument-list"></div><div id="instrument-stage"></div>' +
    '<div id="exp-list"></div><div id="exp-stage"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show(sec) { window.__lastSection = sec; },
    makeDraggable() {}, dropZone() {},
  };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'registry.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'instruments.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'experiments.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'analyze.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'manuals.js'), 'utf8'), window);
  window.LaboraAnalyze.render();
  return window;
}

function q(window, sel) { return window.document.querySelector(sel); }
function qa(window, sel) { return Array.prototype.slice.call(window.document.querySelectorAll(sel)); }
function click(window, sel) {
  const el = q(window, sel);
  assert.ok(el, 'missing element: ' + sel);
  el.click();
  return el;
}
function viewBtn(window, label) {
  const btns = qa(window, '#mol-view-switcher button');
  const b = btns.find((x) => x.textContent.trim() === label);
  assert.ok(b, 'missing view button: ' + label);
  return b;
}
function openView(window, label) { viewBtn(window, label).click(); }

test('render: 5 view buttons, cards populate, stage is a labelled schematic with controls', () => {
  const window = makeWindow();
  assert.equal(qa(window, '#mol-view-switcher button').length, 5);
  for (const label of ['Physical lab', 'Instrument', 'Cellular', 'Molecular', 'Data']) {
    assert.ok(viewBtn(window, label), label + ' view button must render');
  }
  assert.ok(q(window, '#mol-list .card'), 'animation cards must populate');
  const stage = q(window, '#mol-stage');
  assert.match(stage.textContent, /Educational schematic/, 'every stage must say Educational schematic');
  assert.match(stage.textContent, /not an experimentally determined structure/);
  assert.ok(q(window, '.mol-canvas'), 'canvas must render');
  assert.ok(q(window, '.mol-play'), 'play/pause control must render');
  assert.ok(q(window, '.mol-replay'), 'replay control must render');
  assert.ok(q(window, '.mol-speed'), 'speed control must render');
  assert.ok(q(window, '.mol-progress'), 'progress control must render');
  assert.ok(qa(window, '.mol-steps li').length >= 3, 'step-by-step explanations must render');
  assert.ok(q(window, '.mol-step-now'), 'current step must render');
  assert.equal(window.LaboraAnalyze.molIds().length, 18, '18 animations');
  // Cross-realm array: compare serialised, not by prototype.
  assert.equal(JSON.stringify(Array.from(window.LaboraAnalyze.molViews())), JSON.stringify(['physical', 'instrument', 'cellular', 'molecular', 'data']));
});

test('views: each of the 5 views lists its own animations', () => {
  const window = makeWindow();
  const expected = { 'Physical lab': 4, Instrument: 2, Cellular: 4, Molecular: 8, Data: 7 };
  for (const label of Object.keys(expected)) {
    openView(window, label);
    assert.equal(
      qa(window, '#mol-list .card').length, expected[label],
      label + ' should list ' + expected[label] + ' animations');
    assert.match(q(window, '#mol-stage').textContent, /Educational schematic/);
  }
});

test('deep link: openMol lands on the right animation and view', () => {
  const window = makeWindow();
  assert.equal(window.LaboraAnalyze.openMol('gel'), true);
  assert.match(q(window, '#mol-stage').textContent, /Gel electrophoresis/);
  assert.equal(window.__lastSection, 'learn');
  assert.equal(window.LaboraAnalyze.openMol('titration'), true);
  assert.match(q(window, '#mol-stage').textContent, /Titration/);
  assert.match(q(window, '#mol-stage').textContent, /25\.0 mL/);
  assert.equal(window.LaboraAnalyze.openMol('no-such-animation'), false);
  assert.equal(window.LaboraAnalyze.openMolView('data'), true);
  assert.equal(qa(window, '#mol-list .card').length, 7);
  assert.equal(window.LaboraAnalyze.openMolView('nope'), false);
});

test('sync: titration animation starts from the instrument run state', () => {
  const window = makeWindow();
  window.__laboraMolSync = { titration: { v: 25, ph: 7.0 } };
  window.LaboraAnalyze.openMol('titration');
  const stage = q(window, '#mol-stage');
  // t starts at 25/40, so the readout shows the equivalence point.
  assert.match(stage.textContent, /25\.00 mL/);
  assert.match(stage.textContent, /pH: 7\.00/);
  assert.match(stage.textContent, /equivalence point/);
});

test('sync: running the gel instrument records its samples for Molecular View', () => {
  const window = makeWindow();
  window.LaboraInstruments.render();
  window.LaboraInstruments.open('gel');
  click(window, '.act-run');
  const sync = window.__laboraMolSync && window.__laboraMolSync.gel;
  assert.ok(sync, 'gel run must write sync state');
  assert.equal(sync.sample, 'DNA ladder');
  // Cross-realm array: compare serialised, not by prototype.
  assert.equal(JSON.stringify(Array.from(sync.frags)), JSON.stringify([100, 250, 500, 750, 1000, 1500, 2000, 3000]));
  window.LaboraAnalyze.openMol('gel');
  assert.match(q(window, '#mol-stage').textContent, /DNA ladder/);
  assert.match(q(window, '#mol-stage').textContent, /1000 bp/);
  // The gel instrument now offers the Molecular View deep link.
  window.LaboraInstruments.open('gel');
  const mvBtns = qa(window, '#instrument-stage .ins-actions button')
    .filter((b) => /Molecular View/.test(b.textContent));
  assert.equal(mvBtns.length, 1, 'gel instrument must link to Molecular View');
  mvBtns[0].click();
  assert.match(q(window, '#mol-stage').textContent, /Gel electrophoresis/);
});

test('sync: titration / spectrophotometer / enzyme / pcr sliders write sync state', () => {
  const window = makeWindow();
  window.LaboraInstruments.render();
  window.LaboraInstruments.open('titration');
  assert.ok(window.__laboraMolSync.titration, 'titration must sync on open');
  assert.equal(window.__laboraMolSync.titration.v, 0);
  window.LaboraInstruments.open('spectro');
  assert.equal(window.__laboraMolSync.spectro.lambda, 260);
  assert.equal(window.__laboraMolSync.spectro.cuvette, 'Blank — buffer');
  window.LaboraInstruments.open('enzyme');
  assert.equal(window.__laboraMolSync.enzyme.vmax, 50);
  assert.equal(window.__laboraMolSync.enzyme.km, 2.0);
  window.LaboraInstruments.open('pcr');
  assert.equal(window.__laboraMolSync.pcr.n, 15);
  assert.equal(window.__laboraMolSync.pcr.eff, 1.0);
});

test('controls: play/pause toggles, steps navigate, links go to the lab', () => {
  const window = makeWindow();
  window.LaboraAnalyze.openMol('enzyme');
  const firstStep = q(window, '.mol-step-now').textContent;
  assert.match(firstStep, /Substrate approaches/);
  click(window, '.mol-next-step');
  assert.match(q(window, '.mol-step-now').textContent, /Binding/);
  click(window, '.mol-prev-step');
  assert.match(q(window, '.mol-step-now').textContent, /Substrate approaches/);
  // Step list items are clickable.
  qa(window, '.mol-steps li')[3].click();
  assert.match(q(window, '.mol-step-now').textContent, /rate depends on/);
  // Play toggles to Pause (no rAF in jsdom, so the frame stays static).
  click(window, '.mol-play');
  assert.match(q(window, '.mol-play').textContent, /Pause/);
  click(window, '.mol-play');
  assert.match(q(window, '.mol-play').textContent, /Play/);
  // Speed select and progress slider exist and accept input.
  const speed = q(window, '.mol-speed');
  speed.value = '2';
  speed.dispatchEvent(new window.Event('change', { bubbles: true }));
  const prog = q(window, '.mol-progress');
  prog.value = '500';
  prog.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(q(window, '.mol-step-now').textContent, /Binding|Reaction/);
  // Link buttons: enzyme animation links to its instrument and experiment.
  const linkLabels = qa(window, '.mol-links button').map((b) => b.textContent);
  assert.ok(linkLabels.some((t) => /Enzyme Kinetics instrument/.test(t)));
  assert.ok(linkLabels.some((t) => /Enzyme Kinetics experiment/.test(t)));
  qa(window, '.mol-links button')[0].click();
  assert.equal(window.__lastSection, 'lab');
  assert.match(q(window, '#instrument-stage').textContent, /Enzyme Kinetics/);
});

test('readouts: data animations show numbers from the instrument models', () => {
  const window = makeWindow();
  window.LaboraAnalyze.openMol('spectro');
  assert.match(q(window, '#mol-stage').textContent, /A = 0\.75/);
  assert.match(q(window, '#mol-stage').textContent, /37\.5 µg\/mL/);
  window.LaboraAnalyze.openMol('pcr');
  assert.match(q(window, '#mol-stage').textContent, /Copies/);
  window.LaboraAnalyze.openMol('chromatography');
  assert.match(q(window, '#mol-stage').textContent, /Rf = 0\.53/);
  window.LaboraAnalyze.openMol('basepairing');
  assert.match(q(window, '#mol-stage').textContent, /A–T.*2 hydrogen bonds|2 hydrogen bonds/);
});

test('experiments link into Molecular View; manuals know all 18 animations', () => {
  const window = makeWindow();
  window.LaboraExperiments.render();
  window.LaboraExperiments.open('pcrgel');
  const mvBtns = qa(window, '#exp-stage .exp-actions button')
    .filter((b) => /Molecular View/.test(b.textContent));
  assert.equal(mvBtns.length, 1, 'pcrgel experiment must link to Molecular View');
  mvBtns[0].click();
  assert.match(q(window, '#mol-stage').textContent, /Gel electrophoresis/);

  const M = window.LaboraManuals;
  assert.equal(M.MOL_IDS.length, 18);
  for (const id of ['titration', 'spectro', 'microscopy', 'basepairing', 'diffusion', 'chromatography', 'folding', 'gene-expression']) {
    assert.ok(M.MOL_IDS.includes(id), 'MOL_IDS must include ' + id);
  }
  const spec = M.buildSpec(
    M.extractInfo('Titration of hydrochloric acid with sodium hydroxide. The spectrophotometer measured absorbance at 260 nm. Protein folding was discussed.', 'test-manual'),
    'Titration of hydrochloric acid with sodium hydroxide. The spectrophotometer measured absorbance at 260 nm. Protein folding was discussed.');
  const ids = spec.molecularView.map((m) => m.id);
  assert.ok(ids.includes('titration'), 'titration manual must link the titration animation');
  assert.ok(ids.includes('spectro'), 'spectrophotometer manual must link the spectro animation');
  assert.ok(ids.includes('folding'), 'folding manual must link the folding animation');
});

test('no Lab AI surface is added by this change', () => {
  const window = makeWindow();
  const html = q(window, '#mol-stage').innerHTML + q(window, '#mol-list').innerHTML;
  assert.doesNotMatch(html, /Lab AI|AI chat|ask.*AI/i);
  assert.equal(typeof window.LaboraAnalyze.openMol, 'function');
});
