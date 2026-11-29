// Personalised dashboard (jsdom) — run with:
//   node --test tests/dashboard.test.js
// Covers the Phase 3 part 1 contract:
//   * next-lab prep card with one-click entry into that lab's manual,
//     virtual lab / workflow and pre-lab quiz
//   * revision priorities derive ONLY from the student's own recorded
//     wrong answers (examMisunderstandings + missedConcepts) and weak
//     topics (<60% from recorded byTopic breakdowns) — nothing
//     invented, nothing from unattempted concepts
//   * recent work (notebook entries, calculations/results, assessments)
//   * recommended next activity derived from real state (unattempted
//     pre-lab quiz, unfinished prep, top revision priority, next
//     guided experiment without a saved result)
//   * honest empty states when there is no data
//   * no Lab AI surface is added
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function futureDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function makeWindow(stateOverrides, stubs) {
  stubs = stubs || {};
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="toast"></div><div id="xp-badge"></div>' +
    '<section id="sec-home" class="page active"><div id="next-up"></div>' +
    '<div id="home-dashboard" class="dashboard"></div>' +
    '<div id="home-sessions"></div></section>' +
    '<section id="sec-work" class="page"><div id="calendar"></div><div id="notebook"></div></section>' +
    '<section id="sec-manuals" class="page"></section>' +
    '<section id="sec-workflow" class="page"></section>' +
    '</body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.LaboraAuth = { user: null };
  window.LaboraExams = {
    recommendationFor(concept) {
      const map = {
        'A260/A280 ratio': { text: 'x', links: [{ kind: 'instrument', id: 'spectro', label: 'Open the Spectrophotometer →' }] },
        PCR: { text: 'x', links: [{ kind: 'mol', id: 'pcr', label: 'Watch the PCR animation →' }] },
      };
      return map[concept] || { text: 'x', links: [{ kind: 'manuals', id: '', label: 'Open Manual-to-Lab →' }] };
    },
  };
  window.LaboraWorkflow = stubs.workflow || {
    prepareNext() { return stubs.prep || null; },
    progressFor() { return null; },
    list() { return []; },
    openForLab(ref) { window.__openedLab = ref; return true; },
  };
  window.LaboraCourses = stubs.courses || {
    list() { return []; }, get() { return null; }, displayName(c) { return c.name; },
    courseOptionsHtml() { return '<option value="">— No course —</option>'; },
    openCourse(id) { window.__openedCourse = id; return true; },
  };
  window.LaboraInstruments = { open(id) { window.__openedInstrument = id; } };
  window.LaboraAnalyze = { openMol(id) { window.__openedMol = id; } };
  window.LaboraExperiments = { open(id) { window.__openedExp = id; } };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8'), window);
  const st = window.Labora.state;
  st.notes = [];
  st.events = [];
  st.progress = {};
  st.profile = {};
  Object.assign(st, stateOverrides || {});
  if (stateOverrides && stateOverrides.progress) st.progress = stateOverrides.progress;
  window.Labora.show('home');
  return window;
}

function dashText(window) {
  return window.document.getElementById('home-dashboard').textContent;
}
function q(window, sel) { return window.document.querySelector(sel); }
function qa(window, sel) { return Array.prototype.slice.call(window.document.querySelectorAll(sel)); }

test('empty state: honest empty states, no invented statistics', function () {
  const window = makeWindow();
  const text = dashText(window);
  assert.ok(text.includes('No assessments yet — try a practice exam'), 'revision empty state');
  assert.ok(text.includes('No upcoming lab session'), 'prep empty state');
  assert.ok(text.includes('No notebook entries yet'), 'recent work empty state');
  assert.ok(text.includes('No calculations saved yet'), 'calculations empty state');
  assert.ok(text.includes('No assessments yet — try a practice exam'), 'assessments empty state');
  assert.ok(!/wrong 0|0% wrong|Titration — wrong/i.test(text), 'no invented wrong-answer stats');
  // Recommended next activity for a brand-new student is concrete.
  assert.ok(text.includes('Play Titration') || text.includes('Quantitative PCR'), 'recommended next activity present');
  assert.ok(!window.document.body.textContent.includes('Lab AI'), 'no Lab AI surface on the dashboard');
});

