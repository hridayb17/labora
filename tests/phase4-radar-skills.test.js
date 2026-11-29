// Phase 4 parts 4-5 tests (jsdom) — run with:
//   node --test tests/phase4-radar-skills.test.js
// Covers the Phase 4 parts 4-5 contract:
//   * Research Radar seed data: every seeded professor/institution
//     has a source + verification date, recruitment status is never a
//     fabricated vacancy, no invented emails or techniques
//   * distances: haversine sanity + radius/search/discipline filters
//   * outreach drafter: draft uses the student's own profile details,
//     missing details become visible placeholders, never invented
//   * application tracker: save + status change + delete, statuses
//     limited to interested/contacted/replied/closed
//   * skill profiles: progress computed ONLY from recorded activity —
//     an empty state shows no skills, never invented progress
//   * portfolio export: labelled as a learning portfolio, not an
//     accredited qualification; self-reported experience marked as such
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

function makeWindow(extraHtml, state) {
  const dom = new JSDOM('<!DOCTYPE html><html><body>' +
    '<div id="radar"></div><div id="profile"></div>' +
    '<div id="notebook"></div><div id="calendar"></div><div id="projects"></div>' +
    (extraHtml || '') +
    '<div id="toast"></div><span id="xp-badge"></span></body></html>', { url: 'http://localhost:3000/', pretendToBeVisual: true });
  const { window } = dom;
  window.Labora = {
    state: state || { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} },
    save() { window.__saved = (window.__saved || 0) + 1; },
    toast() {},
    addXP(n) { window.Labora.state.xp += n; },
    saveNote(title, body) { window.Labora.state.notes.unshift({ title, body }); },
    el(html) { const d = window.document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; },
    show() {}, makeDraggable() {}, dropZone() {},
  };
  vm.createContext(window);
  return window;
}
function load(window, file) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), window);
}

/* ================= Research Radar seed data ================= */

test('radar seed: every institution and professor has a source and verification date', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  assert.equal(R.validateSeed().length, 0, 'seed validation problems: ' + R.validateSeed().join('; '));
  assert.equal(R.INSTITUTIONS.length, 6);
  R.INSTITUTIONS.forEach((inst) => {
    assert.ok(inst.source, inst.id + ' missing source');
    assert.ok(inst.verified, inst.id + ' missing verification date');
    assert.ok(inst.city && inst.postalCode, inst.id + ' missing city/postal code');
    assert.equal(typeof inst.lat, 'number', inst.id + ' missing latitude');
    assert.equal(typeof inst.lng, 'number', inst.id + ' missing longitude');
  });
  assert.ok(R.PROFESSORS.length >= 1, 'expected at least one verified professor');
  R.PROFESSORS.forEach((p) => {
    assert.ok(p.name && p.institutionId && p.department, p.id + ' missing name/institution/department');
    assert.ok(Array.isArray(p.researchAreas) && p.researchAreas.length, p.id + ' missing research area');
    assert.ok(p.source && p.verified, p.id + ' missing source/verification date');
    assert.ok(R.institutionById(p.institutionId), p.id + ' points at an unknown institution');
  });
});

test('radar seed: recruitment is never a fabricated vacancy', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  R.PROFESSORS.forEach((p) => {
    assert.ok(['open-to-inquiries', 'unknown', 'not-recruiting'].includes(p.recruitment),
      p.id + ' has recruitment status ' + p.recruitment);
    assert.ok(!/vacancy/i.test(p.recruitment), p.id + ' claims a vacancy');
  });
});

test('radar seed: no invented emails or techniques', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  R.PROFESSORS.forEach((p) => {
    // Techniques are listed ONLY where verified — none are verified
    // for any seeded professor, so every profile must say so.
    assert.ok(Array.isArray(p.techniques), p.id + ' techniques must be an array');
    assert.equal(p.techniques.length, 0, p.id + ' lists techniques that were never verified');
    if (p.email) assert.match(p.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, p.id + ' has a malformed email');
  });
});

