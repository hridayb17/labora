// Labora pre-lab / post-lab workflow (workflow.js) — Phase 2 part 4.
//
// One workflow per generated lab / manual, in two halves:
//
//   BEFORE the physical lab (pre-lab): manual, objectives, theory,
//   instruments to explore, the generated virtual lab, calculation
//   practice, the pre-lab quiz, and review of difficult concepts.
//   AFTER the physical lab (post-lab): real observations (text +
//   photos), real measurements, actual-vs-expected comparison, data
//   analysis, a graph from the student's own numbers, error-source
//   guidance, mechanisms review, a lab-report helper, and the
//   post-lab assessment.
//
// NO AI. Nothing here generates content: quizzes, concepts,
// instruments, calculators and Molecular View links come from the
// lab's own Manual-to-Lab spec (or, for concepts, from the student's
// own past wrong answers recorded by the exams module). Error
// sources are a fixed, deterministic list per technique, labelled as
// general educational guidance — never a diagnosis of the student's
// data. The report helper is a structure + checklist; the student
// writes the report text themselves.
//
// REAL vs SIMULATED, everywhere: anything the student records after
// the physical lab is labelled "Your real result"; anything from
// Labora's virtual lab is labelled "Simulated result". The two are
// never mixed, never averaged, and a comparison only ever shows
// numbers the student entered themselves.
//
// NEVER FABRICATE: empty fields stay empty ("not recorded"). A graph
// is drawn only from numeric measurements the student entered; with
// none entered there is no graph, only the honest empty state.
// NEVER OVERWRITE: editing an observation or a measurement keeps the
// previous value in a revision history list with a timestamp.
//
// Storage: per-account via GET/PUT /api/workflow when logged in,
// localStorage ('labora-workflow-v1') when signed out — the same
// server-wins pattern as My Courses (see courses.js). Quiz
// completion recorded here (manuals.js calls recordQuizCompletion
// when a pre/post-lab quiz finishes) feeds the course progress
// summary — the gap part 3 left open.
(function () {
  'use strict';

  var L = (typeof window !== 'undefined' && window.Labora) || null;
  var LS_KEY = 'labora-workflow-v1';

  // Observation photos: kept small on purpose. A phone photo is
  // several MB; storing it raw would blow the per-account document
  // cap and slow every sync. 150 KB per file / 4 photos per lab is
  // enough for a legible bench photo after the browser resizes it —
  // and the file input resizes oversized images down before storing.
  var MAX_IMAGES_PER_LAB = 4;
  var MAX_IMAGE_BYTES = 150 * 1024;
  var MAX_IMAGE_DATAURL_CHARS = 220000;

  /* ================================================================
   * 1. PURE MODEL — steps, records, comparison, chart, error sources
   *    (no DOM, no network: every function here is unit-testable)
   * ================================================================ */

  var PRE_STEPS = [
    { id: 'manual', label: 'Upload / review your manual', hint: 'The manual is the source of truth for this lab — everything below comes from it.' },
    { id: 'objectives', label: 'Read the objectives', hint: 'Know what the lab is trying to show before you start.' },
    { id: 'theory', label: 'Read the theory / background', hint: 'The background section of your manual, in your own words afterwards if it helps.' },
    { id: 'instruments', label: 'Explore the instruments in the Virtual Lab', hint: 'Open each instrument your manual mentions and try its controls before the real thing.' },
    { id: 'virtuallab', label: 'Complete the generated virtual lab', hint: 'Work through the guided session in Manual-to-Lab — steps, checkpoints and results workspace.' },
    { id: 'calculations', label: 'Practise the relevant calculations', hint: 'Use the Toolkit calculators your manual points to, with your own numbers.' },
    { id: 'quiz', label: 'Complete the pre-lab quiz', hint: 'Questions generated from your own manual. Completing it here ticks this step automatically.' },
    { id: 'concepts', label: 'Review difficult concepts', hint: 'Concepts from your manual, plus any you have got wrong more than once in practice assessments.' }
  ];
  // 'images' is optional: it is shown and stored, but does not count
  // towards post-lab progress, so a lab with no photos to take is
  // never stuck below 100%.
  var POST_STEPS = [
    { id: 'observations', label: 'Record your actual observations', hint: 'What you really saw in the physical lab — in your own words. Labelled "Your real result".' },
    { id: 'images', label: 'Upload photos of your actual observations', hint: 'Optional. A photo of your gel, plate or setup — stored with this record.', optional: true },
    { id: 'measurements', label: 'Enter your real measurements', hint: 'Labelled values with units, as you read them off the instrument. Nothing is filled in for you.' },
    { id: 'compare', label: 'Compare actual vs expected', hint: 'Your numbers next to what the manual expected. Differences are computed only from numbers you entered.' },
    { id: 'analyse', label: 'Analyse your data', hint: 'Gel Scan, R Code Lab or the Toolkit — with your real measurements, not simulated ones.' },
    { id: 'graph', label: 'Generate a graph from your own data', hint: 'A chart drawn only from the measurements you entered above.' },
    { id: 'errors', label: 'Review likely error sources', hint: 'Common error sources for this lab\u2019s techniques — general guidance, not a diagnosis of your data.' },
    { id: 'mechanisms', label: 'Review the mechanisms in Molecular View', hint: 'Watch the mechanism behind what you did, at molecular scale.' },
    { id: 'report', label: 'Prepare your lab report', hint: 'Structure + checklist below. You write the report text yourself — Labora does not write it for you.' },
    { id: 'assessment', label: 'Complete the post-lab assessment', hint: 'The post-lab quiz from your manual, or a practice assessment in Learn. Completing the quiz ticks this step automatically.' }
  ];

  var REPORT_STRUCTURE = [
    { section: 'Title', prompt: 'A short, specific title naming the technique and what was measured.' },
    { section: 'Aim', prompt: 'One or two sentences: what were you trying to find out or do?' },
    { section: 'Introduction / Background', prompt: 'The theory behind the lab, in your own words, with the key principle stated.' },
    { section: 'Methods', prompt: 'What you actually did, in the order you did it — enough detail for someone else to repeat it.' },
    { section: 'Results', prompt: 'Your real observations and measurements, labelled as your real results. Include your graph and state what was not recorded.' },
    { section: 'Discussion', prompt: 'Did your results match what the manual expected? What differed, and which error sources could explain it?' },
    { section: 'Conclusion', prompt: 'One paragraph answering the aim directly, based only on your own results.' },
    { section: 'References', prompt: 'Your manual and any sources you actually used.' }
  ];
  var REPORT_CHECKS = [
    { id: 'aim-stated', label: 'Aim is stated and the conclusion answers it' },
    { id: 'methods-repeatable', label: 'Methods describe what I actually did, in order' },
    { id: 'results-real', label: 'Results are labelled as my real results (not simulated)' },
    { id: 'figures-captioned', label: 'Every figure / graph has a caption and units' },
    { id: 'missing-stated', label: 'Anything not recorded is stated as not recorded, not guessed' },
    { id: 'errors-discussed', label: 'Differences from expected are discussed with plausible error sources' },
    { id: 'references-listed', label: 'Manual and sources I used are listed' },
    { id: 'proofread', label: 'Proofread — numbers, units and labels checked' }
  ];

  // Deterministic error sources per technique. These are general
  // educational guidance about what commonly goes wrong with a
  // technique — they are NOT a diagnosis of this student's data,
  // and the UI says so next to the list.
  var ERROR_SOURCES = {
    pipetting: [
      'Wrong volume setting, or the volume dial moved between samples',
      'Tip not seated firmly, or a tip reused between different samples',
      'Pipetting too fast, or releasing the plunger to the second stop while drawing up',
      'Liquid clinging to the outside of the tip, or an air bubble in the tip'
    ],
    gel: [
      'Wells overloaded, or sample leaked between wells while loading',
      'Gel percentage wrong for the fragment sizes being separated',
      'Voltage too high (bands smear from heating) or run stopped too early / late',
      'Ladder loaded in the wrong lane, or bands read against the wrong ladder band'
    ],
    pcr: [
      'Primer-dimer from excess primer, or primers annealing to the wrong site',
      'Template too dilute, degraded, or containing an inhibitor',
      'Wrong annealing temperature for these primers',
      'Too many cycles (non-specific products) or too few (band too faint to see)'
    ],
    spectrophotometry: [
      'Cuvette not blanked, or blanked with the wrong solution',
      'Cuvette dirty, scratched, or fingerprinted on the clear faces',
      'Sample too concentrated to be in the linear range (absorbance above ~1.0)',
      'Wrong wavelength, or the wrong blank for the buffer used'
    ],
    centrifuge: [
      'Tubes not balanced across the rotor',
      'Spin reported as rpm instead of × g, so it cannot be reproduced on another rotor',
      'Pellet disturbed when the supernatant was removed',
      'Spin time or temperature different from the manual'
    ],
    titration: [
      'Burette not rinsed with the titrant, or an air bubble in the tap / tip',
      'Overshooting the endpoint — adding titrant past the first permanent colour change',
      'Reading the meniscus at the wrong level, or parallax when reading the burette',
      'Indicator added in a different amount than the manual specifies'
    ],
    microscopy: [
      'Specimen out of focus, or the wrong objective for the detail being observed',
      'Condenser / light intensity not adjusted for the specimen',
      'Slide preparation uneven — too much or too little sample, or air bubbles under the coverslip'
    ],
    generic: [
      'A reagent made up at the wrong concentration, or a dilution factor applied twice (or not at all)',
      'Incubation time or temperature different from the manual',
      'Samples mixed up, mislabelled, or loaded in the wrong order',
      'A reading taken before the reaction or instrument had stabilised'
    ]
  };
  var ERROR_KEYWORDS = [
    [/pipet/i, 'pipetting'], [/gel|electrophores/i, 'gel'],
    [/pcr|amplif/i, 'pcr'], [/spectro|a260|absorbance|beer/i, 'spectrophotometry'],
    [/centrifug|spin/i, 'centrifuge'], [/titrat/i, 'titration'],
    [/microscop|slide|stain/i, 'microscopy']
  ];

  function cleanStr(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
  function uid(prefix) {
    return (prefix || 'wf') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function nowIso() { return new Date().toISOString(); }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function normLabel(s) { return cleanStr(s, 120).toLowerCase().replace(/\s+/g, ' '); }

  function stepsFor(phase) { return phase === 'post' ? POST_STEPS : PRE_STEPS; }
  function requiredSteps(phase) { return stepsFor(phase).filter(function (s) { return !s.optional; }); }

  function createRecord(labId, labTitle, courseId, manualId) {
    return {
      labId: cleanStr(labId, 100) || uid('lab'), labTitle: cleanStr(labTitle, 120) || 'Untitled lab',
      courseId: cleanStr(courseId, 100), manualId: cleanStr(manualId, 100),
      pre: {}, post: {}, quiz: { pre: null, post: null },
      observations: [], images: [], measurements: [],
      report: { checks: {}, draft: '' },
      createdAt: nowIso(), updatedAt: nowIso()
    };
  }

  function sanitiseRecord(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var labId = cleanStr(raw.labId, 100);
    if (!labId) return null;
    function boolMap(v) {
      var out = {};
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        Object.keys(v).forEach(function (k) { if (v[k] === true) out[cleanStr(k, 40)] = true; });
      }
      return out;
    }
    function arr(v) { return Array.isArray(v) ? v : []; }
    var rec = createRecord(labId, raw.labTitle, raw.courseId, raw.manualId);
    rec.pre = boolMap(raw.pre);
    rec.post = boolMap(raw.post);
    ['pre', 'post'].forEach(function (kind) {
      var q = raw.quiz && raw.quiz[kind];
      if (q && typeof q === 'object' && typeof q.score === 'number' && typeof q.max === 'number' && q.max > 0) {
        rec.quiz[kind] = {
          score: Math.max(0, Math.min(q.max, Math.floor(q.score))), max: Math.floor(q.max),
          date: cleanStr(q.date, 40) || nowIso().slice(0, 10)
        };
      }
    });
    rec.observations = arr(raw.observations).filter(function (o) { return o && typeof o === 'object' && cleanStr(o.text, 4000); }).slice(0, 100)
      .map(function (o) {
        return {
          id: cleanStr(o.id, 100) || uid('obs'), text: cleanStr(o.text, 4000),
          at: cleanStr(o.at, 40) || nowIso(),
          history: arr(o.history).filter(function (h) { return h && cleanStr(h.text, 4000); }).slice(0, 20)
            .map(function (h) { return { text: cleanStr(h.text, 4000), at: cleanStr(h.at, 40) || '' }; })
        };
      });
    rec.images = arr(raw.images).filter(function (im) {
      return im && typeof im === 'object' && typeof im.dataUrl === 'string' &&
        im.dataUrl.indexOf('data:image/') === 0 && im.dataUrl.length <= MAX_IMAGE_DATAURL_CHARS;
    }).slice(0, MAX_IMAGES_PER_LAB)
      .map(function (im) {
        return { id: cleanStr(im.id, 100) || uid('img'), name: cleanStr(im.name, 120) || 'observation photo', dataUrl: im.dataUrl, at: cleanStr(im.at, 40) || nowIso() };
      });
    rec.measurements = arr(raw.measurements).filter(function (m) { return m && typeof m === 'object' && cleanStr(m.label, 120); }).slice(0, 100)
      .map(function (m) {
        var val = typeof m.value === 'number' && isFinite(m.value) ? m.value : null;
        return {
          id: cleanStr(m.id, 100) || uid('meas'), label: cleanStr(m.label, 120),
          value: val, unit: cleanStr(m.unit, 40),
          kind: m.kind === 'expected' ? 'expected' : 'actual',
          at: cleanStr(m.at, 40) || nowIso(),
          history: arr(m.history).filter(function (h) { return h && typeof h === 'object'; }).slice(0, 20)
            .map(function (h) {
              return {
                label: cleanStr(h.label, 120), value: (typeof h.value === 'number' && isFinite(h.value)) ? h.value : null,
                unit: cleanStr(h.unit, 40), kind: h.kind === 'expected' ? 'expected' : 'actual', at: cleanStr(h.at, 40) || ''
              };
            })
        };
      });
    if (raw.report && typeof raw.report === 'object') {
      rec.report.checks = boolMap(raw.report.checks);
      rec.report.draft = cleanStr(raw.report.draft, 20000);
    }
    rec.createdAt = cleanStr(raw.createdAt, 40) || rec.createdAt;
    rec.updatedAt = cleanStr(raw.updatedAt, 40) || nowIso();
    return rec;
  }

  function findRecord(records, labId) {
    for (var i = 0; i < (records || []).length; i++) if (records[i].labId === labId) return records[i];
    return null;
  }
  function getOrCreate(records, labRef) {
    labRef = labRef || {};
    var rec = labRef.labId ? findRecord(records, labRef.labId) : null;
    if (rec) {
      if (labRef.courseId && !rec.courseId) rec.courseId = cleanStr(labRef.courseId, 100);
      if (labRef.manualId && !rec.manualId) rec.manualId = cleanStr(labRef.manualId, 100);
      return rec;
    }
    rec = createRecord(labRef.labId, labRef.labTitle, labRef.courseId, labRef.manualId);
    records.push(rec);
    return rec;
  }
  function touch(rec) { rec.updatedAt = nowIso(); }

  // --- checklist --------------------------------------------------------
  function setStep(records, labId, phase, stepId, done, labRef) {
    var valid = stepsFor(phase).some(function (s) { return s.id === stepId; });
    if (!valid) return null;
    var rec = getOrCreate(records, Object.assign({}, labRef, { labId: labId }));
    rec[phase][stepId] = !!done;
    if (!done) delete rec[phase][stepId];
    touch(rec);
    return rec;
  }
  function getProgress(record) {
    if (!record) return { preDone: 0, preTotal: requiredSteps('pre').length, postDone: 0, postTotal: requiredSteps('post').length, prePct: 0, postPct: 0, pct: 0 };
    var preReq = requiredSteps('pre'), postReq = requiredSteps('post');
    var preDone = preReq.filter(function (s) { return record.pre && record.pre[s.id]; }).length;
    var postDone = postReq.filter(function (s) { return record.post && record.post[s.id]; }).length;
    var prePct = preReq.length ? Math.round(100 * preDone / preReq.length) : 0;
    var postPct = postReq.length ? Math.round(100 * postDone / postReq.length) : 0;
    return {
      preDone: preDone, preTotal: preReq.length, postDone: postDone, postTotal: postReq.length,
      prePct: prePct, postPct: postPct, pct: Math.round((prePct + postPct) / 2)
    };
  }

  // --- quiz completion (fills the part-3 gap) ---------------------------
  // Called by Manual-to-Lab when a pre/post-lab quiz finishes. The
  // completion is stored on the workflow record AND ticks the matching
  // checklist step, so My Courses can count it in course progress.
  function recordQuizCompletion(records, data) {
    if (!data || (data.kind !== 'pre' && data.kind !== 'post')) return null;
    if (typeof data.score !== 'number' || typeof data.max !== 'number' || data.max <= 0) return null;
    var rec = getOrCreate(records, { labId: data.labId, labTitle: data.labTitle, courseId: data.courseId, manualId: data.manualId });
    rec.quiz[data.kind] = {
      score: Math.max(0, Math.min(data.max, Math.floor(data.score))), max: Math.floor(data.max),
      date: nowIso().slice(0, 10)
    };
    if (data.kind === 'pre') rec.pre.quiz = true;
    else rec.post.assessment = true;
    touch(rec);
    return rec;
  }
  // Quiz completions belonging to one course: a record counts when its
  // lab is one of the course's assigned labs or one of its sessions'
  // linked labs. Pure — takes the records list, so tests need no DOM.
  function quizCompletionsForCourse(records, course) {
    var out = { pre: 0, post: 0, labs: [] };
    if (!course) return out;
    var labIds = {};
    (course.labs || []).forEach(function (l) { if (l.id) labIds[l.id] = true; });
    (course.sessions || []).forEach(function (s) { if (s.labId) labIds[s.labId] = true; });
    (records || []).forEach(function (r) {
      if (!labIds[r.labId]) return;
      if (r.quiz && r.quiz.pre) out.pre++;
      if (r.quiz && r.quiz.post) out.post++;
      out.labs.push(r.labId);
    });
    return out;
  }

  // --- observations (never overwrite: edits keep history) --------------
  function addObservation(records, labId, text, labRef) {
    var t = cleanStr(text, 4000);
    if (!t) return null;
    var rec = getOrCreate(records, Object.assign({}, labRef, { labId: labId }));
    var o = { id: uid('obs'), text: t, at: nowIso(), history: [] };
    rec.observations.push(o);
    rec.post.observations = true;
    touch(rec);
    return o;
  }
  function editObservation(records, labId, obsId, newText) {
    var rec = findRecord(records, labId);
    if (!rec) return null;
    var o = null;
    rec.observations.forEach(function (x) { if (x.id === obsId) o = x; });
    if (!o) return null;
    var t = cleanStr(newText, 4000);
    if (!t || t === o.text) return null;
    o.history.push({ text: o.text, at: o.at });
    o.text = t;
    o.at = nowIso();
    touch(rec);
    return o;
  }
  function deleteObservation(records, labId, obsId) {
    var rec = findRecord(records, labId);
    if (!rec) return false;
    var before = rec.observations.length;
    rec.observations = rec.observations.filter(function (o) { return o.id !== obsId; });
    if (rec.observations.length === before) return false;
    touch(rec);
    return true;
  }

  // --- observation images ------------------------------------------------
  function addImage(records, labId, img, labRef) {
    var rec = getOrCreate(records, Object.assign({}, labRef, { labId: labId }));
    if (!img || typeof img.dataUrl !== 'string' || img.dataUrl.indexOf('data:image/') !== 0)
      return { ok: false, error: 'That file is not an image.' };
    if (img.dataUrl.length > MAX_IMAGE_DATAURL_CHARS)
      return { ok: false, error: 'That photo is too large to store (over ~150 KB). Take a smaller photo, or crop it first.' };
    if (rec.images.length >= MAX_IMAGES_PER_LAB)
      return { ok: false, error: 'This lab already has ' + MAX_IMAGES_PER_LAB + ' photos — delete one before adding another.' };
    var entry = { id: uid('img'), name: cleanStr(img.name, 120) || 'observation photo', dataUrl: img.dataUrl, at: nowIso() };
    rec.images.push(entry);
    rec.post.images = true;
    touch(rec);
    return { ok: true, image: entry };
  }
  function deleteImage(records, labId, imageId) {
    var rec = findRecord(records, labId);
    if (!rec) return false;
    var before = rec.images.length;
    rec.images = rec.images.filter(function (im) { return im.id !== imageId; });
    if (rec.images.length === before) return false;
    touch(rec);
    return true;
  }

  // --- measurements (never overwrite: edits keep history) ---------------
  function addMeasurement(records, labId, data, labRef) {
    var label = cleanStr(data && data.label, 120);
    if (!label) return null;
    var value = typeof data.value === 'number' && isFinite(data.value) ? data.value : null;
    var rec = getOrCreate(records, Object.assign({}, labRef, { labId: labId }));
    var m = {
      id: uid('meas'), label: label, value: value, unit: cleanStr(data.unit, 40),
      kind: data.kind === 'expected' ? 'expected' : 'actual', at: nowIso(), history: []
    };
    rec.measurements.push(m);
    if (m.kind === 'actual' && value !== null) rec.post.measurements = true;
    touch(rec);
    return m;
  }
  function editMeasurement(records, labId, measId, data) {
    var rec = findRecord(records, labId);
    if (!rec) return null;
    var m = null;
    rec.measurements.forEach(function (x) { if (x.id === measId) m = x; });
    if (!m) return null;
    var label = cleanStr(data && data.label, 120);
    var value = data && typeof data.value === 'number' && isFinite(data.value) ? data.value : null;
    if (!label) return null;
    if (label === m.label && value === m.value && cleanStr(data.unit, 40) === m.unit && (data.kind === 'expected' ? 'expected' : 'actual') === m.kind) return null;
    m.history.push({ label: m.label, value: m.value, unit: m.unit, kind: m.kind, at: m.at });
    m.label = label; m.value = value; m.unit = cleanStr(data.unit, 40);
    m.kind = data.kind === 'expected' ? 'expected' : 'actual';
    m.at = nowIso();
    touch(rec);
    return m;
  }
  function deleteMeasurement(records, labId, measId) {
    var rec = findRecord(records, labId);
    if (!rec) return false;
    var before = rec.measurements.length;
    rec.measurements = rec.measurements.filter(function (m) { return m.id !== measId; });
    if (rec.measurements.length === before) return false;
    touch(rec);
    return true;
  }

  // --- actual vs expected: only from the student's own numbers -----------
  // Groups measurements by label. A pair is shown only when the student
  // entered BOTH an expected and an actual value for that label; the
  // difference and % difference are computed from those two numbers.
  // Labels with only one side show "not recorded" for the other side.
  // The A260/A280 ratio is derived only when the student entered both
  // absorbances as actual measurements.
  function compareMeasurements(measurements) {
    var byLabel = {};
    (measurements || []).forEach(function (m) {
      var key = normLabel(m.label);
      if (!key) return;
      if (!byLabel[key]) byLabel[key] = { label: m.label, expected: null, actual: null, unit: m.unit || '' };
      if (m.kind === 'expected') byLabel[key].expected = m;
      else byLabel[key].actual = m;
      if (!byLabel[key].unit && m.unit) byLabel[key].unit = m.unit;
    });
    var rows = Object.keys(byLabel).map(function (key) {
      var g = byLabel[key];
      var row = {
        label: g.label, unit: g.unit,
        expected: g.expected && g.expected.value !== null ? g.expected.value : null,
        actual: g.actual && g.actual.value !== null ? g.actual.value : null,
        diff: null, pctDiff: null
      };
      if (row.expected !== null && row.actual !== null) {
        row.diff = row.actual - row.expected;
        row.pctDiff = row.expected !== 0 ? (100 * (row.actual - row.expected)) / row.expected : null;
      }
      return row;
    });
    var derived = [];
    var a260 = null, a280 = null;
    (measurements || []).forEach(function (m) {
      if (m.kind !== 'actual' || m.value === null) return;
      var l = normLabel(m.label);
      if (l === 'a260') a260 = m.value;
      if (l === 'a280') a280 = m.value;
    });
    if (a260 !== null && a280 !== null && a280 !== 0) {
      derived.push({ label: 'A260/A280 ratio', value: a260 / a280, note: 'Computed from your own A260 and A280 measurements.' });
    }
    return { rows: rows, derived: derived };
  }

  // --- graph: only from the student's own entered data -------------------
  // Numeric ACTUAL measurements only. No data → null (the UI shows
  // "not recorded", never an invented chart).
  function chartData(measurements) {
    var out = [];
    (measurements || []).forEach(function (m) {
      if (m.kind === 'actual' && typeof m.value === 'number' && isFinite(m.value)) {
        out.push({ label: m.label, value: m.value, unit: m.unit || '' });
      }
    });
    return out;
  }
  function chartSvg(data) {
    if (!data || !data.length) return null;
    var W = 520, H = 240, padL = 8, padB = 34, padT = 14, barGap = 8;
    var max = Math.max.apply(null, data.map(function (d) { return Math.abs(d.value); }));
    if (!max || !isFinite(max)) return null;
    var bw = (W - padL * 2 - barGap * (data.length - 1)) / data.length;
    var parts = ['<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Bar chart of your measurements" style="max-width:520px;background:var(--hatch-widget-surface,#14232D);border-radius:8px">'];
    data.forEach(function (d, i) {
      var h = Math.max(2, Math.abs(d.value) / max * (H - padT - padB));
      var x = padL + i * (bw + barGap);
      var y = H - padB - h;
      parts.push('<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="#46E8B1" rx="3"/>');
      parts.push('<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle" font-size="12" fill="#E8F0F2">' + esc(String(d.value)) + (d.unit ? ' ' + esc(d.unit) : '') + '</text>');
      parts.push('<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 18).toFixed(1) + '" text-anchor="middle" font-size="11" fill="#9AA5B1">' + esc(d.label.length > 18 ? d.label.slice(0, 18) + '…' : d.label) + '</text>');
    });
    parts.push('<line x1="' + padL + '" y1="' + (H - padB) + '" x2="' + (W - padL) + '" y2="' + (H - padB) + '" stroke="#9AA5B1" stroke-width="1"/>');
    parts.push('</svg>');
    return parts.join('');
  }

  // --- error sources ------------------------------------------------------
  function errorSourcesFor(labTitle, instrumentIds) {
    var hay = (labTitle || '') + ' ' + ((instrumentIds || []).join(' '));
    var keys = [];
    ERROR_KEYWORDS.forEach(function (pair) {
      if (pair[0].test(hay) && keys.indexOf(pair[1]) === -1) keys.push(pair[1]);
    });
    var out = [];
    keys.forEach(function (k) {
      ERROR_SOURCES[k].forEach(function (s) { if (out.indexOf(s) === -1) out.push(s); });
    });
    ERROR_SOURCES.generic.forEach(function (s) { if (out.indexOf(s) === -1) out.push(s); });
    return { techniques: keys, sources: out };
  }

  // --- next upcoming session + "Prepare for Your Next Lab" ---------------
  // Candidates come from two places that already exist: course weekly
  // sessions (with dates) and calendar events linked to a course.
  // Past sessions are ignored; the earliest date (then earliest time)
  // wins. Nothing is invented — a session with no linked lab simply
  // recommends opening Manual-to-Lab.
  function nextUpcomingSession(courses, events, today) {
    today = today || todayKey();
    var cands = [];
    (courses || []).forEach(function (c) {
      (c.sessions || []).forEach(function (s) {
        if (!s.date || s.date < today) return;
        cands.push({
          kind: 'session', id: s.id, title: s.title, date: s.date, time: s.time || '',
          courseId: c.id, courseName: c.name, courseCode: c.code || '',
          manualId: s.manualId || '', labId: s.labId || '', labTitle: s.labTitle || '', notes: s.notes || ''
        });
      });
    });
    (events || []).forEach(function (e) {
      if (!e.date || e.date < today || !e.courseId) return;
      var dup = cands.some(function (x) { return x.kind === 'session' && x.id && e.id && x.id === e.id; });
      if (dup) return;
      var c = null;
      (courses || []).forEach(function (x) { if (x.id === e.courseId) c = x; });
      var linked = null;
      if (c) (c.sessions || []).forEach(function (s) { if (s.eventId && e.id && s.eventId === e.id) linked = s; });
      cands.push({
        kind: 'event', id: e.id, title: e.title, date: e.date, time: e.time || '',
        courseId: e.courseId, courseName: c ? c.name : (e.course || ''), courseCode: c ? (c.code || '') : '',
        manualId: linked ? linked.manualId : '', labId: linked ? linked.labId : '', labTitle: linked ? linked.labTitle : '', notes: ''
      });
    });
    if (!cands.length) return null;
    cands.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return (a.time || '') < (b.time || '') ? -1 : 1;
    });
    return cands[0];
  }

  // Recommendations for one session. Instruments, calculators, quizzes
  // and concepts come ONLY from the lab's own spec — and only when
  // that spec is currently open in Manual-to-Lab (specs are held by
  // reference in courses, not copied). Without the spec open, the
  // recommendation honestly says to open the lab first.
  function recommendationsFor(session, spec) {
    var rec = { hasSpec: false, manual: null, instruments: [], calculators: [], quizzes: null, concepts: [], molViews: [] };
    if (!session) return rec;
    if (session.manualId) rec.manual = { id: session.manualId };
    if (!spec) return rec;
    var matches = (session.labId && spec.id === session.labId) ||
      (session.labTitle && spec.title === session.labTitle);
    if (!matches) return rec;
    rec.hasSpec = true;
    rec.instruments = (spec.equipment || []).map(function (e) { return { id: e.registryId, name: e.name }; });
    rec.calculators = (spec.calculators || []).map(function (c) { return { id: c.id, title: c.title }; });
    rec.quizzes = {
      pre: (spec.quizzes && spec.quizzes.preLab) ? spec.quizzes.preLab.length : 0,
      post: (spec.quizzes && spec.quizzes.postLab) ? spec.quizzes.postLab.length : 0
    };
    rec.concepts = (spec.revision || []).slice();
    rec.molViews = (spec.molecularView || []).map(function (m) { return { id: m.id, title: m.title }; });
    rec.objectives = (spec.overview || '').slice(0, 500);
    rec.background = (spec.background || '').slice(0, 500);
    return rec;
  }

  function currentSpec() {
    if (window.LaboraManuals && typeof window.LaboraManuals.getCurrentSpec === 'function') {
      try { return window.LaboraManuals.getCurrentSpec(); } catch (e) { return null; }
    }
    return null;
  }
  function misunderstandingsList() {
    var mis = {};
    try { mis = (L && L.state && L.state.progress && L.state.progress.examMisunderstandings) || {}; } catch (e) { mis = {}; }
    return Object.keys(mis).map(function (k) {
      return { concept: k, wrong: mis[k].wrong || 0, total: mis[k].total || 0 };
    }).filter(function (r) { return r.wrong > 0; })
      .sort(function (a, b) { return b.wrong - a.wrong || b.total - a.total; });
  }
  function courseList() {
    if (window.LaboraCourses && typeof window.LaboraCourses.list === 'function') {
      try { return window.LaboraCourses.list() || []; } catch (e) { return []; }
    }
    return [];
  }
  function stateEvents() { return (L && L.state && Array.isArray(L.state.events)) ? L.state.events : []; }
  function manualName(id) {
    if (window.LaboraManuals && typeof window.LaboraManuals.listDocs === 'function') {
      try {
        var docs = window.LaboraManuals.listDocs() || [];
        for (var i = 0; i < docs.length; i++) {
          if (docs[i].id === id) {
            // Duplicate names get a distinguishing date/size (docLabel);
            // a unique name is shown unchanged.
            if (typeof window.LaboraManuals.docLabel === 'function') return window.LaboraManuals.docLabel(docs[i], docs);
            return docs[i].name;
          }
        }
      } catch (e) { /* fall through */ }
    }
    return id;
  }

  /* ================================================================
   * 2. STORAGE — per-account on the server, localStorage signed out
   * ================================================================ */

  function loadLocal() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_KEY)) || [];
      return raw.map(sanitiseRecord).filter(Boolean);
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

  var records = [];
  var storageMode = 'local';
  var currentLabId = null;
  var currentLabRef = null;

  function loggedIn() { return !!(window.LaboraAuth && window.LaboraAuth.user); }

  function refreshFromServer() {
    if (!loggedIn()) {
      storageMode = 'local';
      records = loadLocal();
      return Promise.resolve(records);
    }
    storageMode = 'account';
    return api('/api/workflow').then(function (res) {
      records = (res.records || []).map(sanitiseRecord).filter(Boolean);
      saveLocal(records);
      return records;
    }).catch(function () {
      storageMode = 'local (server unreachable — showing this browser\u2019s copy)';
      records = loadLocal();
      return records;
    });
  }

  function persist() {
    saveLocal(records);
    if (loggedIn() && storageMode === 'account') {
      return api('/api/workflow', { method: 'PUT', body: JSON.stringify({ records: records }) })
        .catch(function () { /* offline: local copy already saved, retry on next change */ });
    }
    return Promise.resolve();
  }

  /* ================================================================
   * 3. HELPERS FOR OTHER MODULES
   * ================================================================ */

  function list() { return records.slice(); }
  function progressFor(labId) {
    var rec = labId ? findRecord(records, labId) : null;
    return rec ? getProgress(rec) : null;
  }
  function recordQuiz(data) {
    var rec = recordQuizCompletion(records, data);
    if (rec) persist();
    return rec;
  }
  function quizForCourse(course) { return quizCompletionsForCourse(records, course); }
  // Next upcoming session for ONE course (used by the course workspace).
  function nextForCourse(course) {
    if (!course) return null;
    var today = todayKey();
    var sess = (course.sessions || []).filter(function (s) { return s.date && s.date >= today; })
      .slice().sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return (a.time || '') < (b.time || '') ? -1 : 1;
      })[0];
    if (!sess) return null;
    var session = {
      kind: 'session', id: sess.id, title: sess.title, date: sess.date, time: sess.time || '',
      courseId: course.id, courseName: course.name, courseCode: course.code || '',
      manualId: sess.manualId || '', labId: sess.labId || '', labTitle: sess.labTitle || '', notes: sess.notes || ''
    };
    return { session: session, recommendations: recommendationsFor(session, currentSpec()), progress: progressFor(session.labId) };
  }
  function prepareNext() {
    var session = nextUpcomingSession(courseList(), stateEvents());
    if (!session) return null;
    return { session: session, recommendations: recommendationsFor(session, currentSpec()), progress: progressFor(session.labId) };
  }

  function openForLab(labRef, opts) {
    opts = opts || {};
    if (!labRef) return false;
    // Accept { labId, labTitle } or the shorter { id, title }.
    var labId = labRef.labId || labRef.id || '';
    var labTitle = labRef.labTitle || labRef.title || '';
    if (!labId) return false;
    currentLabId = labId;
    currentLabRef = { labId: labId, labTitle: labTitle, courseId: labRef.courseId || '', manualId: labRef.manualId || '' };
    getOrCreate(records, currentLabRef);
    persist();
    if (L) L.show('workflow');
    var host = document.getElementById('workflow');
    if (host) renderInto(host);
    if (opts.courseId && window.LaboraExams && typeof window.LaboraExams.setCourseContext === 'function') {
      window.LaboraExams.setCourseContext(opts.courseId);
    }
    return true;
  }

  /* ================================================================
   * 4. UI
   * ================================================================ */

  function render() {
    var host = document.getElementById('workflow');
    var home = document.getElementById('prepare-next');
    records = loadLocal();
    if (host) renderInto(host);
    if (home) renderPrepareNext(home);
    refreshFromServer().then(function () {
      if (host) renderInto(host);
      if (home) renderPrepareNext(home);
    });
  }

  function progressBar(p) {
    if (!p) return '<p class="muted">No pre/post-lab work recorded for this lab yet.</p>';
    return '<p>Pre-lab: <strong>' + p.preDone + '/' + p.preTotal + ' (' + p.prePct + '%)</strong> · Post-lab: <strong>' +
      p.postDone + '/' + p.postTotal + ' (' + p.postPct + '%)</strong></p>';
  }

  function daysUntil(dateStr) {
    var today = new Date(todayKey() + 'T00:00:00');
    var d = new Date(dateStr + 'T00:00:00');
    return Math.round((d - today) / 86400000);
  }

  function prepareNextHtml(prep) {
    if (!prep) {
      return '<h2>Prepare for Your Next Lab</h2>' +
        '<p class="muted">No upcoming lab sessions yet. Add a weekly session with a date in My Courses, or a lab session in Calendar, and your preparation checklist will appear here.</p>' +
        '<p><button type="button" class="btn" data-goto-courses>Open My Courses →</button></p>';
    }
    var s = prep.session, rec = prep.recommendations;
    var n = daysUntil(s.date);
    var when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days';
    var html = '<h2>Prepare for Your Next Lab</h2>' +
      '<p><strong>' + esc(s.title) + '</strong> <span class="muted">— ' + esc(s.date) + ' (' + when + ')' +
      (s.time ? ' at ' + esc(s.time) : '') + (s.courseName ? ' · ' + esc(s.courseName) : '') + '</span></p>' +
      progressBar(prep.progress);
    if (s.manualId) html += '<p>Manual: <strong>' + esc(manualName(s.manualId)) + '</strong></p>';
    else html += '<p class="muted">No manual linked to this session yet — link one in My Courses.</p>';
    if (s.labTitle) html += '<p>Lab: <strong>' + esc(s.labTitle) + '</strong></p>';
    if (rec.hasSpec) {
      if (rec.instruments.length) html += '<p>Instruments to explore: ' + rec.instruments.map(function (i) { return esc(i.name); }).join(', ') + '</p>';
      if (rec.calculators.length) html += '<p>Calculations to practise: ' + rec.calculators.map(function (c) { return esc(c.title); }).join(', ') + '</p>';
      if (rec.quizzes) html += '<p>Quizzes: pre-lab ' + rec.quizzes.pre + ' question' + (rec.quizzes.pre === 1 ? '' : 's') + ' · post-lab ' + rec.quizzes.post + ' question' + (rec.quizzes.post === 1 ? '' : 's') + '</p>';
      if (rec.concepts.length) html += '<p>Concepts to review: ' + rec.concepts.map(esc).join(', ') + '</p>';
    } else if (s.labId || s.labTitle) {
      html += '<p class="muted">Open the lab in Manual-to-Lab to see its instruments, quizzes and concepts here.</p>';
    }
    // The workflow button must never be a dead disabled control: a
    // session with no generated lab yet still gets a working button that
    // says what is still needed. With a manual linked, the button goes
    // to Manual-to-Lab to generate the lab; without even a manual, it
    // opens the workflow page, where the lab picker lists every lab
    // already generated (including one opened via the lab selector —
    // opening a workflow there creates its record, but does not attach
    // the lab to this session, so the card explains that instead of
    // staying disabled).
    var openBtn;
    if (s.labId) {
      openBtn = '<button type="button" class="btn primary" data-open-workflow-lab="' + esc(s.labId) + '" data-lab-title="' + esc(s.labTitle || s.title) + '" data-course-id="' + esc(s.courseId || '') + '" data-manual-id="' + esc(s.manualId || '') + '">Open pre/post-lab workflow →</button> ';
    } else if (s.manualId) {
      html += '<p class="muted">A manual is linked, but no lab has been generated from it yet — generate the lab to unlock this session’s pre/post-lab workflow.</p>';
      openBtn = '<button type="button" class="btn primary" data-goto-manuals>Generate a lab from the linked manual →</button> ';
    } else {
      html += '<p class="muted">No lab generated for this session yet — generate one from its manual in Manual-to-Lab first, then the workflow unlocks here. Labs already generated are listed on the workflow page.</p>';
      openBtn = '<button type="button" class="btn primary" data-goto-workflow>Open pre/post-lab workflow →</button> ';
    }
    html += '<div class="row">' + openBtn +
      '<button type="button" class="btn" data-goto-manuals>Open Manual-to-Lab →</button></div>';
    return html;
  }

  function renderPrepareNext(home) {
    home.innerHTML = prepareNextHtml(prepareNext());
    wirePrepareButtons(home);
  }

  function wirePrepareButtons(root) {
    if (!root) return;
    Array.prototype.slice.call(root.querySelectorAll('[data-goto-courses]')).forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('courses'); });
    });
    Array.prototype.slice.call(root.querySelectorAll('[data-goto-manuals]')).forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('manuals'); });
    });
    Array.prototype.slice.call(root.querySelectorAll('[data-goto-workflow]')).forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('workflow'); });
    });
    Array.prototype.slice.call(root.querySelectorAll('[data-open-workflow-lab]')).forEach(function (b) {
      b.addEventListener('click', function () {
        var labId = b.getAttribute('data-open-workflow-lab');
        if (!labId) return;
        openForLab({
          labId: labId, labTitle: b.getAttribute('data-lab-title') || '',
          courseId: b.getAttribute('data-course-id') || '', manualId: b.getAttribute('data-manual-id') || ''
        });
      });
    });
  }

  function knownLabs() {
    var seen = {}, out = [];
    function add(id, title, courseId, manualId) {
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push({ labId: id, labTitle: title || id, courseId: courseId || '', manualId: manualId || '' });
    }
    records.forEach(function (r) { add(r.labId, r.labTitle, r.courseId, r.manualId); });
    courseList().forEach(function (c) {
      (c.labs || []).forEach(function (l) { add(l.id, l.title, c.id, ''); });
      (c.sessions || []).forEach(function (s) { if (s.labId) add(s.labId, s.labTitle || s.title, c.id, s.manualId); });
    });
    var spec = currentSpec();
    if (spec) add(spec.id, spec.title, '', '');
    return out;
  }

  function renderInto(host) {
    var labs = knownLabs();
    if (currentLabId && !labs.some(function (l) { return l.labId === currentLabId; })) currentLabId = null;
    if (!currentLabId && labs.length) currentLabId = labs[0].labId;
    var rec = currentLabId ? findRecord(records, currentLabId) : null;
    var labRef = currentLabId ? (labs.filter(function (l) { return l.labId === currentLabId; })[0] || { labId: currentLabId, labTitle: currentLabId }) : null;
    if (labRef && !rec) rec = getOrCreate(records, labRef);
    var spec = currentSpec();
    var specMatches = !!(spec && rec && (spec.id === rec.labId || spec.title === rec.labTitle));
    var useSpec = specMatches ? spec : null;

    var html = '<p class="muted">One workflow per lab: prepare before the physical lab, record what really happened after it. ' +
      'Your real results are always labelled <strong>“Your real result”</strong> — simulated results from Labora\u2019s virtual lab are labelled <strong>“Simulated result”</strong> and are never mixed with them. Stored ' + esc(storageMode) + '.</p>' +
      '<div id="wf-prepare" class="card">' + prepareNextHtml(prepareNext()) + '</div>';

    if (!labs.length) {
      html += '<p class="muted" style="margin-top:16px">No labs yet. Generate a lab in Manual-to-Lab (upload a manual first), or assign a generated lab to a course in My Courses — its pre/post-lab workflow will appear here.</p>' +
        '<p><button type="button" class="btn primary" data-goto-manuals>Open Manual-to-Lab →</button></p>';
      host.innerHTML = html;
      wirePrepareButtons(host);
      return;
    }

    html += '<h3>Choose a lab</h3>' +
      '<form id="wf-pick-form" class="form-stack"><label>Lab <select name="labId">' +
      labs.map(function (l) {
        var p = progressFor(l.labId);
        return '<option value="' + esc(l.labId) + '"' + (l.labId === currentLabId ? ' selected' : '') + '>' +
          esc(l.labTitle) + (p ? ' — pre-lab ' + p.prePct + '% · post-lab ' + p.postPct + '%' : '') + '</option>';
      }).join('') + '</select></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Open this lab\u2019s workflow</button></div></form>';

    if (rec) {
      var p = getProgress(rec);
      html += '<div class="card"><h2 style="margin-top:0">' + esc(rec.labTitle) + '</h2>' + progressBar(p) +
        (rec.courseId ? '<p class="muted">Course: ' + esc(rec.courseId) + '</p>' : '') +
        (useSpec ? '' : '<p class="muted">Tip: open this lab in Manual-to-Lab and its objectives, instruments, calculators, quizzes and concepts will fill in below.</p>') +
        '</div>';
      html += preLabHtml(rec, useSpec);
      html += postLabHtml(rec, useSpec);
    }
    host.innerHTML = html;
    wirePrepareButtons(host);

    var pickForm = document.getElementById('wf-pick-form');
    if (pickForm) pickForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var sel = pickForm.querySelector('select[name="labId"]');
      if (!sel || !sel.value) return;
      var l = labs.filter(function (x) { return x.labId === sel.value; })[0];
      if (l) openForLab(l);
    });
    wireWorkflow(host, rec, useSpec);
  }

  function stepRowHtml(rec, phase, step, spec) {
    var done = !!(rec[phase] && rec[phase][step.id]);
    var extra = '';
    if (step.id === 'quiz' && phase === 'pre' && rec.quiz.pre) {
      extra = ' <span class="muted">Completed ' + esc(rec.quiz.pre.date) + ' — ' + rec.quiz.pre.score + '/' + rec.quiz.pre.max + '</span>';
    }
    if (step.id === 'assessment' && phase === 'post' && rec.quiz.post) {
      extra = ' <span class="muted">Completed ' + esc(rec.quiz.post.date) + ' — ' + rec.quiz.post.score + '/' + rec.quiz.post.max + '</span>';
    }
    return '<label class="exp-check-row"><input type="checkbox" class="exp-check" data-wf-step="' + phase + ':' + step.id + '"' + (done ? ' checked' : '') + '> ' +
      '<span><strong>' + esc(step.label) + '</strong>' + (step.optional ? ' <span class="muted">(optional)</span>' : '') +
      '<br><span class="muted">' + esc(step.hint) + '</span>' + extra + '</span></label>';
  }

  function preLabHtml(rec, spec) {
    var mis = misunderstandingsList();
    var html = '<h3>Before the lab — pre-lab checklist</h3>' +
      PRE_STEPS.map(function (s) { return stepRowHtml(rec, 'pre', s, spec); }).join('');
    if (spec) {
      html += '<h4>Objectives</h4><p>' + esc(spec.overview || 'No objectives were found in the manual.') + '</p>' +
        '<h4>Theory / background</h4><p>' + esc(spec.background || 'No background section was found in the manual.') + '</p>';
      if ((spec.equipment || []).length) {
        html += '<h4>Instruments to explore</h4><ul style="margin:4px 0;padding-left:20px">' +
          spec.equipment.map(function (e) {
            return '<li>' + esc(e.name) + ' <button type="button" class="btn-small" data-open-ins="' + esc(e.registryId) + '">Open in Virtual Lab →</button></li>';
          }).join('') + '</ul>';
      }
      if ((spec.unsupported || []).length) {
        html += '<p class="muted">Not simulated in Labora (conceptual only): ' + spec.unsupported.map(function (u) { return esc(u.name); }).join(', ') + '.</p>';
      }
      html += '<div class="row"><button type="button" class="btn" data-open-session>Complete the generated virtual lab →</button></div>';
      if ((spec.calculators || []).length) {
        html += '<h4>Calculations to practise</h4><ul style="margin:4px 0;padding-left:20px">' +
          spec.calculators.map(function (c) {
            return '<li>' + esc(c.title) + ' <button type="button" class="btn-small" data-open-calc="' + esc(c.id) + '">Open calculator →</button></li>';
          }).join('') + '</ul>';
      }
      html += '<div class="row"><button type="button" class="btn" data-open-quiz="pre">Take the pre-lab quiz →</button></div>';
    } else {
      html += '<p class="muted">Open this lab in Manual-to-Lab to see its objectives, theory, instruments, calculators and pre-lab quiz here.</p>' +
        '<div class="row"><button type="button" class="btn" data-goto-manuals>Open Manual-to-Lab →</button></div>';
    }
    html += '<h4>Review difficult concepts</h4>';
    var concepts = spec ? (spec.revision || []) : [];
    if (concepts.length) {
      html += '<p>From your manual:</p><ul style="margin:4px 0;padding-left:20px">' +
        concepts.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>';
    } else {
      html += '<p class="muted">No concepts extracted for this lab yet — open it in Manual-to-Lab first.</p>';
    }
    if (mis.length) {
      html += '<p>From your past wrong answers (practice assessments):</p><ul style="margin:4px 0;padding-left:20px">' +
        mis.slice(0, 5).map(function (m) {
          return '<li><strong>' + esc(m.concept) + '</strong> — wrong ' + m.wrong + ' of ' + m.total + ' time' + (m.total === 1 ? '' : 's') + '</li>';
        }).join('') + '</ul>';
    } else {
      html += '<p class="muted">No recurring wrong answers yet — your past assessment mistakes will show up here when there are any.</p>';
    }
    if (spec && (spec.molecularView || []).length) {
      html += '<p>Mechanisms for this lab:</p><div class="row">' +
        spec.molecularView.map(function (m) {
          return '<button type="button" class="btn-small" data-open-mol="' + esc(m.id) + '">' + esc(m.title) + ' →</button>';
        }).join(' ') + '</div>';
    }
    return html;
  }

  function postLabHtml(rec, spec) {
    var cmp = compareMeasurements(rec.measurements);
    var chart = chartSvg(chartData(rec.measurements));
    var err = errorSourcesFor(rec.labTitle, spec ? (spec.equipment || []).map(function (e) { return e.registryId; }) : []);
    var html = '<h3>After the lab — your real results</h3>' +
      '<p class="muted"><strong>Your real result</strong> = what you observed or measured in the physical lab. ' +
      '<strong>Simulated result</strong> = what Labora\u2019s virtual lab produced. They are kept separate throughout this page.</p>' +
      POST_STEPS.map(function (s) { return stepRowHtml(rec, 'post', s, spec); }).join('');

    // Observations
    html += '<h4>Your real observations</h4>' +
      (rec.observations.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + rec.observations.map(function (o) {
            return '<li data-obs-id="' + esc(o.id) + '"><strong>Your real result</strong> — ' + esc(o.text) +
              ' <span class="muted">' + esc(String(o.at || '').slice(0, 10)) + '</span> ' +
              '<button type="button" class="btn-small" data-edit-obs="' + esc(o.id) + '">Edit</button> ' +
              '<button type="button" class="btn-small btn-danger" data-del-obs="' + esc(o.id) + '">Delete</button>' +
              (o.history.length ? '<br><span class="muted">Previous version' + (o.history.length === 1 ? '' : 's') + ': ' +
                o.history.map(function (h) { return '“' + esc(h.text) + '” (' + esc(String(h.at || '').slice(0, 10)) + ')'; }).join('; ') + '</span>' : '') +
              '</li>';
          }).join('') + '</ul>'
        : '<p class="muted">No observations recorded yet — nothing is filled in for you.</p>') +
      '<form id="wf-obs-form" class="form-stack"><label>Observation (your own words) <textarea name="text" rows="2" required maxlength="4000" placeholder="e.g. The gel showed two clear bands; the lower band was fainter."></textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Record observation</button></div></form>' +
      '<div id="wf-obs-edit"></div>';

    // Images
    html += '<h4>Photos of your actual observations</h4>' +
      (rec.images.length
        ? '<div class="row" style="flex-wrap:wrap">' + rec.images.map(function (im) {
            return '<figure style="margin:4px;max-width:220px"><img src="' + esc(im.dataUrl) + '" alt="' + esc(im.name) + '" style="max-width:220px;border-radius:8px">' +
              '<figcaption class="muted">' + esc(im.name) + ' <button type="button" class="btn-small btn-danger" data-del-img="' + esc(im.id) + '">Delete</button></figcaption></figure>';
          }).join('') + '</div>'
        : '<p class="muted">No photos yet — optional, up to ' + MAX_IMAGES_PER_LAB + ' photos per lab (each under ~150 KB).</p>') +
      '<form id="wf-img-form" class="form-stack"><label>Upload a photo <input type="file" name="photo" accept="image/*"></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Add photo</button></div>' +
      '<p class="muted" id="wf-img-msg"></p></form>';

    // Measurements + comparison + graph
    html += '<h4>Your real measurements</h4>' +
      (rec.measurements.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + rec.measurements.map(function (m) {
            return '<li><strong>' + esc(m.label) + ':</strong> ' + (m.value === null ? '<span class="muted">not recorded</span>' : esc(String(m.value)) + (m.unit ? ' ' + esc(m.unit) : '')) +
              ' <span class="muted">(' + (m.kind === 'expected' ? 'expected — from your manual' : 'Your real result') + ' · ' + esc(String(m.at || '').slice(0, 10)) + ')</span> ' +
              '<button type="button" class="btn-small" data-edit-meas="' + esc(m.id) + '">Edit</button> ' +
              '<button type="button" class="btn-small btn-danger" data-del-meas="' + esc(m.id) + '">Delete</button>' +
              (m.history.length ? '<br><span class="muted">Previous value' + (m.history.length === 1 ? '' : 's') + ': ' +
                m.history.map(function (h) { return esc(h.label) + ' = ' + (h.value === null ? 'not recorded' : esc(String(h.value))) + (h.unit ? ' ' + esc(h.unit) : '') + ' (' + esc(String(h.at || '').slice(0, 10)) + ')'; }).join('; ') + '</span>' : '') +
              '</li>';
          }).join('') + '</ul>'
        : '<p class="muted">No measurements entered yet — empty fields stay empty, nothing is guessed.</p>') +
      '<form id="wf-meas-form" class="form-stack">' +
      '<label>What did you measure? <input type="text" name="label" required maxlength="120" placeholder="e.g. A260"></label>' +
      '<label>Value <input type="number" name="value" step="any" placeholder="e.g. 0.85"></label>' +
      '<label>Unit <input type="text" name="unit" maxlength="40" placeholder="e.g. ng/µL"></label>' +
      '<label>Type <select name="kind"><option value="actual">Your real result (measured)</option><option value="expected">Expected (from your manual)</option></select></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Add measurement</button></div></form>' +
      '<div id="wf-meas-edit"></div>';

    html += '<h4>Actual vs expected</h4>';
    if (!cmp.rows.length) {
      html += '<p class="muted">No measurements to compare yet. Enter an expected value and an actual value with the same label (for example, both called “DNA concentration”) and the difference will appear here — computed from your numbers only.</p>';
    } else {
      html += '<table class="wf-table"><thead><tr><th>Measurement</th><th>Expected (from your manual)</th><th>Your real result</th><th>Difference</th></tr></thead><tbody>' +
        cmp.rows.map(function (r) {
          var diff = r.diff === null ? '<span class="muted">—</span>' :
            (r.diff > 0 ? '+' : '') + String(Math.round(r.diff * 1000) / 1000) +
            (r.pctDiff !== null ? ' (' + (r.pctDiff > 0 ? '+' : '') + String(Math.round(r.pctDiff * 10) / 10) + '%)' : '');
          return '<tr><td>' + esc(r.label) + '</td><td>' + (r.expected === null ? '<span class="muted">not recorded</span>' : esc(String(r.expected)) + (r.unit ? ' ' + esc(r.unit) : '')) + '</td>' +
            '<td>' + (r.actual === null ? '<span class="muted">not recorded</span>' : esc(String(r.actual)) + (r.unit ? ' ' + esc(r.unit) : '')) + '</td><td>' + diff + '</td></tr>';
        }).join('') + '</tbody></table>';
      cmp.derived.forEach(function (d) {
        html += '<p>' + esc(d.label) + ' = <strong>' + d.value.toFixed(2) + '</strong> <span class="muted">' + esc(d.note) + '</span></p>';
      });
      html += '<p class="muted">Simulated result for comparison: run the same lab in the Virtual Lab and note what the simulation produced — it is a model, not a measurement, and it is not shown here as a result.</p>';
    }

    html += '<h4>Graph from your own data</h4>';
    if (chart) {
      html += '<p class="muted">Drawn only from the numeric measurements you entered above.</p>' + chart;
    } else {
      html += '<p class="muted">No graph yet — enter at least one numeric measurement above and a chart of your own numbers will appear here.</p>';
    }

    html += '<h4>Analyse your data</h4>' +
      '<div class="row"><button type="button" class="btn" data-goto-analyse="gel-scan">Gel Scan Analysis →</button> ' +
      '<button type="button" class="btn" data-goto-analyse="r-lab">R Code Lab →</button> ' +
      '<button type="button" class="btn" data-goto-toolkit>Scientific Toolkit →</button></div>' +
      '<p class="muted">Analyse with your real measurements. Gel Scan works on a photo of your real gel; R Code Lab runs your own numbers.</p>';

    html += '<h4>Likely error sources</h4>' +
      '<p class="muted">General educational guidance — common error sources for this lab\u2019s techniques. This is <strong>not</strong> a diagnosis of your data.</p>' +
      '<ul style="margin:4px 0;padding-left:20px">' + err.sources.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>';

    html += '<h4>Mechanisms review</h4>';
    if (spec && (spec.molecularView || []).length) {
      html += '<div class="row">' + spec.molecularView.map(function (m) {
        return '<button type="button" class="btn-small" data-open-mol="' + esc(m.id) + '">' + esc(m.title) + ' →</button>';
      }).join(' ') + '</div>';
    } else {
      html += '<p class="muted">Open this lab in Manual-to-Lab to link its Molecular View animations here, or browse them in Learn.</p>' +
        '<div class="row"><button type="button" class="btn" data-goto-learn>Open Learn →</button></div>';
    }

    html += '<h4>Lab-report preparation</h4>' +
      '<p class="muted">Structure for your report — you write the text yourself; Labora does not write it for you.</p>' +
      '<ol style="margin:4px 0;padding-left:20px">' + REPORT_STRUCTURE.map(function (r) {
        return '<li><strong>' + esc(r.section) + ':</strong> ' + esc(r.prompt) + '</li>';
      }).join('') + '</ol>' +
      REPORT_CHECKS.map(function (c) {
        var done = !!(rec.report && rec.report.checks && rec.report.checks[c.id]);
        return '<label class="exp-check-row"><input type="checkbox" class="exp-check" data-wf-report="' + c.id + '"' + (done ? ' checked' : '') + '> <span>' + esc(c.label) + '</span></label>';
      }).join('') +
      '<form id="wf-draft-form" class="form-stack"><label>Your report draft (your own words) <textarea name="draft" rows="6" maxlength="20000" placeholder="Write your report here, section by section. This is your own writing — Labora does not generate it.">' +
      esc(rec.report ? rec.report.draft || '' : '') + '</textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Save draft</button></div></form>';

    html += '<h4>Post-lab assessment</h4>' +
      '<div class="row"><button type="button" class="btn primary" data-open-quiz="post">Take the post-lab quiz →</button> ' +
      '<button type="button" class="btn" data-open-exam>Take a practice assessment in Learn →</button></div>' +
      '<p class="muted">Practice assessment — generated from your manual or Labora\u2019s validated question bank, not a real exam. Virtual performance is NOT accredited certification or proof of physical lab competency.</p>';

    return html;
  }

  function wireWorkflow(host, rec, spec) {
    if (!rec) return;
    var labId = rec.labId;

    host.querySelectorAll('[data-wf-step]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var parts = cb.getAttribute('data-wf-step').split(':');
        setStep(records, labId, parts[0], parts[1], cb.checked, { labTitle: rec.labTitle, courseId: rec.courseId, manualId: rec.manualId });
        persist();
        var hostEl = document.getElementById('workflow');
        if (hostEl) renderInto(hostEl);
        var home = document.getElementById('prepare-next');
        if (home) renderPrepareNext(home);
        if (L && L.toast) L.toast(cb.checked ? 'Step marked done.' : 'Step marked not done.');
      });
    });
    host.querySelectorAll('[data-wf-report]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var id = cb.getAttribute('data-wf-report');
        if (!rec.report) rec.report = { checks: {}, draft: '' };
        if (cb.checked) rec.report.checks[id] = true;
        else delete rec.report.checks[id];
        touch(rec);
        persist();
      });
    });
    host.querySelectorAll('[data-open-ins]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (L) L.show('lab');
        if (window.LaboraInstruments && window.LaboraInstruments.open) window.LaboraInstruments.open(b.getAttribute('data-open-ins'));
      });
    });
    host.querySelectorAll('[data-open-calc]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (L) L.show('learn');
        setTimeout(function () {
          var card = document.querySelector('#tk-' + b.getAttribute('data-open-calc') + '-a260, #tk-' + b.getAttribute('data-open-calc') + '-c1, #tk-' + b.getAttribute('data-open-calc') + '-moles, #tk-' + b.getAttribute('data-open-calc') + '-seq, #tk-' + b.getAttribute('data-open-calc') + '-ct_t_ctrl, #tk-' + b.getAttribute('data-open-calc') + '-c0, #tk-' + b.getAttribute('data-open-calc') + '-rpm, #tk-' + b.getAttribute('data-open-calc') + '-abs');
          var target = card ? card.closest('.card') : document.getElementById('toolkit');
          if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      });
    });
    host.querySelectorAll('[data-open-mol]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (window.LaboraAnalyze && typeof window.LaboraAnalyze.openMol === 'function') {
          window.LaboraAnalyze.openMol(b.getAttribute('data-open-mol'));
        } else if (L) L.show('learn');
      });
    });
    host.querySelectorAll('[data-open-session]').forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('manuals'); if (L && L.toast) L.toast('Open your lab in Manual-to-Lab and press “Enter My Virtual Lab”.'); });
    });
    host.querySelectorAll('[data-open-quiz]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (L) L.show('manuals');
        if (L && L.toast) L.toast(b.getAttribute('data-open-quiz') === 'pre' ? 'Open your lab and take the pre-lab quiz in its guided session.' : 'Open your lab and take the post-lab quiz in its guided session.');
      });
    });
    host.querySelectorAll('[data-open-exam]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (rec.courseId && window.LaboraExams && typeof window.LaboraExams.setCourseContext === 'function') {
          window.LaboraExams.setCourseContext(rec.courseId);
        }
        if (spec && window.LaboraExams && typeof window.LaboraExams.openForManual === 'function') window.LaboraExams.openForManual(spec);
        else if (L) L.show('learn');
      });
    });
    host.querySelectorAll('[data-goto-analyse]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (L) L.show('analyse');
        setTimeout(function () {
          var t = document.getElementById(b.getAttribute('data-goto-analyse'));
          if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      });
    });
    host.querySelectorAll('[data-goto-toolkit]').forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('learn'); setTimeout(function () { var t = document.getElementById('toolkit'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); });
    });
    host.querySelectorAll('[data-goto-learn]').forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('learn'); });
    });

    // Observations
    var obsForm = document.getElementById('wf-obs-form');
    if (obsForm) obsForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var ta = obsForm.querySelector('textarea[name="text"]');
      var o = addObservation(records, labId, ta.value, { labTitle: rec.labTitle, courseId: rec.courseId, manualId: rec.manualId });
      if (!o) { if (L && L.toast) L.toast('Write the observation first.'); return; }
      persist();
      renderInto(host);
      if (L && L.toast) L.toast('Observation recorded — your real result.');
    });
    host.querySelectorAll('[data-edit-obs]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-edit-obs');
        var o = null;
        rec.observations.forEach(function (x) { if (x.id === id) o = x; });
        if (!o) return;
        var editHost = document.getElementById('wf-obs-edit');
        editHost.innerHTML = '<form id="wf-obs-edit-form" class="form-stack"><label>Edit observation — the previous version is kept in the history below <textarea name="text" rows="3" maxlength="4000">' + esc(o.text) + '</textarea></label>' +
          '<div class="form-actions"><button type="submit" class="btn-primary">Save edited observation</button></div></form>';
        document.getElementById('wf-obs-edit-form').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var val = editHost.querySelector('textarea[name="text"]').value;
          if (!editObservation(records, labId, id, val)) { if (L && L.toast) L.toast('Nothing changed — the observation stays as it was.'); return; }
          persist();
          renderInto(host);
          if (L && L.toast) L.toast('Observation updated — previous version kept in history.');
        });
        if (editHost.scrollIntoView) editHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    host.querySelectorAll('[data-del-obs]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (deleteObservation(records, labId, b.getAttribute('data-del-obs'))) {
          persist(); renderInto(host);
          if (L && L.toast) L.toast('Observation deleted.');
        }
      });
    });

    // Images — resize oversized photos in the browser before storing,
    // so a phone photo fits the ~150 KB cap instead of being rejected.
    var imgForm = document.getElementById('wf-img-form');
    if (imgForm) imgForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var input = imgForm.querySelector('input[name="photo"]');
      var msg = document.getElementById('wf-img-msg');
      var file = input && input.files && input.files[0];
      if (!file) { if (msg) msg.textContent = 'Choose a photo first.'; return; }
      if (file.type.indexOf('image/') !== 0) { if (msg) msg.textContent = 'That file is not an image.'; return; }
      function store(dataUrl) {
        var res = addImage(records, labId, { name: file.name, dataUrl: dataUrl }, { labTitle: rec.labTitle, courseId: rec.courseId, manualId: rec.manualId });
        if (!res.ok) { if (msg) msg.textContent = res.error; return; }
        persist();
        renderInto(host);
        if (L && L.toast) L.toast('Photo added to this lab\u2019s record.');
      }
      if (typeof FileReader === 'undefined') { if (msg) msg.textContent = 'Photo upload is not supported in this browser.'; return; }
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        if (dataUrl.length <= MAX_IMAGE_DATAURL_CHARS) { store(dataUrl); return; }
        // Too big: downscale via canvas, then store the smaller copy.
        if (typeof Image === 'undefined' || typeof document === 'undefined') { if (msg) msg.textContent = 'That photo is too large to store (over ~150 KB). Take a smaller photo, or crop it first.'; return; }
        var img = new Image();
        img.onload = function () {
          try {
            var scale = Math.min(1, Math.sqrt(MAX_IMAGE_BYTES / file.size));
            var canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            var small = canvas.toDataURL('image/jpeg', 0.7);
            if (small.length > MAX_IMAGE_DATAURL_CHARS) { if (msg) msg.textContent = 'That photo is still too large after resizing — take a smaller photo, or crop it first.'; return; }
            store(small);
          } catch (e) { if (msg) msg.textContent = 'That photo could not be resized — try a smaller one.'; }
        };
        img.onerror = function () { if (msg) msg.textContent = 'That photo could not be read.'; };
        img.src = dataUrl;
      };
      reader.onerror = function () { if (msg) msg.textContent = 'That photo could not be read.'; };
      reader.readAsDataURL(file);
    });
    host.querySelectorAll('[data-del-img]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (deleteImage(records, labId, b.getAttribute('data-del-img'))) {
          persist(); renderInto(host);
          if (L && L.toast) L.toast('Photo deleted.');
        }
      });
    });

    // Measurements
    var measForm = document.getElementById('wf-meas-form');
    if (measForm) measForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var label = measForm.querySelector('input[name="label"]').value;
      var valRaw = measForm.querySelector('input[name="value"]').value;
      var m = addMeasurement(records, labId, {
        label: label, value: valRaw === '' ? null : parseFloat(valRaw),
        unit: measForm.querySelector('input[name="unit"]').value,
        kind: measForm.querySelector('select[name="kind"]').value
      }, { labTitle: rec.labTitle, courseId: rec.courseId, manualId: rec.manualId });
      if (!m) { if (L && L.toast) L.toast('A measurement needs a label.'); return; }
      persist();
      renderInto(host);
      if (L && L.toast) L.toast('Measurement added.');
    });
    host.querySelectorAll('[data-edit-meas]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-edit-meas');
        var m = null;
        rec.measurements.forEach(function (x) { if (x.id === id) m = x; });
        if (!m) return;
        var editHost = document.getElementById('wf-meas-edit');
        editHost.innerHTML = '<form id="wf-meas-edit-form" class="form-stack"><p class="muted">Editing keeps the previous value in the history below.</p>' +
          '<label>Label <input type="text" name="label" maxlength="120" value="' + esc(m.label) + '"></label>' +
          '<label>Value <input type="number" name="value" step="any" value="' + (m.value === null ? '' : esc(String(m.value))) + '"></label>' +
          '<label>Unit <input type="text" name="unit" maxlength="40" value="' + esc(m.unit || '') + '"></label>' +
          '<label>Type <select name="kind"><option value="actual"' + (m.kind === 'actual' ? ' selected' : '') + '>Your real result (measured)</option><option value="expected"' + (m.kind === 'expected' ? ' selected' : '') + '>Expected (from your manual)</option></select></label>' +
          '<div class="form-actions"><button type="submit" class="btn-primary">Save edited measurement</button></div></form>';
        document.getElementById('wf-meas-edit-form').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var f = editHost.querySelector('#wf-meas-edit-form');
          var valRaw = f.querySelector('input[name="value"]').value;
          if (!editMeasurement(records, labId, id, {
            label: f.querySelector('input[name="label"]').value,
            value: valRaw === '' ? null : parseFloat(valRaw),
            unit: f.querySelector('input[name="unit"]').value,
            kind: f.querySelector('select[name="kind"]').value
          })) { if (L && L.toast) L.toast('Nothing changed — the measurement stays as it was.'); return; }
          persist();
          renderInto(host);
          if (L && L.toast) L.toast('Measurement updated — previous value kept in history.');
        });
        if (editHost.scrollIntoView) editHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    host.querySelectorAll('[data-del-meas]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (deleteMeasurement(records, labId, b.getAttribute('data-del-meas'))) {
          persist(); renderInto(host);
          if (L && L.toast) L.toast('Measurement deleted.');
        }
      });
    });

    // Report draft
    var draftForm = document.getElementById('wf-draft-form');
    if (draftForm) draftForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!rec.report) rec.report = { checks: {}, draft: '' };
      rec.report.draft = draftForm.querySelector('textarea[name="draft"]').value.slice(0, 20000);
      touch(rec);
      persist();
      if (L && L.toast) L.toast('Report draft saved — your own words.');
    });
  }

  window.LaboraWorkflow = {
    render: render,
    openForLab: openForLab,
    list: list,
    progressFor: progressFor,
    recordQuizCompletion: recordQuiz,
    quizCompletionsForCourse: quizForCourse,
    nextForCourse: nextForCourse,
    prepareNext: prepareNext,
    refreshFromServer: refreshFromServer,
    persist: persist,
    // Pure model, exported for tests.
    createRecord: createRecord, sanitiseRecord: sanitiseRecord,
    findRecord: findRecord, getOrCreate: getOrCreate,
    setStep: setStep, getProgress: getProgress,
    recordQuizCompletionPure: recordQuizCompletion,
    quizCompletionsForCoursePure: quizCompletionsForCourse,
    addObservation: addObservation, editObservation: editObservation, deleteObservation: deleteObservation,
    addImage: addImage, deleteImage: deleteImage,
    addMeasurement: addMeasurement, editMeasurement: editMeasurement, deleteMeasurement: deleteMeasurement,
    compareMeasurements: compareMeasurements, chartData: chartData, chartSvg: chartSvg,
    errorSourcesFor: errorSourcesFor,
    nextUpcomingSession: nextUpcomingSession, recommendationsFor: recommendationsFor,
    PRE_STEPS: PRE_STEPS, POST_STEPS: POST_STEPS,
    REPORT_STRUCTURE: REPORT_STRUCTURE, REPORT_CHECKS: REPORT_CHECKS,
    LS_KEY: LS_KEY, MAX_IMAGES_PER_LAB: MAX_IMAGES_PER_LAB, MAX_IMAGE_DATAURL_CHARS: MAX_IMAGE_DATAURL_CHARS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraWorkflow;
})();
