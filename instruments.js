// Labora Virtual Lab — 12 simulated instruments (client-side only, no Lab AI).
// Every output is computed live from a real model, stated in the panel.
// No invented numbers: each panel names its model and its assumptions.
// Step 2 (v1.4.1+): Microscope, Micropipette, Titration, Gel Electrophoresis
// and Spectrophotometer are deepened into full bench instruments. The other
// seven keep the generic slider panel. Play Lab games are untouched.
(function () {
  "use strict";
  var L = window.Labora;
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function btn(label, fn, cls) {
    var b = L.el('<button type="button" class="btn ' + (cls || "") + '">' + label + "</button>");
    b.addEventListener("click", fn);
    return b;
  }
  function fmt(n, d) { return (isFinite(n) ? n.toFixed(d === undefined ? 2 : d) : "—"); }
  // Escape user-entered text (gel lane annotations) before it is rendered.
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function scrollStage() {
    var st = $("#instrument-stage");
    if (st && st.scrollIntoView) { try { st.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { /* jsdom / old browsers: scrolling is a nicety */ } }
  }

  // ---- Registry: model type + assumptions, looked up lazily ----
  // instruments.js loads before registry.js in index.html, so every lookup
  // happens at open-time, never at module load.
  function regRec(id) {
    try { return (window.LaboraRegistry && window.LaboraRegistry.get(id)) || null; } catch (e) { return null; }
  }
  function modelTypeLabel(t) {
    if (t === "fully-interactive") return "Fully interactive";
    if (t === "simplified") return "Simplified";
    if (t === "conceptual") return "Conceptual only";
    return t || "—";
  }
  // ---- Molecular View 2.0 sync + deep links ----
  // The last state of each deepened instrument, so Molecular View can
  // start its animation where the user left the instrument (e.g. the
  // titration volume reached, the gel samples loaded). Plain data only;
  // a failure here must never break the instrument.
  function molSync(key, data) {
    try { window.__laboraMolSync = window.__laboraMolSync || {}; window.__laboraMolSync[key] = data; } catch (e) { /* never break the instrument */ }
  }
  // Button that opens Molecular View on the matching animation. Returns
  // null when the Analyze module (or its deep link) has not loaded, so
  // instruments still work standalone.
  function molViewBtn(molId) {
    if (!molId || !window.LaboraAnalyze || typeof window.LaboraAnalyze.openMol !== 'function') return null;
    return btn('See it in Molecular View \u2192', function () { window.LaboraAnalyze.openMol(molId); });
  }
  function modelBadgeHTML(id) {
    var rec = regRec(id);
    if (!rec) return "";
    return '<p style="margin:6px 0"><span class="badge ins-badge">' + esc(modelTypeLabel(rec.modelType)) + ' model</span></p>' +
      '<p class="muted" style="margin:6px 0"><strong>Assumptions:</strong> ' + esc(rec.assumptions || "") + "</p>";
  }

  // ---- Pure models (exported as LaboraInstruments.Models for tests) ----
  // Nothing here is random: every number comes from a stated formula.
  function titrPH(vMl, acidMl, acidM, baseM) {
    var nH = acidM * (acidMl / 1000), nOH = baseM * (vMl / 1000), V = (acidMl + vMl) / 1000;
    if (nOH < nH - 1e-12) return -Math.log10((nH - nOH) / V);
    if (Math.abs(nOH - nH) < 1e-9) return 7.0;
    return 14 + Math.log10((nOH - nH) / V);
  }
  function gelDistance(bp) { return Math.max(0, 95 - 38 * Math.log10(bp / 100)); }
  function linearFit(points) {
    var n = points.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    points.forEach(function (p) { sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y; });
    var denom = n * sxx - sx * sx;
    var slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
    var intercept = n === 0 ? 0 : (sy - slope * sx) / n;
    var yMean = n === 0 ? 0 : sy / n, ssTot = 0, ssRes = 0;
    points.forEach(function (p) { ssTot += (p.y - yMean) * (p.y - yMean); var r = p.y - (slope * p.x + intercept); ssRes += r * r; });
    var r2 = ssTot === 0 ? (ssRes === 0 ? 1 : 0) : 1 - ssRes / ssTot;
    return { slope: slope, intercept: intercept, r2: r2 };
  }
  // Band size from a measured migration distance, by log-linear
  // interpolation between the two bracketing ladder bands — the way a real
  // gel is read. Returns {bp, extrapolated} (extrapolated when the band
  // lies outside the ladder's range, using the nearest pair).
  function estimateSizeFromLadder(distance, ladder) {
    var pts = ladder.map(function (bp) { return { bp: bp, d: gelDistance(bp) }; })
      .sort(function (a, b) { return b.d - a.d; }); // largest distance first (smallest bp first)
    if (!pts.length) return { bp: null, extrapolated: true };
    var i;
    for (i = 0; i < pts.length - 1; i++) {
      if (distance <= pts[i].d && distance >= pts[i + 1].d) break;
    }
    if (i >= pts.length - 1) i = distance > pts[0].d ? 0 : pts.length - 2;
    var a = pts[i], b = pts[i + 1];
    var extrapolated = distance > pts[0].d || distance < pts[pts.length - 1].d;
    var logBp = Math.log10(a.bp) + (distance - a.d) * (Math.log10(b.bp) - Math.log10(a.bp)) / (b.d - a.d);
    return { bp: Math.pow(10, logBp), extrapolated: extrapolated };
  }
  // Absorbance of a defined cuvette at any wavelength, by linear
  // interpolation between stated anchor points (see SPECTRO_ANCHORS).
  function absorbanceAt(cuv, lambda) {
    if (!cuv || cuv.kind === "blank") return 0;
    var anchors = cuv.anchors;
    if (!anchors || !anchors.length) return 0;
    if (lambda <= anchors[0][0]) return anchors[0][1];
    for (var i = 0; i < anchors.length - 1; i++) {
      var a = anchors[i], b = anchors[i + 1];
      if (lambda >= a[0] && lambda <= b[0]) return a[1] + (lambda - a[0]) * (b[1] - a[1]) / (b[0] - a[0]);
    }
    return anchors[anchors.length - 1][1];
  }

  var Models = {
    // Microscope
    totalMagnification: function (objective) { return objective * 10; }, // 10x eyepiece
    fieldOfViewUm: function (totalMag) { return 18000 / totalMag; }, // 18 mm field number
    focusBlurPx: function (coarse, fine) { return Math.abs(coarse - 50) * 0.30 + Math.abs(fine - 50) * 0.15; },
    focusState: function (coarse, fine) {
      var b = Models.focusBlurPx(coarse, fine);
      return b < 1.5 ? "sharp" : b < 6 ? "slightly blurry" : "blurry";
    },
    illuminationState: function (pct) { return pct < 20 ? "too dim" : pct > 90 ? "washed out" : "good"; },
    // Micropipette
    PIPETTES: { P20: { min: 2, max: 20 }, P200: { min: 20, max: 200 }, P1000: { min: 100, max: 1000 } },
    pipetteInRange: function (model, vol) { var r = Models.PIPETTES[model]; return !!r && vol >= r.min && vol <= r.max; },
    // Titration (25.0 mL of 0.1 M HCl vs 0.1 M NaOH)
    titrPH: titrPH,
    DROP_ML: 0.05,
    equivalenceVolume: function (acidMl, acidM, baseM) { return acidMl * acidM / baseM; },
    unknownAcidConc: function (endpointMl, baseM, acidMl) { return baseM * endpointMl / acidMl; },
    // Gel
    gelDistance: gelDistance,
    estimateSizeFromLadder: estimateSizeFromLadder,
    // Spectrophotometer
    beerLambertC: function (A, eps, l) { return A / (eps * l); },
    linearFit: linearFit,
    absorbanceAt: absorbanceAt,
    dnaA260: function (concUgMl) { return concUgMl / 50; } // A260 = 1.0 ≈ 50 µg/mL dsDNA
  };

  var INSTRUMENTS = [
    { id: "microscope", icon: "🔬", title: "Microscope", desc: "Compound light microscope — objectives, focus, stage and specimens." },
    { id: "pipette", icon: "💉", title: "Micropipette", desc: "P20 / P200 / P1000 air-displacement pipettes with tips and tubes." },
    { id: "spectro", icon: "📊", title: "Spectrophotometer", desc: "Blank, read absorbance, Beer–Lambert and a calibration curve." },
    { id: "titration", icon: "🧪", title: "Titration", desc: "Drop-by-drop acid–base titration with a live pH curve." },
    { id: "gel", icon: "🧬", title: "Gel Electrophoresis", desc: "Load lanes, run the gel, size bands against a ladder." },
    { id: "chrom", icon: "📏", title: "Chromatography", desc: "Retention factor Rf." },
    { id: "enzyme", icon: "⚗️", title: "Enzyme Kinetics", desc: "Michaelis–Menten rate." },
    { id: "centrifuge", icon: "🌀", title: "Centrifuge", desc: "Relative centrifugal force (RCF)." },
    { id: "pcr", icon: "🧫", title: "PCR / Thermal Cycler", desc: "Amplicon copies vs cycles." },
    { id: "phmeter", icon: "📟", title: "pH Meter", desc: "Two-point calibration and reading." },
    { id: "balance", icon: "⚖️", title: "Analytical Balance", desc: "Tare and weigh to 0.1 mg." },
    { id: "dnaviewer", icon: "🧬", title: "DNA Viewer", desc: "Sequence, GC%, complement, reverse complement." }
  ];

  // ---- Equipment library: search, category filters, recently used ----
  // Categories are assigned per instrument (registry discipline alone
  // would hide chemistry: chromatography is an organic-chemistry
  // technique, titration/pH/balance are analytical chemistry, NMR and IR
  // are organic chemistry — they get equal weight to the bio categories).
  // Bioinformatics has no simulated instrument yet: its filter honestly
  // shows an empty state instead of inventing one.
  var INS_CATEGORY = {
    microscope: 'Cell Biology', pipette: 'Molecular Biology', spectro: 'Biochemistry',
    titration: 'Analytical Chemistry', gel: 'Molecular Biology', chrom: 'Organic Chemistry',
    enzyme: 'Biochemistry', centrifuge: 'Molecular Biology', pcr: 'Molecular Biology',
    phmeter: 'Analytical Chemistry', balance: 'Analytical Chemistry', dnaviewer: 'Genetics',
    'gram-stain': 'Microbiology', vortex: 'Molecular Biology', 'water-bath': 'Molecular Biology',
    hplc: 'Analytical Chemistry', 'mass-spec': 'Analytical Chemistry', 'flow-cytometer': 'Cell Biology',
    autoclave: 'Microbiology', 'incubator-shaker': 'Microbiology', 'minus80-freezer': 'Molecular Biology',
    nmr: 'Organic Chemistry', 'ir-spectrometer': 'Organic Chemistry'
  };
  var LIB_CATS = ['All', 'Molecular Biology', 'Microbiology', 'Biochemistry', 'Cell Biology', 'Genetics', 'Organic Chemistry', 'Analytical Chemistry', 'Bioinformatics'];
  var DEEPENED = { microscope: 1, pipette: 1, spectro: 1, titration: 1, gel: 1 };
  var LIB_STATE = { q: '', cat: 'All' };
  var CONCEPT_FOR_INS = { microscope: 'microscopy', pipette: 'pipetting', spectro: 'spectro', titration: 'titration', gel: 'gel', chrom: 'chromatography', enzyme: 'enzyme', centrifuge: 'rcf', pcr: 'pcr', phmeter: 'titration', balance: 'measurement', dnaviewer: 'basepairing' };
  // Distinctive line-art illustration per instrument (SVG/CSS only).
  function insArt(id) {
    var s = {
      microscope: '<circle cx="32" cy="26" r="10"/><path d="M32 36 L26 52 M32 36 L40 52 M20 56 h24"/><path d="M38 18 L48 8"/>',
      pipette: '<path d="M28 6 h8 v26 l4 14 -8 12 -8 -12 4 -14 z"/><path d="M28 20 h8"/>',
      spectro: '<rect x="10" y="14" width="44" height="34" rx="4"/><rect x="16" y="22" width="20" height="10" rx="2"/><path d="M44 26 h6 M44 40 h6"/>',
      titration: '<path d="M26 6 h12 M32 6 v22 M28 28 h8 l-2 8 h-4 z"/><path d="M22 44 h20 l-4 12 h-12 z"/>',
      gel: '<rect x="10" y="12" width="44" height="40" rx="4"/><path d="M18 20 v28 M28 20 v22 M38 20 v26 M48 20 v18"/>',
      chrom: '<rect x="16" y="8" width="32" height="48" rx="3"/><path d="M16 48 h32"/><circle cx="32" cy="38" r="4"/><circle cx="32" cy="26" r="3"/>',
      enzyme: '<path d="M12 52 C 20 50, 22 30, 32 24 C 42 18, 48 16, 54 16"/><path d="M12 52 h42 M12 12 v40"/>',
      centrifuge: '<circle cx="32" cy="32" r="20"/><circle cx="32" cy="32" r="6"/><circle cx="32" cy="18" r="4"/><circle cx="32" cy="46" r="4"/><circle cx="18" cy="32" r="4"/><circle cx="46" cy="32" r="4"/>',
      pcr: '<rect x="12" y="18" width="40" height="28" rx="4"/><circle cx="22" cy="32" r="5"/><circle cx="32" cy="32" r="5"/><circle cx="42" cy="32" r="5"/>',
      phmeter: '<rect x="14" y="10" width="36" height="22" rx="4"/><path d="M20 20 h16 M20 25 h10"/><path d="M32 32 v14 M28 46 h8"/>',
      balance: '<path d="M32 12 v36 M14 52 h36"/><path d="M32 16 L16 24 M32 16 L48 24"/><path d="M16 24 a6 6 0 0 0 12 0 z M36 24 a6 6 0 0 0 12 0 z"/>',
      dnaviewer: '<path d="M22 8 C 42 20, 42 28, 22 32 C 10 36, 10 44, 22 56"/><path d="M42 8 C 22 20, 22 28, 42 32 C 54 36, 54 44, 42 56"/>'
    }[id];
    if (!s) s = '<path d="M24 14 h16 l-3 22 a8 8 0 0 1 -10 0 z"/><path d="M24 14 h16"/>';
    return '<svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" fill="none" stroke="#46E8B1" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">' + s + '</svg>';
  }
  function difficultyOf(rec) {
    if (!rec) return '—';
    if (rec.modelType === 'conceptual') return 'Not simulated';
    if (DEEPENED[rec.id]) return 'Intermediate';
    return 'Introductory';
  }
  function readingsSaved(title) {
    try {
      var notes = (L.state && Array.isArray(L.state.notes)) ? L.state.notes : [];
      var n = 0;
      notes.forEach(function (nt) { if (nt.title && nt.title.indexOf(title + ' — ') === 0) n++; });
      return n;
    } catch (e) { return 0; }
  }
  function recordRecent(id) {
    try {
      if (!L.state) return;
      if (!L.state.progress || typeof L.state.progress !== 'object') L.state.progress = {};
      var r = L.state.progress.recentInstruments;
      if (!Array.isArray(r)) r = [];
      r = [id].concat(r.filter(function (x) { return x !== id; })).slice(0, 5);
      L.state.progress.recentInstruments = r;
      if (L.save) L.save();
    } catch (e) { /* recently-used is a nicety, never break the instrument */ }
  }
  function recentInstruments() {
    try {
      var r = (L.state && L.state.progress && Array.isArray(L.state.progress.recentInstruments)) ? L.state.progress.recentInstruments : [];
      return r.filter(function (id) { return !!regRec(id); });
    } catch (e) { return []; }
  }
  function insCard(rec) {
    var id = rec.id;
    var cat = INS_CATEGORY[id] || 'Molecular Biology';
    var saved = readingsSaved(rec.name);
    var recent = recentInstruments().indexOf(id) !== -1;
    var card = L.el('<div class="card ins-card" data-ins-cat="' + esc(cat) + '">' +
      '<div class="ins-art">' + insArt(id) + '</div>' +
      '<h3>' + esc(rec.name) + '</h3>' +
      '<p class="muted ins-meta">' + esc(rec.discipline || '') + ' · ' + esc(difficultyOf(rec)) + '</p>' +
      '<p>' + esc(rec.description || '') + '</p>' +
      '<p><span class="badge ins-badge">' + esc(modelTypeLabel(rec.modelType)) + '</span>' +
      (recent ? ' <span class="badge ins-recent">Recently used</span>' : '') + '</p>' +
      (saved ? '<p class="muted">' + saved + ' reading' + (saved === 1 ? '' : 's') + ' saved to Notebook</p>' : '') +
      '<div class="ins-launch"></div></div>');
    var launch = $('.ins-launch', card);
    if (rec.modelType === 'fully-interactive') {
      launch.appendChild(btn('Open →', function () { openInstrument(id); }, 'primary'));
    } else if (rec.modelType === 'simplified') {
      if (id === 'gram-stain') {
        launch.appendChild(btn('Play in Play Lab →', function () { if (L) L.show('play'); if (window.LaboraPlay && typeof window.LaboraPlay.open === 'function') window.LaboraPlay.open('gram'); }, 'primary'));
      } else {
        launch.appendChild(btn('See in Play Lab →', function () { if (L) L.show('play'); }, 'primary'));
      }
      launch.insertAdjacentHTML('beforeend', '<p class="muted" style="margin:6px 0 0">Simplified — a guided version inside Play Lab, not the full instrument.</p>');
    } else {
      launch.insertAdjacentHTML('beforeend', '<p class="muted" style="margin:6px 0 0">Conceptual only — Labora explains this instrument but does not simulate it.</p>');
      launch.appendChild(btn('Read about it in Lab Concepts →', function () { if (L) L.show('concepts'); }));
    }
    return card;
  }
  function renderGrid() {
    var grid = $('#ins-grid');
    if (!grid) return;
    grid.innerHTML = '';
    var q = LIB_STATE.q.trim().toLowerCase();
    var list = (window.LaboraRegistry ? window.LaboraRegistry.INSTRUMENTS : []).filter(function (rec) {
      if (LIB_STATE.cat !== 'All' && (INS_CATEGORY[rec.id] || '') !== LIB_STATE.cat) return false;
      if (!q) return true;
      return (rec.name + ' ' + (rec.description || '') + ' ' + (rec.discipline || '')).toLowerCase().indexOf(q) !== -1;
    });
    if (!list.length) {
      grid.innerHTML = '<p class="muted">No instruments in this category yet — Labora has no simulation for it. ' +
        (LIB_STATE.cat === 'Bioinformatics'
          ? 'Bioinformatics on Labora today is the DNA Viewer (sequence, GC%, Tm) under Genetics, and the Lab Concepts library.'
          : 'Try another category, or clear the search.') + '</p>';
      return;
    }
    list.forEach(function (rec) { grid.appendChild(insCard(rec)); });
  }
  function renderLibrary() {
    var list = $('#instrument-list');
    if (!list) return;
    var recents = recentInstruments();
    var counts = {};
    (window.LaboraRegistry ? window.LaboraRegistry.INSTRUMENTS : []).forEach(function (rec) {
      var c = INS_CATEGORY[rec.id] || 'Other';
      counts[c] = (counts[c] || 0) + 1;
    });
    list.innerHTML =
      '<div class="ins-search" role="search"><label for="ins-q">Search instruments <input type="search" id="ins-q" placeholder="e.g. titration, gel, NMR" value="' + esc(LIB_STATE.q) + '"></label></div>' +
      '<div class="ins-filters" role="group" aria-label="Filter by category">' +
      LIB_CATS.map(function (c) {
        var n = c === 'All' ? (window.LaboraRegistry ? window.LaboraRegistry.INSTRUMENTS.length : 0) : (counts[c] || 0);
        return '<button type="button" class="btn btn-small ins-filter' + (LIB_STATE.cat === c ? ' primary' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + ' (' + n + ')</button>';
      }).join('') + '</div>' +
      (recents.length
        ? '<div class="ins-recent-row"><p class="muted" style="margin:6px 0">Recently used:</p><div class="row">' +
          recents.map(function (id) { var r = regRec(id); return r ? '<button type="button" class="btn btn-small" data-recent="' + esc(id) + '">' + esc(r.name) + '</button>' : ''; }).join('') +
          '</div></div>'
        : '') +
      '<div class="ins-grid" id="ins-grid"></div>';
    renderGrid();
    var qi = $('#ins-q', list);
    if (qi) qi.addEventListener('input', function () { LIB_STATE.q = qi.value; renderGrid(); });
    $all('.ins-filter', list).forEach(function (b) {
      b.addEventListener('click', function () { LIB_STATE.cat = b.getAttribute('data-cat'); renderLibrary(); });
    });
    $all('[data-recent]', list).forEach(function (b) {
      b.addEventListener('click', function () { openInstrument(b.getAttribute('data-recent')); });
    });
  }

  function render() {
    renderLibrary();
    var st = $("#instrument-stage");
    if (st && !st.innerHTML.trim()) st.innerHTML = '<p class="muted">Pick an instrument above.</p>';
  }

  // Workstation toolbar (bottom of every instrument panel): Reset
  // re-opens the same instrument fresh; Fullscreen expands the stage;
  // Help explains the model and links to the matching Lab Concept.
  // Undo is not shown: no instrument model supports undo.
  function wsTools(wrap, registryId) {
    var actions = $('.ins-actions', wrap);
    if (!actions) return;
    actions.classList.add('ws-toolbar');
    var helpBox = L.el('<div class="ws-help" style="display:none"><p class="muted"></p></div>');
    var rec = registryId ? regRec(registryId) : null;
    var helpText = 'This panel is a live simulation: change a setting and the output is recomputed from the stated model. Nothing here is a recorded video or a made-up number.' +
      (rec && rec.assumptions ? ' Assumptions: ' + rec.assumptions : '');
    helpBox.querySelector('p').textContent = helpText;
    wrap.insertBefore(helpBox, actions);
    actions.appendChild(btn('↺ Reset', function () { if (registryId) openInstrument(registryId); }));
    actions.appendChild(btn('⛶ Fullscreen', function () {
      var stg = $('#instrument-stage');
      if (stg && stg.requestFullscreen) { try { var p = stg.requestFullscreen(); if (p && p.catch) p.catch(function () { if (L.toast) L.toast('Fullscreen is not available in this browser.'); }); } catch (e) { if (L.toast) L.toast('Fullscreen is not available in this browser.'); } }
      else if (L.toast) L.toast('Fullscreen is not available in this browser.');
    }));
    actions.appendChild(btn('? Help', function () {
      var open = helpBox.style.display !== 'none';
      helpBox.style.display = open ? 'none' : 'block';
    }));
    var cid = CONCEPT_FOR_INS[registryId];
    if (cid) {
      var cb = btn('Read the concept →', function () { if (L) L.show('concepts'); });
      helpBox.appendChild(cb);
    }
  }

  // Generic panel: controls = [{key,label,min,max,step,value,unit}] (sliders),
  // texts = [{key,label,placeholder}] (text/number inputs),
  // compute(vals) -> HTML string for the live output.
  // registryId (optional) adds the model-type badge + assumptions.
  function panel(title, model, controls, texts, compute, registryId, molId) {
    var stage = $("#instrument-stage");
    stage.innerHTML = "";
    var wrap = L.el(
      '<div class="stage-inner"><h2>' + title + "</h2>" +
      '<p class="muted"><strong>Model:</strong> ' + model + "</p>" + modelBadgeHTML(registryId) +
      '<div class="ins-controls"></div><div class="ins-out" style="border:2px solid #2a7fff;border-radius:10px;padding:14px;margin-top:12px;background:#1a2f3d;color:#F5F7FA;"></div>' +
      '<div class="ins-actions" style="margin-top:10px;"></div></div>'
    );
    stage.appendChild(wrap);
    var vals = {};
    var ctrls = $(".ins-controls", wrap);
    controls.forEach(function (c) {
      vals[c.key] = c.value;
      // Round to the slider's step precision for display: raw float values
      // (e.g. 0.2800000011920929 for 0.28) used to leak into the label.
      var decimals = String(c.step).indexOf('.') >= 0 ? String(c.step).split('.')[1].length : 0;
      function showVal(n) { return Number(n).toFixed(decimals); }
      var row = L.el('<div style="margin:10px 0;"><label>' + c.label + ': <strong class="v-' + c.key + '">' + showVal(c.value) + " " + (c.unit || "") + "</strong></label><br>" +
        '<input type="range" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + c.value + '" data-key="' + c.key + '" style="width:280px;max-width:100%;"></div>');
      row.querySelector("input").addEventListener("input", function (e) {
        vals[c.key] = parseFloat(Number(e.target.value).toFixed(decimals));
        row.querySelector(".v-" + c.key).textContent = showVal(vals[c.key]) + " " + (c.unit || "");
        update();
      });
      ctrls.appendChild(row);
    });
    (texts || []).forEach(function (t) {
      vals[t.key] = t.value || "";
      var row = L.el('<div style="margin:10px 0;"><label>' + t.label + ': ' +
        '<input type="' + (t.type || "text") + '" data-key="' + t.key + '" value="' + (t.value || "") + '" placeholder="' + (t.placeholder || "") + '" style="padding:6px;width:280px;max-width:100%;"></label></div>');
      row.querySelector("input").addEventListener("input", function (e) {
        vals[t.key] = t.type === "number" ? parseFloat(e.target.value) : e.target.value;
        update();
      });
      ctrls.appendChild(row);
    });
    function update() { $(".ins-out", wrap).innerHTML = compute(vals); }
    update();
    setTimeout(scrollStage, 30);
    wrap.classList.add('ws-generic');
    $(".ins-actions", wrap).appendChild(btn("💾 Save reading to Notebook", function () {
      L.saveNote(title + " — instrument reading", $(".ins-out", wrap).innerText + "\nModel: " + model);
    }));
    var mvBtn = molViewBtn(molId);
    if (mvBtn) $(".ins-actions", wrap).appendChild(mvBtn);
    $(".ins-actions", wrap).appendChild(btn("← Back to instruments", function () { render(); $("#instrument-stage").innerHTML = '<p class="muted">Pick an instrument above.</p>'; }));
    wsTools(wrap, registryId);
    return { update: update, vals: vals };
  }

  // Shell for the deepened (custom) instruments: title, model line,
  // model-type badge + assumptions, a body container, and the standard
  // Save-to-Notebook / Back actions. saveTextFn() supplies the text saved.
  function shell(title, model, registryId, saveTextFn, molId) {
    var stage = $("#instrument-stage");
    stage.innerHTML = "";
    var wrap = L.el(
      '<div class="stage-inner"><h2>' + title + "</h2>" +
      '<p class="muted"><strong>Model:</strong> ' + model + "</p>" + modelBadgeHTML(registryId) +
      '<div class="ins-body"></div><div class="ins-actions" style="margin-top:12px;"></div></div>'
    );
    stage.appendChild(wrap);
    var actions = $(".ins-actions", wrap);
    actions.appendChild(btn("💾 Save reading to Notebook", function () {
      L.saveNote(title + " — instrument reading", saveTextFn());
    }));
    var mvBtn2 = molViewBtn(molId);
    if (mvBtn2) actions.appendChild(mvBtn2);
    actions.appendChild(btn("← Back to instruments", function () { render(); $("#instrument-stage").innerHTML = '<p class="muted">Pick an instrument above.</p>'; }));
    wsTools(wrap, registryId);
    setTimeout(scrollStage, 30);
    return { wrap: wrap, body: $(".ins-body", wrap) };
  }

  // ================= Microscope (deepened) =================
  // Specimen views are labelled schematics (not photographs): the numbers
  // (magnification, field of view, resolution) come from the model.
  var SPECIMENS = {
    cheek: {
      name: "Cheek cells (human)",
      hint: "Large, flat, irregular cells with one nucleus each — scraped from the inside of a cheek. No cell wall, no chloroplasts.",
      structures: ["Cell membrane", "Cytoplasm", "Nucleus"],
      svg: function () {
        return '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Cheek cells schematic">' +
          '<rect width="300" height="300" fill="#f7f2df"/>' +
          '<polygon points="40,60 120,40 160,110 110,170 50,140" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
          '<polygon points="150,50 240,70 260,150 190,180 160,120" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
          '<polygon points="60,180 140,190 180,260 90,280 40,230" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
          '<polygon points="190,190 270,200 280,270 210,290 180,240" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
          '<circle cx="105" cy="105" r="14" fill="#b5533c"/><circle cx="205" cy="120" r="12" fill="#b5533c"/>' +
          '<circle cx="110" cy="235" r="13" fill="#b5533c"/><circle cx="230" cy="240" r="11" fill="#b5533c"/>' +
          '<text x="126" y="100" font-size="12" fill="#333">Nucleus</text>' +
          '<text x="60" y="60" font-size="12" fill="#333">Cell membrane</text>' +
          '<text x="150" y="270" font-size="12" fill="#333">Cytoplasm</text></svg>';
      }
    },
    onion: {
      name: "Onion epidermis",
      hint: "Neat brick-like plant cells in rows, each with a cell wall and a nucleus — but no chloroplasts, so no green.",
      structures: ["Cell wall", "Cytoplasm", "Nucleus"],
      svg: function () {
        var s = '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Onion epidermis schematic"><rect width="300" height="300" fill="#f7f2df"/>';
        var x, y;
        for (y = 0; y < 5; y++) for (x = 0; x < 5; x++) {
          s += '<rect x="' + (20 + x * 52) + '" y="' + (25 + y * 50) + '" width="50" height="48" fill="#f2e7c9" stroke="#a08c5a" stroke-width="2"/>';
        }
        s += '<ellipse cx="150" cy="150" rx="14" ry="9" fill="#b5533c"/>' +
          '<text x="172" y="146" font-size="12" fill="#333">Nucleus</text>' +
          '<text x="30" y="45" font-size="12" fill="#333">Cell wall</text>' +
          '<text x="200" y="270" font-size="12" fill="#333">Cytoplasm</text></svg>';
        return s;
      }
    },
    elodea: {
      name: "Elodea leaf",
      hint: "Plant leaf cells in rows, packed with green chloroplasts, with a large central vacuole pushing the cytoplasm to the edges.",
      structures: ["Cell wall", "Chloroplast", "Nucleus", "Vacuole"],
      svg: function () {
        var s = '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Elodea leaf schematic"><rect width="300" height="300" fill="#f7f2df"/>';
        var x, y;
        for (y = 0; y < 4; y++) for (x = 0; x < 4; x++) {
          s += '<rect x="' + (25 + x * 64) + '" y="' + (30 + y * 62) + '" width="62" height="60" fill="#dcecc8" stroke="#5a7d3a" stroke-width="2"/>';
        }
        // Chloroplasts: small green ovals scattered inside the cells.
        var spots = [[60, 60], [110, 75], [160, 55], [220, 70], [80, 130], [140, 120], [200, 135], [250, 120], [70, 200], [130, 190], [190, 205], [240, 195], [100, 250], [170, 255], [230, 250]];
        spots.forEach(function (p) { s += '<ellipse cx="' + p[0] + '" cy="' + p[1] + '" rx="9" ry="6" fill="#3f7d2c"/>'; });
        s += '<circle cx="150" cy="150" r="11" fill="#b5533c"/>' +
          '<text x="168" y="146" font-size="12" fill="#333">Nucleus</text>' +
          '<text x="60" y="50" font-size="12" fill="#333">Chloroplast</text>' +
          '<text x="200" y="285" font-size="12" fill="#333">Cell wall · Vacuole (centre)</text></svg>';
        return s;
      }
    },
    gram: {
      name: "Gram-stained bacteria",
      hint: "Tiny purple rods and round cocci — Gram-positive cells keep the purple crystal violet stain. Individual cells are only ~1 µm, so you need the 40× or 100× objective to see their shape.",
      structures: ["Rod (bacillus)", "Coccus", "Gram-positive (purple)"],
      svg: function () {
        var s = '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Gram-stained bacteria schematic"><rect width="300" height="300" fill="#f7f2df"/>';
        var rods = [[50, 60, 20], [120, 50, -15], [200, 70, 35], [90, 120, 10], [170, 130, -25], [240, 140, 15], [60, 200, 30], [140, 210, -10], [210, 220, 20], [100, 260, 0], [180, 270, -30], [250, 250, 10]];
        rods.forEach(function (r) {
          s += '<g transform="rotate(' + r[2] + ' ' + r[0] + ' ' + r[1] + ')"><rect x="' + (r[0] - 16) + '" y="' + (r[1] - 6) + '" width="32" height="12" rx="6" fill="#6a3fb5"/></g>';
        });
        var cocci = [[90, 90], [150, 90], [230, 100], [60, 160], [200, 170], [120, 170], [260, 190], [90, 235], [170, 235], [240, 280], [40, 280]];
        cocci.forEach(function (p) { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="7" fill="#6a3fb5"/>'; });
        s += '<text x="60" y="40" font-size="12" fill="#333">Rod (bacillus)</text>' +
          '<text x="190" y="110" font-size="12" fill="#333">Coccus</text>' +
          '<text x="120" y="290" font-size="12" fill="#333">Gram-positive — purple</text></svg>';
        return s;
      }
    }
  };

  function openMicroscope() {
    var st = { obj: 40, coarse: 50, fine: 50, illum: 60, sx: 0, sy: 0, specimen: "cheek", quiz: false, quizFb: "" };
    var sh = shell("🔬 Microscope",
      "Total magnification = objective × eyepiece (10×). Resolution limit ≈ 0.2 µm for visible light (Abbe limit, d = λ / 2NA) — this is a model of what you can resolve, not a photograph. Focus blur (px) = 0.30 × |coarse − 50| + 0.15 × |fine − 50|; sharp below 1.5 px.",
      "microscope",
      function () {
        var spec = SPECIMENS[st.specimen];
        return "Microscope — " + spec.name + "\nObjective " + st.obj + "× × 10× eyepiece = " + Models.totalMagnification(st.obj) + "× total\n" +
          "Field of view ≈ " + fmt(Models.fieldOfViewUm(Models.totalMagnification(st.obj)), 0) + " µm across\n" +
          "Focus: " + Models.focusState(st.coarse, st.fine) + " (coarse " + st.coarse + ", fine " + st.fine + ")\n" +
          "Illumination: " + st.illum + "% — " + Models.illuminationState(st.illum) + "\n" +
          "Stage offset: x " + st.sx + ", y " + st.sy + " steps\nStructures: " + spec.structures.join(", ");
      }, "microscopy");
    var body = sh.body;
    body.innerHTML =
      '<div class="row" style="margin:6px 0"><strong>Objective:</strong> <span class="obj-btns"></span></div>' +
      '<div style="margin:10px 0"><label>Coarse focus: <strong class="v-coarse">50</strong></label><br><input type="range" class="in-coarse" min="0" max="100" step="1" value="50" style="width:280px;max-width:100%;"></div>' +
      '<div style="margin:10px 0"><label>Fine focus: <strong class="v-fine">50</strong></label><br><input type="range" class="in-fine" min="0" max="100" step="1" value="50" style="width:280px;max-width:100%;"></div>' +
      '<div style="margin:10px 0"><label>Illumination: <strong class="v-illum">60%</strong></label><br><input type="range" class="in-illum" min="0" max="100" step="1" value="60" style="width:280px;max-width:100%;"></div>' +
      '<div class="row" style="margin:10px 0"><strong>Move stage:</strong> ' +
        '<button type="button" class="btn" data-move="0,-1">▲ Up</button>' +
        '<button type="button" class="btn" data-move="-1,0">◀ Left</button>' +
        '<button type="button" class="btn" data-move="1,0">Right ▶</button>' +
        '<button type="button" class="btn" data-move="0,1">▼ Down</button>' +
        '<button type="button" class="btn" data-move="centre">Centre stage</button>' +
        '<span class="stage-pos muted"></span></div>' +
      '<div class="row" style="margin:6px 0"><strong>Specimen:</strong> <span class="spec-btns"></span></div>' +
      '<div class="ins-scope"><div class="ins-scope-inner"></div></div>' +
      '<p class="spec-name" style="margin:8px 0 0"></p>' +
      '<div class="ins-out" style="border:2px solid #2a7fff;border-radius:10px;padding:14px;margin-top:12px;background:#1a2f3d;color:#F5F7FA;"></div>' +
      '<div style="margin-top:12px"><button type="button" class="btn quiz-toggle">🔍 Quiz me — hide the specimen name</button>' +
      '<div class="quiz-area" style="margin-top:10px"></div></div>';

    // Objective buttons
    var objWrap = $(".obj-btns", body);
    [4, 10, 40, 100].forEach(function (o) {
      var b = btn(o + "×", function () { st.obj = o; update(); }, o === st.obj ? "primary" : "");
      b.dataset.obj = String(o);
      objWrap.appendChild(b);
    });
    // Specimen buttons
    var specWrap = $(".spec-btns", body);
    Object.keys(SPECIMENS).forEach(function (id) {
      var b = btn(SPECIMENS[id].name, function () { st.specimen = id; st.quizFb = ""; update(); }, id === st.specimen ? "primary" : "");
      b.dataset.specimen = id;
      specWrap.appendChild(b);
    });
    // Sliders
    function wireSlider(cls, valCls, key, suffix) {
      var inp = $(cls, body);
      inp.addEventListener("input", function () {
        st[key] = parseInt(inp.value, 10);
        $(valCls, body).textContent = inp.value + (suffix || "");
        update();
      });
    }
    wireSlider(".in-coarse", ".v-coarse", "coarse");
    wireSlider(".in-fine", ".v-fine", "fine");
    wireSlider(".in-illum", ".v-illum", "illum", "%");
    // Stage arrows
    $all("[data-move]", body).forEach(function (b) {
      b.addEventListener("click", function () {
        var m = b.dataset.move;
        if (m === "centre") { st.sx = 0; st.sy = 0; }
        else { var d = m.split(","); st.sx = Math.max(-4, Math.min(4, st.sx + parseInt(d[0], 10))); st.sy = Math.max(-4, Math.min(4, st.sy + parseInt(d[1], 10))); }
        update();
      });
    });
    // Quiz
    $(".quiz-toggle", body).addEventListener("click", function () {
      st.quiz = !st.quiz; st.quizFb = "";
      this.textContent = st.quiz ? "Show the specimen name" : "🔍 Quiz me — hide the specimen name";
      update();
    });

    function update() {
      var mag = Models.totalMagnification(st.obj);
      var blur = Models.focusBlurPx(st.coarse, st.fine);
      var focus = Models.focusState(st.coarse, st.fine);
      var illum = Models.illuminationState(st.illum);
      var spec = SPECIMENS[st.specimen];
      molSync('microscope', { objective: st.obj, specimen: spec.name, mag: mag });
      // Objective + specimen button highlights
      $all("[data-obj]", body).forEach(function (b) { b.classList.toggle("primary", parseInt(b.dataset.obj, 10) === st.obj); });
      $all("[data-specimen]", body).forEach(function (b) { b.classList.toggle("primary", b.dataset.specimen === st.specimen); });
      // View: scale with magnification, translate with the stage, blur with
      // focus and brightness with illumination.
      var inner = $(".ins-scope-inner", body);
      var scale = Math.max(0.3, Math.min(1.6, Math.sqrt(mag / 40)));
      inner.innerHTML = spec.svg();
      inner.style.transform = "translate(" + (-st.sx * 18) + "px," + (-st.sy * 18) + "px) scale(" + scale.toFixed(2) + ")";
      inner.style.filter = "blur(" + blur.toFixed(1) + "px) brightness(" + (st.illum / 50).toFixed(2) + ")";
      $(".stage-pos", body).textContent = "Stage: x " + st.sx + ", y " + st.sy + " (each step moves the field of view)";
      $(".spec-name", body).innerHTML = st.quiz
        ? "<strong>Unknown specimen</strong> — use the quiz below to identify it."
        : "<strong>Specimen:</strong> " + esc(spec.name);
      var res = 0.2 * (40 / st.obj);
      $(".ins-out", body).innerHTML =
        "Total magnification: <strong>" + st.obj + "× objective × 10× eyepiece = " + mag + "×</strong><br>" +
        "Field of view ≈ <strong>" + fmt(Models.fieldOfViewUm(mag), 0) + " µm</strong> across (model: 18 mm field number ÷ magnification)<br>" +
        "Practical resolution at this objective ≈ <strong>" + fmt(Math.max(0.2, res), 2) + " µm</strong> — bacteria (~1 µm) " + (st.obj >= 40 ? "are visible" : "are hard to see") + ", viruses (~0.1 µm) are not.<br>" +
        "Focus: <strong>" + focus + "</strong> (blur " + fmt(blur, 1) + " px — coarse " + st.coarse + ", fine " + st.fine + "; sharp is near 50/50)" +
        (focus === "sharp" ? " ✓" : " — turn the focus knobs towards 50 to sharpen the image.") + "<br>" +
        "Illumination: <strong>" + st.illum + "% — " + illum + "</strong>" +
        (illum === "too dim" ? " — raise the light to see the specimen." : illum === "washed out" ? " — lower the light; the view is overexposed." : "") + "<br>" +
        "Labelled structures in this view: <strong>" + spec.structures.join(", ") + "</strong><br>" +
        "<span class=\"muted\">" + esc(spec.hint) + "</span>";
      // Quiz area
      var qa = $(".quiz-area", body);
      if (!st.quiz) { qa.innerHTML = ""; return; }
      var html = '<p><strong>What specimen is this?</strong> Look at the shape, the cell walls and the colour, then choose.</p><div class="row">';
      Object.keys(SPECIMENS).forEach(function (id) {
        html += '<button type="button" class="btn" data-quiz="' + id + '">' + esc(SPECIMENS[id].name) + "</button>";
      });
      html += '</div><p class="quiz-fb" style="margin-top:8px">' + st.quizFb + "</p>";
      qa.innerHTML = html;
      $all("[data-quiz]", qa).forEach(function (b) {
        b.addEventListener("click", function () {
          var id = b.dataset.quiz;
          st.quizFb = id === st.specimen
            ? "✓ Correct — this is <strong>" + esc(spec.name) + "</strong>. " + esc(spec.hint)
            : "✗ Not quite — that specimen looks different. Compare: " + esc(SPECIMENS[id].hint) + " This view shows " + esc(spec.name.toLowerCase()) + ".";
          update();
        });
      });
    }
    update();
  }

  // ================= Micropipette (deepened) =================
  var TUBE_CAP_UL = 1500;
  function openPipette() {
    var st = { model: "P200", vol: 100, tip: false, tipVol: 0, source: TUBE_CAP_UL, dests: [0, 0, 0], destSel: 0, totalAsp: 0, totalDisp: 0, fb: "" };
    var sh = shell("💉 Micropipette",
      "Air-displacement pipette. The dial volume is the volume drawn and dispensed. Model assumes correct technique (slow release, tip immersed, no air bubbles) and 1.5 mL tubes.",
      "pipette",
      function () {
        return "Micropipette " + st.model + " (range " + Models.PIPETTES[st.model].min + "–" + Models.PIPETTES[st.model].max + " µL)\n" +
          "Dial volume: " + st.vol + " µL · Tip: " + (st.tip ? "attached" : "none") + " · In tip now: " + st.tipVol + " µL\n" +
          "Total aspirated: " + st.totalAsp + " µL · Total dispensed: " + st.totalDisp + " µL\n" +
          "Source tube: " + st.source + " µL left · Destination A/B/C: " + st.dests.join(" / ") + " µL";
      });
    var body = sh.body;
    body.innerHTML =
      '<div class="row" style="margin:6px 0"><strong>Pipette:</strong> <span class="model-btns"></span></div>' +
      '<div style="margin:10px 0"><label>Dial volume: <strong class="v-vol">100 µL</strong></label><br>' +
      '<input type="range" class="in-vol" min="20" max="200" step="1" value="100" style="width:280px;max-width:100%;"> ' +
      '<input type="number" class="in-vol-num" min="0" max="1000" step="1" value="100" style="width:90px;" aria-label="Volume in microlitres"> µL</div>' +
      '<div class="row" style="margin:10px 0"><span class="tip-status"></span> ' +
      '<button type="button" class="btn tip-attach">Attach tip</button>' +
      '<button type="button" class="btn tip-eject">Eject tip</button></div>' +
      '<div class="row" style="align-items:flex-end">' +
      '<div><div class="ins-tube"><div class="ins-tube-fill tube-source"></div></div><div class="ins-tube-label">Source<br><span class="tube-source-vol"></span></div></div>' +
      '<div><div class="ins-tube"><div class="ins-tube-fill tube-dest" data-dest="0"></div></div><div class="ins-tube-label">Tube A<br><span class="tube-dest-vol" data-dest="0"></span></div></div>' +
      '<div><div class="ins-tube"><div class="ins-tube-fill tube-dest" data-dest="1"></div></div><div class="ins-tube-label">Tube B<br><span class="tube-dest-vol" data-dest="1"></span></div></div>' +
      '<div><div class="ins-tube"><div class="ins-tube-fill tube-dest" data-dest="2"></div></div><div class="ins-tube-label">Tube C<br><span class="tube-dest-vol" data-dest="2"></span></div></div></div>' +
      '<div class="row" style="margin:10px 0"><strong>Dispense into:</strong> <span class="dest-btns"></span></div>' +
      '<div class="row" style="margin:10px 0"><button type="button" class="btn primary act-asp">Aspirate</button>' +
      '<button type="button" class="btn primary act-disp">Dispense</button>' +
      '<button type="button" class="btn act-reset">Reset tubes &amp; totals</button></div>' +
      '<div class="ins-out" style="border:2px solid #2a7fff;border-radius:10px;padding:14px;margin-top:12px;background:#1a2f3d;color:#F5F7FA;"></div>' +
      '<p class="pip-fb" style="margin-top:10px"></p>';

    var modelWrap = $(".model-btns", body);
    Object.keys(Models.PIPETTES).forEach(function (m) {
      var r = Models.PIPETTES[m];
      var b = btn(m + " (" + r.min + "–" + r.max + " µL)", function () {
        st.model = m;
        var range = Models.PIPETTES[m];
        st.vol = Math.max(range.min, Math.min(range.max, st.vol));
        st.fb = "Switched to " + m + " — range " + range.min + "–" + range.max + " µL. Dial set to " + st.vol + " µL.";
        update();
      }, m === st.model ? "primary" : "");
      b.dataset.model = m;
      modelWrap.appendChild(b);
    });
    var destWrap = $(".dest-btns", body);
    ["A", "B", "C"].forEach(function (name, i) {
      var b = btn("Tube " + name, function () { st.destSel = i; update(); }, i === 0 ? "primary" : "");
      b.dataset.dest = String(i);
      destWrap.appendChild(b);
    });

    var slider = $(".in-vol", body), numIn = $(".in-vol-num", body);
    slider.addEventListener("input", function () { st.vol = parseInt(slider.value, 10); st.fb = ""; update(); });
    numIn.addEventListener("input", function () {
      var v = parseFloat(numIn.value);
      if (!isNaN(v)) { st.vol = v; st.fb = ""; update(); }
    });
    $(".tip-attach", body).addEventListener("click", function () {
      if (st.tip) { st.fb = "A tip is already attached."; }
      else { st.tip = true; st.fb = "Tip attached ✓ — you can aspirate now."; }
      update();
    });
    $(".tip-eject", body).addEventListener("click", function () {
      if (!st.tip) { st.fb = "No tip attached."; }
      else if (st.tipVol > 0) { st.fb = "⚠️ The tip still holds " + st.tipVol + " µL — dispense it into a tube first, never eject a full tip over the bench."; }
      else { st.tip = false; st.fb = "Tip ejected into the sharps bin."; }
      update();
    });
    $(".act-asp", body).addEventListener("click", function () {
      var range = Models.PIPETTES[st.model];
      if (!st.tip) { st.fb = "⚠️ No tip attached — attach a tip before aspirating. Never pipette without a tip."; }
      else if (!Models.pipetteInRange(st.model, st.vol)) { st.fb = "⚠️ " + st.vol + " µL is outside the " + st.model + " range (" + range.min + "–" + range.max + " µL). Adjust the dial or choose a different pipette."; }
      else if (st.tipVol > 0) { st.fb = "⚠️ The tip already holds " + st.tipVol + " µL — dispense it before aspirating again."; }
      else if (st.source < st.vol) { st.fb = "⚠️ Only " + st.source + " µL left in the source tube — not enough for " + st.vol + " µL."; }
      else {
        st.source -= st.vol; st.tipVol = st.vol; st.totalAsp += st.vol;
        st.fb = "✓ Aspirated " + st.vol + " µL into the tip. Source tube: " + st.source + " µL left.";
      }
      update();
    });
    $(".act-disp", body).addEventListener("click", function () {
      if (!st.tip) { st.fb = "⚠️ No tip attached — nothing to dispense."; }
      else if (st.tipVol === 0) { st.fb = "⚠️ The tip is empty — aspirate first."; }
      else if (st.dests[st.destSel] + st.tipVol > TUBE_CAP_UL) { st.fb = "⚠️ Tube " + "ABC"[st.destSel] + " would overflow (" + (st.dests[st.destSel] + st.tipVol) + " µL > " + TUBE_CAP_UL + " µL capacity)."; }
      else {
        st.dests[st.destSel] += st.tipVol; st.totalDisp += st.tipVol;
        st.fb = "✓ Dispensed " + st.tipVol + " µL into Tube " + "ABC"[st.destSel] + ".";
        st.tipVol = 0;
      }
      update();
    });
    $(".act-reset", body).addEventListener("click", function () {
      st.source = TUBE_CAP_UL; st.dests = [0, 0, 0]; st.tipVol = 0; st.totalAsp = 0; st.totalDisp = 0; st.fb = "Tubes refilled, totals reset.";
      update();
    });

    function update() {
      var range = Models.PIPETTES[st.model];
      $all("[data-model]", body).forEach(function (b) { b.classList.toggle("primary", b.dataset.model === st.model); });
      $all("[data-dest]", destWrap).forEach(function (b) { b.classList.toggle("primary", parseInt(b.dataset.dest, 10) === st.destSel); });
      slider.min = range.min; slider.max = range.max;
      if (parseInt(slider.value, 10) !== st.vol) slider.value = Math.max(range.min, Math.min(range.max, st.vol));
      numIn.value = st.vol;
      $(".v-vol", body).textContent = st.vol + " µL";
      $(".tip-status", body).innerHTML = st.tip
        ? "Tip: <strong>attached" + (st.tipVol > 0 ? " — holding " + st.tipVol + " µL" : " — empty") + "</strong>"
        : "Tip: <strong>none attached</strong>";
      $(".tube-source", body).style.height = (st.source / TUBE_CAP_UL * 100).toFixed(1) + "%";
      $(".tube-source-vol", body).textContent = st.source + " µL";
      $all(".tube-dest", body).forEach(function (f) {
        f.style.height = (st.dests[parseInt(f.dataset.dest, 10)] / TUBE_CAP_UL * 100).toFixed(1) + "%";
      });
      $all(".tube-dest-vol", body).forEach(function (s) {
        s.textContent = st.dests[parseInt(s.dataset.dest, 10)] + " µL";
      });
      var inRange = Models.pipetteInRange(st.model, st.vol);
      var rangeNote;
      if (!inRange) rangeNote = "⚠️ <strong>Outside the " + st.model + " range (" + range.min + "–" + range.max + " µL)</strong> — aspirating is blocked. Use " + (st.vol < range.min ? "a smaller pipette (P20)" : "a larger pipette (P1000)") + " for this volume.";
      else if (st.vol <= range.min + 0.1 * (range.max - range.min) || st.vol >= range.max - 0.1 * (range.max - range.min)) rangeNote = "Near the end of the " + st.model + " range — accuracy is best in the middle of a pipette's range.";
      else rangeNote = "Within the " + st.model + " range (" + range.min + "–" + range.max + " µL).";
      $(".ins-out", body).innerHTML =
        "Pipette: <strong>" + st.model + "</strong> · Dial volume: <strong>" + st.vol + " µL</strong> (" + fmt(st.vol / 1000, 3) + " mL)<br>" +
        rangeNote + "<br>" +
        "In tip now: <strong>" + st.tipVol + " µL</strong> · Total aspirated: <strong>" + st.totalAsp + " µL</strong> · Total dispensed: <strong>" + st.totalDisp + " µL</strong><br>" +
        "Dispensing into: <strong>Tube " + "ABC"[st.destSel] + "</strong> (" + st.dests[st.destSel] + " µL in it)";
      $(".pip-fb", body).innerHTML = st.fb;
    }
    update();
  }

  // ================= Titration (deepened) =================
  // Model: 25.0 mL of 0.1 M HCl in the flask, titrated with 0.1 M NaOH.
  // Equivalence at 25.0 mL. Phenolphthalein turns pink above pH ≈ 8.2.
  var TITR = { acidMl: 25.0, acidM: 0.1, baseM: 0.1 };
  function openTitration() {
    var st = { v: 0, log: [{ v: 0, ph: Models.titrPH(0, TITR.acidMl, TITR.acidM, TITR.baseM) }], endpoint: null, calcFb: "" };
    var eq = Models.equivalenceVolume(TITR.acidMl, TITR.acidM, TITR.baseM);
    var sh = shell("🧪 Titration",
      TITR.acidMl + " mL of " + TITR.acidM + " M HCl titrated with " + TITR.baseM + " M NaOH. pH = −log₁₀[H⁺] before equivalence, 7.0 at " + fmt(eq, 1) + " mL, basic after (pH = 14 + log₁₀[OH⁻]). One drop = " + Models.DROP_ML + " mL. Phenolphthalein turns pink above pH ≈ 8.2.",
      "titration",
      function () {
        var lines = ["Titration — " + TITR.acidMl + " mL of " + TITR.acidM + " M HCl vs " + TITR.baseM + " M NaOH",
          "NaOH added: " + fmt(st.v, 2) + " mL · pH: " + fmt(Models.titrPH(st.v, TITR.acidMl, TITR.acidM, TITR.baseM)),
          "Equivalence point: " + fmt(eq, 1) + " mL (pH 7.0)"];
        if (st.endpoint != null) lines.push("Recorded endpoint: " + fmt(st.endpoint, 2) + " mL (difference from equivalence: " + fmt(st.endpoint - eq, 2) + " mL)");
        lines.push("Readings (volume mL, pH):");
        st.log.forEach(function (r) { lines.push("  " + fmt(r.v, 2) + " mL — pH " + fmt(r.ph)); });
        return lines.join("\n");
      }, "titration");
    var body = sh.body;
    body.innerHTML =
      '<div class="row" style="align-items:flex-start">' +
      '<div style="flex:none;width:150px"><div class="ins-flask"><div class="ins-flask-liquid"></div></div><div class="ins-flask-label">Erlenmeyer flask<br><span class="flask-state"></span></div></div>' +
      '<div style="flex:1;min-width:220px"><div class="ins-out" style="border:2px solid #2a7fff;border-radius:10px;padding:14px;background:#1a2f3d;color:#F5F7FA;"></div></div></div>' +
      '<div class="row" style="margin:12px 0"><button type="button" class="btn primary act-drop">Add 1 drop (' + Models.DROP_ML + ' mL)</button>' +
      '<button type="button" class="btn act-stream">Add 1.0 mL (stream)</button>' +
      '<button type="button" class="btn act-reset">Reset titration</button></div>' +
      '<div class="titr-curve"></div>' +
      '<h3 style="margin-top:14px">Endpoint</h3>' +
      '<p class="muted">Phenolphthalein turns pink above pH ≈ 8.2 — just <em>after</em> the equivalence point. When the flask first stays pink, record the volume.</p>' +
      '<div class="row"><button type="button" class="btn act-endpoint">Record endpoint volume</button><span class="endpoint-out"></span></div>' +
      '<h3 style="margin-top:14px">Measurement log</h3>' +
      '<div class="titr-log" style="max-height:180px;overflow-y:auto"></div>' +
      '<div class="row" style="margin-top:8px"><button type="button" class="btn act-save-log">💾 Save log to Notebook</button></div>' +
      '<h3 style="margin-top:14px">Calculation exercise — find the unknown acid concentration</h3>' +
      '<p class="muted">You titrated ' + TITR.acidMl + ' mL of an HCl solution of <strong>unknown</strong> concentration with ' + TITR.baseM + ' M NaOH. At the endpoint, moles NaOH = moles HCl, so C<sub>acid</sub> × V<sub>acid</sub> = C<sub>base</sub> × V<sub>endpoint</sub>.</p>' +
      '<div class="row"><label>Endpoint volume (mL): <input type="number" class="calc-endpoint" step="0.05" min="0" max="50" style="width:110px"></label>' +
      '<label>Your calculated C<sub>acid</sub> (mol/L): <input type="number" class="calc-answer" step="0.001" min="0" max="1" style="width:110px"></label>' +
      '<button type="button" class="btn primary calc-check">Check my calculation</button></div>' +
      '<p class="calc-fb" style="margin-top:8px"></p>';

    function addVolume(dv) {
      st.v = Math.min(50, Math.round((st.v + dv) * 100) / 100);
      st.log.push({ v: st.v, ph: Models.titrPH(st.v, TITR.acidMl, TITR.acidM, TITR.baseM) });
      update();
    }
    $(".act-drop", body).addEventListener("click", function () { addVolume(Models.DROP_ML); });
    $(".act-stream", body).addEventListener("click", function () { addVolume(1.0); });
    $(".act-reset", body).addEventListener("click", function () {
      st.v = 0; st.endpoint = null; st.calcFb = "";
      st.log = [{ v: 0, ph: Models.titrPH(0, TITR.acidMl, TITR.acidM, TITR.baseM) }];
      update();
    });
    $(".act-endpoint", body).addEventListener("click", function () {
      st.endpoint = st.v;
      var diff = st.endpoint - eq;
      $(".endpoint-out", body).innerHTML = "Endpoint recorded: <strong>" + fmt(st.endpoint, 2) + " mL</strong> — " +
        (Math.abs(diff) <= 0.1 ? "🎯 Spot on: within 0.1 mL of the equivalence point (" + fmt(eq, 1) + " mL)." :
          diff < 0 ? "You stopped " + fmt(-diff, 2) + " mL <em>before</em> the equivalence point (" + fmt(eq, 1) + " mL) — the indicator had not turned pink yet." :
          "You went " + fmt(diff, 2) + " mL <em>past</em> the equivalence point (" + fmt(eq, 1) + " mL) — the pink appeared earlier; overshooting overestimates the acid concentration by " + fmt(Math.abs(diff) / eq * 100, 1) + "%.");
      var ce = $(".calc-endpoint", body);
      if (ce) ce.value = fmt(st.endpoint, 2);
      update();
    });
    $(".act-save-log", body).addEventListener("click", function () {
      var lines = ["Titration log — " + TITR.acidMl + " mL of " + TITR.acidM + " M HCl vs " + TITR.baseM + " M NaOH (equivalence " + fmt(eq, 1) + " mL)"];
      st.log.forEach(function (r) { lines.push(fmt(r.v, 2) + " mL — pH " + fmt(r.ph)); });
      if (st.endpoint != null) lines.push("Recorded endpoint: " + fmt(st.endpoint, 2) + " mL");
      L.saveNote("Titration — measurement log", lines.join("\n"));
    });
    $(".calc-check", body).addEventListener("click", function () {
      var ep = parseFloat($(".calc-endpoint", body).value);
      var ans = parseFloat($(".calc-answer", body).value);
      if (isNaN(ep) || ep <= 0) { st.calcFb = "Enter the endpoint volume first — record it above, or type the volume where the flask first stayed pink."; }
      else if (isNaN(ans)) { st.calcFb = "Enter your calculated concentration in mol/L."; }
      else {
        var expected = Models.unknownAcidConc(ep, TITR.baseM, TITR.acidMl);
        var working = "Working: C<sub>acid</sub> = C<sub>base</sub> × V<sub>endpoint</sub> ÷ V<sub>acid</sub> = " + TITR.baseM + " × " + fmt(ep, 2) + " ÷ " + TITR.acidMl + " = <strong>" + fmt(expected, 3) + " mol/L</strong>.";
        st.calcFb = Math.abs(ans - expected) <= 0.005
          ? "✓ Correct — " + working + (Math.abs(ep - eq) <= 0.1 ? " And your endpoint was spot on, so this is the true concentration (0.100 mol/L in this model)." : " Note: your endpoint was " + fmt(ep - eq, 2) + " mL from the true equivalence point, so this answer carries that error — repeat the titration for a better value.")
          : "✗ Not quite — " + working + " Your answer was " + fmt(ans, 3) + " mol/L. Check the rearrangement: C<sub>acid</sub> = C<sub>base</sub> × V<sub>endpoint</sub> ÷ V<sub>acid</sub>.";
      }
      update();
    });

    function curveSVG() {
      var W = 520, H = 260, L = 40, R = 10, T = 14, B = 30;
      function X(v) { return L + (v / 50) * (W - L - R); }
      function Y(ph) { return H - B - (ph / 14) * (H - T - B); }
      var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-width:520px;background:#0B141A;border:1px solid #30434C;border-radius:10px" role="img" aria-label="Titration curve: pH versus NaOH added">';
      s += '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '" stroke="#94A3B8"/>';
      s += '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '" stroke="#94A3B8"/>';
      [0, 7, 14].forEach(function (ph) { s += '<text x="6" y="' + (Y(ph) + 4) + '" font-size="11" fill="#94A3B8">' + ph + "</text>"; });
      [0, 25, 50].forEach(function (v) { s += '<text x="' + (X(v) - 8) + '" y="' + (H - 10) + '" font-size="11" fill="#94A3B8">' + v + "</text>"; });
      s += '<text x="' + (W / 2 - 60) + '" y="' + (H - 0) + '" font-size="11" fill="#94A3B8"></text>';
      s += '<text x="' + (L + 4) + '" y="' + (T + 2) + '" font-size="11" fill="#94A3B8">pH</text>';
      // Equivalence marker
      s += '<line x1="' + X(eq) + '" y1="' + T + '" x2="' + X(eq) + '" y2="' + (H - B) + '" stroke="#F3B96B" stroke-dasharray="5,4"/>';
      s += '<text x="' + (X(eq) + 6) + '" y="' + (T + 12) + '" font-size="11" fill="#F3B96B">Equivalence ' + fmt(eq, 1) + ' mL, pH 7.0</text>';
      s += '<circle cx="' + X(eq) + '" cy="' + Y(7) + '" r="5" fill="#F3B96B"/>';
      // Logged points
      var pts = st.log.map(function (r) { return X(r.v).toFixed(1) + "," + Y(r.ph).toFixed(1); }).join(" ");
      if (st.log.length > 1) s += '<polyline points="' + pts + '" fill="none" stroke="#46E8B1" stroke-width="2"/>';
      st.log.forEach(function (r) { s += '<circle cx="' + X(r.v).toFixed(1) + '" cy="' + Y(r.ph).toFixed(1) + '" r="3" fill="#46E8B1"/>'; });
      s += "</svg>";
      return s;
    }

    function update() {
      var ph = Models.titrPH(st.v, TITR.acidMl, TITR.acidM, TITR.baseM);
      molSync('titration', { v: st.v, ph: ph });
      var pink = ph > 8.2;
      var liquid = $(".ins-flask-liquid", body);
      liquid.style.background = pink ? "#f7a8c4" : "#cfe8ef";
      liquid.style.opacity = pink ? "0.95" : "0.45";
      $(".flask-state", body).textContent = pink ? "PINK — phenolphthalein, pH " + fmt(ph) : "Colourless — pH " + fmt(ph);
      $(".ins-out", body).innerHTML =
        "NaOH added: <strong>" + fmt(st.v, 2) + " mL</strong> &nbsp;·&nbsp; pH: <strong>" + fmt(ph) + "</strong><br>" +
        (Math.abs(st.v - eq) < 0.05 ? "🎯 At the equivalence point (" + fmt(eq, 1) + " mL): moles NaOH = moles HCl = 2.50 mmol, pH = 7.0." :
          st.v < eq ? "Before equivalence: excess H⁺ remains, pH &lt; 7. " + fmt(eq - st.v, 2) + " mL to go." :
          "Past equivalence: excess OH⁻, pH &gt; 7. Phenolphthalein: " + (pink ? "PINK ✓ — record the endpoint now." : "colourless")) + "<br>" +
        "Moles HCl initially: 0.1 M × 25.0 mL = 2.50 mmol. Moles NaOH added: " + fmt(0.1 * st.v, 2) + " mmol.";
      $(".titr-curve", body).innerHTML = curveSVG() + '<p class="muted" style="margin:6px 0">Live titration curve — one point per addition. The gold line marks the equivalence point (' + fmt(eq, 1) + ' mL, pH 7.0).</p>';
      var rows = st.log.slice(-12).map(function (r) {
        return "<tr><td>" + fmt(r.v, 2) + "</td><td>" + fmt(r.ph) + "</td></tr>";
      }).join("");
      $(".titr-log", body).innerHTML = '<table><tr><th>NaOH added (mL)</th><th>pH</th></tr>' + rows + "</table>" +
        (st.log.length > 12 ? '<p class="muted">Showing the last 12 of ' + st.log.length + ' readings.</p>' : '<p class="muted">' + st.log.length + ' reading(s) logged.</p>');
      if (st.endpoint == null) { $(".endpoint-out", body).innerHTML = ""; }
      else if (!$(".endpoint-out", body).innerHTML) {
        $(".endpoint-out", body).innerHTML = "Endpoint recorded: <strong>" + fmt(st.endpoint, 2) + " mL</strong> (equivalence " + fmt(eq, 1) + " mL).";
      }
      var cf = $(".calc-fb", body);
      if (cf) cf.innerHTML = st.calcFb;
    }
    update();
  }

  // ================= Gel Electrophoresis (deepened) =================
  var GEL_SAMPLES = {
    ladder: { name: "DNA ladder", frags: [100, 250, 500, 750, 1000, 1500, 2000, 3000] },
    pcr: { name: "PCR product", frags: [450] },
    plasmid: { name: "Plasmid digest", frags: [1200, 2800] },
    genomic: { name: "Genomic DNA", frags: [5000] },
    digest: { name: "Restriction digest", frags: [200, 650, 1800] },
    empty: { name: "— empty —", frags: [] }
  };
  var GEL_LANES = 5;
  function openGel() {
    var st = {
      lanes: [
        { sample: "ladder", loaded: true, note: "" },
        { sample: "pcr", loaded: false, note: "" },
        { sample: "plasmid", loaded: false, note: "" },
        { sample: "genomic", loaded: false, note: "" },
        { sample: "digest", loaded: false, note: "" }
      ],
      run: false, estimate: "", q1Fb: "", q2Fb: ""
    };
    var sh = shell("🧬 Gel Electrophoresis",
      "Migration distance ≈ 95 − 38·log₁₀(size in bp) — smaller fragments migrate further. Model calibrated so 100 bp → ~95 units and 1000 bp → ~57 units on a 0–100 gel. Assumes constant voltage and a standard agarose gel.",
      "gel",
      function () {
        var lines = ["Gel electrophoresis — migration distance = 95 − 38·log₁₀(bp/100)"];
        st.lanes.forEach(function (lane, i) {
          if (!lane.loaded) { lines.push("Lane " + (i + 1) + ": empty"); return; }
          var s = GEL_SAMPLES[lane.sample];
          lines.push("Lane " + (i + 1) + " — " + s.name + ": " + s.frags.map(function (bp) { return bp + " bp → " + fmt(Models.gelDistance(bp), 1); }).join(", ") + (lane.note ? " | Note: " + lane.note : ""));
        });
        if (st.estimate) lines.push(st.estimate.replace(/<[^>]+>/g, ""));
        return lines.join("\n");
      }, "gel");
    var body = sh.body;
    body.innerHTML =
      '<h3 style="margin-top:4px">Load the lanes</h3>' +
      '<p class="muted">Choose a sample for each lane, then press Load. Lane 1 starts with the ladder — band sizes are estimated against it.</p>' +
      '<div class="gel-setup"></div>' +
      '<div class="row" style="margin:10px 0"><button type="button" class="btn primary act-run">▶ Run gel</button>' +
      '<button type="button" class="btn act-reset-gel">Reset gel</button></div>' +
      '<div class="ins-gel"></div>' +
      '<p class="gel-estimate" style="margin-top:10px"></p>' +
      '<div class="gel-questions" style="margin-top:12px"></div>';

    function setupHTML() {
      var html = "";
      st.lanes.forEach(function (lane, i) {
        html += '<div class="row" style="margin:6px 0"><strong>Lane ' + (i + 1) + ':</strong> ' +
          '<select data-lane="' + i + '" style="max-width:220px">' +
          Object.keys(GEL_SAMPLES).map(function (k) {
            return '<option value="' + k + '"' + (lane.sample === k ? " selected" : "") + ">" + GEL_SAMPLES[k].name + "</option>";
          }).join("") + "</select> " +
          '<button type="button" class="btn" data-load="' + i + '">Load</button> ' +
          '<span class="lane-status" data-status="' + i + '">' + (lane.loaded ? "Loaded: " + GEL_SAMPLES[lane.sample].name : "Empty") + "</span> " +
          '<input type="text" data-note="' + i + '" placeholder="Note for lane ' + (i + 1) + ' (optional)" value="' + esc(lane.note) + '" style="max-width:220px"></div>';
      });
      return html;
    }
    function renderSetup() {
      $(".gel-setup", body).innerHTML = setupHTML();
      $all("[data-load]", body).forEach(function (b) {
        b.addEventListener("click", function () {
          var i = parseInt(b.dataset.load, 10);
          var sel = $('select[data-lane="' + i + '"]', body);
          var key = sel ? sel.value : "empty";
          st.lanes[i].sample = key;
          st.lanes[i].loaded = key !== "empty";
          st.run = false; st.estimate = ""; st.q1Fb = ""; st.q2Fb = "";
          renderAll();
        });
      });
      $all("[data-note]", body).forEach(function (inp) {
        inp.addEventListener("input", function () {
          st.lanes[parseInt(inp.dataset.note, 10)].note = inp.value;
          renderGelLabels();
        });
      });
    }
    function laneX(i) { return 8 + i * 19; } // % left of lane i
    function renderGel() {
      var gel = $(".ins-gel", body);
      var html = '<div class="ins-gel-wells">' + st.lanes.map(function (lane, i) {
        return '<div class="ins-gel-well" style="left:' + laneX(i) + '%">' + (lane.loaded ? GEL_SAMPLES[lane.sample].name : "empty") + "</div>";
      }).join("") + "</div>";
      st.lanes.forEach(function (lane, i) {
        if (!lane.loaded) return;
        var s = GEL_SAMPLES[lane.sample];
        s.frags.forEach(function (bp) {
          var d = Models.gelDistance(bp);
          var top = st.run ? (34 + d / 100 * 240) : 30;
          html += '<div class="gel-band" data-lane="' + i + '" data-bp="' + bp + '" data-d="' + fmt(d, 1) + '" ' +
            'style="left:' + laneX(i) + '%;top:' + top.toFixed(1) + 'px" title="' + bp + ' bp"></div>';
        });
        if (lane.sample === "ladder") {
          s.frags.forEach(function (bp) {
            var d = Models.gelDistance(bp);
            html += '<div class="gel-ladder-label" style="left:' + (laneX(i) + 13) + '%;top:' + (34 + d / 100 * 240).toFixed(1) + 'px">' + bp + " bp</div>";
          });
        }
      });
      html += '<div class="ins-gel-labels">' + st.lanes.map(function (lane, i) {
        return '<div class="ins-gel-lane-label" style="left:' + laneX(i) + '%">Lane ' + (i + 1) + "<br>" + (lane.loaded ? esc(GEL_SAMPLES[lane.sample].name) : "empty") + (lane.note ? "<br><em>“" + esc(lane.note) + "”</em>" : "") + "</div>";
      }).join("") + "</div>";
      gel.innerHTML = html;
      $all(".gel-band", gel).forEach(function (band) {
        band.addEventListener("click", function () { estimateBand(band); });
      });
    }
    function renderGelLabels() {
      // Re-render only the lane labels (annotations) without moving bands.
      $all(".ins-gel-lane-label", body).forEach(function (lab, i) {
        var lane = st.lanes[i];
        lab.innerHTML = "Lane " + (i + 1) + "<br>" + (lane.loaded ? esc(GEL_SAMPLES[lane.sample].name) : "empty") + (lane.note ? "<br><em>“" + esc(lane.note) + "”</em>" : "");
      });
    }
    function ladderBps() {
      for (var i = 0; i < st.lanes.length; i++) {
        if (st.lanes[i].loaded && st.lanes[i].sample === "ladder") return GEL_SAMPLES.ladder.frags;
      }
      return null;
    }
    function estimateBand(band) {
      var bp = parseInt(band.dataset.bp, 10), d = parseFloat(band.dataset.d), lane = parseInt(band.dataset.lane, 10);
      var ladder = ladderBps();
      if (!st.run) { st.estimate = "Run the gel first — bands only migrate once the gel is running."; }
      else if (!ladder) { st.estimate = "⚠️ No ladder loaded — load the DNA ladder in a lane first. Band sizes are estimated against the ladder, not guessed."; }
      else {
        var est = Models.estimateSizeFromLadder(d, ladder);
        st.estimate = "Lane " + (lane + 1) + " band at distance " + fmt(d, 1) + " — estimated size from the ladder: <strong>≈ " + Math.round(est.bp) + " bp</strong>" +
          (est.extrapolated ? " (outside the ladder range — treat as approximate)" : "") +
          " · True size in this model: <strong>" + bp + " bp</strong>" +
          (Math.abs(est.bp - bp) / bp <= 0.02 ? " ✓ — the estimate matches the model." : " — the estimate is " + fmt(Math.abs(est.bp - bp) / bp * 100, 1) + "% off; check the two ladder bands bracketing it.");
      }
      $(".gel-estimate", body).innerHTML = st.estimate;
    }
    function renderQuestions() {
      var q = $(".gel-questions", body);
      if (!st.run) { q.innerHTML = ""; return; }
      var loaded = st.lanes.map(function (lane, i) { return { i: i, lane: lane, frags: lane.loaded ? GEL_SAMPLES[lane.sample].frags : [] }; })
        .filter(function (x) { return x.frags.length > 0; });
      if (loaded.length < 2) {
        q.innerHTML = '<p class="muted">Load at least two samples with bands to answer the interpretation questions.</p>';
        return;
      }
      var largest = loaded.slice().sort(function (a, b) { return Math.max.apply(null, b.frags) - Math.max.apply(null, a.frags); })[0];
      var most = loaded.slice().sort(function (a, b) { return b.frags.length - a.frags.length; })[0];
      var mostMax = most.frags.length;
      function qHTML(qid, text, correctIdxs, fb) {
        var h = '<p><strong>' + text + "</strong></p><div class=\"row\">";
        loaded.forEach(function (x) {
          h += '<button type="button" class="btn" data-q="' + qid + '" data-lane="' + x.i + '">Lane ' + (x.i + 1) + " — " + esc(GEL_SAMPLES[x.lane.sample].name) + "</button>";
        });
        return h + '</div><p class="q-fb-' + qid + '" style="margin-top:6px">' + (fb || "") + "</p>";
      }
      q.innerHTML = qHTML("q1", "Q1 — Which lane has the largest DNA fragment? (The largest fragment stays closest to the well.)", [largest.i], st.q1Fb) +
        qHTML("q2", "Q2 — Which lane has the most bands?", loaded.filter(function (x) { return x.frags.length === mostMax; }).map(function (x) { return x.i; }), st.q2Fb);
      $all("[data-q]", q).forEach(function (b) {
        b.addEventListener("click", function () {
          var qid = b.dataset.q, laneIdx = parseInt(b.dataset.lane, 10);
          if (qid === "q1") {
            st.q1Fb = laneIdx === largest.i
              ? "✓ Correct — Lane " + (largest.i + 1) + " (" + GEL_SAMPLES[largest.lane.sample].name + ") has the largest fragment, " + Math.max.apply(null, largest.frags) + " bp, which migrated the least."
              : "✗ Not quite — Lane " + (laneIdx + 1) + "'s largest fragment is " + Math.max.apply(null, GEL_SAMPLES[st.lanes[laneIdx].sample].frags) + " bp, smaller than Lane " + (largest.i + 1) + "'s " + Math.max.apply(null, largest.frags) + " bp. The biggest fragment stays nearest the well.";
          } else {
            var ok = loaded.filter(function (x) { return x.frags.length === mostMax; }).some(function (x) { return x.i === laneIdx; });
            st.q2Fb = ok
              ? "✓ Correct — Lane " + (laneIdx + 1) + " has " + mostMax + " band(s), the most on this gel."
              : "✗ Not quite — Lane " + (laneIdx + 1) + " has " + GEL_SAMPLES[st.lanes[laneIdx].sample].frags.length + " band(s); the most on this gel is " + mostMax + " (Lane " + (most.i + 1) + ").";
          }
          renderQuestions();
        });
      });
    }
    function renderAll() {
      renderSetup();
      renderGel();
      $(".gel-estimate", body).innerHTML = st.estimate;
      renderQuestions();
      // Animate bands from the well to their final positions on run.
      if (st.run) {
        $all(".gel-band", body).forEach(function (band) {
          var d = parseFloat(band.dataset.d);
          band.style.top = "30px";
          setTimeout(function () { band.style.top = (34 + d / 100 * 240).toFixed(1) + "px"; }, 60);
        });
      }
    }
    $(".act-run", body).addEventListener("click", function () {
      var any = st.lanes.some(function (lane) { return lane.loaded && GEL_SAMPLES[lane.sample].frags.length > 0; });
      if (!any) { st.estimate = "⚠️ Load at least one sample with DNA first."; $(".gel-estimate", body).innerHTML = st.estimate; return; }
      st.run = true; st.estimate = "Gel running… bands migrate by size (smallest furthest). Click any band to estimate its size from the ladder.";
      (function () {
        var loaded = st.lanes.filter(function (lane) { return lane.loaded && GEL_SAMPLES[lane.sample].frags.length; });
        if (loaded.length) {
          var first = GEL_SAMPLES[loaded[0].sample];
          molSync('gel', { sample: first.name, frags: first.frags });
        }
      })();
      renderAll();
    });
    $(".act-reset-gel", body).addEventListener("click", function () {
      st.run = false; st.estimate = ""; st.q1Fb = ""; st.q2Fb = "";
      st.lanes.forEach(function (lane) { lane.loaded = false; lane.note = ""; });
      st.lanes[0].sample = "ladder"; st.lanes[0].loaded = true;
      renderAll();
    });
    renderAll();
  }

  // ================= Spectrophotometer (deepened) =================
  // Defined absorbance model: each cuvette has anchor absorbances at
  // 230 / 260 / 280 / 595 / 700 nm; values between anchors are linearly
  // interpolated. dsDNA: A260 = 1.0 ≈ 50 µg/mL, A260/A280 = 1.8 when pure.
  // BSA protein: A280 = 0.667 per mg/mL; Bradford: A595 ≈ 0.55 per mg/mL.
  // Standards carry small defined reading offsets (as real readings do),
  // so the calibration fit has R² ≈ 0.9998, not a perfect 1.000.
  function dnaAnchors(a260) {
    return [[230, a260 / 2.0], [260, a260], [280, a260 / 1.8], [595, 0], [700, 0]];
  }
  var SPECTRO_CUVETTES = {
    blank: { name: "Blank — buffer", kind: "blank" },
    std10: { name: "Standard — 10 µg/mL dsDNA", kind: "dna", c: 10, a260: 0.21, anchors: dnaAnchors(0.21) },
    std25: { name: "Standard — 25 µg/mL dsDNA", kind: "dna", c: 25, a260: 0.49, anchors: dnaAnchors(0.49) },
    std50: { name: "Standard — 50 µg/mL dsDNA", kind: "dna", c: 50, a260: 1.01, anchors: dnaAnchors(1.01) },
    std100: { name: "Standard — 100 µg/mL dsDNA", kind: "dna", c: 100, a260: 1.98, anchors: dnaAnchors(1.98) },
    unknown: { name: "Unknown dsDNA", kind: "dna", c: 37.5, a260: 0.75, anchors: dnaAnchors(0.75) },
    bsa: { name: "BSA protein — 1.5 mg/mL", kind: "protein", c: 1.5, anchors: [[230, 1.60], [260, 0.57], [280, 1.00], [595, 0.83], [700, 0]] }
  };
  var WL_PRESETS = {
    260: "260 nm — nucleic acids. DNA/RNA bases absorb most strongly here; use 260 nm to measure DNA concentration.",
    280: "280 nm — protein. Tryptophan and tyrosine absorb here; use 280 nm to measure protein, or with 260 nm for the A260/A280 purity ratio.",
    595: "595 nm — Bradford assay. Coomassie dye bound to protein absorbs here; use 595 nm for protein by the Bradford method (DNA does not absorb here)."
  };
  function openSpectro() {
    var st = { lambda: 260, blanked: false, blankLambda: null, cuvette: "blank", lastA: null, lastRead: "", cal: null, calFb: "" };
    var EPS_DNA = 0.020; // (µg/mL)⁻¹·cm⁻¹ at 260 nm: A260 = 1.0 ≈ 50 µg/mL
    var EPS_BSA_280 = 0.667; // (mg/mL)⁻¹·cm⁻¹ at 280 nm
    var EPS_BRADFORD = 0.55; // (mg/mL)⁻¹·cm⁻¹ at 595 nm
    var PATH = 1; // cm
    var sh = shell("📊 Spectrophotometer",
      "Beer–Lambert law: A = ε·c·l, path length l = 1 cm. dsDNA at 260 nm: ε = 0.020 (µg/mL)⁻¹·cm⁻¹ (A₂₆₀ = 1.0 ≈ 50 µg/mL). BSA at 280 nm: ε = 0.667 (mg/mL)⁻¹·cm⁻¹. Bradford at 595 nm: ε ≈ 0.55 (mg/mL)⁻¹·cm⁻¹. Absorbance is only linear at A ≈ 0.1–1.0. Blank at each wavelength before reading.",
      "spectro",
      function () {
        var lines = ["Spectrophotometer — A = ε·c·l, l = 1 cm",
          "Wavelength: " + st.lambda + " nm · Blanked: " + (st.blanked ? "yes (at " + st.blankLambda + " nm)" : "no")];
        if (st.lastRead) lines.push(st.lastRead.replace(/<[^>]+>/g, ""));
        if (st.cal) lines.push("Calibration curve (260 nm): slope " + fmt(st.cal.slope, 5) + " A per µg/mL, intercept " + fmt(st.cal.intercept, 4) + ", R² = " + fmt(st.cal.r2, 4) + ". Unknown from curve: " + fmt(st.cal.unknownC, 1) + " µg/mL (true 37.5 µg/mL).");
        return lines.join("\n");
      }, "spectro");
    var body = sh.body;
    body.innerHTML =
      '<div class="row" style="margin:6px 0"><strong>Wavelength:</strong> <span class="wl-btns"></span></div>' +
      '<div style="margin:10px 0"><label>Wavelength (nm): <strong class="v-wl">260 nm</strong></label><br>' +
      '<input type="range" class="in-wl" min="200" max="700" step="5" value="260" style="width:280px;max-width:100%;"></div>' +
      '<p class="wl-why muted"></p>' +
      '<div class="row" style="margin:6px 0"><strong>Cuvette:</strong> <span class="cuv-btns"></span></div>' +
      '<div class="row" style="margin:10px 0"><button type="button" class="btn act-blank">Blank instrument</button>' +
      '<button type="button" class="btn primary act-read">Measure absorbance</button>' +
      '<span class="blank-status"></span></div>' +
      '<div class="ins-out" style="border:2px solid #2a7fff;border-radius:10px;padding:14px;margin-top:12px;background:#1a2f3d;color:#F5F7FA;"></div>' +
      '<p class="spec-fb" style="margin-top:10px"></p>' +
      '<h3 style="margin-top:16px">Calibration curve (260 nm)</h3>' +
      '<p class="muted">Four dsDNA standards of known concentration, measured at 260 nm. The line is a least-squares fit — its R² tells you how well absorbance tracks concentration.</p>' +
      '<div class="row"><button type="button" class="btn primary act-cal">Build calibration curve</button>' +
      '<button type="button" class="btn act-unknown">Calculate unknown from the curve</button></div>' +
      '<div class="cal-out" style="margin-top:12px"></div>';

    var wlWrap = $(".wl-btns", body);
    Object.keys(WL_PRESETS).forEach(function (wl) {
      var b = btn(wl + " nm", function () { setLambda(parseInt(wl, 10)); }, parseInt(wl, 10) === st.lambda ? "primary" : "");
      b.dataset.wl = wl;
      wlWrap.appendChild(b);
    });
    var cuvWrap = $(".cuv-btns", body);
    Object.keys(SPECTRO_CUVETTES).forEach(function (id) {
      var b = btn(SPECTRO_CUVETTES[id].name, function () { st.cuvette = id; st.lastA = null; update(); }, id === st.cuvette ? "primary" : "");
      b.dataset.cuv = id;
      cuvWrap.appendChild(b);
    });
    function setLambda(wl) {
      st.lambda = wl;
      if (st.blanked && st.blankLambda !== wl) {
        st.blanked = false;
        st.lastRead = "⚠️ Wavelength changed to " + wl + " nm — the blank was taken at " + st.blankLambda + " nm, so the instrument is no longer blanked. Blank again at the new wavelength.";
      }
      update();
    }
    $(".in-wl", body).addEventListener("input", function (e) { setLambda(parseInt(e.target.value, 10)); });
    $(".act-blank", body).addEventListener("click", function () {
      if (st.cuvette !== "blank") { st.lastRead = "⚠️ To blank, select the <strong>Blank — buffer</strong> cuvette first, then press Blank."; update(); return; }
      st.blanked = true; st.blankLambda = st.lambda;
      st.lastRead = "✓ Blanked at " + st.lambda + " nm — the blank cuvette now reads A = 0.00. You can measure samples.";
      update();
    });
    $(".act-read", body).addEventListener("click", function () {
      if (!st.blanked) {
        st.lastRead = "⚠️ <strong>Blank the instrument first.</strong> A reading taken without blanking includes the buffer's own absorbance and cannot be trusted.";
        st.lastA = null; update(); return;
      }
      var cuv = SPECTRO_CUVETTES[st.cuvette];
      var A = Models.absorbanceAt(cuv, st.lambda);
      st.lastA = A;
      var out = "Cuvette: <strong>" + esc(cuv.name) + "</strong> at " + st.lambda + " nm — Absorbance <strong>A = " + fmt(A, 3) + "</strong>";
      if (cuv.kind === "dna") {
        var a260 = cuv.a260, a280 = a260 / 1.8, ratio = a260 / a280;
        out += "<br>A₂₆₀/A₂₈₀ ratio = " + fmt(a260, 3) + " ÷ " + fmt(a280, 3) + " = <strong>" + fmt(ratio, 2) + "</strong> — " +
          (ratio >= 1.7 && ratio <= 1.9 ? "pure dsDNA (≈ 1.8)." : ratio < 1.7 ? "below 1.8 — possible protein contamination." : "above 1.9 — possible RNA contamination.");
        if (st.lambda === 260) {
          var c = Models.beerLambertC(A, EPS_DNA, PATH);
          out += "<br>Beer–Lambert: c = A ÷ (ε·l) = " + fmt(A, 3) + " ÷ (" + EPS_DNA + " × 1) = <strong>" + fmt(c, 1) + " µg/mL</strong>" +
            (A > 1.0 ? "<br>⚠️ A &gt; 1.0 — dilute the sample; readings above ~1.0 leave the linear range." : "");
        }
      } else if (cuv.kind === "protein") {
        if (st.lambda === 280) {
          var cp = Models.beerLambertC(A, EPS_BSA_280, PATH);
          out += "<br>Beer–Lambert at 280 nm: c = " + fmt(A, 3) + " ÷ (" + EPS_BSA_280 + " × 1) = <strong>" + fmt(cp, 2) + " mg/mL</strong> BSA.";
        } else if (st.lambda === 595) {
          var cb = Models.beerLambertC(A, EPS_BRADFORD, PATH);
          out += "<br>Bradford at 595 nm: c = " + fmt(A, 3) + " ÷ (" + EPS_BRADFORD + " × 1) = <strong>" + fmt(cb, 2) + " mg/mL</strong> protein (Bradford model).";
        } else {
          out += "<br>At " + st.lambda + " nm this sample is not measured against a standard assay — use 280 nm (direct) or 595 nm (Bradford) for protein.";
        }
      }
      st.lastRead = out;
      update();
    });
    $(".act-cal", body).addEventListener("click", function () {
      if (!st.blanked || st.blankLambda !== 260) {
        st.calFb = "⚠️ Blank at 260 nm first — select the blank cuvette, set 260 nm, and press Blank.";
        update(); return;
      }
      var pts = ["std10", "std25", "std50", "std100"].map(function (id) {
        return { x: SPECTRO_CUVETTES[id].c, y: SPECTRO_CUVETTES[id].a260 };
      });
      var fit = Models.linearFit(pts);
      st.cal = { fit: fit, slope: fit.slope, intercept: fit.intercept, r2: fit.r2, unknownC: null };
      st.calFb = "";
      update();
    });
    $(".act-unknown", body).addEventListener("click", function () {
      if (!st.cal) { st.calFb = "Build the calibration curve first."; update(); return; }
      var aUnk = SPECTRO_CUVETTES.unknown.a260;
      var cFit = (aUnk - st.cal.intercept) / st.cal.slope;
      st.cal.unknownC = cFit;
      st.calFb = "Unknown dsDNA: A₂₆₀ = " + fmt(aUnk, 3) + " (model value). From the curve: c = (A − intercept) ÷ slope = (" + fmt(aUnk, 3) + " − " + fmt(st.cal.intercept, 4) + ") ÷ " + fmt(st.cal.slope, 5) + " = <strong>" + fmt(cFit, 1) + " µg/mL</strong>. " +
        "True concentration in this model: 37.5 µg/mL — the curve estimate is " + fmt(Math.abs(cFit - 37.5), 1) + " µg/mL off (" + fmt(Math.abs(cFit - 37.5) / 37.5 * 100, 1) + "%). " +
        "Beer–Lambert directly gives 0.75 ÷ 0.020 = 37.5 µg/mL; the small difference is the fit's residual — real curves behave the same way.";
      update();
    });

    function calSVG() {
      if (!st.cal) return "";
      var W = 520, H = 300, L = 46, R = 14, T = 16, B = 34;
      function X(c) { return L + (c / 110) * (W - L - R); }
      function Y(a) { return H - B - (a / 2.1) * (H - T - B); }
      var pts = ["std10", "std25", "std50", "std100"].map(function (id) {
        return { x: SPECTRO_CUVETTES[id].c, y: SPECTRO_CUVETTES[id].a260 };
      });
      var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-width:520px;background:#0B141A;border:1px solid #30434C;border-radius:10px" role="img" aria-label="Calibration curve: absorbance versus DNA concentration">';
      s += '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '" stroke="#94A3B8"/>';
      s += '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '" stroke="#94A3B8"/>';
      [0, 1, 2].forEach(function (a) { s += '<text x="8" y="' + (Y(a) + 4) + '" font-size="11" fill="#94A3B8">' + a.toFixed(1) + "</text>"; });
      [0, 50, 100].forEach(function (c) { s += '<text x="' + (X(c) - 8) + '" y="' + (H - 12) + '" font-size="11" fill="#94A3B8">' + c + "</text>"; });
      s += '<text x="' + (L + 4) + '" y="' + (T + 2) + '" font-size="11" fill="#94A3B8">A₂₆₀</text>';
      s += '<text x="' + (W / 2 - 70) + '" y="' + (H - 0) + '" font-size="11" fill="#94A3B8"></text>';
      var y0 = Y(st.cal.intercept), y1 = Y(st.cal.slope * 110 + st.cal.intercept);
      s += '<line x1="' + X(0) + '" y1="' + y0.toFixed(1) + '" x2="' + X(110) + '" y2="' + y1.toFixed(1) + '" stroke="#F3B96B" stroke-width="2"/>';
      pts.forEach(function (p) { s += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="5" fill="#46E8B1"/>'; });
      s += "</svg>";
      return s;
    }
    function update() {
      $all("[data-wl]", body).forEach(function (b) { b.classList.toggle("primary", parseInt(b.dataset.wl, 10) === st.lambda); });
      $all("[data-cuv]", body).forEach(function (b) { b.classList.toggle("primary", b.dataset.cuv === st.cuvette); });
      $(".in-wl", body).value = st.lambda;
      $(".v-wl", body).textContent = st.lambda + " nm";
      var why = WL_PRESETS[st.lambda] || (st.lambda < 260 ? "Below 260 nm: strong absorbance from buffers and contaminants — not used for routine DNA or protein measurement." : st.lambda < 280 ? "Between the DNA (260 nm) and protein (280 nm) peaks — not a standard measurement wavelength." : st.lambda < 595 ? "Between the protein peak and the Bradford wavelength — no standard assay reads here." : "Above 595 nm: little absorbance from DNA or protein — a reading here is mostly scatter or background.");
      $(".wl-why", body).textContent = why;
      $(".blank-status", body).innerHTML = st.blanked
        ? "✓ Blanked at " + st.blankLambda + " nm"
        : "Not blanked — readings are blocked until you blank.";
      var cuvNow = SPECTRO_CUVETTES[st.cuvette];
      molSync('spectro', { lambda: st.lambda, a260: cuvNow.a260 || 0, cuvette: cuvNow.name, blanked: st.blanked });
      var out = st.lastRead || "Select a cuvette and measure. <strong>Blank first</strong> — the blank cuvette (buffer) sets A = 0.00 at the current wavelength.";
      $(".ins-out", body).innerHTML = out;
      var fb = $(".spec-fb", body);
      if (fb) fb.innerHTML = "";
      var cal = $(".cal-out", body);
      if (st.cal) {
        cal.innerHTML = calSVG() +
          "<p style=\"margin-top:8px\">Standards (260 nm): 10 µg/mL → A " + fmt(SPECTRO_CUVETTES.std10.a260, 2) +
          ", 25 → " + fmt(SPECTRO_CUVETTES.std25.a260, 2) + ", 50 → " + fmt(SPECTRO_CUVETTES.std50.a260, 2) + ", 100 → " + fmt(SPECTRO_CUVETTES.std100.a260, 2) + ".</p>" +
          "<p>Least-squares fit: A = " + fmt(st.cal.slope, 5) + " × c + " + fmt(st.cal.intercept, 4) + " &nbsp;·&nbsp; <strong>R² = " + fmt(st.cal.r2, 4) + "</strong> " +
          (st.cal.r2 >= 0.99 ? "— an excellent linear fit; absorbance tracks concentration closely." : "— a weak fit; check the standards and re-measure.") + "</p>" +
          '<p class="cal-fb">' + st.calFb + "</p>";
      } else {
        cal.innerHTML = st.calFb ? '<p class="cal-fb">' + st.calFb + "</p>" : "";
      }
    }
    update();
  }

  var OPEN = {
    microscope: openMicroscope,
    pipette: openPipette,
    spectro: openSpectro,
    titration: openTitration,
    gel: openGel,
    chrom: function () {
      panel("📏 Chromatography", "Retention factor Rf = distance moved by the compound ÷ distance moved by the solvent front. Rf is always between 0 and 1. Assumes the solvent front and spots are measured from the same origin line.",
        [{ key: "spot", label: "Spot distance from origin", min: 0, max: 10, step: 0.1, value: 4.2, unit: "cm" },
         { key: "front", label: "Solvent front distance", min: 1, max: 10, step: 0.1, value: 8.0, unit: "cm" }],
        [], function (v) {
          var rf = v.spot / v.front;
          molSync('chrom', { spot: v.spot, front: v.front, rf: rf });
          return "Rf = " + fmt(v.spot, 1) + " cm ÷ " + fmt(v.front, 1) + " cm = <strong>" + fmt(rf, 2) + "</strong><br>" +
            (rf > 1 ? "⚠️ Rf cannot exceed 1 — the spot cannot pass the solvent front. Check your measurements." :
              rf > 0.7 ? "High Rf — the compound travels with the solvent (weakly retained, more non-polar in this system)." :
              rf < 0.3 ? "Low Rf — the compound is strongly retained by the stationary phase (more polar in this system)." :
              "Mid-range Rf — moderate retention.") + "<br>Compare Rf values only between runs on the same system (same solvent, same plate).";
        }, "chrom", "chromatography");
    },
    enzyme: function () {
      panel("⚗️ Enzyme Kinetics", "Michaelis–Menten: v = Vmax·[S] ÷ (Km + [S]). Assumes steady state, single substrate, no inhibition, and [S] ≫ [E]. At [S] = Km, v = Vmax/2.",
        [{ key: "vmax", label: "Vmax", min: 1, max: 100, step: 1, value: 50, unit: "µM/min" },
         { key: "km", label: "Km", min: 0.1, max: 20, step: 0.1, value: 2.0, unit: "mM" },
         { key: "s", label: "Substrate [S]", min: 0.1, max: 20, step: 0.1, value: 2.0, unit: "mM" }],
        [], function (v) {
          var rate = v.vmax * v.s / (v.km + v.s);
          molSync('enzyme', { vmax: v.vmax, km: v.km, s: v.s, rate: rate });
          return "v = Vmax·[S] ÷ (Km + [S]) = " + v.vmax + " × " + fmt(v.s) + " ÷ (" + fmt(v.km) + " + " + fmt(v.s) + ") = <strong>" + fmt(rate, 2) + " µM/min</strong><br>" +
            "That is " + fmt(rate / v.vmax * 100, 0) + "% of Vmax. " +
            (Math.abs(v.s - v.km) < 0.05 ? "At [S] = Km, v = Vmax/2 exactly." :
              v.s < v.km ? "Below Km — the rate is roughly proportional to [S] (first-order region)." :
              "Above Km — the enzyme is approaching saturation (zero-order region).");
        }, "enzyme", "enzyme");
    },
    centrifuge: function () {
      panel("🌀 Centrifuge", "RCF = 1.118 × 10⁻⁵ × r × rpm², with rotor radius r in cm. RCF is the “× g” force on the sample — rpm alone does not define it; the rotor radius matters.",
        [{ key: "rpm", label: "Speed", min: 500, max: 20000, step: 100, value: 10000, unit: "rpm" },
         { key: "r", label: "Rotor radius", min: 2, max: 20, step: 0.5, value: 8, unit: "cm" }],
        [], function (v) {
          var rcf = 1.118e-5 * v.r * v.rpm * v.rpm;
          return "RCF = 1.118×10⁻⁵ × " + v.r + " cm × (" + v.rpm + ")² = <strong>" + Math.round(rcf).toLocaleString() + " × g</strong><br>" +
            "At this force: " + (rcf < 1000 ? "gentle pelleting (cells, nuclei)." : rcf < 12000 ? "typical for pelleting bacteria, cell debris and precipitated DNA." : "high-speed pelleting (organelles, large complexes).") + "<br>" +
            "Always balance opposing tubes and never exceed the rotor's rated speed.";
        }, "centrifuge");
    },
    pcr: function () {
      panel("🧫 PCR / Thermal Cycler", "Copies after n cycles ≈ N₀·(1+E)ⁿ. Assumes ideal efficiency E = 1.0 (exact doubling) unless you lower it — real PCR efficiency is usually 0.9–1.0 and falls off in late cycles as reagents run out.",
        [{ key: "n0", label: "Starting copies N₀", min: 1, max: 100000, step: 1, value: 1, unit: "" },
         { key: "n", label: "Cycles", min: 1, max: 40, step: 1, value: 15, unit: "" },
         { key: "eff", label: "Efficiency E", min: 0.5, max: 1, step: 0.01, value: 1.0, unit: "" }],
        [], function (v) {
          var copies = v.n0 * Math.pow(1 + v.eff, v.n);
          molSync('pcr', { n0: v.n0, n: v.n, eff: v.eff, copies: copies });
          return "Copies = N₀·(1+E)ⁿ = " + v.n0 + " × (1 + " + fmt(v.eff) + ")^" + v.n + " = <strong>" + Math.round(copies).toLocaleString() + "</strong><br>" +
            "At 100% efficiency (E = 1.0), 15 cycles from 1 template gives 2¹⁵ = 32,768 copies; 30 cycles gives ~1.07 × 10⁹.<br>" +
            "Cycle profile (model): 95 °C denature 30 s → 58 °C anneal 30 s → 72 °C extend 30 s per cycle.";
        }, "pcr", "pcr");
    },
    phmeter: function () {
      panel("📟 pH Meter", "Two-point calibration with pH 4.00 and 7.00 buffers, then a reading from the electrode voltage. Model: pH = 7.00 − (V − V₇) / slope, slope ≈ 59.16 mV per pH unit at 25 °C (Nernst). Assumes the electrode is calibrated and temperature is 25 °C.",
        [{ key: "mv", label: "Electrode reading", min: -200, max: 200, step: 1, value: 0, unit: "mV" }],
        [{ key: "v7", label: "mV at pH 7.00 buffer", type: "number", value: "0", placeholder: "0" },
         { key: "slope", label: "Slope (mV per pH unit)", type: "number", value: "59.16", placeholder: "59.16" }],
        function (v) {
          var v7 = parseFloat(v.v7); if (isNaN(v7)) v7 = 0;
          var slope = parseFloat(v.slope); if (isNaN(slope) || slope === 0) slope = 59.16;
          var ph = 7 - (v.mv - v7) / slope;
          return "pH = 7.00 − (" + v.mv + " − " + v7 + ") ÷ " + slope + " = <strong>" + fmt(ph) + "</strong><br>" +
            (ph < 0 || ph > 14 ? "⚠️ Outside the 0–14 range — recalibrate; the electrode or buffers may be faulty." :
              ph < 7 ? "Acidic solution." : ph > 7 ? "Basic (alkaline) solution." : "Neutral.") +
            "<br>Calibrate with pH 7.00 then pH 4.00 buffers before measuring, and rinse the electrode between solutions.";
        }, "phmeter");
    },
    balance: function () {
      panel("⚖️ Analytical Balance", "Reads to 0.1 mg (0.0001 g). Tare subtracts the container mass; the displayed mass is sample only. Model assumes the balance is level, calibrated and draft-free — real readings drift with air currents and vibration.",
        [{ key: "sample", label: "Sample mass on pan", min: 0, max: 50, step: 0.01, value: 2.5, unit: "g" },
         { key: "container", label: "Container mass", min: 0, max: 50, step: 0.01, value: 12.0, unit: "g" }],
        [{ key: "tared", label: "Tare applied? (yes/no)", type: "text", value: "yes", placeholder: "yes" }],
        function (v) {
          var tared = String(v.tared || "").trim().toLowerCase() === "yes";
          var shown = tared ? v.sample : v.sample + v.container;
          return "Gross mass on pan: " + fmt(v.sample + v.container, 4) + " g (sample " + fmt(v.sample, 4) + " g + container " + fmt(v.container, 4) + " g)<br>" +
            "Tare: " + (tared ? "applied ✓" : "NOT applied — the reading includes the container!") + "<br>" +
            "Displayed mass: <strong>" + fmt(shown, 4) + " g</strong> (" + fmt(shown * 1000, 1) + " mg)" +
            (tared ? "" : "<br>⚠️ Press TARE with the empty container on the pan first, then add the sample.");
        }, "balance");
    },
    dnaviewer: function () {
      panel("🧬 DNA Viewer", "Complement: A↔T, G↔C. Reverse complement = complement read 3′→5′. GC% = (G+C) ÷ length × 100. Only A, T, G, C are accepted; other characters are ignored and flagged.",
        [], [{ key: "seq", label: "DNA sequence (5′→3′)", type: "text", value: "ATGCGTACGTTAGC", placeholder: "e.g. ATGCGTACGTTAGC" }],
        function (v) {
          var raw = String(v.seq || "").toUpperCase().replace(/\s+/g, "");
          var clean = raw.replace(/[^ATGC]/g, "");
          if (!clean.length) return "<strong>Enter a DNA sequence</strong> — only A, T, G and C are accepted, and nothing valid was entered.";
          var bad = raw.length - clean.length;
          var comp = { A: "T", T: "A", G: "C", C: "G" };
          var complement = clean.split("").map(function (b) { return comp[b]; }).join("");
          var revcomp = complement.split("").reverse().join("");
          var gc = clean.length ? (clean.split("").filter(function (b) { return b === "G" || b === "C"; }).length / clean.length * 100) : 0;
          return "Length: <strong>" + clean.length + " bp</strong>" + (bad ? " — ⚠️ " + bad + " invalid character(s) ignored (only A, T, G, C accepted)" : "") + "<br>" +
            "GC content: <strong>" + fmt(gc, 1) + "%</strong> " + (gc > 60 ? "(GC-rich — higher melting temperature)" : gc < 40 ? "(AT-rich — lower melting temperature)" : "(moderate GC)") + "<br>" +
            "Sequence (5′→3′): " + (clean || "—") + "<br>" +
            "Complement (3′→5′): " + (complement || "—") + "<br>" +
            "Reverse complement (5′→3′): " + (revcomp || "—") + "<br>" +
            "Approx. melting temp (Wallace rule, short oligos): Tm ≈ 2×(A+T) + 4×(G+C) = " +
            (function () { var at = clean.split("").filter(function (b) { return b === "A" || b === "T"; }).length; var gcn = clean.length - at; return (2 * at + 4 * gcn) + " °C"; })();
        }, "dnaviewer", "basepairing");
    }
  };

  function openInstrument(id) {
    recordRecent(id);
    var fn = OPEN[id];
    if (fn) fn();
  }

  window.LaboraInstruments = { render: render, open: openInstrument, Models: Models };
})();
