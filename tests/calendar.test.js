// Calendar integration (Phase 3 part 3) — run with:
//   node --test tests/calendar.test.js
// Covers the part 3 contract:
//   * event -> lab linking: manual wins (spec ids are minted fresh on
//     every Generate, so the manual id is the stable link), lab-only
//     events open the workflow, course-only events open the course,
//     unlinked events resolve to none
//   * a course session added to the Calendar carries its manual / lab
//     links with it
//   * ICS export contains the events (all events, and per-course),
//     escapes special characters, and never places an undated event
//   * new event types exist; old events without link fields keep working
//   * UI smoke: the form offers manual / lab / remind-me, and an event
//     chip's Open button calls the linked manual
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeWorkWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="next-up"></div><div id="home-sessions"></div>' +
    '<div id="notebook"></div><div id="calendar"></div><div id="projects"></div><div id="profile"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.__opened = [];
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast(msg) { window.__toast = msg; },
    addXP() {},
    saveNote(title, body, courseId) {
      window.Labora.state.notes.unshift({ title, body, date: new Date().toISOString(), courseId: courseId || '' });
    },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show(sec) { window.__lastSection = sec; },
    makeDraggable() {}, dropZone() {},
  };
  window.LaboraAuth = { user: null };
  window.LaboraCourses = {
    list() { return []; },
    get(id) { return null; },
    displayName(c) { return c.code ? c.code + ' — ' + c.name : c.name; },
    courseOptionsHtml(sel) { return '<option value="">— No course —</option>'; },
    openCourse(id) { window.__opened.push({ kind: 'course', id }); return true; },
  };
  window.LaboraManuals = {
    listDocs() { return [{ id: 'doc-1', name: 'MBG manual.pdf' }]; },
    docLabel(d) { return d.name; },
    openDoc(id) { window.__opened.push({ kind: 'manual', id }); return true; },
    getCurrentSpec() { return null; },
  };
  window.LaboraWorkflow = {
    openForLab(ref) { window.__opened.push({ kind: 'lab', ref }); return true; },
  };
  window.URL.createObjectURL = () => 'blob:fake';
  window.URL.revokeObjectURL = () => {};
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'work.js'), 'utf8'), window);
  return window;
}

test('event -> lab linking resolves manual first, then lab, then course', () => {
  const window = makeWorkWindow();
  const W = window.LaboraWork;
  // Manual wins over a lab id: spec ids are minted fresh on every
  // Generate, so only the manual id is stable across sessions.
  assert.equal(W.resolveEventLink({ id: 'e1', title: 'Lab', manualId: 'doc-1', labId: 'gen-abc', labTitle: 'qPCR lab', courseId: 'c1' }).kind, 'manual');
  const labLink = W.resolveEventLink({ id: 'e2', title: 'Lab', labId: 'gen-abc', labTitle: 'qPCR lab', courseId: 'c1' });
  assert.equal(labLink.kind, 'lab');
  assert.equal(labLink.labId, 'gen-abc');
  assert.equal(labLink.labTitle, 'qPCR lab');
  assert.equal(labLink.courseId, 'c1');
  assert.equal(labLink.manualId, '');
  assert.equal(W.resolveEventLink({ id: 'e3', title: 'Lecture', courseId: 'c1' }).kind, 'course');
  assert.equal(W.resolveEventLink({ id: 'e4', title: 'Free' }).kind, 'none');
  assert.equal(W.resolveEventLink(null).kind, 'none');
  assert.equal(W.resolveEventLink({ title: 'no id' }).kind, 'none');
  // Opening routes to the right place.
  W.openLinkedEvent({ id: 'e1', title: 'Lab', manualId: 'doc-1', labId: 'gen-abc', courseId: 'c1' });
  assert.equal(window.__opened[0].kind, 'manual');
  assert.equal(window.__opened[0].id, 'doc-1');
  W.openLinkedEvent({ id: 'e2', title: 'Lab', labId: 'gen-abc', labTitle: 'qPCR lab', courseId: 'c1' });
  assert.equal(window.__opened[1].kind, 'lab');
  assert.equal(window.__opened[1].ref.labId, 'gen-abc');
  W.openLinkedEvent({ id: 'e3', title: 'Lecture', courseId: 'c1' });
  assert.equal(window.__opened[2].kind, 'course');
  assert.equal(window.__opened[2].id, 'c1');
  assert.equal(W.openLinkedEvent({ id: 'e4', title: 'Free' }), false);
  assert.match(window.__toast, /not linked/);
});

test('old events without link fields keep working; new types exist', () => {
  const window = makeWorkWindow();
  const W = window.LaboraWork;
  const old = W.normaliseEvent({ id: 'old-1', title: 'MBG lab', type: 'lab', date: '2026-12-01', time: '14:00' });
  assert.equal(old.manualId, '');
  assert.equal(old.labId, '');
  assert.equal(old.remindMe, false);
  assert.equal(W.normaliseEvent({ title: 'no id' }), null);
  ['lab', 'lecture', 'deadline', 'experiment', 'prelab', 'postlab', 'report', 'exam', 'assignment', 'meeting', 'study'].forEach((t) => {
    assert.ok(W.TYPE_LABELS[t], 'type ' + t + ' has a label');
    assert.ok(W.TYPE_COLORS[t], 'type ' + t + ' has a colour');
  });
  assert.equal(W.TYPE_LABELS.exam, 'Practical exam');
  assert.equal(W.TYPE_LABELS.prelab, 'Pre-lab deadline');
});