test('revision priorities derive only from recorded wrong answers', function () {
  const window = makeWindow({
    progress: {
      examMisunderstandings: {
        'A260/A280 ratio': { wrong: 3, total: 4 },
        PCR: { wrong: 1, total: 5 },
      },
      examHistory: [
        { date: '2026-11-28T10:00:00Z', mode: 'guided', title: 'Practice assessment', score: 4, max: 10, pct: 40,
          byTopic: { calculations: { correct: 1, total: 5, pct: 20 }, concepts: { correct: 3, total: 5, pct: 60 } },
          missedConcepts: ['A260/A280 ratio', 'PCR'] },
      ],
    },
  });
  const D = window.LaboraDashboard;
  const pri = D.computeRevisionPriorities(window.Labora.state);
  assert.ok(pri.length >= 1, 'priorities derived from recorded data');
  assert.equal(pri[0].name, 'A260/A280 ratio', 'most-wrong concept first');
  assert.ok(pri[0].detail.includes('wrong 3 of 4'), 'counts come from the recorded tally');
  assert.ok(!pri.some(function (p) { return p.name === 'Titration'; }), 'never-attempted concept never appears');
  const text = dashText(window);
  assert.ok(text.includes('A260/A280 ratio'), 'priority shown on the dashboard');
  assert.ok(text.includes('wrong 3 of 4'));
  // Weak topic: Calculations 1/5 = 20% < 60% appears; Concepts 60% does not.
  assert.ok(pri.some(function (p) { return p.kind === 'topic' && p.name === 'Calculations'; }), 'weak topic derived from byTopic');
  assert.ok(!pri.some(function (p) { return p.kind === 'topic' && p.name === 'Concepts'; }), 'topic at 60% is not weak');
  // Priority link opens the linked instrument.
  const btn = q(window, '[data-dash-pri="0"]');
  assert.ok(btn, 'priority link button renders');
  btn.click();
  assert.equal(window.__openedInstrument, 'spectro', 'priority link opens the spectrophotometer');
});

test('weak topics aggregate across attempts; old entries without byTopic are skipped, not guessed', function () {
  const window = makeWindow();
  const D = window.LaboraDashboard;
  const weak = D.aggregateWeakTopics([
    { byTopic: { calculations: { correct: 1, total: 5 }, concepts: { correct: 4, total: 5 } } },
    { byTopic: { calculations: { correct: 2, total: 5 }, concepts: { correct: 5, total: 5 } } },
    { score: 8, max: 10, pct: 80 }, // legacy entry: no byTopic, skipped
  ]);
  assert.equal(weak.length, 1, 'only Calculations is weak');
  assert.equal(weak[0].topic, 'calculations');
  assert.equal(weak[0].correct, 3);
  assert.equal(weak[0].total, 10);
  assert.equal(weak[0].pct, 30);
  assert.equal(D.computeRevisionPriorities({ progress: {} }).length, 0, 'no data means no priorities');
});

test('missedConcepts fallback when no misunderstanding tally exists yet', function () {
  const window = makeWindow({
    progress: {
      examHistory: [
        { date: '2026-11-28T10:00:00Z', title: 'Practice assessment', score: 5, max: 10, pct: 50, missedConcepts: ['Gel electrophoresis', 'Gel electrophoresis', 'PCR'] },
      ],
    },
  });
  const pri = window.LaboraDashboard.computeRevisionPriorities(window.Labora.state);
  assert.equal(pri[0].name, 'Gel electrophoresis', 'most-missed concept first from history');
  assert.equal(pri[0].detail, 'wrong 2 of 2 attempts (100% wrong)');
});

