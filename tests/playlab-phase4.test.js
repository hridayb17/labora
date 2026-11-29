// Play Lab Phase 4 part 6 tests (jsdom) — run with:
//   node --test tests/playlab-phase4.test.js
// Covers the five new games (Play Lab 10 -> 15):
//   * Equipment Identification: timed rounds, wrong-pick penalty,
//     drag-to-answer path, timeout, catalogue/count consistency
//   * Measurement Accuracy: pipette / balance / pH tasks, happy path
//     (100) and wrong paths, scoring maths
//   * Microscopy Identification: specimen + objective reasoning,
//     happy path and one wrong answer
//   * Gel Interpretation Puzzle: band positions from the shared gel
//     migration model, all three questions, wrong-path scoring
//   * Troubleshooting Mystery: all three cases, wrong-cause scoring
//   * Beginner/Experienced hint behaviour, XP + Notebook save,
//     clean load from the real index.html (no version bump)
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

// Every window made here is left on the game's "Back to games" button
// after each test, so a game timer (Equipment Identification's round
// clock) can never keep the process alive after a failure.
const liveWindows = [];
afterEach(() => {
  liveWindows.forEach((w) => {
    try {
      const doc = w.document;
      const bs = Array.prototype.slice.call(doc.querySelectorAll('button'))
        .filter((b) => b.textContent.includes('Back to games'));
      if (bs.length) bs[bs.length - 1].click();
    } catch (_) { /* already torn down */ }
  });
  liveWindows.length = 0;
});

function makeWindow(mode) {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="game-list"></div><div id="game-stage"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: mode || 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() {}, toast(msg) { (window.__toasts = window.__toasts || []).push(msg); },
    addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show() {}, makeDraggable() {}, dropZone() {},
  };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'playlab.js'), 'utf8'), window);
  liveWindows.push(window);
  return window;
}

function dbg(window) { return window.LaboraPlay._debug(); }
function models(window) { return window.LaboraPlay._models; }
function lastEl(doc, sel) {
  const els = doc.querySelectorAll(sel);
  assert.ok(els.length, 'missing element: ' + sel);
  return els[els.length - 1];
}
function clickButton(doc, text) {
  const bs = Array.prototype.slice.call(doc.querySelectorAll('button'))
    .filter((b) => b.textContent.includes(text));
  assert.ok(bs.length, 'missing button: ' + text);
  bs[bs.length - 1].click();
}
function clickChoose(doc, id) { lastEl(doc, '[data-opt="' + id + '"]').click(); }
function scoreText(doc) {
  const el = doc.querySelector('.pl-score');
  assert.ok(el, 'no .pl-score element');
  return el.textContent;
}
// Feedback text of the nth .pl-panel in the microscopy game:
// [0] specimen view, [1] specimen question, [2] objective question.
// (The objective panel is appended as soon as Q1 is answered, so the
// last .pl-choice-fb in the document is Q2's empty one, not Q1's.)
function microFb(doc, index) {
  const panels = doc.querySelectorAll('.micro-round .pl-panel');
  assert.ok(panels[index], 'missing micro panel ' + index);
  const fb = panels[index].querySelector('.pl-choice-fb');
  assert.ok(fb, 'missing feedback in micro panel ' + index);
  return fb.textContent;
}
function backToGames(doc) {
  const bs = Array.prototype.slice.call(doc.querySelectorAll('button'))
    .filter((b) => b.textContent.includes('Back to games'));
  if (bs.length) bs[bs.length - 1].click();
}
function slug(name) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-'); }

/* ================= Catalogue & counts ================= */

test('catalogue: 15 games, five new ones with amber cards, counts consistent everywhere', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.render();
  const cards = document.querySelectorAll('#game-list .game-card');
  assert.equal(cards.length, 15, 'Play Lab must list 15 games');
  assert.equal(document.querySelectorAll('#game-list .game-new').length, 5, 'five new games must carry the amber game-new class');
  for (const title of ['Equipment Identification', 'Measurement Accuracy', 'Microscopy Identification', 'Gel Interpretation Puzzle', 'Troubleshooting Mystery']) {
    assert.ok(Array.prototype.some.call(cards, (c) => c.textContent.includes(title)), title + ' must be listed');
  }
  assert.equal(document.querySelectorAll('#game-list .game-play-btn').length, 15, 'every game needs a Play button');
  assert.match(document.querySelector('#game-stage').textContent, /Pick a game/, 'stage placeholder must show');
  // Counts stated consistently across the repo (and nowhere still says 10).
  assert.match(fs.readFileSync(path.join(ROOT, 'playlab.js'), 'utf8'), /15 drag-and-drop bench games/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'playlab.js'), 'utf8'), /10 drag-and-drop/);
  assert.match(fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8'), /15 drag-and-drop bench games/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8'), /10 drag-and-drop bench games/);
  assert.match(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'), /Play Lab: 15 drag-and-drop games/);
});

