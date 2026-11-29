// Pre-lab / post-lab workflow (jsdom + live-server) — run with:
//   node --test tests/workflow.test.js
// Covers the Phase 2 part 4 contract:
//   * pre-lab checklist tracking per lab, with progress shown
//     (8 required pre-lab steps; the optional photo step does not
//     count towards post-lab progress)
//   * post-lab real-vs-simulated separation: comparison and chart use
//     ONLY numbers the student entered; empty fields stay empty
//     ("not recorded"); no graph exists without student data
//   * never-overwrite + revision history: editing an observation or
//     a measurement keeps the previous value with a timestamp
//   * quiz completion recording (the part-3 gap): finishing a
//     pre/post-lab quiz records the score and ticks the checklist
//     step, and feeds My Courses progress
//   * "Prepare for Your Next Lab" picks the next upcoming session
//     (courses + calendar, past sessions ignored) and recommends
//     the manual / instruments / quizzes / concepts — from the lab's
//     own spec only when that spec is open, honestly saying so
//     when it is not
//   * error sources are a fixed deterministic list per technique,
//     labelled as general guidance, never a diagnosis
//   * UI: workflow page + Home "Prepare" card render synchronously,
//     checklist ticks and observations persist to localStorage
//     when signed out
//   * server workflow endpoint round-trip incl. 401 when logged out
//     (real server spawned as a child process, temp SQLite file)
//   * no Lab AI surface is added
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

// workflow.js touches `window` at load (like every Labora module),
// so plain require() in Node needs a stand-in global first.
function loadPure() {
  if (typeof global.window === 'undefined') global.window = {};
  return require(path.join(ROOT, 'workflow.js'));
}


const SPEC = {
  id: 'gen-abc', title: 'DNA extraction lab', discipline: 'general',
  source: { documentName: 'manual.pdf' },
  overview: 'Extract genomic DNA from strawberries.',
  background: 'DNA is found in the nucleus of every cell.',
  equipment: [{ registryId: 'centrifuge', name: 'Centrifuge' }, { registryId: 'spectro', name: 'Spectrophotometer' }],
  unsupported: [{ name: 'Flow cytometer', explanation: 'Not in the registry.' }],
  steps: [{ n: 1, text: 'Mash the strawberries.', ref: 'p1', source: 'from your manual' }],
  checkpoints: ['Wear gloves.'],
  calculators: [{ id: 'a260', title: 'DNA purity & concentration (A₂₆₀)' }],
  molecularView: [{ id: 'replication', title: 'DNA replication' }],
  quizzes: { preLab: [{ question: 'Q1?', options: ['a', 'b'], answerIndex: 0 }], postLab: [{ question: 'Q2?', options: ['a', 'b'], answerIndex: 1 }] },
  revision: ['DNA extraction', 'A260/A280 ratio'],
};

const COURSES = [{
  id: 'course-1', name: 'Molecular Biology and Genetics', code: 'MBG*3350', color: '#46E8B1',
  description: '', createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z',
  sessions: [
    { id: 'sess-past', week: 1, title: 'Intro lab', date: '2026-11-01', time: '', manualId: 'doc-1', labId: 'gen-abc', labTitle: 'DNA extraction lab', notes: '', eventId: '' },
    { id: 'sess-next', week: 2, title: 'DNA extraction lab', date: '2026-12-03', time: '14:00', manualId: 'doc-1', labId: 'gen-abc', labTitle: 'DNA extraction lab', notes: '', eventId: '' },
    { id: 'sess-later', week: 3, title: 'PCR lab', date: '2026-12-10', time: '', manualId: '', labId: '', labTitle: '', notes: '', eventId: '' },
  ],
  manualIds: ['doc-1'],
  labs: [{ id: 'gen-abc', title: 'DNA extraction lab', sourceDoc: 'manual.pdf', discipline: 'general', preLabCount: 1, postLabCount: 1 }],
  references: [], observations: [], results: [],
}];

