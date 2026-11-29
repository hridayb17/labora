// Scientific Toolkit expansion (Phase 3 part 5) — run with:
//   node --test tests/toolkit.test.js
// Covers the part 5 contract:
//   * every NEW calculator's maths with at least one known-answer
//     case, plus invalid input that fails honestly (no invented
//     result)
//   * Beer–Lambert solves for any one variable; RCF converts in
//     both directions (rpm <-> x g)
//   * reuse: descriptive stats / regression / Lineweaver–Burk /
//     Beer–Lambert / unit conversion / charting agree with the
//     Results Analyzer, and magnification agrees with the
//     Microscope instrument's model — with local fallbacks giving
//     the same numbers when those modules did not load
//   * theoretical yield is NOT duplicated: the Stoichiometry
//     calculator already returns it
//   * standard curves are NOT duplicated: the Toolkit links to the
//     Results Analyzer instead
//   * UI: all 31 cards render (15 core + 16 advanced behind the
//     existing Beginner expander), Calculate shows formula +
//     working + units, Save to Notebook / Save to course work,
//     errors never get save buttons
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const approx = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);

// Fallback path: analyze.js alone, no Results Analyzer, no
// Instruments — the local fallbacks must give the same numbers.
function loadFallback() {
  const sb = { console, window: {}, module: { exports: {} } };
  sb.window.Labora = { saveNote() {}, toast() {}, state: {} };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'analyze.js'), 'utf8'), sb);
  return sb.module.exports;
}

// Reuse path: Results Analyzer + Instruments loaded first, so the
// Toolkit delegates to their real functions.
function loadReuse() {
  const sb = { console, window: {}, module: { exports: {} } };
  sb.window.Labora = { saveNote() {}, toast() {}, state: {} };
  sb.window.XLSX = undefined;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'results.js'), 'utf8'), sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'instruments.js'), 'utf8'), sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'analyze.js'), 'utf8'), sb);
  return { TK: sb.module.exports, R: sb.window.LaboraResults, Models: sb.window.LaboraInstruments.Models };
}

const TK = loadFallback();
const { TK: TKR, R, Models } = loadReuse();

function expectErr(res) {
  assert.equal(res.error, true, 'expected an honest error, got: ' + res.result);
  assert.equal(res.working.length, 0);
}

/* ---------------- molecular weight ---------------- */

test('molecular weight: known formulas, incl. brackets', () => {
  assert.ok(approx(TK.molWeight('H2SO4').value, 98.072, 1e-9));
  assert.ok(approx(TK.molWeight('C6H12O6').value, 180.156, 1e-9));
  assert.ok(approx(TK.molWeight('Ca(OH)2').value, 74.092, 1e-9));
  assert.ok(approx(TK.molWeight('NaCl').value, 58.44, 1e-9));
  assert.match(TK.molWeight('H2SO4').result, /98\.072/);
  assert.match(TK.molWeight('H2SO4').working.join(' '), /S × 1 = 1 × 32\.06/);
});

test('molecular weight: invalid input fails honestly', () => {
  expectErr(TK.molWeight(''));
  expectErr(TK.molWeight('Xx2')); // unknown element, named in the error
  assert.match(TK.molWeight('Xx2').result, /Xx/);
  expectErr(TK.molWeight('H2(O')); // unbalanced brackets
  expectErr(TK.molWeight('CuSO4·5H2O')); // hydrates not supported, said so
  assert.match(TK.molWeight('CuSO4·5H2O').result, /Hydrates/);
});

/* ---------------- percentage solutions ---------------- */

test('percentage solutions: % from amounts, and solute to weigh out', () => {
  const a = TK.percentSolution({ kind: 'w/v', task: 'percent', solute: 5, total: 100 });
  assert.match(a.result, /5\.00% w\/v/);
  const b = TK.percentSolution({ kind: 'w/v', task: 'makeup', pct: 0.9, target: 500 });
  assert.match(b.result, /4\.50 g/);
  const c = TK.percentSolution({ kind: 'v/v', task: 'percent', solute: 10, total: 200 });
  assert.match(c.result, /5\.00% v\/v/);
  const d = TK.percentSolution({ kind: 'w/w', task: 'makeup', pct: 20, target: 250 });
  assert.match(d.result, /50\.00 g/);
});