test('radar distances: haversine sanity and symmetry', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  const g2w = R.haversineKm(43.52895, -80.22462, 43.45907, -80.53978); // Guelph -> Waterloo
  assert.ok(g2w > 20 && g2w < 35, 'Guelph-Waterloo should be ~27 km, got ' + g2w);
  const g2t = R.haversineKm(43.52895, -80.22462, 43.66095, -79.39605); // Guelph -> Toronto
  assert.ok(g2t > 55 && g2t < 85, 'Guelph-Toronto should be ~68 km, got ' + g2t);
  assert.equal(R.haversineKm(43.5, -80.2, 43.5, -80.2), 0);
  assert.equal(R.haversineKm(43.52895, -80.22462, 43.45907, -80.53978),
    R.haversineKm(43.45907, -80.53978, 43.52895, -80.22462));
});

test('radar filters: search, radius and discipline', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  assert.ok(R.filterInstitutions('Toronto', '', null, 'guelph').some((d) => d.institution.id === 'toronto'));
  assert.ok(R.filterInstitutions('M5S', '', null, 'guelph').some((d) => d.institution.id === 'toronto'), 'postal-code search should find Toronto');
  const near = R.filterInstitutions('', '', 50, 'guelph').map((d) => d.institution.id);
  assert.ok(near.includes('waterloo'), 'Waterloo should be within 50 km of Guelph');
  assert.ok(!near.includes('toronto'), 'Toronto should not be within 50 km of Guelph');
  assert.ok(near[0] === 'guelph', 'results should be nearest first');
  const genetics = R.filterProfessors('', 'genetics', '');
  assert.ok(genetics.length > 0);
  assert.ok(genetics.every((p) => p.disciplines.includes('genetics')));
  const crispr = R.filterProfessors('CRISPR', '', '');
  assert.ok(crispr.length >= 1, 'CRISPR search should find professors');
  assert.ok(crispr.every((p) => p.researchAreas.join(' ').match(/CRISPR/i) || p.description.match(/CRISPR/i)));
  assert.equal(R.filterProfessors('zzzz-no-such-area', '', '').length, 0);
});

test('radar render: honest empty state and no confirmed vacancies', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  R.render();
  const text = window.document.querySelector('#radar').textContent;
  assert.match(text, /No confirmed vacancies/i);
  assert.match(text, /no interactive map/i);
  assert.match(text, /University of Guelph/);
  assert.match(text, /Dr\. Igor Stagljar/);
  assert.match(text, /Open to inquiries/);
  assert.match(text, /Techniques:[\s\S]*Not verified/);
});

/* ================= Outreach drafter ================= */

test('outreach drafter: uses the student\u2019s own profile details', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  const prof = R.PROFESSORS.find((p) => p.id === 'stagljar');
  const draft = R.buildOutreachDraft(
    { name: 'Hriday Bangia', program: 'Honours Molecular Biology & Genetics', university: 'University of Guelph', interests: 'qPCR, CRISPR' },
    prof, { purpose: 'summer' });
  assert.equal(draft.to, 'igor.stagljar@utoronto.ca');
  assert.match(draft.body, /Hriday Bangia/);
  assert.match(draft.body, /Honours Molecular Biology & Genetics/);
  assert.match(draft.body, /University of Guelph/);
  assert.match(draft.body, /Stagljar/);
  assert.match(draft.body, /membrane proteins/);
  assert.match(draft.body, /summer research position/);
  assert.match(draft.body, /qPCR, CRISPR/);
});

test('outreach drafter: missing profile details become placeholders, never invented', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  const prof = R.PROFESSORS[0];
  const draft = R.buildOutreachDraft({}, prof, {});
  assert.match(draft.body, /\[Your full name\]/);
  assert.match(draft.body, /\[Your program/);
  assert.match(draft.body, /\[Your university\]/);
});

/* ================= Application tracker ================= */