function makeWindow(opts) {
  opts = opts || {};
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="workflow"></div><div id="prepare-next"></div><div id="courses"></div><div id="toast"></div>' +
    '<div id="load-error" style="display:none"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = {
    state: {
      xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: (opts.events || []).slice(),
      progress: { examHistory: [], examMisunderstandings: (opts.misunderstandings || {}) },
    },
    save() {}, toast(msg) { window.__toast = msg; },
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
    listDocs() { return [{ id: 'doc-1', name: 'manual.pdf' }]; },
    getCurrentSpec() { return opts.spec === undefined ? SPEC : opts.spec; },
  };
  window.LaboraCourses = {
    list() { return (opts.courses === undefined ? COURSES : opts.courses).slice(); },
    courseOptionsHtml() { return ''; },
  };
  window.LaboraExams = { setCourseContext(id) { window.__examCourse = id; }, openForManual() { window.__examOpened = true; } };
  window.LaboraInstruments = { open(id) { window.__insOpened = id; } };
  window.LaboraAnalyze = { openMol(id) { window.__molOpened = id; return true; } };
  window.LaboraWork = { render() {} };
  if (opts.seedWorkflow) window.localStorage.setItem('labora-workflow-v1', JSON.stringify(opts.seedWorkflow));
  if (opts.seedCourses) window.localStorage.setItem('labora-courses-v1', JSON.stringify(opts.seedCourses));
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'workflow.js'), 'utf8'), window);
  if (opts.withCourses) vm.runInContext(fs.readFileSync(path.join(ROOT, 'courses.js'), 'utf8'), window);
  window.LaboraWorkflow.render();
  // courses.js only fills its list on render() (from localStorage,
  // then the server) — render it so get()/computeProgress() work.
  if (opts.withCourses) window.LaboraCourses.render();
  return window;
}

function q(window, sel) { return window.document.querySelector(sel); }
function qa(window, sel) { return Array.prototype.slice.call(window.document.querySelectorAll(sel)); }
function text(window) { return window.document.body.textContent; }
function setVal(window, sel, value) {
  const el = q(window, sel);
  assert.ok(el, 'missing element: ' + sel);
  el.value = value;
  return el;
}
function submit(window, sel) {
  const el = q(window, sel);
  assert.ok(el, 'missing form: ' + sel);
  el.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  return el;
}

/* ---------------- pure model: checklist + progress ---------------- */

test('pre-lab checklist tracking: steps toggle per lab, progress shown', () => {
  const W = loadPure();
  const records = [];
  assert.equal(W.getProgress(null).preTotal, 8, '8 required pre-lab steps');
  assert.equal(W.getProgress(null).postTotal, 9, '9 required post-lab steps (optional photo step excluded)');
  W.setStep(records, 'gen-1', 'pre', 'manual', true, { labTitle: 'Gel lab' });
  W.setStep(records, 'gen-1', 'pre', 'objectives', true);
  W.setStep(records, 'gen-1', 'pre', 'quiz', true);
  let p = W.getProgress(W.findRecord(records, 'gen-1'));
  assert.equal(p.preDone, 3);
  assert.equal(p.prePct, 38); // 3/8
  assert.equal(p.postDone, 0);
  W.setStep(records, 'gen-1', 'pre', 'quiz', false);
  p = W.getProgress(W.findRecord(records, 'gen-1'));
  assert.equal(p.preDone, 2, 'unticking removes the step');
  assert.equal(W.setStep(records, 'gen-1', 'pre', 'not-a-step', true), null, 'unknown step rejected');
  // A second lab is tracked independently.
  W.setStep(records, 'gen-2', 'pre', 'manual', true, { labTitle: 'PCR lab' });
  assert.equal(W.getProgress(W.findRecord(records, 'gen-2')).preDone, 1);
  assert.equal(W.getProgress(W.findRecord(records, 'gen-1')).preDone, 2);
});

