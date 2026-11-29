// Scientific Notebook 2.0 (jsdom) — run with:
//   node --test tests/notebook.test.js
// Covers the Phase 3 part 2 contract:
//   * migration preserves legacy v1 notes (title/body/date/courseId)
//     while adding id, timestamps, tags, kind, history, attachments
//   * revision history keeps previous values on edit; restore keeps
//     the current version in history too (never overwrite silently)
//   * search finds entries by title, body and tag; tags / course /
//     kind filters narrow the list
//   * templates produce the right structured fields
//   * rich-text HTML is sanitised (no script/img/event attributes)
//     and $...$ equations render as styled text, never fake maths
//   * attachments are capped at 200 KB each
//   * PDF/print export produces a print-friendly single-entry view
//     with timestamps and the real/simulated label
//   * real vs simulated entries are labelled and kept separate
//   * no Lab AI surface is added
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

const LEGACY = [
  { title: 'qPCR run — MBG*3350', body: 'Ct 24.1 for the target gene.', date: '2026-11-20', courseId: 'c-mbg' },
  { title: 'Titration — measurement log', body: 'Endpoint at 12.4 mL.', date: '2026-11-21' },
];

function makeWindow(notes) {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="next-up"></div><div id="home-sessions"></div>' +
    '<div id="notebook"></div><div id="calendar"></div><div id="projects"></div><div id="profile"></div>' +
    '<div id="toast"></div></body></html>', { url: 'http://localhost:3000/' });
  const { window } = dom;
  window.Labora = {
    state: { xp: 0, mode: 'beginner', notes: (notes || LEGACY).map(function (n) { return Object.assign({}, n); }), projects: [], profile: {}, events: [], progress: {} },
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
    list() { return [{ id: 'c-mbg', name: 'MBG*3350', code: 'MBG*3350', color: '#46E8B1' }]; },
    get(id) { return id === 'c-mbg' ? { id: 'c-mbg', name: 'MBG*3350', code: 'MBG*3350', color: '#46E8B1' } : null; },
    displayName(c) { return c.code ? c.code + ' — ' + c.name : c.name; },
    courseOptionsHtml(sel) {
      return '<option value="">— No course —</option><option value="c-mbg"' + (sel === 'c-mbg' ? ' selected' : '') + '>MBG*3350 — MBG*3350</option>';
    },
  };
  vm.createContext(window);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'work.js'), 'utf8'), window);
  window.LaboraWork.render();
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

test('migration preserves legacy notes and adds v2 fields', function () {
  const window = makeWindow();
  const notes = window.Labora.state.notes;
  assert.equal(notes.length, 2);
  assert.equal(notes[0].title, 'qPCR run — MBG*3350');
  assert.equal(notes[0].body, 'Ct 24.1 for the target gene.');
  assert.equal(notes[0].courseId, 'c-mbg');
  assert.ok(notes[0].id, 'migrated note gains an id');
  assert.ok(notes[0].createdAt, 'migrated note gains createdAt');
  assert.ok(notes[0].updatedAt, 'migrated note gains updatedAt');
  assert.equal(notes[0].tags.length, 0);
  assert.equal(notes[0].history.length, 0);
  assert.equal(notes[0].attachments.length, 0);
  assert.equal(notes[0].kind, 'general');
  assert.ok(notes[0].bodyHtml.includes('Ct 24.1'), 'original body kept as HTML');
  // Migration is idempotent: a second render does not duplicate history.
  window.LaboraWork.render();
  assert.equal(window.Labora.state.notes.length, 2);
  assert.equal(window.Labora.state.notes[0].history.length, 0);
});

test('revision history keeps previous values; restore keeps current too', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  const note = W.buildNote({ title: 'Purity', bodyText: 'First version. A260/A280 1.8.' });
  W.updateNote(note, { bodyHtml: 'Second version. A260/A280 1.9.' });
  assert.equal(note.history.length, 1);
  assert.ok(note.history[0].bodyText.includes('First version'), 'previous body kept in history');
  assert.ok(note.bodyText.includes('Second version'));
  W.updateNote(note, { bodyHtml: 'Third version. A260/A280 1.7.' });
  assert.equal(note.history.length, 2);
  assert.ok(note.history[0].bodyText.includes('Second version'), 'most recent previous version first');
  assert.ok(note.history[1].bodyText.includes('First version'), 'oldest version still kept');
  const restored = W.restoreVersion(note, 1);
  assert.ok(restored.bodyText.includes('First version'), 'restore brings back the old version');
  assert.ok(note.history.some(function (h) { return h.bodyText.includes('Third version'); }), 'current version kept in history after restore');
});

