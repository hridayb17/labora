// Virtual Practical Exams + rule-based personalised assessments (jsdom)
//   node --test tests/exams.test.js
// Covers the Phase 2 part 2 contract:
//   * exam scoring incl. multiple-select partial credit, calc tolerance,
//     short-answer keyword checking, true/false
//   * timed-mode config validation (duration/count clamping, bad values)
//   * assessment generation from the sample manual is deterministic and
//     references only content present in that manual (verbatim sentences,
//     the manual's own calculation formula, or Labora registry items)
//   * recurring-misunderstanding tracking across attempts
//   * UI: config renders synchronously, guided run gives immediate
//     feedback, exam mode has no hints, timed mode shows a countdown,
//     finishing saves a report (Notebook + history) with the
//     not-accredited disclaimer and fixed completion XP (not score-based)
//   * no Lab AI surface is added
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const SAMPLE = fs.readFileSync(path.join(ROOT, 'samples', 'sample-mbg-manual.txt'), 'utf8');

function makeWindow() {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="exams"></div><div id="manual-upload"></div><div id="manual-list"></div>' +
    '<div id="manual-analysis"></div><div id="manual-lab"></div>' +
    '<div id="mol-list"></div><div id="mol-stage"></div>' +
    '<div id="gel-scan"></div><div id="r-lab"></div><div id="toolkit"></div><div id="quiz"></div>' +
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
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'registry.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'manuals.js'), 'utf8'), window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'exams.js'), 'utf8'), window);
  window.LaboraExams.render();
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
function sampleAssessment(window, opts) {
  const M = window.LaboraManuals;
  const analysis = M.extractInfo(SAMPLE, 'sample-mbg-manual.txt');
  return window.LaboraExams.generateAssessment(SAMPLE, analysis,
    Object.assign({ count: 10, difficulty: 'mixed', seed: 'sample-mbg-manual.txt', sourceName: 'Sample MBG manual' }, opts || {}));
}
function flat(s) { return String(s).replace(/\s+/g, ' '); }

test('scoring: multiple-choice, true/false and calculation tolerance', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const mc = { type: 'mc', q: 'x', options: ['a', 'b'], correct: 1 };
  assert.equal(E.scoreQuestion(mc, 1).credit, 1);
  assert.equal(E.scoreQuestion(mc, 0).credit, 0);
  const tf = { type: 'tf', q: 'x', correct: false };
  assert.equal(E.scoreQuestion(tf, false).credit, 1);
  assert.equal(E.scoreQuestion(tf, true).credit, 0);
  const calc = { type: 'calc', q: 'x', expected: 1.8, tolerance: 0.02 };
  assert.equal(E.scoreQuestion(calc, '1.79').credit, 1, 'within tolerance must pass');
  assert.equal(E.scoreQuestion(calc, '1.81').credit, 1);
  assert.equal(E.scoreQuestion(calc, '2.0').credit, 0, 'outside tolerance must fail');
  assert.equal(E.scoreQuestion(calc, 'not a number').credit, 0);
});

test('scoring: multiple-select partial credit', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const multi = { type: 'multi', q: 'x', options: ['a', 'b', 'c', 'd'], correctSet: [0, 1, 2] };
  assert.equal(E.scoreQuestion(multi, [0, 1, 2]).credit, 1, 'exact set is full credit');
  assert.equal(E.scoreQuestion(multi, [0, 1]).credit, 2 / 3, 'two of three correct is 2/3');
  assert.equal(E.scoreQuestion(multi, [0, 1, 3]).credit, 1 / 3, 'one wrong selection cancels one correct one');
  assert.equal(E.scoreQuestion(multi, [3]).credit, 0, 'only a wrong selection is 0, never negative');
  assert.equal(E.scoreQuestion(multi, []).credit, 0);
});