test('quiz completion recording (part-3 gap): score stored, step ticked, feeds course progress', () => {
  const W = loadPure();
  const records = [];
  const rec = W.recordQuizCompletionPure(records, { labId: 'gen-abc', labTitle: 'DNA extraction lab', kind: 'pre', score: 2, max: 3 });
  assert.ok(rec, 'pre-lab quiz recorded');
  assert.deepEqual(rec.quiz.pre, { score: 2, max: 3, date: rec.quiz.pre.date });
  assert.equal(rec.pre.quiz, true, 'pre-lab checklist quiz step ticked automatically');
  W.recordQuizCompletionPure(records, { labId: 'gen-abc', kind: 'post', score: 1, max: 1 });
  assert.equal(rec.post.assessment, true, 'post-lab quiz ticks the post-lab assessment step');
  assert.equal(W.recordQuizCompletionPure(records, { labId: 'gen-abc', kind: 'midterm', score: 1, max: 1 }), null, 'unknown quiz kind rejected');
  assert.equal(W.recordQuizCompletionPure(records, { labId: 'gen-abc', kind: 'pre', score: 1, max: 0 }), null, 'max 0 rejected');

  const course = COURSES[0];
  const counts = W.quizCompletionsForCoursePure(records, course);
  assert.equal(counts.pre, 1);
  assert.equal(counts.post, 1);
  // A record for a lab the course does not have must not count.
  const other = [];
  W.recordQuizCompletionPure(other, { labId: 'gen-other', kind: 'pre', score: 1, max: 1 });
  assert.deepEqual(W.quizCompletionsForCoursePure(other, course), { pre: 0, post: 0, labs: [] });
});

/* ---------------- real vs simulated: comparison + chart ---------------- */

test('actual vs expected: differences computed only from the student\u2019s own numbers', () => {
  const W = loadPure();
  const records = [];
  W.addMeasurement(records, 'gen-1', { label: 'DNA concentration', value: 85, unit: 'ng/µL', kind: 'expected' });
  W.addMeasurement(records, 'gen-1', { label: 'DNA concentration', value: 72, unit: 'ng/µL', kind: 'actual' });
  W.addMeasurement(records, 'gen-1', { label: 'Volume recovered', value: 40, unit: 'µL', kind: 'actual' });
  const rec = W.findRecord(records, 'gen-1');
  const cmp = W.compareMeasurements(rec.measurements);
  const conc = cmp.rows.filter((r) => r.label === 'DNA concentration')[0];
  assert.equal(conc.expected, 85);
  assert.equal(conc.actual, 72);
  assert.equal(conc.diff, -13);
  assert.equal(Math.round(conc.pctDiff * 10) / 10, -15.3);
  const vol = cmp.rows.filter((r) => r.label === 'Volume recovered')[0];
  assert.equal(vol.expected, null, 'no expected value entered: stays not recorded');
  assert.equal(vol.diff, null, 'no difference invented when one side is missing');
  assert.deepEqual(W.compareMeasurements([]), { rows: [], derived: [] }, 'no measurements: nothing to compare');
  // A260/A280 ratio is derived only from the student's own absorbances.
  W.addMeasurement(records, 'gen-1', { label: 'A260', value: 0.9, unit: '', kind: 'actual' });
  W.addMeasurement(records, 'gen-1', { label: 'A280', value: 0.5, unit: '', kind: 'actual' });
  const cmp2 = W.compareMeasurements(W.findRecord(records, 'gen-1').measurements);
  assert.equal(cmp2.derived.length, 1);
  assert.equal(cmp2.derived[0].label, 'A260/A280 ratio');
  assert.ok(Math.abs(cmp2.derived[0].value - 1.8) < 0.001);
  const onlyOne = [];
  W.addMeasurement(onlyOne, 'gen-1', { label: 'A260', value: 0.9, unit: '', kind: 'actual' });
  assert.deepEqual(W.compareMeasurements(W.findRecord(onlyOne, 'gen-1').measurements).derived, [], 'A280 missing: no ratio invented');
});

test('graph from student-entered data only: no data means no graph', () => {
  const W = loadPure();
  assert.equal(W.chartSvg(null), null);
  assert.equal(W.chartSvg([]), null);
  assert.deepEqual(W.chartData([]), []);
  const data = W.chartData([
    { label: 'Sample A', value: 72, unit: 'ng/µL', kind: 'actual' },
    { label: 'Sample B', value: 55, unit: 'ng/µL', kind: 'actual' },
    { label: 'Expected yield', value: 100, unit: 'ng/µL', kind: 'expected' },
    { label: 'Unmeasured', value: null, unit: '', kind: 'actual' },
  ]);
  assert.equal(data.length, 2, 'expected values and nulls never reach the chart');
  assert.deepEqual(data.map((d) => d.label), ['Sample A', 'Sample B']);
  const svg = W.chartSvg(data);
  assert.ok(svg.indexOf('<svg') === 0, 'an SVG chart is produced from the student\u2019s numbers');
  assert.ok(svg.indexOf('Sample A') !== -1 && svg.indexOf('72') !== -1);
  assert.ok(svg.indexOf('Expected yield') === -1, 'expected values are not plotted as results');
});

