// My Courses (jsdom + live-server) — run with:
//   node --test tests/courses.test.js
// Covers the Phase 2 part 3 contract:
//   * course CRUD (pure model + UI): create (incl. from a suggestion),
//     rename/edit details, delete (notes/events stay, tag removed)
//   * weekly sessions: create, rename, reorder (weeks renumber),
//     delete; a session can be added to the Calendar (linked event)
//   * assigning a manual and a generated lab to a course, from the
//     course workspace and from Manual-to-Lab's own controls
//   * linking a calendar event to a course (pure + via the session)
//   * Notebook notes tagged to a course; saved calculations,
//     observations and references per course
//   * progress is computed only from real recorded activity
//     (tagged notes, linked events, linked assessment history incl.
//     the fixed completion XP recorded on each entry) — zero/none
//     when there is no linked activity, never fabricated
//   * localStorage fallback when signed out (server unreachable)
//   * server courses endpoint round-trip incl. 401 when logged out
//     (real server spawned as a child process, temp SQLite file)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeWindow(opts) {
  opts = opts || {};
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="courses"></div><div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = {
    state: {
      xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [],
      progress: { examHistory: (opts.examHistory || []).slice() }
    },
    save() {}, toast() {},
    addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body, courseId) {
      const note = { title, body, date: new Date().toISOString() };
      if (courseId) note.courseId = courseId;
      window.Labora.state.notes.unshift(note);
    },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show(sec) { window.__lastSection = sec; },
    makeDraggable() {}, dropZone() {},
  };
  window.LaboraAuth = { user: null };
  window.LaboraManuals = {
    listDocs() { return (window.__docs || []).slice(); },
    getCurrentSpec() { return window.__spec || null; },
  };
  window.LaboraExams = { setCourseContext(id) { window.__examCourse = id; } };
  window.LaboraWork = { render() {} };
  if (opts.seedCourses) window.localStorage.setItem('labora-courses-v1', JSON.stringify(opts.seedCourses));
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'courses.js'), 'utf8'), window);
  window.LaboraCourses.render();
  return window;
}

function q(window, sel) { return window.document.querySelector(sel); }
function qa(window, sel) { return Array.prototype.slice.call(window.document.querySelectorAll(sel)); }
function click(window, sel) {
  const el = q(window, sel);
  assert.ok(el, 'missing element: ' + sel);
  el.click();
  return el;
}
function submit(window, sel) {
  const form = q(window, sel);
  assert.ok(form, 'missing form: ' + sel);
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  return form;
}
function setVal(window, sel, value) {
  const el = q(window, sel);
  assert.ok(el, 'missing input: ' + sel);
  el.value = value;
  return el;
}
function text(window) { return window.document.body.textContent.replace(/\s+/g, ' '); }
// Arrays built inside the vm context have a different prototype, so
// deepStrictEqual rejects them even when identical (same note as in
// tests/exams.test.js): compare serialised values instead.
function eqJSON(actual, expected, msg) {
  assert.equal(JSON.stringify(actual), JSON.stringify(expected), msg);
}

function openDetail(window, courseId) {
  click(window, '[data-open-course="' + courseId + '"]');
}

/* ---------------- pure model ---------------- */

test('course CRUD: create validates, update renames, delete unlinks notes/events', () => {
  const window = makeWindow();
  const C = window.LaboraCourses;
  assert.equal(C.createCourse({ name: '  ' }), null, 'blank name is not a course');
  assert.equal(C.createCourse({}), null);
  const list = [];
  const c = C.addCourse(list, { name: 'Molecular Biology and Genetics', code: 'MBG*3350', color: '#46E8B1' });
  assert.ok(c && c.id);
  assert.equal(c.sessions.length, 0);
  assert.equal(C.updateCourse(list, c.id, { name: '  ' }), null, 'rename to blank is rejected');
  assert.equal(C.updateCourse(list, c.id, { name: 'MBG', code: 'MBG*3350' }).name, 'MBG');
  assert.equal(C.updateCourse(list, c.id, { color: 'not-a-colour' }).color, '#46E8B1', 'bad colour is ignored');
  const st = window.Labora.state;
  st.notes.push({ title: 'n', body: 'b', courseId: c.id });
  st.events.push({ id: 'e1', title: 'lab', courseId: c.id, course: 'MBG', date: '2026-12-01' });
  assert.equal(C.deleteCourse(list, c.id, st), true);
  assert.equal(list.length, 0);
  assert.equal(st.notes[0].courseId, undefined, 'note stays, tag removed');
  assert.equal(st.events[0].courseId, undefined, 'event stays, tag removed');
  assert.equal(st.events[0].course, 'MBG', 'event keeps its plain course name');
  assert.equal(C.deleteCourse(list, c.id, st), false, 'deleting twice is false');
});