test('percentage solutions: invalid input fails honestly', () => {
  expectErr(TK.percentSolution({ kind: 'w/v', task: 'percent', solute: 5, total: 0 }));
  expectErr(TK.percentSolution({ kind: 'w/v', task: 'percent', solute: 150, total: 100 }));
  expectErr(TK.percentSolution({ kind: 'w/v', task: 'makeup', pct: 150, target: 100 }));
  expectErr(TK.percentSolution({ kind: 'w/v', task: 'makeup', pct: 5, target: 0 }));
});

/* ---------------- unit conversions ---------------- */

test('unit conversions: known answers across families', () => {
  assert.equal(TK.unitConvert(1, 'm', 'cm').value, 100);
  assert.equal(TK.unitConvert(2.5, 'm', 'cm').value, 250);
  assert.equal(TK.unitConvert(500, 'µL', 'mL').value, 0.5);
  assert.equal(TK.unitConvert(1, 'M', 'mM').value, 1000);
  assert.equal(TK.unitConvert(1, 'g', 'mg').value, 1000);
  assert.ok(approx(TK.unitConvert(25, '°C', '°F').value, 77, 1e-9));
  assert.ok(approx(TK.unitConvert(-273.15, '°C', 'K').value, 0, 1e-9));
  assert.ok(approx(TK.unitConvert(1, 'mg/mL', 'µg/mL').value, 1000, 1e-9));
  assert.equal(TK.unitConvert(5, 'mM', 'mM').value, 5);
});

test('unit conversions: cross-family fails honestly; reuse agrees with the Results Analyzer', () => {
  expectErr(TK.unitConvert(1, 'm', 'g'));
  expectErr(TK.unitConvert(NaN, 'm', 'cm'));
  for (const [v, f, t] of [[2.5, 'm', 'cm'], [25, '°C', '°F'], [1, 'M', 'µM'], [500, 'µL', 'mL'], [32, '°F', '°C'], [310, 'K', '°C']]) {
    const viaTK = TKR.unitConvert(v, f, t).value;
    const viaRA = R.convertUnit(v, { '°C': 'C', 'K': 'K', '°F': 'F' }[f] || f, { '°C': 'C', 'K': 'K', '°F': 'F' }[t] || t);
    assert.ok(approx(viaTK, viaRA, 1e-9), f + ' -> ' + t + ': toolkit ' + viaTK + ' vs analyzer ' + viaRA);
  }
});

/* ---------------- pH models ---------------- */

test('pH: pH from [H+], [H+] from pH, pOH, weak-acid approximation', () => {
  assert.match(TK.ph({ mode: 'h-to-ph', val: 1e-7 }).result, /pH = 7\.00/);
  assert.match(TK.ph({ mode: 'h-to-ph', val: 0.001 }).result, /pH = 3\.00/);
  assert.match(TK.ph({ mode: 'ph-to-h', val: 3 }).result, /1\.00e-3/);
  const poh = TK.ph({ mode: 'oh-to-poh', val: 1e-4 });
  assert.match(poh.result, /pOH = 4\.00/);
  assert.match(poh.result, /pH = 10\.00/);
  // Acetic acid, Ka 1.8e-5, 0.1 M: [H+] = sqrt(1.8e-6) = 1.34e-3, pH 2.87.
  const weak = TK.ph({ mode: 'weak-acid', val: 0.1, ka: 1.8e-5 });
  assert.match(weak.result, /2\.87/);
  assert.match(weak.result, /1\.34e-3/);
  assert.match(weak.working.join(' '), /Assumptions/);
});

test('pH: invalid input fails honestly; weak-acid warns when the approximation is weak', () => {
  expectErr(TK.ph({ mode: 'h-to-ph', val: 0 }));
  expectErr(TK.ph({ mode: 'h-to-ph', val: -1e-7 }));
  expectErr(TK.ph({ mode: 'ph-to-h', val: 20 }));
  expectErr(TK.ph({ mode: 'weak-acid', val: 0.1 })); // no Ka given
  expectErr(TK.ph({ mode: 'weak-acid', val: 0, ka: 1.8e-5 }));
  // Very dilute / strong-ish: dissociation > 5% earns a warning, not silence.
  const weak = TK.ph({ mode: 'weak-acid', val: 1e-4, ka: 1.8e-5 });
  assert.match(weak.working.join(' '), /more than 5% dissociated/);
});