/* ---------------- never overwrite + revision history ---------------- */

test('never overwrite: editing keeps the previous value with a timestamp', () => {
  const W = loadPure();
  const records = [];
  const o = W.addObservation(records, 'gen-1', 'Two clear bands on the gel.', { labTitle: 'Gel lab' });
  assert.ok(o);
  const edited = W.editObservation(records, 'gen-1', o.id, 'Two clear bands; the lower one was fainter.');
  assert.equal(edited.text, 'Two clear bands; the lower one was fainter.');
  assert.equal(edited.history.length, 1, 'previous version preserved');
  assert.equal(edited.history[0].text, 'Two clear bands on the gel.');
  assert.ok(edited.history[0].at, 'previous version carries a timestamp');
  assert.equal(W.editObservation(records, 'gen-1', o.id, 'Two clear bands; the lower one was fainter.'), null, 'no-op edit adds no history entry');
  assert.equal(W.editObservation(records, 'gen-1', o.id, '   '), null, 'empty edit rejected, original kept');

  const m = W.addMeasurement(records, 'gen-1', { label: 'A260', value: 0.85, unit: '', kind: 'actual' });
  const m2 = W.editMeasurement(records, 'gen-1', m.id, { label: 'A260', value: 0.9, unit: '', kind: 'actual' });
  assert.equal(m2.value, 0.9);
  assert.equal(m2.history.length, 1);
  assert.equal(m2.history[0].value, 0.85, 'previous measurement value preserved');
  assert.equal(W.editMeasurement(records, 'gen-1', m.id, { label: 'A260', value: 0.9, unit: '', kind: 'actual' }), null, 'identical edit adds no history');
  assert.equal(W.addObservation(records, 'gen-1', '   '), null, 'blank observation rejected');
  assert.equal(W.addMeasurement(records, 'gen-1', { label: '   ', value: 1 }), null, 'measurement without a label rejected');
});

test('observation images: non-images and oversized photos rejected, max 4 per lab', () => {
  const W = loadPure();
  const records = [];
  const small = 'data:image/jpeg;base64,' + 'a'.repeat(1000);
  assert.equal(W.addImage(records, 'gen-1', { name: 'x.txt', dataUrl: 'data:text/plain;base64,abcd' }).ok, false, 'not an image');
  assert.equal(W.addImage(records, 'gen-1', { name: 'big.jpg', dataUrl: 'data:image/jpeg;base64,' + 'a'.repeat(W.MAX_IMAGE_DATAURL_CHARS) }).ok, false, 'oversized photo rejected');
  for (let i = 0; i < W.MAX_IMAGES_PER_LAB; i++) {
    assert.equal(W.addImage(records, 'gen-1', { name: 'photo' + i + '.jpg', dataUrl: small }).ok, true);
  }
  assert.equal(W.addImage(records, 'gen-1', { name: 'fifth.jpg', dataUrl: small }).ok, false, 'fifth photo rejected');
  assert.equal(W.findRecord(records, 'gen-1').images.length, 4);
  // Sanitise drops a smuggled oversized data URL on load.
  const dirty = W.sanitiseRecord({
    labId: 'gen-9', images: [{ id: 'img-1', name: 'x.jpg', dataUrl: 'data:image/jpeg;base64,' + 'a'.repeat(300000), at: '2026-11-28' }],
  });
  assert.equal(dirty.images.length, 0);
});

/* ---------------- error sources + next lab + recommendations ---------------- */

test('error sources: deterministic per technique, generic list always present', () => {
  const W = loadPure();
  const gel = W.errorSourcesFor('Gel electrophoresis lab', ['gel']);
  assert.ok(gel.techniques.indexOf('gel') !== -1);
  assert.ok(gel.sources.some((s) => /ladder/i.test(s)), 'gel-specific source present');
  assert.ok(gel.sources.some((s) => /dilution factor/i.test(s)), 'generic sources always included');
  const unknown = W.errorSourcesFor('Mystery lab about nothing known', []);
  assert.deepEqual(unknown.techniques, []);
  assert.ok(unknown.sources.length > 0, 'generic guidance still given for an unknown lab');
  assert.ok(unknown.sources.every((s) => typeof s === 'string'));
  // Same input, same output: deterministic, nothing generated per student.
  assert.deepEqual(W.errorSourcesFor('Gel electrophoresis lab', ['gel']), gel);
});

