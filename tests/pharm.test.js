// Pharmaceutical Sciences round (v2.3.0) tests — run with:
//   node --test tests/pharm.test.js
// Covers the pharm contract:
//   * Toolkit: dose preparation (C1V1=C2V2 for a dose), % w/v and % w/w
//     (reusing the Percentage Solutions maths, not a second copy),
//     molarity of a formulation, dissolution % released, dose/volume
//     conversions, quantity-to-prepare — each with a known-answer case
//     and honest invalid-input failures
//   * Dissolution Tester: first-order model curve points from the
//     defined parameters, sampling times, both formulations, registry
//     entry, and the live panel (curve + sampling table)
//   * Drug–receptor interaction in Molecular View: Hill dose–response
//     values, competitive vs non-competitive antagonism, schematic
//     labelling, step-by-step explanations
//   * Pharmacokinetics concepts: worked-example arithmetic checks out
//     (AUC trapezoidal total, half-life, bioavailability, clearance,
//     volume of distribution); explanation-only entries say so
//   * Pharmaceutical Sciences as a department: equipment library
//     filter (dissolution + titration/chromatography/spectrophotometry),
//     concepts discipline filter, course suggestion; no clinical,
//     pre-med, MCAT or dosing-advice content anywhere
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const approx = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);
const SRC = {
  analyze: fs.readFileSync(path.join(ROOT, 'analyze.js'), 'utf8'),
  instruments: fs.readFileSync(path.join(ROOT, 'instruments.js'), 'utf8'),
  registry: fs.readFileSync(path.join(ROOT, 'registry.js'), 'utf8'),
  concepts: fs.readFileSync(path.join(ROOT, 'concepts.js'), 'utf8'),
};

function loadTK() {
  const sb = { console, window: {}, module: { exports: {} } };
  sb.window.Labora = { saveNote() {}, toast() {}, state: {} };
  vm.createContext(sb);
  vm.runInContext(SRC.analyze, sb);
  return sb.module.exports;
}
const TK = loadTK();

function expectErr(res) {
  assert.equal(res.error, true, 'expected an honest error, got: ' + res.result);
  assert.equal(res.working.length, 0);
}

function baseLabora(window) {
  return {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show(sec) { window.__lastSection = sec; },
    makeDraggable() {}, dropZone() {},
  };
}

function makeInstrumentsWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="instrument-list"></div><div id="instrument-stage"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  window.Labora = baseLabora(window);
  vm.createContext(window);
  vm.runInContext(SRC.registry, window);
  vm.runInContext(SRC.instruments, window);
  return window;
}

function makeMolWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="mol-list"></div><div id="mol-stage"></div>' +
    '<div id="gel-scan"></div><div id="r-lab"></div><div id="toolkit"></div><div id="quiz"></div>' +
    '<div id="instrument-list"></div><div id="instrument-stage"></div>' +
    '<div id="exp-list"></div><div id="exp-stage"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = baseLabora(window);
  vm.createContext(window);
  vm.runInContext(SRC.registry, window);
  vm.runInContext(SRC.instruments, window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'experiments.js'), 'utf8'), window);
  vm.runInContext(SRC.analyze, window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'manuals.js'), 'utf8'), window);
  window.LaboraAnalyze.render();
  return window;
}

function makeConceptsWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="concepts"></div><div id="toast"></div></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  window.__shown = [];
  window.Labora = baseLabora(window);
  window.Labora.show = (sec, sub) => { window.__shown.push([sec, sub]); };
  window.LaboraInstruments = { open(id) { window.__openedInstrument = id; } };
  window.LaboraAnalyze = { openMol(id) { window.__openedMol = id; } };
  vm.createContext(window);
  vm.runInContext(SRC.concepts, window);
  return window;
}

function makeToolkitWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="load-error" style="display:none"></div>' +
    '<div id="toast"></div><div id="xp-badge"></div>' +
    '<section id="sec-learn" class="page"><div id="toolkit"></div></section>' +
    '<section id="sec-analyse" class="page"><div id="gel-scan"></div><div id="results-analyzer"></div><div id="r-lab"></div></section>' +
    '<div id="mol-list"></div><div id="mol-stage"></div><div id="quiz"></div>' +
    '</body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.LaboraAuth = { user: null };
  vm.createContext(window);
  for (const f of ['core.js', 'analyze.js', 'results.js', 'courses.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), window);
  }
  window.Labora.state.notes = [];
  window.LaboraAnalyze.render();
  window.LaboraResults.render();
  return window;
}