test('scoring: short-answer keyword checking', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const spec = { required: ['protein', '280'], optional: ['absorb'] };
  assert.equal(E.checkShortAnswer('Proteins absorb most strongly at 280 nm.', spec).credit, 1);
  assert.equal(E.checkShortAnswer('Proteins absorb light.', spec).credit, 0.5, 'one of two required keywords is half credit');
  assert.equal(E.checkShortAnswer('DNA absorbs at 260 nm.', spec).credit, 0);
  // Cross-realm arrays (vm context): compare serialised, not by prototype.
  assert.equal(JSON.stringify(E.checkShortAnswer('Proteins absorb at 280.', spec).missing), '[]');
  assert.equal(JSON.stringify(E.checkShortAnswer('Nothing relevant.', spec).missing), JSON.stringify(['protein', '280']));
  // scoreAttempt aggregates by topic/type/instrument and calculation stats.
  const qs = [
    { id: 'a', type: 'mc', topic: 'calculations', concept: 'A260/A280 ratio', instrument: 'spectro', q: 'q1', options: ['x', 'y'], correct: 0, explanation: '' },
    { id: 'b', type: 'calc', topic: 'calculations', concept: 'DNA concentration', instrument: 'spectro', q: 'q2', expected: 30, tolerance: 0.5, explanation: '' },
    { id: 'c', type: 'practical', topic: 'measurement', concept: 'Spectrophotometry', instrument: 'spectro', q: 'q3', explanation: '' },
  ];
  const res = E.scoreAttempt(qs, [0, '30', { done: true }]);
  assert.equal(res.score, 2);
  assert.equal(res.max, 2, 'practical tasks are not scored');
  assert.equal(res.pct, 100);
  assert.equal(res.calc.correct, 1);
  assert.equal(res.calc.total, 1);
  assert.equal(res.practical.done, 1);
  assert.equal(res.byInstrument.spectro.pct, 100);
});

test('config: timed-mode validation clamps and rejects bad values', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  let v = E.validateExamConfig({ mode: 'timed', durationMinutes: 3, count: 99, difficulty: 'mixed' });
  assert.equal(v.valid, true);
  assert.equal(v.config.durationMinutes, 5, 'duration below 5 clamps to 5');
  assert.equal(v.config.count, 30, 'count above 30 clamps to 30');
  v = E.validateExamConfig({ mode: 'timed', durationMinutes: 999 });
  assert.equal(v.config.durationMinutes, 120, 'duration above 120 clamps to 120');
  v = E.validateExamConfig({ mode: 'nope', difficulty: 'impossible' });
  assert.equal(v.valid, false);
  assert.ok(v.errors.length >= 2);
  assert.equal(v.config.mode, 'guided', 'bad mode falls back to guided');
  assert.equal(v.config.difficulty, 'mixed');
  v = E.validateExamConfig({ mode: 'exam', count: 1, topics: ['nope'], types: ['nope'] });
  assert.equal(v.config.count, 3, 'count below 3 clamps to 3');
  assert.deepEqual(v.config.topics, E.TOPICS.map((t) => t.id), 'unknown topics fall back to all topics');
  assert.equal(E.completionXP('exam'), 10, 'Practical Exam is fixed +10 XP');
  assert.equal(E.completionXP('timed'), 10);
  assert.equal(E.completionXP('guided'), 5);
  assert.equal(E.completionXP('independent'), 5);
});