test('Prepare for Your Next Lab picks the next upcoming session, past ignored', () => {
  const W = loadPure();
  const next = W.nextUpcomingSession(COURSES, [], '2026-11-28');
  assert.ok(next, 'a future session exists');
  assert.equal(next.id, 'sess-next', 'the earliest future session wins, not the past one');
  assert.equal(next.labId, 'gen-abc');
  assert.equal(next.manualId, 'doc-1');
  assert.equal(W.nextUpcomingSession(COURSES, [], '2026-12-11'), null, 'all sessions past: no next lab');
  assert.equal(W.nextUpcomingSession([], [], '2026-11-28'), null, 'no courses: no next lab');
  // A calendar event for an earlier date beats the course session.
  const events = [{ id: 'ev-1', title: 'PCR lab', date: '2026-11-30', time: '09:00', courseId: 'course-1', type: 'lab' }];
  const fromEvent = W.nextUpcomingSession(COURSES, events, '2026-11-28');
  assert.equal(fromEvent.kind, 'event');
  assert.equal(fromEvent.date, '2026-11-30');
  // An event with no course link is not a lab session.
  const stray = [{ id: 'ev-2', title: 'Gym', date: '2026-11-29', time: '', type: 'other' }];
  assert.equal(W.nextUpcomingSession([], stray, '2026-11-28'), null);
});

test('recommendations come only from the lab\u2019s own spec when it is open', () => {
  const W = loadPure();
  const session = { labId: 'gen-abc', labTitle: 'DNA extraction lab', manualId: 'doc-1' };
  const rec = W.recommendationsFor(session, SPEC);
  assert.equal(rec.hasSpec, true);
  assert.deepEqual(rec.instruments.map((i) => i.id), ['centrifuge', 'spectro']);
  assert.deepEqual(rec.calculators.map((c) => c.id), ['a260']);
  assert.deepEqual(rec.quizzes, { pre: 1, post: 1 });
  assert.ok(rec.concepts.indexOf('A260/A280 ratio') !== -1);
  const noSpec = W.recommendationsFor(session, null);
  assert.equal(noSpec.hasSpec, false, 'no spec open: no instruments/quizzes invented');
  assert.deepEqual(noSpec.instruments, []);
  const wrongSpec = W.recommendationsFor(session, Object.assign({}, SPEC, { id: 'gen-other', title: 'Other lab' }));
  assert.equal(wrongSpec.hasSpec, false, 'a spec for a different lab must not leak its content in');
});

/* ---------------- UI: page + Home card + persistence ---------------- */

test('UI: workflow page and Home Prepare card render synchronously, no banner', () => {
  const window = makeWindow({ misunderstandings: { 'A260/A280 ratio': { wrong: 2, total: 3 } } });
  const wf = text(window);
  assert.match(wf, /Prepare for Your Next Lab/);
  assert.match(wf, /DNA extraction lab/);
  assert.match(wf, /manual\.pdf/);
  assert.match(wf, /Before the lab/);
  assert.match(wf, /After the lab/);
  assert.match(wf, /Your real result/);
  assert.match(wf, /Simulated result/);
  assert.match(wf, /A260\/A280 ratio/, 'past wrong answers listed under difficult concepts');
  assert.match(wf, /not recorded/, 'empty measurements honestly shown as not recorded');
  const banner = q(window, '#load-error');
  assert.ok(banner && banner.style.display === 'none', 'no load-error banner shown');
  assert.ok(q(window, '#workflow').innerHTML.trim().length > 0, '#workflow populated');
  assert.ok(q(window, '#prepare-next').innerHTML.trim().length > 0, '#prepare-next populated');
});