/* ================= Shared scoring maths ================= */

test('models: gel migration, pipette ranges, balance net, pH electrode, scoring bands', () => {
  const window = makeWindow();
  const M = models(window);
  // Same migration model as the Gel game: 95 − 38·log10(bp/100).
  assert.equal(M.gelMig(100), 95);
  assert.equal(M.gelMig(250), 80);
  assert.equal(M.gelMig(500), 68);
  assert.equal(M.gelMig(1000), 57);
  assert.equal(M.gelMig(2000), 46);
  assert.equal(M.gelMig(3000), 39);
  assert.ok(M.gelMig(100) > M.gelMig(1000), 'smaller fragments run further');
  // Pipette ranges, as in the Micropipette instrument.
  // (Cross-realm objects: compare serialised, not by prototype.)
  assert.equal(JSON.stringify(M.PIPETTE_RANGES), JSON.stringify({ P20: [2, 20], P200: [20, 200], P1000: [100, 1000] }));
  assert.equal(M.pipetteInRange('P200', 150), true);
  assert.equal(M.pipetteInRange('P200', 750), false);
  assert.equal(M.pipetteInRange('P1000', 750), true);
  assert.equal(M.pipetteInRange('P20', 150), false);
  // Balance net, readability 0.0001 g.
  assert.equal(M.balanceNet(14.8456, 12.3456), 2.5);
  assert.equal(M.balanceNet(12.3456, 0), 12.3456);
  // pH electrode: offset +8 mV, true slope 57.5 mV/pH at 25 C.
  assert.equal(M.phVoltage(7), 8);
  assert.equal(M.phVoltage(4), 180.5);
  assert.equal(M.phVoltage(2.4), 272.5);
  // Two-point calibration (pH 7 + pH 4) recovers vinegar exactly.
  const two = M.phReadTwoPoint({ ph: 7, mv: 8 }, { ph: 4, mv: 180.5 }, 272.5);
  assert.ok(Math.abs(two - 2.4) < 1e-9, 'two-point reading should be 2.40, got ' + two);
  // One-point calibration (pH 7 only, ideal slope assumed) reads ~2.53.
  const one = M.phReadSingle({ ph: 7, mv: 8 }, 272.5);
  assert.ok(Math.abs(one - 2.5294) < 0.001, 'one-point reading should be ~2.53, got ' + one);
  // Scoring bands.
  assert.equal(M.scoreRelErr(0), 100);
  assert.equal(M.scoreRelErr(0.04), 90);
  assert.equal(M.scoreRelErr(0.1), 75);
  assert.equal(M.scoreRelErr(0.2), 50);
  assert.equal(M.scoreRelErr(0.9), 25);
  assert.equal(M.scoreAbsErr(0, [[0.001, 100], [0.05, 90], [Infinity, 25]]), 100);
  assert.equal(M.scoreAbsErr(0.04, [[0.001, 100], [0.05, 90], [Infinity, 25]]), 90);
  assert.equal(M.scoreAbsErr(9, [[0.001, 100], [0.05, 90], [Infinity, 25]]), 25);
});

/* ================= Equipment Identification ================= */

function equipRound(window) {
  const d = dbg(window).equipId;
  return d.ROUNDS[d.s.round];
}

test('equipment ID: happy path, all five rounds first try, score 100, +15 XP, Notebook save', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('equip-id');
  const d = dbg(window).equipId;
  assert.ok(document.querySelector('.pl-readout').textContent.includes('Round 1 of 5'), 'timer readout must show the round');
  assert.ok(document.querySelector('.pl-readout').textContent.includes('Time left: 30 s'), '30 s per round');
  assert.ok(document.querySelector('.pl-panel').textContent.includes('cell biology'), 'round 1 clue must show');
  for (let r = 0; r < 5; r++) {
    const round = equipRound(window);
    clickChoose(document, slug(round.name));
    const fb = lastEl(document, '.pl-choice-fb').textContent;
    assert.ok(fb.includes('Correct'), 'round ' + (r + 1) + ' correct pick must say so, got: ' + fb);
    assert.equal(d.s.score, (r + 1) * 20, 'round ' + (r + 1) + ' must add 20 points');
    if (r < 4) clickButton(document, 'Next round →');
    else clickButton(document, 'See results →');
  }
  assert.match(scoreText(document), /Score: 100 \/ 100/);
  assert.equal(window.Labora.state.xp, 15, 'completing a game earns 15 XP');
  const notesBefore = window.Labora.state.notes.length;
  clickButton(document, 'Save result to Notebook');
  assert.equal(window.Labora.state.notes.length, notesBefore + 1);
  assert.ok(window.Labora.state.notes[0].title.includes('Equipment Identification'));
});