test('search finds entries by title, body and tag', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  const notes = [
    W.buildNote({ title: 'qPCR run', bodyText: 'Ct 24.1', tags: 'qpcr, mbg3350' }),
    W.buildNote({ title: 'Gel photo', bodyText: 'Bands at 500 bp', tags: 'gel' }),
    W.buildNote({ title: 'Titration notes', bodyText: 'Endpoint pink', tags: '' }),
  ];
  assert.equal(W.searchNotes(notes, 'qpcr').length, 1);
  assert.equal(W.searchNotes(notes, '500 bp').length, 1);
  assert.equal(W.searchNotes(notes, 'gel').length, 1);
  assert.equal(W.searchNotes(notes, 'endpoint').length, 1);
  assert.equal(W.searchNotes(notes, 'nothing here').length, 0);
  assert.equal(W.searchNotes(notes, '').length, 3, 'empty query returns everything');
});

test('tags / course / kind filters narrow the list', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  const notes = [
    W.buildNote({ title: 'A', bodyText: 'x', tags: 'qpcr', courseId: 'c-mbg', kind: 'real' }),
    W.buildNote({ title: 'B', bodyText: 'y', tags: 'gel', courseId: 'c-mbg', kind: 'simulated' }),
    W.buildNote({ title: 'C', bodyText: 'z', tags: 'qpcr', courseId: '', kind: 'general' }),
  ];
  assert.equal(W.filterNotes(notes, { tag: 'qpcr' }).length, 2);
  assert.equal(W.filterNotes(notes, { courseId: 'c-mbg' }).length, 2);
  assert.equal(W.filterNotes(notes, { kind: 'simulated' }).length, 1);
  assert.equal(W.filterNotes(notes, { tag: 'qpcr', courseId: 'c-mbg' }).length, 1);
  assert.equal(W.filterNotes(notes, { query: 'y', kind: 'simulated' }).length, 1);
  assert.equal(W.parseTags(' QPCR, qpcr , gel,  ').join(','), 'qpcr,gel', 'tags lowercased and deduped');
});

test('templates produce the right structured fields', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  const obs = W.applyTemplate('observation');
  assert.ok(obs.bodyHtml.includes('Aim:') && obs.bodyHtml.includes('What I observed:') && obs.bodyHtml.includes('Conditions:'));
  const calc = W.applyTemplate('calculation');
  assert.ok(calc.bodyHtml.includes('Given:') && calc.bodyHtml.includes('Formula:') && calc.bodyHtml.includes('Working:') && calc.bodyHtml.includes('Result (with units):'));
  const res = W.applyTemplate('results');
  assert.ok(res.bodyHtml.includes('Result:') && res.bodyHtml.includes('Expected:') && res.bodyHtml.includes('Difference:'));
  const ref = W.applyTemplate('reflection');
  assert.ok(ref.bodyHtml.includes('What went well:') && ref.bodyHtml.includes('What I would change:') && ref.bodyHtml.includes('Next step:'));
  assert.equal(W.applyTemplate('nope'), null);
});

test('rich text is sanitised and equations render as styled text', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  const dirty = '<p onclick="steal()">Hello</p><script>alert(1)</script><img src=x onerror=alert(1)><b>bold</b><ul><li>one</li></ul>';
  const clean = W.sanitizeRichHtml(dirty);
  assert.ok(!/script|onclick|onerror|<img/i.test(clean), 'scripts, images and event handlers stripped: ' + clean);
  assert.ok(clean.includes('<b>bold</b>') && clean.includes('<li>one</li>'), 'allowed formatting kept');
  assert.ok(!/<script/.test(W.sanitizeRichHtml('<script>alert(1)</script>plain')));
  const eq = W.renderEquations(W.sanitizeRichHtml('<p>Ratio $A_{260}/A_{280}$ is 1.8.</p>'));
  assert.ok(eq.includes('class="nb-eq"') && eq.includes('$A_{260}/A_{280}$'), 'equation wrapped as styled text, not typeset: ' + eq);
  assert.ok(!/MathJax|katex/i.test(eq), 'no fake maths rendering');
});

