// Labora Lab Builder (builder.js) — Build Your Own Virtual Lab.
//
// A student assembles a custom lab from Labora's real instruments:
// name + description, a department, equipment picked from the
// instrument registry, a bench order, compatible samples, learning
// objectives, knowledge checkpoints and an ordered workflow of steps
// (instrument + action + expected observation). The lab then opens as
// a guided step-by-step player that deep-links each step into the
// real instrument simulation.
//
// Honesty boundaries (stated in the builder UI, not buried):
//   * Only instruments with a real simulation (fully-interactive or
//     simplified in the registry) can be added as equipment.
//     Conceptual-only instruments are listed as "conceptual —
//     explanation only" and cannot be added as simulated equipment.
//   * Only the listed samples are simulated; anything else is a
//     written step, not a simulation. The builder never implies an
//     arbitrary process can be simulated.
//   * Custom labs are the student's own content: nothing is generated,
//     nothing is invented by Labora.
//
// Storage: per-account via GET/PUT /api/custom-labs when logged in,
// localStorage ('labora-customlabs-v1') when signed out — the same
// server-wins pattern as My Courses (see courses.js): on load the
// browser copy fills the page synchronously, the server copy replaces
// it when logged in, and a failed sync never blocks working locally.
(function () {
  'use strict';

  var L = (typeof window !== 'undefined' && window.Labora) || null;
  var LS_KEY = 'labora-customlabs-v1';
  var MAX_LABS = 50;

  var DEPARTMENTS = ['Molecular Biology', 'Microbiology', 'Biochemistry', 'Cell Biology', 'Genetics', 'Biotechnology', 'Organic Chemistry', 'Analytical Chemistry', 'Bioinformatics', 'Environmental Science', 'Food Science'];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(prefix) {
    return (prefix || 'customlab') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function cleanStr(v, max) { return (typeof v === 'string' ? v.trim().slice(0, max) : ''); }
  function btn(label, fn, cls) {
    var b = L.el('<button type="button" class="btn ' + (cls || '') + '">' + label + '</button>');
    b.addEventListener('click', fn);
    return b;
  }

  // ---- Registry helpers --------------------------------------------------
  function regRec(id) {
    try { return (window.LaboraRegistry && window.LaboraRegistry.get(id)) || null; } catch (e) { return null; }
  }
  // True only for instruments with a real simulation. Conceptual-only
  // instruments must never be addable as simulated equipment.
  function canAddEquipment(id) {
    var rec = regRec(id);
    return !!rec && rec.modelType !== 'conceptual';
  }
  function equipmentChoices() {
    var all = [];
    try { all = (window.LaboraRegistry && window.LaboraRegistry.INSTRUMENTS) || []; } catch (e) { all = []; }
    return {
      simulated: all.filter(function (r) { return r.modelType !== 'conceptual'; }),
      conceptual: all.filter(function (r) { return r.modelType === 'conceptual'; })
    };
  }

  // ---- Defined samples per instrument ------------------------------------
  // Reuses the defined sample values the instruments themselves use
  // (instruments.js Models). Only these samples are simulated; a step
  // that names anything else is a written step, not a simulation.
  var SAMPLES = {
    microscope: [
      { id: 'cheek', name: 'Cheek cells (human)' },
      { id: 'onion', name: 'Onion epidermis' },
      { id: 'elodea', name: 'Elodea leaf' },
      { id: 'gram', name: 'Gram-stained bacteria' }
    ],
    pipette: [
      { id: 'water', name: 'Sterile water' },
      { id: 'dna', name: 'DNA solution (50 ng/µL)' },
      { id: 'buffer', name: 'TE buffer' }
    ],
    spectro: [
      { id: 'blank', name: 'Blank — buffer only' },
      { id: 'dna-unknown', name: 'DNA unknown (A260 0.75)' },
      { id: 'bsa', name: 'BSA standards (Bradford)' }
    ],
    titration: [
      { id: 'hcl-naoh', name: '25.0 mL of 0.1 M HCl vs 0.1 M NaOH' }
    ],
    gel: [
      { id: 'ladder', name: 'DNA ladder (100–3000 bp)' },
      { id: 'digest', name: 'Restriction digest' },
      { id: 'pcr-product', name: 'PCR product' }
    ],
    chrom: [
      { id: 'caffeine', name: 'Caffeine (Rf 0.25)' },
      { id: 'acetaminophen', name: 'Acetaminophen (Rf 0.35)' },
      { id: 'aspirin', name: 'Aspirin (Rf 0.55)' },
      { id: 'ibuprofen', name: 'Ibuprofen (Rf 0.75)' }
    ],
    enzyme: [
      { id: 'substrate', name: 'Substrate solutions (0.5–10 mM)' }
    ],
    centrifuge: [
      { id: 'cells', name: 'Cell suspension' },
      { id: 'dna-pellet', name: 'Precipitated DNA' }
    ],
    pcr: [
      { id: 'template', name: 'Template DNA + primers' },
      { id: 'notemplate', name: 'No-template control' }
    ],
    phmeter: [
      { id: 'vinegar', name: 'Vinegar (pH 2.40)' },
      { id: 'lemon', name: 'Lemon juice (pH 2.00)' },
      { id: 'orange', name: 'Orange juice (pH 3.50)' },
      { id: 'milk', name: 'Milk (pH 6.70)' },
      { id: 'water', name: 'Distilled water (pH 7.00)' },
      { id: 'bakingSoda', name: 'Baking soda solution (pH 8.30)' },
      { id: 'soap', name: 'Soap solution (pH 10.00)' }
    ],
    balance: [
      { id: 'boat', name: 'Empty weighing boat (12.3456 g)' },
      { id: 'nacl', name: 'Sodium chloride sample (2.5000 g)' },
      { id: 'paper', name: 'Weighing paper (0.8500 g)' },
      { id: 'beaker', name: 'Empty 100 mL beaker (45.6789 g)' },
      { id: 'glucose', name: 'Glucose sample (5.0000 g)' }
    ],
    distillation: [
      { id: 'ethanol-water', name: 'Ethanol/water mixture (50 mL + 50 mL)' }
    ],
    dnaviewer: [
      { id: 'example', name: 'Example sequence ATGCGTACGTTAGC' }
    ],
    'gram-stain': [
      { id: 'unknown', name: 'Unknown bacterium (random each play)' }
    ],
    vortex: [
      { id: 'tube', name: 'Sample tube' }
    ],
    'water-bath': [
      { id: 'tubes', name: 'Reaction tubes' }
    ]
  };
  function samplesFor(instrumentId) {
    return (SAMPLES[instrumentId] || []).slice();
  }
  function sampleName(instrumentId, sampleId) {
    var list = samplesFor(instrumentId);
    for (var i = 0; i < list.length; i++) if (list[i].id === sampleId) return list[i].name;
    return sampleId || '';
  }

  // ---- Lab shape ---------------------------------------------------------
  // { id, name, description, department, equipment: [instrumentId...],
  //   samples: { instrumentId: sampleId }, objectives: [string...],
  //   checkpoints: [{ q, a }...], steps: [{ instrumentId, action,
  //   expected }...], createdAt, updatedAt }
  function blankLab() {
    var now = new Date().toISOString();
    return {
      id: uid('customlab'), name: '', description: '', department: 'Molecular Biology',
      equipment: [], samples: {}, objectives: [], checkpoints: [], steps: [],
      createdAt: now, updatedAt: now
    };
  }
  function sanitiseLab(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var name = cleanStr(raw.name, 120);
    if (!name) return null;
    var lab = blankLab();
    lab.id = cleanStr(raw.id, 100) || lab.id;
    lab.name = name;
    lab.description = cleanStr(raw.description, 2000);
    lab.department = DEPARTMENTS.indexOf(raw.department) !== -1 ? raw.department : 'Molecular Biology';
    // Equipment: only simulated instruments survive; duplicates dropped.
    lab.equipment = [];
    (Array.isArray(raw.equipment) ? raw.equipment : []).forEach(function (id) {
      if (typeof id === 'string' && canAddEquipment(id) && lab.equipment.indexOf(id) === -1) lab.equipment.push(id);
    });
    lab.samples = {};
    if (raw.samples && typeof raw.samples === 'object' && !Array.isArray(raw.samples)) {
      Object.keys(raw.samples).forEach(function (insId) {
        if (lab.equipment.indexOf(insId) === -1) return;
        var want = cleanStr(raw.samples[insId], 100);
        var ok = samplesFor(insId).some(function (s) { return s.id === want; });
        if (ok) lab.samples[insId] = want;
      });
    }
    lab.objectives = (Array.isArray(raw.objectives) ? raw.objectives : [])
      .map(function (o) { return cleanStr(o, 300); }).filter(Boolean).slice(0, 20);
    lab.checkpoints = (Array.isArray(raw.checkpoints) ? raw.checkpoints : [])
      .filter(function (c) { return c && typeof c === 'object'; })
      .map(function (c) { return { q: cleanStr(c.q, 500), a: cleanStr(c.a, 500) }; })
      .filter(function (c) { return c.q && c.a; }).slice(0, 20);
    lab.steps = (Array.isArray(raw.steps) ? raw.steps : [])
      .filter(function (s) { return s && typeof s === 'object'; })
      .map(function (s) {
        return { instrumentId: cleanStr(s.instrumentId, 100), action: cleanStr(s.action, 500), expected: cleanStr(s.expected, 500) };
      })
      .filter(function (s) { return lab.equipment.indexOf(s.instrumentId) !== -1 && s.action && s.expected; })
      .slice(0, 50);
    lab.createdAt = cleanStr(raw.createdAt, 40) || lab.createdAt;
    lab.updatedAt = cleanStr(raw.updatedAt, 40) || lab.updatedAt;
    return lab;
  }
  function duplicateLab(lab) {
    var copy = JSON.parse(JSON.stringify(lab));
    copy.id = uid('customlab');
    copy.name = (lab.name + ' (copy)').slice(0, 120);
    var now = new Date().toISOString();
    copy.createdAt = now;
    copy.updatedAt = now;
    return copy;
  }
  // Problems with a lab, as human-readable strings. Empty = ready to play.
  function validateLab(lab) {
    var problems = [];
    if (!lab) return ['No lab to check.'];
    if (!cleanStr(lab.name, 120)) problems.push('Give the lab a name.');
    if (!lab.equipment || !lab.equipment.length) problems.push('Add at least one piece of simulated equipment.');
    if (!lab.steps || !lab.steps.length) problems.push('Add at least one workflow step.');
    (lab.steps || []).forEach(function (s, i) {
      if ((lab.equipment || []).indexOf(s.instrumentId) === -1) problems.push('Step ' + (i + 1) + ' uses equipment that is not on the bench.');
      if (!cleanStr(s.action, 500)) problems.push('Step ' + (i + 1) + ' needs an action.');
      if (!cleanStr(s.expected, 500)) problems.push('Step ' + (i + 1) + ' needs an expected observation.');
    });
    (lab.checkpoints || []).forEach(function (c, i) {
      if (!cleanStr(c.q, 500) || !cleanStr(c.a, 500)) problems.push('Checkpoint ' + (i + 1) + ' needs both a question and an answer.');
    });
    return problems;
  }
  // Free-text checkpoint answer: correct when the student's answer
  // matches the expected answer, contains it, or is contained in it
  // (at least 3 characters, so "a" never passes). Case-insensitive.
  function normAnswer(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' '); }
  function checkAnswer(checkpoint, answer) {
    var want = normAnswer(checkpoint && checkpoint.a);
    var got = normAnswer(answer);
    if (!want || !got) return false;
    if (got === want) return true;
    if (got.length >= 3 && want.indexOf(got) !== -1) return true;
    if (want.length >= 3 && got.indexOf(want) !== -1) return true;
    return false;
  }

  /* ================================================================
   * STORAGE — per-account on the server, localStorage signed out
   * (same pattern as courses.js)
   * ================================================================ */
  function loggedIn() { return !!(window.LaboraAuth && window.LaboraAuth.user); }
  function loadLocal() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_KEY)) || [];
      return raw.map(sanitiseLab).filter(Boolean);
    } catch (e) { return []; }
  }
  function saveLocal(list) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch (e) { /* storage full: keep in memory only */ }
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    opts.credentials = 'same-origin';
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok) throw new Error((body && body.error) || ('Request failed (' + r.status + ')'));
        return body;
      });
    });
  }

  var labs = [];            // current custom-lab list (server or local)
  var storageMode = 'local';
  var view = 'list';        // 'list' | 'edit' | 'play'
  var draft = null;         // lab being edited
  var playingId = null;     // lab open in the player
  var playStep = 0;         // current workflow step in the player
  var playChecks = {};      // checkpoint index -> 'correct' | 'wrong'
  var playDone = {};        // step index -> true

  // Server wins on conflict (same rule as courses): when logged in,
  // the server copy replaces this browser's copy.
  function refreshFromServer() {
    if (!loggedIn()) {
      storageMode = 'local';
      labs = loadLocal();
      return Promise.resolve(labs);
    }
    storageMode = 'account';
    return api('/api/custom-labs').then(function (res) {
      labs = (res.labs || []).map(sanitiseLab).filter(Boolean);
      saveLocal(labs);
      return labs;
    }).catch(function () {
      storageMode = 'local (server unreachable — showing this browser\u2019s copy)';
      labs = loadLocal();
      return labs;
    });
  }

  function persist() {
    saveLocal(labs);
    if (loggedIn() && storageMode === 'account') {
      return api('/api/custom-labs', { method: 'PUT', body: JSON.stringify({ labs: labs }) })
        .catch(function () { /* offline: local copy already saved, retry on next change */ });
    }
    return Promise.resolve();
  }

  function list() { return labs.slice(); }
  function get(id) {
    for (var i = 0; i < labs.length; i++) if (labs[i].id === id) return labs[i];
    return null;
  }
  function saveLab(lab) {
    var clean = sanitiseLab(lab);
    if (!clean) return null;
    clean.updatedAt = new Date().toISOString();
    var found = false;
    for (var i = 0; i < labs.length; i++) {
      if (labs[i].id === clean.id) { labs[i] = clean; found = true; break; }
    }
    if (!found) {
      if (labs.length >= MAX_LABS) return null;
      labs.unshift(clean);
    }
    persist();
    return clean;
  }
  function deleteLab(id) {
    labs = labs.filter(function (l) { return l.id !== id; });
    persist();
  }

  /* ================================================================
   * UI
   * ================================================================ */
  var BOUNDARY_NOTE = 'Simulation boundary: only the instruments and samples listed here are simulated. Anything else in your lab is a written step — the player walks through it, but Labora does not simulate it.';

  function openInstrument(id) {
    if (L) L.show('lab');
    if (window.LaboraInstruments && typeof window.LaboraInstruments.open === 'function') window.LaboraInstruments.open(id);
  }

  function render() {
    var host = $('#builder');
    if (!host) return;
    if (view === 'edit' && draft) renderEdit(host);
    else if (view === 'play' && playingId) renderPlay(host);
    else { view = 'list'; renderList(host); }
  }

  function renderList(host) {
    var h = '<p class="muted">Build your own virtual lab from Labora\u2019s real instruments. Pick the equipment, arrange your bench, choose the samples, write the steps — then play it as a guided session.</p>' +
      '<p class="muted"><strong>' + esc(BOUNDARY_NOTE) + '</strong></p>' +
      '<div class="row" style="margin:10px 0"><button type="button" class="btn primary" data-act="new">+ New custom lab</button></div>';
    if (!labs.length) {
      h += '<p class="muted">No custom labs yet. Create one — for example, a pH-and-weighing lab that calibrates the pH meter, weighs a sample by difference, and measures the sample\u2019s pH.</p>';
    } else {
      h += '<div class="cards">' + labs.map(function (lab) {
        return '<div class="card"><h3>' + esc(lab.name) + '</h3>' +
          '<p class="muted">' + esc(lab.department) + ' · ' + lab.equipment.length + ' instrument' + (lab.equipment.length === 1 ? '' : 's') + ' · ' + lab.steps.length + ' step' + (lab.steps.length === 1 ? '' : 's') + ' · ' + lab.checkpoints.length + ' checkpoint' + (lab.checkpoints.length === 1 ? '' : 's') + '</p>' +
          (lab.description ? '<p>' + esc(lab.description) + '</p>' : '') +
          '<div class="row">' +
          '<button type="button" class="btn primary" data-play="' + esc(lab.id) + '">Play →</button>' +
          '<button type="button" class="btn" data-edit="' + esc(lab.id) + '">Edit</button>' +
          '<button type="button" class="btn" data-dup="' + esc(lab.id) + '">Duplicate</button>' +
          '<button type="button" class="btn" data-del="' + esc(lab.id) + '">Delete</button>' +
          '</div></div>';
      }).join('') + '</div>';
    }
    host.innerHTML = h;
    var newBtn = host.querySelector('[data-act="new"]');
    if (newBtn) newBtn.addEventListener('click', function () { draft = blankLab(); view = 'edit'; render(); });
    $all('[data-play]', host).forEach(function (b) {
      b.addEventListener('click', function () { openLab(b.getAttribute('data-play')); });
    });
    $all('[data-edit]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var src = get(b.getAttribute('data-edit'));
        if (!src) return;
        draft = JSON.parse(JSON.stringify(src));
        view = 'edit'; render();
      });
    });
    $all('[data-dup]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var src = get(b.getAttribute('data-dup'));
        if (!src) return;
        var copy = duplicateLab(src);
        labs.unshift(copy);
        persist();
        if (L && L.toast) L.toast('Duplicated as "' + copy.name + '".');
        render();
      });
    });
    $all('[data-del]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        deleteLab(b.getAttribute('data-del'));
        render();
      });
    });
  }

  function renderEdit(host) {
    var choices = equipmentChoices();
    var h = '<p class="muted"><strong>' + esc(BOUNDARY_NOTE) + '</strong></p>' +
      '<div class="card"><h3>About this lab</h3>' +
      '<div style="margin:8px 0"><label>Name<br><input type="text" id="bl-name" value="' + esc(draft.name) + '" placeholder="e.g. Measuring pH and mass" style="padding:6px;width:320px;max-width:100%;"></label></div>' +
      '<div style="margin:8px 0"><label>Description<br><textarea id="bl-desc" rows="2" placeholder="What will the student do in this lab?" style="padding:6px;width:420px;max-width:100%;">' + esc(draft.description) + '</textarea></label></div>' +
      '<div style="margin:8px 0"><label>Department <select id="bl-dept">' + DEPARTMENTS.map(function (d) {
        return '<option value="' + esc(d) + '"' + (d === draft.department ? ' selected' : '') + '>' + esc(d) + '</option>';
      }).join('') + '</select></label></div></div>' +
      '<div class="card"><h3>Equipment — pick from the registry</h3>' +
      '<p class="muted">Only instruments with a real simulation can be added. Conceptual-only instruments are listed below them, labelled as explanation only — they cannot be added as simulated equipment.</p>' +
      '<div class="row">' + choices.simulated.map(function (r) {
        var onBench = draft.equipment.indexOf(r.id) !== -1;
        return '<button type="button" class="btn' + (onBench ? ' primary' : '') + '" data-add-ins="' + esc(r.id) + '"' + (onBench ? ' disabled' : '') + '>' + esc(r.name) + ' <span class="muted">(' + esc(r.modelType) + ')</span></button>';
      }).join('') + '</div>' +
      '<p class="muted" style="margin:10px 0 4px">Conceptual only — explanation, not simulation:</p>' +
      '<div class="row">' + choices.conceptual.map(function (r) {
        return '<button type="button" class="btn" disabled title="Conceptual only — Labora explains this instrument but does not simulate it">' + esc(r.name) + ' <span class="muted">(conceptual — explanation only)</span></button>';
      }).join('') + '</div></div>' +
      '<div class="card"><h3>Your bench — drag to arrange, or use the ↑ ↓ buttons</h3>' +
      '<p class="muted">The bench order is the order the player shows the instruments in. Drag a card onto another to move it, or use the arrow buttons — every drag has a button fallback.</p>' +
      '<div id="bl-bench">' + draft.equipment.map(function (id, i) {
        var rec = regRec(id);
        var samples = samplesFor(id);
        var sel = draft.samples[id] || '';
        return '<div class="card bl-bench-item" data-bench="' + i + '" draggable="true">' +
          '<h3>' + esc(rec ? rec.name : id) + '</h3>' +
          '<p class="muted">' + esc(rec ? (rec.discipline || '') : '') + ' · ' + esc(rec ? rec.modelType : '') + '</p>' +
          (samples.length
            ? '<div style="margin:6px 0"><label>Sample <select data-sample-for="' + esc(id) + '">' +
              '<option value="">— No sample (written steps only) —</option>' +
              samples.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === sel ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') +
              '</select></label></div>'
            : '<p class="muted">No defined samples for this instrument — its steps are written, not simulated.</p>') +
          '<div class="row"><button type="button" class="btn btn-small" data-bench-up="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑ Move up</button>' +
          '<button type="button" class="btn btn-small" data-bench-down="' + i + '"' + (i === draft.equipment.length - 1 ? ' disabled' : '') + '>↓ Move down</button>' +
          '<button type="button" class="btn btn-small" data-bench-remove="' + i + '">Remove</button></div></div>';
      }).join('') + '</div>' +
      (draft.equipment.length ? '' : '<p class="muted">Nothing on the bench yet — add equipment above.</p>') + '</div>' +
      '<div class="card"><h3>Learning objectives</h3>' +
      '<div class="row"><input type="text" id="bl-obj-in" placeholder="e.g. Calibrate a pH meter with two buffers" style="padding:6px;width:320px;max-width:100%;"> <button type="button" class="btn" data-act="add-obj">Add objective</button></div>' +
      '<ul>' + draft.objectives.map(function (o, i) {
        return '<li>' + esc(o) + ' <button type="button" class="btn btn-small" data-obj-del="' + i + '">Remove</button></li>';
      }).join('') + '</ul></div>' +
      '<div class="card"><h3>Knowledge checkpoints</h3>' +
      '<p class="muted">Question + answer, like the quiz questions in Labora\u2019s experiments. The player asks them at the end and checks the answer.</p>' +
      '<div class="row"><input type="text" id="bl-ck-q" placeholder="Question" style="padding:6px;width:280px;max-width:100%;"> <input type="text" id="bl-ck-a" placeholder="Answer" style="padding:6px;width:200px;max-width:100%;"> <button type="button" class="btn" data-act="add-ck">Add checkpoint</button></div>' +
      '<ul>' + draft.checkpoints.map(function (c, i) {
        return '<li><strong>Q:</strong> ' + esc(c.q) + ' <span class="muted">(A: ' + esc(c.a) + ')</span> <button type="button" class="btn btn-small" data-ck-del="' + i + '">Remove</button></li>';
      }).join('') + '</ul></div>' +
      '<div class="card"><h3>Workflow — ordered steps</h3>' +
      '<p class="muted">Each step names an instrument on your bench, the action to take, and what the student should observe. Steps that use a listed sample run in the real simulation; anything else is a written step.</p>' +
      (draft.equipment.length
        ? '<div class="row"><select id="bl-step-ins">' + draft.equipment.map(function (id) { var r = regRec(id); return '<option value="' + esc(id) + '">' + esc(r ? r.name : id) + '</option>'; }).join('') + '</select>' +
          '<input type="text" id="bl-step-action" placeholder="Action — e.g. Measure the pH 7.00 buffer" style="padding:6px;width:280px;max-width:100%;">' +
          '<input type="text" id="bl-step-exp" placeholder="Expected observation — e.g. The meter reads about 7.00" style="padding:6px;width:280px;max-width:100%;">' +
          '<button type="button" class="btn" data-act="add-step">Add step</button></div>'
        : '<p class="muted">Add equipment to the bench before writing steps.</p>') +
      '<ol>' + draft.steps.map(function (s, i) {
        var r = regRec(s.instrumentId);
        return '<li><strong>' + esc(r ? r.name : s.instrumentId) + ':</strong> ' + esc(s.action) + ' <span class="muted">→ expect: ' + esc(s.expected) + '</span> ' +
          '<button type="button" class="btn btn-small" data-step-up="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="btn btn-small" data-step-down="' + i + '"' + (i === draft.steps.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="btn btn-small" data-step-del="' + i + '">Remove</button></li>';
      }).join('') + '</ol></div>' +
      '<div class="bl-edit-problems" style="margin:10px 0"></div>' +
      '<div class="row"><button type="button" class="btn primary" data-act="save">Save lab</button>' +
      '<button type="button" class="btn" data-act="cancel">Cancel</button></div>';
    host.innerHTML = h;

    function readMeta() {
      draft.name = ($('#bl-name', host) || {}).value || '';
      draft.description = ($('#bl-desc', host) || {}).value || '';
      draft.department = ($('#bl-dept', host) || {}).value || draft.department;
    }
    function rerender() { readMeta(); renderEdit(host); }

    $all('[data-add-ins]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-add-ins');
        if (!canAddEquipment(id)) return; // conceptual instruments never get here (button disabled), but refuse anyway
        if (draft.equipment.indexOf(id) === -1) draft.equipment.push(id);
        rerender();
      });
    });
    // Bench drag-and-drop (HTML5 drag via the core helpers) with the
    // ↑ ↓ buttons as the accessible fallback.
    $all('.bl-bench-item', host).forEach(function (item) {
      var idx = parseInt(item.getAttribute('data-bench'), 10);
      try {
        if (L && L.makeDraggable) L.makeDraggable(item, { type: 'builder-bench', index: idx });
        if (L && L.dropZone) L.dropZone(item, function (data) {
          if (!data || data.type !== 'builder-bench') return;
          var from = data.index, to = idx;
          if (from === to || from == null) return;
          var moved = draft.equipment.splice(from, 1)[0];
          draft.equipment.splice(to, 0, moved);
          rerender();
        });
      } catch (e) { /* drag is a nicety; the buttons always work */ }
    });
    $all('[data-bench-up]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-bench-up'), 10);
        if (i > 0) { var t = draft.equipment[i - 1]; draft.equipment[i - 1] = draft.equipment[i]; draft.equipment[i] = t; rerender(); }
      });
    });
    $all('[data-bench-down]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-bench-down'), 10);
        if (i < draft.equipment.length - 1) { var t = draft.equipment[i + 1]; draft.equipment[i + 1] = draft.equipment[i]; draft.equipment[i] = t; rerender(); }
      });
    });
    $all('[data-bench-remove]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-bench-remove'), 10);
        var id = draft.equipment[i];
        draft.equipment.splice(i, 1);
        delete draft.samples[id];
        draft.steps = draft.steps.filter(function (s) { return s.instrumentId !== id; });
        rerender();
      });
    });
    $all('[data-sample-for]', host).forEach(function (sel) {
      sel.addEventListener('change', function () {
        var id = sel.getAttribute('data-sample-for');
        if (sel.value) draft.samples[id] = sel.value; else delete draft.samples[id];
      });
    });
    var addObj = host.querySelector('[data-act="add-obj"]');
    if (addObj) addObj.addEventListener('click', function () {
      readMeta();
      var v = ($('#bl-obj-in', host) || {}).value || '';
      if (v.trim()) { draft.objectives.push(v.trim().slice(0, 300)); rerender(); }
    });
    $all('[data-obj-del]', host).forEach(function (b) {
      b.addEventListener('click', function () { readMeta(); draft.objectives.splice(parseInt(b.getAttribute('data-obj-del'), 10), 1); rerender(); });
    });
    var addCk = host.querySelector('[data-act="add-ck"]');
    if (addCk) addCk.addEventListener('click', function () {
      readMeta();
      var q = ($('#bl-ck-q', host) || {}).value || '';
      var a = ($('#bl-ck-a', host) || {}).value || '';
      if (q.trim() && a.trim()) { draft.checkpoints.push({ q: q.trim().slice(0, 500), a: a.trim().slice(0, 500) }); rerender(); }
    });
    $all('[data-ck-del]', host).forEach(function (b) {
      b.addEventListener('click', function () { readMeta(); draft.checkpoints.splice(parseInt(b.getAttribute('data-ck-del'), 10), 1); rerender(); });
    });
    var addStep = host.querySelector('[data-act="add-step"]');
    if (addStep) addStep.addEventListener('click', function () {
      readMeta();
      var ins = ($('#bl-step-ins', host) || {}).value || '';
      var action = ($('#bl-step-action', host) || {}).value || '';
      var expected = ($('#bl-step-exp', host) || {}).value || '';
      if (ins && action.trim() && expected.trim()) {
        draft.steps.push({ instrumentId: ins, action: action.trim().slice(0, 500), expected: expected.trim().slice(0, 500) });
        rerender();
      }
    });
    $all('[data-step-up]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-step-up'), 10);
        if (i > 0) { readMeta(); var t = draft.steps[i - 1]; draft.steps[i - 1] = draft.steps[i]; draft.steps[i] = t; rerender(); }
      });
    });
    $all('[data-step-down]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-step-down'), 10);
        if (i < draft.steps.length - 1) { readMeta(); var t = draft.steps[i + 1]; draft.steps[i + 1] = draft.steps[i]; draft.steps[i] = t; rerender(); }
      });
    });
    $all('[data-step-del]', host).forEach(function (b) {
      b.addEventListener('click', function () { readMeta(); draft.steps.splice(parseInt(b.getAttribute('data-step-del'), 10), 1); rerender(); });
    });
    var saveBtn = host.querySelector('[data-act="save"]');
    if (saveBtn) saveBtn.addEventListener('click', function () {
      readMeta();
      var problems = validateLab(draft);
      var box = $('.bl-edit-problems', host);
      if (problems.length) {
        if (box) box.innerHTML = '<p><strong>Before saving, fix:</strong></p><ul><li>' + problems.map(esc).join('</li><li>') + '</li></ul>';
        return;
      }
      var saved = saveLab(draft);
      if (!saved) {
        if (box) box.innerHTML = '<p><strong>Could not save this lab.</strong> Check the name and try again (at most ' + MAX_LABS + ' custom labs).</p>';
        return;
      }
      draft = null; view = 'list'; render();
      if (L && L.toast) L.toast('Custom lab saved.');
    });
    var cancelBtn = host.querySelector('[data-act="cancel"]');
    if (cancelBtn) cancelBtn.addEventListener('click', function () { draft = null; view = 'list'; render(); });
  }

  function renderPlay(host) {
    var lab = get(playingId);
    if (!lab) { view = 'list'; renderList(host); return; }
    var total = lab.steps.length;
    var allStepsDone = total > 0 && lab.steps.every(function (s, i) { return !!playDone[i]; });
    var h = '<div class="card"><h2>' + esc(lab.name) + '</h2>' +
      '<p class="muted">' + esc(lab.department) + ' · custom lab · ' + total + ' step' + (total === 1 ? '' : 's') + '</p>' +
      (lab.description ? '<p>' + esc(lab.description) + '</p>' : '') +
      (lab.objectives.length ? '<h3>Learning objectives</h3><ul>' + lab.objectives.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul>' : '') +
      '<h3>Your bench</h3><div class="row">' + lab.equipment.map(function (id) {
        var rec = regRec(id);
        var sName = lab.samples[id] ? sampleName(id, lab.samples[id]) : '';
        return '<span class="badge">' + esc(rec ? rec.name : id) + (sName ? ' — ' + esc(sName) : '') + '</span>';
      }).join(' ') + '</div>' +
      '<p class="muted">' + esc(BOUNDARY_NOTE) + '</p></div>' +
      '<div class="card"><h3>Workflow</h3><ol>' + lab.steps.map(function (s, i) {
        var rec = regRec(s.instrumentId);
        var isCurrent = i === playStep;
        var done = !!playDone[i];
        return '<li' + (isCurrent ? ' style="font-weight:600"' : '') + '><strong>' + esc(rec ? rec.name : s.instrumentId) + ':</strong> ' + esc(s.action) +
          ' <span class="muted">→ expect: ' + esc(s.expected) + '</span> ' +
          (done ? '<span class="badge">Done ✓</span>' : '') +
          '<div class="row" style="margin:6px 0">' +
          '<button type="button" class="btn btn-small" data-open-ins="' + esc(s.instrumentId) + '">Open ' + esc(rec ? rec.name : s.instrumentId) + ' →</button>' +
          (isCurrent && !done ? '<button type="button" class="btn btn-small primary" data-step-done="' + i + '">Mark done &amp; next</button>' : '') +
          '</div></li>';
      }).join('') + '</ol>' +
      (allStepsDone ? '<p><strong>All steps done ✓</strong> — now the checkpoints.</p>' : '<p class="muted">Work through the steps in order. Open the instrument for a step to run it in the real simulation, then mark the step done.</p>') + '</div>';
    if (allStepsDone && lab.checkpoints.length) {
      h += '<div class="card"><h3>Knowledge checkpoints</h3>' +
        lab.checkpoints.map(function (c, i) {
          var state = playChecks[i];
          return '<div style="margin:10px 0"><p><strong>Q' + (i + 1) + ':</strong> ' + esc(c.q) + '</p>' +
            (state === 'correct'
              ? '<p>✓ Correct — ' + esc(c.a) + '</p>'
              : '<div class="row"><input type="text" data-ck-answer="' + i + '" placeholder="Your answer" style="padding:6px;width:280px;max-width:100%;"> <button type="button" class="btn" data-ck-check="' + i + '">Check</button></div>' +
                (state === 'wrong' ? '<p>✗ Not quite — try again. The answer is in the steps above, or in the instrument you just used.</p>' : '')) +
            '</div>';
        }).join('') + '</div>';
    } else if (allStepsDone) {
      h += '<div class="card"><h3>Knowledge checkpoints</h3><p class="muted">This lab has no checkpoints.</p></div>';
    }
    var checksDone = lab.checkpoints.length && lab.checkpoints.every(function (c, i) { return playChecks[i] === 'correct'; });
    if (allStepsDone && (!lab.checkpoints.length || checksDone)) {
      h += '<div class="card"><h3>Lab complete ✓</h3><p>You finished all ' + total + ' steps' + (lab.checkpoints.length ? ' and all ' + lab.checkpoints.length + ' checkpoints' : '') + '.</p>' +
        '<div class="row"><button type="button" class="btn primary" data-act="save-result">💾 Save result to Notebook</button></div></div>';
    }
    h += '<div class="row"><button type="button" class="btn" data-act="back">← Back to Lab Builder</button></div>';
    host.innerHTML = h;
    $all('[data-open-ins]', host).forEach(function (b) {
      b.addEventListener('click', function () { openInstrument(b.getAttribute('data-open-ins')); });
    });
    $all('[data-step-done]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-step-done'), 10);
        playDone[i] = true;
        playStep = Math.min(i + 1, total - 1);
        render();
      });
    });
    $all('[data-ck-check]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-ck-check'), 10);
        var input = host.querySelector('[data-ck-answer="' + i + '"]');
        var ans = input ? input.value : '';
        playChecks[i] = checkAnswer(lab.checkpoints[i], ans) ? 'correct' : 'wrong';
        render();
      });
    });
    var saveRes = host.querySelector('[data-act="save-result"]');
    if (saveRes) saveRes.addEventListener('click', function () {
      if (L && L.saveNote) {
        var lines = [lab.name + ' — custom lab result', 'Department: ' + lab.department,
          'Steps completed: ' + total + ' / ' + total,
          'Checkpoints: ' + lab.checkpoints.filter(function (c, i) { return playChecks[i] === 'correct'; }).length + ' / ' + lab.checkpoints.length + ' correct'];
        lab.steps.forEach(function (s, i) {
          var rec = regRec(s.instrumentId);
          lines.push((i + 1) + '. ' + (rec ? rec.name : s.instrumentId) + ': ' + s.action + ' → expected: ' + s.expected);
        });
        L.saveNote(lab.name + ' — custom lab result', lines.join('\n'));
      }
      if (L && L.addXP) L.addXP(15);
    });
    var back = host.querySelector('[data-act="back"]');
    if (back) back.addEventListener('click', function () { playingId = null; view = 'list'; render(); });
  }

  function openLab(id) {
    if (!get(id)) return;
    playingId = id;
    playStep = 0;
    playChecks = {};
    playDone = {};
    view = 'play';
    render();
  }

  // Load the browser copy synchronously so the list is never empty
  // while the server copy is fetched (same as courses.js).
  labs = loadLocal();

  window.LaboraBuilder = {
    render: render, open: openLab, openLab: openLab,
    refreshFromServer: refreshFromServer, list: list, get: get,
    saveLab: saveLab, deleteLab: deleteLab, duplicateLab: duplicateLab,
    sanitiseLab: sanitiseLab, validateLab: validateLab, blankLab: blankLab,
    canAddEquipment: canAddEquipment, equipmentChoices: equipmentChoices,
    samplesFor: samplesFor, checkAnswer: checkAnswer,
    DEPARTMENTS: DEPARTMENTS, SAMPLES: SAMPLES, LS_KEY: LS_KEY
  };
})();