test('weekly sessions: create, rename, reorder renumbers weeks, delete', () => {
  const window = makeWindow();
  const C = window.LaboraCourses;
  const list = [];
  const c = C.addCourse(list, { name: 'Microbiology' });
  const s1 = C.addSession(list, c.id, { title: 'Gram stain', date: '2026-11-02' });
  const s2 = C.addSession(list, c.id, { title: 'Plating', date: '2026-11-09' });
  const s3 = C.addSession(list, c.id, { title: 'PCR', date: '2026-11-16' });
  assert.deepEqual([s1.week, s2.week, s3.week], [1, 2, 3]);
  assert.equal(C.addSession(list, c.id, { title: ' ' }), null, 'a session needs a title');
  assert.equal(C.renameSession(list, c.id, s1.id, { title: 'Gram stain lab' }).title, 'Gram stain lab');
  assert.equal(C.renameSession(list, c.id, s1.id, { title: ' ' }), null, 'rename to blank is rejected');
  assert.equal(C.moveSession(list, c.id, s1.id, -1), false, 'first session cannot move earlier');
  assert.equal(C.moveSession(list, c.id, s3.id, 1), false, 'last session cannot move later');
  assert.equal(C.moveSession(list, c.id, s3.id, -1), true);
  eqJSON(c.sessions.map((s) => s.title), ['Gram stain lab', 'PCR', 'Plating']);
  eqJSON(c.sessions.map((s) => s.week), [1, 2, 3], 'weeks renumber after reorder');
  assert.equal(C.deleteSession(list, c.id, s2.id), true);
  eqJSON(c.sessions.map((s) => s.title), ['Gram stain lab', 'PCR']);
  eqJSON(c.sessions.map((s) => s.week), [1, 2]);
  assert.equal(C.deleteSession(list, c.id, 'nope'), false);
});

test('deleting a session deletes its linked Calendar event (no orphan)', () => {
  const window = makeWindow();
  const C = window.LaboraCourses;
  const list = [];
  const c = C.addCourse(list, { name: 'Microbiology' });
  const s1 = C.addSession(list, c.id, { title: 'Gram stain', date: '2026-11-02' });
  const s2 = C.addSession(list, c.id, { title: 'Plating', date: '2026-11-09' });
  // Link s1 to a calendar event, the way "Add to Calendar" does.
  const st = window.Labora.state;
  const ev = { id: 'ev-1', title: 'Gram stain', courseId: c.id, course: 'Microbiology', type: 'lab', date: '2026-11-02', time: '' };
  st.events.push(ev);
  s1.eventId = 'ev-1';
  // An unrelated event must survive.
  st.events.push({ id: 'ev-2', title: 'Gym', type: 'other', date: '2026-11-03', time: '' });
  assert.equal(C.deleteSession(list, c.id, s1.id, st), true);
  assert.equal(c.sessions.length, 1);
  assert.equal(st.events.length, 1, 'the linked event goes with the session');
  assert.equal(st.events[0].id, 'ev-2', 'unrelated events are untouched');
  // Without state passed (old callers), only the session goes — no crash.
  assert.equal(C.deleteSession(list, c.id, s2.id), true);
  assert.equal(c.sessions.length, 0);
});

