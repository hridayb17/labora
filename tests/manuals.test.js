// Manual-to-Lab tests (jsdom) — run with:  node --test tests/manuals.test.js
// Covers the Step 1 contract:
//   * TXT upload path + extraction (via the extractor on the sample file)
//   * analysis preview fields present, each with a section reference
//   * generating a virtual lab from the sample manual produces a valid
//     spec (validateSpec passes) with "Enter My Virtual Lab" present
//   * unsupported items (flow cytometer) labelled unsupported
//   * registry completeness (12 instruments + conceptual entries)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const SAMPLE = fs.readFileSync(path.join(ROOT, 'samples', 'sample-mbg-manual.txt'), 'utf8');

function makeWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="manual-upload"></div><div id="manual-list"></div>' +
    '<div id="manual-analysis"></div><div id="manual-lab"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  // Minimal Labora core stub (the real core.js needs the full page).
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show() {},
  };
  window.LaboraAuth = { user: null }; // signed out -> localStorage path
  window.LaboraRegistry = undefined;
  // jsdom's window.eval does not expose the `window` identifier inside
  // evaluated code, so load the modules with vm.runInContext using the
  // jsdom window itself as the global object (as a real browser does).
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'registry.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'manuals.js'), 'utf8'), window);
  return window;
}

test('registry: all 12 Virtual Lab instruments registered as simulated', () => {
  const window = makeWindow();
  const R = window.LaboraRegistry;
  const ids = ['microscope', 'pipette', 'spectro', 'titration', 'gel', 'chrom', 'enzyme', 'centrifuge', 'pcr', 'phmeter', 'balance', 'dnaviewer'];
  for (const id of ids) {
    const rec = R.get(id);
    assert.ok(rec, 'missing registry record: ' + id);
    assert.notEqual(rec.modelType, 'conceptual', id + ' must be simulated');
    assert.ok(R.isSimulated(id));
    assert.ok(Array.isArray(rec.supportedOperations) && rec.supportedOperations.length > 0);
    assert.ok(rec.assumptions);
  }
  const conceptual = R.conceptual();
  assert.ok(conceptual.length >= 6, 'expected >=6 conceptual entries, got ' + conceptual.length);
  for (const name of ['hplc', 'mass-spec', 'flow-cytometer', 'autoclave', 'incubator-shaker', 'minus80-freezer']) {
    assert.ok(R.get(name), 'missing conceptual entry: ' + name);
    assert.equal(R.get(name).modelType, 'conceptual');
    assert.equal(R.isSimulated(name), false);
  }
  // Alias: a Nanodrop is a spectrophotometer, not a separate instrument.
  assert.equal(R.byName('nanodrop').id, 'spectro');
  assert.equal(R.byName('thermal cycler').id, 'pcr');
});

test('TXT upload path: sample manual extracts with section references', () => {
  const window = makeWindow();
  const M = window.LaboraManuals;
  // Simulate the TXT path: FileReader text -> extractInfo (the same
  // function the upload handler feeds with the file's text).
  const a = M.extractInfo(SAMPLE, 'sample-mbg-manual.txt');
  assert.ok(a.title.includes('DNA Extraction'), 'title: ' + a.title);
  assert.ok(a.titleRef.startsWith('Line '));
  assert.equal(a.discipline, 'molecular biology');
  assert.ok(a.objectives.length >= 3, 'objectives: ' + a.objectives.length);
  for (const o of a.objectives) {
    assert.ok(o.ref.startsWith('Line '), 'objective missing line ref');
    assert.ok(o.confidence, 'objective missing confidence');
  }
  assert.ok(a.background.length > 100, 'background too short');
  assert.ok(a.backgroundRef.startsWith('Line '));
  assert.ok(a.steps.length >= 10, 'steps: ' + a.steps.length);
  for (const s of a.steps) assert.ok(s.text && s.ref.startsWith('Line '));
  assert.ok(a.expectedObservations.length >= 2);
  assert.ok(a.calculations.length >= 2, 'calculations: ' + a.calculations.length);
  assert.ok(a.controls.length >= 2, 'controls: ' + a.controls.length);
  assert.ok(a.safety.length >= 2, 'safety: ' + a.safety.length);
  assert.ok(a.concepts.some((c) => c.term === 'A260/A280 ratio'));
  assert.ok(a.concepts.some((c) => c.term === 'Gel electrophoresis'));
  assert.ok(a.assessmentTopics.length >= 2);
});