/* ---------------- 1. Pharmaceutical Toolkit calculators ---------------- */

test('dose preparation: C1V1=C2V2 for a dose, with check', () => {
  const r = TK.doseDilution({ strength: 50, dose: 250, finalVol: 10 });
  assert.ok(approx(r.value, 5, 1e-9), 'stock volume 250/50 = 5 mL');
  assert.ok(approx(r.diluentMl, 5, 1e-9), 'diluent 10 - 5 = 5 mL');
  assert.match(r.result, /5\.00 mL of stock/);
  assert.match(r.working.join(' '), /250 mg ÷ 50 mg\/mL = 5\.00 mL/);
  assert.match(r.working.join(' '), /25\.00 mg\/mL/); // check line
});

test('dose preparation: invalid input fails honestly', () => {
  expectErr(TK.doseDilution({ strength: 0, dose: 250, finalVol: 10 }));
  expectErr(TK.doseDilution({ strength: 50, dose: -5, finalVol: 10 }));
  expectErr(TK.doseDilution({ strength: 50, dose: 250, finalVol: 0 }));
  // Dose needs 12 mL of stock but the final volume is only 10 mL.
  const r = TK.doseDilution({ strength: 50, dose: 600, finalVol: 10 });
  expectErr(r);
  assert.match(r.result, /12\.00 mL/);
});

test('% w/v and % w/w reuse the Percentage Solutions maths', () => {
  // Make-up: 0.9% w/v in 500 mL needs 4.50 g.
  const m = TK.pharmPercent({ kind: 'w/v', task: 'makeup', pct: 0.9, target: 500 });
  assert.match(m.result, /4\.50 g/);
  // Percentage: 5 g in 100 g is 5.00% w/w.
  const p = TK.pharmPercent({ kind: 'w/w', task: 'percent', solute: 5, total: 100 });
  assert.match(p.result, /5\.00% w\/w/);
  // Same numbers as the general calculator on identical inputs.
  assert.equal(TK.pharmPercent({ kind: 'w/v', task: 'makeup', pct: 0.9, target: 500 }).result,
    TK.percentSolution({ kind: 'w/v', task: 'makeup', pct: 0.9, target: 500 }).result);
  // % v/v is not this calculator's job — it is refused, not silently done.
  expectErr(TK.pharmPercent({ kind: 'v/v', task: 'percent', solute: 5, total: 100 }));
  expectErr(TK.pharmPercent({ kind: 'w/v', task: 'makeup', pct: 120, target: 500 }));
  // No second implementation: one % w/v/w/w entry point in the source.
  assert.ok(!SRC.analyze.includes("id: 'percentsol-pharm'"), 'no duplicate % solutions calculator');
});

test('molarity of a formulation: mass, molar mass, volume', () => {
  // 58.44 mg NaCl (MW 58.44) in 100 mL = 0.01 M = 10.00 mM.
  const r = TK.formulationMolarity({ massMg: 58.44, mw: 58.44, volMl: 100 });
  assert.ok(approx(r.value, 0.01, 1e-9));
  assert.match(r.result, /10\.00 mM/);
  assert.match(r.working.join(' '), /1\.000e-3 mol/);
  expectErr(TK.formulationMolarity({ massMg: 0, mw: 58.44, volMl: 100 }));
  expectErr(TK.formulationMolarity({ massMg: 58.44, mw: 0, volMl: 100 }));
  expectErr(TK.formulationMolarity({ massMg: 58.44, mw: 58.44, volMl: -1 }));
});

test('dissolution % released', () => {
  const r = TK.dissolutionPct({ dissolvedMg: 85, labelMg: 100 });
  assert.ok(approx(r.value, 85, 1e-9));
  assert.match(r.result, /85\.0%/);
  assert.match(r.working.join(' '), /85 ÷ 100/);
  expectErr(TK.dissolutionPct({ dissolvedMg: 85, labelMg: 0 }));
  expectErr(TK.dissolutionPct({ dissolvedMg: -1, labelMg: 100 }));
  // Dissolved more than the tablet contains: impossible, refused.
  expectErr(TK.dissolutionPct({ dissolvedMg: 120, labelMg: 100 }));
});