test('assign manual and generated lab: no duplicates, unassign clears session links', () => {
  const window = makeWindow();
  const C = window.LaboraCourses;
  const list = [];
  const c = C.addCourse(list, { name: 'Biochemistry' });
  assert.equal(C.assignManualTo(list, c.id, 'doc-1'), true);
  assert.equal(C.assignManualTo(list, c.id, 'doc-1'), false, 'same manual twice is rejected');
  const s = C.addSession(list, c.id, { title: 'Enzyme kinetics', manualId: 'doc-1' });
  assert.equal(C.unassignManual(list, c.id, 'doc-1'), true);
  assert.equal(s.manualId, '', 'session link to the manual is cleared');
  const lab = { id: 'gen-abc', title: 'Enzyme kinetics lab', sourceDoc: 'kinetics.pdf', discipline: 'biochemistry', preLabCount: 2, postLabCount: 1 };
  assert.equal(C.assignLabTo(list, c.id, lab), true);
  assert.equal(C.assignLabTo(list, c.id, lab), false, 'same lab twice is rejected');
  assert.equal(C.assignLabTo(list, c.id, { id: 'gen-x' }), false, 'a lab needs a title');
  const s2 = C.addSession(list, c.id, { title: 'Run it', labId: 'gen-abc', labTitle: 'Enzyme kinetics lab' });
  assert.equal(C.unassignLab(list, c.id, 'gen-abc'), true);
  assert.equal(s2.labId, '');
  assert.equal(s2.labTitle, '');
});

test('progress is computed only from real recorded activity', () => {
  const window = makeWindow();
  const C = window.LaboraCourses;
  const list = [];
  const c = C.addCourse(list, { name: 'Molecular Biology and Genetics' });
  C.assignManualTo(list, c.id, 'doc-1');
  C.assignLabTo(list, c.id, { id: 'gen-1', title: 'DNA extraction lab', sourceDoc: 'Sample MBG manual', preLabCount: 3, postLabCount: 2 });
  const st = window.Labora.state;
  // No linked activity yet: everything is zero / none, never invented.
  let p = C.computeProgress(c, st, [{ id: 'doc-1', name: 'Sample MBG manual' }]);
  assert.equal(p.sessionsTotal, 0);
  assert.equal(p.notes, 0);
  assert.equal(p.assessments.count, 0);
  assert.equal(p.assessments.bestPct, null);
  assert.equal(p.assessments.xp, 0);
  // Real activity: a tagged note, a linked event, two assessments —
  // one tagged by courseId, one matched by the manual it was taken on.
  st.notes.push({ title: 'n', body: 'b', courseId: c.id });
  st.notes.push({ title: 'other', body: 'b', courseId: 'someone-else' });
  st.events.push({ id: 'e1', title: 'lab', courseId: c.id, date: '2099-01-05' });
  st.events.push({ id: 'e2', title: 'past lab', courseId: c.id, date: '2020-01-05' });
  st.progress.examHistory = [
    { date: '2026-11-28', mode: 'exam', title: 'DNA extraction lab', sourceDoc: 'Sample MBG manual', score: 8, max: 10, pct: 80, courseId: c.id, xp: 10 },
    { date: '2026-11-27', mode: 'guided', title: 'Practice', sourceDoc: 'Sample MBG manual', score: 5, max: 10, pct: 50, courseId: null, xp: 5 },
    { date: '2026-11-26', mode: 'exam', title: 'Unrelated', sourceDoc: 'Other manual', score: 10, max: 10, pct: 100, courseId: null, xp: 10 },
  ];
  C.addSession(list, c.id, { title: 'Past week', date: '2020-02-01' });
  C.addSession(list, c.id, { title: 'Next week', date: '2099-02-01' });
  p = C.computeProgress(c, st, [{ id: 'doc-1', name: 'Sample MBG manual' }]);
  assert.equal(p.notes, 1, 'only the tagged note counts');
  assert.equal(p.eventsUpcoming, 1);
  assert.equal(p.sessionsPast, 1);
  assert.equal(p.sessionsUpcoming, 1);
  assert.equal(p.manuals, 1);
  assert.equal(p.labs, 1);
  assert.equal(p.assessments.count, 2, 'courseId-tagged + manual-matched, not the unrelated one');
  assert.equal(p.assessments.bestPct, 80);
  assert.equal(p.assessments.avgPct, 65);
  assert.equal(p.assessments.xp, 15, 'only the fixed completion XP recorded on the linked entries');
});