test('extraction: equipment — supported vs unsupported, with references', () => {
  const window = makeWindow();
  const M = window.LaboraManuals;
  const a = M.extractInfo(SAMPLE, 'sample-mbg-manual.txt');
  const byName = {};
  for (const e of a.equipment) byName[e.name.toLowerCase()] = e;
  // Supported: microcentrifuge -> centrifuge, Nanodrop -> spectro,
  // micropipette -> pipette, gel tank -> gel.
  const supportedIds = a.equipment.filter((e) => e.supported).map((e) => e.registryId);
  assert.ok(supportedIds.includes('centrifuge'), 'centrifuge not found: ' + supportedIds);
  assert.ok(supportedIds.includes('spectro'), 'spectro (Nanodrop) not found: ' + supportedIds);
  assert.ok(supportedIds.includes('pipette'), 'pipette not found: ' + supportedIds);
  assert.ok(supportedIds.includes('gel'), 'gel not found: ' + supportedIds);
  // Unsupported: flow cytometer must be present and labelled unsupported.
  const flow = a.equipment.find((e) => /flow cytometer/i.test(e.name));
  assert.ok(flow, 'flow cytometer not extracted: ' + JSON.stringify(a.equipment.map((e) => e.name)));
  assert.equal(flow.supported, false);
  assert.equal(flow.modelType, 'conceptual');
  assert.ok(flow.ref.startsWith('Line '));
  assert.ok(flow.explanation && flow.explanation.length > 10);
});

test('generating a virtual lab from the sample manual produces a valid spec', () => {
  const window = makeWindow();
  const M = window.LaboraManuals;
  const a = M.extractInfo(SAMPLE, 'sample-mbg-manual.txt');
  const spec = M.buildSpec(a, SAMPLE, {});
  const check = M.validateSpec(spec);
  assert.equal(check.valid, true, 'validateSpec errors: ' + check.errors.join('; '));
  assert.equal(check.errors.length, 0);
  assert.equal(spec.schemaVersion, M.SPEC_VERSION);
  assert.ok(spec.title.includes('DNA Extraction'));
  assert.equal(spec.discipline, 'molecular biology');
  assert.ok(spec.steps.length >= 10);
  assert.ok(spec.steps.every((s) => s.source === 'from your manual'), 'steps must be marked from your manual');
  assert.ok(spec.equipment.every((e) => window.LaboraRegistry.isSimulated(e.registryId)), 'all spec equipment must be simulated');
  assert.ok(spec.equipment.some((e) => e.registryId === 'spectro'));
  assert.ok(spec.unsupported.some((u) => /flow cytometer/i.test(u.name)), 'unsupported list must include the flow cytometer');
  assert.ok(spec.unsupported.every((u) => u.explanation), 'unsupported items need an explanation');
  assert.ok(spec.calculators.some((c) => c.id === 'a260'), 'a260 calculator should link: ' + JSON.stringify(spec.calculators));
  assert.ok(spec.molecularView.some((m) => m.id === 'gel'), 'gel molecular view should link');
  assert.ok(spec.quizzes.preLab.length >= 1, 'pre-lab quiz empty');
  assert.ok(spec.quizzes.postLab.length >= 1, 'post-lab quiz empty');
  for (const kind of ['preLab', 'postLab']) {
    for (const q of spec.quizzes[kind]) {
      assert.ok(q.options.length >= 3);
      assert.ok(q.answerIndex >= 0 && q.answerIndex < q.options.length);
      // Correct answer is drawn from the manual text (whitespace-normalised:
      // a sentence may wrap across lines in the raw manual).
      const flatSample = SAMPLE.replace(/\s+/g, ' ');
      assert.ok(flatSample.includes(q.options[q.answerIndex]), 'quiz answer not from manual text: ' + q.options[q.answerIndex]);
    }
  }
  assert.ok(spec.resultsWorkspace.fields.some((f) => f.key === 'a260'));
});