test('equipment ID: drag-to-answer via the zone handler, wrong pick costs 5, retry works', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('equip-id');
  const d = dbg(window).equipId;
  // Drag path: drop the correct option on the answer zone.
  const zone = document.querySelector('.equip-round .pl-zone');
  assert.ok(zone && zone._handler, 'answer zone must have a drop handler');
  const correct = d.options.filter((o) => o.name === equipRound(window).name)[0];
  zone._handler({ kind: 'choice', opt: correct }, zone);
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('Correct'), 'dropping the right chip must score');
  assert.equal(d.s.score, 20);
  clickButton(document, 'Next round →');
  // Wrong path: pick a wrong instrument, then the right one.
  const round2 = equipRound(window);
  const wrong = d.options.filter((o) => o.name !== round2.name)[0];
  clickChoose(document, slug(wrong.name));
  const fb = lastEl(document, '.pl-choice-fb').textContent;
  assert.ok(fb.includes('Not the ' + wrong.name), 'wrong pick must be called out, got: ' + fb);
  assert.ok(fb.includes('5 left') || fb.includes('15 left'), 'wrong pick must show the reduced round value');
  assert.equal(d.s.score, 20, 'a wrong pick must not add points');
  clickChoose(document, slug(round2.name));
  assert.equal(d.s.score, 35, 'round 2 after one wrong pick is worth 15 points');
  // Finish the rest correctly: 35 + 20*3 = 95.
  clickButton(document, 'Next round →');
  for (let r = 2; r < 5; r++) {
    clickChoose(document, slug(equipRound(window).name));
    if (r < 4) clickButton(document, 'Next round →');
    else clickButton(document, 'See results →');
  }
  assert.match(scoreText(document), /Score: 95 \/ 100/);
});

test('equipment ID: round timer expiry scores 0 for the round and advances', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('equip-id');
  const d = dbg(window).equipId;
  try {
    // One tick per second in the browser; drive it directly here —
    // the vm/jsdom clock does not fire the game's interval.
    // Expiry ends the round (score 0) and offers the Next button;
    // the round advances when the player clicks it.
    d.s.tLeft = 1;
    d.tick();
    assert.equal(d.s.score, 0, 'an expired round scores 0');
    assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('Time up'), 'expiry must say so');
    assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('Microscope'), 'expiry must name the answer');
    clickButton(document, 'Next round →');
    assert.equal(d.s.round, 1, 'clicking Next after expiry must advance to round 2');
    // A second expiry in a row also ends its round cleanly.
    d.s.tLeft = 1;
    d.tick();
    assert.equal(d.s.score, 0, 'a second expired round still scores 0');
    clickButton(document, 'Next round →');
    assert.equal(d.s.round, 2, 'a second expiry must advance again');
  } finally {
    backToGames(document); // stops the round timer
  }
});

/* ================= Measurement Accuracy ================= */