test('dose/volume conversions, both directions', () => {
  const v = TK.doseVolume({ mode: 'dose-to-vol', strength: 50, dose: 250 });
  assert.ok(approx(v.value, 5, 1e-9));
  assert.match(v.result, /5\.00 mL/);
  const d = TK.doseVolume({ mode: 'vol-to-dose', strength: 50, vol: 5 });
  assert.ok(approx(d.value, 250, 1e-9));
  assert.match(d.result, /250\.0 mg/);
  expectErr(TK.doseVolume({ mode: 'dose-to-vol', strength: 0, dose: 250 }));
  expectErr(TK.doseVolume({ mode: 'dose-to-vol', strength: 50, dose: 0 }));
  expectErr(TK.doseVolume({ mode: 'vol-to-dose', strength: 50, vol: 0 }));
});

test('quantity to prepare for a batch, with overage', () => {
  // 100 doses × 250 mg, +5% overage = 26,250 mg = 26.25 g.
  const r = TK.batchQty({ doses: 100, doseMg: 250, overage: 5 });
  assert.ok(approx(r.value, 26250, 1e-9));
  assert.match(r.result, /26250 mg \(26\.25 g\)/);
  assert.match(r.working.join(' '), /25000/);
  const noOver = TK.batchQty({ doses: 10, doseMg: 100, overage: 0 });
  assert.ok(approx(noOver.value, 1000, 1e-9));
  expectErr(TK.batchQty({ doses: 0, doseMg: 250, overage: 5 }));
  expectErr(TK.batchQty({ doses: 2.5, doseMg: 250, overage: 5 }));
  expectErr(TK.batchQty({ doses: 100, doseMg: 250, overage: 150 }));
});

test('pharm calculators are educational only: no dosing advice in the source', () => {
  assert.ok(!SRC.analyze.includes('mg/kg'), 'no weight-based dosing in the Toolkit');
  assert.ok(!/take \d+ ?mg/i.test(SRC.analyze), 'no "take N mg" instruction anywhere');
  assert.match(SRC.analyze, /not a dosing recommendation/);
  assert.match(SRC.analyze, /Educational calculation only/);
});

/* ---------------- 2. Dissolution Tester ---------------- */

test('dissolution model: curve points from the defined parameters', () => {
  const window = makeInstrumentsWindow();
  const M = window.LaboraInstruments.Models;
  const A = M.DISSOL_FORMULATIONS[0];
  const B = M.DISSOL_FORMULATIONS[1];
  assert.equal(A.qmax, 100); assert.equal(A.k, 0.35);
  assert.equal(B.qmax, 95); assert.equal(B.k, 0.08);
  // % = Qmax × (1 − e^(−k·t)).
  assert.ok(approx(M.dissolPctAt(5, A), 82.6, 0.05));
  assert.ok(approx(M.dissolPctAt(10, A), 97.0, 0.05));
  assert.ok(approx(M.dissolPctAt(30, A), 100, 0.01));
  assert.ok(approx(M.dissolPctAt(5, B), 31.3, 0.05));
  assert.ok(approx(M.dissolPctAt(10, B), 52.3, 0.05));
  assert.ok(approx(M.dissolPctAt(30, B), 86.4, 0.05));
  assert.ok(approx(M.dissolPctAt(60, B), 94.2, 0.05));
  // Immediate-release is ahead of slower-release at every sample time.
  M.DISSOL_SAMPLE_TIMES_MIN.forEach((t) => {
    assert.ok(M.dissolPctAt(t, A) > M.dissolPctAt(t, B), 'A ahead of B at ' + t + ' min');
  });
  assert.deepEqual(Array.from(M.DISSOL_SAMPLE_TIMES_MIN), [5, 10, 15, 30, 45, 60]);
  assert.equal(M.dissolTable(A).length, 6);
  assert.equal(M.dissolPctAt(-1, A), null);
  assert.equal(M.DISSOL_PADDLE_RPM, 50);
  assert.equal(M.DISSOL_TEMP_C, 37);
});