test('generation: sample manual is deterministic and references only manual content', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const a1 = sampleAssessment(window);
  const a2 = sampleAssessment(window);
  assert.equal(JSON.stringify(a1), JSON.stringify(a2), 'same manual + same settings must give the same assessment');
  assert.equal(a1.questions.length, 10);
  assert.equal(a1.label, E.PRACTICE_LABEL);
  assert.ok(a1.manualQuestionCount >= 5, 'most questions should come from the manual, got ' + a1.manualQuestionCount + ' manual / ' + a1.bankQuestionCount + ' bank');
  assert.ok(a1.questions.some((qq) => qq.type === 'calc'), 'sample manual must yield a calculation question');
  assert.ok(a1.questions.some((qq) => qq.topic === 'safety'), 'sample manual must yield a safety question');
  const topics = new Set(a1.questions.map((qq) => qq.topic));
  const types = new Set(a1.questions.map((qq) => qq.type));
  for (const t of topics) assert.ok(E.TOPICS.some((x) => x.id === t), 'unknown topic: ' + t);
  for (const t of types) assert.ok(E.TYPES.some((x) => x.id === t), 'unknown type: ' + t);
  // Nothing in the questions may claim to be a real exam question.
  for (const qq of a1.questions) {
    assert.doesNotMatch(qq.q, /real exam|actual exam|upcoming exam/i, 'question must not claim to be a real exam: ' + qq.q);
    (qq.options || []).forEach((o) => assert.doesNotMatch(o, /real exam|actual exam/i));
  }
  for (const qq of a1.questions) {
    if (qq.origin !== 'manual') continue;
    // Verbatim manual sentences must appear in the manual (whitespace-normalised).
    if (qq.sourceSentence) {
      assert.ok(flat(SAMPLE).includes(flat(qq.sourceSentence)), 'manual-derived question cites a sentence not in the manual: ' + qq.sourceSentence);
    }
    // Calculation questions must use the manual's own formula text.
    if (qq.type === 'calc') {
      assert.ok(qq.formulaSource, 'manual calculation question needs its formula source');
      assert.ok(flat(SAMPLE).includes(flat(qq.formulaSource)), 'calculation formula not in the manual: ' + qq.formulaSource);
    }
    // Equipment questions must name an instrument the manual actually lists.
    if (qq.topic === 'equipment' || qq.topic === 'selection') {
      assert.ok(qq.sourceRef && qq.sourceRef.startsWith('Line '), 'equipment question needs a manual line ref');
    }
  }
  // A different seed gives a different (but still valid) selection.
  const a3 = sampleAssessment(window, { seed: 'a-different-manual' });
  assert.notEqual(JSON.stringify(a3.questions), JSON.stringify(a1.questions));
  // Filtering honours topics and difficulty.
  const a4 = sampleAssessment(window, { count: 5, topics: ['calculations'], difficulty: 'hard' });
  assert.ok(a4.questions.length >= 1);
  assert.ok(a4.questions.every((qq) => qq.topic === 'calculations'));
});

test('generation: full manual pool covers every question type and topic', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const M = window.LaboraManuals;
  const analysis = M.extractInfo(SAMPLE, 'sample-mbg-manual.txt');
  const pool = E.buildManualPool(SAMPLE, analysis);
  assert.ok(pool.length >= 30, 'sample manual pool should have >=30 questions, got ' + pool.length);
  const poolTypes = new Set(pool.map((qq) => qq.type));
  for (const t of ['mc', 'tf', 'calc', 'short', 'diagram', 'graph', 'molview', 'practical', 'reasoning']) {
    assert.ok(poolTypes.has(t), 'manual pool must include type: ' + t);
  }
  const poolTopics = new Set(pool.map((qq) => qq.topic));
  for (const t of ['equipment', 'selection', 'measurement', 'calculations', 'concepts', 'graphs', 'controls', 'mistakes', 'results', 'safety']) {
    assert.ok(poolTopics.has(t), 'manual pool must include topic: ' + t);
  }
  // Every verbatim manual sentence in the pool must be in the manual.
  for (const qq of pool) {
    if (qq.sourceSentence) {
      assert.ok(flat(SAMPLE).includes(flat(qq.sourceSentence)), 'pool question cites a sentence not in the manual: ' + qq.sourceSentence);
    }
    if (qq.type === 'calc') {
      assert.ok(flat(SAMPLE).includes(flat(qq.formulaSource)), 'pool calculation formula not in the manual');
    }
  }
  // Equipment identification must not name the answer in the question stem.
  // (Diagram questions share the equipment topic but label options A–D,
  // which legitimately appear in the stem, so only check MC questions.)
  for (const qq of pool.filter((x) => x.topic === 'equipment' && x.type === 'mc')) {
    assert.ok(!qq.q.includes(qq.options[qq.correct]), 'equipment question gives away its answer: ' + qq.q);
    assert.ok(qq.options.length >= 3);
  }
});

test('generation: bank-only assessment is labelled practice, never a real exam', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const a = E.generateBankAssessment({ count: 5, seed: 'general-bank' });
  assert.equal(a.questions.length, 5);
  assert.equal(a.label, E.BANK_LABEL);
  assert.match(a.label, /not a real exam/);
  const b = E.generateBankAssessment({ count: 5, seed: 'general-bank' });
  assert.equal(JSON.stringify(a), JSON.stringify(b), 'bank generation must be deterministic for the same seed');
  assert.ok(a.questions.every((qq) => qq.origin === 'bank'));
});