test('validateSpec rejects bad specs', () => {
  const window = makeWindow();
  const M = window.LaboraManuals;
  const a = M.extractInfo(SAMPLE, 'sample-mbg-manual.txt');
  const good = M.buildSpec(a, SAMPLE, {});
  assert.equal(M.validateSpec(good).valid, true);
  const badId = JSON.parse(JSON.stringify(good));
  badId.equipment.push({ registryId: 'hplc', name: 'HPLC', modelType: 'conceptual' });
  assert.equal(M.validateSpec(badId).valid, false, 'conceptual equipment must fail validation');
  const badCalc = JSON.parse(JSON.stringify(good));
  badCalc.calculators.push({ id: 'not-a-calculator', title: 'Fake' });
  assert.equal(M.validateSpec(badCalc).valid, false, 'unknown calculator must fail validation');
  const noTitle = JSON.parse(JSON.stringify(good));
  noTitle.title = '   ';
  assert.equal(M.validateSpec(noTitle).valid, false, 'empty title must fail validation');
  const noSteps = JSON.parse(JSON.stringify(good));
  noSteps.steps = [];
  assert.equal(M.validateSpec(noSteps).valid, false, 'empty steps must fail validation');
});

test('UI: render + analyse + generate shows Enter My Virtual Lab', async () => {
  const window = makeWindow();
  const { document } = window;
  const M = window.LaboraManuals;
  M.render();
  // Upload path is exercised at the DOM level via the paste box.
  document.querySelector('.manual-paste').value = SAMPLE;
  document.querySelector('.manual-paste-btn').click();
  await new Promise((r) => setTimeout(r, 50));
  const analyseBtn = document.querySelector('[data-analyse]');
  assert.ok(analyseBtn, 'no Analyse button after paste-upload');
  analyseBtn.click();
  await new Promise((r) => setTimeout(r, 50));
  // Preview fields present, with section references visible.
  assert.ok(document.querySelector('#m-title'), 'editable title missing');
  assert.ok(document.querySelector('#m-disc'), 'discipline select missing');
  assert.ok(document.querySelector('#m-steps'), 'editable steps missing');
  assert.ok(document.querySelector('#manual-analysis').textContent.includes('Line '), 'preview must show line references');
  assert.ok(document.querySelector('#manual-analysis').textContent.includes('Unsupported'), 'preview must flag unsupported equipment');
  document.querySelector('#m-generate').click();
  await new Promise((r) => setTimeout(r, 50));
  const enterBtn = document.querySelector('#m-enter');
  assert.ok(enterBtn, '"Enter My Virtual Lab" button missing after generate');
  assert.equal(enterBtn.textContent.trim().startsWith('Enter My Virtual Lab'), true);
  // The generated lab lists the flow cytometer as unsupported, never simulated.
  assert.ok(document.querySelector('#manual-lab').textContent.includes('Unsupported — conceptual explanation only'));
  enterBtn.click();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(document.querySelector('#m-session').textContent.includes('guided session'), 'guided session did not open');
  assert.ok(document.querySelector('#m-session').textContent.includes('Pre-lab quiz'), 'pre-lab quiz missing from session');
});

test('UI: image upload states OCR is not available (no fake OCR)', async () => {
  const window = makeWindow();
  const { document } = window;
  // extractFromFile with an image File returns imageOnly (no text).
  const file = new window.File([new Uint8Array([137, 80, 78, 71])], 'gel.png', { type: 'image/png' });
  const out = await window.LaboraManuals.extractFromFile(file);
  assert.equal(out.imageOnly, true);
  assert.equal(out.text, '');
});

test('UI: empty file is rejected with a clear error', async () => {
  const window = makeWindow();
  const file = new window.File([], 'empty.txt', { type: 'text/plain' });
  await assert.rejects(window.LaboraManuals.extractFromFile(file), /empty/i);
  const bad = new window.File(['hello'], 'notes.md', { type: 'text/markdown' });
  await assert.rejects(window.LaboraManuals.extractFromFile(bad), /accepts PDF, DOCX, TXT/);
});