test('dissolution registry entry is honest and fully-interactive', () => {
  const window = makeInstrumentsWindow();
  const rec = window.LaboraRegistry.get('dissolution');
  assert.ok(rec, 'registry entry exists');
  assert.equal(rec.modelType, 'fully-interactive');
  assert.equal(rec.section, 'lab');
  assert.equal(rec.discipline, 'pharmaceutical sciences');
  assert.ok(rec.supportedOperations.length >= 4, 'operations listed');
  assert.match(rec.assumptions, /not a measurement of a real tablet|not measurements of any real tablet/);
  assert.match(rec.assumptions, /Qmax/);
  assert.ok(window.LaboraRegistry.byName('paddle apparatus'), 'paddle apparatus alias resolves');
});

test('dissolution panel: live curve, sampling table, comparison, save', () => {
  const window = makeInstrumentsWindow();
  window.LaboraInstruments.render();
  window.LaboraInstruments.open('dissolution');
  const stage = window.document.querySelector('#instrument-stage');
  assert.match(stage.textContent, /Dissolution Tester/);
  assert.match(stage.textContent, /paddle/i);
  assert.match(stage.textContent, /900 mL phosphate buffer pH 6\.8/);
  assert.match(stage.textContent, /37 °C/);
  assert.match(stage.textContent, /50 rpm/);
  // Default time 30 min: A ~100.0%, B 86.4%.
  assert.match(stage.textContent, /100\.0%/);
  assert.match(stage.textContent, /86\.4%/);
  assert.ok(stage.querySelector('svg'), 'live % dissolved vs time curve renders');
  assert.match(stage.textContent, /Sampling time/);
  assert.match(stage.textContent, /5 min/);
  assert.match(stage.textContent, /60 min/);
  assert.match(stage.textContent, /not a measurement of a real tablet/);
  // Move the time slider to 10 min: A 97.0%, B 52.3%.
  const slider = stage.querySelector('input[type="range"]');
  assert.ok(slider, 'time slider present');
  slider.value = '10';
  slider.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(stage.textContent, /At 10 min/);
  assert.match(stage.textContent, /97\.0%/);
  assert.match(stage.textContent, /52\.3%/);
  // Save to Notebook works from the panel.
  const before = window.Labora.state.notes.length;
  const saveBtn = Array.prototype.slice.call(stage.querySelectorAll('button'))
    .filter((b) => /Save reading to Notebook/.test(b.textContent))[0];
  assert.ok(saveBtn, 'save button present');
  saveBtn.click();
  assert.equal(window.Labora.state.notes.length, before + 1);
});

/* ---------------- 3. Drug–receptor interaction, Molecular View ---------------- */

test('Hill dose–response: values from the defined model', () => {
  const window = makeMolWindow();
  const A = window.LaboraAnalyze;
  assert.ok(A.hillResponse, 'Hill model exported for tests');
  // EC50 10 nM, Emax 100%, n = 1.
  assert.ok(approx(A.hillResponse(10, 10, 100, 1), 50, 1e-9), 'at EC50 response is half Emax');
  assert.ok(approx(A.hillResponse(30, 10, 100, 1), 75, 1e-9), '30 nM gives 75%');
  assert.ok(approx(A.hillResponse(90, 10, 100, 1), 90, 1e-9), '90 nM gives 90%');
  assert.ok(approx(A.hillResponse(0, 10, 100, 1), 0, 1e-9), 'no ligand, no response');
  // Competitive antagonist (30 nM, Ki 10 nM): EC50 10 → 40 nM.
  assert.ok(approx(A.hillResponse(30, 40, 100, 1), 42.857, 1e-3), 'competitive shift at 30 nM');
  assert.ok(approx(A.hillResponse(1000, 40, 100, 1), 96.15, 0.01), 'high dose still reaches ~Emax');
  // Non-competitive antagonist: Emax 50%, EC50 unchanged.
  assert.ok(approx(A.hillResponse(10, 10, 50, 1), 25, 1e-9));
  assert.ok(approx(A.hillResponse(1000, 10, 50, 1), 49.5, 0.01), 'ceiling stays at 50%');
  assert.deepEqual(JSON.parse(JSON.stringify(A.hillModel)), { ec50: 10, emax: 100, n: 1, antagNm: 30, kiNm: 10, noncompEmax: 50 });
});