test('manual count includes manuals linked by a weekly session, not only assigned ones', () => {
  // Regression: a course whose manual was only linked by a weekly
  // session showed "0 manuals" in its summary while that manual was
  // visibly in the workspace. The count is now the distinct manuals
  // actually in the course (assigned + session-linked), never
  // documents that were never linked to the course.
  const window = makeWindow();
  const C = window.LaboraCourses;
  const list = [];
  const c = C.addCourse(list, { name: 'Molecular Biology and Genetics' });
  const docs = [
    { id: 'doc-1', name: 'Pasted manual', size: 437, createdAt: '2026-11-28T10:00:00.000Z' },
    { id: 'doc-2', name: 'Pasted manual', size: 1434, createdAt: '2026-11-28T15:30:00.000Z' },
    { id: 'doc-3', name: 'Other manual', size: 900, createdAt: '2026-11-28T16:00:00.000Z' },
  ];
  const st = window.Labora.state;
  C.addSession(list, c.id, { title: 'Week 1 — DNA extraction', date: '2026-12-03', manualId: 'doc-1' });
  let p = C.computeProgress(c, st, docs);
  assert.equal(p.manuals, 1, 'session-linked manual counts even with nothing assigned');
  C.assignManualTo(list, c.id, 'doc-2');
  p = C.computeProgress(c, st, docs);
  assert.equal(p.manuals, 2, 'assigned + session-linked');
  C.addSession(list, c.id, { title: 'Week 2', date: '2026-12-10', manualId: 'doc-2' });
  p = C.computeProgress(c, st, docs);
  assert.equal(p.manuals, 2, 'a manual counted once even if assigned and session-linked');
  assert.equal(C.courseManualIds(c, docs).sort().join(','), 'doc-1,doc-2', 'doc-3 was never linked, so it is not counted');
  // A deleted document drops out of the count.
  p = C.computeProgress(c, st, [docs[0]]);
  assert.equal(p.manuals, 1, 'doc-2 no longer exists, so it is not counted');
});

test('UI: session-linked manual appears in the course Manuals list with its source noted', () => {
  const window = makeWindow();
  window.__docs = [{ id: 'doc-1', name: 'Pasted manual', size: 437, createdAt: '2026-11-28T10:00:00.000Z' }];
  const C = window.LaboraCourses;
  setVal(window, '#course-new-form input[name="name"]', 'Molecular Biology and Genetics');
  submit(window, '#course-new-form');
  const c = C.list()[0];
  setVal(window, '#session-form input[name="title"]', 'Week 1 — DNA extraction');
  setVal(window, '#session-form input[name="date"]', '2026-12-03');
  setVal(window, '#session-form select[name="manualId"]', 'doc-1');
  submit(window, '#session-form');
  assert.match(text(window), /1 manual/, 'summary counts the session-linked manual');
  assert.match(text(window), /linked by a weekly session/, 'the Manuals list shows where it came from');
  assert.doesNotMatch(text(window), /No manuals in this course yet/);
});

test('suggestions: twelve starting points across the bio majors, none forced', () => {
  const window = makeWindow();
  const names = window.LaboraCourses.SUGGESTIONS.map((s) => s.name);
  assert.equal(names.length, 12);
  for (const want of ['Molecular & Cellular Biology', 'Organic Chemistry', 'Molecular Biology and Genetics', 'Microbiology', 'Biochemistry', 'Cell Biology', 'Genetics', 'Biotechnology', 'Analytical Chemistry', 'Bioinformatics', 'Pharmaceutical Sciences', 'Research Project']) {
    assert.ok(names.indexOf(want) !== -1, 'missing suggestion: ' + want);
  }
  // Suggestions do not create courses by themselves.
  assert.equal(window.LaboraCourses.list().length, 0);
});