/* ---------------- Beer–Lambert (solve for any variable) ---------------- */

test('Beer–Lambert: solves for c, A, ε and l', () => {
  const c = TK.beerSolve({ solve: 'c', abs: 0.62, eps: 55000, path: 1 });
  assert.ok(approx(c.value, 0.62 / 55000, 1e-12));
  assert.match(c.result, /11\.27 µM/);
  const A = TK.beerSolve({ solve: 'A', eps: 50000, c: 1e-5, path: 1 });
  assert.ok(approx(A.value, 0.5, 1e-12));
  const e = TK.beerSolve({ solve: 'eps', abs: 0.5, c: 1e-5, path: 1 });
  assert.ok(approx(e.value, 50000, 1e-9));
  const l = TK.beerSolve({ solve: 'l', abs: 0.5, eps: 50000, c: 1e-5 });
  assert.ok(approx(l.value, 1, 1e-12));
  // Reuse: the c case agrees with the Results Analyzer's beerLambert.
  assert.ok(approx(TKR.beerSolve({ solve: 'c', abs: 0.62, eps: 55000, path: 1 }).value, R.beerLambert(0.62, 55000, 1), 1e-12));
});

test('Beer–Lambert: invalid input fails honestly', () => {
  expectErr(TK.beerSolve({ solve: 'c', abs: 0.62, eps: 0, path: 1 }));
  expectErr(TK.beerSolve({ solve: 'c', abs: -0.1, eps: 55000, path: 1 }));
  expectErr(TK.beerSolve({ solve: 'c', abs: 0.62, eps: 55000, path: 0 }));
  expectErr(TK.beerSolve({ solve: 'l', abs: 0.5, eps: 50000, c: 0 }));
});

/* ---------------- RCF (both directions) ---------------- */

test('RCF: rpm -> x g and x g -> rpm round-trip', () => {
  const rcf = TK.rcfConvert({ dir: 'rpm-to-rcf', rpm: 12000, r: 8.5 });
  assert.ok(approx(rcf.value, 13684.32, 0.01));
  assert.match(rcf.result, /13,684/);
  const rpm = TK.rcfConvert({ dir: 'rcf-to-rpm', rcf: 13684.32, r: 8.5 });
  assert.ok(approx(rpm.value, 12000, 0.01));
});

test('RCF: invalid input fails honestly', () => {
  expectErr(TK.rcfConvert({ dir: 'rpm-to-rcf', rpm: 12000, r: 0 }));
  expectErr(TK.rcfConvert({ dir: 'rpm-to-rcf', rpm: -5, r: 8.5 }));
  expectErr(TK.rcfConvert({ dir: 'rcf-to-rpm', rcf: 0, r: 8.5 }));
});

/* ---------------- enzyme kinetics ---------------- */

test('Michaelis–Menten: v from Vmax, Km, [S]', () => {
  // At [S] = Km, v = Vmax/2 exactly.
  assert.ok(approx(TK.enzymeMM({ vmax: 50, km: 2, s: 2 }).value, 25, 1e-12));
  assert.ok(approx(TK.enzymeMM({ vmax: 50, km: 2, s: 0 }).value, 0, 1e-12));
  assert.ok(approx(TK.enzymeMM({ vmax: 100, km: 2, s: 8 }).value, 80, 1e-12));
  assert.match(TK.enzymeMM({ vmax: 50, km: 2, s: 2 }).working.join(' '), /steady state/);
});

test('Michaelis–Menten: invalid input fails honestly', () => {
  expectErr(TK.enzymeMM({ vmax: 0, km: 2, s: 2 }));
  expectErr(TK.enzymeMM({ vmax: 50, km: 0, s: 2 }));
  expectErr(TK.enzymeMM({ vmax: 50, km: 2, s: -1 }));
});