test('attachments are capped at 200 KB each', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  assert.equal(W.MAX_ATTACHMENT_BYTES, 200 * 1024);
  assert.equal(W.validateAttachment({ name: 'gel.png', size: 200 * 1024 }).ok, true);
  assert.equal(W.validateAttachment({ name: 'big.png', size: 200 * 1024 + 1 }).ok, false);
  const kept = W.cleanAttachments([
    { name: 'a.png', size: 100, type: 'image/png', dataUrl: 'data:image/png;base64,AAA' },
    { name: 'big.png', size: 999999, type: 'image/png', dataUrl: 'data:image/png;base64,AAA' },
    { name: 'evil', size: 10, type: '', dataUrl: 'https://example.com/x' },
  ]);
  assert.equal(kept.length, 1, 'oversized and non-data-URL attachments dropped');
  assert.equal(kept[0].name, 'a.png');
});

test('print export is a single-entry print-friendly view with timestamps and kind label', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  const note = W.buildNote({ title: 'Gel Scan', bodyText: 'Bands at 500 bp.', kind: 'simulated', tags: 'gel' });
  const html = W.printableEntryHtml(note);
  assert.ok(html.includes('Gel Scan'));
  assert.ok(html.includes('Created:') && html.includes('Last edited:'));
  assert.ok(html.includes('Simulated'), 'simulated label printed on the export');
  assert.ok(html.includes('@media print'), 'print CSS present');
  assert.ok(!html.includes('data:image'), 'attachment data is not embedded in the printout');
});

test('UI: search filters, edit keeps history, real/simulated labels shown', function () {
  const window = makeWindow([
    { title: 'qPCR run', body: 'Ct 24.1', date: '2026-11-20', courseId: 'c-mbg' },
    { title: 'Titration log', body: 'Endpoint pink', date: '2026-11-21' },
  ]);
  // Search narrows the list.
  const search = q(window, '#nb-search');
  assert.ok(search, 'search box renders');
  search.value = 'qpcr';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(qa(window, '.note-card').length, 1, 'search shows only the matching note');
  assert.ok(q(window, '#notebook').textContent.includes('1 of 2 notes'));
  search.value = '';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(qa(window, '.note-card').length, 2);

  // Edit the first listed note (Titration log — newest first):
  // previous version lands in history.
  click(window, '[data-edit-note]');
  const ed = q(window, '#note-editor');
  assert.ok(ed, 'rich-text editor renders on edit');
  ed.innerHTML = '<p>Edited body. Endpoint 12.6 mL.</p>';
  const form = q(window, '#note-form');
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const saved = window.Labora.state.notes.filter(function (n) { return n.title === 'Titration log'; })[0];
  assert.ok(saved, 'edited note still in state');
  assert.ok(saved.bodyText.includes('Edited body'));
  assert.equal(saved.history.length, 1, 'edit kept the previous version');
  assert.ok(saved.history[0].bodyText.includes('Endpoint pink'), 'history holds the pre-edit body');
  assert.ok(saved.createdAt && saved.updatedAt, 'timestamps shown');
  assert.ok(q(window, '#notebook').textContent.includes('History (1)'));
  assert.ok(!window.document.body.textContent.includes('Lab AI'), 'no Lab AI surface in the Notebook');
});

test('UI: template button prefills the editor and kind select labels real vs simulated', function () {
  const window = makeWindow([]);
  click(window, '[data-nb-template="calculation"]');
  const ed = q(window, '#note-editor');
  assert.ok(ed.innerHTML.includes('Given:'), 'calculation template prefilled the editor');
  assert.ok(ed.innerHTML.includes('Result (with units):'));
  const kindSel = q(window, '#note-form select[name="kind"]');
  assert.ok(kindSel, 'kind select renders');
  assert.ok(kindSel.textContent.includes('Simulated') && kindSel.textContent.includes('Real measurement'));
});