/* ---------------- UI ---------------- */

test('UI: create a course, open it, add/rename/reorder/delete a weekly session', () => {
  const window = makeWindow();
  const C = window.LaboraCourses;
  assert.match(text(window), /No courses yet/);
  setVal(window, '#course-new-form input[name="name"]', 'Microbiology');
  setVal(window, '#course-new-form input[name="code"]', 'MICR*2420');
  submit(window, '#course-new-form');
  const c = C.list()[0];
  assert.ok(c, 'course was created');
  assert.match(text(window), /Learning progress/);
  assert.match(text(window), /No sessions yet/);

  // Add three sessions.
  for (const [title, date] of [['Gram stain', '2026-11-02'], ['Plating', '2026-11-09'], ['PCR', '2026-11-16']]) {
    setVal(window, '#session-form input[name="title"]', title);
    setVal(window, '#session-form input[name="date"]', date);
    submit(window, '#session-form');
  }
  assert.match(text(window), /Week 1 — Gram stain/);
  assert.match(text(window), /Week 3 — PCR/);

  // Rename the first session via Edit.
  click(window, '[data-edit-session="' + C.list()[0].sessions[0].id + '"]');
  assert.equal(q(window, '#session-form input[name="title"]').value, 'Gram stain');
  setVal(window, '#session-form input[name="title"]', 'Gram stain lab');
  submit(window, '#session-form');
  assert.match(text(window), /Week 1 — Gram stain lab/);

  // Reorder: move PCR (now week 3) one week earlier.
  const pcrId = C.list()[0].sessions[2].id;
  click(window, '[data-move-session="' + pcrId + '"][data-dir="-1"]');
  eqJSON(C.list()[0].sessions.map((s) => s.title), ['Gram stain lab', 'PCR', 'Plating']);
  assert.match(text(window), /Week 2 — PCR/);

  // Delete the last session.
  const platingId = C.list()[0].sessions[2].id;
  click(window, '[data-delete-session="' + platingId + '"]');
  assert.equal(C.list()[0].sessions.length, 2);
  assert.doesNotMatch(text(window), /Plating/);
});

test('UI: suggestion creates a course; session add-to-calendar links the event', () => {
  const window = makeWindow();
  const C = window.LaboraCourses;
  click(window, '[data-suggest="Biochemistry"]');
  const c = C.list()[0];
  assert.equal(c.name, 'Biochemistry');
  assert.match(text(window), /Learning progress/);
  setVal(window, '#session-form input[name="title"]', 'Enzyme kinetics');
  setVal(window, '#session-form input[name="date"]', '2099-03-02');
  submit(window, '#session-form');
  const s = C.list()[0].sessions[0];
  click(window, '[data-cal-session="' + s.id + '"]');
  const ev = window.Labora.state.events[0];
  assert.ok(ev, 'a calendar event was created');
  assert.equal(ev.courseId, c.id, 'event is linked to the course');
  assert.equal(ev.title, 'Enzyme kinetics');
  assert.equal(ev.date, '2099-03-02');
  assert.equal(C.list()[0].sessions[0].eventId, ev.id, 'session remembers the event');
  assert.match(text(window), /In Calendar/);
  // Second click is disabled — no duplicate event.
  assert.equal(window.Labora.state.events.length, 1);
});