test('UI: ticking a pre-lab step persists to localStorage when signed out', () => {
  const window = makeWindow();
  const box = q(window, '[data-wf-step="pre:objectives"]');
  assert.ok(box, 'objectives checkbox present');
  box.checked = true;
  box.dispatchEvent(new window.Event('change', { bubbles: true }));
  const saved = JSON.parse(window.localStorage.getItem('labora-workflow-v1'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].pre.objectives, true);
  assert.equal(saved[0].labId, 'gen-abc');
  // Reload from the saved copy: the tick survives.
  const second = makeWindow({ seedWorkflow: saved });
  assert.ok(q(second, '[data-wf-step="pre:objectives"]').checked, 'tick survives a reload');
});

test('UI: recording an observation and a measurement shows comparison + chart', () => {
  const window = makeWindow();
  setVal(window, '#wf-obs-form textarea[name="text"]', 'The extract was clear, no pellet visible.');
  submit(window, '#wf-obs-form');
  assert.match(text(window), /The extract was clear/);
  assert.match(text(window), /Your real result/);
  setVal(window, '#wf-meas-form input[name="label"]', 'DNA concentration');
  setVal(window, '#wf-meas-form input[name="value"]', '72');
  setVal(window, '#wf-meas-form input[name="unit"]', 'ng/µL');
  submit(window, '#wf-meas-form');
  setVal(window, '#wf-meas-form input[name="label"]', 'DNA concentration');
  setVal(window, '#wf-meas-form input[name="value"]', '85');
  const kind = q(window, '#wf-meas-form select[name="kind"]');
  kind.value = 'expected';
  submit(window, '#wf-meas-form');
  const body = text(window);
  assert.match(body, /72/);
  assert.match(body, /85/);
  assert.match(body, /-13/, 'computed difference shown from the student\u2019s own numbers');
  assert.ok(q(window, '#workflow svg'), 'chart drawn from the student\u2019s measurements');
});

test('UI: editing an observation keeps the previous version visible', () => {
  const window = makeWindow();
  setVal(window, '#wf-obs-form textarea[name="text"]', 'First version of the observation.');
  submit(window, '#wf-obs-form');
  const editBtn = q(window, '[data-edit-obs]');
  assert.ok(editBtn, 'edit button present');
  editBtn.click();
  const ta = q(window, '#wf-obs-edit-form textarea[name="text"]');
  assert.ok(ta, 'edit form opened');
  ta.value = 'Edited version of the observation.';
  submit(window, '#wf-obs-edit-form');
  const body = text(window);
  assert.match(body, /Edited version of the observation/);
  assert.match(body, /First version of the observation/, 'previous version still shown in history');
});

test('UI: quiz completion feeds My Courses progress (integration)', () => {
  const window = makeWindow({ withCourses: true, seedCourses: COURSES });
  window.LaboraWorkflow.recordQuizCompletion({ labId: 'gen-abc', labTitle: 'DNA extraction lab', kind: 'pre', score: 1, max: 1 });
  const course = window.LaboraCourses.get('course-1');
  const p = window.LaboraCourses.computeProgress(course, window.Labora.state, window.LaboraManuals.listDocs());
  assert.equal(p.workflowQuizzes.pre, 1, 'pre-lab quiz counted in course progress');
  assert.equal(p.workflowQuizzes.post, 0);
  // The session row now shows pre/post-lab progress.
  window.LaboraCourses.openCourse('course-1');
  assert.match(text(window), /Pre-lab \d+% · Post-lab \d+%/);
  assert.match(text(window), /Prepare for Your Next Lab/);
});

/* ---------------- clean load: every module host populates ---------------- */