function setSlider(window, sel, value) {
  const el = window.document.querySelector(sel);
  assert.ok(el, 'missing slider: ' + sel);
  el.value = String(value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('measurement accuracy: happy path — exact pipette, tare + weigh, two-point pH — score 100', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('measure');
  const d = dbg(window).measure;
  const target = d.targetVol;
  // Task 1: pick the model whose range contains the target, dial it in.
  const model = target <= 20 ? 'P20' : target <= 200 ? 'P200' : 'P1000';
  clickButton(document, model + ' (');
  setSlider(window, '.vol-slider', target);
  assert.ok(document.querySelector('.vol-val').textContent.includes(String(target)), 'dial must read the target');
  clickButton(document, 'Aspirate & dispense');
  assert.equal(d.scores.pipette, 100, 'exact volume must score 100');
  clickButton(document, 'Next: balance →');
  // Task 2: boat on the pan, tare, NaCl, weigh.
  clickButton(document, 'Add Empty weighing boat');
  clickButton(document, 'Tare (zero with container)');
  clickButton(document, 'Add Sodium chloride sample');
  assert.ok(lastEl(document, '.pl-readout').textContent.includes('14.8456'), 'gross must be boat + sample');
  clickButton(document, 'Weigh — record net mass');
  assert.equal(d.scores.balance, 100, '2.5000 g by difference must score 100');
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('14.8456'), 'feedback must show the by-difference maths');
  clickButton(document, 'Next: pH meter →');
  // Task 3: two buffers, then the sample.
  clickButton(document, 'Measure pH 7.00 buffer');
  clickButton(document, 'Measure pH 4.00 buffer');
  clickButton(document, 'Measure the vinegar sample');
  assert.equal(d.scores.ph, 100, 'two-point calibration must read vinegar exactly');
  assert.ok(lastEl(document, '.pl-readout').textContent.includes('2.40'), 'vinegar must read pH 2.40');
  const xpBefore = window.Labora.state.xp;
  clickButton(document, 'See results →');
  assert.match(scoreText(document), /Score: 100 \/ 100/);
  assert.equal(window.Labora.state.xp, xpBefore + 15);
  clickButton(document, 'Save result to Notebook');
  assert.ok(window.Labora.state.notes[0].title.includes('Measurement Accuracy'));
});

test('measurement accuracy: wrong paths — no tare, one-point pH, wrong pipette model', () => {
  // No tare: boat + NaCl weighed gross scores 25.
  let window = makeWindow();
  let doc = window.document;
  window.LaboraPlay.open('measure');
  clickButton(doc, 'Aspirate & dispense'); // task 1 as-is (default P200 100 µL)
  assert.ok(dbg(window).measure.scores.pipette <= 75, 'default dial is unlikely to be exact');
  clickButton(doc, 'Next: balance →');
  clickButton(doc, 'Add Empty weighing boat');
  clickButton(doc, 'Add Sodium chloride sample');
  clickButton(doc, 'Weigh — record net mass');
  assert.equal(dbg(window).measure.scores.balance, 25, 'weighing the container too must score 25');
  assert.ok(lastEl(doc, '.pl-choice-fb').textContent.includes('never tared'), 'feedback must call out the missing tare');
  clickButton(doc, 'Next: pH meter →');
  // One buffer only: the reading is off (single-point, ideal slope assumed).
  clickButton(doc, 'Measure pH 7.00 buffer');
  clickButton(doc, 'Measure the vinegar sample');
  assert.equal(dbg(window).measure.scores.ph, 75, 'one-point calibration must score 75, got ' + dbg(window).measure.scores.ph);
  assert.ok(lastEl(doc, '.pl-readout').textContent.includes('2.53'), 'one-point vinegar reading must be ~2.53');
  clickButton(doc, 'See results →');
  assert.ok(!/Score: 100 \/ 100/.test(scoreText(doc)), 'wrong paths must not reach 100');

  // Wrong pipette model: target 750 µL cannot be reached with a P200.
  window = makeWindow();
  doc = window.document;
  window.LaboraPlay.open('measure');
  const d = dbg(window).measure;
  if (d.targetVol === 750) {
    setSlider(window, '.vol-slider', 200);
    clickButton(doc, 'Aspirate & dispense');
    assert.ok(d.scores.pipette <= 25, 'P200 max 200 µL vs a 750 µL target must score low');
    assert.ok(lastEl(doc, '.pl-choice-fb').textContent.includes('cannot reach'), 'feedback must call out the model range');
  }
  // Drag path on the balance: drop the boat on the pan zone.
  window = makeWindow();
  doc = window.document;
  window.LaboraPlay.open('measure');
  clickButton(doc, 'Aspirate & dispense');
  clickButton(doc, 'Next: balance →');
  const pan = doc.querySelector('.pl-answer-zone');
  assert.ok(pan && pan._handler, 'balance pan must have a drop handler');
  pan._handler({ kind: 'balance-item', item: { id: 'boat', name: 'Empty weighing boat', mass: 12.3456 } }, pan);
  assert.ok(lastEl(doc, '.pl-readout').textContent.includes('12.3456'), 'dragging the boat must put it on the pan');
});

test('measurement accuracy: measuring the sample before any buffer is refused', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('measure');
  clickButton(document, 'Aspirate & dispense');
  clickButton(document, 'Next: balance →');
  clickButton(document, 'Add Sodium chloride sample');
  clickButton(document, 'Weigh — record net mass');
  clickButton(document, 'Next: pH meter →');
  clickButton(document, 'Measure the vinegar sample');
  assert.equal(dbg(window).measure.scores.ph, null, 'an uncalibrated reading must not score');
  assert.ok((window.__toasts || []).some((t) => /Calibrate first/.test(t)), 'must refuse with a calibrate-first toast');
});