test('UI: assign a manual and a generated lab; note, result, observation, reference', () => {
  const window = makeWindow();
  window.__docs = [{ id: 'doc-1', name: 'Sample MBG manual' }];
  window.__spec = { id: 'gen-1', title: 'DNA extraction lab', discipline: 'molecular biology', source: { documentName: 'Sample MBG manual' }, quizzes: { preLab: [{}, {}], postLab: [{}] } };
  const C = window.LaboraCourses;
  setVal(window, '#course-new-form input[name="name"]', 'Molecular Biology and Genetics');
  submit(window, '#course-new-form');
  const c = C.list()[0];
  // Assign the manual from the course workspace.
  setVal(window, '#assign-manual-form select[name="manualId"]', 'doc-1');
  submit(window, '#assign-manual-form');
  eqJSON(C.list()[0].manualIds, ['doc-1']);
  // Assign the generated lab open in Manual-to-Lab.
  click(window, '#assign-current-lab');
  assert.equal(C.list()[0].labs.length, 1);
  assert.equal(C.list()[0].labs[0].title, 'DNA extraction lab');
  assert.match(text(window), /pre-lab quiz: 2 questions/);
  // Notebook note tagged to this course.
  setVal(window, '#course-note-form input[name="title"]', 'qPCR run — Week 3');
  setVal(window, '#course-note-form textarea[name="body"]', 'Ct 18.2, clean melt curve.');
  submit(window, '#course-note-form');
  assert.equal(window.Labora.state.notes[0].courseId, c.id);
  assert.match(text(window), /qPCR run — Week 3/);
  // Saved calculation, observation, reference.
  setVal(window, '#course-result-form input[name="title"]', 'A260/A280 — DNA extraction');
  setVal(window, '#course-result-form textarea[name="text"]', 'A260/A280 = 1.82 — pure dsDNA');
  submit(window, '#course-result-form');
  setVal(window, '#course-obs-form textarea[name="text"]', 'Clear band at ~500 bp on the gel.');
  submit(window, '#course-obs-form');
  setVal(window, '#course-ref-form input[name="title"]', 'Course manual — DNA extraction');
  submit(window, '#course-ref-form');
  assert.equal(C.list()[0].results.length, 1);
  assert.equal(C.list()[0].observations.length, 1);
  assert.equal(C.list()[0].references.length, 1);
  // Progress now reflects the real activity.
  const p = C.computeProgress(C.list()[0], window.Labora.state, window.__docs);
  assert.equal(p.notes, 1);
  assert.equal(p.manuals, 1);
  assert.equal(p.labs, 1);
  assert.equal(p.results, 1);
  // Assessment launch records the course context for exams.js.
  click(window, '#course-assessment');
  assert.equal(window.__examCourse, c.id);
  assert.equal(window.__lastSection, 'learn');
});

