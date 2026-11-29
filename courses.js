// Labora My Courses (courses.js) — course-specific workspaces.
//
// NO AI. Nothing here generates content: a course workspace only holds
// and links things the user already has — uploaded manuals (Manual-to-Lab),
// generated virtual labs, calendar sessions, Notebook entries, saved
// calculations, quizzes and practical assessments — and organises them
// into weekly sessions the user can revisit all semester.
//
// A course is user-created (name + optional code/colour). The twelve
// suggestions below are just starting points: tapping one creates a
// course with that name, nothing is forced and nothing is pre-filled
// with activity.
//
// Storage: per-account via GET/PUT /api/courses when logged in,
// localStorage ('labora-courses-v1') when signed out — the same
// server-wins pattern as Manual-to-Lab documents (see manuals.js):
// on load the browser copy fills the page synchronously, the server
// copy replaces it when logged in, and a failed sync never blocks
// working locally.
//
// Progress is NEVER stored and NEVER fabricated: the progress summary
// for a course is computed (computeProgress) only from the user's real
// recorded activity — Notebook notes tagged to the course, calendar
// events linked to it, and assessment history entries linked to it
// (by courseId, or by matching the manual/lab they were taken on).
// Assessment XP per course is the sum of the fixed completion XP
// recorded on those history entries (exams.js records xp on each
// entry); a course with no linked activity reports zero, honestly.
(function () {
  'use strict';

  var L = (typeof window !== 'undefined' && window.Labora) || null;
  var LS_KEY = 'labora-courses-v1';

  var COLORS = ['#46E8B1', '#A28AFF', '#F3B96B', '#7ED957', '#6EC6FF', '#FF8A7A', '#E8B1FF', '#9AA5B1'];
  var SUGGESTIONS = [
    { name: 'Molecular & Cellular Biology', code: 'MCB', color: '#46E8B1' },
    { name: 'Organic Chemistry', code: 'CHEM', color: '#A28AFF' },
    { name: 'Molecular Biology and Genetics', code: 'MBG', color: '#46E8B1' },
    { name: 'Microbiology', code: 'MICR', color: '#7ED957' },
    { name: 'Biochemistry', code: 'BIOC', color: '#F3B96B' },
    { name: 'Cell Biology', code: 'CELL', color: '#FF8A7A' },
    { name: 'Genetics', code: 'GEN', color: '#E8B1FF' },
    { name: 'Biotechnology', code: 'BIOTECH', color: '#6EC6FF' },
    { name: 'Analytical Chemistry', code: 'AN CHEM', color: '#6EC6FF' },
    { name: 'Bioinformatics', code: 'BINF', color: '#7DB9F5' },
    { name: 'Pharmaceutical Sciences', code: 'PHARM', color: '#6EC6FF' },
    { name: 'Research Project', code: 'PROJECT', color: '#E8B1FF' }
  ];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(prefix) {
    return (prefix || 'course') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function cleanStr(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
  function toast(msg) { if (L && L.toast) L.toast(msg); }
  function state() { return (L && L.state) || { notes: [], events: [], progress: {} }; }
  function loggedIn() { return !!(window.LaboraAuth && window.LaboraAuth.user); }

  /* ================================================================
   * 1. PURE MODEL — courses, sessions, links, progress
   *    (no DOM, no network: every function here is unit-testable)
   * ================================================================ */

  function sanitiseCourse(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var name = cleanStr(raw.name, 120);
    if (!name) return null;
    var id = cleanStr(raw.id, 100) || uid('course');
    function arr(v) { return Array.isArray(v) ? v : []; }
    var sessions = arr(raw.sessions).filter(function (s) { return s && typeof s === 'object' && cleanStr(s.title, 120); })
      .map(function (s) {
        return {
          id: cleanStr(s.id, 100) || uid('sess'), week: 0,
          title: cleanStr(s.title, 120), date: cleanStr(s.date, 10), time: cleanStr(s.time, 5),
          manualId: cleanStr(s.manualId, 100), labId: cleanStr(s.labId, 100),
          labTitle: cleanStr(s.labTitle, 120), notes: cleanStr(s.notes, 2000),
          eventId: cleanStr(s.eventId, 100)
        };
      });
    var course = {
      id: id, name: name, code: cleanStr(raw.code, 40),
      color: COLORS.indexOf(raw.color) !== -1 ? raw.color : COLORS[0],
      description: cleanStr(raw.description, 500),
      createdAt: cleanStr(raw.createdAt, 40) || new Date().toISOString(),
      updatedAt: cleanStr(raw.updatedAt, 40) || new Date().toISOString(),
      sessions: sessions,
      manualIds: arr(raw.manualIds).filter(function (x) { return typeof x === 'string'; }).map(function (x) { return x.slice(0, 100); }),
      labs: arr(raw.labs).filter(function (l) { return l && typeof l === 'object' && cleanStr(l.title, 120); })
        .map(function (l) {
          return {
            id: cleanStr(l.id, 100) || uid('lab'), title: cleanStr(l.title, 120),
            sourceDoc: cleanStr(l.sourceDoc, 120), discipline: cleanStr(l.discipline, 40),
            preLabCount: typeof l.preLabCount === 'number' ? Math.floor(l.preLabCount) : 0,
            postLabCount: typeof l.postLabCount === 'number' ? Math.floor(l.postLabCount) : 0
          };
        }),
      references: arr(raw.references).filter(function (r) { return r && typeof r === 'object' && cleanStr(r.title, 200); })
        .map(function (r) { return { id: cleanStr(r.id, 100) || uid('ref'), title: cleanStr(r.title, 200), url: cleanStr(r.url, 500), note: cleanStr(r.note, 500) }; }),
      observations: arr(raw.observations).filter(function (o) { return o && typeof o === 'object' && cleanStr(o.text, 2000); })
        .map(function (o) { return { id: cleanStr(o.id, 100) || uid('obs'), text: cleanStr(o.text, 2000), date: cleanStr(o.date, 40) || new Date().toISOString().slice(0, 10) }; }),
      results: arr(raw.results).filter(function (r) { return r && typeof r === 'object' && cleanStr(r.title, 200); })
        .map(function (r) { return { id: cleanStr(r.id, 100) || uid('res'), title: cleanStr(r.title, 200), text: cleanStr(r.text, 4000), date: cleanStr(r.date, 40) || new Date().toISOString().slice(0, 10) }; })
    };
    renumberWeeks(course);
    return course;
  }

  // Week numbers are the session's position in the list (Week 1, Week 2,
  // …): creating, reordering or deleting a session renumbers the rest,
  // so the label always matches the order the user sees.
  function renumberWeeks(course) {
    (course.sessions || []).forEach(function (s, i) { s.week = i + 1; });
    return course;
  }

  function createCourse(input) {
    return sanitiseCourse({
      id: uid('course'), name: (input || {}).name, code: (input || {}).code,
      color: (input || {}).color, description: (input || {}).description,
      sessions: [], manualIds: [], labs: [], references: [], observations: [], results: []
    });
  }

  function findCourse(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function addCourse(list, input) {
    var course = createCourse(input);
    if (!course) return null;
    list.push(course);
    return course;
  }

  function updateCourse(list, id, patch) {
    var c = findCourse(list, id);
    if (!c) return null;
    if (patch.name !== undefined) { var n = cleanStr(patch.name, 120); if (!n) return null; c.name = n; }
    if (patch.code !== undefined) c.code = cleanStr(patch.code, 40);
    if (patch.color !== undefined && COLORS.indexOf(patch.color) !== -1) c.color = patch.color;
    if (patch.description !== undefined) c.description = cleanStr(patch.description, 500);
    c.updatedAt = new Date().toISOString();
    return c;
  }

  // Deleting a course unlinks (never deletes) the Notebook notes and
  // calendar events that were tagged to it: the note/event stays, the
  // course tag is removed, and the event keeps its plain course name.
  function deleteCourse(list, id, st) {
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { idx = i; break; }
    if (idx === -1) return false;
    list.splice(idx, 1);
    if (st) {
      (st.notes || []).forEach(function (n) { if (n.courseId === id) delete n.courseId; });
      (st.events || []).forEach(function (e) { if (e.courseId === id) delete e.courseId; });
    }
    return true;
  }

  function addSession(list, courseId, data) {
    var c = findCourse(list, courseId);
    if (!c || !data) return null;
    var title = cleanStr(data.title, 120);
    if (!title) return null;
    var s = {
      id: uid('sess'), week: c.sessions.length + 1, title: title,
      date: cleanStr(data.date, 10), time: cleanStr(data.time, 5),
      manualId: cleanStr(data.manualId, 100), labId: cleanStr(data.labId, 100),
      labTitle: cleanStr(data.labTitle, 120), notes: cleanStr(data.notes, 2000), eventId: ''
    };
    c.sessions.push(s);
    renumberWeeks(c);
    c.updatedAt = new Date().toISOString();
    return s;
  }

  function renameSession(list, courseId, sessionId, patch) {
    var c = findCourse(list, courseId);
    if (!c) return null;
    var s = null;
    c.sessions.forEach(function (x) { if (x.id === sessionId) s = x; });
    if (!s) return null;
    if (patch.title !== undefined) { var t = cleanStr(patch.title, 120); if (!t) return null; s.title = t; }
    if (patch.date !== undefined) s.date = cleanStr(patch.date, 10);
    if (patch.time !== undefined) s.time = cleanStr(patch.time, 5);
    if (patch.manualId !== undefined) s.manualId = cleanStr(patch.manualId, 100);
    if (patch.labId !== undefined) {
      s.labId = cleanStr(patch.labId, 100);
      s.labTitle = cleanStr(patch.labTitle, 120);
    }
    if (patch.notes !== undefined) s.notes = cleanStr(patch.notes, 2000);
    c.updatedAt = new Date().toISOString();
    return s;
  }

  // dir: -1 moves the session one week earlier, +1 one week later.
  // Returns false when the move is not possible (already first/last).
  function moveSession(list, courseId, sessionId, dir) {
    var c = findCourse(list, courseId);
    if (!c) return false;
    var idx = -1;
    c.sessions.forEach(function (s, i) { if (s.id === sessionId) idx = i; });
    if (idx === -1) return false;
    var to = idx + (dir > 0 ? 1 : -1);
    if (to < 0 || to >= c.sessions.length) return false;
    var tmp = c.sessions[idx];
    c.sessions[idx] = c.sessions[to];
    c.sessions[to] = tmp;
    renumberWeeks(c);
    c.updatedAt = new Date().toISOString();
    return true;
  }

  // Deleting a session also deletes the Calendar event linked to it
  // (via session.eventId). A session's calendar event is that session's
  // own copy — unlike a whole course, where events are shared history
  // and deliberately survive (see deleteCourse) — so leaving it behind
  // would orphan it on the Calendar with no session to explain it.
  // `st` (Labora.state) is optional: without it only the session goes.
  function deleteSession(list, courseId, sessionId, st) {
    var c = findCourse(list, courseId);
    if (!c) return false;
    var doomed = null;
    c.sessions.forEach(function (s) { if (s.id === sessionId) doomed = s; });
    if (!doomed) return false;
    c.sessions = c.sessions.filter(function (s) { return s.id !== sessionId; });
    if (st && Array.isArray(st.events) && doomed.eventId) {
      st.events = st.events.filter(function (e) { return e.id !== doomed.eventId; });
    }
    renumberWeeks(c);
    c.updatedAt = new Date().toISOString();
    return true;
  }

  function assignManual(list, courseId, manualId) {
    var c = findCourse(list, courseId);
    if (!c || !manualId) return false;
    if (c.manualIds.indexOf(manualId) !== -1) return false; // already assigned
    c.manualIds.push(manualId);
    c.updatedAt = new Date().toISOString();
    return true;
  }
  function unassignManual(list, courseId, manualId) {
    var c = findCourse(list, courseId);
    if (!c) return false;
    var before = c.manualIds.length;
    c.manualIds = c.manualIds.filter(function (id) { return id !== manualId; });
    if (c.manualIds.length === before) return false;
    c.sessions.forEach(function (s) { if (s.manualId === manualId) s.manualId = ''; });
    c.updatedAt = new Date().toISOString();
    return true;
  }

  // A generated lab is stored by reference only (id, title, source
  // document, discipline, quiz counts) — the full spec stays with
  // Manual-to-Lab, so the course never holds a stale copy of it.
  function assignLab(list, courseId, lab) {
    var c = findCourse(list, courseId);
    if (!c || !lab || !lab.id || !cleanStr(lab.title, 120)) return false;
    if (c.labs.some(function (l) { return l.id === lab.id; })) return false;
    c.labs.push({
      id: cleanStr(lab.id, 100), title: cleanStr(lab.title, 120),
      sourceDoc: cleanStr(lab.sourceDoc, 120), discipline: cleanStr(lab.discipline, 40),
      preLabCount: typeof lab.preLabCount === 'number' ? Math.floor(lab.preLabCount) : 0,
      postLabCount: typeof lab.postLabCount === 'number' ? Math.floor(lab.postLabCount) : 0
    });
    c.updatedAt = new Date().toISOString();
    return true;
  }
  function unassignLab(list, courseId, labId) {
    var c = findCourse(list, courseId);
    if (!c) return false;
    var before = c.labs.length;
    c.labs = c.labs.filter(function (l) { return l.id !== labId; });
    if (c.labs.length === before) return false;
    c.sessions.forEach(function (s) { if (s.labId === labId) { s.labId = ''; s.labTitle = ''; } });
    c.updatedAt = new Date().toISOString();
    return true;
  }

  function addReference(list, courseId, data) {
    var c = findCourse(list, courseId);
    if (!c || !cleanStr(data && data.title, 200)) return null;
    var r = { id: uid('ref'), title: cleanStr(data.title, 200), url: cleanStr(data.url, 500), note: cleanStr(data.note, 500) };
    c.references.push(r);
    c.updatedAt = new Date().toISOString();
    return r;
  }
  function addObservation(list, courseId, text) {
    var c = findCourse(list, courseId);
    if (!c || !cleanStr(text, 2000)) return null;
    var o = { id: uid('obs'), text: cleanStr(text, 2000), date: new Date().toISOString().slice(0, 10) };
    c.observations.push(o);
    c.updatedAt = new Date().toISOString();
    return o;
  }
  function addResult(list, courseId, data) {
    var c = findCourse(list, courseId);
    if (!c || !cleanStr(data && data.title, 200)) return null;
    var r = { id: uid('res'), title: cleanStr(data.title, 200), text: cleanStr(data.text, 4000), date: new Date().toISOString().slice(0, 10) };
    c.results.push(r);
    c.updatedAt = new Date().toISOString();
    return r;
  }

  // Link an existing calendar event to a course (sets courseId and the
  // plain course name used by the Calendar's existing display).
  function linkEventToCourse(st, eventId, courseId) {
    var ev = null;
    (st.events || []).forEach(function (e) { if (e.id === eventId) ev = e; });
    if (!ev) return false;
    if (!courseId) { delete ev.courseId; ev.course = ''; return true; }
    var c = findCourse(courses, courseId);
    if (!c) return false;
    ev.courseId = courseId;
    ev.course = displayName(c);
    return true;
  }

  function displayName(course) {
    if (!course) return '';
    return course.code ? course.code + ' — ' + course.name : course.name;
  }

  // Progress, computed ONLY from recorded activity. Nothing here is
  // estimated, and a course with no linked activity reports zeroes
  // and "none yet" — it never invents a score, a streak or XP.
  //   docs: [{id, name}] — the user's uploaded manuals (for matching
  //   assessment history entries by the manual they were taken on).
  // Manuals actually in the course: explicitly assigned ones
  // (course.manualIds) PLUS manuals linked by a weekly session
  // (session.manualId). The summary count used to use manualIds
  // only, so a course whose manual was only session-linked showed
  // "0 manuals" while that manual was visibly in the workspace —
  // a real mismatch. Deleted documents (not in docs, when a docs
  // list is supplied) are not counted, and documents never linked
  // to the course are never counted, so the number is never
  // inflated. When no docs list is supplied, ids are counted as-is.
  function courseManualIds(course, docs) {
    var ids = {};
    (course.manualIds || []).forEach(function (id) { if (id) ids[id] = true; });
    (course.sessions || []).forEach(function (s) { if (s.manualId) ids[s.manualId] = true; });
    var out = Object.keys(ids);
    if (docs) {
      var known = {};
      (docs || []).forEach(function (x) { if (x && x.id) known[x.id] = true; });
      out = out.filter(function (id) { return known[id]; });
    }
    return out;
  }

  function computeProgress(course, st, docs) {
    st = st || {};
    var notes = (st.notes || []).filter(function (n) { return n.courseId === course.id; });
    var events = (st.events || []).filter(function (e) { return e.courseId === course.id; });
    var today = todayKey();
    var sessions = course.sessions || [];
    var manualNames = courseManualIds(course, docs).map(function (id) {
      var d = null;
      (docs || []).forEach(function (x) { if (x.id === id) d = x; });
      return d ? d.name : null;
    }).filter(Boolean);
    var labTitles = (course.labs || []).map(function (l) { return l.title; });
    var labSources = (course.labs || []).map(function (l) { return l.sourceDoc; }).filter(Boolean);
    var history = ((st.progress || {}).examHistory || []);
    var linked = history.filter(function (h) {
      if (h.courseId === course.id) return true;
      var src = h.sourceDoc || '';
      return manualNames.indexOf(src) !== -1 || labTitles.indexOf(src) !== -1 ||
        labTitles.indexOf(h.title) !== -1 || labSources.indexOf(src) !== -1;
    });
    var xp = linked.reduce(function (sum, h) { return sum + (typeof h.xp === 'number' ? h.xp : 0); }, 0);
    var pcts = linked.map(function (h) { return typeof h.pct === 'number' ? h.pct : 0; });
    // Pre/post-lab quiz completions, recorded by the workflow module
    // (manuals.js records each finished quiz there). The workflow
    // module may not be loaded (e.g. in a unit test that only loads
    // courses.js) — then the counts are honestly zero.
    var wfQuizzes = { pre: 0, post: 0 };
    try {
      if (typeof window !== 'undefined' && window.LaboraWorkflow && typeof window.LaboraWorkflow.quizCompletionsForCourse === 'function') {
        wfQuizzes = window.LaboraWorkflow.quizCompletionsForCourse(course) || wfQuizzes;
      }
    } catch (e) { wfQuizzes = { pre: 0, post: 0 }; }
    return {
      sessionsTotal: sessions.length,
      sessionsPast: sessions.filter(function (s) { return s.date && s.date < today; }).length,
      sessionsUpcoming: sessions.filter(function (s) { return s.date && s.date >= today; }).length,
      sessionsWithoutDate: sessions.filter(function (s) { return !s.date; }).length,
      manuals: courseManualIds(course, docs).length,
      labs: (course.labs || []).length,
      notes: notes.length,
      eventsTotal: events.length,
      eventsUpcoming: events.filter(function (e) { return (e.date || '') >= today; }).length,
      references: (course.references || []).length,
      observations: (course.observations || []).length,
      results: (course.results || []).length,
      assessments: {
        count: linked.length,
        xp: xp,
        bestPct: linked.length ? Math.max.apply(null, pcts) : null,
        avgPct: linked.length ? Math.round(pcts.reduce(function (a, b) { return a + b; }, 0) / pcts.length) : null
      },
      workflowQuizzes: wfQuizzes,
      linkedAssessments: linked
    };
  }

  /* ================================================================
   * 2. STORAGE — per-account on the server, localStorage signed out
   * ================================================================ */

  function loadLocal() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_KEY)) || [];
      return raw.map(sanitiseCourse).filter(Boolean);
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

  var courses = [];       // current course list (server or local)
  var storageMode = 'local';
  var selectedId = null;  // course open in the detail view (null = list)
  var editingSessionId = null;

  // Server wins on conflict (same rule as the rest of Labora's sync):
  // when logged in, the server copy replaces this browser's copy.
  function refreshFromServer() {
    if (!loggedIn()) {
      storageMode = 'local';
      courses = loadLocal();
      return Promise.resolve(courses);
    }
    storageMode = 'account';
    return api('/api/courses').then(function (res) {
      courses = (res.courses || []).map(sanitiseCourse).filter(Boolean);
      saveLocal(courses);
      return courses;
    }).catch(function () {
      storageMode = 'local (server unreachable — showing this browser\u2019s copy)';
      courses = loadLocal();
      return courses;
    });
  }

  function persist() {
    saveLocal(courses);
    if (loggedIn() && storageMode === 'account') {
      return api('/api/courses', { method: 'PUT', body: JSON.stringify({ courses: courses }) })
        .catch(function () { /* offline: local copy already saved, retry on next change */ });
    }
    return Promise.resolve();
  }

  /* ================================================================
   * 3. HELPERS FOR OTHER MODULES
   * ================================================================ */

  function list() { return courses.slice(); }
  function get(id) { return findCourse(courses, id); }
  function manualDocs() {
    if (window.LaboraManuals && typeof window.LaboraManuals.listDocs === 'function') {
      try { return window.LaboraManuals.listDocs() || []; } catch (e) { return []; }
    }
    return [];
  }
  function manualName(id) {
    var d = null;
    manualDocs().forEach(function (x) { if (x.id === id) d = x; });
    if (!d) return id;
    // Duplicate names (e.g. two "Pasted manual" documents) get a
    // distinguishing date/size in dropdowns and lists — see
    // LaboraManuals.docLabel. A unique name is shown unchanged.
    if (window.LaboraManuals && typeof window.LaboraManuals.docLabel === 'function') {
      try { return window.LaboraManuals.docLabel(d, manualDocs()); } catch (e) { return d.name; }
    }
    return d.name;
  }
  function courseOptionsHtml(selectedIdValue) {
    var opts = '<option value="">— No course —</option>';
    courses.forEach(function (c) {
      opts += '<option value="' + esc(c.id) + '"' + (c.id === selectedIdValue ? ' selected' : '') + '>' + esc(displayName(c)) + '</option>';
    });
    return opts;
  }
  // Add a calendar event for a weekly session. The event is linked by
  // courseId (and carries the plain course name for the Calendar's
  // existing display); the session remembers the event id so a second
  // click does not create a duplicate.
  function addSessionToCalendar(courseId, sessionId) {
    var c = findCourse(courses, courseId);
    if (!c) return false;
    var s = null;
    c.sessions.forEach(function (x) { if (x.id === sessionId) s = x; });
    if (!s || !s.date) return false;
    var st = state();
    if (s.eventId) {
      var existing = null;
      (st.events || []).forEach(function (e) { if (e.id === s.eventId) existing = e; });
      if (existing) return false;
    }
    if (!Array.isArray(st.events)) st.events = [];
    var ev = {
      id: 'id-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      title: s.title, course: displayName(c), courseId: c.id, type: 'lab',
      date: s.date, time: s.time || '',
      // Phase 3: carry the session's links so the calendar event opens
      // the same manual / generated lab the session points to.
      manualId: s.manualId || '', labId: s.labId || '', labTitle: s.labTitle || '',
      remindMe: false
    };
    st.events.push(ev);
    s.eventId = ev.id;
    c.updatedAt = new Date().toISOString();
    persist();
    if (L && L.save) L.save();
    if (window.LaboraWork && window.LaboraWork.render) window.LaboraWork.render();
    toast('Session added to Calendar.');
    return true;
  }

  /* ================================================================
   * 4. UI
   * ================================================================ */

  function render() {
    var host = $('#courses');
    if (!host) return;
    // Fill synchronously from this browser's copy FIRST (same reason as
    // Manual-to-Lab: init's module health check runs synchronously, so
    // a list that only appears after a promise reads as "did not finish
    // loading"). The server copy refreshes the view a moment later.
    courses = loadLocal();
    renderInto(host);
    refreshFromServer().then(function () { renderInto(host); });
  }

  function renderInto(host) {
    if (selectedId && !findCourse(courses, selectedId)) selectedId = null;
    if (selectedId) renderDetail(host, findCourse(courses, selectedId));
    else renderList(host);
  }

  function progressLine(p) {
    var bits = [];
    bits.push(p.sessionsTotal + ' session' + (p.sessionsTotal === 1 ? '' : 's'));
    if (p.sessionsUpcoming) bits.push(p.sessionsUpcoming + ' upcoming');
    bits.push(p.manuals + ' manual' + (p.manuals === 1 ? '' : 's'));
    bits.push(p.labs + ' lab' + (p.labs === 1 ? '' : 's'));
    bits.push(p.notes + ' note' + (p.notes === 1 ? '' : 's'));
    if (p.assessments.count) bits.push(p.assessments.count + ' assessment' + (p.assessments.count === 1 ? '' : 's') + ' · best ' + p.assessments.bestPct + '% · +' + p.assessments.xp + ' XP');
    else bits.push('no assessments yet');
    if (p.workflowQuizzes && (p.workflowQuizzes.pre || p.workflowQuizzes.post)) {
      bits.push('pre-lab quizzes: ' + p.workflowQuizzes.pre + ' · post-lab quizzes: ' + p.workflowQuizzes.post);
    }
    return bits.join(' · ');
  }

  function renderList(host) {
    var html = '<p class="muted">One workspace per course: its manuals, virtual labs, weekly sessions, notes, results and assessments — all in one place, for the whole semester. Stored ' + esc(storageMode) + '.</p>' +
      '<h3>Create a course</h3>' +
      '<form id="course-new-form" class="form-stack">' +
      '<label>Course name <input type="text" name="name" required maxlength="120" placeholder="e.g. Molecular Biology and Genetics"></label>' +
      '<label>Code (optional) <input type="text" name="code" maxlength="40" placeholder="e.g. MBG*3350"></label>' +
      '<label>Colour <select name="color">' + COLORS.map(function (col) {
        return '<option value="' + col + '">' + col + '</option>';
      }).join('') + '</select></label>' +
      '<label>About this course (optional) <textarea name="description" rows="2" maxlength="500" placeholder="What is this course about?"></textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Create course</button></div>' +
      '</form>' +
      '<h3>Or start from a suggestion</h3>' +
      '<p class="muted">Suggestions only — a course is yours once you create it, and you can rename it any time.</p>' +
      '<div class="row" style="flex-wrap:wrap">' + SUGGESTIONS.map(function (s) {
        var exists = courses.some(function (c) { return c.name === s.name; });
        return '<button type="button" class="btn btn-small" data-suggest="' + esc(s.name) + '"' + (exists ? ' disabled' : '') +
          ' style="border-left:4px solid ' + s.color + '">' + esc(s.name) + (exists ? ' ✓ added' : '') + '</button>';
      }).join(' ') + '</div>';

    if (!courses.length) {
      html += '<p class="muted" style="margin-top:16px">No courses yet. Create one above — or tap a suggestion — and it will hold your manuals, labs and weekly sessions for that course.</p>';
    } else {
      html += '<h3>Your courses (' + courses.length + ')</h3><div class="cards">' + courses.map(function (c) {
        var p = computeProgress(c, state(), manualDocs());
        return '<div class="card" style="border-left:5px solid ' + esc(c.color) + '">' +
          '<h3>' + esc(c.name) + '</h3>' +
          (c.code ? '<p class="muted">' + esc(c.code) + '</p>' : '') +
          (c.description ? '<p>' + esc(c.description) + '</p>' : '') +
          '<p class="muted">' + esc(progressLine(p)) + '</p>' +
          '<div class="row"><button type="button" class="btn primary" data-open-course="' + esc(c.id) + '">Open workspace →</button> ' +
          '<button type="button" class="btn btn-small btn-danger" data-delete-course="' + esc(c.id) + '">Delete</button></div></div>';
      }).join('') + '</div>';
    }
    host.innerHTML = html;

    var form = $('#course-new-form', host);
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var name = $('input[name="name"]', form).value;
      var code = $('input[name="code"]', form).value;
      var color = $('select[name="color"]', form).value;
      var description = $('textarea[name="description"]', form).value;
      var c = addCourse(courses, { name: name, code: code, color: color, description: description });
      if (!c) { toast('A course needs a name.'); return; }
      persist();
      selectedId = c.id;
      renderInto(host);
      toast('Course created.');
    });
    $all('[data-suggest]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var s = null;
        SUGGESTIONS.forEach(function (x) { if (x.name === b.getAttribute('data-suggest')) s = x; });
        if (!s) return;
        var c = addCourse(courses, { name: s.name, code: s.code, color: s.color });
        if (!c) return;
        persist();
        selectedId = c.id;
        renderInto(host);
        toast('Course created: ' + s.name);
      });
    });
    $all('[data-open-course]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        selectedId = b.getAttribute('data-open-course');
        editingSessionId = null;
        renderInto(host);
      });
    });
    $all('[data-delete-course]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-delete-course');
        if (!b.dataset.armed) {
          b.dataset.armed = '1';
          b.textContent = 'Click again to confirm delete';
          setTimeout(function () { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Delete'; } }, 5000);
          toast('This removes the course workspace. Your notes and calendar events stay — only the course tag is removed. Click again to confirm.');
          return;
        }
        if (deleteCourse(courses, id, state())) {
          persist();
          if (L && L.save) L.save();
          renderInto(host);
          toast('Course deleted.');
        }
      });
    });
  }

  // "Prepare for Your Next Lab" for one course: the next upcoming
  // weekly session of THIS course, with what to prepare. The workflow
  // module supplies the session + recommendations when it is loaded;
  // without it, the block honestly says the workflow is unavailable
  // instead of inventing recommendations.
  function prepareNextHtml(c) {
    var prep = null;
    try {
      if (typeof window !== 'undefined' && window.LaboraWorkflow && typeof window.LaboraWorkflow.nextForCourse === 'function') {
        prep = window.LaboraWorkflow.nextForCourse(c);
      }
    } catch (e) { prep = null; }
    if (!prep) {
      return '<div class="card"><h3 style="margin-top:0">Prepare for Your Next Lab</h3>' +
        '<p class="muted">No upcoming session with a date in this course yet — add a dated weekly session above and its preparation checklist will appear here.</p></div>';
    }
    var s = prep.session, rec = prep.recommendations, p = prep.progress;
    var today = todayKey();
    var d = new Date(s.date + 'T00:00:00'), t = new Date(today + 'T00:00:00');
    var n = Math.round((d - t) / 86400000);
    var when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days';
    var html = '<div class="card"><h3 style="margin-top:0">Prepare for Your Next Lab</h3>' +
      '<p><strong>' + esc(s.title) + '</strong> <span class="muted">— ' + esc(s.date) + ' (' + when + ')' +
      (s.time ? ' at ' + esc(s.time) : '') + '</span></p>';
    if (p) html += '<p>Pre-lab: <strong>' + p.preDone + '/' + p.preTotal + ' (' + p.prePct + '%)</strong> · Post-lab: <strong>' + p.postDone + '/' + p.postTotal + ' (' + p.postPct + '%)</strong></p>';
    else html += '<p class="muted">No pre/post-lab work recorded for this lab yet.</p>';
    if (s.manualId) html += '<p>Manual: <strong>' + esc(manualName(s.manualId)) + '</strong></p>';
    if (s.labTitle) html += '<p>Lab: <strong>' + esc(s.labTitle) + '</strong></p>';
    if (rec.hasSpec) {
      if (rec.instruments.length) html += '<p>Instruments to explore: ' + rec.instruments.map(function (i) { return esc(i.name); }).join(', ') + '</p>';
      if (rec.calculators.length) html += '<p>Calculations to practise: ' + rec.calculators.map(function (cc) { return esc(cc.title); }).join(', ') + '</p>';
      if (rec.quizzes) html += '<p>Quizzes: pre-lab ' + rec.quizzes.pre + ' · post-lab ' + rec.quizzes.post + '</p>';
      if (rec.concepts.length) html += '<p>Concepts to review: ' + rec.concepts.map(esc).join(', ') + '</p>';
    } else if (s.labId || s.labTitle) {
      html += '<p class="muted">Open the lab in Manual-to-Lab to see its instruments, quizzes and concepts here.</p>';
    }
    // The workflow button must never be dead or missing: a session with
    // no generated lab yet still gets a working button that says what is
    // still needed. With a manual linked, the button goes to
    // Manual-to-Lab to generate the lab; without even a manual, it opens
    // the workflow page (where the lab picker lists every generated lab).
    var openBtn;
    if (s.labId) {
      openBtn = '<button type="button" class="btn primary" data-course-workflow="' + esc(s.labId) + '" data-lab-title="' + esc(s.labTitle || s.title) + '" data-manual-id="' + esc(s.manualId || '') + '">Open pre/post-lab workflow →</button> ';
    } else if (s.manualId) {
      html += '<p class="muted">A manual is linked, but no lab has been generated from it yet — generate the lab to unlock this session’s pre/post-lab workflow.</p>';
      openBtn = '<button type="button" class="btn primary" data-goto-manuals>Generate a lab from the linked manual →</button> ';
    } else {
      html += '<p class="muted">No lab generated for this session yet — generate one from its manual in Manual-to-Lab first, then the workflow unlocks here.</p>';
      openBtn = '<button type="button" class="btn primary" data-goto-workflow>Open pre/post-lab workflow →</button> ';
    }
    html += '<div class="row">' + openBtn +
      '<button type="button" class="btn" data-goto-manuals>Open Manual-to-Lab →</button></div></div>';
    return html;
  }

  function sessionRowHtml(c, s, docs) {
    var manual = s.manualId ? manualName(s.manualId) : '';
    var lab = s.labId ? (s.labTitle || s.labId) : '';
    // Pre/post-lab progress for this session's lab, from the workflow
    // module when it is loaded. No workflow record yet = no progress
    // shown, honestly — never a guessed percentage.
    var wfText = '';
    try {
      if (s.labId && typeof window !== 'undefined' && window.LaboraWorkflow && typeof window.LaboraWorkflow.progressFor === 'function') {
        var wp = window.LaboraWorkflow.progressFor(s.labId);
        if (wp) wfText = ' · Pre-lab ' + wp.prePct + '% · Post-lab ' + wp.postPct + '%';
      }
    } catch (e) { /* workflow unavailable: session still renders */ }
    return '<li class="session-row" style="border-left: 4px solid ' + esc(c.color) + ';">' +
      '<div class="session-main"><strong>Week ' + s.week + ' — ' + esc(s.title) + '</strong>' +
      '<span class="muted">' + (s.date ? ' ' + esc(s.date) + (s.time ? ' at ' + esc(s.time) : '') : ' · no date set yet') +
      (manual ? ' · Manual: ' + esc(manual) : '') +
      (lab ? ' · Lab: ' + esc(lab) : '') + wfText + '</span>' +
      (s.notes ? '<p>' + esc(s.notes) + '</p>' : '') + '</div>' +
      '<div class="session-actions">' +
      (s.labId ? '<button type="button" class="btn-small" data-workflow-session="' + esc(s.id) + '">Pre/post-lab →</button> ' : '') +
      '<button type="button" class="btn-small" data-edit-session="' + esc(s.id) + '">Edit</button> ' +
      '<button type="button" class="btn-small" data-move-session="' + esc(s.id) + '" data-dir="-1"' + (s.week === 1 ? ' disabled' : '') + '>↑ Earlier</button> ' +
      '<button type="button" class="btn-small" data-move-session="' + esc(s.id) + '" data-dir="1"' + (s.week === c.sessions.length ? ' disabled' : '') + '>↓ Later</button> ' +
      (s.date ? '<button type="button" class="btn-small" data-cal-session="' + esc(s.id) + '"' + (s.eventId ? ' disabled' : '') + '>' + (s.eventId ? 'In Calendar ✓' : 'Add to Calendar') + '</button> ' : '') +
      '<button type="button" class="btn-small btn-danger" data-delete-session="' + esc(s.id) + '">Delete</button>' +
      '</div></li>';
  }

  function renderDetail(host, c) {
    var docs = manualDocs();
    var p = computeProgress(c, state(), docs);
    var inCourseManuals = courseManualIds(c, docs);
    var st = state();
    var taggedNotes = (st.notes || []).filter(function (n) { return n.courseId === c.id; });
    var linkedEvents = (st.events || []).filter(function (e) { return e.courseId === c.id; })
      .slice().sort(function (a, b) { return (a.date || '') < (b.date || '') ? -1 : 1; });
    var today = todayKey();
    var editing = editingSessionId
      ? c.sessions.filter(function (s) { return s.id === editingSessionId; })[0] || null
      : null;
    var currentSpec = null;
    if (window.LaboraManuals && typeof window.LaboraManuals.getCurrentSpec === 'function') {
      try { currentSpec = window.LaboraManuals.getCurrentSpec(); } catch (e) { currentSpec = null; }
    }

    var html =
      '<div class="row"><button type="button" class="btn" id="course-back">← All courses</button></div>' +
      '<div class="card" style="border-left:5px solid ' + esc(c.color) + ';margin-top:12px">' +
      '<h2 style="margin-top:0">' + esc(c.name) + '</h2>' +
      (c.code ? '<p class="muted">' + esc(c.code) + '</p>' : '') +
      (c.description ? '<p>' + esc(c.description) + '</p>' : '') +
      '<h3>Learning progress — from your recorded activity only</h3>' +
      '<p>' + esc(progressLine(p)) + '</p>' +
      '<ul style="margin:4px 0;padding-left:20px">' +
      '<li>Sessions: <strong>' + p.sessionsPast + ' past / ' + p.sessionsUpcoming + ' upcoming' + (p.sessionsWithoutDate ? ' / ' + p.sessionsWithoutDate + ' without a date' : '') + '</strong> of ' + p.sessionsTotal + '</li>' +
      '<li>Assessments completed: <strong>' + p.assessments.count + '</strong>' +
      (p.assessments.count ? ' · best ' + p.assessments.bestPct + '% · average ' + p.assessments.avgPct + '% · +' + p.assessments.xp + ' XP earned from those assessments' : ' · none yet — take a practice assessment below and it will show up here') + '</li>' +
      '<li>Notebook entries tagged to this course: <strong>' + p.notes + '</strong> · Calendar sessions linked: <strong>' + p.eventsUpcoming + ' upcoming</strong> of ' + p.eventsTotal + '</li>' +
      '<li>Saved calculations &amp; results: <strong>' + p.results + '</strong> · Observations: <strong>' + p.observations + '</strong> · References: <strong>' + p.references + '</strong></li>' +
      '</ul>' +
      '<p class="muted">Progress counts only what you have actually done in Labora — notes you saved, sessions you linked, assessments you completed. Nothing is estimated.</p>' +
      '</div>' +

      prepareNextHtml(c) +

      '<h3>Course details</h3>' +
      '<form id="course-edit-form" class="form-stack">' +
      '<label>Course name <input type="text" name="name" required maxlength="120" value="' + esc(c.name) + '"></label>' +
      '<label>Code <input type="text" name="code" maxlength="40" value="' + esc(c.code || '') + '"></label>' +
      '<label>Colour <select name="color">' + COLORS.map(function (col) {
        return '<option value="' + col + '"' + (col === c.color ? ' selected' : '') + '>' + col + '</option>';
      }).join('') + '</select></label>' +
      '<label>About this course <textarea name="description" rows="2" maxlength="500">' + esc(c.description || '') + '</textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Save details</button></div>' +
      '</form>' +

      '<h3>Weekly sessions</h3>' +
      '<p class="muted">One row per week of the course. Revisit any week all semester — sessions stay here with their manual, lab and notes.</p>' +
      (c.sessions.length
        ? '<ul class="session-list">' + c.sessions.map(function (s) { return sessionRowHtml(c, s, docs); }).join('') + '</ul>'
        : '<p class="muted">No sessions yet. Add Week 1 below.</p>') +
      '<h3>' + (editing ? 'Edit Week ' + editing.week + ' session' : 'Add a weekly session (Week ' + (c.sessions.length + 1) + ')') + '</h3>' +
      '<form id="session-form" class="form-stack">' +
      '<label>Title <input type="text" name="title" required maxlength="120" placeholder="e.g. DNA extraction lab" value="' + esc(editing ? editing.title : '') + '"></label>' +
      '<label>Date <input type="date" name="date" value="' + esc(editing ? (editing.date || '') : '') + '"></label>' +
      '<label>Time <input type="time" name="time" value="' + esc(editing ? (editing.time || '') : '') + '"></label>' +
      '<label>Linked manual <select name="manualId"><option value="">— None —</option>' + docs.map(function (d) {
        return '<option value="' + esc(d.id) + '"' + (editing && editing.manualId === d.id ? ' selected' : '') + '>' + esc(manualName(d.id)) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Linked virtual lab <select name="labId"><option value="">— None —</option>' + c.labs.map(function (l) {
        return '<option value="' + esc(l.id) + '"' + (editing && editing.labId === l.id ? ' selected' : '') + '>' + esc(l.title) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Notes <textarea name="notes" rows="3" maxlength="2000" placeholder="What is this session about?">' + esc(editing ? (editing.notes || '') : '') + '</textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">' + (editing ? 'Save changes' : 'Add session') + '</button>' +
      (editing ? ' <button type="button" class="btn-small" data-cancel-session-edit>Cancel</button>' : '') +
      '</div></form>' +

      '<h3>Manuals</h3>' +
      (inCourseManuals.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + inCourseManuals.map(function (id) {
            var assigned = (c.manualIds || []).indexOf(id) !== -1;
            return '<li>' + esc(manualName(id)) +
              (assigned
                ? ' <button type="button" class="btn-small btn-danger" data-unassign-manual="' + esc(id) + '">Remove</button>'
                : ' <span class="muted">(linked by a weekly session — unlink it there to remove)</span>') + '</li>';
          }).join('') + '</ul>'
        : '<p class="muted">No manuals in this course yet — assign one below or link one to a weekly session.</p>') +
      '<form id="assign-manual-form" class="form-stack"><label>Assign an uploaded manual <select name="manualId">' +
      docs.filter(function (d) { return inCourseManuals.indexOf(d.id) === -1; }).map(function (d) {
        return '<option value="' + esc(d.id) + '">' + esc(manualName(d.id)) + '</option>';
      }).join('') + '</select></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary" ' + (docs.filter(function (d) { return inCourseManuals.indexOf(d.id) === -1; }).length ? '' : 'disabled') + '>Assign manual</button> ' +
      '<button type="button" class="btn" data-goto-manuals>Upload a manual →</button></div></form>' +

      '<h3>Generated virtual labs</h3>' +
      (c.labs.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + c.labs.map(function (l) {
            return '<li><strong>' + esc(l.title) + '</strong> <span class="muted">from ' + esc(l.sourceDoc || 'your manual') + (l.discipline ? ' · ' + esc(l.discipline) : '') +
              ' · pre-lab quiz: ' + l.preLabCount + ' question' + (l.preLabCount === 1 ? '' : 's') +
              ' · post-lab quiz: ' + l.postLabCount + ' question' + (l.postLabCount === 1 ? '' : 's') + '</span> ' +
              '<button type="button" class="btn-small btn-danger" data-unassign-lab="' + esc(l.id) + '">Remove</button></li>';
          }).join('') + '</ul>'
        : '<p class="muted">No generated labs assigned yet. Generate one in Manual-to-Lab, then assign it here.</p>') +
      (currentSpec
        ? '<p><button type="button" class="btn" id="assign-current-lab">Assign the lab open in Manual-to-Lab (“' + esc(currentSpec.title) + '”)</button></p>'
        : '<p class="muted">No generated lab is open right now — open one in Manual-to-Lab and come back to assign it, or use the pre/post-lab quizzes from an assigned lab below.</p>') +
      '<p><button type="button" class="btn" data-goto-manuals>Open Manual-to-Lab →</button></p>' +

      '<h3>Pre-lab &amp; post-lab quizzes</h3>' +
      (c.labs.length
        ? '<p class="muted">Quizzes belong to the generated lab — run them in its guided session in Manual-to-Lab. The questions come from your own manual; nothing is invented.</p>' +
          '<ul style="margin:4px 0;padding-left:20px">' + c.labs.map(function (l) {
            return '<li><strong>' + esc(l.title) + ':</strong> pre-lab ' + l.preLabCount + ' question' + (l.preLabCount === 1 ? '' : 's') + ' · post-lab ' + l.postLabCount + ' question' + (l.postLabCount === 1 ? '' : 's') + '</li>';
          }).join('') + '</ul>'
        : '<p class="muted">No labs assigned yet, so there are no pre/post-lab quizzes for this course.</p>') +

      '<h3>Upcoming lab sessions (Calendar)</h3>' +
      (linkedEvents.length
        ? '<ul class="session-list">' + linkedEvents.map(function (e) {
            var isToday = e.date === today;
            return '<li class="session-row" style="border-left: 4px solid ' + esc(c.color) + ';"><div class="session-main"><strong>' + esc(e.title) + '</strong>' +
              (isToday ? ' <span class="badge-today">Today</span>' : '') +
              '<span class="muted"> — ' + esc(e.date) + (e.time ? ' at ' + esc(e.time) : '') + ' · ' + esc(e.type || 'lab') + '</span></div></li>';
          }).join('') + '</ul>'
        : '<p class="muted">No calendar sessions linked to this course yet. Add a weekly session above and press “Add to Calendar”, or link an existing event in Calendar.</p>') +
      '<p><button type="button" class="btn" data-goto-calendar>Open Calendar →</button></p>' +

      '<h3>Notebook entries for this course</h3>' +
      (taggedNotes.length
        ? '<ul class="note-list">' + taggedNotes.map(function (n) {
            return '<li class="note-card"><div class="note-head"><strong>' + esc(n.title || 'Untitled note') + '</strong>' +
              '<span class="muted"> ' + esc(String(n.date || '').slice(0, 10)) + '</span></div>' +
              '<p>' + esc(n.body || '').replace(/\n/g, '<br>') + '</p></li>';
          }).join('') + '</ul>'
        : '<p class="muted">No Notebook entries tagged to this course yet. Lab results and experiment notes you save with this course selected will appear here.</p>') +
      '<form id="course-note-form" class="form-stack">' +
      '<label>Title <input type="text" name="title" required maxlength="120" placeholder="e.g. qPCR run — Week 3"></label>' +
      '<label>Note <textarea name="body" rows="3" required placeholder="What did you do, observe, or work out?"></textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Save note to this course</button></div></form>' +

      '<h3>Saved calculations &amp; results</h3>' +
      (c.results.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + c.results.map(function (r) {
            return '<li><strong>' + esc(r.title) + '</strong> <span class="muted">' + esc(r.date || '') + '</span><br>' + esc(r.text).replace(/\n/g, '<br>') + '</li>';
          }).join('') + '</ul>'
        : '<p class="muted">No saved calculations yet. Paste a result from the Scientific Toolkit or a guided experiment here — Labora does not invent results, so only your own numbers appear.</p>') +
      '<form id="course-result-form" class="form-stack">' +
      '<label>Title <input type="text" name="title" required maxlength="200" placeholder="e.g. A260/A280 — DNA extraction"></label>' +
      '<label>Calculation / result <textarea name="text" rows="3" required placeholder="e.g. A260/A280 = 1.82 — pure dsDNA"></textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Save calculation</button></div></form>' +

      '<h3>Observations</h3>' +
      (c.observations.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + c.observations.map(function (o) {
            return '<li>' + esc(o.text) + ' <span class="muted">' + esc(o.date || '') + '</span></li>';
          }).join('') + '</ul>'
        : '<p class="muted">No observations recorded for this course yet.</p>') +
      '<form id="course-obs-form" class="form-stack">' +
      '<label>Observation <textarea name="text" rows="2" required maxlength="2000" placeholder="What did you observe in this course\u2019s labs?"></textarea></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Add observation</button></div></form>' +

      '<h3>References</h3>' +
      (c.references.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + c.references.map(function (r) {
            return '<li><strong>' + esc(r.title) + '</strong>' + (r.url ? ' — <a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.url) + '</a>' : '') + (r.note ? '<br><span class="muted">' + esc(r.note) + '</span>' : '') + '</li>';
          }).join('') + '</ul>'
        : '<p class="muted">No references saved for this course yet.</p>') +
      '<form id="course-ref-form" class="form-stack">' +
      '<label>Title <input type="text" name="title" required maxlength="200" placeholder="e.g. Course manual — DNA extraction"></label>' +
      '<label>Link (optional) <input type="url" name="url" maxlength="500" placeholder="https://…"></label>' +
      '<label>Note (optional) <input type="text" name="note" maxlength="500" placeholder="What is this reference for?"></label>' +
      '<div class="form-actions"><button type="submit" class="btn-primary">Add reference</button></div></form>' +

      '<h3>Practical assessments</h3>' +
      (p.linkedAssessments.length
        ? '<ul style="margin:4px 0;padding-left:20px">' + p.linkedAssessments.slice(0, 10).map(function (h) {
            return '<li><strong>' + esc(h.title || 'Assessment') + '</strong>: ' + h.score + ' / ' + h.max + ' (' + h.pct + '%) <span class="muted">' + esc(String(h.date || '').slice(0, 10)) + ' · ' + esc(h.mode || '') + (typeof h.xp === 'number' ? ' · +' + h.xp + ' XP' : '') + '</span></li>';
          }).join('') + '</ul>'
        : '<p class="muted">No assessments completed for this course yet. Your results will appear here once you complete one — with the score you actually earned.</p>') +
      '<p><button type="button" class="btn primary" id="course-assessment">Take a practice assessment for this course →</button></p>' +
      '<p class="muted">Practice assessment — generated from your manual or Labora\u2019s validated question bank, not a real exam. Virtual performance is NOT accredited certification or proof of physical lab competency.</p>';

    host.innerHTML = html;

    $('#course-back', host).addEventListener('click', function () {
      selectedId = null; editingSessionId = null; renderInto(host);
    });
    var editForm = $('#course-edit-form', host);
    if (editForm) editForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var updated = updateCourse(courses, c.id, {
        name: $('input[name="name"]', editForm).value,
        code: $('input[name="code"]', editForm).value,
        color: $('select[name="color"]', editForm).value,
        description: $('textarea[name="description"]', editForm).value
      });
      if (!updated) { toast('A course needs a name.'); return; }
      persist(); renderInto(host); toast('Course details saved.');
    });

    // --- sessions ---
    var sessForm = $('#session-form', host);
    if (sessForm) sessForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var labSel = $('select[name="labId"]', sessForm);
      var labTitle = '';
      if (labSel && labSel.value) {
        var lab = null;
        c.labs.forEach(function (l) { if (l.id === labSel.value) lab = l; });
        if (lab) labTitle = lab.title;
      }
      var data = {
        title: $('input[name="title"]', sessForm).value,
        date: $('input[name="date"]', sessForm).value,
        time: $('input[name="time"]', sessForm).value,
        manualId: $('select[name="manualId"]', sessForm).value,
        labId: labSel ? labSel.value : '',
        labTitle: labTitle,
        notes: $('textarea[name="notes"]', sessForm).value
      };
      if (editing) {
        if (!renameSession(courses, c.id, editing.id, data)) { toast('A session needs a title.'); return; }
        editingSessionId = null;
        toast('Session updated.');
      } else {
        if (!addSession(courses, c.id, data)) { toast('A session needs a title.'); return; }
        toast('Session added — Week ' + c.sessions.length + '.');
      }
      persist(); renderInto(host);
    });
    var cancelEdit = $('[data-cancel-session-edit]', host);
    if (cancelEdit) cancelEdit.addEventListener('click', function () { editingSessionId = null; renderInto(host); });
    $all('[data-workflow-session]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var sessId = b.getAttribute('data-workflow-session');
        var sess = null;
        c.sessions.forEach(function (x) { if (x.id === sessId) sess = x; });
        if (!sess || !sess.labId) { toast('That session has no lab linked yet — link a virtual lab first.'); return; }
        if (window.LaboraWorkflow && typeof window.LaboraWorkflow.openForLab === 'function') {
          window.LaboraWorkflow.openForLab({ labId: sess.labId, labTitle: sess.labTitle || sess.title, courseId: c.id, manualId: sess.manualId });
        } else { toast('The pre/post-lab workflow did not load — press Retry on the page banner.'); }
      });
    });
    $all('[data-course-workflow]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        if (window.LaboraWorkflow && typeof window.LaboraWorkflow.openForLab === 'function') {
          window.LaboraWorkflow.openForLab({
            labId: b.getAttribute('data-course-workflow'),
            labTitle: b.getAttribute('data-lab-title') || '',
            courseId: c.id, manualId: b.getAttribute('data-manual-id') || ''
          });
        }
      });
    });
    $all('[data-edit-session]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        editingSessionId = b.getAttribute('data-edit-session');
        renderInto(host);
        var f = $('#session-form');
        if (f && f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    $all('[data-move-session]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        if (moveSession(courses, c.id, b.getAttribute('data-move-session'), parseInt(b.getAttribute('data-dir'), 10))) {
          persist(); renderInto(host); toast('Session moved.');
        }
      });
    });
    $all('[data-delete-session]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var sessId = b.getAttribute('data-delete-session');
        var sess = null;
        c.sessions.forEach(function (x) { if (x.id === sessId) sess = x; });
        var hadEvent = !!(sess && sess.eventId);
        if (deleteSession(courses, c.id, sessId, state())) {
          if (editingSessionId === sessId) editingSessionId = null;
          persist();
          if (L && L.save) L.save();
          if (window.LaboraWork && window.LaboraWork.render) window.LaboraWork.render();
          renderInto(host);
          toast(hadEvent ? 'Session and its Calendar event deleted.' : 'Session deleted.');
        }
      });
    });
    $all('[data-cal-session]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        if (addSessionToCalendar(c.id, b.getAttribute('data-cal-session'))) renderInto(host);
        else toast('That session is already in the Calendar, or has no date yet.');
      });
    });

    // --- manuals & labs ---
    var assignForm = $('#assign-manual-form', host);
    if (assignForm) assignForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var sel = $('select[name="manualId"]', assignForm);
      if (!sel || !sel.value) return;
      if (assignManual(courses, c.id, sel.value)) { persist(); renderInto(host); toast('Manual assigned to this course.'); }
      else toast('That manual is already assigned to this course.');
    });
    $all('[data-unassign-manual]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        if (unassignManual(courses, c.id, b.getAttribute('data-unassign-manual'))) { persist(); renderInto(host); toast('Manual removed from this course.'); }
      });
    });
    $all('[data-unassign-lab]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        if (unassignLab(courses, c.id, b.getAttribute('data-unassign-lab'))) { persist(); renderInto(host); toast('Lab removed from this course.'); }
      });
    });
    var assignLabBtn = $('#assign-current-lab', host);
    if (assignLabBtn && currentSpec) assignLabBtn.addEventListener('click', function () {
      var ok = assignLab(courses, c.id, {
        id: currentSpec.id, title: currentSpec.title, sourceDoc: currentSpec.source ? currentSpec.source.documentName : '',
        discipline: currentSpec.discipline,
        preLabCount: currentSpec.quizzes && currentSpec.quizzes.preLab ? currentSpec.quizzes.preLab.length : 0,
        postLabCount: currentSpec.quizzes && currentSpec.quizzes.postLab ? currentSpec.quizzes.postLab.length : 0
      });
      if (ok) { persist(); renderInto(host); toast('Lab assigned to this course.'); }
      else toast('That lab is already assigned to this course.');
    });
    $all('[data-goto-manuals]', host).forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('manuals'); });
    });
    $all('[data-goto-workflow]', host).forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('workflow'); });
    });
    $all('[data-goto-calendar]', host).forEach(function (b) {
      b.addEventListener('click', function () { if (L) L.show('work', 'calendar'); });
    });

    // --- notes / results / observations / references ---
    var noteForm = $('#course-note-form', host);
    if (noteForm) noteForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var title = $('input[name="title"]', noteForm).value.trim();
      var body = $('textarea[name="body"]', noteForm).value.trim();
      if (!title || !body) { toast('Title and note text are required.'); return; }
      if (L && L.saveNote) L.saveNote(title, body, c.id);
      else { st.notes.unshift({ title: title, body: body, date: new Date().toISOString(), courseId: c.id }); if (L && L.save) L.save(); }
      renderInto(host);
      toast('Note saved to this course.');
    });
    var resForm = $('#course-result-form', host);
    if (resForm) resForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var r = addResult(courses, c.id, {
        title: $('input[name="title"]', resForm).value,
        text: $('textarea[name="text"]', resForm).value
      });
      if (!r) { toast('A title and a calculation are required.'); return; }
      persist(); renderInto(host); toast('Calculation saved.');
    });
    var obsForm = $('#course-obs-form', host);
    if (obsForm) obsForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var o = addObservation(courses, c.id, $('textarea[name="text"]', obsForm).value);
      if (!o) { toast('Write the observation first.'); return; }
      persist(); renderInto(host); toast('Observation added.');
    });
    var refForm = $('#course-ref-form', host);
    if (refForm) refForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var r = addReference(courses, c.id, {
        title: $('input[name="title"]', refForm).value,
        url: $('input[name="url"]', refForm).value,
        note: $('input[name="note"]', refForm).value
      });
      if (!r) { toast('A reference needs a title.'); return; }
      persist(); renderInto(host); toast('Reference added.');
    });

    // --- assessments ---
    var assessBtn = $('#course-assessment', host);
    if (assessBtn) assessBtn.addEventListener('click', function () {
      if (window.LaboraExams && typeof window.LaboraExams.setCourseContext === 'function') {
        window.LaboraExams.setCourseContext(c.id);
      }
      if (L) L.show('learn');
      toast('Pick a mode and press Start — your result will be linked to ' + c.name + '.');
    });
  }

  function openCourse(id) {
    if (!findCourse(courses, id)) return false;
    selectedId = id;
    editingSessionId = null;
    if (L) L.show('courses');
    var host = $('#courses');
    if (host) renderInto(host);
    return true;
  }

  window.LaboraCourses = {
    render: render,
    list: list,
    get: get,
    displayName: displayName,
    courseOptionsHtml: courseOptionsHtml,
    openCourse: openCourse,
    addSessionToCalendar: addSessionToCalendar,
    linkEventToCourse: function (eventId, courseId) {
      var ok = linkEventToCourse(state(), eventId, courseId);
      if (ok && L && L.save) L.save();
      return ok;
    },
    refreshFromServer: refreshFromServer,
    persist: persist,
    assignManual: function (courseId, manualId) {
      var ok = assignManual(courses, courseId, manualId);
      if (ok) persist();
      return ok;
    },
    assignLab: function (courseId, lab) {
      var ok = assignLab(courses, courseId, lab);
      if (ok) persist();
      return ok;
    },
    // Pure model, exported for tests.
    createCourse: createCourse, sanitiseCourse: sanitiseCourse,
    addCourse: addCourse, updateCourse: updateCourse, deleteCourse: deleteCourse,
    findCourse: findCourse,
    addSession: addSession, renameSession: renameSession,
    moveSession: moveSession, deleteSession: deleteSession,
    assignManualTo: assignManual, unassignManual: unassignManual,
    courseManualIds: courseManualIds,
    assignLabTo: assignLab, unassignLab: unassignLab,
    addReference: addReference, addObservation: addObservation, addResult: addResult,
    computeProgress: computeProgress,
    SUGGESTIONS: SUGGESTIONS, COLORS: COLORS, LS_KEY: LS_KEY
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraCourses;
})();