test('Lineweaver–Burk: recovers Vmax and Km from exact model data', () => {
  // Exact Michaelis–Menten data for Vmax 100, Km 2.
  const fit = TK.enzymeLB('1, 33.33\n2, 50\n4, 66.67');
  assert.ok(approx(fit.value.vmax, 100, 0.5));
  assert.ok(approx(fit.value.km, 2, 0.05));
  assert.ok(approx(fit.value.r2, 1, 0.001));
  // Reuse: agrees with the Results Analyzer's lineweaverBurk.
  const ra = R.lineweaverBurk([{ x: 1, y: 33.33 }, { x: 2, y: 50 }, { x: 4, y: 66.67 }]);
  assert.ok(approx(TKR.enzymeLB('1, 33.33\n2, 50\n4, 66.67').value.vmax, ra.vmax, 1e-9));
  assert.ok(approx(TKR.enzymeLB('1, 33.33\n2, 50\n4, 66.67').value.km, ra.km, 1e-9));
});

test('Lineweaver–Burk: invalid input fails honestly', () => {
  expectErr(TK.enzymeLB('2, 50')); // one point cannot fit a line
  expectErr(TK.enzymeLB('')); // nothing entered
  expectErr(TK.enzymeLB('1, -5\n2, 50')); // negative rate cannot be reciprocated
  expectErr(TK.enzymeLB('1, x\n2, 50')); // not a number
});

/* ---------------- GC content / reverse complement ---------------- */

test('GC content: %GC, length and Tm estimate', () => {
  const short = TK.gcContent('ATGCATGC');
  assert.ok(approx(short.value, 50, 1e-9));
  assert.match(short.result, /50\.0%/);
  assert.match(short.result, /Tm ≈ 24\.0 °C/); // Wallace rule, < 14 bases
  assert.match(short.working.join(' '), /Wallace rule/);
  assert.match(TK.gcContent('GGGGCCCC').result, /100\.0%/);
  // 20-mer, 10 GC: Tm = 64.9 + 41*(10-16.4)/20 = 51.78.
  const long = TK.gcContent('ATGCATGCATGCATGCATGC');
  assert.ok(approx(long.tm, 51.78, 0.01));
  assert.match(long.working.join(' '), /64\.9 \+ 41/);
});

test('GC content: invalid input fails honestly', () => {
  expectErr(TK.gcContent(''));
  expectErr(TK.gcContent('ATGB'));
  assert.match(TK.gcContent('ATGB').result, /B/);
  expectErr(TK.gcContent('AUGC')); // RNA base in a DNA calculator
});

test('reverse complement: known answers', () => {
  assert.equal(TK.reverseComplement('ATGC').value, 'GCAT');
  assert.equal(TK.reverseComplement('AAGCTT').value, 'AAGCTT'); // HindIII palindrome
  assert.equal(TK.reverseComplement('atgc').value, 'GCAT'); // lower case accepted
});

test('reverse complement: invalid input fails honestly', () => {
  expectErr(TK.reverseComplement(''));
  expectErr(TK.reverseComplement('ATX'));
});

/* ---------------- sequence statistics ---------------- */

test('sequence statistics: length, counts, %GC, molecular weight', () => {
  const dna = TK.seqStats('ATGCATGC', 'DNA');
  assert.match(dna.result, /8 nt/);
  assert.match(dna.result, /50\.0%/);
  // 2 x (313.21 + 304.20 + 329.21 + 289.18) = 2471.6 Da.
  assert.ok(approx(dna.value, 2471.6, 0.01));
  assert.match(dna.working.join(' '), /A=2, T=2, G=2, C=2/);
  assert.match(dna.working.join(' '), /single strand/);
  const rna = TK.seqStats('AUGC', 'RNA');
  assert.ok(approx(rna.value, 329.21 + 306.17 + 345.21 + 305.18, 0.01));
});

test('sequence statistics: invalid input fails honestly', () => {
  expectErr(TK.seqStats('', 'DNA'));
  expectErr(TK.seqStats('AUGC', 'DNA')); // U is not a DNA base
  expectErr(TK.seqStats('ATGC', 'RNA')); // T is not an RNA base
  expectErr(TK.seqStats('ATX', 'DNA'));
});