test('receptor animation: schematic, steps, readout, deep link', () => {
  const window = makeMolWindow();
  assert.ok(window.LaboraAnalyze.molIds().includes('receptor'), 'receptor animation registered');
  assert.equal(window.LaboraAnalyze.openMol('receptor'), true);
  const stage = window.document.querySelector('#mol-stage');
  assert.match(stage.textContent, /Drug–receptor interaction/);
  assert.match(stage.textContent, /Educational schematic/);
  assert.match(stage.textContent, /not an experimentally determined structure/);
  assert.match(stage.textContent, /Hill/);
  assert.match(stage.textContent, /EC50 = 10 nM/);
  assert.match(stage.textContent, /competitive antagonist/);
  assert.match(stage.textContent, /non-competitive antagonist/);
  assert.match(stage.textContent, /not measurements from a real drug/);
  const steps = stage.querySelectorAll('.mol-steps li');
  assert.equal(steps.length, 4, 'four step-by-step explanations');
  assert.match(stage.textContent, /Two kinds of antagonism/);
  // The readout table shows all three curves.
  assert.match(stage.textContent, /Agonist alone/);
  // Molecular view lists it; Data view lists it too (data: true).
  const molBtn = Array.prototype.slice.call(window.document.querySelectorAll('#mol-view-switcher button'))
    .filter((b) => b.textContent.trim() === 'Molecular')[0];
  molBtn.click();
  assert.ok(Array.prototype.slice.call(window.document.querySelectorAll('#mol-list .card'))
    .some((c) => /Drug–receptor interaction/.test(c.textContent)), 'receptor listed under Molecular');
  const dataBtn = Array.prototype.slice.call(window.document.querySelectorAll('#mol-view-switcher button'))
    .filter((b) => b.textContent.trim() === 'Data')[0];
  dataBtn.click();
  assert.ok(Array.prototype.slice.call(window.document.querySelectorAll('#mol-list .card'))
    .some((c) => /Drug–receptor interaction/.test(c.textContent)), 'receptor listed under Data');
});

/* ---------------- 4. Pharmacokinetics concepts ---------------- */

test('PK concepts exist, are explanation-only, and their arithmetic checks out', () => {
  const window = makeConceptsWindow();
  const C = window.LaboraConcepts;
  const ids = ['half-life', 'cmax', 'auc', 'first-pass', 'bioavailability', 'clearance', 'volume-distribution'];
  ids.forEach((id) => {
    const e = C.byId(id);
    assert.ok(e, 'missing concept: ' + id);
    assert.ok(e.disciplines.includes('Pharmaceutical Sciences'), id + ' tagged Pharmaceutical Sciences');
    assert.equal(e.sim, false, id + ' is honestly explanation-only');
    assert.ok(e.formula && e.formula.example, id + ' has a worked example');
    assert.match(e.summary, /Labora has no instrument that measures a drug in a body/);
  });
  // AUC trapezoidal rule, recomputed from the stated data points.
  const pts = [[0, 0], [1, 42], [2, 68], [4, 55], [8, 30]];
  let auc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    auc += (pts[i][1] + pts[i + 1][1]) / 2 * (pts[i + 1][0] - pts[i][0]);
  }
  assert.ok(approx(auc, 369, 1e-9), 'trapezoidal AUC = 369 mg·h/L, got ' + auc);
  assert.match(C.byId('auc').formula.example, /369 mg·h\/L/);
  assert.match(C.byId('auc').formula.example, /21; 1–2 h:.*55; 2–4 h:.*123; 4–8 h:.*170/);
  // Half-life: 80 mg/L, t½ 4 h, 12 h → 10 mg/L; k = 0.693/4.
  assert.ok(approx(80 * Math.pow(0.5, 12 / 4), 10, 1e-9));
  assert.ok(approx(0.693 / 4, 0.173, 0.001));
  assert.match(C.byId('half-life').formula.example, /10 mg\/L/);
  // Cmax / Tmax from the same defined data.
  assert.equal(Math.max.apply(null, pts.map((p) => p[1])), 68);
  assert.match(C.byId('cmax').formula.example, /Cmax = 68 mg\/L and Tmax = 2 h/);
  // Bioavailability: 369/615 = 0.60.
  assert.ok(approx(369 / 615, 0.6, 1e-9));
  assert.match(C.byId('bioavailability').formula.example, /60%/);
  // Clearance: 500/369 = 1.36 L/h.
  assert.ok(approx(500 / 369, 1.36, 0.01));
  assert.match(C.byId('clearance').formula.example, /1\.36 L\/h/);
  // Volume of distribution: 500/25 = 20 L; t½ = 0.693×20/1.36 = 10.2 h.
  assert.ok(approx(500 / 25, 20, 1e-9));
  assert.ok(approx(0.693 * 20 / 1.36, 10.2, 0.05));
  assert.match(C.byId('volume-distribution').formula.example, /20 L/);
  assert.match(C.byId('volume-distribution').formula.example, /10\.2 h/);
  // First-pass: E = 0.6 → 40 mg of 100 mg survives.
  assert.ok(approx(100 * (1 - 0.6), 40, 1e-9));
  assert.match(C.byId('first-pass').formula.example, /40 mg reaches/);
  // Receptor worked example: 100×30/40 = 75%; competitive shift 42.9%.
  assert.ok(approx(100 * 30 / 40, 75, 1e-9));
  assert.ok(approx(100 * 30 / 70, 42.9, 0.05));
  assert.match(C.byId('receptor').formula.example, /42\.9%/);
  // Dissolution worked example: A 97.0% at 10 min, B 52.3%.
  assert.ok(approx(100 * (1 - Math.exp(-0.35 * 10)), 97.0, 0.05));
  assert.ok(approx(95 * (1 - Math.exp(-0.08 * 10)), 52.3, 0.05));
});

