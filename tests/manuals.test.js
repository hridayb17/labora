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

test('docLabel: duplicate names get a distinguishing date/size, unique names stay plain', () => {
  const window = makeWindow();
  const M = window.LaboraManuals;
  assert.equal(typeof M.docLabel, 'function');
  const a = { id: 'doc-1', name: 'Pasted manual', size: 1200, createdAt: '2026-11-28T10:00:00.000Z' };
  const b = { id: 'doc-2', name: 'Pasted manual', size: 3400, createdAt: '2026-11-28T15:30:00.000Z' };
  const solo = { id: 'doc-3', name: 'kinetics.pdf', size: 500, createdAt: '2026-11-28T09:00:00.000Z' };
  const docs = [a, b, solo];
  assert.equal(M.docLabel(solo, docs), 'kinetics.pdf', 'unique name shown unchanged');
  const la = M.docLabel(a, docs);
  const lb = M.docLabel(b, docs);
  assert.notEqual(la, lb, 'two documents called "Pasted manual" must be distinguishable');
  assert.match(la, /Pasted manual/);
  assert.match(la, /1\.2 KB/, 'size distinguishes the documents');
  assert.match(lb, /3\.3 KB/);
});

test('microbiology sample manual extracts into a valid spec (growth curve)', () => {
  const window = makeWindow();
  const M = window.LaboraManuals;
  const MICRO = fs.readFileSync(path.join(ROOT, 'samples', 'sample-micr-growth-curve.txt'), 'utf8');
  const a = M.extractInfo(MICRO, 'sample-micr-growth-curve.txt');
  const spec = M.buildSpec(a, MICRO, {});
  const check = M.validateSpec(spec);
  assert.equal(check.valid, true, 'validateSpec errors: ' + check.errors.join('; '));
  assert.ok(spec.title.includes('Growth Curve'), 'title: ' + spec.title);
  assert.equal(spec.discipline, 'microbiology');
  assert.ok(spec.steps.length >= 8, 'steps: ' + spec.steps.length);
  assert.ok(spec.equipment.some((e) => e.registryId === 'spectro'), 'spectrophotometer (OD600) should link');
  assert.ok(spec.calculators.some((c) => c.id === 'serial'), 'serial dilution calculator should link');
  assert.ok(spec.calculators.some((c) => c.id === 'dilution'), 'dilution calculator should link');
  assert.ok(spec.quizzes.preLab.length >= 1, 'pre-lab quiz empty');
  assert.ok(spec.quizzes.postLab.length >= 1, 'post-lab quiz empty');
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

// Regression tests for v2.0.1 (live verification of v2.0.0-phase1):
//   * "Objective:" on the same line as its text was discarded whole —
//     the heading line was consumed as a heading and the text after
//     the label never reached the objectives list.
//   * a workflow step mentioning a safety word ("…to remove residual
//     ethanol") was filed under Safety instead of the workflow.
//   * first load showed the red "Manuals did not finish loading"
//     banner because render() filled #manual-list only after a promise.
const INLINE_MANUAL = [
  'MBG*3350 — Lab 2: Plasmid DNA Miniprep',
  '',
  'Objective: Extract plasmid DNA from E. coli cells',
  'and measure its concentration by UV spectrophotometry.',
  '',
  '**Aim:** Learn how alkaline lysis releases plasmid DNA.',
  '',
  'Background',
  'Plasmid DNA is small and circular. Alkaline lysis breaks open the cells and denatures the DNA, and neutralisation lets the plasmid DNA renature while chromosomal DNA stays tangled with proteins.',
  '',
  'Safety',
  'Wear gloves, safety goggles and a lab coat. The lysis buffer is an irritant — avoid skin contact and work in a fume hood if instructed.',
  '2. Bind DNA to a spin column and wash with ethanol-containing buffer.',
  '',
  'Procedure',
  '1. Resuspend the cell pellet in 250 uL of resuspension buffer.',
  '2. Bind DNA to a spin column and wash with ethanol-containing buffer.',
  '3. Elute the DNA with 50 uL of elution buffer.',
  '',
  'Expected Results',
  'You should recover plasmid DNA with an A260/A280 ratio between 1.7 and 1.9.',
].join('\n');

const NO_SAFETY_SECTION_MANUAL = [
  'MBG*3350 — Lab 3: DNA Extraction',
  '',
  'Wear gloves and safety goggles when handling the DNA stain.',
  '',
  'Procedure',
  '1. Dry spin the column for 2 minutes to remove residual ethanol.',
  '2. Elute the DNA with 50 uL of elution buffer.',
  '',
  'Expected Results',
  'The A260/A280 ratio should be between 1.7 and 1.9.',
].join('\n');

test('regression v2.0.1: inline "Objective:" / "**Aim:**" lines are captured as objectives', () => {
  const window = makeWindow();
  const a = window.LaboraManuals.extractInfo(INLINE_MANUAL, 'inline-manual.txt');
  const objText = a.objectives.map((o) => o.text).join(' ');
  assert.ok(objText.includes('Extract plasmid DNA from E. coli cells'), 'objective text after "Objective:" missing: ' + objText);
  assert.ok(objText.includes('and measure its concentration by UV spectrophotometry'), 'multi-line objective continuation missing: ' + objText);
  assert.ok(objText.includes('Learn how alkaline lysis releases plasmid DNA'), 'bold "**Aim:**" text missing: ' + objText);
  assert.ok(a.objectives.length >= 2, 'expected >=2 objectives, got ' + a.objectives.length);
  for (const o of a.objectives) assert.ok(o.ref.startsWith('Line '), 'objective missing line ref');
});

test('regression v2.0.1: workflow steps are never filed under Safety', () => {
  const window = makeWindow();
  const M = window.LaboraManuals;
  // Explicit safety section + a stray copy of a workflow step under it.
  const a = M.extractInfo(INLINE_MANUAL, 'inline-manual.txt');
  const safetyText = a.safety.map((s) => s.text).join(' ');
  assert.ok(safetyText.includes('Wear gloves'), 'PPE safety text missing from Safety: ' + safetyText);
  assert.ok(safetyText.includes('irritant'), 'irritant safety text missing from Safety: ' + safetyText);
  assert.ok(!safetyText.includes('Bind DNA to a spin column'), 'workflow step leaked into Safety: ' + safetyText);
  assert.ok(!safetyText.includes('ethanol-containing'), 'ethanol workflow step leaked into Safety: ' + safetyText);
  // The step itself must still be in the workflow.
  assert.ok(a.steps.some((s) => s.text.includes('Bind DNA to a spin column')), 'ethanol step missing from workflow');
  // No safety section at all: the keyword fallback must take the PPE
  // line and skip the numbered ethanol step.
  const b = M.extractInfo(NO_SAFETY_SECTION_MANUAL, 'no-safety-section.txt');
  const safetyB = b.safety.map((s) => s.text).join(' ');
  assert.ok(safetyB.includes('Wear gloves and safety goggles'), 'PPE line missing from fallback Safety: ' + safetyB);
  assert.ok(!safetyB.includes('Dry spin the column'), 'numbered ethanol step leaked into fallback Safety: ' + safetyB);
  assert.ok(b.steps.some((s) => s.text.includes('Dry spin the column')), 'dry-spin step missing from workflow');
});

test('regression v2.0.1: render() fills the document list synchronously', () => {
  const window = makeWindow();
  const { document } = window;
  const M = window.LaboraManuals;
  M.render();
  // Synchronously, before any promise resolves: both hosts must be
  // non-empty, or core.js checkModules() (which runs synchronously
  // right after renderAllModules in init) flags Manuals as not finished
  // loading and shows the red banner on first load.
  assert.ok(document.querySelector('#manual-upload').innerHTML.trim().length > 0, '#manual-upload empty immediately after render()');
  const list = document.querySelector('#manual-list');
  assert.ok(list.innerHTML.trim().length > 0, '#manual-list empty immediately after render()');
  assert.ok(list.textContent.includes('No documents yet'), 'list should show the empty state synchronously, got: ' + list.textContent);
});