test('clean load: all module hosts populate, no banner', () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="load-error" style="display:none"></div>' +
    '<div id="game-list"></div><div id="instrument-list"></div><div id="exp-list"></div>' +
    '<div id="gel-scan"></div><div id="r-lab"></div><div id="mol-list"></div><div id="mol-stage"></div>' +
    '<div id="toolkit"></div><div id="quiz"></div>' +
    '<div id="manual-upload"></div><div id="manual-list"></div>' +
    '<div id="manual-analysis"></div><div id="manual-lab"></div>' +
    '<div id="exams"></div><div id="courses"></div><div id="workflow"></div><div id="prepare-next"></div>' +
    '<div id="daily-challenge"></div><div id="concept-day"></div><div id="daily-drills"></div>' +
    '<div id="notebook"></div><div id="calendar"></div><div id="profile"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show(sec) { window.__lastSection = sec; },
    makeDraggable() {}, dropZone() {},
  };
  window.LaboraAuth = { user: null };
  vm.createContext(window);
  for (const f of ['core.js', 'registry.js', 'playlab.js', 'instruments.js', 'experiments.js', 'analyze.js', 'daily.js', 'work.js', 'manuals.js', 'exams.js', 'courses.js', 'workflow.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), window);
  }
  // Render each module the way core.init does, then verify every host.
  for (const name of ['LaboraPlay', 'LaboraInstruments', 'LaboraExperiments', 'LaboraAnalyze', 'LaboraManuals', 'LaboraExams', 'LaboraCourses', 'LaboraWorkflow', 'LaboraDaily', 'LaboraWork']) {
    assert.ok(window[name] && typeof window[name].render === 'function', name + ' loaded');
    window[name].render();
  }
  const hosts = ['#game-list', '#instrument-list', '#exp-list', '#gel-scan', '#r-lab', '#mol-list', '#toolkit', '#quiz',
    '#manual-upload', '#manual-list', '#exams', '#courses', '#workflow', '#prepare-next',
    '#daily-challenge', '#concept-day', '#daily-drills', '#notebook', '#calendar', '#profile'];
  for (const sel of hosts) {
    const el = window.document.querySelector(sel);
    assert.ok(el && el.innerHTML.trim().length > 0, 'host populated: ' + sel);
  }
  const banner = window.document.querySelector('#load-error');
  assert.ok(banner.style.display === 'none' || banner.innerHTML.trim() === '', 'no load-error banner shown');
  assert.equal(window.LABORA_VERSION, '2.0.0-phase2', 'version bumped');
});

