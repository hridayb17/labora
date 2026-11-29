/* Labora — Scientific Skill Profiles (Phase 4, part 5).
   Extends the Scientific Profile (work.js) into a skill profile.
   Vanilla JS, no Lab AI, no fake data.
   The one rule that governs everything here: skill progress is
   computed ONLY from recorded activity already in Labora.state —
   instruments used (progress.recentInstruments + saved instrument
   readings in the Notebook), Play Lab games completed (Notebook
   entries titled "<game> — Play Lab result"), guided experiments
   completed (Notebook entries titled "<experiment> — result"),
   assessments taken (progress.examHistory), and courses in My
   Courses. With no recorded activity, every skill shows level 0
   ("No recorded activity yet") — never invented progress.
   Virtual vs real is kept separate throughout: everything Labora
   measures is labelled "Virtual practice only". Real physical lab
   experience is a section the student writes in their own words in
   the profile form, labelled "Self-reported — not verified by Labora".
   Nothing here is an accredited qualification, and both the profile
   and the printable portfolio say so.
   Exposes window.LaboraSkills = { computeSkillProfile, renderInto,
   portfolioHtml, printPortfolio, SKILL_TREES }.
*/
(function () {
  'use strict';

  // Game titles as they appear in Play Lab Notebook entries
  // ("<title> — Play Lab result"); must match playlab.js GAMES.
  var GAME_TITLES = {
    'Titration': 'titration', 'Micropipette': 'pipette',
    'Gel Electrophoresis': 'gel', 'Spectrophotometer': 'spectro',
    'Gram Staining': 'gram', 'PCR Setup': 'pcr',
    'DNA Extraction': 'extraction', 'Centrifuge Balancing': 'centrifuge',
    'Serial Dilution & Plating': 'dilution', 'Bradford Standard Curve': 'bradford'
  };

  // Skill trees. Each tree lists where its evidence comes from:
  // instruments (registry ids), Play Lab games (ids above), guided
  // experiments (matched by Notebook title keywords) and assessment
  // topics (exams.js byTopic keys). A tree with no recorded evidence
  // in any of its sources shows level 0.
  var SKILL_TREES = [
    { id: 'pipetting', name: 'Pipetting', instruments: ['pipette'], games: ['pipette', 'bradford'],
      experimentKeywords: ['Serial Dilution', 'Plasmid DNA Isolation', 'Bradford Protein Assay', 'Quantitative PCR', 'PCR & Gel', 'Bacterial Transformation', 'DNA Purity'], topics: [] },
    { id: 'microscopy', name: 'Microscopy', instruments: ['microscope'], games: ['gram'],
      experimentKeywords: ['Gram Staining'], topics: [] },
    { id: 'gel', name: 'Gel electrophoresis', instruments: ['gel'], games: ['gel'],
      experimentKeywords: ['PCR & Gel Electrophoresis', 'Restriction Mapping'], topics: [] },
    { id: 'spectrophotometry', name: 'Spectrophotometry', instruments: ['spectro'], games: ['spectro', 'bradford'],
      experimentKeywords: ['DNA Purity', 'Bradford Protein Assay'], topics: [] },
    { id: 'titration', name: 'Titration & pH', instruments: ['titration', 'phmeter'], games: ['titration'],
      experimentKeywords: [], topics: [] },
    { id: 'pcr', name: 'PCR & qPCR', instruments: ['pcr'], games: ['pcr', 'extraction'],
      experimentKeywords: ['Quantitative PCR', 'PCR & Gel Electrophoresis'], topics: [] },
    { id: 'sample-prep', name: 'Centrifugation & sample prep', instruments: ['centrifuge'], games: ['centrifuge', 'extraction'],
      experimentKeywords: ['Plasmid DNA Isolation', 'Serial Dilution'], topics: [] },
    { id: 'data-analysis', name: 'Data analysis', instruments: [], games: [],
      experimentKeywords: ['Restriction Mapping', 'Bradford Protein Assay', 'Enzyme Kinetics', 'Serial Dilution'],
      topics: ['results', 'calculations', 'graphs'], resultNotes: true },
    { id: 'lab-safety', name: 'Lab safety', instruments: [], games: [],
      experimentKeywords: [], topics: ['safety'], quizOnly: true }
  ];

  var LEVEL_LABELS = [
    'No recorded activity yet',
    'Introduced — tried once in simulation',
    'Practising — a few recorded activities',
    'Confident in simulation — regular recorded practice'
  ];

  function L() { return window.Labora; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function state() { return (L() && L().state) || {}; }
  function toast(m) { if (L() && L().toast) L().toast(m); }

  function progressOf(st) {
    return (st && st.progress && typeof st.progress === 'object') ? st.progress : {};
  }
  function notesOf(st) { return (st && Array.isArray(st.notes)) ? st.notes : []; }
  function examHistoryOf(st) {
    var p = progressOf(st);
    return Array.isArray(p.examHistory) ? p.examHistory : [];
  }
  function registryInstruments() {
    try { return (window.LaboraRegistry && Array.isArray(window.LaboraRegistry.INSTRUMENTS)) ? window.LaboraRegistry.INSTRUMENTS : []; }
    catch (e) { return []; }
  }
  function coursesOf() {
    try {
      if (window.LaboraCourses && typeof window.LaboraCourses.list === 'function') {
        var list = window.LaboraCourses.list();
        return Array.isArray(list) ? list : [];
      }
    } catch (e) { /* courses unavailable — show none, never invent */ }
    return [];
  }

  // Evidence gathered from recorded activity only. Returns
  // { instrumentsUsed: {id: count}, gamesPlayed: {id: count},
  //   experimentsDone: [{title, date}], assessments: [...],
  //   resultNotes: n }.
  function collectEvidence(st) {
    var notes = notesOf(st);
    var p = progressOf(st);
    var instrumentsUsed = {};
    (Array.isArray(p.recentInstruments) ? p.recentInstruments : []).forEach(function (id) {
      if (typeof id === 'string' && id) instrumentsUsed[id] = (instrumentsUsed[id] || 0) + 1;
    });
    var regByName = {};
    registryInstruments().forEach(function (rec) { if (rec && rec.name) regByName[rec.name] = rec.id; });
    var gamesPlayed = {};
    var experimentsDone = [];
    var resultNotes = 0;
    notes.forEach(function (n) {
      if (!n || typeof n.title !== 'string') return;
      var title = n.title;
      Object.keys(regByName).forEach(function (name) {
        if (title.indexOf(name + ' — ') === 0) {
          var id = regByName[name];
          instrumentsUsed[id] = Math.max(instrumentsUsed[id] || 0, 1);
        }
      });
      if (title.slice(-' — Play Lab result'.length) === ' — Play Lab result') {
        var gameTitle = title.slice(0, -' — Play Lab result'.length);
        var gid = GAME_TITLES[gameTitle];
        if (gid) gamesPlayed[gid] = (gamesPlayed[gid] || 0) + 1;
      }
      if (title.slice(-' — result'.length) === ' — result' && title.indexOf(' — Play Lab result') === -1) {
        experimentsDone.push({ title: title.slice(0, -' — result'.length), date: n.date || n.createdAt || '' });
      }
      if (title.indexOf('Results Analyzer — ') === 0) resultNotes++;
    });
    return {
      instrumentsUsed: instrumentsUsed,
      gamesPlayed: gamesPlayed,
      experimentsDone: experimentsDone,
      assessments: examHistoryOf(st),
      resultNotes: resultNotes
    };
  }

  function levelFor(count) {
    if (!count) return 0;
    if (count === 1) return 1;
    if (count <= 3) return 2;
    return 3;
  }

  function computeSkillProfile(st, opts) {
    st = st || state();
    opts = opts || {};
    var ev = collectEvidence(st);
    var xp = typeof st.xp === 'number' && isFinite(st.xp) ? st.xp : 0;
    var level = 1 + Math.floor(xp / 100);
    var instName = {};
    registryInstruments().forEach(function (rec) { if (rec && rec.id) instName[rec.id] = rec.name; });
    var gameName = {};
    Object.keys(GAME_TITLES).forEach(function (t) { gameName[GAME_TITLES[t]] = t; });

    var skills = SKILL_TREES.map(function (tree) {
      var evidence = [];
      var activityCount = 0;
      tree.instruments.forEach(function (id) {
        if (ev.instrumentsUsed[id]) {
          activityCount++;
          evidence.push({ kind: 'instrument', label: 'Used the ' + (instName[id] || id) + ' in the Virtual Lab' + (ev.instrumentsUsed[id] > 1 ? ' (' + ev.instrumentsUsed[id] + ' recorded uses)' : '') });
        }
      });
      tree.games.forEach(function (id) {
        if (ev.gamesPlayed[id]) {
          activityCount++;
          evidence.push({ kind: 'game', label: 'Completed the Play Lab game \u201c' + (gameName[id] || id) + '\u201d' + (ev.gamesPlayed[id] > 1 ? ' ×' + ev.gamesPlayed[id] : '') });
        }
      });
      var seenExp = {};
      ev.experimentsDone.forEach(function (e) {
        if (seenExp[e.title]) return;
        if (tree.experimentKeywords.some(function (kw) { return e.title.indexOf(kw) !== -1; })) {
          seenExp[e.title] = true;
          activityCount++;
          evidence.push({ kind: 'experiment', label: 'Completed the guided experiment \u201c' + e.title + '\u201d' });
        }
      });
      if (tree.resultNotes && ev.resultNotes) {
        activityCount++;
        evidence.push({ kind: 'results', label: 'Analysed real results with the Results Analyzer (' + ev.resultNotes + ' saved)' });
      }
      var topicAssessments = 0;
      ev.assessments.forEach(function (a) {
        var byTopic = (a && a.byTopic) || {};
        if (tree.topics.some(function (t) { return byTopic[t] && byTopic[t].total; })) topicAssessments++;
      });
      if (topicAssessments) {
        activityCount++;
        evidence.push({ kind: 'assessment', label: topicAssessments + ' assessment' + (topicAssessments === 1 ? '' : 's') + ' covering ' + tree.topics.join(', ') + (tree.quizOnly ? ' (quiz knowledge only — no practical safety activity is recorded in Labora)' : '') });
      }
      var lvl = levelFor(activityCount);
      return {
        id: tree.id, name: tree.name, level: lvl,
        levelLabel: LEVEL_LABELS[lvl],
        evidence: evidence, evidenceCount: activityCount,
        virtualOnly: true,
        quizOnly: !!tree.quizOnly
      };
    });

    var distinctInstruments = Object.keys(ev.instrumentsUsed).length;
    var distinctGames = Object.keys(ev.gamesPlayed).length;
    var distinctExperiments = {};
    ev.experimentsDone.forEach(function (e) { distinctExperiments[e.title] = true; });
    var distinctExperimentCount = Object.keys(distinctExperiments).length;
    var bestPct = 0;
    ev.assessments.forEach(function (a) { if (a && typeof a.pct === 'number' && a.pct > bestPct) bestPct = a.pct; });
    var courseList = opts.courses || coursesOf();
    var milestones = [
      { id: 'first-instrument', label: 'First instrument used', achieved: distinctInstruments >= 1, detail: distinctInstruments + ' instrument' + (distinctInstruments === 1 ? '' : 's') + ' used' },
      { id: 'five-instruments', label: 'Five instruments used', achieved: distinctInstruments >= 5, detail: distinctInstruments + ' of ' + registryInstruments().length + ' instruments used' },
      { id: 'first-game', label: 'First Play Lab game completed', achieved: distinctGames >= 1, detail: distinctGames + ' game' + (distinctGames === 1 ? '' : 's') + ' completed' },
      { id: 'five-games', label: 'Five Play Lab games completed', achieved: distinctGames >= 5, detail: distinctGames + ' of ' + Object.keys(GAME_TITLES).length + ' games completed' },
      { id: 'first-experiment', label: 'First guided experiment completed', achieved: distinctExperimentCount >= 1, detail: distinctExperimentCount + ' experiment' + (distinctExperimentCount === 1 ? '' : 's') + ' completed' },
      { id: 'first-assessment', label: 'First assessment taken', achieved: ev.assessments.length >= 1, detail: ev.assessments.length + ' assessment' + (ev.assessments.length === 1 ? '' : 's') + ' taken' },
      { id: 'assessment-80', label: 'Scored 80%+ on an assessment', achieved: bestPct >= 80, detail: ev.assessments.length ? ('best score ' + bestPct + '%') : 'no assessments taken yet' },
      { id: 'xp-100', label: 'Earned 100 XP', achieved: xp >= 100, detail: xp + ' XP' },
      { id: 'first-course', label: 'First course workspace created', achieved: courseList.length >= 1, detail: courseList.length + ' course' + (courseList.length === 1 ? '' : 's') + ' in My Courses' }
    ];

    var courses = courseList.map(function (c) {
      var assessmentsHere = ev.assessments.filter(function (a) { return a && a.courseId && a.courseId === c.id; });
      return {
        id: c.id || '', name: c.name || c.code || 'Untitled course', code: c.code || '',
        sessions: Array.isArray(c.sessions) ? c.sessions.length : 0,
        manuals: Array.isArray(c.manualIds) ? c.manualIds.length : 0,
        labs: Array.isArray(c.labs) ? c.labs.length : 0,
        assessments: assessmentsHere.length
      };
    });

    return {
      xp: xp, level: level,
      skills: skills,
      milestones: milestones,
      assessments: {
        total: ev.assessments.length,
        bestPct: bestPct,
        list: ev.assessments.map(function (a) {
          return { date: a.date || '', mode: a.mode || '', title: a.title || '', score: a.score, max: a.max, pct: a.pct, courseId: a.courseId || '' };
        })
      },
      courses: courses,
      totals: {
        instruments: distinctInstruments, games: distinctGames,
        experiments: distinctExperimentCount, assessments: ev.assessments.length
      },
      hasActivity: distinctInstruments + distinctGames + distinctExperimentCount + ev.assessments.length > 0,
      realLabExperience: String(((st.profile || {}).realLabExperience) || '')
    };
  }

  /* ---------- render ---------- */

  function skillCard(s) {
    var bar = '';
    for (var i = 1; i <= 3; i++) bar += '<span aria-hidden="true" style="display:inline-block;width:22px;height:8px;border-radius:4px;margin-right:4px;background:' + (s.level >= i ? '#46E8B1' : 'var(--hatch-widget-border, #ccc)') + '"></span>';
    return '<div class="card"><h3>' + esc(s.name) + '</h3>' +
      '<p>' + bar + '<strong> ' + esc(s.levelLabel) + '</strong></p>' +
      '<p class="muted">Virtual practice only — not demonstrated practical skill.</p>' +
      (s.evidence.length
        ? '<ul>' + s.evidence.map(function (e) { return '<li>' + esc(e.label) + '</li>'; }).join('') + '</ul>'
        : '<p class="muted">No recorded activity yet for this skill. Use the matching instrument, game or experiment and it will appear here.</p>') +
      '</div>';
  }

  function renderInto(host) {
    if (!host) return;
    var prof = computeSkillProfile();
    var p = state().profile || {};
    var html =
      '<h3>Skill profile</h3>' +
      '<p class="muted">Computed only from your recorded Labora activity — instruments used, Play Lab games and guided experiments completed, and assessments taken. ' +
      (prof.hasActivity ? '' : 'You have no recorded activity yet, so every skill below shows \u201cNo recorded activity yet\u201d. That is the honest starting point — do a lab and it will change.') + '</p>' +
      '<p><strong>' + prof.xp + ' XP · Level ' + prof.level + '</strong> · ' +
      prof.totals.instruments + ' instruments · ' + prof.totals.games + ' games · ' +
      prof.totals.experiments + ' experiments · ' + prof.totals.assessments + ' assessments</p>' +
      '<div class="cards">' + prof.skills.map(skillCard).join('') + '</div>' +
      '<h3>Achievement milestones</h3>' +
      '<ul>' + prof.milestones.map(function (m) {
        return '<li>' + (m.achieved ? '✓ ' : '○ ') + '<strong>' + esc(m.label) + '</strong> — ' + esc(m.detail) + '</li>';
      }).join('') + '</ul>' +
      '<h3>Course progress</h3>' +
      (prof.courses.length
        ? '<ul>' + prof.courses.map(function (c) {
          return '<li><strong>' + esc(c.name) + '</strong>' + (c.code ? ' (' + esc(c.code) + ')' : '') + ' — ' + c.sessions + ' sessions, ' + c.manuals + ' manuals, ' + c.labs + ' labs, ' + c.assessments + ' assessments</li>';
        }).join('') + '</ul>'
        : '<p class="muted">No courses in My Courses yet.</p>') +
      '<h3>Assessment history</h3>' +
      (prof.assessments.list.length
        ? '<ul>' + prof.assessments.list.map(function (a) {
          return '<li>' + esc(String(a.date || '').slice(0, 10)) + ' — ' + esc(a.title || a.mode || 'Assessment') + ': ' + esc(String(a.score)) + '/' + esc(String(a.max)) + ' (' + esc(String(a.pct)) + '%)</li>';
        }).join('') + '</ul><p><a href="#" id="skill-goto-exams">See full history in Practice &amp; Assessments →</a></p>'
        : '<p class="muted">No assessments completed yet. Your results will appear here when you take one.</p>') +
      '<h3>Real physical lab experience (self-reported)</h3>' +
      '<p class="muted">What you have actually done in a real laboratory, in your own words. Labora does not verify this — it is your own account, clearly marked as self-reported, and it is kept separate from your virtual Labora activity above.</p>' +
      (prof.realLabExperience
        ? '<p>' + esc(prof.realLabExperience).replace(/\n/g, '<br>') + '</p>'
        : '<p class="muted">Nothing recorded yet. Add it in the profile form above — for example, course labs you have completed, techniques you have used for real, and any research or volunteer lab work.</p>') +
      '<p class="muted"><strong>This profile is a learning portfolio, not an accredited qualification.</strong> Virtual Labora activity is educational simulation; it is not proof of physical lab competency and is not certified by Labora or any institution.</p>' +
      '<div class="row"><button class="btn primary" id="skill-print" type="button">Print / save as PDF (portfolio)</button></div>';
    host.innerHTML = html;
    var printBtn = document.getElementById('skill-print');
    if (printBtn) printBtn.addEventListener('click', printPortfolio);
    var gotoExams = document.getElementById('skill-goto-exams');
    if (gotoExams) gotoExams.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (L() && L().show) L().show('learn', 'exams');
    });
    // Keep the section reachable from the profile form's save: re-render
    // is driven by LaboraWork.render(); nothing else to bind here.
    void p;
  }

  /* ---------- portfolio export ---------- */

  function portfolioHtml(prof, profile) {
    prof = prof || computeSkillProfile();
    profile = profile || (state().profile || {});
    var rows = prof.skills.map(function (s) {
      return '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.levelLabel) + '</td><td>' +
        (s.evidence.length ? esc(s.evidence.map(function (e) { return e.label; }).join('; ')) : 'No recorded activity yet') + '</td></tr>';
    }).join('');
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Labora learning portfolio — ' + esc(profile.name || 'Student') + '</title>' +
      '<style>body{font-family:sans-serif;max-width:800px;margin:24px auto;padding:0 16px;color:#111}h1{font-size:22px}h2{font-size:16px;margin-top:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px;text-align:left;font-size:13px}.muted{color:#555}.box{border:1px solid #999;padding:12px;margin:12px 0}</style></head><body>' +
      '<h1>Labora learning portfolio</h1>' +
      '<p><strong>' + esc(profile.name || 'Student') + '</strong>' + (profile.program ? ' · ' + esc(profile.program) : '') + (profile.university ? ' · ' + esc(profile.university) : '') + '</p>' +
      '<p>' + prof.xp + ' XP · Level ' + prof.level + ' · ' + prof.totals.instruments + ' instruments · ' + prof.totals.games + ' games · ' + prof.totals.experiments + ' experiments · ' + prof.totals.assessments + ' assessments</p>' +
      '<div class="box"><strong>This is a learning portfolio, not an accredited qualification.</strong> Virtual Labora activity is educational simulation; it is not proof of physical lab competency and is not certified by Labora or any institution.</div>' +
      '<h2>Skills (virtual practice only)</h2>' +
      '<table><tr><th>Skill</th><th>Level</th><th>Evidence (recorded Labora activity only)</th></tr>' + rows + '</table>' +
      '<h2>Achievement milestones</h2><ul>' + prof.milestones.map(function (m) { return '<li>' + (m.achieved ? 'Achieved' : 'Not yet') + ': ' + esc(m.label) + ' — ' + esc(m.detail) + '</li>'; }).join('') + '</ul>' +
      '<h2>Course progress</h2>' +
      (prof.courses.length ? '<ul>' + prof.courses.map(function (c) { return '<li>' + esc(c.name) + ' — ' + c.sessions + ' sessions, ' + c.manuals + ' manuals, ' + c.labs + ' labs, ' + c.assessments + ' assessments</li>'; }).join('') + '</ul>' : '<p class="muted">No courses in My Courses yet.</p>') +
      '<h2>Assessment history</h2>' +
      (prof.assessments.list.length ? '<ul>' + prof.assessments.list.map(function (a) { return '<li>' + esc(String(a.date || '').slice(0, 10)) + ' — ' + esc(a.title || a.mode || 'Assessment') + ': ' + esc(String(a.score)) + '/' + esc(String(a.max)) + ' (' + esc(String(a.pct)) + '%)</li>'; }).join('') + '</ul>' : '<p class="muted">No assessments completed yet.</p>') +
      '<h2>Real physical lab experience (self-reported — not verified by Labora)</h2>' +
      (prof.realLabExperience ? '<p>' + esc(prof.realLabExperience).replace(/\n/g, '<br>') + '</p>' : '<p class="muted">Nothing recorded.</p>') +
      '<p class="muted">Generated from Labora on ' + new Date().toISOString().slice(0, 10) + '. Skills are computed only from recorded Labora activity; the self-reported section is the student\u2019s own account.</p>' +
      '</body></html>';
  }

  function printPortfolio() {
    try {
      var w = window.open('', '_blank');
      if (!w || !w.document) { toast('Pop-up blocked — allow pop-ups for this site to export the portfolio.'); return false; }
      w.document.write(portfolioHtml());
      w.document.close();
      w.focus();
      setTimeout(function () { try { w.print(); } catch (e) { /* print cancelled */ } }, 100);
      return true;
    } catch (e) { toast('Could not open the portfolio view.'); return false; }
  }

  window.LaboraSkills = {
    renderInto: renderInto,
    computeSkillProfile: computeSkillProfile,
    collectEvidence: collectEvidence,
    portfolioHtml: portfolioHtml,
    printPortfolio: printPortfolio,
    SKILL_TREES: SKILL_TREES,
    LEVEL_LABELS: LEVEL_LABELS,
    GAME_TITLES: GAME_TITLES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraSkills;
})();
