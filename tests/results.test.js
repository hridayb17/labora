// Results Analyzer (Phase 3 part 4) — run with:
//   node --test tests/results.test.js
// Covers the part 4 contract:
//   * linear regression from known CSV data, including R²
//   * standard-curve unknown calculation (and out-of-range flagging)
//   * descriptive statistics (mean, SD, SEM, n), incl. empty / n=1
//   * CSV parsing, including bad rows reported honestly (never filled)
//   * real .xlsx parsing via the vendored parser, and honest failure
//     when the parser did not load
//   * Beer–Lambert, titration endpoint, Lineweaver–Burk, ΔΔCt,
//     peak picking, unit conversion, expected-vs-measured
//   * empty input invents nothing (null stats/fit, no_data flag)
//   * chart SVG carries labelled axes + units, and is empty on no data
//   * UI smoke: render, paste CSV, chart + fit appear, save works
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function loadPure() {
  const sandbox = { console, window: {} };
  sandbox.window.XLSX = undefined;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'results.js'), 'utf8'), sandbox);
  return sandbox.window.LaboraResults;
}

const R = loadPure();
const approx = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);

test('linear regression from known CSV data, including R²', () => {
  const parsed = R.parseCSV('conc,signal\n0,1\n1,3\n2,5\n3,7\n');
  assert.equal(parsed.rows.length, 4);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.xLabel, 'conc');
  assert.equal(parsed.yLabel, 'signal');
  const fit = R.regressionOfRows(parsed.rows);
  assert.equal(fit.slope, 2);
  assert.equal(fit.intercept, 1);
  assert.equal(fit.r2, 1);
  // A non-perfect line: slope 1.5, intercept 1/3, R² = 27/28.
  const fit2 = R.linearRegression([1, 2, 3], [2, 3, 5]);
  assert.ok(approx(fit2.slope, 1.5));
  assert.ok(approx(fit2.intercept, 1 / 3));
  assert.ok(approx(fit2.r2, 27 / 28, 1e-9));
  // Degenerate inputs invent no fit.
  assert.equal(R.linearRegression([1], [2]), null);
  assert.equal(R.linearRegression([2, 2, 2], [1, 2, 3]), null);
  assert.equal(R.linearRegression([], []), null);
});

test('standard-curve unknown calculation, with out-of-range flagging', () => {
  const standards = [
    { x: 0, y: 0.05 }, { x: 1, y: 0.25 }, { x: 2, y: 0.45 }, { x: 4, y: 0.85 },
  ];
  const curve = R.standardCurveFit(standards);
  assert.ok(approx(curve.slope, 0.2));
  assert.ok(approx(curve.intercept, 0.05));
  assert.ok(approx(curve.r2, 1));
  const inside = R.unknownFromCurve(curve, 0.55);
  assert.ok(approx(inside.conc, 2.5));
  assert.equal(inside.withinRange, true);
  const outside = R.unknownFromCurve(curve, 1.05);
  assert.ok(approx(outside.conc, 5));
  assert.equal(outside.withinRange, false);
  assert.equal(R.unknownFromCurve(null, 0.5), null);
  assert.equal(R.unknownFromCurve({ slope: 0, intercept: 0, concRange: [0, 1] }, 0.5), null);
});

test('descriptive statistics: mean, SD, SEM, n', () => {
  const st = R.describeStats([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(st.n, 8);
  assert.equal(st.mean, 5);
  assert.ok(approx(st.sd, 2.138089935, 1e-6)); // classic example: variance 32/7
  assert.ok(approx(st.sem, 2.138089935 / Math.sqrt(8), 1e-6));
  assert.equal(st.min, 2);
  assert.equal(st.max, 9);
  assert.equal(R.describeStats([]), null);
  assert.equal(R.describeStats(['a', null]), null);
  const one = R.describeStats([3]);
  assert.equal(one.n, 1);
  assert.equal(one.mean, 3);
  assert.equal(one.sd, null); // SD from one point would be invented
  assert.equal(one.sem, null);
});

test('CSV parsing: header, quoted fields, bad rows reported honestly', () => {
  const parsed = R.parseCSV('time,absorbance\n0,0.10\n"1,5",0.20\nabc,def\n2,\n3,0.30\n\n4,0.40,rep1\n');
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].x, 0);
  assert.equal(parsed.rows[1].x, 3);
  assert.equal(parsed.rows[2].x, 4);
  assert.equal(parsed.rows[2].group, 'rep1');
  // The quoted "1,5" is one field, not a number — the row is skipped,
  // as are the two non-numeric rows. None of them is filled in.
  assert.equal(parsed.skipped.length, 3);
  assert.equal(parsed.skipped[0].line, 3);
  assert.equal(parsed.skipped[1].line, 4);
  assert.equal(parsed.skipped[2].line, 5);
  assert.ok(parsed.skipped.every((s) => s.reason));
  // A semicolon-separated file and a headerless file also parse.
  assert.equal(R.parseCSV('1;2\n3;4\n').rows.length, 2);
  assert.equal(R.parseCSV('').rows.length, 0);
  assert.equal(R.parseCSV('').empty, true);
});