/* ================= Microscopy Identification ================= */

test('microscopy ID: happy path — all four specimens and objectives, score 100', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('micro-id');
  const d = dbg(window).microid;
  assert.equal(d.order.length, 4, 'four specimens, one round each');
  assert.ok(document.querySelector('.ins-scope svg'), 'specimen schematic must render');
  for (let r = 0; r < 4; r++) {
    const cur = d.current;
    assert.ok(document.querySelector('.pl-panel').textContent.includes('Specimen ' + (r + 1) + ' of 4'));
    clickChoose(document, cur.id);
    assert.ok(microFb(document, 1).includes('Correct'), 'specimen ' + cur.id + ' must be identified, got: ' + microFb(document, 1));
    clickChoose(document, 'obj' + cur.obj);
    assert.ok(microFb(document, 2).includes('Correct'), 'objective for ' + cur.id + ' must be right, got: ' + microFb(document, 2));
    if (r < 3) clickButton(document, 'Next specimen →');
    else clickButton(document, 'See results →');
  }
  assert.match(scoreText(document), /Score: 100 \/ 100/);
  assert.equal(window.Labora.state.xp, 15);
});

test('microscopy ID: one wrong specimen pick costs 12.5 points (score 88)', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('micro-id');
  const d = dbg(window).microid;
  const cur = d.current;
  const wrong = ['cheek', 'onion', 'elodea', 'gram'].filter((id) => id !== cur.id)[0];
  clickChoose(document, wrong);
  assert.ok(microFb(document, 1).includes('Not '), 'wrong specimen must be called out, got: ' + microFb(document, 1));
  clickChoose(document, 'obj' + cur.obj);
  clickButton(document, 'Next specimen →');
  for (let r = 1; r < 4; r++) {
    const c = d.current;
    clickChoose(document, c.id);
    clickChoose(document, 'obj' + c.obj);
    if (r < 3) clickButton(document, 'Next specimen →');
    else clickButton(document, 'See results →');
  }
  assert.match(scoreText(document), /Score: 88 \/ 100/, '7 of 8 answers is 87.5, rounded to 88');
});

/* ================= Gel Interpretation Puzzle ================= */

test('gel puzzle: bands sit at the migration-model positions, happy path scores 100', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('gel-puzzle');
  const lanes = document.querySelectorAll('.gel-lane');
  assert.equal(lanes.length, 5, 'ladder + four sample lanes');
  assert.equal(lanes[0].querySelectorAll('.gel-band').length, 5, 'ladder has five bands');
  assert.equal(lanes[3].querySelectorAll('.gel-band').length, 2, 'BamHI digest has two bands');
  assert.equal(lanes[1].querySelectorAll('.gel-band').length, 1, 'uncut plasmid has one band');
  // The 2000 bp ladder band sits at migration 46; the 3000 bp bands at 39.
  const tops = Array.prototype.map.call(lanes[0].querySelectorAll('.gel-band'), (b) => b.style.top);
  assert.ok(tops.includes('46%'), '2000 bp ladder band must sit at 46%, got: ' + tops.join(','));
  assert.ok(lanes[1].querySelector('.gel-band').style.top === '39%', '3000 bp band must sit at 39%');
  assert.ok(document.querySelector('.gel-lane-names').textContent.includes('BamHI digest'), 'lanes must be labelled');
  clickChoose(document, 'lane2');
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('Correct'));
  clickButton(document, 'Question 2 →');
  clickChoose(document, 'lane4');
  clickButton(document, 'Question 2b →');
  clickChoose(document, 'f2000-1000');
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('2000 + 1000 = 3000'), 'sizes must add up to the plasmid');
  clickButton(document, 'Question 3 →');
  clickChoose(document, 'no-cut');
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('did not cut'));
  clickButton(document, 'See results →');
  assert.match(scoreText(document), /Score: 100 \/ 100/);
  assert.equal(dbg(window).gelpuzzle.s.score, 100);
});