test('misunderstandings: recurring detection tracks wrong answers by concept', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const attempt = (concept, correct) => ({
    perQuestion: [{ concept, correct, scored: true }],
  });
  let r = E.updateMisunderstandings({}, attempt('A260/A280 ratio', false));
  assert.equal(r.recurring.length, 0, 'one wrong answer is not recurring yet');
  r = E.updateMisunderstandings(r.updated, attempt('A260/A280 ratio', false));
  assert.equal(r.recurring.length, 1, 'two wrong answers on one concept is recurring');
  assert.equal(r.recurring[0].concept, 'A260/A280 ratio');
  assert.equal(r.recurring[0].wrong, 2);
  // A concept answered right half the time is not recurring.
  let s = E.updateMisunderstandings({}, attempt('Gel electrophoresis', false));
  s = E.updateMisunderstandings(s.updated, attempt('Gel electrophoresis', true));
  s = E.updateMisunderstandings(s.updated, attempt('Gel electrophoresis', true));
  assert.equal(s.recurring.length, 0, '1 wrong in 3 attempts (33%) is not recurring');
  assert.ok(E.recommendationFor('A260/A280 ratio').links.some((l) => l.kind === 'calc'));
  assert.ok(E.recommendationFor('Gel electrophoresis').links.some((l) => l.kind === 'mol'));
});

test('UI: config renders synchronously with disclaimer and all four modes', () => {
  const window = makeWindow();
  const host = q(window, '#exams');
  assert.ok(host.innerHTML.trim().length > 0, '#exams must be filled synchronously after render()');
  assert.match(host.textContent, /not.*real exam questions/i);
  assert.match(host.textContent, /NOT accredited certification/);
  for (const label of ['Guided Practice', 'Independent Practice', 'Practical Exam', 'Timed Challenge']) {
    assert.ok(host.textContent.includes(label), 'missing mode: ' + label);
  }
  assert.ok(q(window, '#exam-start'), 'Start button missing');
  assert.equal(qa(window, '.exam-topic:checked').length, 10, 'all 10 topics checked by default');
  assert.doesNotMatch(host.textContent, /AI chat|ask.*AI|openai/i, 'no AI surface in the exams UI');
});

test('UI: guided run gives immediate feedback; exam mode has no hints', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  // Hand-built two-question assessment (known types, no seed dependence).
  const mc = (id, correct) => ({
    id, type: 'mc', topic: 'concepts', difficulty: 'easy', instrument: null, concept: 'Test',
    q: 'Test question ' + id + '?', options: ['first', 'second', 'third'], correct,
    explanation: 'Test explanation.', source: 'Test bank.',
  });
  const a = { title: 'Test assessment', label: E.BANK_LABEL, sourceDoc: 'Test bank', seed: 'test',
    config: { mode: 'guided', count: 2, difficulty: 'mixed', durationMinutes: 30 }, questions: [mc('t1', 1), mc('t2', 0)],
    manualQuestionCount: 0, bankQuestionCount: 2 };
  // Guided run: answer Q1 correctly, feedback appears.
  E.startRun(a, 'guided');
  assert.match(q(window, '#exam-runner').textContent, /Guided Practice/);
  assert.ok(q(window, '#exam-hint'), 'guided mode must offer a hint button');
  qa(window, '#exam-answer button')[1].click();
  assert.match(q(window, '#exam-feedback').textContent, /Correct/);
  assert.ok(q(window, '#exam-next').disabled === false, 'Next must enable after answering');
  // Exam mode: no hint button, no immediate feedback.
  E.startRun(a, 'exam');
  assert.equal(q(window, '#exam-hint'), null, 'exam mode must have no hints');
  qa(window, '#exam-answer button')[1].click();
  assert.equal(q(window, '#exam-feedback').textContent.trim(), '', 'exam mode must defer feedback to the end');
  E.stopTimer();
});