test('clean load from the real index.html: #workflow and #prepare-next exist and populate', () => {
  // Regression guard: an earlier edit lost the #prepare-next card from
  // index.html, and a test that builds its own DOM could not see it.
  // This test parses the shipped file itself.
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /id="prepare-next"/, 'Home carries the Prepare card host');
  assert.match(html, /id="sec-workflow"/, 'workflow page section exists');
  assert.match(html, /id="workflow"/, 'workflow host exists');
  assert.match(html, /workflow\.js\?v=2\.0\.0-phase2/, 'workflow script is tagged with the new version');
  assert.match(html, /v2\.0\.0-phase2 — 2026-11-28/, 'footer shows the new version');
  assert.doesNotMatch(html, /\?v=2\.0\.1/, 'no stale version tags remain');

  const dom = new JSDOM(html, { url: 'http://localhost:3000/', runScripts: 'dangerously' });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast() {}, addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html2) { const d = window.document.createElement('div'); d.innerHTML = html2.trim(); return d.firstElementChild; },
    show(sec) { window.__lastSection = sec; },
    makeDraggable() {}, dropZone() {},
  };
  window.LaboraAuth = { user: null };
  vm.createContext(window);
  for (const f of ['core.js', 'registry.js', 'playlab.js', 'instruments.js', 'experiments.js', 'analyze.js', 'daily.js', 'work.js', 'manuals.js', 'exams.js', 'courses.js', 'workflow.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), window);
  }
  for (const name of ['LaboraPlay', 'LaboraInstruments', 'LaboraExperiments', 'LaboraAnalyze', 'LaboraManuals', 'LaboraExams', 'LaboraCourses', 'LaboraWorkflow', 'LaboraDaily', 'LaboraWork']) {
    window[name].render();
  }
  const wf = window.document.querySelector('#workflow');
  const prep = window.document.querySelector('#prepare-next');
  assert.ok(wf && wf.innerHTML.trim().length > 0, '#workflow populated from the real page');
  assert.ok(prep && prep.innerHTML.trim().length > 0, '#prepare-next populated from the real page');
  assert.match(prep.textContent, /Prepare for Your Next Lab/);
  const banner = window.document.querySelector('#load-error');
  assert.ok(!banner || banner.style.display === 'none' || banner.innerHTML.trim() === '', 'no load-error banner shown');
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

test('server: workflow endpoint round-trip incl. 401 when logged out', { timeout: 60000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'labora-workflow-test-'));
  const port = 18742;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(port),
      LABORA_DB_PATH: path.join(tmp, 'test.db'),
      JWT_SECRET: 'test-secret-for-workflow-tests',
    }),
    stdio: 'ignore',
  });
  t.after(() => { try { child.kill(); } catch (_) { /* already gone */ } });
  await waitForHealth(port);

  // Logged out: both verbs are 401.
  let r = await fetch('http://127.0.0.1:' + port + '/api/workflow');
  assert.equal(r.status, 401);
  r = await fetch('http://127.0.0.1:' + port + '/api/workflow', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ records: [] }),
  });
  assert.equal(r.status, 401);

  // Sign up, keep the session cookie.
  r = await fetch('http://127.0.0.1:' + port + '/api/auth/signup', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'workflow-test@example.com', password: 'testpass123', name: 'Tester' }),
  });
  assert.equal(r.status, 201);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.indexOf('labora_session=') === 0, 'session cookie issued');
  const auth = { 'Content-Type': 'application/json', Cookie: cookie };

  // Empty at first.
  r = await fetch('http://127.0.0.1:' + port + '/api/workflow', { headers: auth });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).records, []);

  // Invalid payload is rejected, nothing saved.
  r = await fetch('http://127.0.0.1:' + port + '/api/workflow', {
    method: 'PUT', headers: auth, body: JSON.stringify({ records: 'not-an-array' }),
  });
  assert.equal(r.status, 400);
  r = await fetch('http://127.0.0.1:' + port + '/api/workflow', {
    method: 'PUT', headers: auth, body: JSON.stringify({ records: [{ labTitle: 'no id' }] }),
  });
  assert.equal(r.status, 400, 'record without a labId rejected');

  // Oversized photo data is rejected, nothing saved.
  r = await fetch('http://127.0.0.1:' + port + '/api/workflow', {
    method: 'PUT', headers: auth, body: JSON.stringify({
      records: [{ labId: 'gen-1', images: [{ id: 'img-1', dataUrl: 'data:image/jpeg;base64,' + 'a'.repeat(300000) }] }],
    }),
  });
  assert.equal(r.status, 400);

  // Round-trip: save a record with checklist, quiz, observation with
  // history, and measurements; read it back verbatim.
  const records = [{
    labId: 'gen-abc', labTitle: 'DNA extraction lab', courseId: 'course-1', manualId: 'doc-1',
    pre: { manual: true, objectives: true, quiz: true }, post: { observations: true },
    quiz: { pre: { score: 2, max: 3, date: '2026-11-28' }, post: null },
    observations: [{ id: 'obs-1', text: 'Two clear bands.', at: '2026-11-28T10:00:00.000Z', history: [{ text: 'One band?', at: '2026-11-28T09:00:00.000Z' }] }],
    images: [],
    measurements: [
      { id: 'm-1', label: 'DNA concentration', value: 72, unit: 'ng/µL', kind: 'actual', at: '2026-11-28T10:00:00.000Z', history: [] },
      { id: 'm-2', label: 'DNA concentration', value: 85, unit: 'ng/µL', kind: 'expected', at: '2026-11-28T10:00:00.000Z', history: [] },
    ],
    report: { checks: { 'aim-stated': true }, draft: 'My own words.' },
    createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z',
  }];
  r = await fetch('http://127.0.0.1:' + port + '/api/workflow', {
    method: 'PUT', headers: auth, body: JSON.stringify({ records }),
  });
  assert.equal(r.status, 200);
  assert.equal(typeof (await r.json()).updatedAt, 'number');
  r = await fetch('http://127.0.0.1:' + port + '/api/workflow', { headers: auth });
  assert.equal(r.status, 200);
  const back = await r.json();
  assert.equal(back.records.length, 1);
  assert.equal(back.records[0].labTitle, 'DNA extraction lab');
  assert.equal(back.records[0].quiz.pre.score, 2);
  assert.equal(back.records[0].observations[0].history[0].text, 'One band?');
  assert.equal(back.records[0].measurements.length, 2);
  assert.equal(back.records[0].report.draft, 'My own words.');
  // workflow.js is served as a public file.
  r = await fetch('http://127.0.0.1:' + port + '/workflow.js');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /LaboraWorkflow/);
});