test('application tracker: add, status change, delete, invalid status rejected', () => {
  const window = makeWindow();
  load(window, 'radar.js');
  const R = window.LaboraRadar;
  const before = window.__saved || 0;
  const added = R.addApplication({ professorId: 'stagljar', status: 'interested' });
  assert.ok(added, 'should add a professor application');
  assert.equal(added.status, 'interested');
  assert.ok((window.__saved || 0) > before, 'adding should save state');
  assert.equal(R.applications().length, 1);
  assert.equal(R.applicationLabel(added), 'Dr. Igor Stagljar — University of Toronto (St. George)');
  assert.ok(R.setApplicationStatus(added.id, 'contacted'));
  assert.equal(R.applications()[0].status, 'contacted');
  assert.equal(R.setApplicationStatus(added.id, 'hired'), false, 'unknown status must be rejected');
  assert.equal(R.applications()[0].status, 'contacted', 'rejected status change must not apply');
  const bad = R.normaliseApplication({ professorId: '', labText: '', status: 'interested' });
  assert.equal(bad, null, 'an application with no professor and no lab must be rejected');
  const weird = R.normaliseApplication({ professorId: 'stagljar', status: 'banana' });
  assert.equal(weird.status, 'interested', 'unknown status must fall back to interested, not be stored');
  const free = R.addApplication({ labText: 'Some other lab', status: 'replied' });
  assert.equal(free.status, 'replied');
  assert.equal(R.applicationLabel(free), 'Some other lab');
  assert.ok(R.deleteApplication(added.id));
  assert.equal(R.applications().length, 1);
});

/* ================= Skill profiles ================= */

const EMPTY_STATE = { xp: 0, mode: 'beginner', notes: [], projects: [], profile: {}, events: [], progress: {} };

test('skill profile: empty state shows no skills, not invented progress', () => {
  const window = makeWindow();
  load(window, 'registry.js');
  load(window, 'skills.js');
  const S = window.LaboraSkills;
  const prof = S.computeSkillProfile(JSON.parse(JSON.stringify(EMPTY_STATE)));
  assert.equal(prof.hasActivity, false);
  assert.equal(prof.xp, 0);
  assert.equal(prof.level, 1);
  prof.skills.forEach((s) => {
    assert.equal(s.level, 0, s.name + ' must be level 0 with no activity');
    assert.equal(s.evidence.length, 0, s.name + ' must have no evidence with no activity');
    assert.match(s.levelLabel, /No recorded activity/);
  });
  assert.ok(prof.milestones.every((m) => !m.achieved), 'no milestone may be achieved with no activity');
  assert.equal(prof.assessments.total, 0);
  assert.equal(prof.courses.length, 0);
});

test('skill profile: progress comes only from recorded activity', () => {
  const window = makeWindow();
  load(window, 'registry.js');
  load(window, 'skills.js');
  const S = window.LaboraSkills;
  const st = JSON.parse(JSON.stringify(EMPTY_STATE));
  st.xp = 120;
  st.progress.recentInstruments = ['pipette', 'microscope'];
  st.notes = [
    { title: 'Micropipette — Play Lab result', date: '2026-11-28T10:00:00.000Z' },
    { title: '10. Serial Dilution — result', date: '2026-11-28T11:00:00.000Z' },
    { title: 'Spectrophotometer — 0.5 absorbance reading', date: '2026-11-28T12:00:00.000Z' },
  ];
  st.progress.examHistory = [
    { date: '2026-11-28T13:00:00.000Z', mode: 'guided', title: 'Practice set', score: 8, max: 10, pct: 80,
      byTopic: { results: { correct: 2, total: 2 }, safety: { correct: 1, total: 1 } } },
  ];
  const prof = S.computeSkillProfile(st);
  assert.equal(prof.hasActivity, true);
  assert.equal(prof.level, 2, '120 XP is level 2');
  const byId = {};
  prof.skills.forEach((s) => { byId[s.id] = s; });
  assert.ok(byId.pipetting.level >= 1, 'pipetting should reflect instrument + game + experiment');
  assert.ok(byId.pipetting.evidence.some((e) => e.label.includes('Micropipette')), 'pipetting evidence should name the instrument');
  assert.ok(byId['data-analysis'].level >= 1, 'data analysis should reflect the results-topic assessment');
  assert.equal(byId['lab-safety'].level, 1, 'lab safety should reflect quiz evidence only');
  assert.ok(byId['lab-safety'].evidence[0].label.match(/quiz knowledge only/), 'safety evidence must say it is quiz-only');
  assert.equal(byId.titration.level, 0, 'titration has no recorded activity and must stay at 0');
  const miles = {};
  prof.milestones.forEach((m) => { miles[m.id] = m.achieved; });
  assert.equal(miles['first-instrument'], true);
  assert.equal(miles['first-game'], true);
  assert.equal(miles['first-experiment'], true);
  assert.equal(miles['first-assessment'], true);
  assert.equal(miles['assessment-80'], true);
  assert.equal(miles['five-instruments'], false);
  assert.equal(miles['five-games'], false);
  assert.equal(prof.assessments.total, 1);
  assert.equal(prof.assessments.bestPct, 80);
});

