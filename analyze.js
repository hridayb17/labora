/* Labora — Analyze + Learn modules (analyze.js)
 * Client-side only. No Lab AI, no fake data, no invented papers.
 * Gel Scan measures real pixels from a photo the user uploads.
 * R Code Lab runs real R in the browser via WebR (loaded lazily).
 * Toolkit calculators are deterministic formulas with working shown.
 * Molecular View animations are labelled diagrams, not real footage.
 * Quiz uses fresh numbers, not the worked examples from any notes.
 */
(function () {
  'use strict';

  var L = window.Labora;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function num(v, fallback) {
    var n = parseFloat(v);
    return isFinite(n) ? n : fallback;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n, dp) {
    if (!isFinite(n)) return '—';
    return Number(n).toFixed(dp == null ? 2 : dp);
  }
  function today() { return new Date().toLocaleDateString(); }

  /* ============================================================
   * 1. GEL SCAN
   * ============================================================ */
  var gel = {
    img: null,          // HTMLImageElement (uploaded photo)
    imgData: null,      // ImageData of the drawn canvas
    canvas: null, ctx: null,
    drawW: 0, drawH: 0,
    invert: false,      // white bands on a dark background
    topPct: 8,          // well line, % down from the top of the photo
    lanes: [],          // [{lane, bands:[{y, rf, bright}]}]
    fit: null,          // {slope, intercept, r2, ladderRfMin, ladderRfMax, sizeMin, sizeMax}
    ladderSizes: [1000, 750, 500, 250, 100]
  };

  function renderGel() {
    var host = $('#gel-scan');
    if (!host) return;
    host.innerHTML =
      '<p class="muted">Upload a photo of a real agarose gel. Labora measures the dark bands in the photo — it never invents a band or a size. Bands it cannot size are labelled "cannot size", never guessed.</p>' +
      '<label for="gel-file">Gel photo (JPG or PNG)</label>' +
      '<input type="file" id="gel-file" accept="image/jpeg,image/png">' +
      '<div class="row">' +
        '<div><label for="gel-lanes">Number of lanes</label>' +
        '<input type="number" id="gel-lanes" min="1" max="12" value="4" style="max-width:120px"></div>' +
        '<div><label for="gel-ladder">Ladder lane</label>' +
        '<select id="gel-ladder" style="max-width:120px"></select></div>' +
        '<div style="flex:1;min-width:200px"><label for="gel-thresh">Detection sensitivity (higher = only darker bands)</label>' +
        '<input type="range" id="gel-thresh" min="5" max="90" value="30">' +
        '<span class="muted" id="gel-thresh-val">30</span></div>' +
      '</div>' +
      '<label for="gel-sizes">Ladder band sizes, top band first (bp, comma separated)</label>' +
      '<input type="text" id="gel-sizes" value="1000,750,500,250,100">' +
      '<div class="row">' +
        '<label style="display:flex;align-items:center;gap:6px;font-weight:400"><input type="checkbox" id="gel-invert" style="width:auto"> Invert colours — use this if your bands are white/light on a dark background</label>' +
        '<div><label for="gel-top">Well line — distance from top (%)</label>' +
        '<input type="range" id="gel-top" min="0" max="25" value="8" style="max-width:160px"> <span class="muted" id="gel-top-val">8%</span></div>' +
      '</div>' +
      '<p class="muted">How it works: lanes are evenly spaced across the photo, starting just below the wells at the top. ' +
      'The ladder lane calibrates the gel: log<sub>10</sub>(size) is fitted against Rf, and unknown bands are sized from that fit only. ' +
      'If the photo is rotated, cropped so the wells are not near the top, or the lanes are not evenly spaced, move the well-line slider, lower the sensitivity, or re-take the photo straight-on with the wells at the top — a misaligned photo gives wrong Rf values, so bands it cannot size are labelled "cannot size", never guessed.</p>' +
      '<div class="row"><button class="btn primary" id="gel-detect" type="button" disabled>Detect bands</button>' +
      '<button class="btn" id="gel-save" type="button" disabled>Save results to Notebook</button></div>' +
      '<canvas id="gel-canvas" style="max-width:100%;margin-top:14px;border:1px solid var(--border);border-radius:10px;display:none"></canvas>' +
      '<div id="gel-results"></div>';

    var fileInput = $('#gel-file', host);
    var lanesInput = $('#gel-lanes', host);
    var ladderSel = $('#gel-ladder', host);
    var thresh = $('#gel-thresh', host);
    var threshVal = $('#gel-thresh-val', host);
    var sizesInput = $('#gel-sizes', host);
    var invertBox = $('#gel-invert', host);
    var topSlider = $('#gel-top', host);
    var topVal = $('#gel-top-val', host);
    var detectBtn = $('#gel-detect', host);
    var saveBtn = $('#gel-save', host);
    var results = $('#gel-results', host);
    gel.canvas = $('#gel-canvas', host);
    gel.ctx = gel.canvas.getContext('2d');

    function rebuildLadderOptions() {
      var n = Math.max(1, Math.min(12, parseInt(lanesInput.value, 10) || 4));
      var prev = ladderSel.value || '1';
      ladderSel.innerHTML = '';
      for (var i = 1; i <= n; i++) {
        var o = document.createElement('option');
        o.value = String(i); o.textContent = 'Lane ' + i;
        ladderSel.appendChild(o);
      }
      ladderSel.value = (parseInt(prev, 10) >= 1 && parseInt(prev, 10) <= n) ? prev : '1';
    }
    rebuildLadderOptions();
    lanesInput.addEventListener('change', rebuildLadderOptions);
    thresh.addEventListener('input', function () { threshVal.textContent = thresh.value; });
    topSlider.addEventListener('input', function () { topVal.textContent = topSlider.value + '%'; gel.topPct = parseInt(topSlider.value, 10) || 8; });

    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (!/^image\/(jpeg|png)$/.test(file.type)) {
        results.innerHTML = '<p><strong>That file is not a JPG or PNG.</strong> Please choose a gel photo in JPG or PNG format.</p>';
        return;
      }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        gel.img = img;
        fileInput.value = ''; // allow re-selecting the same file to re-run it
        var maxW = 800;
        var scale = Math.min(1, maxW / img.naturalWidth);
        gel.drawW = Math.max(1, Math.round(img.naturalWidth * scale));
        gel.drawH = Math.max(1, Math.round(img.naturalHeight * scale));
        gel.canvas.width = gel.drawW;
        gel.canvas.height = gel.drawH;
        gel.ctx.drawImage(img, 0, 0, gel.drawW, gel.drawH);
        gel.imgData = gel.ctx.getImageData(0, 0, gel.drawW, gel.drawH);
        gel.canvas.style.display = 'block';
        gel.lanes = []; gel.fit = null;
        detectBtn.disabled = false;
        saveBtn.disabled = true;
        results.innerHTML = '<p>Photo loaded (' + gel.drawW + ' × ' + gel.drawH + ' px). Set the lane count and ladder lane, then press <strong>Detect bands</strong>.</p>';
      };
      img.onerror = function () {
        results.innerHTML = '<p><strong>Could not read that image file.</strong> Try a different JPG or PNG photo.</p>';
      };
      img.src = url;
    });

    detectBtn.addEventListener('click', function () {
      if (!gel.imgData) return;
      gel.ladderSizes = sizesInput.value.split(',')
        .map(function (s) { return parseFloat(s.trim()); })
        .filter(function (n) { return isFinite(n) && n > 0; });
      if (gel.ladderSizes.length < 2) {
        results.innerHTML = '<p><strong>Enter at least two ladder sizes</strong> (comma separated, top band first) so a calibration line can be fitted.</p>';
        return;
      }
      var descending = true;
      for (var si = 1; si < gel.ladderSizes.length; si++) if (gel.ladderSizes[si] >= gel.ladderSizes[si - 1]) descending = false;
      if (!descending) {
        results.innerHTML = '<p><strong>Ladder sizes should be largest first</strong> (top band first, e.g. 1000,750,500,250,100). The bands are paired top-to-bottom with the sizes you enter, so an ascending list sizes everything backwards.</p>';
        return;
      }
      gel.invert = !!invertBox.checked;
      gel.topPct = parseInt(topSlider.value, 10) || 8;
      detectBands(host, results, parseInt(lanesInput.value, 10) || 4,
        parseInt(ladderSel.value, 10) || 1, parseInt(thresh.value, 10));
      var anyBand = gel.lanes.some(function (ln) { return ln.bands.length > 0; });
      saveBtn.disabled = !anyBand;
    });

    saveBtn.addEventListener('click', function () {
      if (!gel.lanes.length) return;
      var lines = ['Gel Scan — ' + today(), ''];
      lines.push('Ladder sizes (bp, top band first): ' + gel.ladderSizes.join(', '));
      if (gel.fit) {
        lines.push('Calibration: log10(size) = ' + fmt(gel.fit.intercept, 3) + ' + ' + fmt(gel.fit.slope, 3) + ' × Rf   (R² = ' + fmt(gel.fit.r2, 3) + ')');
      } else {
        lines.push('Calibration: no fit — ladder bands were not detected.');
      }
      lines.push('');
      gel.lanes.forEach(function (lane) {
        lines.push('Lane ' + lane.lane + ':');
        if (!lane.bands.length) { lines.push('  No bands detected.'); return; }
        lane.bands.forEach(function (b, i) {
          var s = '  Band ' + (i + 1) + ': Rf ' + fmt(b.rf, 2) + ', brightness ' + fmt(b.bright, 2);
          if (b.size) s += ', ≈ ' + Math.round(b.size) + ' bp';
          if (b.flag) s += ' (' + b.flag + ')';
          lines.push(s);
        });
      });
      lines.push('', 'Measured from an uploaded gel photo in Labora. Bands flagged "cannot size" were not given a size.');
      L.saveNote('Gel Scan — ' + today(), lines.join('\n'));
      L.toast('Gel results saved to Notebook');
    });
  }

  // Geometry: wells sit near the top of the photo; lanes run downwards.
  // The well line is user-adjustable (default 8%): cropped photos whose
  // wells are lower need a larger value, or Rf values are wrong.
  function gelGeometry() {
    return {
      top: gel.drawH * (gel.topPct / 100),   // well line
      bottom: gel.drawH * 0.94,              // end of lane
      marginX: gel.drawW * 0.04
    };
  }

  function detectBands(host, results, nLanes, ladderLane, threshPct) {
    var g = gelGeometry();
    var laneLen = g.bottom - g.top;
    var laneW = (gel.drawW - 2 * g.marginX) / nLanes;
    var data = gel.imgData.data, W = gel.drawW, H = gel.drawH;
    var threshold = threshPct / 100; // fraction of max darkness (0-1)

    gel.lanes = [];
    for (var li = 0; li < nLanes; li++) {
      var x0 = Math.round(g.marginX + li * laneW + laneW * 0.2);
      var x1 = Math.round(g.marginX + (li + 1) * laneW - laneW * 0.2);
      if (x1 <= x0) x1 = x0 + 1;
      // Average darkness per row across the lane width.
      var profile = [];
      for (var y = Math.round(g.top); y < Math.round(g.bottom); y++) {
        var sum = 0, count = 0;
        for (var x = x0; x <= x1; x++) {
          var idx = (y * W + x) * 4;
          var lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          // Darkness: dark bands on a light gel, or (inverted) light bands on a dark gel.
          sum += gel.invert ? lum / 255 : (255 - lum) / 255;
          count++;
        }
        profile.push(sum / Math.max(1, count));
      }
      // Light smoothing (3-row moving average) to reduce noise.
      var smooth = profile.map(function (_, i) {
        var a = profile[Math.max(0, i - 1)], b = profile[i], c = profile[Math.min(profile.length - 1, i + 1)];
        return (a + b + c) / 3;
      });
      // Local maxima above threshold = bands. Merge peaks closer than 6 px.
      var peaks = [];
      for (var i = 1; i < smooth.length - 1; i++) {
        if (smooth[i] >= threshold && smooth[i] >= smooth[i - 1] && smooth[i] >= smooth[i + 1]) {
          if (peaks.length && i - peaks[peaks.length - 1].i < 6) {
            if (smooth[i] > smooth[peaks[peaks.length - 1].i]) peaks[peaks.length - 1] = { i: i, bright: smooth[i] };
          } else {
            peaks.push({ i: i, bright: smooth[i] });
          }
        }
      }
      var bands = peaks.map(function (p) {
        var y = Math.round(g.top) + p.i;
        return { y: y, rf: (y - g.top) / laneLen, bright: p.bright, size: null, flag: null };
      });
      gel.lanes.push({ lane: li + 1, x0: x0, x1: x1, bands: bands });
    }

    // Ladder calibration: pair detected ladder bands (top to bottom) with
    // entered sizes (largest first). Fit log10(size) = a + b * Rf.
    gel.fit = null;
    var ladder = gel.lanes[ladderLane - 1];
    if (ladder && ladder.bands.length >= 2 && gel.ladderSizes.length >= 2) {
      var pairs = [];
      var n = Math.min(ladder.bands.length, gel.ladderSizes.length);
      for (var k = 0; k < n; k++) {
        pairs.push({ rf: ladder.bands[k].rf, logSize: Math.log10(gel.ladderSizes[k]) });
      }
      gel.fit = linearFit(pairs.map(function (p) { return p.rf; }), pairs.map(function (p) { return p.logSize; }));
      gel.fit.pairs = pairs.length;
      gel.fit.ladderRfMin = Math.min.apply(null, pairs.map(function (p) { return p.rf; }));
      gel.fit.ladderRfMax = Math.max.apply(null, pairs.map(function (p) { return p.rf; }));
      gel.fit.sizeMin = Math.min.apply(null, gel.ladderSizes.slice(0, n));
      gel.fit.sizeMax = Math.max.apply(null, gel.ladderSizes.slice(0, n));
      gel.fit.paired = n;
    }

    // Size unknown bands from the fit; flag faint / out-of-range honestly.
    gel.lanes.forEach(function (lane) {
      var maxBright = 0;
      lane.bands.forEach(function (b) { if (b.bright > maxBright) maxBright = b.bright; });
      lane.bands.forEach(function (b) {
        b.flag = null; b.size = null;
        if (maxBright > 0 && b.bright < 0.35 * maxBright) b.flag = 'faint';
        if (lane.lane === ladderLane) {
          // Ladder bands: the entered size is the reference, not a measurement.
          var idx = lane.bands.indexOf(b);
          if (idx < gel.ladderSizes.length) b.size = gel.ladderSizes[idx];
          return;
        }
        if (!gel.fit) { b.flag = (b.flag ? b.flag + '; ' : '') + 'cannot size — no ladder calibration'; return; }
        if (b.rf < gel.fit.ladderRfMin || b.rf > gel.fit.ladderRfMax) {
          b.flag = (b.flag ? b.flag + '; ' : '') + 'out of range — cannot size';
          return;
        }
        var est = Math.pow(10, gel.fit.intercept + gel.fit.slope * b.rf);
        if (est < gel.fit.sizeMin * 0.8 || est > gel.fit.sizeMax * 1.2) {
          b.flag = (b.flag ? b.flag + '; ' : '') + 'out of range — cannot size';
          return;
        }
        b.size = est;
      });
    });

    drawGelOverlay();
    renderGelResults(results, nLanes, ladderLane, threshold);
  }

  function linearFit(xs, ys) {
    var n = xs.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (var i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    var denom = n * sxx - sx * sx;
    var slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
    var intercept = (sy - slope * sx) / n;
    var yMean = sy / n, ssTot = 0, ssRes = 0;
    for (var j = 0; j < n; j++) {
      var pred = intercept + slope * xs[j];
      ssTot += (ys[j] - yMean) * (ys[j] - yMean);
      ssRes += (ys[j] - pred) * (ys[j] - pred);
    }
    return { slope: slope, intercept: intercept, r2: ssTot === 0 ? 0 : 1 - ssRes / ssTot };
  }

  function drawGelOverlay() {
    if (!gel.img) return;
    var ctx = gel.ctx, g = gelGeometry();
    ctx.drawImage(gel.img, 0, 0, gel.drawW, gel.drawH);
    // Lane dividers + well line.
    ctx.strokeStyle = 'rgba(70,232,177,0.7)'; ctx.lineWidth = 1;
    var n = gel.lanes.length;
    var laneW = (gel.drawW - 2 * g.marginX) / Math.max(1, n);
    for (var i = 0; i <= n; i++) {
      var x = g.marginX + i * laneW;
      ctx.beginPath(); ctx.moveTo(x, g.top); ctx.lineTo(x, g.bottom); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(243,185,107,0.9)';
    ctx.beginPath(); ctx.moveTo(g.marginX, g.top); ctx.lineTo(gel.drawW - g.marginX, g.top); ctx.stroke();
    // Detected bands.
    gel.lanes.forEach(function (lane) {
      lane.bands.forEach(function (b) {
        ctx.strokeStyle = '#46E8B1'; ctx.lineWidth = 2;
        ctx.strokeRect(lane.x0 - 2, b.y - 5, (lane.x1 - lane.x0) + 4, 10);
        ctx.fillStyle = '#46E8B1'; ctx.font = 'bold 13px Inter, sans-serif';
        var label = b.size ? ('≈ ' + Math.round(b.size) + ' bp') : 'cannot size';
        ctx.fillText(label, lane.x0, Math.min(gel.drawH - 4, b.y + 22));
      });
    });
  }

  function renderGelResults(results, nLanes, ladderLane, threshold) {
    var html = '<h3>Results</h3>';
    if (gel.fit) {
      html += '<p>Ladder calibration (lane ' + ladderLane + ', ' + gel.fit.paired + ' bands paired): ' +
        'log<sub>10</sub>(size) = ' + fmt(gel.fit.intercept, 3) + ' + ' + fmt(gel.fit.slope, 3) + ' × Rf' +
        ' &nbsp;·&nbsp; R² = ' + fmt(gel.fit.r2, 3) +
        (gel.fit.r2 < 0.9 ? ' — <strong>weak fit</strong>: treat sizes as rough estimates, and check the ladder lane and sizes.</p>' : '.</p>');
    } else {
      html += '<p><strong>No ladder calibration.</strong> Fewer than two ladder bands were detected in lane ' + ladderLane +
        ' — try lowering the sensitivity, checking the ladder lane, or using a clearer photo. Unknown bands are reported as "cannot size".</p>';
    }
    html += '<table><tr><th>Lane</th><th>Band</th><th>Rf</th><th>Brightness</th><th>Size</th><th>Notes</th></tr>';
    var anyBand = false;
    gel.lanes.forEach(function (lane) {
      if (!lane.bands.length) {
        html += '<tr><td>' + lane.lane + (lane.lane === ladderLane ? ' (ladder)' : '') + '</td><td colspan="5" class="muted">No bands detected above the threshold.</td></tr>';
        return;
      }
      lane.bands.forEach(function (b, i) {
        anyBand = true;
        html += '<tr><td>' + lane.lane + (lane.lane === ladderLane ? ' (ladder)' : '') + '</td>' +
          '<td>' + (i + 1) + '</td><td>' + fmt(b.rf, 2) + '</td><td>' + fmt(b.bright, 2) + '</td>' +
          '<td>' + (b.size ? '≈ ' + Math.round(b.size) + ' bp' : 'cannot size') + '</td>' +
          '<td>' + (b.flag ? esc(b.flag) : '—') + '</td></tr>';
      });
    });
    html += '</table>';
    if (!anyBand) html += '<p class="muted">No bands found. Lower the detection sensitivity, or check the photo is a gel (dark bands on a light background, or invert it) and that lanes run top to bottom.</p>';
    html += '<p class="muted">Rf = distance from the well ÷ total lane length. Brightness is relative darkness (0–1) within the photo. Sizes are estimates from the ladder fit, not exact measurements.</p>';
    results.innerHTML = html;
    L.toast('Gel scan complete');
  }

  /* ============================================================
   * 2. R CODE LAB (WebR, loaded lazily on click)
   * ============================================================ */
  var R_TEMPLATES = {
    ddct: {
      label: 'ΔΔCt analysis',
      code: [
        '# Delta-delta Ct analysis (relative quantification)',
        '# Ct = the cycle where fluorescence crosses the threshold.',
        '# Lower Ct = more starting template. Fold change = 2^(-ddCt).',
        '',
        '# --- Your data: one row per sample ---',
        '# ct_target: Ct of your gene of interest',
        '# ct_ref:    Ct of your reference (housekeeping) gene',
        'samples <- data.frame(',
        '  sample    = c("Control 1", "Control 2", "Treated 1", "Treated 2"),',
        '  group     = c("control", "control", "treated", "treated"),',
        '  ct_target = c(24.1, 24.5, 21.0, 21.4),   # edit these',
        '  ct_ref    = c(18.0, 18.2, 18.1, 17.9)    # edit these',
        ')',
        '',
        '# Step 1: normalise each sample to its reference gene',
        'samples$dCt <- samples$ct_target - samples$ct_ref',
        '',
        '# Step 2: compare treated to the average control dCt',
        'control_mean <- mean(samples$dCt[samples$group == "control"])',
        'samples$ddCt <- samples$dCt - control_mean',
        '',
        '# Step 3: fold change (2^-ddCt). >1 = upregulated, <1 = downregulated',
        'samples$fold_change <- 2^(-samples$ddCt)',
        'print(samples)',
        'cat("\\nMean fold change (treated):",',
        '    mean(samples$fold_change[samples$group == "treated"]), "\\n")'
      ].join('\n')
    },
    stdcurve: {
      label: 'Standard curve',
      code: [
        '# qPCR standard curve: Ct vs log10(copy number)',
        '# A slope near -3.32 means ~100% efficiency.',
        '# Efficiency (%) = (10^(-1/slope) - 1) * 100',
        '',
        '# --- Your data: known standards ---',
        'standards <- data.frame(',
        '  copies = c(1e6, 1e5, 1e4, 1e3, 1e2),   # known copy numbers',
        '  ct     = c(15.2, 18.5, 21.9, 25.1, 28.6) # measured Ct values',
        ')',
        'standards$log_copies <- log10(standards$copies)',
        '',
        'fit <- lm(ct ~ log_copies, data = standards)',
        'print(summary(fit))',
        '',
        'slope <- coef(fit)[2]',
        'efficiency <- (10^(-1 / slope) - 1) * 100',
        'cat("\\nSlope:", slope, "\\nEfficiency (%):", efficiency, "\\n")',
        'cat("R-squared:", summary(fit)$r.squared, "\\n")',
        '',
        '# Estimate copies in an unknown sample from its Ct:',
        'unknown_ct <- 23.4   # edit this',
        'log_copies <- (unknown_ct - coef(fit)[1]) / slope',
        'cat("Unknown sample copies:", 10^log_copies, "\\n")'
      ].join('\n')
    },
    gelsize: {
      label: 'Gel sizing from a ladder',
      code: [
        '# Estimate DNA fragment sizes from a gel ladder',
        '# Idea: log10(size) falls in a straight line against Rf',
        '# (distance migrated / total lane length). Fit the ladder,',
        '# then read unknown bands off that line.',
        '',
        '# --- Ladder: sizes (bp) and Rf, top band first ---',
        'ladder <- data.frame(',
        '  size_bp = c(1000, 750, 500, 250, 100),',
        '  rf      = c(0.18, 0.30, 0.44, 0.62, 0.80)  # measure in Gel Scan',
        ')',
        'ladder$log_size <- log10(ladder$size_bp)',
        '',
        'fit <- lm(log_size ~ rf, data = ladder)',
        'print(summary(fit))',
        '',
        '# --- Unknown bands: their Rf values ---',
        'unknown_rf <- c(0.25, 0.52)   # edit these',
        'estimated_bp <- 10^predict(fit, newdata = data.frame(rf = unknown_rf))',
        'print(data.frame(rf = unknown_rf, estimated_bp = round(estimated_bp)))',
        '',
        '# Honest check: only trust sizes inside the ladder range.',
        'cat("Ladder Rf range:", range(ladder$rf), "\\n")',
        'cat("Ladder size range (bp):", range(ladder$size_bp), "\\n")'
      ].join('\n')
    },
    ttest: {
      label: 't-test',
      code: [
        '# Two-sample t-test: is the difference between two groups real,',
        '# or could it plausibly be chance? A small p-value (< 0.05)',
        '# means the difference is unlikely to be chance alone.',
        '# It does NOT prove the size or importance of the effect.',
        '',
        '# --- Your data: one measurement per replicate ---',
        'control <- c(12.1, 11.8, 12.4, 11.9, 12.2)  # edit these',
        'treated <- c(15.3, 14.8, 15.7, 15.1, 15.5)  # edit these',
        '',
        'cat("Control mean:", mean(control), " SD:", sd(control), "\\n")',
        'cat("Treated mean:", mean(treated), " SD:", sd(treated), "\\n")',
        '',
        '# Welch t-test (does not assume equal variances)',
        'result <- t.test(treated, control)',
        'print(result)',
        '',
        '# Effect size: how big is the difference, in standard deviations?',
        'pooled_sd <- sqrt((var(control) + var(treated)) / 2)',
        'cohens_d <- (mean(treated) - mean(control)) / pooled_sd',
        'cat("Cohen\'s d:", cohens_d, "\\n")'
      ].join('\n')
    }
  };

  var rLab = { webR: null, loading: false, loaded: false };
  // Pending R code from another tool (Results Analyzer "Send to R"):
  // setRCode stores it and fills the editor now if rendered, or on the
  // next renderR otherwise. It never runs anything by itself.
  var pendingRCode = null;
  function setRCode(code) {
    pendingRCode = String(code == null ? '' : code);
    var box = document.getElementById('r-code');
    if (box) box.value = pendingRCode;
    return true;
  }

  function renderR() {
    var host = $('#r-lab');
    if (!host) return;
    host.innerHTML =
      '<button type="button" class="btn r-adv-toggle" id="r-adv-toggle">Advanced — R Code Lab (show)</button><div class="r-lab-body">' +
      '<p class="muted">Real R, running in your browser — nothing is uploaded anywhere. ' +
      'Pick a template to see plain-English commented code, edit it, then run it. ' +
      'R itself (WebR, ~30 MB) only downloads when you press <strong>Start R</strong>.</p>' +
      '<div class="row" id="r-template-btns"></div>' +
      '<label for="r-code">R code</label>' +
      '<textarea id="r-code" rows="12" spellcheck="false" style="font-family:ui-monospace,monospace;max-width:100%"></textarea>' +
      '<div class="row" style="margin-top:10px">' +
        '<button class="btn primary" id="r-start" type="button">Start R</button>' +
        '<button class="btn" id="r-run" type="button" disabled>Run code</button>' +
        '<button class="btn" id="r-test" type="button" disabled>Try 1 + 1</button>' +
        '<button class="btn" id="r-cancel" type="button" disabled>Cancel</button>' +
        '<span class="muted" id="r-status">R is not loaded yet.</span>' +
      '</div>' +
      '<label>Output</label><pre id="r-out" style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:12px;white-space:pre-wrap;min-height:80px">Press "Start R", then "Run code".</pre></div>';

    var advT = $('#r-adv-toggle', host);
    if (advT) advT.addEventListener('click', function () {
      var on = document.body.classList.toggle('show-rlab');
      advT.textContent = on ? 'Advanced — R Code Lab (hide)' : 'Advanced — R Code Lab (show)';
    });
    var btns = $('#r-template-btns', host);
    var codeBox = $('#r-code', host);
    var startBtn = $('#r-start', host);
    var runBtn = $('#r-run', host);
    var status = $('#r-status', host);
    var out = $('#r-out', host);

    Object.keys(R_TEMPLATES).forEach(function (key) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = R_TEMPLATES[key].label;
      b.addEventListener('click', function () {
        codeBox.value = R_TEMPLATES[key].code;
        out.textContent = 'Template loaded: ' + R_TEMPLATES[key].label + '. Edit the numbers, then press "Start R" and "Run code".';
      });
      btns.appendChild(b);
    });
    codeBox.value = pendingRCode != null ? pendingRCode : R_TEMPLATES.ddct.code;

    startBtn.addEventListener('click', function () {
      if (rLab.loaded || rLab.loading) return;
      rLab.loading = true;
      startBtn.disabled = true;
      status.textContent = 'Loading R (WebR 0.6.1, ~30 MB)… this can take a minute on a slow connection.';
      out.textContent = 'Loading WebR 0.6.1 from https://webr.r-wasm.org …';
      // Dynamic import: WebR is only fetched when the user asks for it.
      // Pinned to v0.6.1 (not "latest") so a future WebR release cannot
      // silently change the API under us again.
      import('https://webr.r-wasm.org/v0.6.1/webr.mjs').then(function (mod) {
        var WebR = mod.WebR;
        var webR = new WebR();
        return webR.init().then(function () { return webR; });
      }).then(function (webR) {
        rLab.webR = webR; rLab.loaded = true; rLab.loading = false;
        status.textContent = 'R is ready.';
        out.textContent = 'R loaded. Press "Run code" to execute the code above, or "Try 1 + 1" for a quick check that R works.';
        runBtn.disabled = false;
        testBtn.disabled = false;
        startBtn.textContent = 'R loaded ✓';
        L.toast('R is ready');
      }).catch(function (err) {
        rLab.loading = false;
        startBtn.disabled = false;
        status.textContent = 'R could not be loaded.';
        out.textContent = 'Could not load R (WebR 0.6.1) from https://webr.r-wasm.org — ' +
          'check your internet connection and try again. ' +
          'The templates and explanations above still work as study material, and you can paste the code into R or RStudio on your own computer.\n\n' +
          'Technical detail: ' + (err && err.message ? err.message : String(err));
      });
    });

    var cancelBtn = $('#r-cancel', host);
    var testBtn = $('#r-test', host);
    var runToken = 0; // increments on cancel/timeout so a late result is ignored

    function setRunning(running) {
      runBtn.disabled = running;
      testBtn.disabled = running;
      cancelBtn.disabled = !running;
      if (!running) status.textContent = 'R is ready.';
    }

    // Run R code and show its output. Shared by "Run code" and "Try 1 + 1".
    function runCode(code, label) {
      if (!rLab.loaded || !rLab.webR) {
        out.textContent = 'R is not loaded yet — press "Start R" first.';
        return;
      }
      if (!code.trim()) { out.textContent = 'Nothing to run — the code box is empty.'; return; }
      var webR = rLab.webR;
      var token = ++runToken;
      var finished = false;
      var shelterRef = null;
      var startedAt = Date.now();
      setRunning(true);
      status.textContent = 'Running…';
      out.textContent = 'Running ' + (label || 'your code') + '…';
      var ticker = setInterval(function () {
        if (finished) return;
        status.textContent = 'Running… (' + Math.round((Date.now() - startedAt) / 1000) + ' s)';
      }, 1000);
      var timer = setTimeout(function () {
        if (finished) return;
        finished = true;
        runToken++;
        clearInterval(ticker);
        try { webR.interrupt(); } catch (_) { /* best effort */ }
        setRunning(false);
        status.textContent = 'Timed out after 60 seconds.';
        out.textContent = 'Timed out after 60 seconds — the code did not finish. ' +
          'It may be stuck (e.g. waiting for input, or a very slow calculation). ' +
          'Try running a smaller piece of code, or reload the page and press "Start R" again. ' +
          'Your code is still in the box above.';
        if (shelterRef) { try { shelterRef.purge(); } catch (_) { /* best effort */ } }
      }, 60000);
      function done() {
        clearTimeout(timer);
        clearInterval(ticker);
        if (finished) return;
        finished = true;
        setRunning(false);
      }
      cancelBtn.onclick = function () {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        clearInterval(ticker);
        runToken++;
        try { webR.interrupt(); } catch (_) { /* best effort */ }
        setRunning(false);
        status.textContent = 'Run cancelled.';
        out.textContent = 'Run cancelled. Your code is still in the box above — edit it and press "Run code" to try again.';
        if (shelterRef) { try { shelterRef.purge(); } catch (_) { /* best effort */ } }
      };
      (async function () {
        var shelter = null;
        try {
          // ROOT CAUSE of the v1.3.2 hang: the old code called
          // webR.newShelter(), which was removed in WebR 0.5/0.6 —
          // it throws "webR.newShelter is not a function". That throw
          // happened inside the click handler with no try/catch, so
          // nothing ever ran, no error was shown, and the run just sat
          // on "Running…" until the 60 s timeout. Shelters are now
          // created with `new webR.Shelter()` (verified against
          // WebR 0.6.1: `1 + 1` returns `[1] 2` in milliseconds).
          shelter = await new webR.Shelter();
          shelterRef = shelter;
          if (token !== runToken) { await shelter.purge(); return; }
          var result = await shelter.captureR(code, {
            withAutoprint: true, captureStreams: true, captureConditions: false
          });
          if (token !== runToken) return; // cancelled / timed out: ignore the late result
          var lines = [];
          (result.output || []).forEach(function (item) {
            if (!item || item.data == null) return;
            if (item.type === 'stderr') lines.push('Error: ' + String(item.data));
            else lines.push(String(item.data));
          });
          var text = lines.join('').trim();
          var secs = ((Date.now() - startedAt) / 1000).toFixed(1);
          done();
          status.textContent = 'Finished in ' + secs + ' s.';
          out.textContent = text || '(No output — the code ran but printed nothing.)';
        } catch (err) {
          if (token !== runToken) return;
          done();
          status.textContent = 'Run failed — see the error below.';
          out.textContent = 'Error running your R code:\n' + (err && err.message ? err.message : String(err)) +
            '\n\nCheck the code for typos — R is case-sensitive, and every bracket needs a matching partner.';
        } finally {
          if (shelter) {
            try { await shelter.purge(); }
            catch (_) { try { await shelter.destroy(); } catch (_) { /* already gone */ } }
          }
          done();
        }
      })();
    }

    runBtn.addEventListener('click', function () { runCode(codeBox.value, 'your code'); });
    testBtn.addEventListener('click', function () { runCode('1 + 1', 'a quick test (1 + 1)'); });
  }

  /* ============================================================
   * 3. TOOLKIT — pure maths (Phase 3 part 5)
   * Every new calculator below is a pure function on TK: same input
   * always gives the same output, invalid input returns an honest
   * error (never an invented result), and the formula, substituted
   * values, units and assumptions travel with the answer so the UI
   * can show the working and save it to the Notebook.
   * Reuse, in order of preference (checked at call time, so the
   * Toolkit still works if another module failed to load):
   *   - window.LaboraResults (Results Analyzer): describeStats,
   *     linearRegression, lineweaverBurk, standardCurveFit,
   *     beerLambert, convertUnit, chartSVG.
   *   - window.LaboraInstruments.Models (microscope, spectro):
   *     totalMagnification, fieldOfViewUm, beerLambertC.
   *   - Local fallbacks below, using the identical formulas, so a
   *     missing module degrades to the same numbers, not to nothing.
   * Exposed as window.LaboraAnalyze.toolkit and (for Node tests)
   * as module.exports — same pattern as results.js.
   * ============================================================ */
  function tkErr(msg) { return { result: msg, working: [], error: true }; }
  function tkOk(result, working, extra) {
    var o = { result: result, working: working || [] };
    if (extra) { var k; for (k in extra) o[k] = extra[k]; }
    return o;
  }
  function RA() { return (typeof window !== 'undefined' && window.LaboraResults) || null; }
  function INST() { return (typeof window !== 'undefined' && window.LaboraInstruments && window.LaboraInstruments.Models) || null; }

  // Ordinary least squares. Null below 2 points or with no variation
  // in x — same contract as LaboraResults.linearRegression.
  function tkLinearFit(xs, ys) {
    var pairs = [], i;
    var n = Math.min((xs || []).length, (ys || []).length);
    for (i = 0; i < n; i++) {
      if (isFinite(xs[i]) && isFinite(ys[i])) pairs.push([xs[i], ys[i]]);
    }
    if (pairs.length < 2) return null;
    var mx = 0, my = 0;
    pairs.forEach(function (p) { mx += p[0]; my += p[1]; });
    mx /= pairs.length; my /= pairs.length;
    var sxx = 0, sxy = 0, syy = 0;
    pairs.forEach(function (p) {
      sxx += (p[0] - mx) * (p[0] - mx);
      sxy += (p[0] - mx) * (p[1] - my);
      syy += (p[1] - my) * (p[1] - my);
    });
    if (sxx === 0) return null;
    var slope = sxy / sxx;
    var intercept = my - slope * mx;
    return { n: pairs.length, slope: slope, intercept: intercept, r2: syy === 0 ? 1 : (sxy * sxy) / (sxx * syy) };
  }
  // Descriptive statistics (sample SD, n−1). Null on empty input;
  // SD/SEM are null below n=2 — same contract as describeStats.
  function tkDescribeStats(vals) {
    var vs = (vals || []).filter(function (v) { return typeof v === 'number' && isFinite(v); });
    var n = vs.length;
    if (!n) return null;
    var mean = vs.reduce(function (a, b) { return a + b; }, 0) / n;
    var sd = null, sem = null;
    if (n > 1) {
      var ss = vs.reduce(function (a, v) { return a + (v - mean) * (v - mean); }, 0);
      sd = Math.sqrt(ss / (n - 1));
      sem = sd / Math.sqrt(n);
    }
    var sorted = vs.slice().sort(function (a, b) { return a - b; });
    var median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    return { n: n, mean: mean, median: median, sd: sd, sem: sem, min: sorted[0], max: sorted[n - 1] };
  }
  function tkDescribe(values) {
    var ra = RA();
    if (ra && typeof ra.describeStats === 'function') {
      var d = ra.describeStats(values);
      if (!d) return null;
      // describeStats has no median; compute it locally from the values.
      var vs = (values || []).filter(function (v) { return typeof v === 'number' && isFinite(v); }).sort(function (a, b) { return a - b; });
      d.median = vs.length % 2 ? vs[(vs.length - 1) / 2] : (vs[vs.length / 2 - 1] + vs[vs.length / 2]) / 2;
      return d;
    }
    return tkDescribeStats(values);
  }
  function tkRegression(xs, ys) {
    var ra = RA();
    if (ra && typeof ra.linearRegression === 'function') return ra.linearRegression(xs, ys);
    return tkLinearFit(xs, ys);
  }
  // Lineweaver–Burk: 1/v against 1/[S]; Vmax = 1/intercept,
  // Km = slope × Vmax. Null when the fit is non-physical — same
  // contract as LaboraResults.lineweaverBurk.
  function tkLineweaverBurk(rows) {
    var ra = RA();
    if (ra && typeof ra.lineweaverBurk === 'function') return ra.lineweaverBurk(rows);
    var xs = [], ys = [];
    (rows || []).forEach(function (r) {
      if (isFinite(r.x) && isFinite(r.y) && r.x > 0 && r.y > 0) { xs.push(1 / r.x); ys.push(1 / r.y); }
    });
    var fit = tkLinearFit(xs, ys);
    if (!fit || fit.intercept <= 0) return null;
    var vmax = 1 / fit.intercept;
    return { km: fit.slope * vmax, vmax: vmax, r2: fit.r2, n: fit.n, slope: fit.slope, intercept: fit.intercept };
  }
  function tkBeerC(A, eps, l) {
    var ra = RA();
    if (ra && typeof ra.beerLambert === 'function') {
      var c = ra.beerLambert(A, eps, l);
      if (c != null) return c;
    }
    var inst = INST();
    if (inst && typeof inst.beerLambertC === 'function') return inst.beerLambertC(A, eps, l);
    return A / (eps * l);
  }
  // Unit conversion. Delegates to LaboraResults.convertUnit when it
  // loaded; the local table below uses the identical factors, so the
  // fallback gives the same numbers.
  var TK_UNIT_TABLE = {
    conc: { 'M': 1, 'mM': 1e-3, 'µM': 1e-6, 'nM': 1e-9 },
    massconc: { 'g/L': 1, 'mg/mL': 1, 'µg/mL': 1e-3, 'ng/µL': 1e-3, 'mg/L': 1e-3 },
    volume: { 'L': 1, 'mL': 1e-3, 'µL': 1e-6 },
    length: { 'm': 1, 'cm': 1e-2, 'mm': 1e-3, 'µm': 1e-6, 'nm': 1e-9 },
    mass: { 'g': 1, 'mg': 1e-3, 'µg': 1e-6, 'ng': 1e-9 },
    temp: { '°C': 'c', 'K': 'k', '°F': 'f' }
  };
  var TK_UNIT_FAMILY = {
    'M': 'conc', 'mM': 'conc', 'µM': 'conc', 'nM': 'conc',
    'g/L': 'massconc', 'mg/mL': 'massconc', 'µg/mL': 'massconc', 'ng/µL': 'massconc', 'mg/L': 'massconc',
    'L': 'volume', 'mL': 'volume', 'µL': 'volume',
    'm': 'length', 'cm': 'length', 'mm': 'length', 'µm': 'length', 'nm': 'length',
    'g': 'mass', 'mg': 'mass', 'µg': 'mass', 'ng': 'mass',
    '°C': 'temp', 'K': 'temp', '°F': 'temp'
  };
  function tkConvertUnitLocal(value, from, to) {
    if (!isFinite(value) || !from || !to) return null;
    if (from === to) return value;
    var fam = TK_UNIT_FAMILY[from];
    if (!fam || fam !== TK_UNIT_FAMILY[to]) return null;
    if (fam === 'temp') {
      var c;
      if (from === '°C') c = value;
      else if (from === 'K') c = value - 273.15;
      else if (from === '°F') c = (value - 32) * 5 / 9;
      else return null;
      if (to === '°C') return c;
      if (to === 'K') return c + 273.15;
      if (to === '°F') return c * 9 / 5 + 32;
      return null;
    }
    return value * TK_UNIT_TABLE[fam][from] / TK_UNIT_TABLE[fam][to];
  }
  function tkConvertUnit(value, from, to) {
    var ra = RA();
    if (ra && typeof ra.convertUnit === 'function') {
      // Results Analyzer uses 'C'/'K'/'F' for temperature; translate.
      var rf = { '°C': 'C', 'K': 'K', '°F': 'F' }[from] || from;
      var rt = { '°C': 'C', 'K': 'K', '°F': 'F' }[to] || to;
      var c = ra.convertUnit(value, rf, rt);
      if (c != null) return c;
      if (from === to && isFinite(value)) return value;
      return null;
    }
    return tkConvertUnitLocal(value, from, to);
  }
  // Small SVG scatter plot with an optional fit line. Used only when
  // the Results Analyzer (chartSVG) did not load; same dark palette
  // and labelled axes, so the fallback looks and reads the same.
  function tkChartSVG(rows, xLabel, yLabel, fit) {
    var pts = (rows || []).filter(function (r) { return isFinite(r.x) && isFinite(r.y); });
    if (!pts.length) return '';
    var W = 640, H = 360, ML = 64, MR = 16, MT = 16, MB = 56;
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    if (x0 === x1) { x0 -= 1; x1 += 1; }
    if (y0 === y1) { y0 -= 1; y1 += 1; }
    var xp = (x1 - x0) * 0.08, yp = (y1 - y0) * 0.12;
    x0 -= xp; x1 += xp; y0 -= yp; y1 += yp;
    if (fit && isFinite(fit.slope)) {
      y0 = Math.min(y0, fit.intercept + fit.slope * x0);
      y1 = Math.max(y1, fit.intercept + fit.slope * x1);
    }
    function X(v) { return ML + (v - x0) / (x1 - x0) * (W - ML - MR); }
    function Y(v) { return H - MB - (v - y0) / (y1 - y0) * (H - MT - MB); }
    function tick(v) { return String(Math.round(v * 1000) / 1000); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Chart of ' + esc(yLabel || 'y') + ' against ' + esc(xLabel || 'x') + '" style="background:#0B141A;border:1px solid #30434C;border-radius:10px">';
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
    s += '<text x="' + ((W + ML) / 2) + '" y="' + (H - 8) + '" font-size="12" fill="#F5F7FA" text-anchor="middle">' + esc(xLabel || 'x') + '</text>';
    s += '<text x="16" y="' + ((H - MB + MT) / 2) + '" font-size="12" fill="#F5F7FA" text-anchor="middle" transform="rotate(-90 16 ' + ((H - MB + MT) / 2) + ')">' + esc(yLabel || 'y') + '</text>';
    if (fit && isFinite(fit.slope)) {
      s += '<line x1="' + X(x0) + '" y1="' + Y(fit.intercept + fit.slope * x0) + '" x2="' + X(x1) + '" y2="' + Y(fit.intercept + fit.slope * x1) + '" stroke="#A28AFF" stroke-width="2"><title>Fit: y = ' + fmt(fit.slope) + 'x + ' + fmt(fit.intercept) + ', R² = ' + fmt(fit.r2) + '</title></line>';
    }
    pts.forEach(function (p) {
      s += '<circle cx="' + X(p.x) + '" cy="' + Y(p.y) + '" r="4.5" fill="#46E8B1" stroke="#0B141A" stroke-width="1"><title>' + esc((xLabel || 'x') + ': ' + p.x + ' · ' + (yLabel || 'y') + ': ' + p.y) + '</title></circle>';
    });
    return s + '</svg>';
  }
  function tkChart(rows, xLabel, yLabel, fit) {
    var ra = RA();
    if (ra && typeof ra.chartSVG === 'function') {
      var svg = ra.chartSVG({ rows: rows, xLabel: xLabel, yLabel: yLabel, xUnit: '', yUnit: '' }, { fit: fit || null });
      if (svg) return svg;
    }
    return tkChartSVG(rows, xLabel, yLabel, fit);
  }

  // --- Sequence helpers (shared by the GC, reverse-complement and
  // sequence-statistics calculators) ---
  function cleanSequence(raw) {
    return String(raw == null ? '' : raw).toUpperCase().replace(/\s+/g, '');
  }
  function invalidBases(seq, allowed) {
    var bad = [];
    seq.split('').forEach(function (b) {
      if (allowed.indexOf(b) === -1 && bad.indexOf(b) === -1) bad.push(b);
    });
    return bad;
  }
  function parseNumberList(text) {
    // Strict: every token must be a finite number. Returns
    // {values} or {error} naming the first bad token.
    var tokens = String(text == null ? '' : text).split(/[,\s;]+/).filter(function (t) { return t.length > 0; });
    if (!tokens.length) return { error: 'Enter at least one number.' };
    var values = [];
    for (var i = 0; i < tokens.length; i++) {
      var n = Number(tokens[i]);
      if (!isFinite(n)) return { error: '“' + tokens[i] + '” is not a number — check the list and try again.' };
      values.push(n);
    }
    return { values: values };
  }
  function parsePairs(text) {
    // One "x, y" pair per line (comma, semicolon or space separated).
    // Returns {rows} or {error} naming the first bad line.
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      var parts = line.split(/[,;\s]+/).filter(function (t) { return t.length > 0; });
      if (parts.length !== 2) return { error: 'Line ' + (i + 1) + ' (“' + line + '”) needs exactly two numbers, x and y.' };
      var x = Number(parts[0]), y = Number(parts[1]);
      if (!isFinite(x) || !isFinite(y)) return { error: 'Line ' + (i + 1) + ' (“' + line + '”) needs two numbers — check it and try again.' };
      rows.push({ x: x, y: y });
    }
    if (!rows.length) return { error: 'Enter at least one “x, y” pair, one pair per line.' };
    return { rows: rows };
  }

  // Standard atomic weights (IUPAC 2021, g/mol) for the 31 elements
  // in the table below. The table is stated on the calculator so a
  // student can check any value against a periodic table.
  var TK_ELEMENTS = {
    H: 1.008, He: 4.003, Li: 6.94, B: 10.81, C: 12.011, N: 14.007, O: 15.999,
    F: 18.998, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
    S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Cr: 51.996, Mn: 54.938,
    Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Br: 79.904,
    Ag: 107.87, I: 126.90, Ba: 137.33, Pt: 195.08, Au: 196.97, Hg: 200.59, Pb: 207.2
  };
  function parseFormula(formula) {
    // Parses e.g. H2SO4, C6H12O6, Ca(OH)2. Returns {counts} or {error}.
    var s = String(formula == null ? '' : formula).replace(/\s+/g, '');
    if (!s) return { error: 'Enter a chemical formula, e.g. H2SO4.' };
    if (s.indexOf('·') !== -1 || s.indexOf('.') !== -1) return { error: 'Hydrates (e.g. CuSO4·5H2O) are not supported — enter the anhydrous formula, or add the waters by hand.' };
    var i = 0;
    function readNumber() {
      var start = i;
      while (i < s.length && s[i] >= '0' && s[i] <= '9') i++;
      return start === i ? 1 : parseInt(s.slice(start, i), 10);
    }
    function readGroup() {
      var counts = {};
      while (i < s.length) {
        var ch = s[i];
        if (ch === '(') {
          i++;
          var inner = readGroup();
          if (inner.error) return inner;
          if (i >= s.length || s[i] !== ')') return { error: 'Unbalanced brackets in “' + s + '” — every “(” needs a matching “)”' };
          i++;
          var mult = readNumber();
          var el;
          for (el in inner.counts) counts[el] = (counts[el] || 0) + inner.counts[el] * mult;
        } else if (ch === ')') {
          return { counts: counts };
        } else if (ch >= 'A' && ch <= 'Z') {
          var sym = ch;
          i++;
          if (i < s.length && s[i] >= 'a' && s[i] <= 'z') { sym += s[i]; i++; }
          if (!TK_ELEMENTS[sym]) return { error: '“' + sym + '” is not in the table of 31 common elements used here — check the spelling (e.g. “Cl” not “CL”).' };
          var n = readNumber();
          counts[sym] = (counts[sym] || 0) + n;
        } else {
          return { error: 'Cannot read “' + s + '” at character ' + (i + 1) + ' (“' + ch + '”) — use element symbols with optional counts, e.g. H2SO4.' };
        }
      }
      return { counts: counts };
    }
    var out = readGroup();
    if (out.error) return out;
    if (i < s.length) return { error: 'Cannot read “' + s + '” — check the formula and try again.' };
    if (!Object.keys(out.counts).length) return { error: 'Enter a chemical formula, e.g. H2SO4.' };
    return out;
  }
  // Average residue masses (Da) for a single strand with 5′-OH and
  // 3′-OH ends — nucleotide mass minus H2O. Ignores modifications,
  // salts and terminal phosphates; dsDNA is roughly twice the
  // single-strand value (two strands).
  var TK_BASE_MASS = {
    DNA: { A: 313.21, T: 304.20, G: 329.21, C: 289.18 },
    RNA: { A: 329.21, U: 306.17, G: 345.21, C: 305.18 }
  };

  var TK = {
    molWeight: function (formula) {
      var parsed = parseFormula(formula);
      if (parsed.error) return tkErr(parsed.error);
      var total = 0, lines = [];
      Object.keys(parsed.counts).sort().forEach(function (el) {
        var n = parsed.counts[el], w = TK_ELEMENTS[el];
        total += n * w;
        lines.push(el + ' × ' + n + ' = ' + n + ' × ' + w + ' = ' + fmt(n * w, 3) + ' g/mol');
      });
      lines.push('Molecular weight = ' + fmt(total, 3) + ' g/mol');
      return tkOk('Molecular weight of ' + String(formula).replace(/\s+/g, '') + ' ≈ ' + fmt(total, 3) + ' g/mol', lines,
        { value: total, tableNote: 'Atomic weights used (IUPAC 2021): H 1.008, C 12.011, N 14.007, O 15.999, S 32.06, P 30.974, Cl 35.45, Na 22.990, K 39.098, Ca 40.078, Fe 55.845, Mg 24.305, Zn 65.38, and 18 more common elements.' });
    },
    percentSolution: function (v) {
      var kind = v.kind || 'w/v';
      var unitSolute = kind === 'v/v' ? 'mL' : 'g';
      var unitTotal = kind === 'w/w' ? 'g' : 'mL';
      if (v.task === 'makeup') {
        if (!(v.pct >= 0) || !(v.target > 0)) return tkErr('Enter a percentage (0 or more) and a total amount greater than 0.');
        if (v.pct > 100) return tkErr('A percentage solution cannot be over 100% — check the percentage.');
        var solute = (v.pct / 100) * v.target;
        var solvent = v.target - solute;
        return tkOk('To make ' + v.target + ' ' + unitTotal + ' of ' + v.pct + '% ' + kind + ': use ' + fmt(solute, 2) + ' ' + unitSolute + ' of solute, then add solvent to ' + v.target + ' ' + unitTotal,
          ['Solute = (% ÷ 100) × total = (' + v.pct + ' ÷ 100) × ' + v.target + ' = ' + fmt(solute, 2) + ' ' + unitSolute,
            'Solvent/diluent to add ≈ ' + fmt(solvent, 2) + ' ' + unitTotal + ' (' + v.target + ' − ' + fmt(solute, 2) + ').',
            '% ' + kind + ' means ' + (kind === 'w/v' ? 'grams of solute per 100 mL of solution.' : kind === 'v/v' ? 'mL of solute per 100 mL of solution.' : 'grams of solute per 100 g of solution.')]);
      }
      if (!(v.solute >= 0) || !(v.total > 0)) return tkErr('Enter a solute amount (0 or more) and a total amount greater than 0.');
      var pct = (v.solute / v.total) * 100;
      if (pct > 100) return tkErr('That is over 100% — the solute amount cannot exceed the total. Check the amounts and units.');
      return tkOk('Concentration = ' + fmt(pct, 2) + '% ' + kind,
        ['% ' + kind + ' = (solute ÷ total) × 100 = (' + v.solute + ' ' + unitSolute + ' ÷ ' + v.total + ' ' + unitTotal + ') × 100 = ' + fmt(pct, 2) + '%',
          kind === 'w/v' ? 'w/v: grams of solute per 100 mL of solution.' : kind === 'v/v' ? 'v/v: mL of solute per 100 mL of solution.' : 'w/w: grams of solute per 100 g of solution.']);
    },
    unitConvert: function (value, from, to) {
      if (!isFinite(value)) return tkErr('Enter a number to convert.');
      if (!from || !to) return tkErr('Pick the “from” and “to” units.');
      if (!TK_UNIT_FAMILY[from] || !TK_UNIT_FAMILY[to]) return tkErr('Unknown unit — pick both units from the lists.');
      var out = tkConvertUnit(value, from, to);
      if (out == null) return tkErr('Cannot convert ' + from + ' to ' + to + ' — they measure different kinds of quantity. Convert within length, mass, volume, concentration or temperature.');
      var factor = tkConvertUnit(1, from, to);
      var lines = ['1 ' + from + ' = ' + (factor == null ? '—' : fmt(factor, 6)) + ' ' + to,
        fmt(value, 4) + ' ' + from + ' × ' + (factor == null ? '—' : fmt(factor, 6)) + ' = ' + fmt(out, 4) + ' ' + to];
      if (TK_UNIT_FAMILY[from] === 'temp') {
        lines = ['Temperature conversions go through °C: °F → °C is (°F − 32) × 5/9, K → °C is K − 273.15, and back again.',
          fmt(value, 2) + ' ' + from + ' = ' + fmt(out, 2) + ' ' + to + '.'];
        if (to === 'K' && out < 0) lines.push('Warning: a negative Kelvin value is impossible — check the input.');
      }
      return tkOk(fmt(value, 4) + ' ' + from + ' = ' + fmt(out, 4) + ' ' + to, lines, { value: out, factor: factor });
    },
    ph: function (v) {
      var mode = v.mode || 'h-to-ph';
      if (mode === 'h-to-ph') {
        if (!(v.val > 0)) return tkErr('[H+] must be greater than 0 mol/L.');
        var ph = -Math.log10(v.val);
        return tkOk('pH = ' + fmt(ph, 2), ['pH = −log₁₀[H+] = −log₁₀(' + v.val + ') = ' + fmt(ph, 2), 'Assumes water at 25 °C. pH below 0 or above 14 is possible for very concentrated strong acids/bases — the 0–14 scale is a rule of thumb, not a limit.']);
      }
      if (mode === 'ph-to-h') {
        if (!isFinite(v.val) || v.val < -1 || v.val > 15) return tkErr('Enter a pH between −1 and 15.');
        var h = Math.pow(10, -v.val);
        return tkOk('[H+] = ' + h.toExponential(2) + ' mol/L', ['[H+] = 10^(−pH) = 10^(−' + v.val + ') = ' + h.toExponential(2) + ' mol/L', 'Each pH unit is a 10× change in [H+]. Assumes water at 25 °C.']);
      }
      if (mode === 'oh-to-poh') {
        if (!(v.val > 0)) return tkErr('[OH−] must be greater than 0 mol/L.');
        var poh = -Math.log10(v.val);
        var ph2 = 14 - poh;
        return tkOk('pOH = ' + fmt(poh, 2) + ' · pH = ' + fmt(ph2, 2), ['pOH = −log₁₀[OH−] = −log₁₀(' + v.val + ') = ' + fmt(poh, 2), 'pH + pOH = 14 (at 25 °C, Kw = 1.0 × 10⁻¹⁴), so pH = 14 − ' + fmt(poh, 2) + ' = ' + fmt(ph2, 2) + '.', 'Assumes water at 25 °C.']);
      }
      // Weak-acid approximation: [H+] ≈ √(Ka × C).
      if (!(v.val > 0)) return tkErr('Enter the acid concentration C (mol/L), greater than 0.');
      if (!(v.ka > 0)) return tkErr('Enter Ka (mol/L), greater than 0 — e.g. acetic acid Ka = 1.8 × 10⁻⁵.');
      var h3 = Math.sqrt(v.ka * v.val);
      var ph3 = -Math.log10(h3);
      var diss = h3 / v.val;
      var lines = ['[H+] ≈ √(Ka × C) = √(' + v.ka + ' × ' + v.val + ') = ' + h3.toExponential(2) + ' mol/L',
        'pH = −log₁₀[H+] = ' + fmt(ph3, 2),
        'Dissociated fraction ≈ [H+] ÷ C = ' + fmt(diss * 100, 2) + '%.'];
      if (diss > 0.05) lines.push('Warning: more than 5% dissociated, so the √(Ka·C) approximation is weak here — solve the exact quadratic (x² + Ka·x − Ka·C = 0) for a better value.');
      lines.push('Assumptions: weak acid HA ⇌ H+ + A−, [H+] ≈ [A−], dissociation small so [HA] ≈ C, water autoionisation negligible (Ka·C >> Kw), 25 °C. For strong acids, or Ka·C near Kw, use the exact treatment instead.');
      return tkOk('Weak-acid pH ≈ ' + fmt(ph3, 2) + ' ([H+] ≈ ' + h3.toExponential(2) + ' mol/L)', lines, { value: ph3 });
    },
    beerSolve: function (v) {
      var solve = v.solve || 'c';
      function need(name, val, min, minMsg) {
        if (!isFinite(val) || val < min) return name + minMsg;
        return null;
      }
      var bad;
      if (solve === 'c') {
        bad = need('Absorbance', v.abs, 0, ' must be 0 or more.') || need('ε', v.eps, 0, ' must be greater than 0.') || need('Path length', v.path, 0, ' must be greater than 0.');
        if (bad) return tkErr(bad);
        if (v.eps === 0 || v.path === 0) return tkErr('ε and path length must be greater than 0.');
        var c = tkBeerC(v.abs, v.eps, v.path);
        if (c == null || !isFinite(c)) return tkErr('Could not calculate a concentration from those values.');
        return tkOk('Concentration ≈ ' + fmt(c * 1e6, 2) + ' µM (' + c.toExponential(2) + ' M)',
          ['Beer–Lambert law: A = ε × c × l, so c = A ÷ (ε × l)',
            'c = ' + v.abs + ' ÷ (' + v.eps + ' × ' + v.path + ') = ' + c.toExponential(3) + ' M = ' + fmt(c * 1e6, 2) + ' µM',
            'Use the ε for your exact molecule and wavelength — the wrong ε gives a wrong answer. Absorbance is only linear at A ≈ 0.1–1.0; dilute and re-read above that.'],
          { value: c });
      }
      if (solve === 'A') {
        bad = need('ε', v.eps, 0, ' must be greater than 0.') || need('Path length', v.path, 0, ' must be greater than 0.') || need('Concentration', v.c, 0, ' must be 0 or more.');
        if (bad) return tkErr(bad);
        if (v.eps === 0 || v.path === 0) return tkErr('ε and path length must be greater than 0.');
        var A = v.eps * v.c * v.path;
        return tkOk('Absorbance ≈ ' + fmt(A, 3), ['A = ε × c × l = ' + v.eps + ' × ' + v.c + ' × ' + v.path + ' = ' + fmt(A, 3),
          'Assumes the Beer–Lambert law holds (dilute solution, no scatter). Above A ≈ 1.0 the reading stops being linear.'], { value: A });
      }
      if (solve === 'eps') {
        bad = need('Absorbance', v.abs, 0, ' must be 0 or more.') || need('Concentration', v.c, 0, ' must be greater than 0.') || need('Path length', v.path, 0, ' must be greater than 0.');
        if (bad) return tkErr(bad);
        if (v.c === 0 || v.path === 0) return tkErr('Concentration and path length must be greater than 0.');
        var eps = v.abs / (v.c * v.path);
        return tkOk('ε ≈ ' + fmt(eps, 0) + ' M⁻¹cm⁻¹', ['ε = A ÷ (c × l) = ' + v.abs + ' ÷ (' + v.c + ' × ' + v.path + ') = ' + fmt(eps, 0) + ' M⁻¹cm⁻¹',
          'ε depends on the molecule and the wavelength — quote both with the value.'], { value: eps });
      }
      // solve === 'l'
      bad = need('Absorbance', v.abs, 0, ' must be 0 or more.') || need('ε', v.eps, 0, ' must be greater than 0.') || need('Concentration', v.c, 0, ' must be greater than 0.');
      if (bad) return tkErr(bad);
      if (v.eps === 0 || v.c === 0) return tkErr('ε and concentration must be greater than 0.');
      var l = v.abs / (v.eps * v.c);
      return tkOk('Path length ≈ ' + fmt(l, 3) + ' cm', ['l = A ÷ (ε × c) = ' + v.abs + ' ÷ (' + v.eps + ' × ' + v.c + ') = ' + fmt(l, 3) + ' cm',
        'Standard cuvettes are 1 cm. A shorter path length is how concentrated samples are read without diluting.'], { value: l });
    },
    rcfConvert: function (v) {
      var dir = v.dir || 'rpm-to-rcf';
      if (!(v.r > 0)) return tkErr('Rotor radius must be greater than 0 cm.');
      if (dir === 'rpm-to-rcf') {
        if (!(v.rpm >= 0)) return tkErr('Rotor speed must be 0 or more rpm.');
        var rcf = 1.118e-5 * v.r * v.rpm * v.rpm;
        return tkOk('RCF ≈ ' + Math.round(rcf).toLocaleString() + ' × g',
          ['RCF = 1.118 × 10⁻⁵ × r × rpm²', '= 1.118 × 10⁻⁵ × ' + v.r + ' × ' + v.rpm + '² = ' + fmt(rcf, 0) + ' × g',
            'Always report spins as × g, not rpm — rpm means different forces on different rotors.'], { value: rcf });
      }
      if (!(v.rcf > 0)) return tkErr('RCF must be greater than 0 × g.');
      var rpm = Math.sqrt(v.rcf / (1.118e-5 * v.r));
      return tkOk('Rotor speed ≈ ' + Math.round(rpm).toLocaleString() + ' rpm',
        ['rpm = √(RCF ÷ (1.118 × 10⁻⁵ × r))', '= √(' + v.rcf + ' ÷ (1.118 × 10⁻⁵ × ' + v.r + ')) = ' + fmt(rpm, 0) + ' rpm',
          'Check the rotor manual — never exceed its rated maximum speed.'], { value: rpm });
    },
    enzymeMM: function (v) {
      if (!(v.vmax > 0)) return tkErr('Vmax must be greater than 0.');
      if (!(v.km > 0)) return tkErr('Km must be greater than 0.');
      if (!(v.s >= 0)) return tkErr('[S] must be 0 or more.');
      var rate = v.vmax * v.s / (v.km + v.s);
      var pct = v.vmax ? (rate / v.vmax) * 100 : 0;
      var region = Math.abs(v.s - v.km) < 1e-9 ? 'At [S] = Km, v = Vmax/2 exactly.'
        : v.s < v.km ? 'Below Km — the rate is roughly proportional to [S] (first-order region).'
        : 'Above Km — the enzyme is approaching saturation (zero-order region).';
      return tkOk('v ≈ ' + fmt(rate, 2) + ' µM/min (' + fmt(pct, 0) + '% of Vmax)',
        ['Michaelis–Menten: v = Vmax × [S] ÷ (Km + [S])',
          'v = ' + v.vmax + ' × ' + v.s + ' ÷ (' + v.km + ' + ' + v.s + ') = ' + fmt(rate, 2) + ' µM/min', region,
          'Assumes steady state, a single substrate, no inhibition, and [S] >> [enzyme]. Km and [S] must use the same concentration units — here both are mM.'],
        { value: rate });
    },
    enzymeLB: function (pairsText) {
      var parsed = parsePairs(pairsText);
      if (parsed.error) return tkErr(parsed.error);
      var usable = parsed.rows.filter(function (r) { return r.x > 0 && r.y > 0; });
      if (usable.length < 2) return tkErr('Need at least two points with [S] > 0 and rate > 0 — Lineweaver–Burk uses 1/[S] and 1/v, so zero or negative values cannot be plotted.');
      if (usable.length < parsed.rows.length) return tkErr('Need at least two points with [S] > 0 and rate > 0 — ' + (parsed.rows.length - usable.length) + ' of your points were zero or negative and cannot be used in a Lineweaver–Burk plot.');
      var fit = tkLineweaverBurk(usable);
      if (!fit) return tkErr('The Lineweaver–Burk fit gives a non-physical result (Vmax at or below zero). Check the rate values — rates must be positive — and whether the lowest-substrate points are reliable.');
      return tkOk('Vmax ≈ ' + fmt(fit.vmax, 1) + ' µM/min · Km ≈ ' + fmt(fit.km, 2) + ' mM (R² = ' + fmt(fit.r2, 3) + ', n = ' + fit.n + ')',
        ['Lineweaver–Burk: 1/v = (Km/Vmax) × (1/[S]) + 1/Vmax',
          'Fit of 1/v against 1/[S]: slope = ' + fmt(fit.slope, 3) + ', intercept = ' + fmt(fit.intercept, 4) + ' (R² = ' + fmt(fit.r2, 3) + ')',
          'Vmax = 1 ÷ intercept = 1 ÷ ' + fmt(fit.intercept, 4) + ' = ' + fmt(fit.vmax, 1) + ' µM/min',
          'Km = slope × Vmax = ' + fmt(fit.slope, 3) + ' × ' + fmt(fit.vmax, 1) + ' = ' + fmt(fit.km, 2) + ' mM',
          'Estimates from a linearised fit — Lineweaver–Burk weights the lowest-[S] points most heavily, so check the raw Michaelis–Menten plot too. Same fit as the Results Analyzer “Enzyme kinetics” analysis.'],
        { value: fit });
    },
    gcContent: function (seqRaw) {
      var seq = cleanSequence(seqRaw);
      if (!seq.length) return tkErr('Enter a DNA sequence (A, T, G, C).');
      var bad = invalidBases(seq, 'ATGC');
      if (bad.length) return tkErr('“' + bad.join(', ') + '” is not a DNA base — use A, T, G, C only. (For RNA, use the Sequence Statistics calculator.)');
      var counts = { A: 0, T: 0, G: 0, C: 0 };
      seq.split('').forEach(function (b) { counts[b]++; });
      var gc = counts.G + counts.C;
      var gcPct = (gc / seq.length) * 100;
      var tm, tmFormula;
      if (seq.length < 14) {
        tm = 2 * (counts.A + counts.T) + 4 * gc;
        tmFormula = 'Short sequence (< 14 bases) — Wallace rule: Tm = 2(A+T) + 4(G+C) = 2(' + (counts.A + counts.T) + ') + 4(' + gc + ') = ' + tm + ' °C.';
      } else {
        tm = 64.9 + 41 * (gc - 16.4) / seq.length;
        tmFormula = 'Longer sequence (≥ 14 bases) — Tm = 64.9 + 41 × (GC − 16.4) ÷ length = 64.9 + 41 × (' + gc + ' − 16.4) ÷ ' + seq.length + ' = ' + fmt(tm, 1) + ' °C. A rough estimate — salt and mismatches shift the real Tm.';
      }
      return tkOk('%GC = ' + fmt(gcPct, 1) + '% (' + gc + '/' + seq.length + ' bases) · Tm ≈ ' + fmt(tm, 1) + ' °C',
        ['Length: ' + seq.length + ' bases. A=' + counts.A + ', T=' + counts.T + ', G=' + counts.G + ', C=' + counts.C,
          '%GC = (G + C) ÷ length × 100 = (' + counts.G + ' + ' + counts.C + ') ÷ ' + seq.length + ' × 100 = ' + fmt(gcPct, 1) + '%',
          tmFormula], { value: gcPct, tm: tm });
    },
    reverseComplement: function (seqRaw) {
      var seq = cleanSequence(seqRaw);
      if (!seq.length) return tkErr('Enter a DNA sequence (A, T, G, C).');
      var bad = invalidBases(seq, 'ATGC');
      if (bad.length) return tkErr('“' + bad.join(', ') + '” is not a DNA base — use A, T, G, C only. (For RNA, use the Sequence Statistics calculator.)');
      var comp = { A: 'T', T: 'A', G: 'C', C: 'G' };
      var rc = seq.split('').reverse().map(function (b) { return comp[b]; }).join('');
      return tkOk('Reverse complement: ' + rc,
        ['Reverse the sequence, then complement each base (A↔T, G↔C).',
          'Original:          ' + seq,
          'Reverse complement: ' + rc,
          'If the two are identical, the sequence is a palindrome (e.g. a restriction site).'], { value: rc });
    },
    seqStats: function (seqRaw, kind) {
      kind = kind === 'RNA' ? 'RNA' : 'DNA';
      var allowed = kind === 'RNA' ? 'AUGC' : 'ATGC';
      var seq = cleanSequence(seqRaw);
      if (!seq.length) return tkErr('Enter a ' + kind + ' sequence (' + allowed.split('').join(', ') + ').');
      var bad = invalidBases(seq, allowed);
      if (bad.length) return tkErr('“' + bad.join(', ') + '” is not a ' + kind + ' base — use ' + allowed.split('').join(', ') + ' only.');
      var counts = {};
      allowed.split('').forEach(function (b) { counts[b] = 0; });
      seq.split('').forEach(function (b) { counts[b]++; });
      var gc = counts.G + counts.C;
      var gcPct = (gc / seq.length) * 100;
      var mw = 0;
      seq.split('').forEach(function (b) { mw += TK_BASE_MASS[kind][b]; });
      var countLine = allowed.split('').map(function (b) { return b + '=' + counts[b]; }).join(', ');
      return tkOk(kind + ': ' + seq.length + ' nt · %GC ' + fmt(gcPct, 1) + '% · MW ≈ ' + fmt(mw, 0) + ' Da',
        ['Length: ' + seq.length + ' nucleotides. ' + countLine + '.',
          '%GC = (G + C) ÷ length × 100 = ' + fmt(gcPct, 1) + '%.',
          'Molecular weight ≈ ' + fmt(mw, 0) + ' Da (sum of average residue masses: ' + kind + ' ' + allowed.split('').map(function (b) { return b + ' ' + TK_BASE_MASS[kind][b]; }).join(', ') + ' Da).',
          'Assumptions: single strand with 5′-OH and 3′-OH ends; average residue masses; no modifications, salts or terminal phosphates. Double-stranded DNA is roughly twice the single-strand value (two strands).'],
        { value: mw });
    },
    descStats: function (text) {
      var parsed = parseNumberList(text);
      if (parsed.error) return tkErr(parsed.error);
      var d = tkDescribe(parsed.values);
      if (!d) return tkErr('Enter at least one number.');
      var lines = ['n = ' + d.n + ', values: ' + parsed.values.join(', '),
        'Mean = sum ÷ n = ' + fmt(d.mean, 3),
        'Median (middle value' + (d.n % 2 ? '' : ', average of the two middle values') + ') = ' + fmt(d.median, 3),
        'Minimum = ' + fmt(d.min, 3) + ' · Maximum = ' + fmt(d.max, 3)];
      if (d.sd == null) lines.push('SD and SEM need at least 2 values — with n = 1 there is no spread to measure, so no value is shown rather than 0.');
      else {
        lines.push('SD (sample, ÷ (n−1)) = ' + fmt(d.sd, 3));
        lines.push('SEM = SD ÷ √n = ' + fmt(d.sd, 3) + ' ÷ √' + d.n + ' = ' + fmt(d.sem, 3));
      }
      lines.push('Same statistics as the Results Analyzer (mean, SD, SEM, n) — use it for replicates grouped by condition, and for a full analysis with charts.');
      var result = 'Mean = ' + fmt(d.mean, 3) + ' · Median = ' + fmt(d.median, 3) + ' · n = ' + d.n +
        (d.sd == null ? ' · SD/SEM need n ≥ 2' : ' · SD = ' + fmt(d.sd, 3) + ' · SEM = ' + fmt(d.sem, 3));
      return tkOk(result, lines, { value: d });
    },
    linReg: function (pairsText, xPred) {
      var parsed = parsePairs(pairsText);
      if (parsed.error) return tkErr(parsed.error);
      var xs = parsed.rows.map(function (r) { return r.x; });
      var ys = parsed.rows.map(function (r) { return r.y; });
      var fit = tkRegression(xs, ys);
      if (!fit) return tkErr('No fit is possible — need at least two points with different x values. A single x (or a single point) has no slope to fit.');
      var lines = ['Least-squares fit of y against x (n = ' + fit.n + '): y = ' + fmt(fit.slope, 3) + 'x + ' + fmt(fit.intercept, 3),
        'R² = ' + fmt(fit.r2, 3) + (fit.r2 >= 0.9 ? ' — a straight line describes these points well.' : fit.r2 >= 0.7 ? ' — a moderate fit; check for outliers or a non-linear relationship.' : ' — a weak fit; a straight line does not describe these points well.'),
        'Same regression as the Results Analyzer — use it for a chart, standard curves and grouped replicates.'];
      var result = 'y = ' + fmt(fit.slope, 3) + 'x + ' + fmt(fit.intercept, 3) + ' · R² = ' + fmt(fit.r2, 3) + ' (n = ' + fit.n + ')';
      if (isFinite(xPred)) {
        var yp = fit.intercept + fit.slope * xPred;
        result += ' · at x = ' + xPred + ', y ≈ ' + fmt(yp, 3);
        lines.push('Prediction: y = ' + fmt(fit.slope, 3) + ' × ' + xPred + ' + ' + fmt(fit.intercept, 3) + ' = ' + fmt(yp, 3) + '. Only trust predictions inside the x range of your data (' + Math.min.apply(null, xs) + ' to ' + Math.max.apply(null, xs) + ') — outside it is extrapolation.');
      }
      return tkOk(result, lines, { value: fit });
    },
    graph: function (pairsText, xLabel, yLabel) {
      var parsed = parsePairs(pairsText);
      if (parsed.error) return tkErr(parsed.error);
      if (parsed.rows.length < 2) return tkErr('Need at least two points to draw a chart.');
      var xs = parsed.rows.map(function (r) { return r.x; });
      var ys = parsed.rows.map(function (r) { return r.y; });
      var fit = tkRegression(xs, ys);
      var svg = tkChart(parsed.rows, xLabel || 'x', yLabel || 'y', fit);
      if (!svg) return tkErr('Could not draw the chart from those points.');
      var lines = ['Plotted ' + parsed.rows.length + ' points: ' + (xLabel || 'x') + ' against ' + (yLabel || 'y') + '.'];
      if (fit) lines.push('Fit line: y = ' + fmt(fit.slope, 3) + 'x + ' + fmt(fit.intercept, 3) + ' (R² = ' + fmt(fit.r2, 3) + ').');
      else lines.push('No fit line — the x values do not vary, so no slope can be fitted.');
      lines.push('A quick chart only — for error bars, standard-curve unknowns, grouped replicates and a saved analysis, use the Results Analyzer.');
      return tkOk('Chart drawn (' + parsed.rows.length + ' points' + (fit ? ', R² = ' + fmt(fit.r2, 3) : '') + ')', lines,
        { html: svg, raKind: 'scatter', saveText: 'Graph — ' + today() + '\n\n' + (xLabel || 'x') + ' against ' + (yLabel || 'y') + ' (' + parsed.rows.length + ' points)\n' + parsed.rows.map(function (r) { return '  ' + r.x + ', ' + r.y; }).join('\n') + '\n\n' + (fit ? 'Fit: y = ' + fmt(fit.slope, 3) + 'x + ' + fmt(fit.intercept, 3) + ' (R² = ' + fmt(fit.r2, 3) + ')' : 'No fit line.') + '\n\nQuick chart from the Labora Scientific Toolkit. For a full analysis, use the Results Analyzer.' });
    },
    uncertainty: function (v) {
      if (!(v.A > 0)) return tkErr('Absorbance must be greater than 0 (relative uncertainty needs a non-zero value).');
      if (!(v.eps > 0)) return tkErr('ε must be greater than 0.');
      if (!(v.l > 0)) return tkErr('Path length must be greater than 0.');
      if (!(v.dA >= 0) || !(v.deps >= 0) || !(v.dl >= 0)) return tkErr('Uncertainties must be 0 or more.');
      var c = v.A / (v.eps * v.l);
      var rA = v.dA / v.A, rE = v.deps / v.eps, rL = v.dl / v.l;
      var rel = Math.sqrt(rA * rA + rE * rE + rL * rL);
      var dc = c * rel;
      return tkOk('c = ' + fmt(c * 1e6, 2) + ' ± ' + fmt(dc * 1e6, 2) + ' µM (' + c.toExponential(2) + ' ± ' + dc.toExponential(2) + ' M)',
        ['Beer–Lambert: c = A ÷ (ε × l) = ' + v.A + ' ÷ (' + v.eps + ' × ' + v.l + ') = ' + c.toExponential(3) + ' M.',
          'Relative uncertainties add in quadrature for a multiply/divide calculation:',
          '(σc/c)² = (σA/A)² + (σε/ε)² + (σl/l)²',
          '= (' + fmt(rA, 4) + ')² + (' + fmt(rE, 4) + ')² + (' + fmt(rL, 4) + ')² = ' + fmt(rel * rel, 6),
          'σc/c = ' + fmt(rel, 4) + ' (' + fmt(rel * 100, 1) + '%), so σc = ' + c.toExponential(3) + ' × ' + fmt(rel, 4) + ' = ' + dc.toExponential(2) + ' M.',
          'Assumptions: independent random errors, each small compared with its value (linear propagation). Systematic errors (wrong ε, unblanked instrument) are not included — they shift the answer, they do not widen this ±.'],
        { value: c, sigma: dc });
    },
    // ---- Pharmaceutical calculations (v2.3.0) ----
    // Educational dose / formulation maths from defined numbers only.
    // Nothing here is a patient dose recommendation: these are bench
    // calculations for learning, to be checked against the course
    // manual and the preparation's own label.
    doseDilution: function (v) {
      if (!(v.strength > 0)) return tkErr('Stock strength must be greater than 0 mg/mL.');
      if (!(v.dose > 0)) return tkErr('Dose to prepare must be greater than 0 mg.');
      if (!(v.finalVol > 0)) return tkErr('Final volume must be greater than 0 mL.');
      var stockVol = v.dose / v.strength;
      if (stockVol > v.finalVol) return tkErr('That dose needs ' + fmt(stockVol, 2) + ' mL of stock, but the final volume is only ' + v.finalVol + ' mL — use a more concentrated stock or a larger final volume.');
      var diluent = v.finalVol - stockVol;
      return tkOk('Pipette ' + fmt(stockVol, 2) + ' mL of stock (' + v.strength + ' mg/mL), then add diluent to ' + v.finalVol + ' mL',
        ['Dose in the preparation = stock strength × stock volume, so stock volume = dose ÷ strength (C₁V₁ = C₂V₂, rearranged for a dose).',
          'Stock volume = ' + v.dose + ' mg ÷ ' + v.strength + ' mg/mL = ' + fmt(stockVol, 2) + ' mL',
          'Diluent to add = ' + v.finalVol + ' − ' + fmt(stockVol, 2) + ' = ' + fmt(diluent, 2) + ' mL.',
          'Check: ' + fmt(stockVol, 2) + ' mL × ' + v.strength + ' mg/mL = ' + fmt(stockVol * v.strength, 1) + ' mg in ' + v.finalVol + ' mL, i.e. ' + fmt((stockVol * v.strength) / v.finalVol, 2) + ' mg/mL.',
          'Same C₁V₁ = C₂V₂ maths as the Dilution calculator — this one starts from a prescribed dose instead of a target concentration. Educational calculation only, not a dosing recommendation.'],
        { value: stockVol, diluentMl: diluent });
    },
    pharmPercent: function (v) {
      // % w/v and % w/w only: the general Percentage Solutions
      // calculator already covers % v/v too. Same function, same
      // numbers — this entry just frames it for formulations, so the
      // two can never disagree.
      if (v.kind !== 'w/v' && v.kind !== 'w/w') return tkErr('Choose % w/v or % w/w — for % v/v use the Percentage Solutions calculator.');
      return TK.percentSolution(v);
    },
    formulationMolarity: function (v) {
      if (!(v.massMg > 0)) return tkErr('Mass weighed out must be greater than 0 mg.');
      if (!(v.mw > 0)) return tkErr('Molar mass must be greater than 0 g/mol.');
      if (!(v.volMl > 0)) return tkErr('Final volume must be greater than 0 mL.');
      var moles = (v.massMg / 1000) / v.mw;
      var volL = v.volMl / 1000;
      var m = moles / volL;
      return tkOk('Molarity ≈ ' + fmt(m * 1000, 2) + ' mM (' + m.toExponential(2) + ' M)',
        ['Moles = mass ÷ molar mass = ' + v.massMg + ' mg ÷ 1000 ÷ ' + v.mw + ' g/mol = ' + moles.toExponential(3) + ' mol',
          'Volume = ' + v.volMl + ' mL ÷ 1000 = ' + fmt(volL, 3) + ' L',
          'Molarity = moles ÷ volume = ' + moles.toExponential(3) + ' ÷ ' + fmt(volL, 3) + ' = ' + m.toExponential(3) + ' M = ' + fmt(m * 1000, 2) + ' mM',
          'Use the molar mass of the exact form weighed (salt vs free base differ) — the Molecular Weight calculator can work it out from the formula.'],
        { value: m });
    },
    dissolutionPct: function (v) {
      if (!(v.labelMg > 0)) return tkErr('Label claim must be greater than 0 mg.');
      if (!(v.dissolvedMg >= 0)) return tkErr('Amount dissolved must be 0 or more mg.');
      var pct = (v.dissolvedMg / v.labelMg) * 100;
      if (pct > 100) return tkErr('That is over 100% of the label claim (' + fmt(pct, 1) + '%) — the dissolved amount cannot exceed what the tablet contains. Check the assay and the label claim.');
      return tkOk('% released ≈ ' + fmt(pct, 1) + '% of the label claim',
        ['% released = (amount dissolved ÷ label claim) × 100 = (' + v.dissolvedMg + ' ÷ ' + v.labelMg + ') × 100 = ' + fmt(pct, 1) + '%',
          'The amount dissolved comes from assaying a dissolution sample (e.g. by UV absorbance against a standard curve) — it is a measurement, not a property of the label.',
          'Compare with the Dissolution Tester: its model curves show % dissolved over time for two defined formulations.'],
        { value: pct });
    },
    doseVolume: function (v) {
      var mode = v.mode || 'dose-to-vol';
      if (!(v.strength > 0)) return tkErr('Strength must be greater than 0 mg/mL.');
      if (mode === 'dose-to-vol') {
        if (!(v.dose > 0)) return tkErr('Dose must be greater than 0 mg.');
        var vol = v.dose / v.strength;
        return tkOk('Volume to measure ≈ ' + fmt(vol, 2) + ' mL',
          ['Volume = dose ÷ strength = ' + v.dose + ' mg ÷ ' + v.strength + ' mg/mL = ' + fmt(vol, 2) + ' mL',
            'Check: ' + fmt(vol, 2) + ' mL × ' + v.strength + ' mg/mL = ' + fmt(vol * v.strength, 1) + ' mg.',
            'Measure with a syringe or pipette sized for this volume — a 10 mL measure for a 0.2 mL dose is the wrong tool. Educational calculation only, not a dosing recommendation.'],
          { value: vol });
      }
      if (!(v.vol > 0)) return tkErr('Volume must be greater than 0 mL.');
      var dose = v.strength * v.vol;
      return tkOk('Dose in that volume ≈ ' + fmt(dose, 1) + ' mg',
        ['Dose = strength × volume = ' + v.strength + ' mg/mL × ' + v.vol + ' mL = ' + fmt(dose, 1) + ' mg',
          'Check: ' + fmt(dose, 1) + ' mg ÷ ' + v.strength + ' mg/mL = ' + fmt(v.vol, 2) + ' mL.',
          'Educational calculation only, not a dosing recommendation.'],
        { value: dose });
    },
    batchQty: function (v) {
      if (!(v.doses >= 1) || Math.floor(v.doses) !== v.doses) return tkErr('Number of doses must be a whole number of 1 or more.');
      if (!(v.doseMg > 0)) return tkErr('Amount per dose must be greater than 0 mg.');
      if (!(v.overage >= 0) || v.overage > 100) return tkErr('Overage allowance must be between 0% and 100%.');
      var base = v.doses * v.doseMg;
      var total = base * (1 + v.overage / 100);
      return tkOk('Prepare ' + fmt(total, 0) + ' mg (' + fmt(total / 1000, 2) + ' g) in total',
        ['Base quantity = doses × amount per dose = ' + v.doses + ' × ' + v.doseMg + ' mg = ' + fmt(base, 0) + ' mg',
          'With ' + v.overage + '% overage: ' + fmt(base, 0) + ' × (1 + ' + v.overage + ' ÷ 100) = ' + fmt(total, 0) + ' mg = ' + fmt(total / 1000, 2) + ' g',
          'Overage covers losses in transfer and filling — it is a manufacturing allowance in this exercise, not extra doses to give. Educational calculation only.'],
        { value: total });
    },
    magnification: function (v) {
      var obj = parseFloat(v.objective);
      var eye = v.eyepiece;
      var fn = v.fieldNumber;
      if (!(obj > 0)) return tkErr('Pick an objective lens.');
      if (!(eye > 0)) return tkErr('Eyepiece magnification must be greater than 0 (usually 10×).');
      if (!(fn > 0)) return tkErr('Field number must be greater than 0 mm (usually 18 mm).');
      var inst = INST();
      // The microscope model fixes a 10× eyepiece (total = objective × 10)
      // and an 18 mm field number (FOV = 18000 ÷ total, in µm). Scale both
      // to the entered eyepiece and field number; same formulas otherwise.
      var total = obj * eye;
      var fovUm = inst && typeof inst.fieldOfViewUm === 'function'
        ? inst.fieldOfViewUm(total) * (fn / 18)
        : (fn * 1000) / total;
      var fovMm = fovUm / 1000;
      var lines = ['Total magnification = objective × eyepiece = ' + obj + '× × ' + eye + '× = ' + fmt(total, 0) + '×',
        'Field of view = field number ÷ total magnification = ' + fn + ' mm ÷ ' + fmt(total, 0) + ' = ' + fmt(fovMm, 3) + ' mm = ' + fmt(fovUm, 0) + ' µm across.',
        'Practical resolution limit ≈ 0.2 µm for visible light (Abbe limit) — bacteria (~1 µm) ' + (obj >= 40 ? 'are visible at this magnification.' : 'are hard to see at this magnification — use the 40× or 100× objective.'),
        'Same model as the Microscope instrument (10× eyepiece, 18 mm field number by default). Magnification makes things look bigger; resolution is what lets you see them as separate.'];
      return tkOk('Total magnification ' + fmt(total, 0) + '× · Field of view ≈ ' + fmt(fovUm, 0) + ' µm', lines, { value: total, fovUm: fovUm });
    }
  };

  /* ============================================================
   * 3. TOOLKIT — deterministic calculators with working shown
   * ============================================================ */
  var TOOLKIT = [
    {
      id: 'molarity', title: 'Molarity', hint: 'M = moles ÷ volume (L)',
      inputs: [
        { id: 'moles', label: 'Moles of solute (mol)', value: '0.5' },
        { id: 'vol_ml', label: 'Volume of solution (mL)', value: '250' }
      ],
      calc: function (v) {
        var volL = v.vol_ml / 1000;
        if (v.moles < 0 || volL <= 0) return err('Volume must be greater than 0.');
        var M = v.moles / volL;
        return { result: 'Molarity = ' + fmt(M, 3) + ' M',
          working: ['Volume in litres: ' + v.vol_ml + ' mL ÷ 1000 = ' + fmt(volL, 3) + ' L',
            'M = moles ÷ volume = ' + v.moles + ' ÷ ' + fmt(volL, 3) + ' = ' + fmt(M, 3) + ' mol/L'] };
      }
    },
    {
      id: 'dilution', title: 'Dilution — C₁V₁ = C₂V₂', hint: 'Find the stock volume to pipette',
      inputs: [
        { id: 'c1', label: 'Stock concentration C₁ (any unit)', value: '10' },
        { id: 'c2', label: 'Target concentration C₂ (same unit)', value: '1' },
        { id: 'v2', label: 'Target final volume V₂ (mL)', value: '50' }
      ],
      calc: function (v) {
        if (v.c1 <= 0 || v.c2 < 0 || v.v2 <= 0) return err('Concentrations and volume must be positive.');
        if (v.c2 > v.c1) return err('Target concentration is higher than the stock — you cannot dilute up. Use a more concentrated stock.');
        var v1 = (v.c2 * v.v2) / v.c1;
        return { result: 'Pipette ' + fmt(v1, 2) + ' mL of stock, then add diluent to ' + v.v2 + ' mL',
          working: ['V₁ = C₂V₂ ÷ C₁ = (' + v.c2 + ' × ' + v.v2 + ') ÷ ' + v.c1 + ' = ' + fmt(v1, 2) + ' mL',
            'Add ' + fmt(v.v2 - v1, 2) + ' mL of diluent (' + v.v2 + ' − ' + fmt(v1, 2) + ').'] };
      }
    },
    {
      id: 'dose-prep', title: 'Dose preparation — C₁V₁ = C₂V₂ for a dose', hint: 'Stock volume to pipette for a prescribed dose, then dilute to volume',
      inputs: [
        { id: 'strength', label: 'Stock strength (mg/mL)', value: '50' },
        { id: 'dose', label: 'Dose to prepare (mg)', value: '250' },
        { id: 'finalVol', label: 'Final volume to make (mL)', value: '10' }
      ],
      calc: function (v) { return TK.doseDilution(v); }
    },
    {
      id: 'pharm-percent', title: 'Pharmaceutical % solutions — % w/v, % w/w', hint: 'Same maths as Percentage Solutions, framed for formulations',
      inputs: [
        { id: 'kind', label: 'Type', options: [{ v: 'w/v', t: '% w/v — g solute per 100 mL solution' }, { v: 'w/w', t: '% w/w — g solute per 100 g solution' }], value: 'w/v' },
        { id: 'task', label: 'What to work out', options: [{ v: 'percent', t: 'Percentage from amounts' }, { v: 'makeup', t: 'Solute needed to make up a solution' }], value: 'makeup' },
        { id: 'solute', label: 'Solute amount (g)', value: '0.9', optional: true },
        { id: 'total', label: 'Total amount (mL of solution, or g for % w/w)', value: '100', optional: true },
        { id: 'pct', label: 'Target percentage (%) — for “solute needed”', value: '0.9', optional: true },
        { id: 'target', label: 'Total to make (mL, or g for % w/w) — for “solute needed”', value: '500', optional: true }
      ],
      calc: function (v) { return TK.pharmPercent(v); }
    },
    {
      id: 'form-molarity', title: 'Molarity of a formulation', hint: 'From weighed mass, molar mass and final volume',
      inputs: [
        { id: 'massMg', label: 'Mass weighed out (mg)', value: '58.44' },
        { id: 'mw', label: 'Molar mass (g/mol)', value: '58.44' },
        { id: 'volMl', label: 'Final volume (mL)', value: '100' }
      ],
      calc: function (v) { return TK.formulationMolarity(v); }
    },
    {
      id: 'dissolution-pct', title: 'Dissolution — % released', hint: '% of the label claim dissolved in the sample',
      inputs: [
        { id: 'dissolvedMg', label: 'Amount dissolved (mg)', value: '85' },
        { id: 'labelMg', label: 'Label claim per tablet (mg)', value: '100' }
      ],
      calc: function (v) { return TK.dissolutionPct(v); }
    },
    {
      id: 'dose-volume', title: 'Dose ↔ volume', hint: 'Volume for a dose, or dose in a volume, at a stated strength',
      inputs: [
        { id: 'mode', label: 'What to work out', options: [{ v: 'dose-to-vol', t: 'Volume to measure for a dose' }, { v: 'vol-to-dose', t: 'Dose contained in a volume' }], value: 'dose-to-vol' },
        { id: 'strength', label: 'Strength (mg/mL)', value: '50' },
        { id: 'dose', label: 'Dose (mg) — for “volume for a dose”', value: '250', optional: true },
        { id: 'vol', label: 'Volume (mL) — for “dose in a volume”', value: '5', optional: true }
      ],
      calc: function (v) { return TK.doseVolume(v); }
    },
    {
      id: 'batch-qty', title: 'Quantity to prepare for a batch', hint: 'Doses × dose per unit, plus an overage allowance',
      inputs: [
        { id: 'doses', label: 'Number of doses (units) to prepare', value: '100' },
        { id: 'doseMg', label: 'Amount per dose (mg)', value: '250' },
        { id: 'overage', label: 'Overage allowance (%)', value: '5' }
      ],
      calc: function (v) { return TK.batchQty(v); }
    },
    {
      id: 'a260', title: 'DNA purity & concentration (A₂₆₀)', hint: 'A₂₆₀ × 50 × dilution = ng/µL for dsDNA',
      inputs: [
        { id: 'a260', label: 'A₂₆₀ absorbance', value: '0.85' },
        { id: 'a280', label: 'A₂₈₀ absorbance', value: '0.46' },
        { id: 'dil', label: 'Dilution factor (1 = undiluted)', value: '1' }
      ],
      calc: function (v) {
        if (v.a260 < 0 || v.a280 <= 0 || v.dil <= 0) return err('Absorbances and dilution must be positive.');
        var conc = v.a260 * 50 * v.dil;
        var ratio = v.a260 / v.a280;
        var verdict = ratio >= 1.7 && ratio <= 2.0 ? 'Pure dsDNA is usually ~1.8. This looks good.'
          : ratio < 1.7 ? 'Below ~1.7 suggests protein contamination — consider re-purifying.'
          : 'Above ~2.0 suggests RNA contamination — consider an RNase step.';
        return { result: 'Concentration ≈ ' + fmt(conc, 1) + ' ng/µL · A₂₆₀/A₂₈₀ = ' + fmt(ratio, 2),
          working: ['Concentration = A₂₆₀ × 50 × dilution = ' + v.a260 + ' × 50 × ' + v.dil + ' = ' + fmt(conc, 1) + ' ng/µL',
            'Ratio = ' + v.a260 + ' ÷ ' + v.a280 + ' = ' + fmt(ratio, 2) + '. ' + verdict] };
      }
    },
    {
      id: 'tm', title: 'Primer Tm (Wallace rule)', hint: 'Tm = 2(A+T) + 4(G+C)',
      inputs: [
        { id: 'seq', label: 'Primer sequence (A/T/G/C only)', value: 'ATGCGTACGTTAGCCTGA', text: true }
      ],
      calc: function (v) {
        var raw = String(v.seq || '').toUpperCase();
        var seq = raw.replace(/[^ATGC]/g, '');
        var stripped = raw.replace(/[^ATGC]/g, '').length === raw.length ? 0 : raw.length - seq.length;
        if (seq.length < 4) return err('Enter a primer sequence of at least 4 bases (A, T, G, C).');
        var counts = { A: 0, T: 0, G: 0, C: 0 };
        seq.split('').forEach(function (b) { counts[b]++; });
        var gc = counts.G + counts.C, at = counts.A + counts.T;
        var tm = 2 * at + 4 * gc;
        var gcPct = (gc / seq.length) * 100;
        return { result: 'Tm ≈ ' + tm + ' °C · GC content ' + fmt(gcPct, 1) + '% (' + gc + '/' + seq.length + ' bases)',
          working: ['Length: ' + seq.length + ' bases. A=' + counts.A + ', T=' + counts.T + ', G=' + counts.G + ', C=' + counts.C,
            'Tm = 2(A+T) + 4(G+C) = 2(' + at + ') + 4(' + gc + ') = ' + tm + ' °C',
            'Wallace rule is a rough estimate for short primers — use a proper calculator for long primers or qPCR. Aim for GC 40–60%.']
            .concat(stripped ? ['Note: ' + stripped + ' character(s) in what you entered were not A/T/G/C and were ignored — the calculation used only the ' + seq.length + ' valid bases.'] : []) };
      }
    },
    {
      id: 'ddct', title: 'ΔΔCt fold change', hint: 'Fold change = 2^(−ΔΔCt)',
      inputs: [
        { id: 'ct_t_ctrl', label: 'Control: Ct of target gene', value: '24.2' },
        { id: 'ct_r_ctrl', label: 'Control: Ct of reference gene', value: '18.1' },
        { id: 'ct_t_trt', label: 'Treated: Ct of target gene', value: '21.3' },
        { id: 'ct_r_trt', label: 'Treated: Ct of reference gene', value: '18.0' }
      ],
      calc: function (v) {
        var dCtCtrl = v.ct_t_ctrl - v.ct_r_ctrl;
        var dCtTrt = v.ct_t_trt - v.ct_r_trt;
        var ddCt = dCtTrt - dCtCtrl;
        var fold = Math.pow(2, -ddCt);
        var dir = fold > 1 ? 'upregulated' : fold < 1 ? 'downregulated' : 'unchanged';
        return { result: 'Fold change = ' + fmt(fold, 2) + '× (' + dir + ')',
          working: ['ΔCt control = ' + v.ct_t_ctrl + ' − ' + v.ct_r_ctrl + ' = ' + fmt(dCtCtrl, 2),
            'ΔCt treated = ' + v.ct_t_trt + ' − ' + v.ct_r_trt + ' = ' + fmt(dCtTrt, 2),
            'ΔΔCt = ' + fmt(dCtTrt, 2) + ' − ' + fmt(dCtCtrl, 2) + ' = ' + fmt(ddCt, 2),
            'Fold change = 2^(−ΔΔCt) = 2^(' + fmt(-ddCt, 2) + ') = ' + fmt(fold, 2) + '×'] };
      }
    },
    {
      id: 'serial', title: 'Serial dilution', hint: 'Same dilution factor at every step',
      inputs: [
        { id: 'c0', label: 'Starting concentration', value: '100' },
        { id: 'factor', label: 'Dilution factor per step (e.g. 10 for 1:10)', value: '10' },
        { id: 'steps', label: 'Number of steps', value: '4' }
      ],
      calc: function (v) {
        if (v.c0 < 0 || v.factor <= 1 || v.steps < 1 || Math.floor(v.steps) !== v.steps) return err('Factor must be greater than 1 and steps a whole number of 1 or more.');
        var rows = [];
        var c = v.c0;
        rows.push('Step 0: ' + fmt(c, 4));
        for (var i = 1; i <= v.steps; i++) { c = c / v.factor; rows.push('Step ' + i + ': ' + fmt(c, 4) + '  (÷ ' + v.factor + ')'); }
        return { result: 'After ' + v.steps + ' steps of 1:' + v.factor + ': ' + fmt(c, 4),
          working: rows.concat(['Total dilution = ' + v.factor + '^' + v.steps + ' = ' + Math.pow(v.factor, v.steps) + '×']) };
      }
    },
    {
      id: 'rcf', title: 'RCF / rotor speed (centrifugal force)', hint: 'RCF = 1.118 × 10⁻⁵ × r × rpm² — either direction',
      inputs: [
        { id: 'dir', label: 'Convert', options: [{ v: 'rpm-to-rcf', t: 'rpm → RCF (× g)' }, { v: 'rcf-to-rpm', t: 'RCF (× g) → rpm' }], value: 'rpm-to-rcf' },
        { id: 'rpm', label: 'Rotor speed (rpm)', value: '12000', optional: true },
        { id: 'rcf', label: 'Relative centrifugal force (× g)', value: '15000', optional: true },
        { id: 'r', label: 'Rotor radius (cm)', value: '8.5' }
      ],
      calc: function (v) { return TK.rcfConvert(v); }
    },
    {
      id: 'beer', title: 'Beer–Lambert — solve for any variable', hint: 'A = ε × c × l — pick what to solve for',
      inputs: [
        { id: 'solve', label: 'Solve for', options: [{ v: 'c', t: 'Concentration c' }, { v: 'A', t: 'Absorbance A' }, { v: 'eps', t: 'Extinction coefficient ε' }, { v: 'l', t: 'Path length l' }], value: 'c' },
        { id: 'abs', label: 'Absorbance (A)', value: '0.62', optional: true },
        { id: 'eps', label: 'Molar extinction coefficient ε (M⁻¹cm⁻¹)', value: '55000', optional: true },
        { id: 'path', label: 'Path length l (cm)', value: '1', optional: true },
        { id: 'c', label: 'Concentration c (M)', value: '0.00001', optional: true }
      ],
      calc: function (v) { return TK.beerSolve({ solve: v.solve, abs: v.abs, eps: v.eps, path: v.path, c: v.c }); }
    },
    {
      id: 'stoich', title: 'Stoichiometry — moles & limiting reagent', hint: 'n = mass ÷ molar mass; the limiting reagent sets the yield',
      inputs: [
        { id: 'mass_a', label: 'Mass of reactant A (g)', value: '4.0' },
        { id: 'mw_a', label: 'Molar mass of A (g/mol)', value: '2.016' },
        { id: 'coef_a', label: 'Coefficient of A in the balanced equation', value: '2' },
        { id: 'mass_b', label: 'Mass of reactant B (g)', value: '32.0' },
        { id: 'mw_b', label: 'Molar mass of B (g/mol)', value: '32.00' },
        { id: 'coef_b', label: 'Coefficient of B in the balanced equation', value: '1' },
        { id: 'mw_p', label: 'Molar mass of product (g/mol)', value: '18.015' },
        { id: 'coef_p', label: 'Coefficient of product in the balanced equation', value: '2' }
      ],
      calc: function (v) {
        if (v.mass_a < 0 || v.mass_b < 0 || v.mw_a <= 0 || v.mw_b <= 0 || v.mw_p <= 0 || v.coef_a <= 0 || v.coef_b <= 0 || v.coef_p <= 0) return err('Masses and molar masses must be positive, and coefficients must be greater than 0.');
        var nA = v.mass_a / v.mw_a, nB = v.mass_b / v.mw_b;
        var perA = nA / v.coef_a, perB = nB / v.coef_b;
        var limIsA = perA <= perB;
        var limMol = limIsA ? nA : nB;
        var limCoef = limIsA ? v.coef_a : v.coef_b;
        var prodMol = limMol * (v.coef_p / limCoef);
        var theo = prodMol * v.mw_p;
        return { result: 'Limiting reagent: ' + (limIsA ? 'A' : 'B') + ' · Theoretical yield ≈ ' + fmt(theo, 1) + ' g',
          working: ['Moles of A = ' + v.mass_a + ' ÷ ' + v.mw_a + ' = ' + fmt(nA, 3) + ' mol (' + fmt(perA, 3) + ' per coefficient)',
            'Moles of B = ' + v.mass_b + ' ÷ ' + v.mw_b + ' = ' + fmt(nB, 3) + ' mol (' + fmt(perB, 3) + ' per coefficient)',
            (limIsA ? 'A is limiting (smaller moles ÷ coefficient).' : 'B is limiting (smaller moles ÷ coefficient).'),
            'Product moles = ' + fmt(limMol, 3) + ' × (' + v.coef_p + ' ÷ ' + limCoef + ') = ' + fmt(prodMol, 3) + ' mol',
            'Theoretical mass = ' + fmt(prodMol, 3) + ' × ' + v.mw_p + ' = ' + fmt(theo, 1) + ' g'] };
      }
    },
    {
      id: 'yield', title: 'Percent yield', hint: '% yield = actual ÷ theoretical × 100',
      inputs: [
        { id: 'actual', label: 'Actual mass isolated (g)', value: '28.5' },
        { id: 'theoretical', label: 'Theoretical yield (g)', value: '35.7' }
      ],
      calc: function (v) {
        if (v.actual < 0 || v.theoretical <= 0) return err('Masses must be positive — and the theoretical yield must be greater than 0.');
        var pct = (v.actual / v.theoretical) * 100;
        var note = pct > 100 ? 'Above 100% means the product is wet, impure or mis-weighed — check it, do not celebrate it.'
          : pct >= 80 ? 'A strong yield for most bench reactions.'
          : pct >= 50 ? 'A moderate yield — product was likely lost in transfers or purification.'
          : 'A low yield — check the limiting reagent, reaction time and purification steps.';
        return { result: 'Percent yield ≈ ' + fmt(pct, 1) + '%',
          working: ['% yield = actual ÷ theoretical × 100 = ' + v.actual + ' ÷ ' + v.theoretical + ' × 100 = ' + fmt(pct, 1) + '%', note] };
      }
    },
    {
      id: 'molweight', title: 'Molecular weight from a formula', hint: 'Sum of atomic weights × counts — e.g. H2SO4',
      inputs: [
        { id: 'formula', label: 'Chemical formula (e.g. H2SO4, C6H12O6, Ca(OH)2)', value: 'H2SO4', text: true }
      ],
      calc: function (v) { return TK.molWeight(v.formula); }
    },
    {
      id: 'percentsol', title: 'Percentage solutions (% w/v, % v/v, % w/w)', hint: 'Find the % — or how much solute to weigh out',
      inputs: [
        { id: 'kind', label: 'Type', options: [{ v: 'w/v', t: '% w/v — g solute per 100 mL solution' }, { v: 'v/v', t: '% v/v — mL solute per 100 mL solution' }, { v: 'w/w', t: '% w/w — g solute per 100 g solution' }], value: 'w/v' },
        { id: 'task', label: 'What to work out', options: [{ v: 'percent', t: 'Percentage from amounts' }, { v: 'makeup', t: 'Solute needed to make up a solution' }], value: 'percent' },
        { id: 'solute', label: 'Solute amount (g, or mL for % v/v)', value: '5', optional: true },
        { id: 'total', label: 'Total amount (mL of solution, or g for % w/w)', value: '100', optional: true },
        { id: 'pct', label: 'Target percentage (%) — for “solute needed”', value: '0.9', optional: true },
        { id: 'target', label: 'Total to make (mL, or g for % w/w) — for “solute needed”', value: '500', optional: true }
      ],
      calc: function (v) { return TK.percentSolution(v); }
    },
    {
      id: 'unitconv', title: 'Scientific unit conversions', hint: 'Length, mass, volume, concentration, temperature',
      inputs: [
        { id: 'value', label: 'Value', value: '2.5' },
        { id: 'from', label: 'From', options: ['m', 'cm', 'mm', 'µm', 'nm', 'g', 'mg', 'µg', 'ng', 'L', 'mL', 'µL', 'M', 'mM', 'µM', 'nM', 'g/L', 'mg/mL', 'µg/mL', 'ng/µL', 'mg/L', '°C', 'K', '°F'], value: 'm' },
        { id: 'to', label: 'To', options: ['m', 'cm', 'mm', 'µm', 'nm', 'g', 'mg', 'µg', 'ng', 'L', 'mL', 'µL', 'M', 'mM', 'µM', 'nM', 'g/L', 'mg/mL', 'µg/mL', 'ng/µL', 'mg/L', '°C', 'K', '°F'], value: 'cm' }
      ],
      calc: function (v) { return TK.unitConvert(v.value, v.from, v.to); }
    },
    {
      id: 'ph', title: 'pH models', hint: 'pH from [H+], [H+] from pH, pOH, weak-acid approximation',
      inputs: [
        { id: 'mode', label: 'What to work out', options: [{ v: 'h-to-ph', t: 'pH from [H+]' }, { v: 'ph-to-h', t: '[H+] from pH' }, { v: 'oh-to-poh', t: 'pOH (and pH) from [OH−]' }, { v: 'weak-acid', t: 'Weak-acid pH from Ka and concentration' }], value: 'h-to-ph' },
        { id: 'val', label: 'Value — [H+] or [OH−] (mol/L), or pH, or acid concentration C (mol/L)', value: '0.0000001' },
        { id: 'ka', label: 'Ka (mol/L) — weak-acid mode only, e.g. acetic acid 0.000018', value: '0.000018', optional: true }
      ],
      calc: function (v) { return TK.ph(v); }
    },
    {
      id: 'enzyme-mm', title: 'Enzyme kinetics — Michaelis–Menten', hint: 'v = Vmax × [S] ÷ (Km + [S])',
      inputs: [
        { id: 'vmax', label: 'Vmax (µM/min)', value: '50' },
        { id: 'km', label: 'Km (mM)', value: '2' },
        { id: 's', label: 'Substrate concentration [S] (mM)', value: '2' }
      ],
      calc: function (v) { return TK.enzymeMM(v); }
    },
    {
      id: 'enzyme-lb', title: 'Enzyme kinetics — Lineweaver–Burk fit', hint: 'Estimate Vmax and Km from measured rates',
      inputs: [
        { id: 'pairs', label: '[S] (mM), rate (µM/min) — one pair per line', value: '1, 33.3\n2, 50\n4, 66.7', textarea: true }
      ],
      calc: function (v) { return TK.enzymeLB(v.pairs); }
    },
    {
      id: 'stdcurve', title: 'Standard curves — in the Results Analyzer', hint: 'Fit a line to standards and read unknowns off it',
      linkCard: true,
      raKind: 'standard-curve',
      body: 'Standard curves already have a full home in the Results Analyzer: paste or upload your standards, get the least-squares fit (slope, intercept, R²), read unknown concentrations off the line, and see any unknown outside the standards range flagged as extrapolation — with a chart, error bars and a printable summary. There is no separate copy here, so the two can never disagree.',
      calc: null
    },
    {
      id: 'gc', title: 'GC content of a DNA sequence', hint: '%GC, length and a Tm estimate',
      inputs: [
        { id: 'seq', label: 'DNA sequence (A/T/G/C)', value: 'ATGCGTACGTTAGCCTGA', textarea: true }
      ],
      calc: function (v) { return TK.gcContent(v.seq); }
    },
    {
      id: 'revcomp', title: 'Reverse complement (DNA)', hint: 'Reverse the sequence, complement each base',
      inputs: [
        { id: 'seq', label: 'DNA sequence (A/T/G/C)', value: 'AAGCTT', textarea: true }
      ],
      calc: function (v) { return TK.reverseComplement(v.seq); }
    },
    {
      id: 'seqstats', title: 'DNA / RNA sequence statistics', hint: 'Length, base counts, %GC, molecular weight estimate',
      inputs: [
        { id: 'kind', label: 'Sequence type', options: [{ v: 'DNA', t: 'DNA (A/T/G/C)' }, { v: 'RNA', t: 'RNA (A/U/G/C)' }], value: 'DNA' },
        { id: 'seq', label: 'Sequence', value: 'ATGCGTACGTTAGCCTGA', textarea: true }
      ],
      calc: function (v) { return TK.seqStats(v.seq, v.kind); }
    },
    {
      id: 'descstats', title: 'Descriptive statistics', hint: 'Mean, median, SD, SEM, n — same maths as the Results Analyzer',
      inputs: [
        { id: 'values', label: 'Values — separated by commas, spaces or new lines', value: '12.1, 11.8, 12.4, 11.9, 12.2', textarea: true }
      ],
      calc: function (v) { return TK.descStats(v.values); }
    },
    {
      id: 'linreg', title: 'Linear regression', hint: 'Slope, intercept, R² — same maths as the Results Analyzer',
      inputs: [
        { id: 'pairs', label: 'x, y — one pair per line', value: '0, 1\n1, 3\n2, 5\n3, 7', textarea: true },
        { id: 'xpred', label: 'Predict y at x = … (optional, leave blank to skip)', value: '', optional: true }
      ],
      calc: function (v) { return TK.linReg(v.pairs, v.xpred); }
    },
    {
      id: 'graph', title: 'Quick graph (x/y chart)', hint: 'A small chart from your data — full analysis lives in the Results Analyzer',
      inputs: [
        { id: 'pairs', label: 'x, y — one pair per line', value: '0, 1\n1, 3\n2, 5\n3, 7', textarea: true },
        { id: 'xlabel', label: 'x-axis label', value: 'Concentration (µM)', text: true },
        { id: 'ylabel', label: 'y-axis label', value: 'Absorbance (AU)', text: true }
      ],
      calc: function (v) { return TK.graph(v.pairs, v.xlabel, v.ylabel); }
    },
    {
      id: 'uncertainty', title: 'Measurement uncertainty (error propagation)', hint: 'Concentration from absorbance, with its ±',
      inputs: [
        { id: 'A', label: 'Absorbance A', value: '0.5' },
        { id: 'dA', label: 'Uncertainty in A (±)', value: '0.01' },
        { id: 'eps', label: 'ε (M⁻¹cm⁻¹)', value: '50000' },
        { id: 'deps', label: 'Uncertainty in ε (±)', value: '1000' },
        { id: 'l', label: 'Path length l (cm)', value: '1' },
        { id: 'dl', label: 'Uncertainty in l (± cm)', value: '0.01' }
      ],
      calc: function (v) { return TK.uncertainty(v); }
    },
    {
      id: 'magnification', title: 'Microscope magnification & field of view', hint: 'Total magnification and what fits in the field — same model as the Microscope',
      inputs: [
        { id: 'objective', label: 'Objective lens', options: [{ v: '4', t: '4×' }, { v: '10', t: '10×' }, { v: '40', t: '40×' }, { v: '100', t: '100×' }], value: '40' },
        { id: 'eyepiece', label: 'Eyepiece magnification (×, usually 10)', value: '10' },
        { id: 'fieldNumber', label: 'Field number (mm, usually 18)', value: '18' }
      ],
      calc: function (v) { return TK.magnification(v); }
    }
  ];

  function err(msg) { return { result: msg, working: [], error: true }; }

  // Text saved to the Notebook / a course for one calculation:
  // title, result, every working line, and a reminder to check the
  // formula against the lab manual. A calculator that supplies its
  // own saveText (the graph, whose SVG cannot be saved as text)
  // uses that instead.
  function tkSaveText(tool, res) {
    if (res.saveText) return res.saveText;
    var lines = [tool.title + ' — ' + today(), '', res.result, ''];
    (res.working || []).forEach(function (line) { lines.push('• ' + line); });
    lines.push('', 'Calculated in the Labora Scientific Toolkit. Check the formula and assumptions above against your lab manual.');
    return lines.join('\n');
  }
  function tkCourseOptionsHtml() {
    try {
      if (window.LaboraCourses && typeof window.LaboraCourses.courseOptionsHtml === 'function') return window.LaboraCourses.courseOptionsHtml('');
    } catch (e) { /* fall through to the no-course option */ }
    return '<option value="">— No course —</option>';
  }
  function tkSaveRow(tool, saveText) {
    var row = document.createElement('div');
    row.className = 'row'; row.style.marginTop = '10px';
    var nb = document.createElement('button');
    nb.type = 'button'; nb.className = 'btn'; nb.textContent = 'Save to Notebook';
    nb.addEventListener('click', function () {
      L.saveNote(tool.title + ' — ' + today(), saveText, '', { kind: 'calculation', tags: ['toolkit', tool.id] });
    });
    var sel = document.createElement('select');
    sel.className = 'tk-course'; sel.setAttribute('aria-label', 'Course to save to');
    sel.innerHTML = tkCourseOptionsHtml();
    var cb = document.createElement('button');
    cb.type = 'button'; cb.className = 'btn'; cb.textContent = 'Save to course';
    cb.addEventListener('click', function () {
      var courseId = sel.value;
      if (!courseId) { L.toast('Pick a course first.'); return; }
      if (!window.LaboraCourses || typeof window.LaboraCourses.addResult !== 'function' || typeof window.LaboraCourses.list !== 'function') {
        L.toast('My Courses did not load — press Retry on the page banner.'); return;
      }
      var r = window.LaboraCourses.addResult(window.LaboraCourses.list(), courseId, { title: tool.title + ' — ' + today(), text: saveText });
      if (!r) { L.toast('Could not save to that course — a title is required.'); return; }
      if (typeof window.LaboraCourses.persist === 'function') window.LaboraCourses.persist();
      L.toast('Calculation saved to that course.');
    });
    row.appendChild(nb); row.appendChild(sel); row.appendChild(cb);
    return row;
  }
  // Open the Results Analyzer on one analysis type (used by the
  // standard-curve link card and the graph's "full analysis" button).
  // The Analyzer's own Type form is submitted so its kind actually
  // changes; if that fails the user still lands on the Analyse page.
  function openResultsAnalyzer(kind) {
    try { if (L && L.show) L.show('analyse'); } catch (e) { /* fall through */ }
    setTimeout(function () {
      try {
        var host = document.getElementById('results-analyzer');
        if (host && host.scrollIntoView) host.scrollIntoView({ behavior: 'smooth', block: 'start' });
        var form = document.getElementById('ra-kind-form');
        if (form) {
          var sel = form.querySelector('select[name="kind"]');
          if (sel) sel.value = kind;
          if (form.requestSubmit) form.requestSubmit();
          else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      } catch (e) { /* landing on the Analyse page is enough */ }
    }, 150);
  }

  function renderToolkit() {
    var host = $('#toolkit');
    if (!host) return;
    host.innerHTML = '';
    // Advanced calculators (hidden behind an expander in Beginner
    // mode): Primer Tm, Serial dilution, RCF, Beer–Lambert, both
    // enzyme-kinetics calculators, Sequence Statistics, Descriptive
    // Statistics, Linear Regression, Quick Graph, Uncertainty,
    // Magnification, the Standard Curve link, and the three
    // formulation calculators (Pharmaceutical % Solutions, Molarity
    // of a Formulation, Quantity to Prepare). Everything else —
    // Molarity, Dilution, DNA purity, ΔΔCt, Stoichiometry, Percent
    // yield, Molecular Weight, Percentage Solutions, Unit Conversion,
    // pH, GC Content, Reverse Complement, and the three everyday
    // pharmaceutical calculators (Dose Preparation, Dissolution %
    // Released, Dose ↔ Volume) — stays visible for everyone.
    var ADVANCED = ['tm', 'serial', 'rcf', 'beer', 'enzyme-mm', 'enzyme-lb', 'seqstats', 'descstats', 'linreg', 'graph', 'uncertainty', 'magnification', 'stdcurve', 'pharm-percent', 'form-molarity', 'batch-qty'];
    TOOLKIT.forEach(function (tool) {
      var card = document.createElement('div');
      card.id = 'tk-card-' + tool.id; // deep-link target (Lab Concepts, workflow recommendations)
      card.className = 'card';
      if (ADVANCED.indexOf(tool.id) !== -1) card.classList.add('tk-advanced');
      card.style.marginBottom = '14px';
      // Link card (standard curves): no calculator of its own — the
      // Results Analyzer already covers it fully. Say so, and link.
      if (tool.linkCard) {
        card.innerHTML = '<h3>' + esc(tool.title) + '</h3><p class="muted">' + esc(tool.hint) + '</p>' +
          '<p>' + esc(tool.body) + '</p>' +
          '<div class="row"><button class="btn primary" type="button" data-open-ra>Open the Results Analyzer — Standard curve →</button></div>' +
          '<div class="tk-out" style="margin-top:10px"></div>';
        host.appendChild(card);
        card.querySelector('[data-open-ra]').addEventListener('click', function () {
          openResultsAnalyzer(tool.raKind || 'standard-curve');
        });
        card.querySelector('.tk-out').appendChild(tkSaveRow(tool,
          tool.title + ' — ' + today() + '\n\n' + tool.body +
          '\n\nStandard curves live in the Results Analyzer (Analyse page): fit a line to standards, read unknowns, flagged extrapolation, chart and printable summary.'));
        return;
      }
      var html = '<h3>' + esc(tool.title) + '</h3><p class="muted">' + esc(tool.hint) + '</p>';
      tool.inputs.forEach(function (inp) {
        html += '<label for="tk-' + tool.id + '-' + inp.id + '">' + esc(inp.label) + '</label>';
        if (inp.options) {
          html += '<select id="tk-' + tool.id + '-' + inp.id + '">';
          inp.options.forEach(function (opt) {
            var v = typeof opt === 'string' ? opt : opt.v;
            var t = typeof opt === 'string' ? opt : opt.t;
            html += '<option value="' + esc(v) + '"' + (String(v) === String(inp.value) ? ' selected' : '') + '>' + esc(t) + '</option>';
          });
          html += '</select>';
        } else if (inp.textarea) {
          html += '<textarea rows="4" id="tk-' + tool.id + '-' + inp.id + '">' + esc(inp.value) + '</textarea>';
        } else {
          html += '<input type="' + (inp.text ? 'text' : 'number') + '" step="any" id="tk-' + tool.id + '-' + inp.id + '" value="' + esc(inp.value) + '">';
        }
      });
      html += '<div class="row" style="margin-top:10px"><button class="btn" type="button" data-calc="' + tool.id + '">Calculate</button></div>' +
        '<div class="tk-out" style="margin-top:10px"></div>';
      card.innerHTML = html;
      host.appendChild(card);
      var btn = card.querySelector('[data-calc]');
      var out = card.querySelector('.tk-out');
      btn.addEventListener('click', function () {
        var vals = {};
        var bad = false;
        tool.inputs.forEach(function (inp) {
          var el = $('#tk-' + tool.id + '-' + inp.id, card);
          if (inp.options) vals[inp.id] = el.value;
          else if (inp.text || inp.textarea) vals[inp.id] = el.value;
          else {
            vals[inp.id] = num(el.value, NaN);
            if (!inp.optional && !isFinite(vals[inp.id])) bad = true;
          }
        });
        if (bad) { out.innerHTML = '<p><strong>Enter a number in every field.</strong></p>'; return; }
        var res = tool.calc(vals);
        var h = '<p><strong>' + esc(res.result) + '</strong></p>';
        if (res.working.length) {
          h += '<p class="muted" style="margin:4px 0">Working:</p><ul style="margin:4px 0;padding-left:20px">';
          res.working.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
          h += '</ul>';
        }
        out.innerHTML = h;
        if (res.html) {
          var fig = document.createElement('div');
          fig.innerHTML = res.html;
          out.appendChild(fig);
        }
        if (res.raKind) {
          var raBtn = document.createElement('button');
          raBtn.type = 'button'; raBtn.className = 'btn'; raBtn.style.marginTop = '10px';
          raBtn.textContent = 'Full analysis in the Results Analyzer →';
          raBtn.addEventListener('click', function () { openResultsAnalyzer(res.raKind); });
          out.appendChild(raBtn);
        }
        // Save buttons appear only for a successful calculation —
        // an error message is never saved as a result.
        if (!res.error) out.appendChild(tkSaveRow(tool, tkSaveText(tool, res)));
      });
    });
    // "Advanced tools" expander (Beginner only — hidden by CSS in
    // Expert, where all calculators are visible at once).
    var nAdv = $all('.tk-advanced', host).length;
    var advBtn = document.createElement('button');
    advBtn.type = 'button'; advBtn.className = 'btn tk-adv-toggle';
    advBtn.textContent = 'Advanced tools — show ' + nAdv + ' more calculators';
    advBtn.addEventListener('click', function () {
      var on = document.body.classList.toggle('show-adv');
      advBtn.textContent = on ? 'Advanced tools — hide ' + nAdv + ' calculators' : 'Advanced tools — show ' + nAdv + ' more calculators';
    });
    host.appendChild(advBtn);
  }

  /* ============================================================
   * 4. MOLECULAR VIEW 2.0 — 18 animated diagrams, 5 switchable views
   * Views: Physical lab / Instrument / Cellular / Molecular / Data.
   * Every animation is an EDUCATIONAL SCHEMATIC — a labelled diagram
   * for learning, never presented as an experimentally determined
   * structure, real footage, or to scale. Numbers come only from the
   * same models the instruments use (see the mirrors below, which
   * repeat the formulas in instruments.js so this view also works
   * when the instruments module has not loaded). Nothing is invented:
   * where a live instrument run exists, the animation starts from
   * that run's state (window.__laboraMolSync, written by
   * instruments.js); otherwise it uses the instrument defaults.
   * No Lab AI, no generated content.
   * ============================================================ */

  /* ---- Model mirrors (identical formulas to instruments.js Models) ---- */
  function molTitrPH(vMl, acidMl, acidM, baseM) {
    var nH = acidM * (acidMl / 1000), nOH = baseM * (vMl / 1000), V = (acidMl + vMl) / 1000;
    if (nOH < nH - 1e-12) return -Math.log10((nH - nOH) / V);
    if (Math.abs(nOH - nH) < 1e-9) return 7.0;
    return 14 + Math.log10((nOH - nH) / V);
  }
  function molGelDistance(bp) { return Math.max(0, 95 - 38 * Math.log10(bp / 100)); }
  function molMMRate(vmax, km, s) { return vmax * s / (km + s); }
  // Hill dose–response: response = Emax × [L]^n ÷ (EC50^n + [L]^n).
  // Defined educational model (see MOL_HILL): agonist alone EC50 10 nM,
  // Emax 100%, Hill coefficient n = 1. A competitive antagonist at
  // 30 nM with Ki 10 nM shifts EC50 by (1 + [I]/Ki) = 4×, to 40 nM;
  // a non-competitive antagonist lowers Emax to 50% without moving EC50.
  function molHillResponse(dose, ec50, emax, n) {
    if (!(dose >= 0) || !(ec50 > 0) || !(emax >= 0)) return 0;
    var d = Math.pow(dose, n), e = Math.pow(ec50, n);
    return emax * d / (e + d);
  }
  var MOL_HILL = { ec50: 10, emax: 100, n: 1, antagNm: 30, kiNm: 10, noncompEmax: 50 };
  function molHillDose(t) { return Math.pow(10, -1 + 4 * t); } // 0.1 → 1000 nM across the animation
  function molDnaAnchors(a260) {
    return [[230, a260 / 2.0], [260, a260], [280, a260 / 1.8], [595, 0], [700, 0]];
  }
  function molAbsorbanceAt(anchors, lambda) {
    if (!anchors || !anchors.length) return 0;
    if (lambda <= anchors[0][0]) return anchors[0][1];
    for (var i = 0; i < anchors.length - 1; i++) {
      var a = anchors[i], b = anchors[i + 1];
      if (lambda >= a[0] && lambda <= b[0]) return a[1] + (lambda - a[0]) * (b[1] - a[1]) / (b[0] - a[0]);
    }
    return anchors[anchors.length - 1][1];
  }

  /* ---- Live sync: last instrument state, if the user ran one ---- */
  function molSyncSnapshot() {
    var raw = (typeof window !== 'undefined' && window.__laboraMolSync) || {};
    return {
      titration: raw.titration || {},
      gelFrags: (raw.gel && raw.gel.frags && raw.gel.frags.length) ? raw.gel.frags : [100, 250, 500, 750, 1000, 1500, 2000, 3000],
      gelSample: (raw.gel && raw.gel.sample) || 'DNA ladder',
      spectro: raw.spectro || { lambda: 260, a260: 0.75, cuvette: 'Unknown dsDNA' },
      enzyme: raw.enzyme || { vmax: 50, km: 2.0, s: 2.0 },
      chrom: raw.chrom || { spot: 4.2, front: 8.0 },
      pcr: raw.pcr || { n0: 1, n: 30, eff: 1.0 },
      micro: raw.microscope || { objective: 40, specimen: 'Cheek cells (human)' }
    };
  }
  function molFieldOfViewUm(mag) { return 18000 / mag; }

  var MOL_VIEWS = [
    { id: 'physical', label: 'Physical lab', desc: 'The bench — flasks, gels and plates you can see and hold.' },
    { id: 'instrument', label: 'Instrument', desc: 'What the instrument measures, and the reading it gives.' },
    { id: 'cellular', label: 'Cellular', desc: 'Inside the cell — structures, division and transport.' },
    { id: 'molecular', label: 'Molecular', desc: 'Molecules and reactions — DNA, RNA, enzymes and proteins.' },
    { id: 'data', label: 'Data', desc: 'The numbers behind the picture, from the same models as the instruments.' }
  ];
  function molViewLabel(id) {
    for (var i = 0; i < MOL_VIEWS.length; i++) if (MOL_VIEWS[i].id === id) return MOL_VIEWS[i].label;
    return id;
  }

  /* Each item: view = primary scale; data = true if it carries a
   * quantitative model (those also appear under the Data view).
   * steps: [{t0, t1, title, body}] — t is animation progress 0..1.
   * links: [{kind: 'instrument'|'experiment'|'toolkit', id, label}] */
  var MOL = [
    {
      id: 'gel', title: 'Gel electrophoresis', icon: '🧬', view: 'physical', data: true,
      text: 'DNA is pulled through a gel by an electric field. DNA is negatively charged, so it moves toward the positive electrode. Small fragments slip through the gel easily and travel furthest; large fragments lag behind, so bands separate by size.',
      steps: [
        { t0: 0, t1: 0.15, title: 'Load the wells', body: 'DNA samples are pipetted into wells at the negative (−) end of the gel. The ladder lane holds fragments of known size — the ruler the other lanes are measured against.' },
        { t0: 0.15, t1: 0.45, title: 'Switch on the field', body: 'Voltage is applied. Every fragment feels the same pull toward the positive (+) electrode, because charge per length is roughly the same for all DNA.' },
        { t0: 0.45, t1: 0.8, title: 'Small fragments pull ahead', body: 'The gel is a mesh. Small fragments thread through it easily; large fragments get tangled and move slowly. Distance travelled depends on size, not on how much DNA was loaded.' },
        { t0: 0.8, t1: 1, title: 'Read the bands', body: 'Each band is a set of fragments of one size. Measure its distance, compare it with the ladder, and estimate its size — that is what Gel Scan does with a real photo.' }
      ],
      links: [{ kind: 'instrument', id: 'gel', label: 'Run the Gel instrument →' }, { kind: 'experiment', id: 'pcrgel', label: 'Try PCR & Gel experiment →' }],
      readout: function (S, t) {
        var rows = S.gelFrags.map(function (bp) {
          var d = molGelDistance(bp) * t;
          return '<tr><td>' + bp + ' bp</td><td>' + fmt(molGelDistance(bp), 0) + '</td><td>' + fmt(d, 0) + '</td></tr>';
        }).join('');
        return '<p><strong>Model:</strong> migration distance = 95 − 38·log₁₀(bp ÷ 100) — the Gel instrument model. Sample: ' + esc(S.gelSample) + '.</p>' +
          '<table><tr><th>Fragment</th><th>Final distance</th><th>Distance now</th></tr>' + rows + '</table>' +
          '<p class="muted">Distances are in the model\u2019s 0–100 gel units, not millimetres.</p>';
      }
    },
    {
      id: 'titration', title: 'Titration — proton transfer', icon: '🧪', view: 'physical', data: true,
      text: 'Adding NaOH to HCl transfers protons: H⁺ + OH⁻ → H₂O. Before the equivalence point there is excess H⁺ and the pH is low; at equivalence the moles are equal (25.0 mL of 0.1 M NaOH for 25.0 mL of 0.1 M HCl) and pH = 7.0; after it, excess OH⁻ makes the solution basic and phenolphthalein turns pink above pH ≈ 8.2.',
      steps: [
        { t0: 0, t1: 0.3, title: 'Acid in the flask', body: 'The flask holds 25.0 mL of 0.1 M HCl — 2.50 mmol of H⁺. The burette holds 0.1 M NaOH. Each drop adds 0.05 mL of OH⁻.' },
        { t0: 0.3, t1: 0.6, title: 'Protons are neutralised', body: 'Each OH⁻ takes one H⁺ to make water. H⁺ falls, so pH climbs — slowly at first, because there is a lot of acid to neutralise.' },
        { t0: 0.6, t1: 0.75, title: 'Equivalence point', body: 'At 25.0 mL of NaOH added, moles OH⁻ = moles H⁺ = 2.50 mmol. Nothing is left over: pH = 7.0. One more drop swings the pH sharply.' },
        { t0: 0.75, t1: 1, title: 'Past equivalence', body: 'Excess OH⁻ builds up and the pH rises toward 12. Phenolphthalein turns pink above pH ≈ 8.2 — just after equivalence, which is why the first permanent pink marks the endpoint.' }
      ],
      links: [{ kind: 'instrument', id: 'titration', label: 'Run the Titration instrument →' }, { kind: 'toolkit', id: 'molarity', label: 'Open the Molarity calculator →' }],
      readout: function (S, t) {
        var v = t * 40, ph = molTitrPH(v, 25.0, 0.1, 0.1);
        return '<p><strong>Model:</strong> 25.0 mL of 0.1 M HCl vs 0.1 M NaOH — the Titration instrument model. ' +
          'NaOH added: <strong>' + fmt(v, 2) + ' mL</strong> · pH: <strong>' + fmt(ph, 2) + '</strong> · ' +
          (Math.abs(v - 25) < 0.05 ? 'at the equivalence point (25.0 mL, pH 7.0).' : v < 25 ? 'before equivalence — excess H⁺ remains.' : 'past equivalence — excess OH⁻, phenolphthalein pink.') + '</p>';
      }
    },
    {
      id: 'chromatography', title: 'Chromatography separation', icon: '📏', view: 'physical', data: true,
      text: 'A mixture is spotted on a plate and solvent climbs it by capillary action. Compounds that stick weakly to the stationary phase travel with the solvent; compounds that stick strongly lag behind. Retention factor Rf = distance moved by the compound ÷ distance moved by the solvent front, always between 0 and 1.',
      steps: [
        { t0: 0, t1: 0.2, title: 'Spot the mixture', body: 'The sample is spotted on the origin line at the bottom of the plate. At this point the compounds are all in one spot.' },
        { t0: 0.2, t1: 0.6, title: 'Solvent climbs', body: 'Solvent rises up the plate. Compounds dissolve into it and are carried upward — but only as far as their attraction to the stationary phase allows.' },
        { t0: 0.6, t1: 0.9, title: 'Compounds separate', body: 'The weakly retained compound travels near the solvent front (high Rf); the strongly retained one stays low (low Rf). Separation happens because the compounds interact differently with the two phases.' },
        { t0: 0.9, t1: 1, title: 'Measure Rf', body: 'Measure each spot and the solvent front from the same origin line, then divide. Rf values can only be compared between runs on the same system — same solvent, same plate.' }
      ],
      links: [{ kind: 'instrument', id: 'chrom', label: 'Run the Chromatography instrument →' }],
      readout: function (S, t) {
        var rf = S.chrom.front > 0 ? S.chrom.spot / S.chrom.front : 0;
        return '<p><strong>Model:</strong> Rf = spot ÷ front — the Chromatography instrument values. ' +
          'Spot: ' + fmt(S.chrom.spot, 1) + ' cm · Solvent front: ' + fmt(S.chrom.front, 1) + ' cm · ' +
          'Rf = <strong>' + fmt(rf, 2) + '</strong> ' +
          (rf > 1 ? '(above 1 — the spot cannot pass the front; check the measurements.)' : rf > 0.7 ? '(high Rf — weakly retained.)' : rf < 0.3 ? '(low Rf — strongly retained.)' : '(mid-range Rf.)') + '</p>';
      }
    },
    {
      id: 'diffusion', title: 'Diffusion', icon: '🫧', view: 'physical', data: false,
      text: 'Molecules move randomly, and random movement carries them from where they are concentrated to where they are scarce — down the concentration gradient. No energy is needed: diffusion is passive. It is fast over micrometres and slow over millimetres, which is why cells are small and why stirring matters.',
      steps: [
        { t0: 0, t1: 0.25, title: 'A steep gradient', body: 'All the particles start on one side. Each one jiggles randomly — but with more particles on the left, more random steps happen to carry particles to the right than back.' },
        { t0: 0.25, t1: 0.6, title: 'Spreading out', body: 'The concentrated side thins out and the empty side fills in. The gradient — the difference between the sides — gets shallower as the particles spread.' },
        { t0: 0.6, t1: 0.9, title: 'Approaching equilibrium', body: 'Movement never stops, but net movement does: once the concentration is the same everywhere, as many particles cross in each direction and the distribution stays even.' },
        { t0: 0.9, t1: 1, title: 'Why distance matters', body: 'Diffusion time grows with the square of distance — twice as far takes four times as long. That is why nutrients reach a bacterium quickly, but a drop of dye takes minutes to cross a beaker.' }
      ],
      links: [{ kind: 'experiment', id: 'dilution', label: 'Try the Serial Dilution experiment →' }],
      readout: function (S, t) {
        var left = Math.round(100 - 50 * t), right = Math.round(50 * t);
        return '<p><strong>Schematic particle counts</strong> (not measured data): about ' + left + '% of particles still on the starting side, ' + right + '% have crossed. At equilibrium both sides hold about 50%.</p>';
      }
    },
    {
      id: 'spectro', title: 'Spectrophotometry — light absorption', icon: '📊', view: 'instrument', data: true,
      text: 'A beam of light passes through the sample and some of it is absorbed. Absorbance follows the Beer–Lambert law, A = ε·c·l: more concentrated samples, and longer path lengths, absorb more light. DNA bases absorb most strongly at 260 nm; protein absorbs at 280 nm; the Bradford dye–protein complex absorbs at 595 nm.',
      steps: [
        { t0: 0, t1: 0.2, title: 'Blank first', body: 'The blank cuvette (buffer only) is measured first and set to A = 0.00, so the reading that follows is the sample alone, not the buffer.' },
        { t0: 0.2, t1: 0.5, title: 'Light enters the cuvette', body: 'Light of one wavelength — 260 nm here, where DNA absorbs — enters the cuvette. Each DNA molecule has a chance of absorbing a photon.' },
        { t0: 0.5, t1: 0.8, title: 'Some light is absorbed', body: 'The more DNA in the light path, the more photons are absorbed and the dimmer the beam that comes out. Absorbance is the log of that ratio, so it grows in proportion to concentration.' },
        { t0: 0.8, t1: 1, title: 'Read the concentration', body: 'From A = ε·c·l, concentration c = A ÷ (ε·l). For dsDNA at 260 nm, A₂₆₀ = 1.0 ≈ 50 µg/mL — and A₂₆₀/A₂₈₀ ≈ 1.8 means the DNA is pure.' }
      ],
      links: [{ kind: 'instrument', id: 'spectro', label: 'Run the Spectrophotometer →' }, { kind: 'experiment', id: 'purity', label: 'Try the DNA Purity experiment →' }, { kind: 'toolkit', id: 'beer', label: 'Open the Beer–Lambert calculator →' }],
      readout: function (S, t) {
        var lam = S.spectro.lambda || 260;
        var a = molAbsorbanceAt(molDnaAnchors(S.spectro.a260 || 0.75), lam);
        var absorbed = Math.round(100 * (1 - Math.pow(10, -a)) * t);
        return '<p><strong>Model:</strong> ' + esc(S.spectro.cuvette || 'Unknown dsDNA') + ' at ' + lam + ' nm — the Spectrophotometer anchors (A₂₆₀ = ' + fmt(S.spectro.a260 || 0.75, 2) + '). ' +
          'Absorbance A = <strong>' + fmt(a, 2) + '</strong> · concentration ≈ <strong>' + fmt(a * 50, 1) + ' µg/mL</strong> (A₂₆₀ × 50). ' +
          'About ' + absorbed + '% of the light has been absorbed so far in this pass.</p>';
      }
    },
    {
      id: 'pcr', title: 'PCR cycles', icon: '🔁', view: 'instrument', data: true,
      text: 'Each PCR cycle has three steps: heat to 95 °C to separate the DNA strands, cool to ~58 °C so primers can bind, then warm to 72 °C as DNA polymerase copies the target. One cycle doubles the target, so 30 cycles make roughly a billion copies from a single starting molecule.',
      steps: [
        { t0: 0, t1: 0.25, title: 'Denature — 95 °C', body: 'Heat breaks the hydrogen bonds between the strands. The double helix separates into two single strands, each ready to be copied.' },
        { t0: 0.25, t1: 0.5, title: 'Anneal — ~58 °C', body: 'Cooling lets the two primers bind to their matching sequences, one on each strand. The primers mark exactly where copying starts — and therefore what gets copied.' },
        { t0: 0.5, t1: 0.8, title: 'Extend — 72 °C', body: 'DNA polymerase adds nucleotides onto each primer\u2019s free 3′-OH, building a new strand. Each original strand becomes a complete double helix.' },
        { t0: 0.8, t1: 1, title: 'Repeat — doubling every cycle', body: 'The cycler repeats the three steps. Copies ≈ N₀·(1+E)ⁿ: at 100% efficiency, 30 cycles from 1 template give about 1.07 × 10⁹ copies. Real efficiency is usually 0.9–1.0 and falls off in late cycles.' }
      ],
      links: [{ kind: 'instrument', id: 'pcr', label: 'Run the PCR instrument →' }, { kind: 'experiment', id: 'qpcr', label: 'Try the qPCR experiment →' }],
      readout: function (S, t) {
        var n = Math.floor(t * 30);
        var copies = S.pcr.n0 * Math.pow(1 + S.pcr.eff, n);
        var phase = t < 0.25 ? 'Denature — 95 °C' : t < 0.5 ? 'Anneal — ~58 °C' : t < 0.8 ? 'Extend — 72 °C' : 'Cycle complete';
        return '<p><strong>Model:</strong> copies = N₀·(1+E)ⁿ — the PCR instrument model (N₀ = ' + S.pcr.n0 + ', E = ' + fmt(S.pcr.eff, 2) + '). ' +
          'Cycle <strong>' + n + ' / 30</strong> · ' + phase + ' · copies so far: <strong>' + Math.round(copies).toLocaleString() + '</strong>.</p>';
      }
    },
    {
      id: 'microscopy', title: 'Microscopy — cellular structures', icon: '🔬', view: 'cellular', data: false,
      text: 'A compound microscope magnifies in two stages: the objective (4×, 10×, 40× or 100×) and the 10× eyepiece. Higher magnification shows smaller structures — nucleus, cytoplasm and cell membrane in cheek cells — but a smaller field of view: field of view ≈ 18 mm ÷ total magnification. Viruses (~0.1 µm) are below the light microscope\u2019s resolution and cannot be seen.',
      steps: [
        { t0: 0, t1: 0.25, title: 'Low power — find the cells', body: 'At 4× objective (40× total) the field of view is wide — about 450 µm across — so whole cheek cells are easy to find, but their details are small.' },
        { t0: 0.25, t1: 0.55, title: 'Higher power — structures appear', body: 'At 40× objective (400× total) the field narrows to about 45 µm. The cell membrane, the cytoplasm and the dark nucleus in each cell are now clear.' },
        { t0: 0.55, t1: 0.8, title: 'Focus and light', body: 'The focus knobs bring the specimen into a sharp plane — sharp near 50/50 on the coarse and fine controls. Too little light and the view is dim; too much and it washes out.' },
        { t0: 0.8, t1: 1, title: 'Know the limits', body: 'Bacteria (~1 µm) are visible at 40× and above; viruses (~0.1 µm) are not — they are smaller than the practical resolution of light microscopy, about 0.2 µm.' }
      ],
      links: [{ kind: 'instrument', id: 'microscope', label: 'Run the Microscope →' }, { kind: 'experiment', id: 'gram', label: 'Try the Gram Staining experiment →' }],
      readout: function (S, t) {
        var obj = t < 0.25 ? 4 : t < 0.55 ? 10 : t < 0.8 ? 40 : 100;
        var mag = obj * 10;
        return '<p><strong>Model:</strong> ' + esc(S.micro.specimen || 'Cheek cells (human)') + ' — the Microscope model. ' +
          'Objective now: <strong>' + obj + '×</strong> · total magnification <strong>' + mag + '×</strong> · ' +
          'field of view ≈ <strong>' + fmt(molFieldOfViewUm(mag), 0) + ' µm</strong> across (18 mm ÷ magnification).</p>';
      }
    },
    {
      id: 'mitosis', title: 'Mitosis', icon: '➗', view: 'cellular', data: false,
      text: 'One cell divides into two genetically identical daughter cells. The chromosomes are copied, lined up, and pulled apart so each new cell gets a full set. Mitosis is how you grow and how damaged tissue is repaired.',
      steps: [
        { t0: 0, t1: 0.25, title: 'Chromosomes copy', body: 'Before division, every chromosome is copied. Each one now has two identical sister chromatids, joined together.' },
        { t0: 0.25, t1: 0.55, title: 'Chromosomes line up', body: 'The copied chromosomes gather and line up across the middle of the cell, each one attached to spindle fibres from opposite sides.' },
        { t0: 0.55, t1: 0.85, title: 'Sisters are pulled apart', body: 'The spindle fibres pull the sister chromatids to opposite ends of the cell. Each end now holds one complete set.' },
        { t0: 0.85, t1: 1, title: 'Two identical cells', body: 'The cell pinches in two. Each daughter cell has the same chromosomes as the parent — genetically identical, ready to grow.' }
      ],
      links: [{ kind: 'instrument', id: 'microscope', label: 'See cells in the Microscope →' }],
      readout: null
    },
    {
      id: 'membrane', title: 'Membrane transport', icon: '🚪', view: 'cellular', data: false,
      text: 'The cell membrane controls what gets in and out. Small molecules can diffuse straight through, but larger or charged ones need a channel or a transporter protein. Active transport uses energy to move molecules against their gradient.',
      steps: [
        { t0: 0, t1: 0.3, title: 'The barrier', body: 'The membrane is a lipid bilayer: water-loving heads face out, water-fearing tails face in. Small non-polar molecules slip through; ions and large molecules cannot.' },
        { t0: 0.3, t1: 0.6, title: 'Channels and carriers', body: 'Channel proteins form pores for ions and water; carrier proteins bind a molecule, change shape, and release it on the other side. Both work down the gradient, for free.' },
        { t0: 0.6, t1: 0.85, title: 'Active transport', body: 'Moving against the gradient — from scarce to concentrated — costs energy, usually ATP. Pumps do this work, keeping the inside of the cell different from the outside.' },
        { t0: 0.85, t1: 1, title: 'Why it matters', body: 'Selective transport is what makes a cell a cell: nutrients in, waste out, and the right ions on the right side — the basis of nerve signals and muscle contraction.' }
      ],
      links: [{ kind: 'instrument', id: 'microscope', label: 'See membranes in the Microscope →' }, { kind: 'experiment', id: 'transformation', label: 'Try the Bacterial Transformation experiment →' }],
      readout: null
    },
    {
      id: 'gene-expression', title: 'Gene expression', icon: '🧬', view: 'cellular', data: false,
      text: 'Gene expression turns a DNA instruction into a working protein, in two stages: transcription copies the gene into mRNA, and translation reads the mRNA to build the protein. The same gene can be switched on or off, and expressed more or less strongly, depending on what the cell needs.',
      steps: [
        { t0: 0, t1: 0.25, title: 'The gene is switched on', body: 'Regulatory proteins bind near the gene and allow RNA polymerase to start. A gene that is switched off is not read at all — the cell makes no mRNA from it.' },
        { t0: 0.25, t1: 0.5, title: 'Transcription — DNA to mRNA', body: 'RNA polymerase reads the DNA template and builds a matching mRNA strand, swapping U for T. The mRNA carries the instructions for one protein.' },
        { t0: 0.5, t1: 0.8, title: 'Translation — mRNA to protein', body: 'A ribosome reads the mRNA three bases at a time (codons). Transfer RNAs bring the matching amino acid for each codon, and the chain grows.' },
        { t0: 0.8, t1: 1, title: 'The protein folds and works', body: 'The finished chain folds into its shape and goes to work — as an enzyme, a structural protein, or a signal. One gene, read this way, can make many copies of its protein.' }
      ],
      links: [{ kind: 'experiment', id: 'qpcr', label: 'Measure expression in the qPCR experiment →' }],
      readout: null
    },
    {
      id: 'replication', title: 'DNA replication', icon: '🧬', view: 'molecular', data: false,
      text: 'One double helix is copied into two identical helices. The two strands separate, and each one is used as a template to build a new matching strand. The result is two DNA molecules, each with one old strand and one new strand.',
      steps: [
        { t0: 0, t1: 0.25, title: 'The helix unwinds', body: 'Helicase unwinds the double helix at the origin, breaking the hydrogen bonds between base pairs and opening a replication fork.' },
        { t0: 0.25, t1: 0.55, title: 'Two templates', body: 'Each separated strand is a template. DNA polymerase reads it 3′→5′ and builds the new strand 5′→3′, adding nucleotides onto a primer\u2019s free 3′-OH.' },
        { t0: 0.55, t1: 0.85, title: 'Leading and lagging', body: 'One new strand is built continuously (leading); the other is built in short Okazaki fragments (lagging) and joined up afterwards.' },
        { t0: 0.85, t1: 1, title: 'Two identical helices', body: 'Each daughter helix has one old strand and one new strand — semi-conservative replication. Proofreading by the polymerase keeps errors rare.' }
      ],
      links: [{ kind: 'instrument', id: 'dnaviewer', label: 'Open the DNA Viewer →' }],
      readout: null
    },
    {
      id: 'basepairing', title: 'DNA base pairing', icon: '🔗', view: 'molecular', data: false,
      text: 'The two strands of DNA are held together by hydrogen bonds between complementary bases: A pairs with T (two hydrogen bonds) and G pairs with C (three hydrogen bonds). The pairing is what makes each strand a template for the other — and why the sequence of one strand fully determines the sequence of its partner.',
      steps: [
        { t0: 0, t1: 0.25, title: 'Two strands, opposite directions', body: 'The strands run antiparallel — one 5′→3′, the other 3′→5′. The bases face inward; the sugar-phosphate backbones face outward.' },
        { t0: 0.25, t1: 0.55, title: 'A finds T', body: 'Adenine pairs with thymine through two hydrogen bonds. The shapes fit: a two-ring purine always pairs with a one-ring pyrimidine, keeping the helix width constant.' },
        { t0: 0.55, t1: 0.85, title: 'G finds C', body: 'Guanine pairs with cytosine through three hydrogen bonds — a stronger hold than A–T, which is one reason GC-rich DNA melts at a higher temperature.' },
        { t0: 0.85, t1: 1, title: 'The code is doubled', body: 'Because pairing is exact, either strand on its own carries the full information. That is how replication copies DNA, and how a primer finds its target.' }
      ],
      links: [{ kind: 'instrument', id: 'dnaviewer', label: 'Check a sequence in the DNA Viewer →' }, { kind: 'toolkit', id: 'tm', label: 'Open the Primer Tm calculator →' }],
      readout: function (S, t) {
        var paired = Math.round(t * 8);
        return '<p><strong>Schematic sequence:</strong> 5′-ATGCGTAC-3′ paired with 3′-TACGCATG-5′. ' +
          paired + ' of 8 base pairs formed so far — A–T pairs held by 2 hydrogen bonds, G–C pairs by 3. GC content of this strand: 50% (4 of 8 bases).</p>';
      }
    },
    {
      id: 'transcription', title: 'Transcription', icon: '📝', view: 'molecular', data: false,
      text: 'A gene in DNA is copied into messenger RNA (mRNA). RNA polymerase reads the DNA template and builds a matching RNA strand, swapping U for T. The mRNA then leaves the nucleus carrying the instructions for one protein.',
      steps: [
        { t0: 0, t1: 0.3, title: 'RNA polymerase binds', body: 'RNA polymerase attaches at the gene\u2019s promoter and unwinds a short stretch of DNA, exposing the template strand.' },
        { t0: 0.3, t1: 0.7, title: 'RNA is built', body: 'The polymerase reads the template 3′→5′ and builds the mRNA 5′→3′, matching A with U, T with A, G with C and C with G.' },
        { t0: 0.7, t1: 1, title: 'The mRNA leaves', body: 'When the polymerase reaches the terminator it releases the finished mRNA, which is processed and sent out of the nucleus to a ribosome.' }
      ],
      links: [{ kind: 'experiment', id: 'qpcr', label: 'Measure transcripts in the qPCR experiment →' }],
      readout: null
    },
    {
      id: 'translation', title: 'Translation', icon: '🏭', view: 'molecular', data: false,
      text: 'A ribosome reads mRNA three bases at a time (codons) and links amino acids into a protein chain. Transfer RNAs bring the matching amino acid for each codon. The chain then folds into a working protein.',
      steps: [
        { t0: 0, t1: 0.3, title: 'The ribosome assembles', body: 'The small ribosomal subunit binds the mRNA at the start codon (AUG), and the large subunit joins. The ribosome is now ready to read.' },
        { t0: 0.3, t1: 0.7, title: 'Codon by codon', body: 'Each codon is matched by a tRNA carrying its amino acid. The ribosome links each new amino acid onto the growing chain and moves one codon forward.' },
        { t0: 0.7, t1: 1, title: 'Release and fold', body: 'At a stop codon the chain is released, and it begins to fold into its working shape. The mRNA can be read again by another ribosome.' }
      ],
      links: [{ kind: 'experiment', id: 'qpcr', label: 'Measure expression in the qPCR experiment →' }],
      readout: null
    },
    {
      id: 'enzyme', title: 'Enzyme–substrate', icon: '🔑', view: 'molecular', data: true,
      text: 'A substrate fits into an enzyme\u2019s active site, like a key in a lock. The enzyme holds it in the right position and lowers the energy needed for the reaction, then releases the products unchanged and ready to work again.',
      steps: [
        { t0: 0, t1: 0.3, title: 'Substrate approaches', body: 'The substrate drifts to the enzyme by diffusion. Only a molecule with the right shape and chemistry fits the active site.' },
        { t0: 0.3, t1: 0.6, title: 'Binding — the complex forms', body: 'The substrate binds and the enzyme closes around it (induced fit). Held in exactly the right position, the reaction that was slow on its own now happens quickly.' },
        { t0: 0.6, t1: 0.85, title: 'Reaction and release', body: 'The substrate is converted to product, which no longer fits well — so it is released. The enzyme is unchanged and free to take the next substrate.' },
        { t0: 0.85, t1: 1, title: 'The rate depends on [S]', body: 'More substrate means more occupied enzymes and a faster rate — until every enzyme is busy. Then the rate levels off at Vmax. At [S] = Km, the rate is exactly Vmax/2.' }
      ],
      links: [{ kind: 'instrument', id: 'enzyme', label: 'Run the Enzyme Kinetics instrument →' }, { kind: 'experiment', id: 'enzyme', label: 'Try the Enzyme Kinetics experiment →' }],
      readout: function (S, t) {
        var e = S.enzyme, rate = molMMRate(e.vmax, e.km, e.s);
        return '<p><strong>Model:</strong> Michaelis–Menten, v = Vmax·[S] ÷ (Km + [S]) — the Enzyme Kinetics values. ' +
          'Vmax = ' + e.vmax + ' µM/min · Km = ' + fmt(e.km, 1) + ' mM · [S] = ' + fmt(e.s, 1) + ' mM · ' +
          'rate v = <strong>' + fmt(rate, 2) + ' µM/min</strong> (' + fmt(rate / e.vmax * 100, 0) + '% of Vmax).</p>';
      }
    },
    {
      id: 'receptor', title: 'Drug–receptor interaction', icon: '🎯', view: 'molecular', data: true,
      text: 'A drug (ligand) binds a receptor the way a substrate binds an enzyme — by shape and chemistry — and the response grows with the fraction of receptors occupied. The dose–response curve is a Hill curve: response = Emax × [L] ÷ (EC50 + [L]) for a Hill coefficient of 1. EC50 is the dose giving half the maximum response; Emax is the ceiling. This is an educational schematic with defined model numbers, not data from a real drug.',
      steps: [
        { t0: 0, t1: 0.25, title: 'Ligand approaches the receptor', body: 'Ligand molecules diffuse to the cell surface, where the receptor sits in the membrane. Only a ligand with the right shape and chemistry fits the binding site — the same lock-and-key idea as enzyme–substrate binding.' },
        { t0: 0.25, t1: 0.5, title: 'Binding — occupancy rises with dose', body: 'Occupancy = [L] ÷ (Kd + [L]). At [L] = Kd half the receptors are occupied; at ten times Kd, about 91% are. Binding is reversible: ligands bind and fall off, and the occupied fraction at any moment depends only on the concentration around the receptor.' },
        { t0: 0.5, t1: 0.75, title: 'Response follows occupancy', body: 'The response follows the Hill curve. With EC50 = 10 nM and Emax = 100%, a 10 nM dose gives 50% of the maximum response, 30 nM gives 75%, and 90 nM gives 90%. Doubling the dose does not double the response — the curve flattens as receptors fill up.' },
        { t0: 0.75, t1: 1, title: 'Two kinds of antagonism', body: 'A competitive antagonist (30 nM, Ki = 10 nM) competes for the same site and shifts the curve right: EC50 moves 10 → 40 nM, but a high enough agonist dose still reaches 100%. A non-competitive antagonist lowers the ceiling instead: Emax falls to 50% and no agonist dose can overcome it. The two look different on the curve — a shift versus a squash.' }
      ],
      links: [{ kind: 'instrument', id: 'dissolution', label: 'Run the Dissolution Tester →' }, { kind: 'toolkit', id: 'dose-volume', label: 'Open the Dose ↔ volume calculator →' }],
      readout: function (S, t) {
        var d = molHillDose(t);
        var ag = molHillResponse(d, MOL_HILL.ec50, MOL_HILL.emax, MOL_HILL.n);
        var comp = molHillResponse(d, MOL_HILL.ec50 * (1 + MOL_HILL.antagNm / MOL_HILL.kiNm), MOL_HILL.emax, MOL_HILL.n);
        var nonc = molHillResponse(d, MOL_HILL.ec50, MOL_HILL.noncompEmax, MOL_HILL.n);
        return '<p><strong>Defined Hill model:</strong> EC50 = 10 nM · Emax = 100% · Hill coefficient n = 1. ' +
          'Dose now: <strong>' + fmt(d, 1) + ' nM</strong></p>' +
          '<table><tr><th>Curve</th><th>Response now</th><th>What changes</th></tr>' +
          '<tr><td>Agonist alone</td><td><strong>' + fmt(ag, 1) + '%</strong></td><td>—</td></tr>' +
          '<tr><td>+ competitive antagonist (30 nM, Ki 10 nM)</td><td><strong>' + fmt(comp, 1) + '%</strong></td><td>EC50 shifts 10 → 40 nM; Emax still 100%</td></tr>' +
          '<tr><td>+ non-competitive antagonist</td><td><strong>' + fmt(nonc, 1) + '%</strong></td><td>Emax falls to 50%; EC50 stays 10 nM</td></tr></table>' +
          '<p class="muted">Educational schematic with defined numbers — not measurements from a real drug or receptor.</p>';
      }
    },
    {
      id: 'folding', title: 'Protein folding', icon: '🌀', view: 'molecular', data: false,
      text: 'A protein\u2019s amino-acid chain folds into a precise three-dimensional shape — and the shape is the function. Local folds (alpha-helices and beta-sheets) form first, then the chain packs into its final form, driven mostly by burying water-fearing side chains inside. Misfolded proteins usually do not work, and the cell destroys them.',
      steps: [
        { t0: 0, t1: 0.25, title: 'Primary structure', body: 'The chain leaves the ribosome as a line of amino acids. Its sequence — set by the gene — already determines what shape it can fold into.' },
        { t0: 0.25, t1: 0.55, title: 'Secondary structure', body: 'Hydrogen bonds between backbone atoms coil parts of the chain into alpha-helices and fold others into beta-sheets.' },
        { t0: 0.55, t1: 0.85, title: 'Tertiary structure', body: 'The helices and sheets pack together. Water-fearing side chains cluster inside, away from water; water-loving ones stay on the surface.' },
        { t0: 0.85, t1: 1, title: 'The working protein', body: 'The folded shape creates the active site, the binding surface, or the structure the protein needs. Lose the shape — by heat or a mutation — and the function goes with it.' }
      ],
      links: [{ kind: 'experiment', id: 'bradford', label: 'Measure protein in the Bradford experiment →' }],
      readout: null
    },
    {
      id: 'crispr', title: 'CRISPR cut', icon: '✂️', view: 'molecular', data: false,
      text: 'A guide RNA leads the Cas9 protein to one matching DNA sequence, and Cas9 cuts both strands there. The cell repairs the cut — and that repair is what scientists use to disable, fix, or replace a gene. The guide, not the protein, decides where the cut happens.',
      steps: [
        { t0: 0, t1: 0.3, title: 'The guide finds its match', body: 'The guide RNA is designed to match one 20-base sequence in the genome. Cas9 carries it along the DNA until the guide base-pairs with its target.' },
        { t0: 0.3, t1: 0.6, title: 'Cas9 checks and cuts', body: 'Cas9 checks for the PAM sequence next to the target, then cuts both DNA strands a few bases away — a clean double-strand break.' },
        { t0: 0.6, t1: 1, title: 'The cell repairs the cut', body: 'The cell\u2019s repair machinery rejoins the ends — often with small errors that disable the gene — or, if a repair template is supplied, copies in a new sequence.' }
      ],
      links: [{ kind: 'instrument', id: 'dnaviewer', label: 'Check a target sequence in the DNA Viewer →' }],
      readout: null
    }
  ];
  function molById(id) {
    for (var i = 0; i < MOL.length; i++) if (MOL[i].id === id) return MOL[i];
    return null;
  }
  function molItemsForView(view) {
    if (view === 'data') return MOL.filter(function (m) { return m.data; });
    return MOL.filter(function (m) { return m.view === view; });
  }
  function molStepIndex(item, t) {
    for (var i = 0; i < item.steps.length; i++) {
      if (t >= item.steps[i].t0 && (t < item.steps[i].t1 || i === item.steps.length - 1)) return i;
    }
    return item.steps.length - 1;
  }

  var molState = { view: 'molecular', id: 'replication', playing: false, speed: 1, t: 0, raf: 0, lastTs: null, ctx: null, canvas: null, lastReadout: '' };
  var MOL_DURATION_MS = 14000;

  function renderMol() {
    var list = $('#mol-list');
    var stage = $('#mol-stage');
    if (!list || !stage) return;
    stopMolLoop();
    // View switcher (created once, kept above the card list).
    var switcher = document.getElementById('mol-view-switcher');
    if (!switcher) {
      switcher = document.createElement('div');
      switcher.id = 'mol-view-switcher';
      switcher.className = 'mol-views';
      switcher.setAttribute('role', 'tablist');
      switcher.setAttribute('aria-label', 'Molecular View scale');
      list.parentNode.insertBefore(switcher, list);
      var note = document.createElement('p');
      note.className = 'muted';
      note.textContent = 'Five scales of the same lab, from the bench to the numbers. Every animation is an educational schematic — a labelled diagram for learning, never an experimentally determined structure or real footage.';
      list.parentNode.insertBefore(note, list);
    }
    switcher.innerHTML = '';
    MOL_VIEWS.forEach(function (v) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn mol-view-btn' + (molState.view === v.id ? ' primary' : '');
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', molState.view === v.id ? 'true' : 'false');
      b.textContent = v.label;
      b.title = v.desc;
      b.addEventListener('click', function () { setMolView(v.id); });
      switcher.appendChild(b);
    });
    var desc = MOL_VIEWS.filter(function (v) { return v.id === molState.view; })[0];
    var descEl = document.getElementById('mol-view-desc');
    if (!descEl) {
      descEl = document.createElement('p');
      descEl.id = 'mol-view-desc'; descEl.className = 'muted';
      list.parentNode.insertBefore(descEl, list);
    }
    descEl.textContent = desc ? desc.desc : '';
    // Cards for the active view.
    list.innerHTML = '';
    var items = molItemsForView(molState.view);
    items.forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'card mol-card' + (molState.id === item.id ? ' mol-card-active' : '');
      card.innerHTML = '<h3>' + item.icon + ' ' + esc(item.title) + '</h3>' +
        '<p class="muted">' + esc(molViewLabel(item.view)) + (item.data ? ' · Data' : '') + '</p>' +
        '<p class="muted">Tap to watch the animation.</p>';
      card.style.cursor = 'pointer';
      card.addEventListener('click', function () { showMol(stage, item, 0); });
      list.appendChild(card);
    });
    var current = molById(molState.id);
    if (!current || molItemsForView(molState.view).indexOf(current) === -1) {
      current = items[0];
      if (current) molState.id = current.id;
    }
    if (current) showMol(stage, current, molState.t);
  }

  function setMolView(view) {
    molState.view = view;
    var items = molItemsForView(view);
    if (items.length) molState.id = items[0].id;
    molState.t = 0; molState.playing = false;
    renderMol();
  }

  /* Open Molecular View on one animation, from a lab or instrument.
   * If the user just ran the matching instrument, the animation starts
   * from that run's state (e.g. the titration volume they reached). */
  function openMol(id, view) {
    var item = molById(id);
    if (!item) return false;
    molState.view = view || (item.data && molState.view === 'data' ? 'data' : item.view);
    molState.id = id;
    molState.t = 0; molState.playing = false;
    var S = molSyncSnapshot();
    if (id === 'titration' && isFinite(S.titration.v)) molState.t = Math.max(0, Math.min(1, S.titration.v / 40));
    if (id === 'pcr' && isFinite(S.pcr.n)) molState.t = Math.max(0, Math.min(1, S.pcr.n / 30));
    if (window.Labora && window.Labora.show) window.Labora.show('learn');
    renderMol();
    var stage = $('#mol-stage');
    if (stage && stage.scrollIntoView) { try { stage.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* jsdom: scrolling is a nicety */ } }
    return true;
  }
  function openMolView(view) {
    if (MOL_VIEWS.some(function (v) { return v.id === view; })) {
      if (window.Labora && window.Labora.show) window.Labora.show('learn');
      setMolView(view);
      return true;
    }
    return false;
  }

  function stopMolLoop() {
    if (molState.raf) {
      if (window.cancelAnimationFrame) { try { window.cancelAnimationFrame(molState.raf); } catch (e) { /* already gone */ } }
      molState.raf = 0;
    }
    molState.lastTs = null;
  }

  function showMol(stage, item, startT) {
    stopMolLoop();
    molState.id = item.id;
    molState.t = (typeof startT === 'number') ? startT : 0;
    molState.playing = false;
    molState.lastReadout = '';
    var S = molSyncSnapshot();
    var viewLabel = molViewLabel(item.view);
    stage.innerHTML =
      '<h3>' + item.icon + ' ' + esc(item.title) + '</h3>' +
      '<p><span class="badge mol-schematic-badge">Educational schematic</span> <span class="muted">' + esc(viewLabel) + (item.data ? ' · Data' : '') + ' view — labelled diagram, not an experimentally determined structure.</span></p>' +
      '<canvas class="mol-canvas" width="560" height="300" role="img" aria-label="Animated schematic: ' + esc(item.title) + '"></canvas>' +
      '<div class="mol-fallback" style="display:none"></div>' +
      '<div class="row mol-controls" style="margin-top:10px">' +
        '<button type="button" class="btn primary mol-play">▶ Play</button>' +
        '<button type="button" class="btn mol-replay">↻ Replay</button>' +
        '<button type="button" class="btn mol-prev-step">← Previous step</button>' +
        '<button type="button" class="btn mol-next-step">Next step →</button>' +
        '<label style="display:inline-flex;align-items:center;gap:6px;margin:0">Speed <select class="mol-speed" style="width:auto">' +
          '<option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option><option value="2">2×</option>' +
        '</select></label>' +
      '</div>' +
      '<div style="margin-top:10px"><label>Progress <input type="range" class="mol-progress" min="0" max="1000" value="0" style="width:280px;max-width:100%"></label></div>' +
      '<div class="mol-step-now" style="margin-top:10px"></div>' +
      '<ol class="mol-steps"></ol>' +
      '<div class="mol-readout" style="margin-top:10px"></div>' +
      '<p>' + esc(item.text) + '</p>' +
      '<p class="muted">Simplified diagram for learning — not real footage, and not to scale. Numbers shown come from Labora\u2019s instrument models, or are labelled schematic counts.</p>' +
      '<div class="row mol-links" style="margin-top:10px"></div>';

    // Mark the active card.
    $all('.mol-card', $('#mol-list')).forEach(function (c, i) {
      var items = molItemsForView(molState.view);
      if (items[i]) c.classList.toggle('mol-card-active', items[i].id === item.id);
    });

    var canvas = $('.mol-canvas', stage);
    var fallback = $('.mol-fallback', stage);
    var ctx = null;
    try { ctx = canvas ? canvas.getContext('2d') : null; } catch (e) { ctx = null; }
    molState.canvas = canvas; molState.ctx = ctx;
    if (!ctx) {
      // No 2D canvas (e.g. jsdom, or a browser without canvas): show the
      // same labels and steps as text instead of failing silently.
      if (canvas) canvas.style.display = 'none';
      fallback.style.display = 'block';
      fallback.innerHTML = '<p><strong>Animated diagram unavailable in this browser — here is the same content as text.</strong></p>' +
        '<ul style="margin:4px 0;padding-left:20px">' + item.steps.map(function (s) { return '<li><strong>' + esc(s.title) + ':</strong> ' + esc(s.body) + '</li>'; }).join('') + '</ul>';
    }

    var playBtn = $('.mol-play', stage);
    var replayBtn = $('.mol-replay', stage);
    var prevBtn = $('.mol-prev-step', stage);
    var nextBtn = $('.mol-next-step', stage);
    var speedSel = $('.mol-speed', stage);
    var progress = $('.mol-progress', stage);
    var stepNow = $('.mol-step-now', stage);
    var stepsOl = $('.mol-steps', stage);
    var readoutEl = $('.mol-readout', stage);

    item.steps.forEach(function (s, i) {
      var li = document.createElement('li');
      li.style.cursor = 'pointer';
      li.innerHTML = '<strong>' + esc(s.title) + '</strong> — ' + esc(s.body);
      li.addEventListener('click', function () { molState.t = s.t0 + 0.001; molDraw(); });
      stepsOl.appendChild(li);
    });

    function paintPlayBtn() {
      playBtn.textContent = molState.t >= 1 ? '↻ Replay' : (molState.playing ? '⏸ Pause' : '▶ Play');
    }
    playBtn.addEventListener('click', function () {
      if (molState.t >= 1) molState.t = 0;
      molState.playing = !molState.playing;
      paintPlayBtn();
      if (molState.playing) molStartLoop();
    });
    replayBtn.addEventListener('click', function () {
      molState.t = 0; molState.playing = true;
      paintPlayBtn(); molStartLoop(); molDraw();
    });
    prevBtn.addEventListener('click', function () {
      var i = molStepIndex(item, molState.t);
      molState.t = i > 0 ? item.steps[i - 1].t0 + 0.001 : 0;
      molDraw();
    });
    nextBtn.addEventListener('click', function () {
      var i = molStepIndex(item, molState.t);
      molState.t = i < item.steps.length - 1 ? item.steps[i + 1].t0 + 0.001 : 1;
      if (molState.t >= 1) molState.playing = false;
      paintPlayBtn(); molDraw();
    });
    speedSel.addEventListener('change', function () {
      molState.speed = parseFloat(speedSel.value) || 1;
    });
    progress.addEventListener('input', function () {
      molState.t = parseInt(progress.value, 10) / 1000;
      if (molState.t >= 1) molState.playing = false;
      paintPlayBtn(); molDraw();
    });

    // Links to the relevant concept / lab / calculator.
    var linksEl = $('.mol-links', stage);
    (item.links || []).forEach(function (lk) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = lk.label;
      b.addEventListener('click', function () { molFollowLink(lk); });
      linksEl.appendChild(b);
    });

    function molDraw() { drawMolFrame(stage, item, S, stepNow, stepsOl, readoutEl, progress); }
    molState._draw = molDraw;
    molState._paintPlay = paintPlayBtn;
    paintPlayBtn();
    molDraw();
  }

  function molFollowLink(lk) {
    if (lk.kind === 'instrument' && window.LaboraInstruments && window.LaboraInstruments.open) {
      if (window.Labora && window.Labora.show) window.Labora.show('lab');
      window.LaboraInstruments.open(lk.id);
    } else if (lk.kind === 'experiment' && window.LaboraExperiments && window.LaboraExperiments.open) {
      if (window.Labora && window.Labora.show) window.Labora.show('experiments');
      window.LaboraExperiments.open(lk.id);
    } else if (lk.kind === 'toolkit') {
      if (window.Labora && window.Labora.show) window.Labora.show('learn');
      var tk = document.getElementById('toolkit');
      if (tk && tk.scrollIntoView) { try { tk.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* nicety */ } }
      if (window.Labora && window.Labora.toast) window.Labora.toast('Calculator is in the Scientific Toolkit below.');
    }
  }

  function molStartLoop() {
    stopMolLoop();
    if (!window.requestAnimationFrame) return; // no rAF (jsdom): static frame only
    molState.lastTs = null;
    function tick(ts) {
      if (!molState.playing) { molState.raf = 0; return; }
      var now = (typeof ts === 'number') ? ts : 0;
      var dt = molState.lastTs == null ? 16 : Math.max(0, now - molState.lastTs);
      molState.lastTs = now;
      molState.t += (dt / 1000) * molState.speed / (MOL_DURATION_MS / 1000);
      if (molState.t >= 1) { molState.t = 1; molState.playing = false; if (molState._paintPlay) molState._paintPlay(); }
      if (molState._draw) molState._draw();
      if (molState.playing) molState.raf = window.requestAnimationFrame(tick);
      else molState.raf = 0;
    }
    molState.raf = window.requestAnimationFrame(tick);
  }

  function drawMolFrame(stage, item, S, stepNow, stepsOl, readoutEl, progress) {
    var t = molState.t;
    var ctx = molState.ctx;
    if (ctx && molState.canvas) {
      var W = 560, H = 300;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#0B141A'; ctx.fillRect(0, 0, W, H);
      var fn = MOL_DRAW[item.id];
      if (fn) { try { fn(ctx, t, S, W, H); } catch (e) { cvText(ctx, 12, 30, 'Diagram could not be drawn: ' + (e && e.message ? e.message : String(e)), '#F3B96B', 13); } }
    }
    if (progress) progress.value = String(Math.round(t * 1000));
    var si = molStepIndex(item, t);
    var s = item.steps[si];
    if (stepNow) stepNow.innerHTML = '<p><strong>Step ' + (si + 1) + ' of ' + item.steps.length + ': ' + esc(s.title) + '</strong></p><p>' + esc(s.body) + '</p>';
    if (stepsOl) {
      $all('li', stepsOl).forEach(function (li, i) { li.classList.toggle('mol-step-current', i === si); });
    }
    if (readoutEl) {
      var html = '';
      if (typeof item.readout === 'function') {
        try { html = item.readout(S, t) || ''; } catch (e) { html = ''; }
      }
      if (html !== molState.lastReadout) { readoutEl.innerHTML = html; molState.lastReadout = html; }
    }
  }

  /* ---- Canvas helpers ---- */
  function cvText(ctx, x, y, s, color, size, align) {
    ctx.fillStyle = color || '#F5F7FA';
    ctx.font = '600 ' + (size || 13) + 'px Inter, sans-serif';
    ctx.textAlign = align || 'left';
    ctx.fillText(s, x, y);
  }
  function cvDot(ctx, x, y, r, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  function cvBox(ctx, x, y, w, h, fill, stroke) {
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, h);
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h); }
  }
  function cvLine(ctx, x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color; ctx.lineWidth = width || 2;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function cvStrand(ctx, y, color, phase) {
    // A wavy DNA strand across the canvas.
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath();
    for (var x = 0; x <= 560; x += 8) {
      var yy = y + Math.sin((x / 560) * Math.PI * 4 + phase) * 10;
      if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  function cvBasePair(ctx, x, yTop, yBot, label, paired) {
    cvDot(ctx, x, yTop, 7, '#46E8B1');
    cvDot(ctx, x, yBot, 7, '#A28AFF');
    if (paired) {
      cvLine(ctx, x, yTop + 8, x, yBot - 8, '#F3B96B', 2);
      cvText(ctx, x, (yTop + yBot) / 2 + 4, label, '#F3B96B', 10, 'center');
    }
  }

  /* ---- One drawing per animation. All positions are functions of t
   * (0..1) and the synced model snapshot S — no invented numbers. ---- */
  var MOL_DRAW = {
    gel: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'Agarose gel  —  DNA moves toward +', '#F5F7FA', 14);
      cvText(ctx, 14, 42, '− wells (top)', '#94A3B8', 12);
      cvText(ctx, 470, 42, '+ (bottom)', '#94A3B8', 12);
      cvBox(ctx, 40, 52, 480, 210, '#12283a', '#30434C');
      for (var l = 0; l < 4; l++) cvLine(ctx, 120 + l * 110, 52, 120 + l * 110, 262, '#30434C', 1);
      cvBox(ctx, 40, 52, 480, 16, '#0B141A', '#30434C');
      var frags = S.gelFrags.slice(0, 8);
      frags.forEach(function (bp, i) {
        var finalY = 70 + molGelDistance(bp) * 1.8;
        var y = 60 + (finalY - 60) * t;
        var x = 120 + (i % 4) * 110;
        cvBox(ctx, x - 28, y, 56, 7, '#46E8B1', null);
        cvText(ctx, x + 32, y + 6, bp + ' bp', '#F5F7FA', 11);
      });
      cvText(ctx, 14, 288, 'Small fragments travel furthest — size from the ladder, not brightness.', '#94A3B8', 12);
    },
    titration: function (ctx, t, S, W, H) {
      var v = t * 40, ph = molTitrPH(v, 25.0, 0.1, 0.1);
      var pink = ph > 8.2;
      cvText(ctx, 14, 22, 'HCl + NaOH  →  H₂O  (H⁺ + OH⁻ → H₂O)', '#F5F7FA', 14);
      // Burette
      cvBox(ctx, 90, 50, 34, 150, 'rgba(255,255,255,0.06)', '#94A3B8');
      var fillH = 150 * (1 - v / 40);
      cvBox(ctx, 92, 50 + (150 - fillH), 30, fillH, '#38bdf8', null);
      cvText(ctx, 70, 220, 'Burette: 0.1 M NaOH', '#94A3B8', 12);
      cvText(ctx, 70, 238, 'added: ' + v.toFixed(1) + ' mL', '#F5F7FA', 12);
      // Flask
      ctx.fillStyle = pink ? 'rgba(226,109,122,0.85)' : 'rgba(223,233,245,0.85)';
      ctx.beginPath(); ctx.moveTo(330, 120); ctx.lineTo(360, 210); ctx.lineTo(470, 210); ctx.lineTo(500, 120); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#94A3B8'; ctx.lineWidth = 2; ctx.stroke();
      cvText(ctx, 330, 240, pink ? 'PINK — phenolphthalein, pH ' + ph.toFixed(2) : 'Colourless — pH ' + ph.toFixed(2), pink ? '#e26d7a' : '#F5F7FA', 13);
      // H+ (gold) shrinking, OH- (blue) growing
      var nH = Math.max(0, Math.round(12 * (1 - v / 25)));
      var nOH = Math.max(0, Math.round(12 * (v - 25) / 15));
      var i;
      for (i = 0; i < nH; i++) cvDot(ctx, 350 + (i % 6) * 20, 140 + Math.floor(i / 6) * 22, 6, '#F3B96B');
      for (i = 0; i < nOH; i++) cvDot(ctx, 350 + (i % 6) * 20, 140 + Math.floor(i / 6) * 22, 6, '#38bdf8');
      cvText(ctx, 14, 288, 'Equivalence at 25.0 mL, pH 7.0  ·  gold = H⁺ remaining, blue = OH⁻ in excess.', '#94A3B8', 12);
    },
    chromatography: function (ctx, t, S, W, H) {
      var front = 40 + t * 190;
      var rfA = S.chrom.front > 0 ? S.chrom.spot / S.chrom.front : 0.53;
      var spotA = 40 + rfA * 190 * t;
      var spotB = 40 + rfA * 0.55 * 190 * t;
      cvText(ctx, 14, 22, 'Chromatography plate — solvent climbs, compounds separate', '#F5F7FA', 14);
      cvBox(ctx, 180, 40, 200, 220, '#f7f2df', '#30434C');
      cvLine(ctx, 180, 230, 380, 230, '#8a6d3b', 2);
      cvText(ctx, 390, 234, 'origin', '#94A3B8', 11);
      cvLine(ctx, 180, front, 380, front, '#38bdf8', 2);
      cvText(ctx, 390, front + 4, 'solvent front', '#38bdf8', 11);
      cvDot(ctx, 250, spotA, 9, '#46E8B1');
      cvText(ctx, 258, spotA + 4, 'weakly retained (Rf ' + rfA.toFixed(2) + ')', '#F5F7FA', 11);
      cvDot(ctx, 320, spotB, 9, '#e26d7a');
      cvText(ctx, 200, spotB + 22, 'strongly retained — lower Rf (schematic)', '#F5F7FA', 11);
      cvText(ctx, 14, 288, 'Rf = spot ÷ front. Compare Rf only on the same system.', '#94A3B8', 12);
    },
    diffusion: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'Diffusion — random movement, down the gradient', '#F5F7FA', 14);
      cvBox(ctx, 40, 50, 480, 190, '#12283a', '#30434C');
      cvLine(ctx, 280, 50, 280, 240, '#30434C', 2);
      cvText(ctx, 60, 70, 'high concentration', '#94A3B8', 12);
      cvText(ctx, 330, 70, 'low concentration', '#94A3B8', 12);
      // Deterministic pseudo-random positions from index (no Math.random:
      // the same t must always draw the same frame).
      var i, x, y;
      for (i = 0; i < 40; i++) {
        var seed = (i * 2654435761) % 1000 / 1000;
        var spread = t * 220;
        x = 70 + seed * 180 + spread * (0.3 + 0.7 * ((i * 37) % 10) / 10);
        if (x > 500) x = 500 - ((x - 500) % 60);
        y = 90 + ((i * 53) % 130);
        cvDot(ctx, x, y, 5, i % 3 === 0 ? '#A28AFF' : '#46E8B1');
      }
      cvText(ctx, 14, 288, 'Net movement stops at equilibrium — random movement never does.', '#94A3B8', 12);
    },
    spectro: function (ctx, t, S, W, H) {
      var lam = S.spectro.lambda || 260;
      var a = molAbsorbanceAt(molDnaAnchors(S.spectro.a260 || 0.75), lam);
      var transmitted = Math.pow(10, -a);
      cvText(ctx, 14, 22, 'Spectrophotometer — light in, less light out (' + lam + ' nm)', '#F5F7FA', 14);
      cvText(ctx, 14, 60, 'light source', '#94A3B8', 12);
      var beamY = 130;
      // Incoming beam (bright), cuvette, outgoing beam (dimmer by A).
      ctx.strokeStyle = '#F3B96B'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(40, beamY); ctx.lineTo(230, beamY); ctx.stroke();
      cvBox(ctx, 230, 80, 90, 110, 'rgba(243,185,107,0.25)', '#94A3B8');
      cvText(ctx, 240, 140, 'cuvette', '#F5F7FA', 12);
      cvText(ctx, 240, 160, 'DNA sample', '#94A3B8', 11);
      // Photons absorbed inside the cuvette, appearing with t.
      var absorbed = Math.round(8 * t);
      for (var i = 0; i < absorbed; i++) cvDot(ctx, 245 + (i % 4) * 18, 100 + Math.floor(i / 4) * 18, 4, '#e26d7a');
      ctx.strokeStyle = 'rgba(243,185,107,' + Math.max(0.15, transmitted).toFixed(2) + ')'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(320, beamY); ctx.lineTo(500, beamY); ctx.stroke();
      cvText(ctx, 400, 60, 'detector', '#94A3B8', 12);
      cvText(ctx, 400, 170, 'A = ' + a.toFixed(2), '#F5F7FA', 14);
      cvText(ctx, 14, 288, 'A = ε·c·l — absorbance grows in proportion to concentration.', '#94A3B8', 12);
    },
    pcr: function (ctx, t, S, W, H) {
      var n = Math.floor(t * 30);
      var copies = S.pcr.n0 * Math.pow(1 + S.pcr.eff, n);
      var phase = t < 0.25 ? 0 : t < 0.5 ? 1 : t < 0.8 ? 2 : 3;
      var phases = ['Denature — 95 °C', 'Anneal — ~58 °C', 'Extend — 72 °C', 'Cycle complete'];
      var temps = [95, 58, 72, 72];
      cvText(ctx, 14, 22, 'PCR — cycle ' + n + ' of 30: ' + phases[phase], '#F5F7FA', 14);
      // Temperature bar.
      cvBox(ctx, 40, 50, 480, 26, '#12283a', '#30434C');
      var tempW = 480 * (temps[phase] / 100);
      cvBox(ctx, 40, 50, tempW, 26, phase === 0 ? '#e26d7a' : phase === 1 ? '#38bdf8' : '#46E8B1', null);
      cvText(ctx, 46, 68, temps[phase] + ' °C', '#0B141A', 13);
      // Doubling DNA: draw up to 16 helix ticks, count = 2^n capped.
      var shown = Math.min(16, Math.pow(2, Math.min(n, 4)));
      for (var i = 0; i < shown; i++) {
        var x = 60 + (i % 8) * 58, y = 110 + Math.floor(i / 8) * 60;
        cvStrand(ctx, y, '#46E8B1', i);
        cvStrand(ctx, y + 18, '#A28AFF', i + 1);
      }
      cvText(ctx, 14, 250, 'Copies ≈ ' + Math.round(copies).toLocaleString() + '  (N₀·(1+E)ⁿ)', '#F5F7FA', 14);
      cvText(ctx, 14, 288, 'One cycle doubles the target — 30 cycles ≈ a billion copies.', '#94A3B8', 12);
    },
    microscopy: function (ctx, t, S, W, H) {
      var obj = t < 0.25 ? 4 : t < 0.55 ? 10 : t < 0.8 ? 40 : 100;
      var mag = obj * 10;
      var scale = obj / 40;
      cvText(ctx, 14, 22, 'Microscope — ' + esc(S.micro.specimen || 'Cheek cells (human)') + ' at ' + obj + '× objective (' + mag + '× total)', '#F5F7FA', 14);
      ctx.save();
      ctx.beginPath(); ctx.arc(280, 165, 105, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#f7f2df'; ctx.fillRect(175, 60, 210, 210);
      // Three cheek cells, scaled by objective.
      var cells = [[250, 140], [310, 180], [245, 195]];
      cells.forEach(function (c, i) {
        var r = 34 * scale + 10;
        ctx.fillStyle = '#f3d9a4'; ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#7b2fbe'; ctx.beginPath(); ctx.arc(c[0], c[1], Math.max(4, r * 0.3), 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
      ctx.strokeStyle = '#30434C'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(280, 165, 105, 0, Math.PI * 2); ctx.stroke();
      cvText(ctx, 400, 120, 'nucleus', '#7b2fbe', 12);
      cvLine(ctx, 396, 122, 330, 160, '#7b2fbe', 1);
      cvText(ctx, 400, 200, 'cytoplasm', '#8a6d3b', 12);
      cvText(ctx, 14, 288, 'Field of view ≈ ' + Math.round(molFieldOfViewUm(mag)) + ' µm across — higher power, smaller field.', '#94A3B8', 12);
    },
    mitosis: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'Mitosis — one cell becomes two identical cells', '#F5F7FA', 14);
      var split = Math.max(0, (t - 0.55) / 0.45);
      var cx = 280, cy = 160;
      ctx.strokeStyle = '#94A3B8'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx - split * 70, cy, 70, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + split * 70, cy, 70, 0, Math.PI * 2); ctx.stroke();
      // Chromosomes: paired until t=0.55, then pulled apart.
      for (var i = 0; i < 4; i++) {
        var y = 110 + i * 34;
        var x1 = cx - 30 + split * -60, x2 = cx + 30 + split * 60;
        if (t < 0.55) {
          cvLine(ctx, cx - 14, y, cx + 14, y, '#A28AFF', 6);
          cvDot(ctx, cx, y, 5, '#F3B96B');
        } else {
          cvLine(ctx, x1 - 12, y, x1 + 12, y, '#A28AFF', 6);
          cvLine(ctx, x2 - 12, y, x2 + 12, y, '#46E8B1', 6);
        }
      }
      cvText(ctx, 14, 288, t < 0.55 ? 'Chromosomes copy, then line up across the middle.' : 'Sister chromatids are pulled to opposite ends.', '#94A3B8', 12);
    },
    membrane: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'Membrane transport — channels, carriers and pumps', '#F5F7FA', 14);
      cvBox(ctx, 40, 90, 480, 26, '#f3d9a4', '#8a6d3b');
      cvBox(ctx, 40, 116, 480, 26, '#e8c88a', '#8a6d3b');
      cvText(ctx, 40, 80, 'outside the cell', '#94A3B8', 12);
      cvText(ctx, 40, 165, 'inside the cell (cytoplasm)', '#94A3B8', 12);
      // Channel (left): particle passes through with t. Carrier (middle):
      // binds, flips, releases. Pump (right): moves against the gradient.
      cvBox(ctx, 120, 86, 30, 60, '#38bdf8', '#30434C');
      var py = 60 + t * 100;
      cvDot(ctx, 135, py, 7, '#46E8B1');
      cvText(ctx, 105, 170, 'channel', '#F5F7FA', 11);
      cvBox(ctx, 260, 86, 34, 60, '#A28AFF', '#30434C');
      var cy2 = t < 0.5 ? 60 + t * 2 * 40 : 100 + (t - 0.5) * 2 * 40;
      cvDot(ctx, 277, cy2, 7, '#F3B96B');
      cvText(ctx, 250, 170, 'carrier', '#F5F7FA', 11);
      cvBox(ctx, 400, 86, 34, 60, '#e26d7a', '#30434C');
      cvDot(ctx, 417, 160 - t * 100, 7, '#F5F7FA');
      cvText(ctx, 395, 170, 'pump (ATP)', '#F5F7FA', 11);
      cvText(ctx, 14, 288, 'Channels and carriers work down the gradient; pumps spend energy to go up it.', '#94A3B8', 12);
    },
    'gene-expression': function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'Gene expression — DNA → mRNA → protein', '#F5F7FA', 14);
      cvStrand(ctx, 80, '#46E8B1', 0);
      cvStrand(ctx, 98, '#A28AFF', 1);
      cvText(ctx, 14, 60, 'DNA gene', '#94A3B8', 12);
      var mrnaLen = 60 + t * 300;
      cvLine(ctx, 80, 150, 80 + mrnaLen, 150, '#F3B96B', 4);
      cvText(ctx, 14, 140, 'mRNA being copied', '#94A3B8', 12);
      // Ribosome moves along the mRNA as the protein chain grows.
      var rx = 80 + Math.min(1, Math.max(0, (t - 0.5) * 2)) * 300;
      cvBox(ctx, rx - 25, 190, 50, 34, '#38bdf8', '#30434C');
      cvText(ctx, rx - 25, 240, 'ribosome', '#F5F7FA', 11);
      var chain = Math.floor(Math.max(0, (t - 0.5) * 2) * 8);
      for (var i = 0; i < chain; i++) cvDot(ctx, 90 + i * 16, 270, 6, i % 2 ? '#46E8B1' : '#A28AFF');
      cvText(ctx, 14, 288, 'Transcription copies the gene; translation builds the protein.', '#94A3B8', 12);
    },
    replication: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'DNA replication — one helix becomes two', '#F5F7FA', 14);
      var forkX = 80 + t * 380;
      cvStrand(ctx, 90, '#46E8B1', 0);
      cvStrand(ctx, 108, '#A28AFF', 1);
      cvText(ctx, 14, 70, 'parent helix', '#94A3B8', 12);
      // Fork: new strands appear behind the fork position.
      cvLine(ctx, forkX, 150, forkX, 210, '#F3B96B', 3);
      cvText(ctx, forkX - 30, 140, 'fork', '#F3B96B', 12);
      cvStrand(ctx, 175, '#46E8B1', 2);
      cvStrand(ctx, 193, '#F3B96B', 3);
      cvText(ctx, 14, 230, 'new strand (leading)', '#94A3B8', 12);
      cvStrand(ctx, 235, '#A28AFF', 4);
      cvStrand(ctx, 253, '#46E8B1', 5);
      cvText(ctx, 14, 288, 'Each daughter helix: one old strand + one new strand.', '#94A3B8', 12);
    },
    basepairing: function (ctx, t, S, W, H) {
      var seq = ['A', 'T', 'G', 'C', 'G', 'T', 'A', 'C'];
      var comp = { A: 'T', T: 'A', G: 'C', C: 'G' };
      var bonds = { A: 2, T: 2, G: 3, C: 3 };
      cvText(ctx, 14, 22, 'DNA base pairing — A–T (2 bonds), G–C (3 bonds)', '#F5F7FA', 14);
      cvStrand(ctx, 90, '#46E8B1', 0);
      cvStrand(ctx, 210, '#A28AFF', 1);
      cvText(ctx, 14, 70, "5′ → 3′ strand", '#94A3B8', 12);
      cvText(ctx, 14, 200, "3′ → 5′ strand", '#94A3B8', 12);
      for (var i = 0; i < 8; i++) {
        var x = 80 + i * 52;
        var paired = t * 8 > i;
        cvText(ctx, x - 6, 120, seq[i], '#46E8B1', 16);
        cvText(ctx, x - 6, 190, comp[seq[i]], '#A28AFF', 16);
        if (paired) {
          cvLine(ctx, x, 128, x, 172, '#F3B96B', 2);
          cvText(ctx, x - 4, 158, String(bonds[seq[i]]), '#F3B96B', 11);
        }
      }
      cvText(ctx, 14, 288, 'Pairing is exact — either strand carries the full information.', '#94A3B8', 12);
    },
    transcription: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'Transcription — DNA copied into mRNA', '#F5F7FA', 14);
      cvStrand(ctx, 90, '#46E8B1', 0);
      cvStrand(ctx, 108, '#A28AFF', 1);
      cvText(ctx, 14, 70, 'DNA template', '#94A3B8', 12);
      var polX = 80 + t * 380;
      cvBox(ctx, polX - 22, 120, 44, 34, '#F3B96B', '#30434C');
      cvText(ctx, polX - 22, 170, 'RNA pol.', '#F5F7FA', 11);
      var rnaLen = t * 300;
      cvLine(ctx, 80, 200, 80 + rnaLen, 200, '#F3B96B', 4);
      cvText(ctx, 14, 230, 'mRNA (U instead of T)', '#94A3B8', 12);
      cvText(ctx, 14, 288, 'RNA polymerase reads the template and builds the mRNA.', '#94A3B8', 12);
    },
    translation: function (ctx, t, S, W, H) {
      var codons = ['AUG', 'GCU', 'CGA', 'UAC', 'GGA'];
      cvText(ctx, 14, 22, 'Translation — mRNA read in codons, amino acids linked', '#F5F7FA', 14);
      cvLine(ctx, 60, 100, 500, 100, '#F3B96B', 4);
      var upto = Math.floor(t * 5);
      codons.forEach(function (c, i) {
        var x = 80 + i * 88;
        cvText(ctx, x, 90, c, i < upto ? '#46E8B1' : '#94A3B8', 13);
        if (i < upto) cvDot(ctx, x + 14, 140 + i * 8, 8, i % 2 ? '#A28AFF' : '#46E8B1');
      });
      cvBox(ctx, 60 + upto * 40, 120, 60, 40, '#38bdf8', '#30434C');
      cvText(ctx, 66 + upto * 40, 145, 'ribosome', '#F5F7FA', 11);
      cvText(ctx, 14, 250, 'Chain so far: ' + upto + ' amino acids linked.', '#F5F7FA', 13);
      cvText(ctx, 14, 288, 'Each codon is matched by a tRNA carrying its amino acid.', '#94A3B8', 12);
    },
    enzyme: function (ctx, t, S, W, H) {
      var e = S.enzyme, rate = molMMRate(e.vmax, e.km, e.s);
      cvText(ctx, 14, 22, 'Enzyme–substrate — bind, react, release', '#F5F7FA', 14);
      // Enzyme blob with active-site pocket.
      ctx.fillStyle = '#A28AFF'; ctx.beginPath(); ctx.arc(280, 150, 70, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0B141A'; ctx.beginPath(); ctx.arc(280, 105, 26, 0, Math.PI * 2); ctx.fill();
      cvText(ctx, 250, 155, 'enzyme', '#0B141A', 13);
      // Substrate travels in, binds, leaves as two products.
      var sx, sy;
      if (t < 0.3) { sx = 90 + (t / 0.3) * 170; sy = 105; }
      else if (t < 0.6) { sx = 260; sy = 105; }
      else { sx = 300; sy = 105; }
      if (t < 0.6) {
        cvDot(ctx, sx, sy, 12, '#F3B96B');
        cvText(ctx, sx - 24, sy + 30, 'substrate', '#F5F7FA', 11);
      } else {
        cvDot(ctx, sx - 16, sy - 8, 9, '#46E8B1');
        cvDot(ctx, sx + 16, sy + 8, 9, '#46E8B1');
        cvText(ctx, sx - 20, sy + 34, 'products', '#F5F7FA', 11);
      }
      cvText(ctx, 14, 250, 'Rate v = ' + rate.toFixed(2) + ' µM/min — ' + Math.round(rate / e.vmax * 100) + '% of Vmax (' + e.vmax + ' µM/min, Km ' + e.km.toFixed(1) + ' mM, [S] ' + e.s.toFixed(1) + ' mM).', '#F5F7FA', 13);
      cvText(ctx, 14, 288, 'The enzyme is unchanged — ready for the next substrate.', '#94A3B8', 12);
    },
    receptor: function (ctx, t, S, W, H) {
      var d = molHillDose(t);
      var occ = d / (10 + d);
      var bound = Math.round(occ * 6);
      cvText(ctx, 14, 22, 'Drug–receptor interaction — binding (left) and dose–response (right)', '#F5F7FA', 14);
      // Membrane + receptor (left half): a Y-shaped binding pocket.
      cvBox(ctx, 20, 150, 240, 16, '#A28AFF', '#30434C');
      cvText(ctx, 24, 144, 'cell membrane', '#94A3B8', 11);
      cvLine(ctx, 140, 166, 110, 96, '#46E8B1', 5);
      cvLine(ctx, 140, 166, 170, 96, '#46E8B1', 5);
      cvLine(ctx, 140, 166, 140, 96, '#46E8B1', 3);
      cvText(ctx, 100, 210, 'receptor', '#F5F7FA', 12);
      // Ligands: bound ones (gold) cluster at the pocket, free ones
      // (violet) float above — counts from the defined occupancy.
      var i;
      for (i = 0; i < 6; i++) {
        if (i < bound) cvDot(ctx, 122 + i * 7, 100, 6, '#F3B96B');
        else cvDot(ctx, 48 + i * 34, 58 + (i % 2) * 22, 6, '#A28AFF');
      }
      cvText(ctx, 24, 250, 'Occupancy ≈ ' + Math.round(occ * 100) + '% at ' + d.toFixed(1) + ' nM', '#F5F7FA', 12);
      cvText(ctx, 24, 270, 'gold = bound ligand · violet = free ligand (schematic counts)', '#94A3B8', 11);
      // Dose–response curves (right half): log dose −1..3 → x 300..540,
      // response 0..100% → y 230..60.
      function cx(logD) { return 300 + (logD + 1) / 4 * 240; }
      function cy(resp) { return 230 - resp / 100 * 170; }
      cvText(ctx, 300, 42, 'Dose–response (log scale)', '#F5F7FA', 12);
      cvLine(ctx, 300, 230, 540, 230, '#94A3B8', 1);
      cvLine(ctx, 300, 60, 300, 230, '#94A3B8', 1);
      cvText(ctx, 300, 248, '0.1 nM', '#94A3B8', 10);
      cvText(ctx, 520, 248, '1000 nM', '#94A3B8', 10);
      cvText(ctx, 300, 54, '100%', '#94A3B8', 10);
      var curves = [
        { fn: function (dd) { return molHillResponse(dd, 10, 100, 1); }, color: '#46E8B1' },
        { fn: function (dd) { return molHillResponse(dd, 40, 100, 1); }, color: '#F3B96B' },
        { fn: function (dd) { return molHillResponse(dd, 10, 50, 1); }, color: '#A28AFF' }
      ];
      curves.forEach(function (c) {
        ctx.strokeStyle = c.color; ctx.lineWidth = 2; ctx.beginPath();
        for (var k = 0; k <= 40; k++) {
          var logD = -1 + 4 * k / 40, dd = Math.pow(10, logD);
          var px = cx(logD), py = cy(c.fn(dd));
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      });
      // Marker at the current dose.
      var mx = cx(Math.log10(d));
      cvLine(ctx, mx, 60, mx, 230, '#F5F7FA', 1);
      cvDot(ctx, mx, cy(molHillResponse(d, 10, 100, 1)), 5, '#46E8B1');
      cvDot(ctx, mx, cy(molHillResponse(d, 40, 100, 1)), 5, '#F3B96B');
      cvDot(ctx, mx, cy(molHillResponse(d, 10, 50, 1)), 5, '#A28AFF');
      cvText(ctx, 300, 288, 'mint = agonist · gold = + competitive antagonist · violet = + non-competitive', '#94A3B8', 11);
    },
    folding: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'Protein folding — chain → helices → folded protein', '#F5F7FA', 14);
      // Beads along a path that tightens from a line into a coil as t grows.
      var i, x, y;
      for (i = 0; i < 18; i++) {
        var f = i / 17;
        var lineX = 60 + f * 440, lineY = 120;
        var coilX = 280 + Math.cos(f * Math.PI * 4) * (60 - 40 * t);
        var coilY = 150 + Math.sin(f * Math.PI * 4) * (50 - 30 * t);
        x = lineX + (coilX - lineX) * t;
        y = lineY + (coilY - lineY) * t;
        cvDot(ctx, x, y, 7, i % 3 === 0 ? '#46E8B1' : i % 3 === 1 ? '#A28AFF' : '#F3B96B');
        if (i > 0) {
          // Link to the previous bead (recomputed the same way).
          var pf = (i - 1) / 17;
          var plx = 60 + pf * 440, ply = 120;
          var pcx = 280 + Math.cos(pf * Math.PI * 4) * (60 - 40 * t);
          var pcy = 150 + Math.sin(pf * Math.PI * 4) * (50 - 30 * t);
          cvLine(ctx, plx + (pcx - plx) * t, ply + (pcy - ply) * t, x, y, '#30434C', 2);
        }
      }
      cvText(ctx, 14, 250, t < 0.25 ? 'Primary structure — a line of amino acids.' : t < 0.55 ? 'Secondary structure — helices and sheets form.' : t < 0.85 ? 'Tertiary structure — the chain packs together.' : 'Folded protein — shape is function.', '#F5F7FA', 13);
      cvText(ctx, 14, 288, 'Water-fearing side chains bury themselves inside; water-loving ones stay out.', '#94A3B8', 12);
    },
    crispr: function (ctx, t, S, W, H) {
      cvText(ctx, 14, 22, 'CRISPR — guide RNA leads Cas9 to one sequence, then cuts', '#F5F7FA', 14);
      cvStrand(ctx, 100, '#46E8B1', 0);
      cvStrand(ctx, 118, '#A28AFF', 1);
      cvText(ctx, 14, 80, 'target DNA', '#94A3B8', 12);
      var casX = 80 + Math.min(1, t * 2) * 260;
      cvBox(ctx, casX - 30, 130, 60, 44, '#e26d7a', '#30434C');
      cvText(ctx, casX - 18, 156, 'Cas9', '#F5F7FA', 13);
      cvText(ctx, casX - 30, 190, 'guide RNA', '#F3B96B', 11);
      if (t > 0.6) {
        cvLine(ctx, 340, 90, 340, 130, '#F3B96B', 3);
        cvText(ctx, 350, 110, 'cut — both strands', '#F3B96B', 12);
        cvText(ctx, 14, 250, 'The cell repairs the break — that repair is what edits the gene.', '#F5F7FA', 13);
      } else {
        cvText(ctx, 14, 250, 'Cas9 scans the DNA until the guide matches its target.', '#F5F7FA', 13);
      }
      cvText(ctx, 14, 288, 'The guide decides where the cut happens — not the protein.', '#94A3B8', 12);
    }
  };
  /* ============================================================
   * 5. QUIZ — 8 questions, one at a time, feedback, +10 XP
   * ============================================================ */
  var QUIZ = [
    {
      q: 'In qPCR, Sample A has a Ct of 19.4 and Sample B has a Ct of 28.7 for the same gene. Which sample started with more template?',
      options: ['Sample A', 'Sample B', 'They started with the same amount', 'Ct cannot tell you that'],
      correct: 0,
      why: 'Ct is the cycle where fluorescence crosses the threshold. Sample A crossed the threshold about 9 cycles earlier, so it started with much more template — roughly 2⁹ (≈500×) more, assuming ~100% efficiency.'
    },
    {
      q: 'Your ΔΔCt is −2.0. What is the fold change, and what does it mean?',
      options: ['0.25× — the gene is downregulated 4-fold', '4× — the gene is upregulated 4-fold', '2× — the gene is upregulated 2-fold', '−2× — the gene is switched off'],
      correct: 1,
      why: 'Fold change = 2^(−ΔΔCt) = 2^(−(−2.0)) = 2² = 4. A negative ΔΔCt means the treated sample needed fewer cycles, so the gene is upregulated — 4× more expression than the control.'
    },
    {
      q: 'A melt curve shows one sharp peak at 82 °C for your product, plus a small extra peak at 74 °C. What is the extra peak most likely to be?',
      options: ['Primer-dimer', 'Genomic DNA contamination', 'The reference gene', 'A second copy of the target gene'],
      correct: 0,
      why: 'Primer-dimers are short, so they melt at a lower temperature than the real product — a small extra peak below the main peak is the classic sign. Genomic DNA would usually give a peak at the product temperature, not a lower one.'
    },
    {
      q: 'What is the key difference between SYBR Green and TaqMan qPCR?',
      options: [
        'SYBR Green binds any double-stranded DNA; TaqMan uses a sequence-specific probe',
        'TaqMan binds any double-stranded DNA; SYBR Green uses a sequence-specific probe',
        'SYBR Green needs no primers; TaqMan needs two pairs of primers',
        'TaqMan only works for RNA; SYBR Green only works for DNA'
      ],
      correct: 0,
      why: 'SYBR Green dye lights up whenever it binds double-stranded DNA — including primer-dimers — so a melt curve is needed to check specificity. A TaqMan probe only fluoresces when it binds its exact target sequence, so it is more specific.'
    },
    {
      q: 'A standard curve has a slope of −3.32. What is the PCR efficiency?',
      options: ['About 100%', 'About 90%', 'About 50%', 'About 110%'],
      correct: 0,
      why: 'Efficiency = (10^(−1/slope) − 1) × 100. For a slope of −3.32: 10^(1/3.32) − 1 ≈ 1.00, so about 100% — the template doubles every cycle. A slope of −3.9 would be roughly 80%.'
    },
    {
      q: 'What is a standard curve mainly used for in qPCR?',
      options: [
        'To calculate the absolute copy number (or concentration) of an unknown sample from its Ct',
        'To check whether primers form dimers',
        'To measure the purity of the extracted DNA',
        'To choose the annealing temperature'
      ],
      correct: 0,
      why: 'A standard curve is built from samples of known copy number. Reading an unknown sample\'s Ct off that line gives its absolute starting quantity. Primer-dimers are checked with a melt curve, purity with A₂₆₀/A₂₈₀, and annealing temperature with a gradient PCR.'
    },
    {
      q: 'A 24-base primer contains 13 G or C bases. What is its GC content, and is that in the usual target range?',
      options: ['54% — yes, the usual target is about 40–60%', '46% — no, it is too low', '13% — far too low', '65% — too high, it will not bind'],
      correct: 0,
      why: 'GC% = 13 ÷ 24 × 100 ≈ 54%. The usual target range for primers is about 40–60% GC: enough G/C pairs to bind stably, but not so many that the primer sticks too tightly or forms secondary structures.'
    },
    {
      q: 'Your no-template control (NTC) shows a Ct of 31. Your samples show Ct values of 20–23. What should you conclude?',
      options: [
        'There is contamination or primer-dimer in the reaction — investigate before trusting the results',
        'The NTC proves the experiment worked perfectly',
        'The samples must be re-run because their Ct values are too low',
        'The NTC result is irrelevant as long as samples amplify'
      ],
      correct: 0,
      why: 'An NTC contains no template, so it should never amplify. A Ct of 31 means something is amplifying without template — contamination or primer-dimer. The samples\' Ct values are far earlier, so the contamination may be minor, but you must find its source (reagents, water, pipettes) before trusting the data.'
    }
  ];

  var quiz = { i: 0, score: 0, answered: false, done: false };

  function renderQuiz() {
    var host = $('#quiz');
    if (!host) return;
    quiz.i = 0; quiz.score = 0; quiz.answered = false; quiz.done = false;
    showQuizQ(host);
  }

  function showQuizQ(host) {
    var item = QUIZ[quiz.i];
    quiz.answered = false;
    host.innerHTML =
      '<p class="muted" id="quiz-score-line">Question ' + (quiz.i + 1) + ' of ' + QUIZ.length + ' · Score so far: ' + quiz.score + '</p>' +
      '<h3>' + esc(item.q) + '</h3>' +
      '<div id="quiz-opts"></div>' +
      '<div id="quiz-feedback" style="margin-top:12px"></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn primary" id="quiz-next" type="button" disabled>Next</button></div>';
    var opts = $('#quiz-opts', host);
    var feedback = $('#quiz-feedback', host);
    var next = $('#quiz-next', host);
    item.options.forEach(function (opt, idx) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.style.display = 'block'; b.style.margin = '6px 0'; b.style.textAlign = 'left';
      b.textContent = opt;
      b.addEventListener('click', function () {
        if (quiz.answered) return;
        quiz.answered = true;
        var right = idx === item.correct;
        if (right) quiz.score++;
        // Update the score line immediately — it used to only change when
        // advancing to the next question, so it lagged one answer behind.
        var scoreLine = $('#quiz-score-line', host);
        if (scoreLine) scoreLine.textContent = 'Question ' + (quiz.i + 1) + ' of ' + QUIZ.length + ' · Score so far: ' + quiz.score;
        $all('button', opts).forEach(function (ob, oi) {
          ob.disabled = true;
          if (oi === item.correct) { ob.style.borderColor = '#46E8B1'; ob.style.background = '#46E8B1'; ob.style.color = '#0B141A'; }
          else if (oi === idx) { ob.style.borderColor = '#e26d5a'; ob.style.opacity = '0.7'; }
        });
        feedback.innerHTML = '<p><strong>' + (right ? 'Correct ✓' : 'Not quite — the answer is: ' + esc(item.options[item.correct])) + '</strong></p>' +
          '<p>' + esc(item.why) + '</p>';
        next.disabled = false;
        next.textContent = quiz.i === QUIZ.length - 1 ? 'See my score' : 'Next';
      });
      opts.appendChild(b);
    });
    next.addEventListener('click', function () {
      if (!quiz.answered) return;
      quiz.i++;
      if (quiz.i >= QUIZ.length) showQuizEnd(host);
      else showQuizQ(host);
    });
  }

  function showQuizEnd(host) {
    quiz.done = true;
    // XP is awarded once per quiz, on the first completion only — retrying
    // the quiz used to award +10 XP on every completion (XP farming).
    var alreadyEarned = !!(window.Labora.state.progress && window.Labora.state.progress.quizDone);
    if (!alreadyEarned) {
      window.Labora.state.progress.quizDone = true;
      L.addXP(10);
    }
    var pct = Math.round((quiz.score / QUIZ.length) * 100);
    var verdict = pct === 100 ? 'Perfect — you have qPCR fundamentals down.'
      : pct >= 75 ? 'Strong work. Re-read the explanations for any you missed.'
      : pct >= 50 ? 'A good start — re-read the explanations and try again.'
      : 'Worth another pass: re-read each explanation, then retry the quiz.';
    host.innerHTML =
      '<h3>Quiz complete!</h3>' +
      '<p><strong>You scored ' + quiz.score + ' / ' + QUIZ.length + ' (' + pct + '%)</strong></p>' +
      '<p>' + verdict + '</p>' +
      '<p class="muted">' + (alreadyEarned ? 'Quiz XP was already earned on your first completion — retrying does not award it again.' : '+10 XP earned for completing the quiz.') + '</p>' +
      '<div class="row"><button class="btn" id="quiz-retry" type="button">Try again</button></div>';
    $('#quiz-retry', host).addEventListener('click', function () { renderQuiz(); });
  }

  /* ============================================================
   * Module entry point — called by Labora.init()
   * ============================================================ */
  window.LaboraAnalyze = {
    render: function () {
      if (!window.Labora) return;
      renderGel();
      renderR();
      renderToolkit();
      renderMol();
      renderQuiz();
    },
    // Deep links used by instruments / experiments / manuals: open
    // Molecular View on one animation (from a lab) or one scale.
    openMol: openMol,
    openMolView: openMolView,
    // Results Analyzer: fill the R editor with generated code.
    setRCode: setRCode,
    // Scientific Toolkit pure maths (Phase 3 part 5) — exposed for
    // tests and for other modules that need a calculation.
    toolkit: TK,
    // Hill dose–response model (defined numbers — see molHillResponse).
    hillResponse: molHillResponse,
    hillDose: molHillDose,
    hillModel: MOL_HILL,
    molIds: function () { return MOL.map(function (m) { return m.id; }); },
    molViews: function () { return MOL_VIEWS.map(function (v) { return v.id; }); }
  };
  // Node test export (same pattern as results.js): the pure Toolkit
  // maths without the DOM. Guarded — `module` is undefined in the
  // browser.
  if (typeof module !== 'undefined' && module.exports) module.exports = TK;
})();