test('real .xlsx parsing via the vendored parser', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'vendor', 'xlsx.full.min.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'results.js'), 'utf8'), window);
  const XLSX = window.XLSX;
  assert.ok(XLSX, 'vendored XLSX loaded');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['conc', 'signal'],
    [0, 0.05], [1, 0.25], [2, 0.45], ['bad', 'row'], [4, 0.85],
  ]), 'Standards');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const parsed = window.LaboraResults.parseXLSX(buf);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.rows.length, 4);
  assert.equal(parsed.skipped.length, 1);
  const fit = window.LaboraResults.regressionOfRows(parsed.rows);
  assert.ok(Math.abs(fit.slope - 0.2) < 1e-9);
});

test('xlsx parsing fails honestly when the parser did not load', () => {
  const out = R.parseXLSX(new Uint8Array([1, 2, 3]).buffer);
  assert.equal(out.ok, false);
  assert.match(out.reason, /csv/i);
});

test('Beer–Lambert, titration endpoint, Lineweaver–Burk, ΔΔCt, peaks', () => {
  assert.ok(approx(R.beerLambert(0.5, 50000, 1), 0.00001));
  assert.equal(R.beerLambert(0.5, null, 1), null);
  assert.equal(R.beerLambert(0.5, 0, 1), null);
  const ep = R.titrationEndpoint([
    { x: 10, y: 4.0 }, { x: 11, y: 4.2 }, { x: 12, y: 9.1 }, { x: 13, y: 10.2 },
  ]);
  assert.ok(approx(ep.volume, 11.5));
  assert.equal(R.titrationEndpoint([{ x: 1, y: 7 }]), null);
  // v = 10·S/(2+S): S=1→10/3, 2→5, 4→20/3, 8→8. LB recovers Km≈2, Vmax≈10.
  const kin = R.lineweaverBurk([
    { x: 1, y: 10 / 3 }, { x: 2, y: 5 }, { x: 4, y: 20 / 3 }, { x: 8, y: 8 },
  ]);
  assert.ok(approx(kin.km, 2, 1e-6));
  assert.ok(approx(kin.vmax, 10, 1e-6));
  assert.equal(R.lineweaverBurk([{ x: 1, y: -2 }, { x: 2, y: -1 }]), null);
  const ddct = R.ddctFoldChange(
    [{ target: 24.0, ref: 18.0 }, { target: 24.2, ref: 18.1 }],
    [{ target: 22.0, ref: 18.0 }, { target: 22.1, ref: 18.0 }]
  );
  assert.ok(approx(ddct.controlMeanDCt, 6.05, 1e-9));
  assert.ok(approx(ddct.folds[0], Math.pow(2, 2.05), 1e-9));
  assert.ok(approx(ddct.meanFold, (Math.pow(2, 2.05) + Math.pow(2, 1.95)) / 2, 1e-9));
  assert.equal(R.ddctFoldChange([], [{ target: 1, ref: 1 }]), null);
  const peaks = R.findPeaks([
    { x: 0, y: 0.1 }, { x: 1, y: 0.5 }, { x: 2, y: 0.2 }, { x: 3, y: 0.9 }, { x: 4, y: 0.3 },
  ], 0.4);
  assert.equal(peaks.length, 2);
  assert.equal(peaks[0].x, 1);
  assert.equal(peaks[1].x, 3);
  assert.equal(R.findPeaks([{ x: 0, y: 1 }, { x: 1, y: 2 }], 0).length, 0);
});

test('unit conversion, expected-vs-measured, guidance', () => {
  assert.ok(approx(R.convertUnit(1, 'mM', 'µM'), 1000, 1e-9));
  assert.ok(approx(R.convertUnit(25, 'C', 'K'), 298.15));
  assert.ok(approx(R.convertUnit(1, 'mg/mL', 'ng/µL'), 1000, 1e-9));
  assert.equal(R.convertUnit(1, 'mM', 'mL'), null);
  assert.equal(R.convertUnit(1, 'furlongs', 'mM'), null);
  assert.equal(R.convertUnit(5, 'mM', 'mM'), 5);
  const within = R.compareExpected(0.55, 0.5, 10);
  assert.equal(within.within, true);
  assert.ok(approx(within.pctDiff, 10));
  assert.equal(R.compareExpected(0.55, 0.5, 5).within, false);
  assert.equal(R.compareExpected(0.5, 0, 10).pctDiff, null);
  assert.equal(R.compareExpected(null, 0.5, 10), null);
  const g = R.guidanceFor(['low_r2', 'nope', 'extrapolation']);
  assert.equal(g.length, 2);
  assert.ok(g.every((x) => x.text));
});