test('next-lab prep card links into manual, virtual lab and pre-lab quiz', function () {
  const session = {
    kind: 'session', id: 's1', title: 'MBG*3350 lab — qPCR', date: futureDate(2), time: '14:00',
    courseId: 'c-mbg', courseName: 'MBG*3350', manualId: 'doc-1', labId: 'gen-abc', labTitle: 'qPCR lab',
  };
  const window = makeWindow({}, {
    prep: { session: session, recommendations: { hasSpec: false }, progress: { preDone: 2, preTotal: 8, postDone: 0, postTotal: 9, prePct: 25, postPct: 0 }, quizPreDone: false },
  });
  const text = dashText(window);
  assert.ok(text.includes('MBG*3350 lab — qPCR'), 'prep card shows the next session');
  assert.ok(text.includes('Pre-lab: 2/8'), 'prep progress from real workflow state');
  const manualBtn = q(window, '[data-dash-prep="manual"]');
  assert.ok(manualBtn, 'manual button renders');
  manualBtn.click();
  assert.ok(q(window, '#sec-manuals').classList.contains('active'), 'manual button opens Manual-to-Lab');
  const labBtn = q(window, '[data-dash-prep="lab"]');
  assert.ok(labBtn, 'virtual lab button renders');
  labBtn.click();
  assert.equal(window.__openedLab.labId, 'gen-abc', 'virtual lab button opens the workflow for that lab');
  // Recommended next activity is the unattempted pre-lab quiz.
  assert.ok(text.includes('pre-lab quiz'), 'recommended next activity names the unattempted quiz');
});

test('recommended next: unfinished prep, then revision, then next experiment', function () {
  // Unfinished pre-lab prep (quiz done, steps remaining).
  const session = { kind: 'session', id: 's1', title: 'Lab — DNA extraction', date: futureDate(1), time: '', courseId: '', courseName: '', manualId: '', labId: 'gen-1', labTitle: 'DNA extraction lab' };
  let window = makeWindow({}, {
    prep: { session: session, recommendations: {}, progress: { preDone: 3, preTotal: 8, postDone: 0, postTotal: 9, prePct: 38, postPct: 0 }, quizPreDone: true },
  });
  assert.ok(dashText(window).includes('Finish pre-lab prep for Lab — DNA extraction — 3 of 8 steps done.'));
  // No prep, but a revision priority: revise that.
  window = makeWindow({
    progress: {
      examMisunderstandings: { PCR: { wrong: 2, total: 3 } },
      examHistory: [{ date: '2026-11-28T10:00:00Z', title: 'Practice assessment', score: 5, max: 10, pct: 50, missedConcepts: ['PCR'] }],
    },
  });
  assert.ok(dashText(window).includes('Revise PCR'));
  // No prep, no priorities, one experiment done: next experiment named.
  window = makeWindow({
    notes: [{ title: '1. Quantitative PCR (qPCR) — result', body: 'done', date: '2026-11-27T10:00:00Z' }],
  });
  assert.ok(dashText(window).includes('2. DNA Purity — A260/A280'), 'next experiment without a saved result is recommended');
});

test('recent work shows notebook entries, calculations and assessments from real state', function () {
  const window = makeWindow({
    notes: [
      { title: 'Gel Scan — 2026-11-28', body: 'Bands at 500 bp.', date: '2026-11-28T09:00:00Z', createdAt: '2026-11-28T09:00:00Z', updatedAt: '2026-11-28T09:00:00Z' },
      { title: 'qPCR run', body: 'Ct 24.1', date: '2026-11-27T09:00:00Z', createdAt: '2026-11-27T09:00:00Z', updatedAt: '2026-11-27T09:00:00Z' },
    ],
    progress: {
      examHistory: [{ date: '2026-11-28T10:00:00Z', title: 'Practice assessment', score: 7, max: 10, pct: 70 }],
    },
  });
  const text = dashText(window);
  assert.ok(text.includes('Gel Scan — 2026-11-28'), 'recent notebook entry shown');
  assert.ok(text.includes('7 / 10 (70%)'), 'recent assessment shown with its real score');
  assert.ok(text.includes('Assessments completed: 1'), 'progress counts real assessments');
});