test('dissolution and receptor concepts link to their simulations', () => {
  const window = makeConceptsWindow();
  const C = window.LaboraConcepts;
  assert.equal(C.byId('dissolution').sim, true);
  assert.equal(C.byId('receptor').sim, true);
  const dissLinks = C.byId('dissolution').links.map((l) => l.type + ':' + l.id);
  assert.ok(dissLinks.includes('instrument:dissolution'));
  assert.ok(dissLinks.includes('toolkit:dissolution-pct'));
  const recLinks = C.byId('receptor').links.map((l) => l.type + ':' + l.id);
  assert.ok(recLinks.includes('mol:receptor'));
  assert.ok(recLinks.includes('toolkit:dose-volume'));
});

/* ---------------- 5. Pharmaceutical Sciences as a department ---------------- */

test('equipment library: Pharmaceutical Sciences filter surfaces the pharm bench', () => {
  const window = makeInstrumentsWindow();
  window.LaboraInstruments.render();
  const btn = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .filter((b) => b.getAttribute('data-cat') === 'Pharmaceutical Sciences')[0];
  assert.ok(btn, 'Pharmaceutical Sciences filter exists');
  assert.match(btn.textContent, /\(4\)/, 'filter counts dissolution + 3 shared instruments');
  btn.click();
  const shown = Array.prototype.slice.call(window.document.querySelectorAll('#instrument-list .ins-card'))
    .map((c) => c.querySelector('h3').textContent);
  assert.deepEqual(shown.sort(), ['Chromatography', 'Dissolution Tester', 'Spectrophotometer', 'Titration'].sort());
  // The shared instruments are still in their primary categories too.
  const allBtn = Array.prototype.slice.call(window.document.querySelectorAll('.ins-filter'))
    .filter((b) => b.getAttribute('data-cat') === 'All')[0];
  allBtn.click();
  assert.equal(window.document.querySelectorAll('#instrument-list .ins-card').length, 29);
});