test('empty input invents nothing', () => {
  const a = R.newAnalysis('standard-curve');
  const res = R.computeResults(a);
  assert.equal(res.stats, null);
  assert.equal(res.fit, null);
  assert.equal(res.curve, null);
  assert.equal(res.unknowns.length, 0);
  assert.ok(res.flags.includes('no_data'));
  assert.ok(res.observations[0].includes('No data points'));
  assert.equal(R.chartSVG(a.dataset, {}), '');
  const summary = R.buildSummary(a, res);
  assert.match(summary, /No linear fit/);
  assert.doesNotMatch(summary, /NaN/);
  // One point: stats exist, but no fit and no SD.
  const one = R.newAnalysis('scatter');
  one.dataset.rows = [{ x: 1, y: 2, group: '' }];
  const r1 = R.computeResults(one);
  assert.equal(r1.stats.n, 1);
  assert.equal(r1.fit, null);
  assert.ok(r1.flags.includes('low_n'));
});

test('chart SVG carries labelled axes with units; group stats aggregate', () => {
  const a = R.newAnalysis('standard-curve');
  a.dataset.rows = [
    { x: 0, y: 0.05, group: '' }, { x: 1, y: 0.25, group: '' },
    { x: 2, y: 0.45, group: '' }, { x: 4, y: 0.85, group: '' },
  ];
  const svg = R.chartSVG(a.dataset, { fit: R.regressionOfRows(a.dataset.rows) });
  assert.match(svg, /Concentration \(µM\)/);
  assert.match(svg, /Signal \(AU\)/);
  assert.match(svg, /R² = 1/);
  assert.match(svg, /<circle/);
  const gs = R.groupStats([
    { x: 1, y: 2, group: 'a' }, { x: 1, y: 4, group: 'a' }, { x: 2, y: 10, group: 'b' },
  ]);
  assert.equal(gs.length, 2);
  assert.equal(gs[0].mean, 3);
  assert.equal(R.sanitiseAnalysis({ kind: 'scatter', dataset: { rows: [{ x: 1, y: 2 }, { x: 'bad', y: 2 }] } }).dataset.rows.length, 1);
});

function makeWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="gel-scan"></div><div id="results-analyzer"></div><div id="r-lab"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast(msg) { window.__toast = msg; },
    saveNote(title, body, courseId) {
      window.__savedNote = { title, body, courseId };
      window.Labora.state.notes.unshift({ title, body, date: new Date().toISOString(), courseId: courseId || '' });
    },
    show(sec) { window.__lastSection = sec; },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
  };
  window.LaboraCourses = { list() { return []; }, displayName(c) { return c.name; } };
  window.LaboraAnalyze = { setRCode(code) { window.__rCode = code; return true; } };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'results.js'), 'utf8'), window);
  window.LaboraResults.render();
  return window;
}

test('UI smoke: render, paste CSV, chart + fit appear, save works', () => {
  const window = makeWindow();
  const host = window.document.getElementById('results-analyzer');
  assert.match(host.innerHTML, /Results Analyzer/);
  assert.match(host.innerHTML, /never invents a measurement/);
  assert.match(host.innerHTML, /Gel Scan/);
  // Paste a perfect standard curve and load it.
  host.querySelector('#ra-csv-form textarea[name="csv"]').value = 'conc,signal\n0,0.05\n1,0.25\n2,0.45\n4,0.85\n';
  host.querySelector('#ra-csv-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.ok(host.querySelector('#ra-chart-svg'), 'chart renders after CSV load');
  assert.match(host.innerHTML, /R² = 1/);
  assert.match(host.innerHTML, /Mean/);
  // Save the analysis; it appears in the saved list.
  host.querySelector('#ra-save').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(window.__toast, /Analysis saved/);
  assert.ok(host.querySelector('[data-ra-open]'), 'saved analysis can be reopened');
  // Send to R fills the editor and navigates to Analyse.
  host.querySelector('#ra-to-r').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(window.__rCode, /lm\(y ~ x\)/);
  assert.equal(window.__lastSection, 'analyse');
  // Save to Notebook writes a summary with the fit, not invented data.
  host.querySelector('#ra-to-notebook').dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.match(window.__savedNote.body, /R² = 1/);
});