test('UI: duplicate-named documents are distinguishable in both manual dropdowns', () => {
  const window = makeWindow();
  window.__docs = [
    { id: 'doc-1', name: 'Pasted manual', size: 437, createdAt: '2026-11-28T10:00:00.000Z' },
    { id: 'doc-2', name: 'Pasted manual', size: 1434, createdAt: '2026-11-28T15:30:00.000Z' },
  ];
  // Same rule as LaboraManuals.docLabel (manuals.js): a duplicate name
  // gets its date/time and size appended; a unique name stays plain.
  window.LaboraManuals.docLabel = function (doc, all) {
    var dup = (all || []).some(function (x) { return x.id !== doc.id && x.name === doc.name; });
    if (!dup) return doc.name;
    var when = new Date(doc.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    var size = doc.size < 1024 ? doc.size + ' B' : (doc.size / 1024).toFixed(1) + ' KB';
    return doc.name + ' — ' + when + ' · ' + size;
  };
  const C = window.LaboraCourses;
  setVal(window, '#course-new-form input[name="name"]', 'Molecular Biology and Genetics');
  submit(window, '#course-new-form');
  // Creating a course opens its detail view straight away.
  assert.match(text(window), /No sessions yet/);
  // "Linked manual" dropdown on the weekly-session form.
  var linked = qa(window, '#session-form select[name="manualId"] option').filter(function (o) { return o.value; }).map(function (o) { return o.textContent; });
  assert.equal(linked.length, 2, 'both same-named docs are offered');
  assert.notEqual(linked[0], linked[1], 'the two "Pasted manual" options must read differently');
  assert.match(linked[0], /Pasted manual/);
  assert.match(linked[1], /Pasted manual/);
  // "Assign an uploaded manual" dropdown.
  var assign = qa(window, '#assign-manual-form select[name="manualId"] option').map(function (o) { return o.textContent; });
  assert.equal(assign.length, 2, 'both same-named docs are offered for assignment');
  assert.notEqual(assign[0], assign[1], 'the two "Pasted manual" assign options must read differently');
});

test('UI: localStorage fallback — courses survive a reload while signed out', () => {
  const first = makeWindow();
  setVal(first, '#course-new-form input[name="name"]', 'Cell Biology');
  submit(first, '#course-new-form');
  const saved = first.localStorage.getItem('labora-courses-v1');
  assert.ok(saved && saved.indexOf('Cell Biology') !== -1, 'course was written to localStorage');
  const seed = JSON.parse(saved);
  const second = makeWindow({ seedCourses: seed });
  assert.match(text(second), /Cell Biology/);
  assert.equal(second.LaboraCourses.list().length, 1);
});

/* ---------------- server round-trip ---------------- */

async function waitForHealth(port, tries) {
  for (let i = 0; i < (tries || 50); i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/api/health');
      if (r.ok) return;
    } catch (_) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not come up on port ' + port);
}

test('server: courses endpoint round-trip incl. 401 when logged out', { timeout: 60000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'labora-courses-test-'));
  const port = 18741;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(port),
      LABORA_DB_PATH: path.join(tmp, 'test.db'),
      JWT_SECRET: 'test-secret-for-courses',
    }),
    stdio: 'ignore',
  });
  t.after(() => {
    try { child.kill(); } catch (_) { /* already gone */ }
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* best effort */ }
  });
  await waitForHealth(port);

  // Logged out: both verbs are 401.
  let r = await fetch('http://127.0.0.1:' + port + '/api/courses');
  assert.equal(r.status, 401);
  r = await fetch('http://127.0.0.1:' + port + '/api/courses', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ courses: [] }),
  });
  assert.equal(r.status, 401);

  // Sign up, keep the session cookie.
  r = await fetch('http://127.0.0.1:' + port + '/api/auth/signup', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'courses-test@example.com', password: 'testpass123', name: 'Tester' }),
  });
  assert.equal(r.status, 201);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.indexOf('labora_session=') === 0, 'session cookie issued');
  const auth = { 'Content-Type': 'application/json', Cookie: cookie };

  // Empty at first.
  r = await fetch('http://127.0.0.1:' + port + '/api/courses', { headers: auth });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).courses, []);

  // Invalid payload is rejected, nothing saved.
  r = await fetch('http://127.0.0.1:' + port + '/api/courses', {
    method: 'PUT', headers: auth, body: JSON.stringify({ courses: 'not-an-array' }),
  });
  assert.equal(r.status, 400);

  // Round-trip: save two courses with sessions, read them back verbatim.
  const courses = [
    {
      id: 'course-1', name: 'Microbiology', code: 'MICR*2420', color: '#7ED957', description: '',
      createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z',
      sessions: [{ id: 'sess-1', week: 1, title: 'Gram stain', date: '2026-11-02', time: '', manualId: 'doc-1', labId: '', labTitle: '', notes: '', eventId: '' }],
      manualIds: ['doc-1'],
      labs: [{ id: 'gen-1', title: 'Gram stain lab', sourceDoc: 'manual.pdf', discipline: 'microbiology', preLabCount: 2, postLabCount: 1 }],
      references: [], observations: [], results: [],
    },
    {
      id: 'course-2', name: 'Biochemistry', code: '', color: '#F3B96B', description: '',
      createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z',
      sessions: [], manualIds: [], labs: [], references: [], observations: [], results: [],
    },
  ];
  r = await fetch('http://127.0.0.1:' + port + '/api/courses', {
    method: 'PUT', headers: auth, body: JSON.stringify({ courses }),
  });
  assert.equal(r.status, 200);
  assert.equal(typeof (await r.json()).updatedAt, 'number');
  r = await fetch('http://127.0.0.1:' + port + '/api/courses', { headers: auth });
  assert.equal(r.status, 200);
  const back = await r.json();
  assert.equal(back.courses.length, 2);
  assert.equal(back.courses[0].name, 'Microbiology');
  assert.equal(back.courses[0].sessions[0].title, 'Gram stain');
  assert.equal(back.courses[0].labs[0].preLabCount, 2);
});