test('UI: timed mode shows a countdown; finishing saves a report with fixed XP', () => {
  const window = makeWindow();
  const E = window.LaboraExams;
  const mc = (id, correct) => ({
    id, type: 'mc', topic: 'concepts', difficulty: 'easy', instrument: null, concept: 'Test',
    q: 'Test question ' + id + '?', options: ['first', 'second', 'third'], correct,
    explanation: 'Test explanation.', source: 'Test bank.',
  });
  const a = { title: 'Test assessment', label: E.BANK_LABEL, sourceDoc: 'Test bank', seed: 'test',
    config: { mode: 'timed', count: 2, difficulty: 'mixed', durationMinutes: 30 }, questions: [mc('t1', 1), mc('t2', 0)],
    manualQuestionCount: 0, bankQuestionCount: 2 };
  try {
    E.startRun(a, 'timed');
    assert.match(q(window, '#exam-timer').textContent, /Time left: 30:00/);
    assert.equal(q(window, '#exam-hint'), null, 'timed mode must have no hints');
    const xpBefore = window.Labora.state.xp;
    // Answer Q1 wrong and Q2 right, then finish: score 1/2, XP is fixed +10.
    qa(window, '#exam-answer button')[0].click();
    click(window, '#exam-next');
    qa(window, '#exam-answer button')[0].click();
    click(window, '#exam-next');
    const report = q(window, '#exam-runner').textContent;
    assert.match(report, /performance report/);
    assert.match(report, /You scored 1 \/ 2 \(50%\)/);
    assert.match(report, /NOT accredited certification/);
    assert.match(report, /Question by question/);
    assert.match(report, /Instrument-specific progress/);
    assert.match(report, /Calculation performance/);
    assert.match(report, /Recommended practice activities/);
    assert.equal(window.Labora.state.xp - xpBefore, 10, 'timed completion XP is fixed +10, not score-based');
    assert.ok(window.Labora.state.notes.some((n) => /Timed Challenge report/.test(n.title)), 'report must be saved to the Notebook');
    assert.equal(window.Labora.state.progress.examHistory.length, 1, 'result must be saved to progress.examHistory');
    assert.equal(window.Labora.state.progress.examHistory[0].pct, 50);
    // Retry-missed-questions starts a guided retry of just the wrong one.
    assert.ok(q(window, '#exam-retry-wrong'), 'retry button missing');
    assert.equal(q(window, '#exam-retry-wrong').disabled, false, 'retry button must be enabled when questions were missed');
    click(window, '#exam-retry-wrong');
    assert.match(q(window, '#exam-runner').textContent, /retry missed questions/);
    assert.match(q(window, '#exam-runner').textContent, /Question 1 of 1/);
    qa(window, '#exam-answer button')[1].click();
    click(window, '#exam-next');
    assert.match(q(window, '#exam-runner').textContent, /You scored 1 \/ 1 \(100%\)/);
    // A second timed completion the same day earns no more XP (no farming).
    // (Total so far is 15: +10 timed + 5 for the guided retry, a different mode.)
    const c = { title: 'Test assessment', label: E.BANK_LABEL, sourceDoc: 'Test bank', seed: 'test',
      config: { mode: 'timed', count: 1, difficulty: 'mixed', durationMinutes: 30 }, questions: [mc('t1', 1)],
      manualQuestionCount: 0, bankQuestionCount: 1 };
    const xpBeforeSecond = window.Labora.state.xp;
    E.startRun(c, 'timed');
    qa(window, '#exam-answer button')[1].click();
    click(window, '#exam-next');
    assert.equal(window.Labora.state.xp, xpBeforeSecond, 'second timed completion the same day earns no extra XP');
    assert.equal(window.Labora.state.xp - xpBefore, 15, 'only the first timed (+10) and the guided retry (+5) earned XP');
    assert.match(q(window, '#exam-retry-wrong').textContent, /Nothing to retry/);
  } finally {
    E.stopTimer();
  }
});

test('UI: generated-lab exam entry point opens Learn with the manual selected', async () => {
  const window = makeWindow();
  const { document } = window;
  const M = window.LaboraManuals;
  M.render();
  document.querySelector('.manual-paste').value = SAMPLE;
  document.querySelector('.manual-paste-btn').click();
  await new Promise((r) => setTimeout(r, 50));
  document.querySelector('[data-analyse]').click();
  await new Promise((r) => setTimeout(r, 50));
  document.querySelector('#m-generate').click();
  await new Promise((r) => setTimeout(r, 50));
  const examBtn = document.querySelector('#m-exam');
  assert.ok(examBtn, '"Take a practical exam on this lab" button missing from the generated lab page');
  examBtn.click();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(window.__lastSection, 'learn', 'exam entry must land on Learn');
  const src = document.querySelector('#exam-source');
  assert.ok(src, 'exam source select missing after opening from a lab');
  assert.equal(src.value, 'manual', 'generated lab must be the selected source');
  assert.match(q(window, '#exams').textContent, /Practice assessment/);
});