test('concepts: Pharmaceutical Sciences discipline filter', () => {
  const window = makeConceptsWindow();
  window.LaboraConcepts.render();
  const disc = window.document.querySelector('#concepts-disc');
  assert.ok(Array.prototype.slice.call(disc.options).some((o) => o.value === 'Pharmaceutical Sciences'),
    'discipline filter lists Pharmaceutical Sciences');
  disc.value = 'Pharmaceutical Sciences';
  disc.dispatchEvent(new window.Event('change', { bubbles: true }));
  const shown = window.document.querySelectorAll('.concept-card');
  // 9 new entries + 6 tagged existing (dilutions, spectro, titration,
  // chromatography, standard curves, enzyme).
  assert.equal(shown.length, 15, 'pharm discipline shows 15 entries, got ' + shown.length);
  const titles = Array.prototype.slice.call(shown).map((c) => c.querySelector('h3').textContent);
  for (const want of ['Dissolution — how a tablet releases its drug', 'Drug–receptor interaction & dose–response',
    'Half-life (t½)', 'AUC — area under the curve', 'Bioavailability (F)', 'Titration, pH & acid–base',
    'Chromatography', 'Spectrophotometry & Beer–Lambert']) {
    assert.ok(titles.includes(want), 'missing in pharm filter: ' + want);
  }
});

test('course suggestions include Pharmaceutical Sciences', () => {
  const sb = { console, window: {}, module: { exports: {} } };
  sb.window.Labora = { state: { notes: [], events: [], progress: {} }, toast() {} };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'courses.js'), 'utf8'), sb);
  const names = sb.window.LaboraCourses.SUGGESTIONS.map((s) => s.name);
  assert.ok(names.includes('Pharmaceutical Sciences'), 'suggestion present');
  assert.equal(names.length, 12);
});

test('toolkit UI: six pharm cards render; calculate shows working + save; errors get no save', () => {
  const window = makeToolkitWindow();
  const doc = window.document;
  for (const id of ['dose-prep', 'pharm-percent', 'form-molarity', 'dissolution-pct', 'dose-volume', 'batch-qty']) {
    assert.ok(doc.querySelector('#tk-card-' + id), 'missing toolkit card: ' + id);
  }
  assert.equal(doc.querySelectorAll('#toolkit > .card').length, 31, '25 existing + 6 pharm cards');
  assert.equal(doc.querySelectorAll('#toolkit > .card.tk-advanced').length, 16, '13 existing + 3 pharm advanced');
  // Dose preparation with defaults: 5.00 mL of stock, working shown, save buttons appear.
  const card = doc.querySelector('#tk-card-dose-prep');
  card.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  const out = card.querySelector('.tk-out');
  assert.match(out.textContent, /5\.00 mL of stock/);
  assert.match(out.textContent, /Working:/);
  const saveBtns = out.querySelectorAll('button');
  assert.ok(Array.prototype.slice.call(saveBtns).some((b) => b.textContent === 'Save to Notebook'));
  assert.ok(Array.prototype.slice.call(saveBtns).some((b) => b.textContent === 'Save to course'));
  // Batch quantity with an invalid overage: error, no save buttons.
  const bq = doc.querySelector('#tk-card-batch-qty');
  bq.querySelector('#tk-batch-qty-overage').value = '150';
  bq.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  const bout = bq.querySelector('.tk-out');
  assert.match(bout.textContent, /between 0% and 100%/);
  assert.equal(bout.querySelectorAll('button').length, 0, 'errors are never saved');
});

test('no clinical or pre-med identity anywhere in the pharm additions', () => {
  const hay = SRC.analyze + SRC.instruments + SRC.concepts;
  for (const phrase of ['MCAT', 'medical school', 'admissions', 'volunteering', 'diagnos', 'treatment recommendation', 'patient dosing', 'take this dose']) {
    assert.ok(!hay.includes(phrase), 'pharm additions must not contain: ' + phrase);
  }
  // Lab AI stays "coming soon" — no AI endpoint, chat or fake AI content added.
  assert.ok(!SRC.analyze.includes('LaboraAI') && !/fetch\(['"]\/api\/ai/.test(SRC.analyze), 'no AI endpoint in analyze.js');
  assert.ok(!SRC.instruments.includes('LaboraAI'), 'no AI endpoint in instruments.js');
});

test('manuals know the new animations and calculators', () => {
  const window = makeMolWindow();
  const M = window.LaboraManuals;
  assert.ok(M.MOL_IDS.includes('receptor'), 'manuals know the receptor animation');
  assert.equal(M.MOL_IDS.length, 18);
  for (const id of ['dose-prep', 'pharm-percent', 'form-molarity', 'dissolution-pct', 'dose-volume', 'batch-qty']) {
    assert.ok(M.TOOLKIT_IDS.includes(id), 'manuals know calculator: ' + id);
  }
});
