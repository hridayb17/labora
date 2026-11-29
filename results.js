/* Labora — Results Analyzer (Phase 3 part 4).
   A real workspace for the student's own results: CSV / Excel datasets,
   gel and microscopy images (annotate, don't re-measure), absorbance,
   titration, standard curves, chromatograms / spectra, enzyme kinetics
   and gene expression — with charts, descriptive statistics, linear
   regression, standard-curve unknowns, unit conversions and an
   expected-vs-measured comparison.
   Vanilla JS, no Lab AI, no CDN at runtime. Excel parsing uses the
   vendored SheetJS build (vendor/xlsx.full.min.js); if that script did
   not load, .xlsx is refused honestly and CSV is offered instead.
   RULES (same as the rest of Labora): never invent a measurement.
   Empty or missing data stays empty; bad rows are reported, never
   silently filled; every number the module computes is labelled an
   observation (directly from the data), an estimate (from a fit) or an
   interpretation (the student's own words, plus general guidance that
   is never presented as a diagnosis).
   Exposes window.LaboraResults = { render } and LaboraResults pure
   helpers for tests. Analyses are stored in this browser only
   (localStorage 'labora-results-v1', max 20, images capped at 500 KB);
   summaries can be saved to the Notebook and to a My Courses result.
*/
(function () {
  'use strict';

  var LS_KEY = 'labora-results-v1';
  var MAX_ANALYSES = 20;
  var MAX_IMAGE_BYTES = 500 * 1024;
  var MAX_ROWS = 2000;

  var KINDS = {
    'standard-curve': { label: 'Standard curve', xLabel: 'Concentration', xUnit: 'µM', yLabel: 'Signal', yUnit: 'AU', hint: 'Standards: known concentration (x) against measured signal (y). Unknowns are read off the fitted line.' },
    'absorbance': { label: 'Absorbance / Beer–Lambert', xLabel: 'Concentration', xUnit: 'µM', yLabel: 'Absorbance', yUnit: 'AU', hint: 'Absorbance against concentration, or enter one absorbance below with ε and path length to get a concentration.' },
    'titration': { label: 'Titration', xLabel: 'Volume added', xUnit: 'mL', yLabel: 'pH', yUnit: '', hint: 'Titrant volume (x) against pH (y). The endpoint is the steepest point — the largest |ΔpH / ΔV|.' },
    'kinetics': { label: 'Enzyme kinetics', xLabel: 'Substrate [S]', xUnit: 'mM', yLabel: 'Rate v', yUnit: 'µmol/min', hint: 'Substrate concentration (x) against initial rate (y). Km and Vmax come from a Lineweaver–Burk fit — labelled estimates.' },
    'expression': { label: 'Gene expression (ΔΔCt)', xLabel: 'Sample', xUnit: '', yLabel: 'Ct', yUnit: '', hint: 'Ct values for a target gene and a reference gene, control vs treated. Fold change = 2^(−ΔΔCt).' },
    'peaks': { label: 'Chromatogram / spectrum', xLabel: 'Time / wavelength', xUnit: '', yLabel: 'Signal', yUnit: 'AU', hint: 'Signal (y) against retention time or wavelength (x). Peaks are local maxima above your threshold.' },
    'scatter': { label: 'Scatter / general dataset', xLabel: 'x', xUnit: '', yLabel: 'y', yUnit: '', hint: 'Any paired measurements. Regression, statistics and expected-vs-measured comparison.' },
    'image': { label: 'Image only (microscopy / gel photo)', xLabel: 'x', xUnit: '', yLabel: 'y', yUnit: '', hint: 'No numbers needed: upload an image and annotate it with markers and labels. For gel band sizes, use Gel Scan above — it measures real pixels.' }
  };

  /* ---------- small helpers ---------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function $(id) { return document.getElementById(id); }
  function L() { return window.Labora; }
  function uid(p) { return (p || 'ra') + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function toNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    // No comma-stripping: "1,5" must not silently become 15, and
    // "1,000" is refused rather than guessed. Unparseable stays null.
    var t = v.trim();
    if (!t) return null;
    var n = Number(t);
    return isFinite(n) ? n : null;
  }
  function round(n, d) {
    if (!isNum(n)) return null;
    var p = Math.pow(10, d == null ? 4 : d);
    return Math.round(n * p) / p;
  }
  function fmt(n, d) {
    if (n == null || !isNum(n)) return '—';
    return String(round(n, d == null ? 4 : d));
  }

  /* ---------- pure model: CSV / table parsing ---------- */

  // Split one CSV line respecting double-quoted fields ("a, b" and "").
  function splitCsvLine(line) {
    var out = [], cur = '', quoted = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else quoted = false;
        } else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',' || ch === ';' || ch === '\t') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }

  // Shared core: an array of rows (each an array of cell values) becomes
  // a dataset. The first row is a header when none of its cells parses
  // as a number. Each data row needs at least two numeric cells (x, y);
  // a third text cell becomes the group/replicate label. Rows that fail
  // are listed in `skipped` with their line number and reason — never
  // silently dropped, never filled in.
  function parseRows(table) {
    var rows = [], skipped = [], xLabel = '', yLabel = '';
    var start = 0;
    if (table.length && table[0].length) {
      var first = table[0];
      var anyNum = first.some(function (c) { return toNum(c) != null; });
      if (!anyNum) {
        xLabel = String(first[0] == null ? '' : first[0]).trim().slice(0, 40);
        yLabel = String(first[1] == null ? '' : first[1]).trim().slice(0, 40);
        start = 1;
      }
    }
    for (var i = start; i < table.length; i++) {
      var lineNo = i + 1;
      var cells = table[i];
      if (!cells || !cells.length || cells.every(function (c) { return String(c == null ? '' : c).trim() === ''; })) continue; // blank line: ignored, not an error
      var nums = [], group = '';
      cells.forEach(function (c) {
        var n = toNum(c);
        if (n != null) nums.push(n);
        else if (String(c == null ? '' : c).trim() !== '' && !group) group = String(c).trim().slice(0, 40);
      });
      if (nums.length < 2) {
        skipped.push({ line: lineNo, reason: 'fewer than two numbers on this row — need an x and a y value' });
        continue;
      }
      rows.push({ x: nums[0], y: nums[1], group: group });
      if (rows.length >= MAX_ROWS) { skipped.push({ line: lineNo, reason: 'row limit (' + MAX_ROWS + ') reached — further rows not read' }); break; }
    }
    return { rows: rows, skipped: skipped, xLabel: xLabel, yLabel: yLabel };
  }

  function parseCSV(text) {
    if (typeof text !== 'string' || !text.trim()) return { rows: [], skipped: [], xLabel: '', yLabel: '', empty: true };
    var lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var table = lines.map(splitCsvLine);
    var out = parseRows(table);
    out.empty = false;
    return out;
  }

  // Excel: first sheet only, first row treated as a header when it is
  // non-numeric (same rule as CSV). Honest failure when the vendored
  // parser did not load — never pretend to parse .xlsx.
  function parseXLSX(arrayBuffer) {
    if (!window.XLSX || typeof window.XLSX.read !== 'function') {
      return { ok: false, reason: 'Excel support did not load (the spreadsheet parser failed to download). Export the sheet as .csv and upload that instead — nothing was read from the file.' };
    }
    try {
      var wb = window.XLSX.read(arrayBuffer, { type: 'array' });
      var name = wb.SheetNames && wb.SheetNames[0];
      if (!name) return { ok: false, reason: 'No sheets found in that workbook.' };
      var table = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
      if (!table || !table.length) return { ok: false, reason: 'The first sheet is empty.' };
      var out = parseRows(table);
      out.ok = true;
      out.sheet = name;
      return out;
    } catch (e) {
      return { ok: false, reason: 'Could not read that .xlsx file (' + (e && e.message ? e.message : 'unreadable file') + '). Export the sheet as .csv and upload that instead.' };
    }
  }

  /* ---------- pure model: statistics & fits ---------- */

  // Descriptive statistics. Empty input returns null (not zeroes);
  // SD/SEM are null below n=2 (not invented as 0).
  function describeStats(values) {
    var vals = (Array.isArray(values) ? values : []).filter(isNum);
    var n = vals.length;
    if (!n) return null;
    var mean = vals.reduce(function (a, b) { return a + b; }, 0) / n;
    var sd = null, sem = null;
    if (n > 1) {
      var ss = vals.reduce(function (a, v) { return a + (v - mean) * (v - mean); }, 0);
      sd = Math.sqrt(ss / (n - 1));
      sem = sd / Math.sqrt(n);
    }
    return { n: n, mean: mean, sd: sd, sem: sem, min: Math.min.apply(null, vals), max: Math.max.apply(null, vals) };
  }

  // Ordinary least squares on paired data. Returns null when there are
  // fewer than 2 points or no variation in x (a fit would be invented).
  function linearRegression(xs, ys) {
    var pairs = [];
    var n = Math.min((xs || []).length, (ys || []).length);
    for (var i = 0; i < n; i++) if (isNum(xs[i]) && isNum(ys[i])) pairs.push([xs[i], ys[i]]);
    if (pairs.length < 2) return null;
    var mx = 0, my = 0;
    pairs.forEach(function (p) { mx += p[0]; my += p[1]; });
    mx /= pairs.length; my /= pairs.length;
    var sxx = 0, sxy = 0, syy = 0;
    pairs.forEach(function (p) { sxx += (p[0] - mx) * (p[0] - mx); sxy += (p[0] - mx) * (p[1] - my); syy += (p[1] - my) * (p[1] - my); });
    if (sxx === 0) return null;
    var slope = sxy / sxx;
    var intercept = my - slope * mx;
    var r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
    return { n: pairs.length, slope: slope, intercept: intercept, r2: r2, xMean: mx, yMean: my };
  }

  function regressionOfRows(rows) {
    return linearRegression((rows || []).map(function (r) { return r.x; }), (rows || []).map(function (r) { return r.y; }));
  }

  // Standard curve: rows are standards (x = known concentration,
  // y = measured signal). The fit is signal = slope * conc + intercept.
  function standardCurveFit(rows) {
    var fit = regressionOfRows(rows);
    if (!fit) return null;
    var concs = (rows || []).map(function (r) { return r.x; });
    var sigs = (rows || []).map(function (r) { return r.y; });
    return { slope: fit.slope, intercept: fit.intercept, r2: fit.r2, n: fit.n, concRange: [Math.min.apply(null, concs), Math.max.apply(null, concs)], signalRange: [Math.min.apply(null, sigs), Math.max.apply(null, sigs)] };
  }

  // Unknown concentration from a measured signal. Null when the fit is
  // unusable (slope 0); withinRange flags extrapolation — an estimate
  // outside the standards is labelled as such, never hidden.
  function unknownFromCurve(fit, signal) {
    if (!fit || !isNum(signal) || !isNum(fit.slope) || fit.slope === 0) return null;
    var conc = (signal - fit.intercept) / fit.slope;
    return { signal: signal, conc: conc, withinRange: conc >= fit.concRange[0] && conc <= fit.concRange[1] };
  }

  function beerLambert(a, epsilon, pathLength) {
    if (!isNum(a) || !isNum(epsilon) || !isNum(pathLength) || epsilon === 0 || pathLength === 0) return null;
    return a / (epsilon * pathLength);
  }

  // Titration endpoint: the interval with the largest |Δy / Δx|.
  // Null below 2 points; with 2 points the single interval is the
  // endpoint and is labelled as weakly supported.
  function titrationEndpoint(rows) {
    var sorted = (rows || []).filter(function (r) { return isNum(r.x) && isNum(r.y); }).sort(function (a, b) { return a.x - b.x; });
    if (sorted.length < 2) return null;
    var best = null;
    for (var i = 0; i < sorted.length - 1; i++) {
      var dx = sorted[i + 1].x - sorted[i].x;
      if (dx === 0) continue;
      var slope = Math.abs((sorted[i + 1].y - sorted[i].y) / dx);
      if (!best || slope > best.slope) best = { slope: slope, volume: (sorted[i].x + sorted[i + 1].x) / 2, from: sorted[i], to: sorted[i + 1] };
    }
    if (!best) return null;
    best.intervals = sorted.length - 1;
    return best;
  }

  // Lineweaver–Burk: regress 1/v on 1/[S]. Vmax = 1/intercept,
  // Km = slope × Vmax. A non-positive intercept gives a non-physical
  // (≤ 0) Vmax, so the fit is refused rather than reported.
  function lineweaverBurk(rows) {
    var xs = [], ys = [];
    (rows || []).forEach(function (r) {
      if (isNum(r.x) && isNum(r.y) && r.x > 0 && r.y > 0) { xs.push(1 / r.x); ys.push(1 / r.y); }
    });
    var fit = linearRegression(xs, ys);
    if (!fit || fit.intercept <= 0) return null;
    var vmax = 1 / fit.intercept;
    return { km: fit.slope * vmax, vmax: vmax, r2: fit.r2, n: fit.n, slope: fit.slope, intercept: fit.intercept };
  }

  // ΔΔCt: control and treated replicate lists, each {target, ref} Ct.
  // Fold change per treated replicate = 2^(−ΔΔCt); the mean and SD
  // across replicates are reported, never a single-replicate value
  // dressed up as a result.
  function ddctFoldChange(controlReps, treatedReps) {
    function dCts(reps) {
      return (reps || []).filter(function (r) { return isNum(r.target) && isNum(r.ref); }).map(function (r) { return r.target - r.ref; });
    }
    var cD = dCts(controlReps), tD = dCts(treatedReps);
    if (!cD.length || !tD.length) return null;
    var cMean = cD.reduce(function (a, b) { return a + b; }, 0) / cD.length;
    var folds = tD.map(function (d) { return Math.pow(2, -(d - cMean)); });
    var stats = describeStats(folds);
    return { controlMeanDCt: cMean, controlN: cD.length, treatedN: tD.length, folds: folds, meanFold: stats.mean, sdFold: stats.sd, semFold: stats.sem };
  }

  // Peak picking: a point is a candidate peak when it is a local
  // maximum at or above the threshold. Neighbours must exist, so the
  // first and last points are never peaks.
  function findPeaks(rows, threshold) {
    var sorted = (rows || []).filter(function (r) { return isNum(r.x) && isNum(r.y); }).sort(function (a, b) { return a.x - b.x; });
    var t = isNum(threshold) ? threshold : -Infinity;
    var out = [];
    for (var i = 1; i < sorted.length - 1; i++) {
      if (sorted[i].y >= sorted[i - 1].y && sorted[i].y > sorted[i + 1].y && sorted[i].y >= t) {
        out.push({ x: sorted[i].x, y: sorted[i].y, index: i });
      }
    }
    return out;
  }

  // Replicates at the same x: mean ± SEM, for error bars. Only x values
  // with more than one measurement produce a bar.
  function aggregateByX(rows) {
    var byX = {};
    (rows || []).forEach(function (r) {
      if (!isNum(r.x) || !isNum(r.y)) return;
      (byX[r.x] = byX[r.x] || []).push(r.y);
    });
    return Object.keys(byX).map(function (k) {
      var st = describeStats(byX[k]);
      return { x: Number(k), mean: st.mean, sem: st.sem, n: st.n };
    }).sort(function (a, b) { return a.x - b.x; });
  }

  // Group (replicate label) statistics for the y values.
  function groupStats(rows) {
    var groups = {};
    (rows || []).forEach(function (r) {
      if (!isNum(r.y)) return;
      var g = r.group || 'all';
      (groups[g] = groups[g] || []).push(r.y);
    });
    return Object.keys(groups).map(function (g) {
      var st = describeStats(groups[g]);
      return { group: g, n: st.n, mean: st.mean, sd: st.sd, sem: st.sem, min: st.min, max: st.max };
    }).sort(function (a, b) { return a.group < b.group ? -1 : 1; });
  }

  /* ---------- pure model: units, comparison, guidance ---------- */

  var UNIT_TABLE = {
    conc: { 'M': 1, 'mM': 1e-3, 'µM': 1e-6, 'uM': 1e-6, 'nM': 1e-9 },
    massconc: { 'g/L': 1, 'mg/mL': 1, 'µg/mL': 1e-3, 'ug/mL': 1e-3, 'ng/µL': 1e-3, 'ng/uL': 1e-3, 'mg/L': 1e-3 },
    volume: { 'L': 1, 'mL': 1e-3, 'µL': 1e-6, 'uL': 1e-6 },
    length: { 'm': 1, 'cm': 1e-2, 'mm': 1e-3, 'µm': 1e-6, 'um': 1e-6, 'nm': 1e-9 },
    mass: { 'g': 1, 'mg': 1e-3, 'µg': 1e-6, 'ug': 1e-6, 'ng': 1e-9 },
    temp: { 'C': 'c', 'K': 'k', 'F': 'f' }
  };
  // Returns the converted value, or null when the units are unknown or
  // from different families (never a made-up conversion).
  function convertUnit(value, from, to) {
    if (!isNum(value) || !from || !to || from === to) return from === to && isNum(value) ? value : null;
    var fam = null;
    Object.keys(UNIT_TABLE).forEach(function (f) {
      if (UNIT_TABLE[f][from] != null && UNIT_TABLE[f][to] != null) fam = f;
    });
    if (!fam) return null;
    if (fam === 'temp') {
      var c;
      if (from === 'C') c = value;
      else if (from === 'K') c = value - 273.15;
      else if (from === 'F') c = (value - 32) * 5 / 9;
      else return null;
      if (to === 'C') return c;
      if (to === 'K') return c + 273.15;
      if (to === 'F') return c * 9 / 5 + 32;
      return null;
    }
    return value * UNIT_TABLE[fam][from] / UNIT_TABLE[fam][to];
  }

  // Expected vs measured. pctDiff is null when the expected value is 0
  // (a percentage of zero is meaningless, not 0%).
  function compareExpected(measured, expected, tolerancePct) {
    if (!isNum(measured) || !isNum(expected)) return null;
    var diff = measured - expected;
    var pctDiff = expected === 0 ? null : (diff / Math.abs(expected)) * 100;
    // The 1e-9 slack is float noise only (10.000000000000009% vs a
    // 10% tolerance must count as within, not outside).
    var within = isNum(tolerancePct) ? (pctDiff != null ? Math.abs(pctDiff) <= Math.abs(tolerancePct) + 1e-9 : Math.abs(diff) <= Math.abs(tolerancePct) + 1e-9) : null;
    return { measured: measured, expected: expected, diff: diff, pctDiff: pctDiff, within: within };
  }

  // Deterministic guidance for unexpected results. General guidance
  // only — each item says what to check, never what the result means
  // as a diagnosis.
  var GUIDANCE = {
    no_data: 'No data yet — paste or upload a dataset, or add rows by hand. Nothing can be calculated from an empty table.',
    low_n: 'Fewer than 3 points: a fit from this little data is fragile. Add more points (ideally replicates) before trusting a slope or R².',
    low_r2: 'R² is below 0.90, so a straight line does not describe these points well. Check for an outlier, a wrong unit, or a relationship that is not linear (for example saturation at high concentrations).',
    extrapolation: 'At least one unknown falls outside the range of your standards. A value read off the line beyond the standards is an extrapolation — repeat with standards that bracket it, or dilute the sample into range.',
    expected_mismatch: 'The measured value is outside your tolerance of the expected value. Re-check the calculation inputs (dilution factor, units, blank) and whether the expected value matches the conditions you actually ran.',
    high_variation: 'The spread between replicates is large (SD over 20% of the mean). Check pipetting, mixing and whether all replicates really had the same conditions.',
    peak_none: 'No peaks above the threshold. Lower the threshold, or check that the signal column and the threshold use the same units.',
    km_invalid: 'The Lineweaver–Burk fit gives a non-physical result (Vmax at or below zero). Check the rate values — rates must be positive — and whether the lowest substrate points are reliable.',
    endpoint_unclear: 'Only two titration points: the “endpoint” is just the single interval between them. Add points in small steps around the expected endpoint to pin it down.'
  };
  function guidanceFor(codes) {
    return (codes || []).filter(function (c) { return GUIDANCE[c]; }).map(function (c) {
      return { code: c, text: GUIDANCE[c] };
    });
  }

  /* ---------- pure model: chart (SVG string) ---------- */

  // Hand-rolled SVG scatter/line chart: labelled axes with units,
  // tooltips on every point (<title>), an optional fit line and
  // optional SEM error bars. Returns an empty-state message, never an
  // invented chart, when there are no points.
  function chartSVG(dataset, opts) {
    opts = opts || {};
    var rows = (dataset && dataset.rows) || [];
    var pts = rows.filter(function (r) { return isNum(r.x) && isNum(r.y); });
    if (!pts.length) return '';
    var W = 640, H = 360, ML = 64, MR = 16, MT = 16, MB = 56;
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    if (x0 === x1) { x0 -= 1; x1 += 1; }
    if (y0 === y1) { y0 -= 1; y1 += 1; }
    var xPad = (x1 - x0) * 0.08, yPad = (y1 - y0) * 0.12;
    x0 -= xPad; x1 += xPad; y0 -= yPad; y1 += yPad;
    if (opts.fit && isNum(opts.fit.slope)) {
      y0 = Math.min(y0, opts.fit.intercept + opts.fit.slope * x0);
      y1 = Math.max(y1, opts.fit.intercept + opts.fit.slope * x1);
    }
    function X(v) { return ML + (v - x0) / (x1 - x0) * (W - ML - MR); }
    function Y(v) { return H - MB - (v - y0) / (y1 - y0) * (H - MT - MB); }
    function tick(v) { return String(round(v, 3)); }
    var s = '<svg id="ra-chart-svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Chart of ' + esc(dataset.yLabel || 'y') + ' against ' + esc(dataset.xLabel || 'x') + '" style="background:#0B141A;border:1px solid #30434C;border-radius:10px">';
    var i, t;
    for (i = 0; i <= 4; i++) {
      t = x0 + (x1 - x0) * i / 4;
      s += '<line x1="' + X(t) + '" y1="' + (H - MB) + '" x2="' + X(t) + '" y2="' + MT + '" stroke="#30434C" stroke-width="1"/>';
      s += '<text x="' + X(t) + '" y="' + (H - MB + 18) + '" font-size="11" fill="#94A3B8" text-anchor="middle">' + esc(tick(t)) + '</text>';
    }
    for (i = 0; i <= 4; i++) {
      t = y0 + (y1 - y0) * i / 4;
      s += '<line x1="' + ML + '" y1="' + Y(t) + '" x2="' + (W - MR) + '" y2="' + Y(t) + '" stroke="#30434C" stroke-width="1"/>';
      s += '<text x="' + (ML - 8) + '" y="' + (Y(t) + 4) + '" font-size="11" fill="#94A3B8" text-anchor="end">' + esc(tick(t)) + '</text>';
    }
    s += '<line x1="' + ML + '" y1="' + (H - MB) + '" x2="' + (W - MR) + '" y2="' + (H - MB) + '" stroke="#94A3B8" stroke-width="1.5"/>';
    s += '<line x1="' + ML + '" y1="' + MT + '" x2="' + ML + '" y2="' + (H - MB) + '" stroke="#94A3B8" stroke-width="1.5"/>';
    s += '<text x="' + ((W + ML) / 2) + '" y="' + (H - 8) + '" font-size="12" fill="#F5F7FA" text-anchor="middle">' + esc((dataset.xLabel || 'x') + (dataset.xUnit ? ' (' + dataset.xUnit + ')' : '')) + '</text>';
    s += '<text x="16" y="' + ((H - MB + MT) / 2) + '" font-size="12" fill="#F5F7FA" text-anchor="middle" transform="rotate(-90 16 ' + ((H - MB + MT) / 2) + ')">' + esc((dataset.yLabel || 'y') + (dataset.yUnit ? ' (' + dataset.yUnit + ')' : '')) + '</text>';
    if (opts.errorBars) {
      aggregateByX(pts).forEach(function (a) {
        if (a.n < 2 || !isNum(a.sem)) return;
        s += '<line x1="' + X(a.x) + '" y1="' + Y(a.mean - a.sem) + '" x2="' + X(a.x) + '" y2="' + Y(a.mean + a.sem) + '" stroke="#F3B96B" stroke-width="2"/>';
        s += '<line x1="' + (X(a.x) - 5) + '" y1="' + Y(a.mean - a.sem) + '" x2="' + (X(a.x) + 5) + '" y2="' + Y(a.mean - a.sem) + '" stroke="#F3B96B" stroke-width="2"/>';
        s += '<line x1="' + (X(a.x) - 5) + '" y1="' + Y(a.mean + a.sem) + '" x2="' + (X(a.x) + 5) + '" y2="' + Y(a.mean + a.sem) + '" stroke="#F3B96B" stroke-width="2"/>';
      });
    }
    if (opts.fit && isNum(opts.fit.slope)) {
      s += '<line x1="' + X(x0) + '" y1="' + Y(opts.fit.intercept + opts.fit.slope * x0) + '" x2="' + X(x1) + '" y2="' + Y(opts.fit.intercept + opts.fit.slope * x1) + '" stroke="#A28AFF" stroke-width="2"><title>Fit: y = ' + fmt(opts.fit.slope) + 'x + ' + fmt(opts.fit.intercept) + ', R² = ' + fmt(opts.fit.r2) + '</title></line>';
    }
    pts.forEach(function (p) {
      s += '<circle cx="' + X(p.x) + '" cy="' + Y(p.y) + '" r="4.5" fill="#46E8B1" stroke="#0B141A" stroke-width="1"><title>' + esc((dataset.xLabel || 'x') + ': ' + p.x + (dataset.xUnit ? ' ' + dataset.xUnit : '') + ' · ' + (dataset.yLabel || 'y') + ': ' + p.y + (dataset.yUnit ? ' ' + dataset.yUnit : '') + (p.group ? ' · ' + p.group : '')) + '</title></circle>';
    });
    return s + '</svg>';
  }

  /* ---------- pure model: analysis shape & summary ---------- */

  function emptyDataset(kind) {
    var k = KINDS[kind] || KINDS.scatter;
    return { xLabel: k.xLabel, yLabel: k.yLabel, xUnit: k.xUnit, yUnit: k.yUnit, rows: [] };
  }
  function newAnalysis(kind) {
    var now = new Date().toISOString();
    return { id: uid('analysis'), title: '', kind: kind || 'scatter', createdAt: now, updatedAt: now, dataset: emptyDataset(kind || 'scatter'), skipped: [], unknowns: '', expected: { value: null, unit: '', tolerancePct: 10 }, notes: { observation: '', interpretation: '' }, annotations: [], image: null, expression: { control: '', treated: '' }, peakThreshold: null, beer: { a: null, epsilon: null, path: 1 } };
  }
  function sanitiseAnalysis(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var a = newAnalysis(typeof raw.kind === 'string' && KINDS[raw.kind] ? raw.kind : 'scatter');
    a.id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 100) : a.id;
    a.title = typeof raw.title === 'string' ? raw.title.slice(0, 120) : '';
    a.createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : a.createdAt;
    a.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : a.updatedAt;
    if (raw.dataset && typeof raw.dataset === 'object') {
      a.dataset.xLabel = String(raw.dataset.xLabel || '').slice(0, 40);
      a.dataset.yLabel = String(raw.dataset.yLabel || '').slice(0, 40);
      a.dataset.xUnit = String(raw.dataset.xUnit || '').slice(0, 20);
      a.dataset.yUnit = String(raw.dataset.yUnit || '').slice(0, 20);
      a.dataset.rows = (Array.isArray(raw.dataset.rows) ? raw.dataset.rows : []).filter(function (r) { return r && isNum(r.x) && isNum(r.y); }).slice(0, MAX_ROWS).map(function (r) { return { x: r.x, y: r.y, group: String(r.group || '').slice(0, 40) }; });
    }
    a.skipped = (Array.isArray(raw.skipped) ? raw.skipped : []).slice(0, 50);
    a.unknowns = typeof raw.unknowns === 'string' ? raw.unknowns.slice(0, 500) : '';
    if (raw.expected && typeof raw.expected === 'object') {
      a.expected.value = isNum(raw.expected.value) ? raw.expected.value : null;
      a.expected.unit = String(raw.expected.unit || '').slice(0, 20);
      a.expected.tolerancePct = isNum(raw.expected.tolerancePct) ? raw.expected.tolerancePct : 10;
    }
    if (raw.notes && typeof raw.notes === 'object') {
      a.notes.observation = String(raw.notes.observation || '').slice(0, 2000);
      a.notes.interpretation = String(raw.notes.interpretation || '').slice(0, 2000);
    }
    a.annotations = (Array.isArray(raw.annotations) ? raw.annotations : []).filter(function (m) { return m && isNum(m.xPct) && isNum(m.yPct); }).slice(0, 50).map(function (m) { return { id: String(m.id || uid('m')), xPct: m.xPct, yPct: m.yPct, label: String(m.label || '').slice(0, 120) }; });
    if (raw.image && typeof raw.image === 'object' && typeof raw.image.dataUrl === 'string' && raw.image.dataUrl.indexOf('data:image/') === 0 && raw.image.dataUrl.length <= MAX_IMAGE_BYTES * 1.4) {
      a.image = { name: String(raw.image.name || 'image').slice(0, 120), dataUrl: raw.image.dataUrl };
    }
    if (raw.expression && typeof raw.expression === 'object') {
      a.expression.control = String(raw.expression.control || '').slice(0, 2000);
      a.expression.treated = String(raw.expression.treated || '').slice(0, 2000);
    }
    a.peakThreshold = isNum(raw.peakThreshold) ? raw.peakThreshold : null;
    if (raw.beer && typeof raw.beer === 'object') {
      a.beer.a = isNum(raw.beer.a) ? raw.beer.a : null;
      a.beer.epsilon = isNum(raw.beer.epsilon) ? raw.beer.epsilon : null;
      a.beer.path = isNum(raw.beer.path) ? raw.beer.path : 1;
    }
    return a;
  }

  // Compute everything the results panel shows, from the analysis and
  // nothing else. Flags drive the guidance list. Nothing is computed
  // from an empty dataset — every field is null with a reason instead.
  function computeResults(a) {
    var rows = (a.dataset && a.dataset.rows) || [];
    var ys = rows.map(function (r) { return r.y; });
    var stats = describeStats(ys);
    var fit = regressionOfRows(rows);
    var groups = groupStats(rows);
    var flags = [];
    if (!rows.length) flags.push('no_data');
    else if (rows.length < 3) flags.push('low_n');
    if (fit && fit.r2 < 0.9) flags.push('low_r2');
    if (stats && stats.sd != null && stats.mean !== 0 && Math.abs(stats.sd / stats.mean) > 0.2) flags.push('high_variation');
    var out = { stats: stats, fit: fit, groups: groups, flags: flags.slice(), curve: null, unknowns: [], beer: null, endpoint: null, kinetics: null, expression: null, peaks: [], expected: null };
    if (a.kind === 'standard-curve') {
      out.curve = standardCurveFit(rows);
      var signals = String(a.unknowns || '').split(/[,\n;]+/).map(toNum).filter(function (v) { return v != null; });
      out.unknowns = signals.map(function (s) { return unknownFromCurve(out.curve, s); }).filter(Boolean);
      if (out.unknowns.some(function (u) { return !u.withinRange; })) flags.push('extrapolation');
    }
    if (a.kind === 'absorbance' && a.beer) {
      var c = beerLambert(a.beer.a, a.beer.epsilon, a.beer.path);
      out.beer = c == null ? null : { conc: c, a: a.beer.a, epsilon: a.beer.epsilon, path: a.beer.path };
    }
    if (a.kind === 'titration') {
      out.endpoint = titrationEndpoint(rows);
      if (rows.length === 2) flags.push('endpoint_unclear');
    }
    if (a.kind === 'kinetics') {
      out.kinetics = lineweaverBurk(rows);
      if (rows.length >= 2 && !out.kinetics) flags.push('km_invalid');
    }
    if (a.kind === 'expression') {
      out.expression = ddctFoldChange(parseCtPairs(a.expression.control), parseCtPairs(a.expression.treated));
    }
    if (a.kind === 'peaks') {
      out.peaks = findPeaks(rows, a.peakThreshold);
      if (rows.length && !out.peaks.length) flags.push('peak_none');
    }
    if (a.expected && isNum(a.expected.value) && stats) {
      out.expected = compareExpected(stats.mean, a.expected.value, a.expected.tolerancePct);
      if (out.expected && out.expected.within === false) flags.push('expected_mismatch');
    }
    out.flags = flags;
    out.guidance = guidanceFor(flags);
    out.observations = buildObservations(a, out);
    return out;
  }

  function parseCtPairs(text) {
    // One replicate per line: "target Ct, reference Ct".
    var out = [];
    String(text || '').split('\n').forEach(function (line) {
      var parts = line.split(/[,\t;]+/).map(toNum);
      if (parts.length >= 2 && parts[0] != null && parts[1] != null) out.push({ target: parts[0], ref: parts[1] });
    });
    return out;
  }

  // Factual statements derived only from the data at hand.
  function buildObservations(a, res) {
    var obs = [];
    var rows = (a.dataset && a.dataset.rows) || [];
    if (!rows.length) { obs.push('No data points in this analysis yet.'); return obs; }
    var xs = rows.map(function (r) { return r.x; }), ys = rows.map(function (r) { return r.y; });
    obs.push(rows.length + ' point' + (rows.length === 1 ? '' : 's') + ' plotted; ' + (a.dataset.xLabel || 'x') + ' ranges ' + fmt(Math.min.apply(null, xs)) + '–' + fmt(Math.max.apply(null, xs)) + (a.dataset.xUnit ? ' ' + a.dataset.xUnit : '') + ', ' + (a.dataset.yLabel || 'y') + ' ranges ' + fmt(Math.min.apply(null, ys)) + '–' + fmt(Math.max.apply(null, ys)) + (a.dataset.yUnit ? ' ' + a.dataset.yUnit : '') + '.');
    if (res.stats) obs.push('Mean ' + (a.dataset.yLabel || 'y') + ' = ' + fmt(res.stats.mean) + (a.dataset.yUnit ? ' ' + a.dataset.yUnit : '') + ' (n = ' + res.stats.n + (res.stats.sd != null ? ', SD = ' + fmt(res.stats.sd) + ', SEM = ' + fmt(res.stats.sem) : ', SD/SEM need at least 2 points') + ').');
    if (res.fit) obs.push('The fitted line rises ' + fmt(res.fit.slope) + ' ' + (a.dataset.yUnit || 'y-units') + ' per ' + (a.dataset.xUnit || 'x-unit') + ' (R² = ' + fmt(res.fit.r2) + ').');
    if (a.skipped && a.skipped.length) obs.push(a.skipped.length + ' row' + (a.skipped.length === 1 ? '' : 's') + ' from the uploaded file could not be read and were left out — see the list under the dataset.');
    return obs;
  }

  // Plain-text summary for Notebook / course saves. Only computed
  // values appear; an empty analysis produces an honest empty summary.
  function buildSummary(a, res) {
    res = res || computeResults(a);
    var lines = ['Results Analyzer — ' + ((KINDS[a.kind] || {}).label || a.kind), 'Title: ' + (a.title || '(untitled)')];
    lines.push('Observations:');
    res.observations.forEach(function (o) { lines.push('  - ' + o); });
    lines.push('Estimates (from fits — not measurements):');
    if (res.fit) lines.push('  - Linear fit: y = ' + fmt(res.fit.slope) + 'x + ' + fmt(res.fit.intercept) + ', R² = ' + fmt(res.fit.r2) + ' (n = ' + res.fit.n + ')');
    else lines.push('  - No linear fit (fewer than 2 points, or no variation in x).');
    if (res.curve) {
      lines.push('  - Standard curve: signal = ' + fmt(res.curve.slope) + ' × conc + ' + fmt(res.curve.intercept) + ', R² = ' + fmt(res.curve.r2) + '; standards span ' + fmt(res.curve.concRange[0]) + '–' + fmt(res.curve.concRange[1]) + ' ' + (a.dataset.xUnit || '') + '.');
      res.unknowns.forEach(function (u) { lines.push('  - Signal ' + fmt(u.signal) + ' → ' + fmt(u.conc) + ' ' + (a.dataset.xUnit || '') + (u.withinRange ? '' : ' (OUTSIDE the standards range — extrapolation)')); });
    }
    if (res.beer) lines.push('  - Beer–Lambert: A = ' + fmt(res.beer.a) + ', ε = ' + fmt(res.beer.epsilon) + ', path = ' + fmt(res.beer.path) + ' cm → c = ' + fmt(res.beer.conc) + '.');
    if (res.endpoint) lines.push('  - Titration endpoint ≈ ' + fmt(res.endpoint.volume) + ' ' + (a.dataset.xUnit || 'mL') + ' (steepest interval, slope ' + fmt(res.endpoint.slope) + ').');
    if (res.kinetics) lines.push('  - Lineweaver–Burk estimate: Km ≈ ' + fmt(res.kinetics.km) + ' ' + (a.dataset.xUnit || '') + ', Vmax ≈ ' + fmt(res.kinetics.vmax) + ' ' + (a.dataset.yUnit || '') + ' (R² = ' + fmt(res.kinetics.r2) + ').');
    if (res.expression) lines.push('  - ΔΔCt: mean fold change = ' + fmt(res.expression.meanFold) + ' (SD ' + fmt(res.expression.sdFold) + ', n = ' + res.expression.treatedN + ' treated replicates).');
    if (res.peaks.length) lines.push('  - Peaks: ' + res.peaks.map(function (p) { return (a.dataset.xLabel || 'x') + ' ' + fmt(p.x) + ' (height ' + fmt(p.y) + ')'; }).join('; ') + '.');
    if (res.expected) lines.push('  - Expected vs measured: measured mean ' + fmt(res.expected.measured) + ' vs expected ' + fmt(res.expected.expected) + ' (difference ' + fmt(res.expected.diff) + (res.expected.pctDiff != null ? ', ' + fmt(res.expected.pctDiff, 1) + '%' : '') + ')' + (res.expected.within == null ? '' : res.expected.within ? ' — within tolerance.' : ' — OUTSIDE tolerance.'));
    if (a.annotations.length) lines.push('Image annotations: ' + a.annotations.map(function (m, i) { return '#' + (i + 1) + ' "' + (m.label || 'unlabelled') + '"'; }).join('; ') + '.');
    if (a.notes.observation) lines.push('Your observation: ' + a.notes.observation);
    if (a.notes.interpretation) lines.push('Your interpretation: ' + a.notes.interpretation);
    if (res.guidance.length) {
      lines.push('General guidance (not a diagnosis):');
      res.guidance.forEach(function (g) { lines.push('  - ' + g.text); });
    }
    return lines.join('\n');
  }

  function rCodeFor(a, res) {
    var rows = (a.dataset && a.dataset.rows) || [];
    var lines = ['# Results Analyzer export — ' + (a.title || (KINDS[a.kind] || {}).label || a.kind),
      '# ' + rows.length + ' points. Edit the numbers, then press "Start R" and "Run code".',
      '# This code only plots and fits YOUR data — it invents nothing.'];
    lines.push('x <- c(' + rows.map(function (r) { return r.x; }).join(', ') + ')');
    lines.push('y <- c(' + rows.map(function (r) { return r.y; }).join(', ') + ')');
    lines.push('plot(x, y, xlab = "' + (a.dataset.xLabel || 'x') + (a.dataset.xUnit ? ' (' + a.dataset.xUnit + ')' : '') + '", ylab = "' + (a.dataset.yLabel || 'y') + (a.dataset.yUnit ? ' (' + a.dataset.yUnit + ')' : '') + '", main = "' + (a.title || 'Results Analyzer').replace(/"/g, "'") + '")');
    if (rows.length >= 2) {
      lines.push('fit <- lm(y ~ x)');
      lines.push('abline(fit)');
      lines.push('print(summary(fit))');
    } else lines.push('# Add at least 2 points for a linear fit (lm).');
    if (a.kind === 'standard-curve' && res.unknowns.length) {
      lines.push('# Unknowns from the standard curve (signals you entered):');
      lines.push('unknown_signal <- c(' + res.unknowns.map(function (u) { return u.signal; }).join(', ') + ')');
      lines.push('unknown_conc <- (unknown_signal - coef(fit)[1]) / coef(fit)[2]');
      lines.push('print(data.frame(signal = unknown_signal, conc = unknown_conc))');
    }
    return lines.join('\n');
  }

  /* ---------- storage (this browser only) ---------- */

  function loadSaved() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
      return (Array.isArray(raw) ? raw : []).map(sanitiseAnalysis).filter(Boolean);
    } catch (e) { return []; }
  }
  function storeSaved(list) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(list.slice(0, MAX_ANALYSES))); return true; }
    catch (e) { return false; }
  }

  var cur = null;          // analysis being worked on (unsaved until Save)
  var saved = [];          // analyses in localStorage
  var showErrBars = true;  // chart option (local, not persisted)
  var convResult = '';     // last unit conversion output

  function toast(msg) { if (L() && L().toast) L().toast(msg); }
  function save() { if (L() && L().save) L().save(); }

  function download(filename, text, type) {
    try {
      var blob = new Blob([text], { type: type || 'application/octet-stream' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
      return true;
    } catch (e) { toast('Download failed in this browser.'); return false; }
  }

  function printableAnalysisHtml(a, res) {
    var kind = (KINDS[a.kind] || {}).label || a.kind;
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(a.title || 'Results Analyzer') + ' — Labora</title>' +
      '<style>body{font-family:Georgia,serif;color:#111;max-width:700px;margin:32px auto;padding:0 16px;line-height:1.5}' +
      'h1{font-size:22px;border-bottom:2px solid #46E8B1;padding-bottom:8px}h2{font-size:16px;margin-top:20px}' +
      '.meta{color:#555;font-size:13px;margin:8px 0 16px}.tag{display:inline-block;border:1px solid #999;border-radius:10px;padding:1px 8px;font-size:12px;margin-right:4px}' +
      'table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px;font-size:13px;text-align:left}' +
      '@media print{body{margin:0}}</style></head><body>' +
      '<h1>' + esc(a.title || 'Untitled analysis') + '</h1>' +
      '<p class="meta">Labora Results Analyzer · ' + esc(kind) + '<br>Created: ' + esc(String(a.createdAt || '').slice(0, 10)) + ' · Last edited: ' + esc(String(a.updatedAt || '').slice(0, 10)) + '</p>' +
      '<h2>Observations</h2><ul>' + res.observations.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul>' +
      '<h2>Estimates (from fits — not measurements)</h2><pre>' + esc(buildSummary(a, res).split('Estimates (from fits — not measurements):')[1].split('Your observation:')[0].split('General guidance')[0]) + '</pre>' +
      (a.notes.observation ? '<h2>Your observation</h2><p>' + esc(a.notes.observation) + '</p>' : '') +
      (a.notes.interpretation ? '<h2>Your interpretation</h2><p>' + esc(a.notes.interpretation) + '</p>' : '') +
      (res.guidance.length ? '<h2>General guidance (not a diagnosis)</h2><ul>' + res.guidance.map(function (g) { return '<li>' + esc(g.text) + '</li>'; }).join('') + '</ul>' : '') +
      ((a.dataset.rows || []).length ? '<h2>Data (' + a.dataset.rows.length + ' points)</h2><table><tr><th>' + esc(a.dataset.xLabel || 'x') + '</th><th>' + esc(a.dataset.yLabel || 'y') + '</th><th>Group</th></tr>' +
        a.dataset.rows.map(function (r) { return '<tr><td>' + esc(String(r.x)) + '</td><td>' + esc(String(r.y)) + '</td><td>' + esc(r.group || '') + '</td></tr>'; }).join('') + '</table>' : '<p>No data points in this analysis.</p>') +
      (a.annotations.length ? '<h2>Image annotations</h2><ul>' + a.annotations.map(function (m, i) { return '<li>#' + (i + 1) + ' — ' + esc(m.label || 'unlabelled') + ' (x ' + fmt(m.xPct, 1) + '%, y ' + fmt(m.yPct, 1) + '%)</li>'; }).join('') + '</ul>' : '') +
      '<p class="meta">Exported from Labora. Fits and unknowns are estimates from your data, not measurements; guidance is general, not a diagnosis.</p>' +
      '</body></html>';
  }

  /* ---------- UI ---------- */

  function kindOptions(sel) {
    return Object.keys(KINDS).map(function (k) {
      return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(KINDS[k].label) + '</option>';
    }).join('');
  }
  function courseOptionsHtml(sel) {
    var opts = '<option value="">— No course —</option>';
    try {
      if (window.LaboraCourses && typeof window.LaboraCourses.list === 'function') {
        window.LaboraCourses.list().forEach(function (c) {
          opts += '<option value="' + esc(c.id) + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(window.LaboraCourses.displayName(c)) + '</option>';
        });
      }
    } catch (e) { /* no courses available */ }
    return opts;
  }
  function statRow(label, v) { return '<tr><td>' + esc(label) + '</td><td><strong>' + esc(v) + '</strong></td></tr>'; }

  function render() {
    var host = $('results-analyzer');
    if (!host) return;
    if (!cur) cur = newAnalysis('scatter');
    saved = loadSaved();
    var res = computeResults(cur);
    var ds = cur.dataset;
    var chart = chartSVG(ds, { fit: (cur.kind === 'standard-curve' || cur.kind === 'scatter' || cur.kind === 'absorbance') ? res.fit : null, errorBars: showErrBars });
    var isImageKind = cur.kind === 'image';
    var isExpression = cur.kind === 'expression';

    host.innerHTML =
      '<div class="stage-inner">' +
      '<h2>Results Analyzer</h2>' +
      '<p class="muted">Your data, your calculations — Labora never invents a measurement. Empty fields stay empty, bad rows are listed (never silently filled), and every result is labelled as an <strong>observation</strong> (straight from your data), an <strong>estimate</strong> (from a fit) or an <strong>interpretation</strong> (your words). Gel photos go to <strong>Gel Scan</strong> above — it measures real pixels; this workspace annotates images, it does not re-measure them.</p>' +
      '<div class="row"><button type="button" class="btn" id="ra-goto-gel">Gel photo? Open Gel Scan ↑</button> <button type="button" class="btn" id="ra-goto-r">R Code Lab ↓</button></div>' +
      '<h3>Your analyses</h3>' +
      (saved.length
        ? '<ul class="session-list">' + saved.map(function (a) {
          return '<li class="session-row"><div class="session-main"><strong>' + esc(a.title || '(untitled)') + '</strong> <span class="muted">' + esc((KINDS[a.kind] || {}).label || a.kind) + ' · ' + (a.dataset.rows || []).length + ' points · ' + esc(String(a.updatedAt || '').slice(0, 10)) + '</span></div>' +
            '<div class="session-actions"><button type="button" class="btn-small" data-ra-open="' + esc(a.id) + '">Open</button> <button type="button" class="btn-small btn-danger" data-ra-del="' + esc(a.id) + '">Delete</button></div></li>';
        }).join('') + '</ul>'
        : '<p class="muted">No saved analyses yet. Analyses are stored in this browser only — log in does not sync them; save a summary to your Notebook or a course to keep it with your synced work.</p>') +
      '<div class="row"><button type="button" class="btn primary" id="ra-new">+ New analysis</button></div>' +

      '<h3>1 · What kind of results?</h3>' +
      '<form id="ra-kind-form" class="form-stack">' +
      '<label>Title <input type="text" name="title" maxlength="120" placeholder="e.g. Bradford assay — MBG*3350" value="' + esc(cur.title) + '"></label>' +
      '<label>Type <select name="kind">' + kindOptions(cur.kind) + '</select></label>' +
      '<p class="muted">' + esc((KINDS[cur.kind] || {}).hint || '') + '</p>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Apply</button></div></form>' +

      (isExpression ? expressionHtml(cur, res) :
        '<h3>2 · Your data</h3>' +
        '<p class="muted">Paste CSV (two columns: ' + esc(ds.xLabel || 'x') + ', ' + esc(ds.yLabel || 'y') + ' — a header row is fine, a third column becomes the group/replicate label), upload a .csv or .xlsx file, or type rows by hand. Rows that cannot be read are listed below the table, not dropped silently.</p>' +
        '<form id="ra-csv-form" class="form-stack" style="max-width:640px"><label>Paste CSV<textarea name="csv" rows="5" placeholder="' + esc((ds.xLabel || 'x') + ',' + (ds.yLabel || 'y')) + '\n1.0,0.12\n2.0,0.25"></textarea></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Load pasted data</button></div></form>' +
        '<p><label>Or upload a file <input type="file" id="ra-file" accept=".csv,.xlsx,.xls"></label> <span class="muted">.xlsx is read in your browser with the vendored parser — nothing is uploaded anywhere. If Excel support failed to load, export the sheet as .csv.</span></p>' +
        '<div class="row" style="margin:8px 0"><label>' + esc(ds.xLabel || 'x') + ' label <input type="text" id="ra-xlabel" value="' + esc(ds.xLabel) + '" style="width:130px"></label> <label>unit <input type="text" id="ra-xunit" value="' + esc(ds.xUnit) + '" style="width:70px"></label> ' +
        '<label>' + esc(ds.yLabel || 'y') + ' label <input type="text" id="ra-ylabel" value="' + esc(ds.yLabel) + '" style="width:130px"></label> <label>unit <input type="text" id="ra-yunit" value="' + esc(ds.yUnit) + '" style="width:70px"></label> ' +
        '<button type="button" class="btn-small" id="ra-labels">Apply labels</button></div>' +
        '<form id="ra-rows-form"><table style="border-collapse:collapse;max-width:640px"><thead><tr><th>' + esc(ds.xLabel || 'x') + '</th><th>' + esc(ds.yLabel || 'y') + '</th><th>Group / replicate (optional)</th><th></th></tr></thead><tbody>' +
        ds.rows.map(function (r, i) {
          return '<tr><td><input type="text" name="x' + i + '" value="' + esc(String(r.x)) + '" style="width:110px"></td><td><input type="text" name="y' + i + '" value="' + esc(String(r.y)) + '" style="width:110px"></td><td><input type="text" name="g' + i + '" value="' + esc(r.group || '') + '" style="width:130px"></td><td><button type="button" class="btn-small" data-ra-delrow="' + i + '">✕</button></td></tr>';
        }).join('') +
        '<tr><td><input type="text" name="x_new" placeholder="x" style="width:110px"></td><td><input type="text" name="y_new" placeholder="y" style="width:110px"></td><td><input type="text" name="g_new" placeholder="group" style="width:130px"></td><td></td></tr>' +
        '</tbody></table><div class="form-actions" style="margin-top:8px"><button type="submit" class="btn-primary">Update data</button></div></form>' +
        (cur.skipped.length
          ? '<p><strong>Rows that could not be read (' + cur.skipped.length + '):</strong></p><ul class="muted">' + cur.skipped.map(function (s) { return '<li>Row ' + esc(String(s.line)) + ' — ' + esc(s.reason) + '</li>'; }).join('') + '</ul>'
          : '') +
        '<h3>3 · Chart &amp; statistics</h3>' +
        (chart
          ? '<div id="ra-chart-wrap">' + chart + '</div><p class="muted">Hover a point for its values. The violet line is the linear fit (when shown). Gold bars are ±1 SEM where the same ' + esc(ds.xLabel || 'x') + ' was measured more than once — untick to hide them.</p><label><input type="checkbox" id="ra-errbars"' + (showErrBars ? ' checked' : '') + '> Show SEM error bars</label>'
          : '<p class="muted">No chart yet — add data above and the chart, statistics and fit will appear here. Nothing is plotted from an empty table.</p>') +
        (res.stats
          ? '<table style="border-collapse:collapse;margin-top:10px"><thead><tr><th>Measure</th><th>' + esc(ds.yLabel || 'y') + (ds.yUnit ? ' (' + esc(ds.yUnit) + ')' : '') + '</th></tr></thead><tbody>' +
            statRow('n (points)', String(res.stats.n)) +
            statRow('Mean', fmt(res.stats.mean)) +
            statRow('Standard deviation (SD)', res.stats.sd == null ? '— (needs at least 2 points)' : fmt(res.stats.sd)) +
            statRow('Standard error (SEM)', res.stats.sem == null ? '— (needs at least 2 points)' : fmt(res.stats.sem)) +
            statRow('Range', fmt(res.stats.min) + ' – ' + fmt(res.stats.max)) +
            '</tbody></table>'
          : '') +
        (res.groups.length > 1
          ? '<h4>By group</h4><table style="border-collapse:collapse"><thead><tr><th>Group</th><th>n</th><th>Mean</th><th>SD</th><th>SEM</th></tr></thead><tbody>' +
            res.groups.map(function (g) { return '<tr><td>' + esc(g.group) + '</td><td>' + g.n + '</td><td>' + fmt(g.mean) + '</td><td>' + fmt(g.sd) + '</td><td>' + fmt(g.sem) + '</td></tr>'; }).join('') + '</tbody></table>'
          : '') +
        (res.fit
          ? '<h4>Linear regression (estimate)</h4><p>y = <strong>' + fmt(res.fit.slope) + 'x + ' + fmt(res.fit.intercept) + '</strong> · R² = <strong>' + fmt(res.fit.r2) + '</strong> · n = ' + res.fit.n + '</p>'
          : (ds.rows.length ? '<p class="muted">No linear fit: fewer than 2 points, or no variation in ' + esc(ds.xLabel || 'x') + '.</p>' : '')) +
        modeHtml(cur, res)) +

      '<h3>' + (isExpression ? '3' : '4') + ' · Expected vs measured</h3>' +
      '<p class="muted">Enter the value your manual or protocol says to expect, and how close counts as matching. The comparison uses the mean of your ' + esc(ds.yLabel || 'y') + ' values' + (isExpression ? ' (fold change)' : '') + ' — nothing else.</p>' +
      '<form id="ra-expected-form" class="form-stack"><label>Expected value <input type="text" name="expected" value="' + esc(cur.expected.value == null ? '' : String(cur.expected.value)) + '" placeholder="e.g. 0.5"></label>' +
      '<label>Unit <input type="text" name="unit" value="' + esc(cur.expected.unit) + '" placeholder="' + esc(ds.yUnit || 'e.g. AU') + '"></label>' +
      '<label>Tolerance (±%) <input type="text" name="tolerance" value="' + esc(String(cur.expected.tolerancePct)) + '"></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Compare</button></div></form>' +
      (res.expected
        ? '<p>Measured mean <strong>' + fmt(res.expected.measured) + '</strong> vs expected <strong>' + fmt(res.expected.expected) + '</strong> ' + esc(cur.expected.unit || ds.yUnit || '') + ' — difference <strong>' + fmt(res.expected.diff) + '</strong>' + (res.expected.pctDiff != null ? ' (' + fmt(res.expected.pctDiff, 1) + '%)' : '') + ' · ' + (res.expected.within == null ? 'no tolerance set' : res.expected.within ? '<strong>Within tolerance ✓</strong>' : '<strong>Outside tolerance — see guidance below.</strong>') + '</p>'
        : '<p class="muted">No comparison yet — enter an expected value above.</p>') +

      '<h3>' + (isExpression ? '4' : '5') + ' · What does it mean?</h3>' +
      '<h4>Observations — straight from your data</h4><ul>' + res.observations.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul>' +
      '<h4>Estimates — from fits, not measurements</h4>' +
      (res.fit || res.curve || res.beer || res.endpoint || res.kinetics || res.expression || res.peaks.length
        ? '<ul>' +
          (res.fit ? '<li>Linear fit: y = ' + fmt(res.fit.slope) + 'x + ' + fmt(res.fit.intercept) + ', R² = ' + fmt(res.fit.r2) + '.</li>' : '') +
          (res.curve ? '<li>Standard curve: signal = ' + fmt(res.curve.slope) + ' × concentration + ' + fmt(res.curve.intercept) + ', R² = ' + fmt(res.curve.r2) + '. Unknowns: ' + (res.unknowns.length ? res.unknowns.map(function (u) { return 'signal ' + fmt(u.signal) + ' → ' + fmt(u.conc) + ' ' + esc(ds.xUnit || '') + (u.withinRange ? '' : ' (outside the standards range — extrapolation)'); }).join('; ') : 'none entered yet.') + '</li>' : '') +
          (res.beer ? '<li>Beer–Lambert: c = ' + fmt(res.beer.conc) + ' (from A = ' + fmt(res.beer.a) + ').</li>' : '') +
          (res.endpoint ? '<li>Titration endpoint ≈ ' + fmt(res.endpoint.volume) + ' ' + esc(ds.xUnit || 'mL') + ' (steepest interval).</li>' : '') +
          (res.kinetics ? '<li>Enzyme kinetics (Lineweaver–Burk): Km ≈ ' + fmt(res.kinetics.km) + ' ' + esc(ds.xUnit || '') + ', Vmax ≈ ' + fmt(res.kinetics.vmax) + ' ' + esc(ds.yUnit || '') + '.</li>' : '') +
          (res.expression ? '<li>ΔΔCt: mean fold change ' + fmt(res.expression.meanFold) + (res.expression.sdFold != null ? ' ± SD ' + fmt(res.expression.sdFold) : '') + ' (n = ' + res.expression.treatedN + ' treated replicates).</li>' : '') +
          (res.peaks.length ? '<li>Peaks: ' + res.peaks.map(function (p) { return esc(ds.xLabel || 'x') + ' ' + fmt(p.x) + ' (height ' + fmt(p.y) + ')'; }).join('; ') + '.</li>' : '') +
          '</ul>'
        : '<p class="muted">No estimates yet — they appear once there is data to fit.</p>') +
      '<form id="ra-notes-form" class="form-stack" style="max-width:640px"><label>Your observation (what you saw, in your words)<textarea name="observation" rows="2">' + esc(cur.notes.observation) + '</textarea></label>' +
      '<label>Your interpretation (what you think it means)<textarea name="interpretation" rows="2">' + esc(cur.notes.interpretation) + '</textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Save my notes</button></div></form>' +
      (res.guidance.length
        ? '<h4>Possible explanations for unexpected results — general guidance, not a diagnosis</h4><ul>' + res.guidance.map(function (g) { return '<li>' + esc(g.text) + '</li>'; }).join('') + '</ul>'
        : '') +

      '<h3>' + (isExpression ? '5' : '6') + ' · Image annotation</h3>' +
      '<p class="muted">Upload a microscopy image (or a gel photo to label, not to measure — band sizes belong in Gel Scan). Click the image to drop a numbered marker, then label it below. Images stay in this browser, max 500 KB each.</p>' +
      '<p><label>Upload image <input type="file" id="ra-image" accept="image/*"></label></p>' +
      (cur.image
        ? '<p><label>Label for the next marker <input type="text" id="ra-marker-label" placeholder="e.g. nucleus, band 3" style="width:220px"></label> <span class="muted">Click the image to place it.</span></p>' +
          '<div id="ra-img-wrap" style="position:relative;display:inline-block;max-width:640px;cursor:crosshair"><img src="' + esc(cur.image.dataUrl) + '" alt="Uploaded image for annotation" style="max-width:100%;display:block;border:1px solid var(--border);border-radius:10px">' +
          cur.annotations.map(function (m, i) { return '<span style="position:absolute;left:' + m.xPct + '%;top:' + m.yPct + '%;transform:translate(-50%,-50%);background:#46E8B1;color:#0B141A;border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700" title="' + esc(m.label || 'unlabelled') + '">' + (i + 1) + '</span>'; }).join('') + '</div>' +
          (cur.annotations.length
            ? '<ol>' + cur.annotations.map(function (m, i) {
              return '<li><input type="text" value="' + esc(m.label) + '" data-ra-marker="' + esc(m.id) + '" style="width:220px" aria-label="Label for marker ' + (i + 1) + '"> <button type="button" class="btn-small" data-ra-delmarker="' + esc(m.id) + '">Remove</button></li>';
            }).join('') + '</ol>'
            : '<p class="muted">No markers yet — click the image above.</p>') +
          '<div class="row"><button type="button" class="btn-small" id="ra-img-remove">Remove image</button></div>'
        : '<p class="muted">No image uploaded yet.</p>') +

      '<h3>' + (isExpression ? '6' : '7') + ' · Unit converter</h3>' +
      '<p class="muted">Convert between units in the same family (concentration, volume, length, mass, temperature). Unknown or mismatched units are refused, not guessed.</p>' +
      '<div class="row"><input type="text" id="ra-conv-val" placeholder="value" style="width:110px"> <select id="ra-conv-from">' + unitOptions() + '</select> → <select id="ra-conv-to">' + unitOptions() + '</select> <button type="button" class="btn" id="ra-conv-go">Convert</button> <span id="ra-conv-out">' + esc(convResult) + '</span></div>' +

      '<h3>' + (isExpression ? '7' : '8') + ' · Save &amp; export</h3>' +
      '<div class="row"><button type="button" class="btn primary" id="ra-save">Save analysis</button> ' +
      '<button type="button" class="btn" id="ra-svg">Download graph (SVG)</button> ' +
      '<button type="button" class="btn" id="ra-png">Download graph (PNG)</button> ' +
      '<button type="button" class="btn" id="ra-json">Export calculations + annotations (JSON)</button> ' +
      '<button type="button" class="btn" id="ra-print">Print / PDF</button></div>' +
      '<div class="row" style="margin-top:8px"><label>Save summary to course <select id="ra-course">' + courseOptionsHtml('') + '</select></label> <button type="button" class="btn" id="ra-to-course">Save to course</button> ' +
      '<button type="button" class="btn" id="ra-to-notebook">Save summary to Notebook</button> ' +
      '<button type="button" class="btn" id="ra-to-r">Send dataset to R Code Lab →</button></div>' +
      '<p class="muted">Saved analyses live in this browser only. The Notebook and course summaries are plain text computed from your data — they sync with your account like any other note.</p>' +
      '</div>';

    bindAll(res);
  }

  function unitOptions() {
    var units = [];
    Object.keys(UNIT_TABLE).forEach(function (f) { Object.keys(UNIT_TABLE[f]).forEach(function (u) { if (units.indexOf(u) === -1) units.push(u); }); });
    return units.map(function (u) { return '<option value="' + esc(u) + '">' + esc(u) + '</option>'; }).join('');
  }

  function expressionHtml(a, res) {
    return '<h3>2 · Your Ct values</h3>' +
      '<p class="muted">One replicate per line: <code>target Ct, reference Ct</code>. Control replicates define the baseline (mean ΔCt); each treated replicate gives a fold change of 2^(−ΔΔCt). No Ct values are invented — empty lines are ignored, lines without two numbers are skipped.</p>' +
      '<form id="ra-expr-form" class="form-stack" style="max-width:640px">' +
      '<label>Control replicates — target Ct, reference Ct (one per line)<textarea name="control" rows="4" placeholder="24.1, 18.3&#10;24.3, 18.4">' + esc(a.expression.control) + '</textarea></label>' +
      '<label>Treated replicates — target Ct, reference Ct (one per line)<textarea name="treated" rows="4" placeholder="21.2, 18.5&#10;21.0, 18.2">' + esc(a.expression.treated) + '</textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Calculate fold change</button></div></form>' +
      (res.expression
        ? '<p>Control mean ΔCt = <strong>' + fmt(res.expression.controlMeanDCt) + '</strong> (n = ' + res.expression.controlN + ') · Treated replicates: ' + res.expression.folds.map(function (f) { return fmt(f); }).join(', ') + ' · Mean fold change = <strong>' + fmt(res.expression.meanFold) + '</strong>' + (res.expression.sdFold != null ? ' ± SD ' + fmt(res.expression.sdFold) : ' (SD needs at least 2 treated replicates)') + '</p>'
        : '<p class="muted">No fold change yet — enter at least one control and one treated replicate above.</p>');
  }

  function modeHtml(a, res) {
    if (a.kind === 'standard-curve') {
      return '<h4>Standard curve — unknowns</h4>' +
        '<p class="muted">Your dataset above is the standards (concentration vs signal). Enter measured signals for your unknowns, one per line or comma-separated, and they are read off the fitted line. Anything outside the standards’ range is flagged as an extrapolation.</p>' +
        '<form id="ra-unknown-form" class="form-stack" style="max-width:640px"><label>Unknown signals<textarea name="unknowns" rows="2" placeholder="0.42, 0.61">' + esc(a.unknowns) + '</textarea></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Calculate unknowns</button></div></form>' +
        (res.curve
          ? '<p>Fit: signal = <strong>' + fmt(res.curve.slope) + '</strong> × concentration + <strong>' + fmt(res.curve.intercept) + '</strong> · R² = <strong>' + fmt(res.curve.r2) + '</strong> · standards span ' + fmt(res.curve.concRange[0]) + '–' + fmt(res.curve.concRange[1]) + ' ' + esc(a.dataset.xUnit || '') + '.</p>' +
            (res.unknowns.length ? '<ul>' + res.unknowns.map(function (u) { return '<li>Signal ' + fmt(u.signal) + ' → <strong>' + fmt(u.conc) + ' ' + esc(a.dataset.xUnit || '') + '</strong>' + (u.withinRange ? '' : ' — <strong>outside the standards range (extrapolation)</strong>') + '</li>'; }).join('') + '</ul>' : '<p class="muted">No unknowns entered yet.</p>')
          : '<p class="muted">No standard curve yet — add at least 2 standards with different concentrations.</p>');
    }
    if (a.kind === 'absorbance') {
      return '<h4>Beer–Lambert — one reading</h4>' +
        '<p class="muted">c = A ÷ (ε × path length). All three numbers must come from you — a missing ε or path length gives no concentration, not a guessed one.</p>' +
        '<form id="ra-beer-form" class="form-stack"><label>Absorbance A <input type="text" name="a" value="' + esc(a.beer.a == null ? '' : String(a.beer.a)) + '"></label>' +
        '<label>ε (molar extinction coefficient) <input type="text" name="epsilon" value="' + esc(a.beer.epsilon == null ? '' : String(a.beer.epsilon)) + '" placeholder="e.g. 50000 (M⁻¹cm⁻¹)"></label>' +
        '<label>Path length (cm) <input type="text" name="path" value="' + esc(String(a.beer.path)) + '"></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Calculate concentration</button></div></form>' +
        (res.beer ? '<p>Concentration c = <strong>' + fmt(res.beer.conc) + ' M</strong> (A = ' + fmt(res.beer.a) + ', ε = ' + fmt(res.beer.epsilon) + ', path = ' + fmt(res.beer.path) + ' cm).</p>' : '');
    }
    if (a.kind === 'titration') {
      return '<h4>Titration endpoint (estimate)</h4>' +
        (res.endpoint
          ? '<p>Steepest interval: <strong>' + fmt(res.endpoint.from.y) + ' → ' + fmt(res.endpoint.to.y) + ' ' + esc(a.dataset.yUnit || 'pH') + '</strong> between ' + fmt(res.endpoint.from.x) + ' and ' + fmt(res.endpoint.to.x) + ' ' + esc(a.dataset.xUnit || 'mL') + ' — endpoint ≈ <strong>' + fmt(res.endpoint.volume) + ' ' + esc(a.dataset.xUnit || 'mL') + '</strong>.' + (res.endpoint.intervals === 1 ? ' Only one interval was measured, so this is weakly supported — add points in small steps around it.' : '') + '</p>'
          : '<p class="muted">No endpoint yet — add at least 2 titration points.</p>');
    }
    if (a.kind === 'kinetics') {
      return '<h4>Enzyme kinetics (Lineweaver–Burk estimate)</h4>' +
        (res.kinetics
          ? '<p>1/v against 1/[S]: Km ≈ <strong>' + fmt(res.kinetics.km) + ' ' + esc(a.dataset.xUnit || '') + '</strong>, Vmax ≈ <strong>' + fmt(res.kinetics.vmax) + ' ' + esc(a.dataset.yUnit || '') + '</strong> (R² = ' + fmt(res.kinetics.r2) + ', n = ' + res.kinetics.n + '). These are estimates from a linearised fit — check them against the raw curve above.</p>'
          : '<p class="muted">No Km/Vmax yet — add at least 2 points with positive substrate concentrations and positive rates.</p>');
    }
    if (a.kind === 'peaks') {
      return '<h4>Peak picking</h4>' +
        '<form id="ra-peak-form" class="form-stack"><label>Minimum peak height (same units as your signal)<input type="text" name="threshold" value="' + esc(a.peakThreshold == null ? '' : String(a.peakThreshold)) + '" placeholder="e.g. 0.1"></label>' +
        '<div class="form-actions"><button type="submit" class="btn-primary">Find peaks</button></div></form>' +
        (res.peaks.length
          ? '<ul>' + res.peaks.map(function (p) { return '<li>' + esc(a.dataset.xLabel || 'x') + ' <strong>' + fmt(p.x) + '</strong> — height ' + fmt(p.y) + ' ' + esc(a.dataset.yUnit || '') + '</li>'; }).join('') + '</ul>'
          : '<p class="muted">No peaks found at this threshold. Candidate peaks are local maxima — confirm each against your method before reporting it.</p>');
    }
    return '';
  }

  /* ---------- bindings ---------- */

  function bindAll(res) {
    var host = $('results-analyzer');
    if (!host) return;
    function on(id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); }
    function form(id, fn) { var f = $(id); if (f) f.addEventListener('submit', function (e) { e.preventDefault(); fn(new FormData(f)); }); }

    on('ra-goto-gel', 'click', function () { var t = $('gel-scan'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    on('ra-goto-r', 'click', function () { var t = $('r-lab'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); });

    host.querySelectorAll('[data-ra-open]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = saved.filter(function (x) { return x.id === b.getAttribute('data-ra-open'); })[0];
        if (a) { cur = sanitiseAnalysis(JSON.parse(JSON.stringify(a))); render(); toast('Analysis opened.'); }
      });
    });
    host.querySelectorAll('[data-ra-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-ra-del');
        saved = saved.filter(function (x) { return x.id !== id; });
        storeSaved(saved);
        if (cur && cur.id === id) cur = newAnalysis('scatter');
        render(); toast('Analysis deleted.');
      });
    });
    on('ra-new', 'click', function () { cur = newAnalysis(cur ? cur.kind : 'scatter'); render(); toast('New analysis — nothing saved yet.'); });

    form('ra-kind-form', function (fd) {
      var kind = String(fd.get('kind') || 'scatter');
      var title = String(fd.get('title') || '').trim().slice(0, 120);
      if (!KINDS[kind]) kind = 'scatter';
      if (kind !== cur.kind) { var k = KINDS[kind]; cur.kind = kind; if (!cur.dataset.rows.length) cur.dataset = emptyDataset(kind); else { cur.dataset.xLabel = cur.dataset.xLabel || k.xLabel; cur.dataset.yLabel = cur.dataset.yLabel || k.yLabel; } }
      cur.title = title;
      cur.updatedAt = new Date().toISOString();
      render();
    });

    form('ra-csv-form', function (fd) {
      var text = String(fd.get('csv') || '');
      var parsed = parseCSV(text);
      if (parsed.empty) { toast('Paste some CSV data first.'); return; }
      applyDataset(parsed, 'pasted CSV');
    });

    var fileInput = $('ra-file');
    if (fileInput) fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var name = file.name || '';
      if (/\.xlsx?$/i.test(name)) {
        if (typeof FileReader === 'undefined') { toast('File reading is not supported in this browser.'); return; }
        var reader = new FileReader();
        reader.onload = function () {
          var parsed = parseXLSX(reader.result);
          if (!parsed.ok) { toast(parsed.reason); render(); return; }
          applyDataset(parsed, 'sheet "' + (parsed.sheet || '') + '" of ' + name);
        };
        reader.onerror = function () { toast('Could not read "' + name + '".'); };
        reader.readAsArrayBuffer(file);
      } else {
        var tr = new FileReader();
        tr.onload = function () { applyDataset(parseCSV(String(tr.result || '')), name); };
        tr.onerror = function () { toast('Could not read "' + name + '".'); };
        tr.readAsText(file);
      }
    });

    function applyDataset(parsed, source) {
      cur.dataset.rows = parsed.rows;
      if (parsed.xLabel) cur.dataset.xLabel = parsed.xLabel;
      if (parsed.yLabel) cur.dataset.yLabel = parsed.yLabel;
      cur.skipped = parsed.skipped || [];
      cur.updatedAt = new Date().toISOString();
      render();
      toast(parsed.rows.length + ' point' + (parsed.rows.length === 1 ? '' : 's') + ' loaded from ' + source + (parsed.skipped.length ? ' — ' + parsed.skipped.length + ' row' + (parsed.skipped.length === 1 ? '' : 's') + ' could not be read (listed below the table).' : '.'));
    }

    on('ra-labels', 'click', function () {
      cur.dataset.xLabel = ($('ra-xlabel').value || '').slice(0, 40);
      cur.dataset.xUnit = ($('ra-xunit').value || '').slice(0, 20);
      cur.dataset.yLabel = ($('ra-ylabel').value || '').slice(0, 40);
      cur.dataset.yUnit = ($('ra-yunit').value || '').slice(0, 20);
      cur.updatedAt = new Date().toISOString();
      render();
    });

    form('ra-rows-form', function (fd) {
      var rows = [], skipped = [];
      var n = cur.dataset.rows.length;
      for (var i = 0; i < n; i++) {
        var xs = String(fd.get('x' + i) == null ? '' : fd.get('x' + i)).trim();
        var ys = String(fd.get('y' + i) == null ? '' : fd.get('y' + i)).trim();
        var g = String(fd.get('g' + i) || '').trim().slice(0, 40);
        if (!xs && !ys && !g) continue; // blanked-out row: removed
        var xv = toNum(xs), yv = toNum(ys);
        if (xv == null || yv == null) { skipped.push({ line: i + 1, reason: 'row in the table has no usable x or y number' }); continue; }
        rows.push({ x: xv, y: yv, group: g });
      }
      var nx = String(fd.get('x_new') || '').trim(), ny = String(fd.get('y_new') || '').trim();
      if (nx || ny || String(fd.get('g_new') || '').trim()) {
        var nxv = toNum(nx), nyv = toNum(ny);
        if (nxv == null || nyv == null) skipped.push({ line: n + 1, reason: 'new row has no usable x or y number' });
        else rows.push({ x: nxv, y: nyv, group: String(fd.get('g_new') || '').trim().slice(0, 40) });
      }
      cur.dataset.rows = rows.slice(0, MAX_ROWS);
      cur.skipped = skipped;
      cur.updatedAt = new Date().toISOString();
      render();
      toast(rows.length + ' point' + (rows.length === 1 ? '' : 's') + ' in the dataset' + (skipped.length ? ' — ' + skipped.length + ' row' + (skipped.length === 1 ? '' : 's') + ' skipped (listed below the table).' : '.'));
    });
    host.querySelectorAll('[data-ra-delrow]').forEach(function (b) {
      b.addEventListener('click', function () {
        cur.dataset.rows.splice(+b.getAttribute('data-ra-delrow'), 1);
        cur.updatedAt = new Date().toISOString();
        render();
      });
    });
    on('ra-errbars', 'change', function () { showErrBars = $('ra-errbars').checked; render(); });

    form('ra-unknown-form', function (fd) { cur.unknowns = String(fd.get('unknowns') || '').slice(0, 500); cur.updatedAt = new Date().toISOString(); render(); });
    form('ra-beer-form', function (fd) {
      cur.beer = { a: toNum(fd.get('a')), epsilon: toNum(fd.get('epsilon')), path: toNum(fd.get('path')) == null ? 1 : toNum(fd.get('path')) };
      cur.updatedAt = new Date().toISOString(); render();
      if (cur.beer.a == null || cur.beer.epsilon == null) toast('Enter an absorbance, an ε and a path length — a missing value gives no concentration.');
    });
    form('ra-expr-form', function (fd) {
      cur.expression.control = String(fd.get('control') || '').slice(0, 2000);
      cur.expression.treated = String(fd.get('treated') || '').slice(0, 2000);
      cur.updatedAt = new Date().toISOString(); render();
    });
    form('ra-peak-form', function (fd) { cur.peakThreshold = toNum(fd.get('threshold')); cur.updatedAt = new Date().toISOString(); render(); });
    form('ra-expected-form', function (fd) {
      cur.expected.value = toNum(fd.get('expected'));
      cur.expected.unit = String(fd.get('unit') || '').slice(0, 20);
      var tol = toNum(fd.get('tolerance'));
      cur.expected.tolerancePct = tol == null ? 10 : tol;
      cur.updatedAt = new Date().toISOString(); render();
      if (cur.expected.value == null) toast('Enter an expected value to compare against.');
    });
    form('ra-notes-form', function (fd) {
      cur.notes.observation = String(fd.get('observation') || '').slice(0, 2000);
      cur.notes.interpretation = String(fd.get('interpretation') || '').slice(0, 2000);
      cur.updatedAt = new Date().toISOString(); render(); toast('Notes saved in this analysis.');
    });

    // Image annotation.
    var imgInput = $('ra-image');
    if (imgInput) imgInput.addEventListener('change', function () {
      var file = imgInput.files && imgInput.files[0];
      if (!file) return;
      if (file.size > MAX_IMAGE_BYTES) { toast('"' + file.name + '" is over the 500 KB image limit (' + Math.round(file.size / 1024) + ' KB) — it was not uploaded.'); render(); return; }
      if (typeof FileReader === 'undefined') { toast('Image upload is not supported in this browser.'); return; }
      var reader = new FileReader();
      reader.onload = function () {
        cur.image = { name: file.name, dataUrl: String(reader.result || '') };
        cur.annotations = [];
        cur.updatedAt = new Date().toISOString();
        render(); toast('Image uploaded — click it to add markers.');
      };
      reader.onerror = function () { toast('Could not read "' + file.name + '".'); };
      reader.readAsDataURL(file);
    });
    var imgWrap = $('ra-img-wrap');
    if (imgWrap) imgWrap.addEventListener('click', function (ev) {
      var rect = imgWrap.getBoundingClientRect();
      var xPct = Math.max(0, Math.min(100, (ev.clientX - rect.left) / rect.width * 100));
      var yPct = Math.max(0, Math.min(100, (ev.clientY - rect.top) / rect.height * 100));
      var labelInput = $('ra-marker-label');
      cur.annotations.push({ id: uid('m'), xPct: round(xPct, 1), yPct: round(yPct, 1), label: labelInput ? labelInput.value.trim().slice(0, 120) : '' });
      cur.updatedAt = new Date().toISOString();
      render();
      var next = $('ra-marker-label'); if (next) next.focus();
    });
    host.querySelectorAll('[data-ra-marker]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var m = cur.annotations.filter(function (x) { return x.id === inp.getAttribute('data-ra-marker'); })[0];
        if (m) { m.label = inp.value.trim().slice(0, 120); cur.updatedAt = new Date().toISOString(); }
      });
    });
    host.querySelectorAll('[data-ra-delmarker]').forEach(function (b) {
      b.addEventListener('click', function () {
        cur.annotations = cur.annotations.filter(function (x) { return x.id !== b.getAttribute('data-ra-delmarker'); });
        cur.updatedAt = new Date().toISOString(); render();
      });
    });
    on('ra-img-remove', 'click', function () { cur.image = null; cur.annotations = []; cur.updatedAt = new Date().toISOString(); render(); });

    // Unit converter (local only — not part of the saved analysis).
    on('ra-conv-go', 'click', function () {
      var v = toNum($('ra-conv-val').value);
      var from = $('ra-conv-from').value, to = $('ra-conv-to').value;
      var out = $('ra-conv-out');
      if (v == null) { convResult = 'Enter a number first.'; if (out) out.textContent = convResult; return; }
      var c = convertUnit(v, from, to);
      convResult = c == null ? 'Cannot convert ' + from + ' to ' + to + ' — different families, or unknown unit.' : fmt(v) + ' ' + from + ' = ' + fmt(c) + ' ' + to;
      if (out) out.textContent = convResult;
    });

    // Save & export.
    on('ra-save', 'click', function () {
      cur.updatedAt = new Date().toISOString();
      var list = loadSaved().filter(function (x) { return x.id !== cur.id; });
      list.unshift(sanitiseAnalysis(JSON.parse(JSON.stringify(cur))));
      if (storeSaved(list)) { saved = list; render(); toast('Analysis saved in this browser.'); }
      else toast('Could not save — browser storage is full or blocked. Export JSON below to keep a copy.');
    });
    on('ra-svg', 'click', function () {
      var svg = $('ra-chart-svg');
      if (!svg) { toast('No graph to download yet — add data first.'); return; }
      var text = new XMLSerializer().serializeToString(svg);
      if (download('labora-graph.svg', text, 'image/svg+xml')) toast('Graph downloaded as SVG.');
    });
    on('ra-png', 'click', function () {
      var svg = $('ra-chart-svg');
      if (!svg) { toast('No graph to download yet — add data first.'); return; }
      try {
        var text = new XMLSerializer().serializeToString(svg);
        var blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var img = new Image();
        img.onload = function () {
          try {
            var canvas = document.createElement('canvas');
            canvas.width = 1280; canvas.height = 720;
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            URL.revokeObjectURL(url);
            if (canvas.toBlob) canvas.toBlob(function (b) {
              if (!b) { toast('PNG export failed in this browser.'); return; }
              var u2 = URL.createObjectURL(b);
              var a = document.createElement('a'); a.href = u2; a.download = 'labora-graph.png';
              document.body.appendChild(a); a.click();
              setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(u2); }, 100);
              toast('Graph downloaded as PNG.');
            }, 'image/png');
            else toast('PNG export is not supported in this browser — try the SVG download.');
          } catch (e) { toast('PNG export failed in this browser.'); }
        };
        img.onerror = function () { URL.revokeObjectURL(url); toast('PNG export failed in this browser.'); };
        img.src = url;
      } catch (e) { toast('PNG export failed in this browser.'); }
    });
    on('ra-json', 'click', function () {
      var payload = { analysis: cur, calculations: res, exportedAt: new Date().toISOString(), note: 'Fits and unknowns are estimates from the supplied data, not measurements. Guidance is general, not a diagnosis.' };
      if (download('labora-analysis.json', JSON.stringify(payload, null, 2), 'application/json')) toast('Calculations and annotations exported as JSON.');
    });
    on('ra-print', 'click', function () {
      try {
        var w = window.open('', '_blank');
        if (!w || !w.document) { toast('Pop-up blocked — allow pop-ups for this site to print, or use Export JSON below.'); return; }
        w.document.write(printableAnalysisHtml(cur, computeResults(cur)));
        w.document.close(); w.focus();
        setTimeout(function () { try { w.print(); } catch (e) { /* print cancelled */ } }, 100);
      } catch (e) { toast('Could not open the print view.'); }
    });
    on('ra-to-notebook', 'click', function () {
      if (!L() || typeof L().saveNote !== 'function') { toast('Notebook did not load — press Retry on the page banner.'); return; }
      var courseSel = $('ra-course');
      L().saveNote('Results Analyzer — ' + (cur.title || (KINDS[cur.kind] || {}).label || 'analysis'), buildSummary(cur, computeResults(cur)), courseSel ? courseSel.value : '', { kind: 'results', tags: ['results-analyzer', cur.kind] });
    });
    on('ra-to-course', 'click', function () {
      var courseSel = $('ra-course');
      var courseId = courseSel ? courseSel.value : '';
      if (!courseId) { toast('Pick a course first.'); return; }
      if (!window.LaboraCourses || typeof window.LaboraCourses.addResult !== 'function' || typeof window.LaboraCourses.list !== 'function') { toast('My Courses did not load — press Retry on the page banner.'); return; }
      var r = window.LaboraCourses.addResult(window.LaboraCourses.list(), courseId, { title: 'Results Analyzer — ' + (cur.title || (KINDS[cur.kind] || {}).label || 'analysis'), text: buildSummary(cur, computeResults(cur)) });
      if (!r) { toast('Could not save to that course — a title is required.'); return; }
      if (typeof window.LaboraCourses.persist === 'function') window.LaboraCourses.persist();
      toast('Analysis summary saved to that course.');
    });
    on('ra-to-r', 'click', function () {
      if (!window.LaboraAnalyze || typeof window.LaboraAnalyze.setRCode !== 'function') { toast('R Code Lab did not load — press Retry on the page banner.'); return; }
      window.LaboraAnalyze.setRCode(rCodeFor(cur, computeResults(cur)));
      document.body.classList.add('show-rlab');
      if (L()) L().show('analyse');
      var t = $('r-lab');
      if (t && t.scrollIntoView) setTimeout(function () { t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
      toast('Your data is in the R editor — press “Start R”, then “Run code”.');
    });
  }

  window.LaboraResults = {
    render: render,
    // Pure model, exported for tests.
    parseCSV: parseCSV, parseRows: parseRows, parseXLSX: parseXLSX,
    describeStats: describeStats, linearRegression: linearRegression,
    regressionOfRows: regressionOfRows, standardCurveFit: standardCurveFit,
    unknownFromCurve: unknownFromCurve, beerLambert: beerLambert,
    titrationEndpoint: titrationEndpoint, lineweaverBurk: lineweaverBurk,
    ddctFoldChange: ddctFoldChange, findPeaks: findPeaks,
    aggregateByX: aggregateByX, groupStats: groupStats,
    convertUnit: convertUnit, compareExpected: compareExpected,
    guidanceFor: guidanceFor, chartSVG: chartSVG,
    newAnalysis: newAnalysis, sanitiseAnalysis: sanitiseAnalysis,
    computeResults: computeResults, buildSummary: buildSummary,
    buildObservations: buildObservations, parseCtPairs: parseCtPairs,
    rCodeFor: rCodeFor, emptyDataset: emptyDataset,
    KINDS: KINDS, MAX_IMAGE_BYTES: MAX_IMAGE_BYTES, MAX_ROWS: MAX_ROWS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraResults;
})();