/* ---------------- descriptive statistics ---------------- */

test('descriptive statistics: classic dataset, incl. median', () => {
  // [2,4,4,4,5,5,7,9]: mean 5, median 4.5, sample SD 2.138, SEM 0.756.
  const d = TK.descStats('2,4,4,4,5,5,7,9');
  assert.ok(approx(d.value.mean, 5, 1e-9));
  assert.ok(approx(d.value.median, 4.5, 1e-9));
  assert.ok(approx(d.value.sd, 2.138, 0.001));
  assert.ok(approx(d.value.sem, 0.756, 0.001));
  assert.equal(d.value.n, 8);
  assert.equal(d.value.min, 2);
  assert.equal(d.value.max, 9);
  // Reuse: agrees with the Results Analyzer's describeStats.
  const ra = R.describeStats([2, 4, 4, 4, 5, 5, 7, 9]);
  const viaTK = TKR.descStats('2,4,4,4,5,5,7,9').value;
  assert.ok(approx(viaTK.mean, ra.mean, 1e-9));
  assert.ok(approx(viaTK.sd, ra.sd, 1e-9));
  assert.ok(approx(viaTK.sem, ra.sem, 1e-9));
  assert.equal(viaTK.n, ra.n);
});

test('descriptive statistics: n=1 has no SD/SEM (not invented as 0); bad input fails honestly', () => {
  const one = TK.descStats('7');
  assert.match(one.result, /SD\/SEM need n ≥ 2/);
  assert.equal(one.value.sd, null);
  assert.equal(one.value.sem, null);
  expectErr(TK.descStats(''));
  expectErr(TK.descStats('1, x, 3'));
  assert.match(TK.descStats('1, x, 3').result, /x/);
});

/* ---------------- linear regression ---------------- */

test('linear regression: slope, intercept, R² and prediction', () => {
  const fit = TK.linReg('0, 1\n1, 3\n2, 5\n3, 7', 4);
  assert.ok(approx(fit.value.slope, 2, 1e-9));
  assert.ok(approx(fit.value.intercept, 1, 1e-9));
  assert.ok(approx(fit.value.r2, 1, 1e-9));
  assert.match(fit.result, /at x = 4, y ≈ 9/);
  // Reuse: agrees with the Results Analyzer's linearRegression.
  const ra = R.linearRegression([0, 1, 2, 3], [1, 3, 5, 7]);
  const viaTK = TKR.linReg('0, 1\n1, 3\n2, 5\n3, 7').value;
  assert.ok(approx(viaTK.slope, ra.slope, 1e-9));
  assert.ok(approx(viaTK.r2, ra.r2, 1e-9));
});

test('linear regression: invalid input fails honestly', () => {
  expectErr(TK.linReg('1, 2')); // one point
  expectErr(TK.linReg('1, 2\n1, 3\n1, 4')); // constant x has no slope
  expectErr(TK.linReg(''));
  expectErr(TK.linReg('1, x\n2, 3'));
});

/* ---------------- graph generation ---------------- */

test('graph: small chart from x/y data, reusing the Results Analyzer chart', () => {
  const g = TKR.graph('0, 1\n1, 3\n2, 5\n3, 7', 'Concentration (µM)', 'Absorbance (AU)');
  assert.ok(g.html.includes('<svg'), 'SVG produced');
  assert.ok(g.html.includes('ra-chart-svg'), 'uses the Results Analyzer chartSVG when loaded');
  assert.ok(g.html.includes('Concentration'), 'x label on the chart');
  assert.match(g.result, /R² = 1/);
  // Fallback path (no Results Analyzer): still a labelled SVG.
  const f = TK.graph('0, 1\n1, 3\n2, 5\n3, 7', 'x', 'y');
  assert.ok(f.html.includes('<svg'));
  assert.ok(f.html.includes('Fit: y = '));
});

test('graph: invalid input fails honestly', () => {
  expectErr(TK.graph('', 'x', 'y'));
  expectErr(TK.graph('1, 2', 'x', 'y')); // one point cannot chart a line
});

/* ---------------- measurement uncertainty ---------------- */

