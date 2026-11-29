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

test('folders: create / rename / delete move notes to No folder, never delete them', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  assert.ok(W.createFolder && W.renameFolder && W.deleteFolder && W.folderCounts, 'folder model exported');

  // Create.
  let res = W.createFolder([], 'MBG*3350', 'c-mbg');
  assert.equal(res.ok, true);
  assert.equal(res.folder.name, 'MBG*3350');
  assert.equal(res.folder.courseId, 'c-mbg');
  assert.equal(res.folders.length, 1);
  const folders = res.folders;
  const fid = res.folder.id;

  // Duplicate name (case-insensitive) and empty name are refused.
  assert.equal(W.createFolder(folders, 'mbg*3350').ok, false, 'duplicate folder name refused');
  assert.equal(W.createFolder(folders, '   ').ok, false, 'empty folder name refused');
  const folders2 = W.createFolder(folders, 'Other').folders;
  assert.equal(folders2.length, 2);

  // Rename.
  const renamed = W.renameFolder(folders2, fid, 'MBG*3350 — qPCR');
  assert.equal(renamed.ok, true);
  assert.equal(renamed.folder.name, 'MBG*3350 — qPCR');
  assert.equal(W.renameFolder(folders2, fid, 'Other').ok, false, 'rename onto an existing name refused');
  assert.equal(W.renameFolder(folders2, 'no-such-folder', 'X').ok, false, 'rename of a missing folder refused');
  assert.equal(W.renameFolder(folders2, fid, '').ok, false, 'rename to empty refused');

  // Notes assigned to the folder move to No folder on delete.
  const notes = [
    W.buildNote({ title: 'In folder', bodyText: 'x', folderId: fid }),
    W.buildNote({ title: 'Unfiled', bodyText: 'y' }),
  ];
  assert.equal(W.folderCounts(notes, folders2)[fid], 1, 'one note counted in the folder');
  assert.equal(W.folderCounts(notes, folders2).__none__, 1, 'one note counted as unfiled');
  const deleted = W.deleteFolder(folders2, notes, fid);
  assert.equal(deleted.folders.length, 1, 'only the deleted folder is gone');
  assert.equal(deleted.moved, 1, 'one note moved out of the deleted folder');
  assert.equal(deleted.notes.length, 2, 'no note is deleted with its folder');
  assert.equal(deleted.notes[0].folderId, '', 'moved note now has no folder');
  assert.equal(deleted.notes[0].title, 'In folder', 'moved note content intact');
});

test('folders: filter composes with course filter; migration keeps legacy notes', function () {
  const window = makeWindow();
  const W = window.LaboraWork;
  const fid = W.createFolder([], 'MBG*3350', 'c-mbg').folder.id;
  const notes = [
    W.buildNote({ title: 'A', bodyText: 'x', courseId: 'c-mbg', folderId: fid }),
    W.buildNote({ title: 'B', bodyText: 'y', courseId: 'c-mbg' }),
    W.buildNote({ title: 'C', bodyText: 'z', courseId: 'other', folderId: fid }),
  ];
  assert.equal(W.filterNotes(notes, { folderId: fid }).length, 2, 'folder filter alone');
  assert.equal(W.filterNotes(notes, { folderId: '__none__' }).length, 1, 'No-folder filter');
  assert.equal(W.filterNotes(notes, { folderId: fid, courseId: 'c-mbg' }).length, 1, 'folder + course compose');
  assert.equal(W.filterNotes(notes, { folderId: fid, courseId: 'other' }).length, 1, 'folder + other course compose');
  assert.equal(W.filterNotes(notes, {}).length, 3, 'no folder filter means all notes');

  // Legacy notes gain folderId '' and survive migration untouched.
  const legacy = W.migrateNote({ title: 'Old', body: 'Kept verbatim.', date: '2026-11-20', courseId: 'c-mbg' });
  assert.equal(legacy.folderId, '', 'legacy note migrates with no folder');
  assert.equal(legacy.bodyText, 'Kept verbatim.');
  // A note pointing at a folder that no longer exists is unfiled, not lost.
  const w2 = makeWindow([{ title: 'Orphan', body: 'Still here.', date: '2026-11-21', folderId: 'gone' }]);
  assert.equal(w2.Labora.state.notes.length, 1);
  assert.equal(w2.Labora.state.notes[0].folderId, '', 'orphan folder reference reset to No folder');
  assert.equal(w2.Labora.state.notes[0].bodyText, 'Still here.');
});