test('ICS export contains the events, per course, and escapes text', () => {
  const window = makeWorkWindow();
  const W = window.LaboraWork;
  const events = [
    { id: 'e1', title: 'MBG*3350 lab — qPCR, week 3', type: 'lab', date: '2026-12-02', time: '14:00', course: 'MBG*3350', courseId: 'c-mbg', labTitle: 'qPCR lab' },
    { id: 'e2', title: 'Report due', type: 'report', date: '2026-12-05', courseId: 'c-mbg' },
    { id: 'e3', title: 'Other course exam', type: 'exam', date: '2026-12-06', time: '09:30', courseId: 'c-other' },
    { id: 'e4', title: 'Undated idea', type: 'study', date: '', courseId: 'c-mbg' },
  ];
  const all = W.buildICS(events, {});
  assert.match(all, /BEGIN:VCALENDAR/);
  assert.match(all, /END:VCALENDAR/);
  assert.match(all, /SUMMARY:MBG\*3350 lab — qPCR\\, week 3/);
  assert.match(all, /DTSTART:20261202T140000/);
  assert.match(all, /DTEND:20261202T150000/); // 1-hour default, labelled in the description
  assert.match(all, /UID:e1@labora/);
  assert.match(all, /DTSTART;VALUE=DATE:20261205/); // all-day report
  assert.match(all, /Lab: qPCR lab/);
  assert.doesNotMatch(all, /Undated idea/); // undated events cannot be placed
  const one = W.buildICS(events, { courseId: 'c-other' });
  assert.match(one, /Other course exam/);
  assert.doesNotMatch(one, /MBG\*3350 lab/);
  assert.doesNotMatch(one, /Report due/);
  assert.equal(W.buildICS([], {}).split('VEVENT').length - 1, 0);
});

test('a course session added to the Calendar carries its manual/lab links', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body><div id="courses"></div><div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast(msg) { window.__toast = msg; },
    show() {},
  };
  window.LaboraAuth = { user: null };
  window.LaboraWork = { render() {} };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'courses.js'), 'utf8'), window);
  const C = window.LaboraCourses;
  const list = [];
  const course = C.addCourse(list, { name: 'MBG*3350', code: 'MBG*3350' });
  const session = C.addSession(list, course.id, {
    title: 'qPCR lab', date: '2026-12-02', time: '14:00',
    manualId: 'doc-1', labId: 'gen-abc', labTitle: 'qPCR lab',
  });
  assert.ok(session);
  // Seed this browser's copy, then render() so the module's internal
  // list picks it up (the same path the real page uses).
  window.localStorage.setItem('labora-courses-v1', JSON.stringify(list));
  C.render();
  assert.equal(C.addSessionToCalendar(course.id, session.id), true);
  const ev = window.Labora.state.events[0];
  assert.equal(ev.title, 'qPCR lab');
  assert.equal(ev.manualId, 'doc-1');
  assert.equal(ev.labId, 'gen-abc');
  assert.equal(ev.labTitle, 'qPCR lab');
  assert.equal(ev.courseId, course.id);
  assert.equal(ev.remindMe, false);
  // A second click does not create a duplicate event.
  assert.equal(C.addSessionToCalendar(course.id, session.id), false);
  assert.equal(window.Labora.state.events.length, 1);
});

test('UI smoke: form offers manual/lab/remind-me, chip opens the lab', () => {
  const window = makeWorkWindow();
  window.Labora.state.events = [
    { id: 'e1', title: 'qPCR lab', type: 'lab', date: new Date().toISOString().slice(0, 10), time: '14:00', courseId: '', manualId: 'doc-1', labId: 'gen-abc', labTitle: 'qPCR lab', remindMe: true },
  ];
  window.LaboraWork.render();
  const host = window.document.getElementById('calendar');
  const typeSel = host.querySelector('select[name="type"]');
  assert.ok(typeSel.querySelector('option[value="prelab"]'), 'pre-lab deadline type exists');
  assert.ok(typeSel.querySelector('option[value="exam"]'), 'practical exam type exists');
  assert.ok(typeSel.querySelector('option[value="report"]'), 'lab report type exists');
  assert.ok(host.querySelector('select[name="manualId"]'), 'manual picker exists');
  assert.ok(host.querySelector('select[name="labId"]'), 'lab picker exists');
  assert.ok(host.querySelector('input[name="remindMe"]'), 'remind-me checkbox exists');
  assert.match(host.innerHTML, /no browser or push notifications/);
  assert.ok(host.querySelector('#cal-export-all'), 'ICS export button exists');
  assert.ok(host.querySelector('#cal-export-course-btn'), 'per-course ICS export exists');
  assert.match(host.innerHTML, /Reminders/);
  // The session row offers Open, and the chip opens the linked manual.
  const openBtn = host.querySelector('[data-open-event="e1"]');
  assert.ok(openBtn, 'linked event has an Open button');
  assert.match(openBtn.textContent, /Open lab/);
  openBtn.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.equal(window.__opened[0].kind, 'manual');
  assert.equal(window.__opened[0].id, 'doc-1');
  const chip = host.querySelector('.cal-chip[data-event-id="e1"]');
  assert.ok(chip, 'event chip renders on the grid');
  chip.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.deepEqual(window.__opened[1], { kind: 'manual', id: 'doc-1' });
});
