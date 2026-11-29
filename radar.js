/* Labora — Research Radar (Phase 4, part 4).
   Find universities and professors to contact about undergraduate
   research. Vanilla JS, no Lab AI, no fake data.
   Honest limits, stated up front in the UI:
   - No interactive map: Labora ships no map library (nothing is
     vendored and the app never hotlinks a CDN at runtime), so places
     are listed with straight-line distances from verified campus
     coordinates instead of a map.
   - Seed data is limited to what could be verified: 6 Ontario
     universities (campus coordinates verified by geocoding lookup,
     2026-11-29) and 16 professors whose name + institution +
     department + research area are all on record in Labora's outreach
     research, verified 2026-11-28. Anything that could not be verified
     is NOT seeded — professors with no verified profile show an honest
     empty state instead.
   - NO confirmed vacancies exist in this directory. Professors marked
     "open to inquiries" have indicated they consider undergraduate
     researchers; that is an invitation to ask, not a posted position.
   - Techniques are listed ONLY where verified. None are verified for
     any seeded professor, so every profile says so plainly.
   - Labora never sends email. The outreach drafter builds an editable
     draft from the student's own profile; the student copies it into
     their own email.
   Data lives in Labora.state.radarApplications (per-account, synced
   like the rest of Labora.state). Exposes window.LaboraRadar.
*/
(function () {
  'use strict';

  var VERIFIED_INSTITUTIONS = '2026-11-29';
  var VERIFIED_PROFESSORS = '2026-11-28';
  var SEED_SOURCE_INSTITUTIONS = 'Campus coordinates verified by geocoding lookup';
  var SEED_SOURCE_PROFESSORS = 'Labora outreach research — university faculty listing and email correspondence';

  var INSTITUTIONS = [
    { id: 'guelph', name: 'University of Guelph', city: 'Guelph', province: 'Ontario', postalCode: 'N1G', lat: 43.52895, lng: -80.22462, source: SEED_SOURCE_INSTITUTIONS, verified: VERIFIED_INSTITUTIONS },
    { id: 'toronto', name: 'University of Toronto (St. George)', city: 'Toronto', province: 'Ontario', postalCode: 'M5S 1A1', lat: 43.66095, lng: -79.39605, source: SEED_SOURCE_INSTITUTIONS, verified: VERIFIED_INSTITUTIONS },
    { id: 'mcmaster', name: 'McMaster University', city: 'Hamilton', province: 'Ontario', postalCode: 'L8S 4L8', lat: 43.25804, lng: -79.9193, source: SEED_SOURCE_INSTITUTIONS, verified: VERIFIED_INSTITUTIONS },
    { id: 'waterloo', name: 'University of Waterloo', city: 'Waterloo', province: 'Ontario', postalCode: 'N2L', lat: 43.45907, lng: -80.53978, source: SEED_SOURCE_INSTITUTIONS, verified: VERIFIED_INSTITUTIONS },
    { id: 'western', name: 'Western University', city: 'London', province: 'Ontario', postalCode: 'N6A 3K6', lat: 43.00908, lng: -81.26143, source: SEED_SOURCE_INSTITUTIONS, verified: VERIFIED_INSTITUTIONS },
    { id: 'queens', name: "Queen's University", city: 'Kingston', province: 'Ontario', postalCode: 'K7L', lat: 44.22797, lng: -76.49566, source: SEED_SOURCE_INSTITUTIONS, verified: VERIFIED_INSTITUTIONS }
  ];

  // Recruitment status is one of:
  //   'open-to-inquiries' — the lab has indicated it considers
  //     undergraduate researchers. NOT a vacancy: there is no posted
  //     position, and the student must email to ask.
  //   'unknown'           — no recruitment information verified.
  //   'not-recruiting'    — the lab has said it is not taking students.
  // The value 'vacancy' / 'confirmed' must never appear in seed data:
  // no confirmed vacancies are on record anywhere in this directory.
  var PROFESSORS = [
    { id: 'stagljar', name: 'Dr. Igor Stagljar', institutionId: 'toronto', department: 'Biochemistry', disciplines: ['biochemistry', 'molecular biology', 'cell biology'],
      researchAreas: ['membrane proteins', 'protein interactome'],
      description: 'Studies the proteins that sit in cell membranes and how they interact with each other — mapping which proteins work together inside the cell.',
      email: 'igor.stagljar@utoronto.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'open-to-inquiries', recruitmentNote: 'Faculty/lab page indicated the lab considers undergraduate researchers for fall/winter. This is openness to inquiries, not a posted vacancy — email to ask about current openings.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'mcquibban', name: 'Dr. Angus McQuibban', institutionId: 'toronto', department: 'Biochemistry', disciplines: ['biochemistry', 'cell biology', 'genetics'],
      researchAreas: ['mitochondria', 'mitophagy', 'neurodegeneration'],
      description: 'Studies mitochondria, the cell\u2019s powerhouses, and how cells clear away damaged ones — a process that goes wrong in neurodegenerative disease.',
      email: 'angus.mcquibban@utoronto.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'open-to-inquiries', recruitmentNote: 'Faculty/lab page indicated the lab considers undergraduate researchers for summer and fall/winter. This is openness to inquiries, not a posted vacancy — email to ask about current openings.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'watts', name: 'Dr. Joel Watts', institutionId: 'toronto', department: 'Biochemistry', disciplines: ['biochemistry', 'molecular biology', 'genetics'],
      researchAreas: ['neurodegenerative disease', 'prions'],
      description: 'Studies prions and other misfolded proteins that cause neurodegenerative diseases, and how they spread between cells.',
      email: 'joel.watts@utoronto.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'open-to-inquiries', recruitmentNote: 'Faculty/lab page indicated the lab considers undergraduate researchers for fall/winter. This is openness to inquiries, not a posted vacancy — email to ask about current openings.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'attisano', name: 'Dr. Liliana Attisano', institutionId: 'toronto', department: 'Biochemistry', disciplines: ['biochemistry', 'molecular biology', 'cell biology'],
      researchAreas: ['intracellular signalling', 'gene expression'],
      description: 'Studies how signals travel inside cells and switch genes on and off.',
      email: 'liliana.attisano@utoronto.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'open-to-inquiries', recruitmentNote: 'Faculty/lab page indicated the lab considers undergraduate researchers for summer and fall/winter. This is openness to inquiries, not a posted vacancy — email to ask about current openings.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'wilde', name: 'Dr. Andrew Wilde', institutionId: 'toronto', department: 'Biochemistry', disciplines: ['biochemistry', 'cell biology', 'genetics'],
      researchAreas: ['cytokinesis', 'genome stability'],
      description: 'Studies how cells divide in two and how they keep their genome intact while doing it.',
      email: 'andrew.wilde@utoronto.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'open-to-inquiries', recruitmentNote: 'Faculty/lab page indicated the lab considers undergraduate researchers for summer and fall/winter. This is openness to inquiries, not a posted vacancy — email to ask about current openings.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'yip', name: 'Dr. Christopher Yip', institutionId: 'toronto', department: 'Biochemistry', disciplines: ['biochemistry', 'molecular biology'],
      researchAreas: ['molecular imaging', 'molecular assembly'],
      description: 'Builds ways to image molecules and studies how molecules assemble into larger structures.',
      email: 'christopher.yip@utoronto.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'open-to-inquiries', recruitmentNote: 'Faculty/lab page explicitly indicated the lab accepts undergraduate researchers. This is openness to inquiries, not a posted vacancy — email to ask about current openings.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'maxwell', name: 'Dr. Karen Maxwell', institutionId: 'toronto', department: 'Biochemistry', disciplines: ['biochemistry', 'microbiology', 'genetics'],
      researchAreas: ['bacteriophage', 'CRISPR'],
      description: 'Studies bacteriophages (viruses that infect bacteria) and the CRISPR systems bacteria use to defend themselves.',
      email: '', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'brown', name: 'Dr. Martha Brown', institutionId: 'toronto', department: 'Molecular Genetics', disciplines: ['genetics', 'microbiology', 'molecular biology'],
      researchAreas: ['molecular microbiology', 'adenoviruses'],
      description: 'Studies molecular microbiology and adenoviruses — how these viruses infect cells and replicate.',
      email: '', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'seah', name: 'Dr. Stephen Seah', institutionId: 'guelph', department: 'Molecular & Cellular Biology', disciplines: ['microbiology', 'genetics', 'molecular biology'],
      researchAreas: ['bacterial genetics'],
      description: 'Studies bacterial genetics — how bacteria inherit traits and regulate their genes.',
      email: 'sseah@uoguelph.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'shapiro', name: 'Dr. Rebecca Shapiro', institutionId: 'guelph', department: 'Molecular & Cellular Biology', disciplines: ['microbiology', 'genetics', 'molecular biology'],
      researchAreas: ['Candida albicans', 'CRISPRi'],
      description: 'Studies Candida albicans, a fungus that can cause infections, and uses CRISPR interference to switch its genes off and see what they do.',
      email: 'shapiror@uoguelph.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'allen-vercoe', name: 'Dr. Emma Allen-Vercoe', institutionId: 'guelph', department: 'Molecular & Cellular Biology', disciplines: ['microbiology', 'molecular biology'],
      researchAreas: ['gut microbiome'],
      description: 'Studies the gut microbiome — the community of microbes living in the gut and how they affect health.',
      email: 'eav@uoguelph.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'open-to-inquiries', recruitmentNote: 'Replied to an inquiry (Nov 2026): happy to keep a transcript and resume on file for a summer position or MCB*4500. This is openness to inquiries, not a posted vacancy.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'yankulov', name: 'Dr. Krassimir Yankulov', institutionId: 'guelph', department: 'Molecular & Cellular Biology', disciplines: ['genetics', 'molecular biology'],
      researchAreas: ['gene regulation', 'epigenetics in yeast'],
      description: 'Studies how genes are switched on and off in yeast, including the epigenetic marks that control gene activity.',
      email: '', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'finan', name: 'Dr. Turlough Finan', institutionId: 'mcmaster', department: 'Biology', disciplines: ['microbiology', 'genetics'],
      researchAreas: ['microbial genetics', 'genomics', 'Sinorhizobium'],
      description: 'Studies microbial genetics and genomics, including Sinorhizobium, a bacterium that helps legume plants fix nitrogen.',
      email: 'finan@mcmaster.ca', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'xu', name: 'Dr. Jianping Xu', institutionId: 'mcmaster', department: 'Biology', disciplines: ['microbiology', 'genetics'],
      researchAreas: ['fungal genetics', 'genomics'],
      description: 'Studies fungal genetics and genomics — how fungi inherit traits and how their genomes are organised.',
      email: '', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'little', name: 'Dr. Alexander Little', institutionId: 'mcmaster', department: 'Biology', disciplines: ['genetics', 'cell biology'],
      researchAreas: ['developmental genetics', 'epigenetics'],
      description: 'Studies how genes control development and how epigenetic marks shape that process.',
      email: '', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS },
    { id: 'duncker', name: 'Dr. Bernard Duncker', institutionId: 'waterloo', department: 'Biology', disciplines: ['genetics', 'molecular biology', 'cell biology'],
      researchAreas: ['DNA replication', 'molecular genetics'],
      description: 'Studies how DNA is copied when cells divide, and the molecular machinery that does it.',
      email: '', labName: '', profileUrl: '', techniques: [],
      recruitment: 'unknown', recruitmentNote: 'No recruitment information verified — you may email to inquire, but there is no confirmed opening.',
      source: SEED_SOURCE_PROFESSORS, verified: VERIFIED_PROFESSORS }
  ];

  var APPLICATION_STATUSES = ['interested', 'contacted', 'replied', 'closed'];
  var STATUS_LABELS = { interested: 'Interested', contacted: 'Contacted', replied: 'Replied', closed: 'Closed' };
  var RECRUITMENT_LABELS = { 'open-to-inquiries': 'Open to inquiries', 'unknown': 'Recruitment unknown', 'not-recruiting': 'Not recruiting' };
  var DISCIPLINES = ['biochemistry', 'molecular biology', 'cell biology', 'microbiology', 'genetics'];
  var RADII_KM = [25, 50, 100, 200, 500];

  function L() { return window.Labora; }
  function state() { return (L() && L().state) || {}; }
  function save() { if (L() && L().save) L().save(); }
  function toast(m) { if (L() && L().toast) L().toast(m); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function norm(s) { return String(s || '').trim().toLowerCase(); }

  /* ---------- pure: geography ---------- */

  function haversineKm(lat1, lng1, lat2, lng2) {
    var R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLng = (lng2 - lng1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function institutionById(id) { for (var i = 0; i < INSTITUTIONS.length; i++) if (INSTITUTIONS[i].id === id) return INSTITUTIONS[i]; return null; }
  function professorById(id) { for (var i = 0; i < PROFESSORS.length; i++) if (PROFESSORS[i].id === id) return PROFESSORS[i]; return null; }
  function professorsAt(institutionId) { return PROFESSORS.filter(function (p) { return p.institutionId === institutionId; }); }

  // Distance from a reference institution to every institution, sorted
  // nearest first. Straight-line distance from verified campus
  // coordinates — not a driving distance.
  function distancesFrom(fromId) {
    var from = institutionById(fromId);
    if (!from) return INSTITUTIONS.map(function (inst) { return { institution: inst, km: null }; });
    return INSTITUTIONS.map(function (inst) {
      return { institution: inst, km: inst.id === from.id ? 0 : haversineKm(from.lat, from.lng, inst.lat, inst.lng) };
    }).sort(function (a, b) { return a.km - b.km; });
  }

  // Text search across institution name / city / postal code, and
  // professor name / department / research area. A postal-code search
  // matches on the stored prefix (e.g. "M5S" finds Toronto).
  function filterInstitutions(query, discipline, maxKm, fromId) {
    var q = norm(query);
    var dists = distancesFrom(fromId);
    return dists.filter(function (d) {
      var inst = d.institution;
      if (typeof maxKm === 'number' && d.km !== null && d.km > maxKm) return false;
      if (discipline && professorsAt(inst.id).filter(function (p) { return p.disciplines.indexOf(discipline) !== -1; }).length === 0) return false;
      if (!q) return true;
      if (norm(inst.name).indexOf(q) !== -1 || norm(inst.city).indexOf(q) !== -1 || norm(inst.postalCode).indexOf(q) !== -1) return true;
      return professorsAt(inst.id).some(function (p) {
        return norm(p.name).indexOf(q) !== -1 || norm(p.department).indexOf(q) !== -1 ||
          p.researchAreas.some(function (a) { return norm(a).indexOf(q) !== -1; });
      });
    });
  }
  function filterProfessors(query, discipline, institutionId) {
    var q = norm(query);
    return PROFESSORS.filter(function (p) {
      if (institutionId && p.institutionId !== institutionId) return false;
      if (discipline && p.disciplines.indexOf(discipline) === -1) return false;
      if (!q) return true;
      var inst = institutionById(p.institutionId);
      return norm(p.name).indexOf(q) !== -1 || norm(p.department).indexOf(q) !== -1 ||
        (inst && norm(inst.name).indexOf(q) !== -1) ||
        p.researchAreas.some(function (a) { return norm(a).indexOf(q) !== -1; });
    });
  }

  // Seed audit: every seeded entry must carry a source and a
  // verification date, recruitment must never claim a vacancy, and no
  // techniques or contact details may appear without a source. Used by
  // tests; also run once at render time so a bad seed is visible.
  function validateSeed() {
    var problems = [];
    INSTITUTIONS.forEach(function (inst) {
      if (!inst.source || !inst.verified) problems.push('institution ' + inst.id + ' is missing a source or verification date');
      if (typeof inst.lat !== 'number' || typeof inst.lng !== 'number') problems.push('institution ' + inst.id + ' is missing verified coordinates');
      if (!inst.city || !inst.postalCode) problems.push('institution ' + inst.id + ' is missing city/postal code');
    });
    PROFESSORS.forEach(function (p) {
      if (!p.name || !p.institutionId || !p.department || !Array.isArray(p.researchAreas) || !p.researchAreas.length) problems.push('professor ' + p.id + ' is missing name, institution, department or research area');
      if (!institutionById(p.institutionId)) problems.push('professor ' + p.id + ' points at an unknown institution');
      if (!p.source || !p.verified) problems.push('professor ' + p.id + ' is missing a source or verification date');
      if (p.recruitment !== 'open-to-inquiries' && p.recruitment !== 'unknown' && p.recruitment !== 'not-recruiting') problems.push('professor ' + p.id + ' has an unrecognised recruitment status: ' + p.recruitment);
      if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) problems.push('professor ' + p.id + ' has a malformed email');
    });
    return problems;
  }

  /* ---------- pure: outreach drafter ---------- */

  function lastNameOf(displayName) {
    var parts = String(displayName || '').replace(/^Dr\.\s*/i, '').trim().split(/\s+/);
    return parts.length ? parts[parts.length - 1] : 'Professor';
  }
  // Builds an editable draft from the student's own profile. Missing
  // profile fields become visible [bracketed placeholders] — never
  // invented details. Labora does not send email.
  function buildOutreachDraft(profile, professor, opts) {
    profile = profile || {};
    opts = opts || {};
    var name = String(profile.name || '').trim() || '[Your full name]';
    var program = String(profile.program || '').trim() || '[Your program, e.g. Honours Molecular Biology & Genetics]';
    var university = String(profile.university || '').trim() || '[Your university]';
    var interests = String(profile.interests || '').trim();
    var purpose = opts.purpose || 'volunteer';
    var purposeLine = purpose === 'course' ? 'a research course placement (such as a 4th-year thesis or directed studies course)'
      : purpose === 'summer' ? 'a summer research position'
      : 'a volunteer research opportunity';
    var extra = String(opts.extra || '').trim();
    var prof = professor || {};
    var areas = Array.isArray(prof.researchAreas) && prof.researchAreas.length ? prof.researchAreas.join(', ') : 'your research';
    var subject = 'Undergraduate research inquiry — ' + program + ' student at ' + university;
    var body =
      'Dear Dr. ' + lastNameOf(prof.name) + ',\n\n' +
      'My name is ' + name + ', and I am an undergraduate student in ' + program + ' at ' + university + '. ' +
      'I am writing to ask whether there might be an opportunity for ' + purposeLine + ' in your lab.\n\n' +
      'I am interested in your work on ' + areas + '.' +
      (interests ? ' My own interests include ' + interests + '.' : '') + '\n\n' +
      (extra ? extra + '\n\n' : '') +
      'I have attached my resume and transcript for your consideration. I would be glad to discuss how I could contribute, and to learn what experience or coursework would be most useful before joining a lab.\n\n' +
      'Thank you for your time and consideration.\n\n' +
      'Kind regards,\n' + name + '\n' + program + ', ' + university;
    return { subject: subject, body: body, to: prof.email || '' };
  }

  /* ---------- pure: application tracker ---------- */

  function applications() {
    var s = state();
    if (!Array.isArray(s.radarApplications)) s.radarApplications = [];
    return s.radarApplications;
  }
  function normaliseApplication(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var prof = raw.professorId ? professorById(String(raw.professorId)) : null;
    var labText = String(raw.labText || '').trim().slice(0, 200);
    if (!prof && !labText) return null;
    var status = APPLICATION_STATUSES.indexOf(raw.status) !== -1 ? raw.status : 'interested';
    return {
      id: String(raw.id || ('app-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36))),
      professorId: prof ? prof.id : '',
      labText: prof ? '' : labText,
      status: status,
      notes: String(raw.notes || '').slice(0, 1000),
      dateAdded: String(raw.dateAdded || new Date().toISOString()),
      dateUpdated: String(raw.dateUpdated || new Date().toISOString())
    };
  }
  function addApplication(raw) {
    var app = normaliseApplication(raw);
    if (!app) return null;
    applications().unshift(app);
    save();
    return app;
  }
  function setApplicationStatus(id, status) {
    if (APPLICATION_STATUSES.indexOf(status) === -1) return false;
    var found = false;
    applications().forEach(function (a) {
      if (a.id === id) { a.status = status; a.dateUpdated = new Date().toISOString(); found = true; }
    });
    if (found) save();
    return found;
  }
  function deleteApplication(id) {
    var list = applications();
    var before = list.length;
    for (var i = list.length - 1; i >= 0; i--) if (list[i].id === id) list.splice(i, 1);
    if (list.length !== before) { save(); return true; }
    return false;
  }
  function applicationLabel(app) {
    var prof = app.professorId ? professorById(app.professorId) : null;
    if (prof) return prof.name + ' — ' + (institutionById(prof.institutionId) || {}).name;
    return app.labText || 'Untitled lab';
  }

  /* ---------- render ---------- */

  var ui = { query: '', discipline: '', radius: null, fromId: 'guelph', instFilter: '', draftProfId: '', draftPurpose: 'volunteer' };

  function defaultFromId() {
    try {
      var uni = norm((state().profile || {}).university || '');
      if (!uni) return 'guelph';
      for (var i = 0; i < INSTITUTIONS.length; i++) if (norm(INSTITUTIONS[i].name).indexOf(uni) !== -1 || uni.indexOf(norm(INSTITUTIONS[i].name)) !== -1) return INSTITUTIONS[i].id;
    } catch (e) { /* fall through */ }
    return 'guelph';
  }

  function professorCard(p) {
    var inst = institutionById(p.institutionId);
    return '<div class="card radar-prof">' +
      '<h3>' + esc(p.name) + '</h3>' +
      '<p><strong>' + esc(inst ? inst.name : '') + '</strong> · ' + esc(p.department) + (inst ? ' · ' + esc(inst.city) + ', ON' : '') + '</p>' +
      (p.labName ? '<p><strong>Lab:</strong> ' + esc(p.labName) + '</p>' : '<p class="muted">Lab name: not on file.</p>') +
      '<p><strong>Research:</strong> ' + esc(p.researchAreas.join(', ')) + '</p>' +
      '<p>' + esc(p.description) + '</p>' +
      '<p><strong>Techniques:</strong> ' + (p.techniques.length ? esc(p.techniques.join(', ')) : 'Not verified — Labora lists techniques only where they are confirmed on an official faculty page. Ask the lab.') + '</p>' +
      '<p><strong>Contact:</strong> ' + (p.email ? '<a href="mailto:' + esc(p.email) + '">' + esc(p.email) + '</a>' : 'No public email on file — find the lab through the university directory.') + '</p>' +
      (p.profileUrl ? '<p><a href="' + esc(p.profileUrl) + '" target="_blank" rel="noopener">Official faculty profile ↗</a></p>' : '<p class="muted">Official faculty profile link: not on file — search the university faculty directory.</p>') +
      '<p><span class="badge ' + (p.recruitment === 'open-to-inquiries' ? 'concept-sim' : 'concept-nosim') + '">' + esc(RECRUITMENT_LABELS[p.recruitment] || p.recruitment) + '</span></p>' +
      '<p class="muted">' + esc(p.recruitmentNote) + '</p>' +
      '<p class="muted"><small>Source: ' + esc(p.source) + ' · Last verified ' + esc(p.verified) + '</small></p>' +
      '<div class="row"><button class="btn" data-draft-prof="' + esc(p.id) + '">Draft an email to ' + esc(lastNameOf(p.name)) + ' →</button>' +
      '<button class="btn" data-track-prof="' + esc(p.id) + '">Track application</button></div>' +
      '</div>';
  }

  function render() {
    var host = $('radar');
    if (!host) return;
    var seedProblems = validateSeed();
    ui.fromId = ui.fromId || defaultFromId();
    var dists = filterInstitutions(ui.query, ui.discipline, ui.radius, ui.fromId);
    var profs = filterProfessors(ui.query, ui.discipline, ui.instFilter);
    var fromInst = institutionById(ui.fromId);

    var html =
      '<p class="muted">A secondary directory for finding labs to contact about undergraduate research — the Virtual Lab is still Labora\u2019s main job. ' +
      'Ontario and Canadian universities first. Every entry below is verified; anything Labora could not verify is left out and labelled as missing, not filled in.</p>' +
      '<div class="card"><h2>No confirmed vacancies</h2>' +
      '<p>There are <strong>no confirmed posted vacancies</strong> in this directory. Professors marked \u201cOpen to inquiries\u201d have indicated they consider undergraduate researchers — that is an invitation to email and ask, not an open position. Professors marked \u201cRecruitment unknown\u201d may still be worth contacting, but Labora has no information about whether they are taking students.</p></div>' +
      '<div class="card"><h2>About the map</h2>' +
      '<p class="muted">There is no interactive map in this version: Labora ships no map library and never loads one from the internet at runtime. Instead, universities are listed below with straight-line distances from a place you choose, computed from verified campus coordinates. Distances are \u201cas the crow flies\u201d, not driving distances.</p></div>';
    if (seedProblems.length) html += '<div class="card"><h2>Seed data problem</h2><p>' + esc(seedProblems.join('; ')) + '</p></div>';

    html += '<div class="card"><h2>Find a university or professor</h2>' +
      '<div class="form-stack">' +
      '<label>Search by city, university or postal code <input type="search" id="radar-query" maxlength="120" placeholder="e.g. Toronto, Guelph, M5S…" value="' + esc(ui.query) + '"></label>' +
      '<label>Discipline <select id="radar-discipline"><option value="">All disciplines</option>' +
      DISCIPLINES.map(function (d) { return '<option value="' + esc(d) + '"' + (ui.discipline === d ? ' selected' : '') + '>' + esc(d.charAt(0).toUpperCase() + d.slice(1)) + '</option>'; }).join('') + '</select></label>' +
      '<label>Distance from <select id="radar-from">' +
      INSTITUTIONS.map(function (inst) { return '<option value="' + esc(inst.id) + '"' + (ui.fromId === inst.id ? ' selected' : '') + '>' + esc(inst.name) + '</option>'; }).join('') + '</select></label>' +
      '<label>Within <select id="radar-radius"><option value="">Any distance</option>' +
      RADII_KM.map(function (r) { return '<option value="' + r + '"' + (ui.radius === r ? ' selected' : '') + '>' + r + ' km</option>'; }).join('') + '</select></label>' +
      '<label>Professors at <select id="radar-inst"><option value="">All universities</option>' +
      INSTITUTIONS.map(function (inst) { return '<option value="' + esc(inst.id) + '"' + (ui.instFilter === inst.id ? ' selected' : '') + '>' + esc(inst.name) + '</option>'; }).join('') + '</select></label>' +
      '</div></div>';

    html += '<h2>Universities (' + dists.length + ' of ' + INSTITUTIONS.length + ' verified)</h2>';
    if (!dists.length) html += '<p class="muted">No universities match that search or radius. Widen the radius or clear the search.</p>';
    html += '<div class="cards">' + dists.map(function (d) {
      var inst = d.institution, profsHere = professorsAt(inst.id);
      return '<div class="card"><h3>' + esc(inst.name) + '</h3>' +
        '<p>' + esc(inst.city) + ', ' + esc(inst.province) + ' · ' + esc(inst.postalCode) + '</p>' +
        '<p>' + (d.km === null ? 'Distance: unknown' : d.km === 0 ? 'Distance from ' + esc(fromInst ? fromInst.name : '') + ': 0 km (this is the reference point)' : 'Distance from ' + esc(fromInst ? fromInst.name : '') + ': ' + Math.round(d.km) + ' km straight-line') + '</p>' +
        '<p>' + profsHere.length + ' verified professor profile' + (profsHere.length === 1 ? '' : 's') + ' in this directory.</p>' +
        '<p class="muted"><small>Source: ' + esc(inst.source) + ' · Last verified ' + esc(inst.verified) + '</small></p></div>';
    }).join('') + '</div>';

    html += '<h2>Professors (' + profs.length + ' of ' + PROFESSORS.length + ' verified)</h2>';
    if (!profs.length) {
      html += '<div class="card"><h3>No verified professor profiles yet for this search</h3>' +
        '<p class="muted">Profiles are added only from official faculty pages. Labora does not invent professors, emails, techniques or openings — if no profile matches, the honest answer is that none is on file. Try clearing the discipline or university filter, or search a different research area.</p></div>';
    }
    html += '<div class="cards">' + profs.map(professorCard).join('') + '</div>';

    html += '<h2>Outreach email drafter</h2>' +
      '<div class="card"><p class="muted">Labora does not send email. The draft below is built from your Scientific Profile (edit it in My work → Scientific Profile) and is yours to edit, copy and send from your own email.</p>' +
      '<div class="form-stack">' +
      '<label>Professor <select id="radar-draft-prof">' +
      PROFESSORS.map(function (p) { return '<option value="' + esc(p.id) + '"' + (ui.draftProfId === p.id ? ' selected' : '') + '>' + esc(p.name) + ' — ' + esc((institutionById(p.institutionId) || {}).name || '') + '</option>'; }).join('') +
      '</select></label>' +
      '<label>Purpose <select id="radar-draft-purpose">' +
      '<option value="volunteer"' + (ui.draftPurpose === 'volunteer' ? ' selected' : '') + '>Volunteer research opportunity</option>' +
      '<option value="summer"' + (ui.draftPurpose === 'summer' ? ' selected' : '') + '>Summer research position</option>' +
      '<option value="course"' + (ui.draftPurpose === 'course' ? ' selected' : '') + '>Research course placement</option>' +
      '</select></label>' +
      '<label>Anything to add (optional) <textarea id="radar-draft-extra" rows="2" placeholder="e.g. I completed MICR*2420 and the Tiny Earth project…"></textarea></label>' +
      '<div class="row"><button class="btn primary" id="radar-draft-build" type="button">Build draft</button></div>' +
      '<div id="radar-draft-out"></div>' +
      '</div></div>';

    html += '<h2>Application tracker</h2><div id="radar-apps"></div>';
    host.innerHTML = html;
    bindControls();
    renderApps();
    // A built draft survives re-renders (e.g. typing in the search box
    // rebuilds the lists above it) — restore it from ui.draft.
    if (ui.draft) renderDraftOutFrom(ui.draft);
  }

  function renderDraftOut() {
    var out = $('radar-draft-out');
    if (!out) return;
    var prof = professorById(ui.draftProfId) || PROFESSORS[0];
    ui.draftProfId = prof.id;
    var extraEl = $('radar-draft-extra');
    var draft = buildOutreachDraft((state().profile || {}), prof, { purpose: ui.draftPurpose, extra: extraEl ? extraEl.value : '' });
    ui.draft = { to: draft.to, subject: draft.subject, body: draft.body, profId: prof.id };
    renderDraftOutFrom(draft);
  }
  function renderDraftOutFrom(draft) {
    var out = $('radar-draft-out');
    if (!out) return;
    out.innerHTML =
      '<label>To <input type="text" readonly value="' + esc(draft.to || '(no email on file — find the address on the university directory)') + '"></label>' +
      '<label>Subject <input type="text" id="radar-draft-subject" value="' + esc(draft.subject) + '"></label>' +
      '<label>Draft — edit before sending <textarea id="radar-draft-body" rows="14">' + esc(draft.body) + '</textarea></label>' +
      '<div class="row"><button class="btn" id="radar-draft-copy" type="button">Copy draft</button>' +
      '<button class="btn" id="radar-draft-track" type="button">Add to application tracker</button></div>' +
      '<p class="muted">Check every detail before sending — especially the professor\u2019s name, your program and university, and anything in [brackets], which Labora could not fill in from your profile.</p>';
    var copyBtn = $('radar-draft-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      var body = $('radar-draft-body'), subj = $('radar-draft-subject');
      var text = (subj ? 'Subject: ' + subj.value + '\n\n' : '') + (body ? body.value : '');
      function done() { toast('Draft copied — paste it into your own email.'); }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
      else { fallbackCopy(text); done(); }
    });
    var trackBtn = $('radar-draft-track');
    if (trackBtn) trackBtn.addEventListener('click', function () {
      var profId = (ui.draft && ui.draft.profId) || '';
      if (!profId) { toast('Choose a professor first.'); return; }
      var added = addApplication({ professorId: profId, status: 'interested' });
      if (added) { toast('Added to application tracker as Interested.'); renderApps(); }
    });
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) { /* clipboard unavailable */ }
  }

  function renderApps() {
    var host = $('radar-apps');
    if (!host) return;
    var list = applications();
    var html = '<div class="card"><p class="muted">Saved to your account like the rest of your Labora data. Statuses: Interested → Contacted → Replied → Closed.</p>' +
      '<div class="form-stack">' +
      '<label>Add a lab <select id="radar-app-prof"><option value="">— choose a professor, or type a lab below —</option>' +
      PROFESSORS.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' — ' + esc((institutionById(p.institutionId) || {}).name || '') + '</option>'; }).join('') + '</select></label>' +
      '<label>Or another lab (name / university) <input type="text" id="radar-app-lab" maxlength="200" placeholder="e.g. Dr. Smith\u2019s lab, University of Ottawa"></label>' +
      '<div class="row"><button class="btn primary" id="radar-app-add" type="button">Add application</button></div>' +
      '</div>';
    if (!list.length) html += '<p class="muted">No applications tracked yet.</p>';
    html += '<ul>' + list.map(function (a) {
      return '<li><strong>' + esc(applicationLabel(a)) + '</strong> — ' +
        '<select data-app-status="' + esc(a.id) + '">' +
        APPLICATION_STATUSES.map(function (s) { return '<option value="' + s + '"' + (a.status === s ? ' selected' : '') + '>' + esc(STATUS_LABELS[s]) + '</option>'; }).join('') + '</select>' +
        ' <small class="muted">added ' + esc(String(a.dateAdded || '').slice(0, 10)) + '</small>' +
        ' <button class="btn" data-app-del="' + esc(a.id) + '" type="button">Remove</button>' +
        (a.notes ? '<br><span class="muted">' + esc(a.notes) + '</span>' : '') + '</li>';
    }).join('') + '</ul></div>';
    host.innerHTML = html;
    var addBtn = $('radar-app-add');
    if (addBtn) addBtn.addEventListener('click', function () {
      var profSel = $('radar-app-prof'), labEl = $('radar-app-lab');
      var added = addApplication({ professorId: profSel ? profSel.value : '', labText: labEl ? labEl.value : '', status: 'interested' });
      if (!added) { toast('Choose a professor or type a lab name first.'); return; }
      toast('Application added as Interested.');
      renderApps();
    });
    host.querySelectorAll('[data-app-status]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        if (setApplicationStatus(sel.getAttribute('data-app-status'), sel.value)) toast('Status updated to ' + (STATUS_LABELS[sel.value] || sel.value) + '.');
      });
    });
    host.querySelectorAll('[data-app-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { deleteApplication(btn.getAttribute('data-app-del')); renderApps(); });
    });
  }

  function bindControls() {
    var q = $('radar-query'), d = $('radar-discipline'), r = $('radar-radius'), f = $('radar-from'), inst = $('radar-inst');
    if (q) q.addEventListener('input', function () { ui.query = q.value; render(); var nq = $('radar-query'); if (nq) { nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); } });
    if (d) d.addEventListener('change', function () { ui.discipline = d.value; render(); });
    if (r) r.addEventListener('change', function () { ui.radius = r.value ? Number(r.value) : null; render(); });
    if (f) f.addEventListener('change', function () { ui.fromId = f.value; render(); });
    if (inst) inst.addEventListener('change', function () { ui.instFilter = inst.value; render(); });
    var dp = $('radar-draft-prof'), dpu = $('radar-draft-purpose');
    if (dp) dp.addEventListener('change', function () { ui.draftProfId = dp.value; });
    if (dpu) dpu.addEventListener('change', function () { ui.draftPurpose = dpu.value; });
    var build = $('radar-draft-build');
    if (build) build.addEventListener('click', renderDraftOut);
    var host = $('radar');
    if (host) host.querySelectorAll('[data-draft-prof]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.draftProfId = btn.getAttribute('data-draft-prof');
        var sel = $('radar-draft-prof');
        if (sel) sel.value = ui.draftProfId;
        renderDraftOut();
        var out = $('radar-draft-out');
        if (out && out.scrollIntoView) out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    if (host) host.querySelectorAll('[data-track-prof]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var added = addApplication({ professorId: btn.getAttribute('data-track-prof'), status: 'interested' });
        if (added) { toast('Added to application tracker as Interested.'); renderApps(); }
      });
    });
  }

  window.LaboraRadar = {
    render: render,
    INSTITUTIONS: INSTITUTIONS, PROFESSORS: PROFESSORS,
    APPLICATION_STATUSES: APPLICATION_STATUSES, STATUS_LABELS: STATUS_LABELS,
    RECRUITMENT_LABELS: RECRUITMENT_LABELS,
    haversineKm: haversineKm, distancesFrom: distancesFrom,
    filterInstitutions: filterInstitutions, filterProfessors: filterProfessors,
    validateSeed: validateSeed, institutionById: institutionById, professorById: professorById,
    buildOutreachDraft: buildOutreachDraft, lastNameOf: lastNameOf,
    normaliseApplication: normaliseApplication, addApplication: addApplication,
    setApplicationStatus: setApplicationStatus, deleteApplication: deleteApplication,
    applications: applications, applicationLabel: applicationLabel
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraRadar;
})();
