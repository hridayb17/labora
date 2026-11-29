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
    codeBox.value = R_TEMPLATES.ddct.code;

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
      id: 'rcf', title: 'RCF (relative centrifugal force)', hint: 'RCF = 1.118 × 10⁻⁵ × r × rpm²',
      inputs: [
        { id: 'rpm', label: 'Rotor speed (rpm)', value: '12000' },
        { id: 'r', label: 'Rotor radius (cm)', value: '8.5' }
      ],
      calc: function (v) {
        if (v.rpm < 0 || v.r <= 0) return err('Speed and radius must be positive.');
        var rcf = 1.118e-5 * v.r * v.rpm * v.rpm;
        return { result: 'RCF ≈ ' + Math.round(rcf).toLocaleString() + ' × g',
          working: ['RCF = 1.118 × 10⁻⁵ × r × rpm²',
            '= 1.118 × 10⁻⁵ × ' + v.r + ' × ' + v.rpm + '² = ' + fmt(rcf, 0) + ' × g',
            'Always report spins as × g, not rpm — rpm means different forces on different rotors.'] };
      }
    },
    {
      id: 'beer', title: 'Beer–Lambert concentration', hint: 'c = A ÷ (ε × l)',
      inputs: [
        { id: 'abs', label: 'Absorbance (A)', value: '0.62' },
        { id: 'eps', label: 'Molar extinction coefficient ε (M⁻¹cm⁻¹)', value: '55000' },
        { id: 'path', label: 'Path length l (cm)', value: '1' }
      ],
      calc: function (v) {
        if (v.abs < 0 || v.eps <= 0 || v.path <= 0) return err('Absorbance, ε and path length must be positive.');
        var c = v.abs / (v.eps * v.path);
        return { result: 'Concentration ≈ ' + fmt(c * 1e6, 2) + ' µM (' + c.toExponential(2) + ' M)',
          working: ['c = A ÷ (ε × l) = ' + v.abs + ' ÷ (' + v.eps + ' × ' + v.path + ')',
            '= ' + c.toExponential(3) + ' M = ' + fmt(c * 1e6, 2) + ' µM',
            'Use the ε for your exact molecule and wavelength — the wrong ε gives a wrong answer.'] };
      }
    }
  ];

  function err(msg) { return { result: msg, working: [], error: true }; }

  function renderToolkit() {
    var host = $('#toolkit');
    if (!host) return;
    host.innerHTML = '';
    TOOLKIT.forEach(function (tool) {
      var card = document.createElement('div');
      card.className = 'card';
      // Advanced calculators (hidden behind an expander in Beginner mode):
      // Primer Tm, Serial dilution, RCF, Beer–Lambert. Molarity, Dilution,
      // DNA purity and ΔΔCt stay visible for everyone.
      if (['tm', 'serial', 'rcf', 'beer'].indexOf(tool.id) !== -1) card.classList.add('tk-advanced');
      card.style.marginBottom = '14px';
      var html = '<h3>' + esc(tool.title) + '</h3><p class="muted">' + esc(tool.hint) + '</p>';
      tool.inputs.forEach(function (inp) {
        html += '<label for="tk-' + tool.id + '-' + inp.id + '">' + esc(inp.label) + '</label>' +
          '<input type="' + (inp.text ? 'text' : 'number') + '" step="any" id="tk-' + tool.id + '-' + inp.id + '" value="' + esc(inp.value) + '">';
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
          vals[inp.id] = inp.text ? el.value : num(el.value, NaN);
          if (!inp.text && !isFinite(vals[inp.id])) bad = true;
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
      });
    });
    // "Advanced tools" expander (Beginner only — hidden by CSS in Expert,
    // where all 8 calculators are visible at once).
    var advBtn = document.createElement('button');
    advBtn.type = 'button'; advBtn.className = 'btn tk-adv-toggle';
    advBtn.textContent = 'Advanced tools — show 4 more calculators';
    advBtn.addEventListener('click', function () {
      var on = document.body.classList.toggle('show-adv');
      advBtn.textContent = on ? 'Advanced tools — hide 4 calculators' : 'Advanced tools — show 4 more calculators';
    });
    host.appendChild(advBtn);
  }

  /* ============================================================
   * 4. MOLECULAR VIEW — 9 labelled diagram animations
   * ============================================================ */
  var MOL = [
    {
      id: 'replication', title: 'DNA replication', icon: '🧬',
      anim: '<span>🧬</span><span style="animation-delay:.2s">➡️</span><span style="animation-delay:.4s">🧬</span><span style="animation-delay:.6s">🧬</span>',
      text: 'One double helix is copied into two identical helices. The two strands separate, and each one is used as a template to build a new matching strand. The result is two DNA molecules, each with one old strand and one new strand.'
    },
    {
      id: 'transcription', title: 'Transcription', icon: '📝',
      anim: '<span>🧬</span><span style="animation-delay:.2s">➡️</span><span style="animation-delay:.4s">📝</span><span style="animation-delay:.6s">🧵</span>',
      text: 'A gene in DNA is copied into messenger RNA (mRNA). RNA polymerase reads the DNA template and builds a matching RNA strand, swapping U for T. The mRNA then leaves the nucleus carrying the instructions for one protein.'
    },
    {
      id: 'translation', title: 'Translation', icon: '🏭',
      anim: '<span>🧵</span><span style="animation-delay:.2s">➡️</span><span style="animation-delay:.4s">🏭</span><span style="animation-delay:.6s">🔗</span>',
      text: 'A ribosome reads mRNA three bases at a time (codons) and links amino acids into a protein chain. Transfer RNAs bring the matching amino acid for each codon. The chain then folds into a working protein.'
    },
    {
      id: 'pcr', title: 'PCR cycles', icon: '🔁',
      anim: '<span>🌡️</span><span style="animation-delay:.2s">🧬</span><span style="animation-delay:.4s">➡️</span><span style="animation-delay:.6s">🧬🧬</span>',
      text: 'Each PCR cycle has three steps: heat to separate the DNA strands, cool so primers can bind, then extend as DNA polymerase copies the target. One cycle doubles the target, so 30 cycles make roughly a billion copies from a single starting molecule.'
    },
    {
      id: 'gel', title: 'Gel electrophoresis', icon: '🟦',
      anim: '<span>🧬</span><span style="animation-delay:.3s">➡️</span><span style="animation-delay:.5s">▬</span><span style="animation-delay:.7s">▬</span><span style="animation-delay:.9s">▬</span>',
      text: 'DNA is pulled through a gel by an electric field. DNA is negatively charged, so it moves toward the positive electrode. Small fragments slip through the gel easily and travel furthest; large fragments lag behind, so bands separate by size.'
    },
    {
      id: 'enzyme', title: 'Enzyme–substrate', icon: '🔑',
      anim: '<span>🔑</span><span style="animation-delay:.3s">➡️</span><span style="animation-delay:.5s">🧩</span><span style="animation-delay:.7s">✂️</span>',
      text: 'A substrate fits into an enzyme\'s active site, like a key in a lock. The enzyme holds it in the right position and lowers the energy needed for the reaction, then releases the products unchanged and ready to work again.'
    },
    {
      id: 'membrane', title: 'Membrane transport', icon: '🚪',
      anim: '<span>🫧</span><span style="animation-delay:.2s">➡️</span><span style="animation-delay:.4s">🚪</span><span style="animation-delay:.6s">➡️</span><span style="animation-delay:.8s">🫧</span>',
      text: 'The cell membrane controls what gets in and out. Small molecules can diffuse straight through, but larger or charged ones need a channel or a transporter protein. Active transport uses energy to move molecules against their gradient.'
    },
    {
      id: 'mitosis', title: 'Mitosis', icon: '➗',
      anim: '<span>⭕</span><span style="animation-delay:.3s">➡️</span><span style="animation-delay:.5s">⭕⭕</span><span style="animation-delay:.7s">➡️</span><span style="animation-delay:.9s">🔵🔵</span>',
      text: 'One cell divides into two genetically identical daughter cells. The chromosomes are copied, lined up, and pulled apart so each new cell gets a full set. Mitosis is how you grow and how damaged tissue is repaired.'
    },
    {
      id: 'crispr', title: 'CRISPR cut', icon: '✂️',
      anim: '<span>🧬</span><span style="animation-delay:.3s">🎯</span><span style="animation-delay:.5s">✂️</span><span style="animation-delay:.7s">🧬✂️🧬</span>',
      text: 'A guide RNA leads the Cas9 protein to one matching DNA sequence, and Cas9 cuts both strands there. The cell repairs the cut — and that repair is what scientists use to disable, fix, or replace a gene. The guide, not the protein, decides where the cut happens.'
    }
  ];

  function renderMol() {
    var list = $('#mol-list');
    var stage = $('#mol-stage');
    if (!list || !stage) return;
    list.innerHTML = '';
    MOL.forEach(function (item, i) {
      var card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = '<h3>' + item.icon + ' ' + esc(item.title) + '</h3><p class="muted">Tap to watch the diagram.</p>';
      card.style.cursor = 'pointer';
      card.addEventListener('click', function () { showMol(stage, item); });
      list.appendChild(card);
      if (i === 0) showMol(stage, item);
    });
  }

  function showMol(stage, item) {
    stage.innerHTML =
      '<h3>' + item.icon + ' ' + esc(item.title) + '</h3>' +
      '<div class="mol-anim">' + item.anim + '</div>' +
      '<p>' + esc(item.text) + '</p>' +
      '<p class="muted">Simplified diagram for learning — not real footage, and not to scale.</p>';
  }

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
    }
  };
})();