test('measurement uncertainty: concentration from A with stated errors', () => {
  // c = 0.5/(50000*1) = 1e-5 M; relative = sqrt(0.02^2+0.02^2+0.01^2) = 0.03.
  const u = TK.uncertainty({ A: 0.5, dA: 0.01, eps: 50000, deps: 1000, l: 1, dl: 0.01 });
  assert.ok(approx(u.value, 1e-5, 1e-12));
  assert.ok(approx(u.sigma, 3e-7, 1e-12));
  assert.match(u.result, /10\.00 ± 0\.30 µM/);
  assert.match(u.working.join(' '), /add in quadrature/);
});

test('measurement uncertainty: invalid input fails honestly', () => {
  expectErr(TK.uncertainty({ A: 0, dA: 0.01, eps: 50000, deps: 1000, l: 1, dl: 0.01 }));
  expectErr(TK.uncertainty({ A: 0.5, dA: -0.01, eps: 50000, deps: 1000, l: 1, dl: 0.01 }));
  expectErr(TK.uncertainty({ A: 0.5, dA: 0.01, eps: 0, deps: 1000, l: 1, dl: 0.01 }));
});

/* ---------------- magnification ---------------- */

test('magnification: total magnification and field of view', () => {
  const m = TK.magnification({ objective: '40', eyepiece: 10, fieldNumber: 18 });
  assert.equal(m.value, 400);
  assert.ok(approx(m.fovUm, 45, 1e-9));
  assert.match(m.result, /400×/);
  assert.match(m.result, /45 µm/);
  const low = TK.magnification({ objective: '4', eyepiece: 10, fieldNumber: 18 });
  assert.equal(low.value, 40);
  assert.ok(approx(low.fovUm, 450, 1e-9));
  // Reuse: agrees with the Microscope instrument's model.
  assert.equal(Models.totalMagnification(40), 400);
  assert.equal(Models.fieldOfViewUm(400), 45);
  assert.equal(TKR.magnification({ objective: '40', eyepiece: 10, fieldNumber: 18 }).value, Models.totalMagnification(40));
});

test('magnification: invalid input fails honestly', () => {
  expectErr(TK.magnification({ objective: '0', eyepiece: 10, fieldNumber: 18 }));
  expectErr(TK.magnification({ objective: '40', eyepiece: 0, fieldNumber: 18 }));
  expectErr(TK.magnification({ objective: '40', eyepiece: 10, fieldNumber: 0 }));
});

/* ---------------- no duplicates: theoretical yield & standard curves ---------------- */

test('no duplicate calculators: theoretical yield lives in Stoichiometry, standard curves link out', () => {
  const src = fs.readFileSync(path.join(ROOT, 'analyze.js'), 'utf8');
  // Exactly one theoretical-yield computation (inside the Stoichiometry
  // calculator) — no second copy was added for part 5.
  const theoHits = (src.match(/Theoretical yield/g) || []).length;
  assert.ok(theoHits >= 1, 'stoichiometry still reports theoretical yield');
  assert.ok(!src.includes("id: 'theoyield'") && !src.includes('id: "theoyield"'), 'no standalone theoretical-yield calculator added');
  // Standard curves: a link card, not a second fit implementation.
  assert.ok(src.includes("id: 'stdcurve'"), 'standard-curve link card exists');
  assert.ok(src.includes('linkCard: true'), 'standard curve is a link card');
  assert.ok(!src.includes("id: 'stdcurve-calc'"), 'no duplicate standard-curve calculator');
});

/* ---------------- UI ---------------- */