test('gel puzzle: picking the trap lane for Q1 loses 30 points (score 70)', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('gel-puzzle');
  clickChoose(document, 'lane5'); // looks identical to uncut — the trap
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('Question 3'), 'the trap answer must point at Q3');
  clickButton(document, 'Question 2 →');
  clickChoose(document, 'lane4');
  clickButton(document, 'Question 2b →');
  clickChoose(document, 'f2000-1000');
  clickButton(document, 'Question 3 →');
  clickChoose(document, 'no-cut');
  clickButton(document, 'See results →');
  assert.match(scoreText(document), /Score: 70 \/ 100/);
});

/* ================= Troubleshooting Mystery ================= */

function correctCause(window) {
  const c = dbg(window).troubleshoot.current;
  return c.options.filter((o) => o.ok)[0];
}

test('troubleshooting: happy path — all three cases from the evidence, score 100', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('troubleshoot');
  const d = dbg(window).troubleshoot;
  assert.equal(d.CASES.length, 3, 'three cases');
  assert.ok(document.querySelector('.pl-panel').textContent.includes('No band after PCR'), 'case 1 must show');
  assert.ok(document.querySelector('.pl-panel').textContent.includes('positive control'), 'clues must show');
  for (let i = 0; i < 3; i++) {
    const right = correctCause(window);
    clickChoose(document, right.id);
    assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('Correct'), 'case ' + (i + 1) + ' must be solved');
    if (i < 2) clickButton(document, 'Next case →');
    else clickButton(document, 'See results →');
  }
  assert.match(scoreText(document), /Score: 100 \/ 100/);
  assert.equal(d.s.correct, 3);
  assert.equal(window.Labora.state.xp, 15);
});

test('troubleshooting: one wrong cause loses a third (score 67)', () => {
  const window = makeWindow();
  const { document } = window;
  window.LaboraPlay.open('troubleshoot');
  const d = dbg(window).troubleshoot;
  const right = correctCause(window);
  const wrong = d.current.options.filter((o) => !o.ok)[0];
  clickChoose(document, wrong.id);
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('Not the most likely cause'));
  assert.ok(lastEl(document, '.pl-choice-fb').textContent.includes('positive control'), 'the explanation must still teach the elimination');
  clickButton(document, 'Next case →');
  for (let i = 1; i < 3; i++) {
    clickChoose(document, correctCause(window).id);
    if (i < 2) clickButton(document, 'Next case →');
    else clickButton(document, 'See results →');
  }
  assert.match(scoreText(document), /Score: 67 \/ 100/, '2 of 3 cases is 66.7, rounded to 67');
  assert.equal(d.s.correct, 2);
});

/* ================= Beginner / Experienced hints ================= */

test('hints: auto-shown in Beginner mode, hidden in Experienced mode', () => {
  const beginner = makeWindow('beginner');
  beginner.LaboraPlay.open('micro-id');
  const hintB = beginner.document.querySelector('.pl-hint').textContent;
  assert.ok(hintB.includes('Hint:'), 'Beginner must auto-show the hint, got: ' + hintB);
  const expert = makeWindow('experienced');
  expert.LaboraPlay.open('micro-id');
  assert.equal(expert.document.querySelector('.pl-hint').textContent, '', 'Experienced must not auto-show hints');
  // The Hint button still reveals it on demand in Experienced mode.
  clickButton(expert.document, '💡 Hint');
  assert.ok(expert.document.querySelector('.pl-hint').textContent.includes('Hint:'), 'Hint button must reveal the hint');
});

/* ================= Clean load from the real index.html ================= */

test('clean load from the real index.html: 15 games, no banner, version not bumped', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /id="game-list"/, 'game list host exists');
  assert.match(html, /id="game-stage"/, 'game stage host exists');
  assert.match(html, /playlab\.js\?v=2\.1\.2/, 'playlab script is tagged with the current version');
  assert.match(html, /v2\.1\.2 — 2026-11-28/, 'footer still shows v2.1.2 — the version was not bumped');
  assert.doesNotMatch(html, /2\.2\.0/, 'no 2.2.0 version tag anywhere yet');
  assert.match(html, /Lab AI — coming soon/, 'Lab AI stays coming soon');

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
  for (const f of ['core.js', 'playlab.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), window);
  }
  window.LaboraPlay.render();
  const cards = window.document.querySelectorAll('#game-list .game-card');
  assert.equal(cards.length, 15, '15 game cards from the real page');
  assert.equal(window.document.querySelectorAll('#game-list .game-new').length, 5, 'five amber NEW cards');
  const banner = window.document.querySelector('#load-error');
  assert.ok(!banner || banner.style.display === 'none' || banner.innerHTML.trim() === '', 'no load-error banner shown');
});