test('UI: create a folder, file a note in it, filter, rename, delete', function () {
  const window = makeWindow([
    { title: 'qPCR run', body: 'Ct 24.1', date: '2026-11-20', courseId: 'c-mbg' },
    { title: 'Titration log', body: 'Endpoint pink', date: '2026-11-21' },
  ]);
  assert.ok(q(window, '#nb-folder-filter'), 'folder filter select renders');
  assert.ok(q(window, '#nb-folder-form'), 'create-folder form renders');
  assert.ok(q(window, '#notebook').textContent.includes('No folder (2)'), 'unfiled count shown');
  assert.ok(q(window, '#notebook').textContent.includes('All notes (2)'));

  // Course context: filtering by a course pre-fills the new-folder name.
  const courseSel = q(window, '#nb-course-filter');
  courseSel.value = 'c-mbg';
  courseSel.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.ok(q(window, '#nb-new-folder-name').value.includes('MBG*3350'), 'new folder defaults to the filtered course name');

  // Create the folder.
  const nameInput = q(window, '#nb-new-folder-name');
  nameInput.value = 'MBG*3350';
  q(window, '#nb-folder-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(window.Labora.state.noteFolders.length, 1, 'folder saved in state');
  const fid = window.Labora.state.noteFolders[0].id;
  assert.ok(q(window, '#notebook').textContent.includes('MBG*3350 (0)'), 'new folder listed with a zero count');

  // File the first listed note (Titration log, newest first) in the folder.
  // Clear the course filter first so both notes are listed again.
  const courseSel2 = q(window, '#nb-course-filter');
  courseSel2.value = '';
  courseSel2.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(qa(window, '.note-card').length, 2, 'both notes listed again after clearing the course filter');
  click(window, '[data-edit-note]');
  const folderSel = q(window, '#note-form select[name="folderId"]');
  assert.ok(folderSel, 'note form has a folder picker');
  folderSel.value = fid;
  q(window, '#note-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const filed = window.Labora.state.notes.filter(function (n) { return n.title === 'Titration log'; })[0];
  assert.equal(filed.folderId, fid, 'note assigned to the folder');
  assert.ok(q(window, '#notebook').textContent.includes('MBG*3350 (1)'), 'folder count rises to 1');
  assert.ok(q(window, '#notebook').textContent.includes('No folder (1)'), 'unfiled count falls to 1');

  // Folder filter narrows the list; No-folder filter shows the other note.
  const ff = q(window, '#nb-folder-filter');
  ff.value = fid;
  ff.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(qa(window, '.note-card').length, 1, 'folder filter shows only the filed note');
  ff.value = '__none__';
  ff.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(qa(window, '.note-card').length, 1, 'No-folder filter shows only the unfiled note');
  assert.ok(q(window, '#notebook').textContent.includes('qPCR run'), 'the unfiled note is the qPCR one');
  ff.value = '';
  ff.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(qa(window, '.note-card').length, 2, 'clearing the folder filter shows all notes');

  // Rename the folder inline.
  click(window, '[data-nb-rename]');
  const renameInput = q(window, '#nb-rename-input');
  assert.ok(renameInput, 'rename input appears');
  renameInput.value = 'MBG*3350 — labs';
  click(window, '[data-nb-rename-save]');
  assert.equal(window.Labora.state.noteFolders[0].name, 'MBG*3350 — labs', 'folder renamed in state');

  // Delete the folder (two-step): the note survives, unfiled.
  click(window, '[data-nb-delete]');
  assert.ok(q(window, '#notebook').textContent.includes('nothing is deleted'), 'delete warns notes are moved, not deleted');
  click(window, '[data-nb-delete-confirm]');
  assert.equal(window.Labora.state.noteFolders.length, 0, 'folder deleted');
  assert.equal(window.Labora.state.notes.length, 2, 'both notes survive the folder delete');
  const moved = window.Labora.state.notes.filter(function (n) { return n.title === 'Titration log'; })[0];
  assert.equal(moved.folderId, '', 'filed note moved to No folder');
  assert.ok(moved.bodyText.includes('Endpoint pink'), 'moved note content intact');
});