function makeWindow() {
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

test('UI: all 31 toolkit cards render — 15 core, 16 behind the Beginner expander', () => {
  const window = makeWindow();
  const cards = window.document.querySelectorAll('#toolkit > .card');
  assert.equal(cards.length, 31, '10 existing + 14 new calculators + 1 link card + 6 pharm calculators');
  const advanced = window.document.querySelectorAll('#toolkit > .card.tk-advanced');
  assert.equal(advanced.length, 16);
  assert.equal(cards.length - advanced.length, 15);
  const toggle = window.document.querySelector('.tk-adv-toggle');
  assert.ok(toggle, 'Advanced expander exists');
  assert.match(toggle.textContent, /16 more calculators/);
  // Expander toggles the existing Beginner pattern (body.show-adv).
  toggle.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.ok(window.document.body.classList.contains('show-adv'));
  toggle.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.ok(!window.document.body.classList.contains('show-adv'));
  // No load-error banner.
  const banner = window.document.querySelector('#load-error');
  assert.ok(banner.style.display === 'none' || banner.innerHTML.trim() === '');
  // Every calculator card has a Calculate button; the link card has
  // an Open button instead.
  window.document.querySelectorAll('#toolkit > .card').forEach((card) => {
    if (card.id === 'tk-card-stdcurve') {
      assert.ok(card.querySelector('[data-open-ra]'), 'standard-curve card links out');
    } else {
      assert.ok(card.querySelector('[data-calc]'), card.id + ' has Calculate');
    }
  });
});

test('UI: calculate shows result + working; Save to Notebook saves it; errors get no save buttons', () => {
  const window = makeWindow();
  const doc = window.document;
  const card = doc.querySelector('#tk-card-molweight');
  card.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  const out = card.querySelector('.tk-out');
  assert.match(out.textContent, /98\.072/);
  assert.match(out.textContent, /Working:/);
  const saveBtns = out.querySelectorAll('button');
  assert.ok([...saveBtns].some((b) => b.textContent === 'Save to Notebook'), 'Save to Notebook appears');
  assert.ok([...saveBtns].some((b) => b.textContent === 'Save to course'), 'Save to course appears');
  const before = window.Labora.state.notes.length;
  [...saveBtns].find((b) => b.textContent === 'Save to Notebook')
    .dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.equal(window.Labora.state.notes.length, before + 1);
  assert.match(window.Labora.state.notes[0].title, /Molecular weight/);
  assert.match(window.Labora.state.notes[0].body, /98\.072/);
  // Save to course with no course picked says so honestly.
  [...saveBtns].find((b) => b.textContent === 'Save to course')
    .dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(doc.querySelector('#toast').textContent, /Pick a course first/);
  // An invalid calculation shows the error and no save buttons.
  doc.querySelector('#tk-molweight-formula').value = 'Xx2';
  card.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(card.querySelector('.tk-out').textContent, /not in the table/);
  assert.equal(card.querySelectorAll('.tk-out button').length, 0, 'errors are never saved');
});

test('UI: Beer–Lambert solve-for select and RCF direction select change the answer', () => {
  const window = makeWindow();
  const doc = window.document;
  const beer = doc.querySelector('#tk-card-beer');
  beer.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(beer.querySelector('.tk-out').textContent, /11\.27 µM/);
  doc.querySelector('#tk-beer-solve').value = 'A';
  beer.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(beer.querySelector('.tk-out').textContent, /Absorbance ≈ 0\.550/);
  const rcf = doc.querySelector('#tk-card-rcf');
  rcf.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(rcf.querySelector('.tk-out').textContent, /13,684/);
  doc.querySelector('#tk-rcf-dir').value = 'rcf-to-rpm';
  rcf.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(rcf.querySelector('.tk-out').textContent, /12,564 rpm/);
});

test('UI: graph draws a chart with a link to the full analysis; standard-curve card opens the Analyzer', async () => {
  const window = makeWindow();
  const doc = window.document;
  const graph = doc.querySelector('#tk-card-graph');
  graph.querySelector('[data-calc]').dispatchEvent(new window.Event('click', { bubbles: true }));
  const out = graph.querySelector('.tk-out');
  assert.ok(out.querySelector('svg'), 'chart SVG renders');
  assert.ok([...out.querySelectorAll('button')].some((b) => b.textContent.includes('Full analysis')), 'link to Results Analyzer');
  // Standard-curve card: opens the Analyzer on the standard-curve type.
  doc.querySelector('#tk-card-stdcurve [data-open-ra]').dispatchEvent(new window.Event('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 300));
  const kindSel = doc.querySelector('#ra-kind-form select[name="kind"]');
  assert.ok(kindSel, 'Results Analyzer kind form exists');
  assert.equal(kindSel.value, 'standard-curve');
});