test('skill profile: portfolio export is a learning portfolio, not a qualification', () => {
  const window = makeWindow();
  load(window, 'registry.js');
  load(window, 'skills.js');
  const S = window.LaboraSkills;
  const st = JSON.parse(JSON.stringify(EMPTY_STATE));
  st.profile = { name: 'Hriday Bangia', program: 'Honours Molecular Biology & Genetics', university: 'University of Guelph', realLabExperience: 'Completed MICR*2420 labs; used a micropipette for real.' };
  const prof = S.computeSkillProfile(st);
  const html = S.portfolioHtml(prof, st.profile);
  assert.match(html, /learning portfolio, not an accredited qualification/i);
  assert.match(html, /not proof of physical lab competency/i);
  assert.match(html, /self-reported — not verified by Labora/i);
  assert.match(html, /MICR\*2420 labs/);
  assert.match(html, /Pipetting/);
  assert.match(html, /No recorded activity yet/);
});

test('skill profile: renderInto shows the skill section and self-reported experience', () => {
  const window = makeWindow();
  load(window, 'registry.js');
  load(window, 'skills.js');
  const S = window.LaboraSkills;
  const host = window.document.querySelector('#profile');
  S.renderInto(host);
  assert.match(host.textContent, /Skill profile/);
  assert.match(host.textContent, /No recorded activity yet/);
  assert.match(host.textContent, /not an accredited qualification/i);
  assert.ok(window.document.querySelector('#skill-print'), 'portfolio print button should exist');
});

/* ================= Profile integration (work.js) ================= */

test('profile: self-reported experience is saved with the profile and shown in the skill section', () => {
  const window = makeWindow();
  load(window, 'registry.js');
  load(window, 'skills.js');
  load(window, 'work.js');
  const W = window.LaboraWork;
  assert.ok(W, 'LaboraWork should load');
  window.Labora.state.profile = { name: 'Hriday Bangia', program: 'Honours Molecular Biology & Genetics', university: 'University of Guelph', interests: 'qPCR', realLabExperience: 'Completed MICR*2420 labs for real.' };
  W.render();
  const profileHost = window.document.querySelector('#profile');
  assert.ok(window.document.querySelector('textarea[name="realLabExperience"]'), 'profile form should have a self-reported experience field');
  assert.match(profileHost.textContent, /Skill profile/);
  assert.match(profileHost.textContent, /MICR\*2420 labs for real/);
  assert.match(profileHost.textContent, /self-reported/i);
  // Submitting the form must keep the self-reported text, not wipe it.
  const form = window.document.querySelector('#profile-form');
  assert.ok(form, 'profile form should exist');
  form.querySelector('textarea[name="realLabExperience"]').value = 'Volunteered in a teaching lab.';
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(window.Labora.state.profile.realLabExperience, 'Volunteered in a teaching lab.');
  assert.equal(window.Labora.state.profile.name, 'Hriday Bangia');
});
