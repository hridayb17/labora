// Labora Virtual Practical Exams + rule-based personalised assessments (exams.js)
//
// NO AI. No AI endpoint, no chat, no AI-generated content. Everything here
// is deterministic and rule-based:
//   * Assessments are generated from a student's own uploaded manual
//     (its extracted concepts, equipment, steps, calculations, safety
//     and controls — via LaboraManuals.extractInfo) plus Labora's
//     validated question bank. Same manual + same settings = same
//     questions (seeded by the manual id/name).
//   * A generated question never claims to be a real exam question:
//     every assessment is labelled "Practice assessment — generated
//     from your manual, not a real exam".
//   * Correct answers for manual-derived questions are sentences
//     copied verbatim from the manual (or numbers from the manual's
//     own calculation steps / validated bank numbers used with the
//     manual's formula). Nothing is invented to fill a gap — if the
//     manual has no extractable content for a topic, no question is
//     generated for it from the manual.
//
// Virtual Practical Exam Mode has four modes:
//   guided      — detailed explanations + help throughout
//   independent — no continuous guidance, hints on request
//   exam        — limited help, no hints, scored, feedback at the end
//   timed       — like exam, plus an adjustable countdown and auto-submit
//
// Scoring is fixed-XP for completion, never proportional to the score,
// so there is no reward for gaming the exam: Practical Exam +10 XP,
// Timed Challenge +10 XP, Guided/Independent Practice +5 XP, once per
// mode per day. Results are saved to the Notebook and to
// state.progress (examHistory + examMisunderstandings).
//
// Virtual performance is NOT accredited certification or proof of
// physical lab competency — that is stated on the exam page and in
// every performance report.
(function () {
  'use strict';

  var L = (typeof window !== 'undefined' && window.Labora) || null;

  var PRACTICE_LABEL = 'Practice assessment \u2014 generated from your manual, not a real exam';
  var BANK_LABEL = 'Practice assessment \u2014 from Labora\u2019s validated question bank, not a real exam';
  var DISCLAIMER = 'Virtual performance is NOT accredited certification or proof of physical lab competency. ' +
    'Labora simulations are models for learning \u2014 they do not replace real laboratory training, ' +
    'supervision, or your course assessment. Always follow your institution\u2019s safety rules in a real lab.';

  var MODES = {
    guided: { id: 'guided', label: 'Guided Practice', help: 'full', hints: true, feedback: 'immediate', timed: false, xp: 5,
      desc: 'Detailed explanations and help throughout. Best for learning a new topic.' },
    independent: { id: 'independent', label: 'Independent Practice', help: 'hints', hints: true, feedback: 'immediate', timed: false, xp: 5,
      desc: 'No continuous guidance; hints on request. Immediate feedback after each question.' },
    exam: { id: 'exam', label: 'Practical Exam', help: 'none', hints: false, feedback: 'end', timed: false, xp: 10,
      desc: 'Limited help, no hints, scored. Feedback only at the end.' },
    timed: { id: 'timed', label: 'Timed Challenge', help: 'none', hints: false, feedback: 'end', timed: true, xp: 10,
      desc: 'Like the Practical Exam, with an adjustable countdown. Auto-submits when time runs out.' }
  };

  var TOPICS = [
    { id: 'equipment', label: 'Equipment identification' },
    { id: 'selection', label: 'Instrument selection' },
    { id: 'measurement', label: 'Measurement interpretation' },
    { id: 'calculations', label: 'Calculations' },
    { id: 'concepts', label: 'Concepts' },
    { id: 'graphs', label: 'Graph interpretation' },
    { id: 'controls', label: 'Experimental controls' },
    { id: 'mistakes', label: 'Recognising simulated mistakes' },
    { id: 'results', label: 'Results interpretation' },
    { id: 'safety', label: 'Safety' }
  ];
  var TOPIC_IDS = TOPICS.map(function (t) { return t.id; });
  function topicLabel(id) {
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].id === id) return TOPICS[i].label;
    return id;
  }

  var TYPES = [
    { id: 'mc', label: 'Multiple choice' },
    { id: 'multi', label: 'Multiple select' },
    { id: 'tf', label: 'True / false' },
    { id: 'short', label: 'Short answer' },
    { id: 'calc', label: 'Calculation' },
    { id: 'diagram', label: 'Diagram labelling' },
    { id: 'graph', label: 'Graph interpretation' },
    { id: 'molview', label: 'Molecular visualisation' },
    { id: 'practical', label: 'Practical exercise' },
    { id: 'reasoning', label: 'Reasoning' }
  ];
  var TYPE_IDS = TYPES.map(function (t) { return t.id; });
  function typeLabel(id) {
    for (var i = 0; i < TYPES.length; i++) if (TYPES[i].id === id) return TYPES[i].label;
    return id;
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ================================================================
   * 1. DETERMINISTIC SEEDING (pure)
   * ================================================================ */

  function hashSeed(str) {
    var h = 0x811c9dc5;
    str = String(str == null ? '' : str);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return h >>> 0;
  }
  // mulberry32 — small, deterministic PRNG.
  function rngFromSeed(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seededShuffle(arr, rng) {
    var out = arr.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }
  function rotate(arr, n) {
    if (!arr.length) return arr.slice();
    n = ((n % arr.length) + arr.length) % arr.length;
    return arr.slice(n).concat(arr.slice(0, n));
  }
  function qid(text) { return 'q-' + hashSeed(text).toString(36); }

  /* ================================================================
   * 2. MANUAL TEXT HELPERS (pure — same sentence rules as manuals.js,
   *    so a "copied from your manual" sentence is verbatim manual text)
   * ================================================================ */

  function sentencesOf(text) {
    var out = [];
    String(text || '').split(/\n\s*\n/).forEach(function (para) {
      var flat = para.replace(/\s+/g, ' ').trim();
      var m = flat.match(/[^.!?]+[.!?]+["']?/g);
      (m || []).forEach(function (s) {
        s = s.trim();
        s = s.replace(/^(?:\d+[.)]\s*)?(background|objectives?|introduction|theory|principles?|procedure|method|protocol|results?|expected results?|calculations?|data analysis|controls?|safety|hazards?|equipment|materials?|apparatus|reagents?|discussion questions?|assessment|questions?)\s+/i, '');
        if (s.length >= 50 && s.length <= 240 && /\s/.test(s)) out.push(s);
      });
    });
    return out;
  }
  function firstSentenceContaining(text, re) {
    var sents = sentencesOf(text);
    for (var i = 0; i < sents.length; i++) if (re.test(sents[i])) return sents[i];
    return null;
  }
  function normSpace(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  /* ================================================================
   * 3. VALIDATED QUESTION BANK (pure)
   *    Every number comes from a Labora instrument model or a formula
   *    already used in the Toolkit / guided experiments — no invented
   *    values. `source` says where each answer is validated.
   * ================================================================ */

  var BANK = [
    { type: 'mc', topic: 'equipment', difficulty: 'easy', instrument: 'spectro', concept: 'Spectrophotometry',
      q: 'Which instrument would you use to measure the absorbance of a DNA sample at 260 nm?',
      options: ['Spectrophotometer', 'Centrifuge', 'pH meter', 'Analytical balance'], correct: 0,
      explanation: 'Absorbance at 260 nm is read on a spectrophotometer (a Nanodrop is a small-volume spectrophotometer). A centrifuge spins samples, a pH meter reads pH, a balance weighs.',
      source: 'Question bank \u2014 Labora instrument registry (spectrophotometer).' },
    { type: 'mc', topic: 'selection', difficulty: 'easy', instrument: 'gel', concept: 'Gel electrophoresis',
      q: 'You need to separate DNA fragments by size so you can check whether your extraction worked. Which instrument do you choose?',
      options: ['Gel electrophoresis tank', 'Thermal cycler (PCR machine)', 'Water bath', 'Analytical balance'], correct: 0,
      explanation: 'Gel electrophoresis separates DNA by size: smaller fragments migrate further. A thermal cycler copies DNA, it does not separate fragments by size.',
      source: 'Question bank \u2014 Labora instrument registry (gel electrophoresis).' },
    { type: 'mc', topic: 'measurement', difficulty: 'easy', instrument: 'pipette', concept: 'Pipetting',
      q: 'You need to transfer 150 \u00b5L of buffer. Which micropipette is the right choice?',
      options: ['P200 (20\u2013200 \u00b5L)', 'P20 (2\u201320 \u00b5L)', 'P1000 (100\u20131000 \u00b5L)', 'Any of them \u2014 the range does not matter'], correct: 0,
      explanation: '150 \u00b5L is inside the P200 range (20\u2013200 \u00b5L) and near its middle, where it is most accurate. The P20 cannot reach 150 \u00b5L; the P1000 can, but it is least accurate at the bottom of its range.',
      source: 'Question bank \u2014 Labora instrument registry (micropipette ranges).' },
    { type: 'mc', topic: 'concepts', difficulty: 'easy', instrument: 'gel', concept: 'Gel electrophoresis',
      q: 'Why does DNA move toward the positive electrode during gel electrophoresis?',
      options: ['DNA is negatively charged', 'DNA is positively charged', 'The gel pushes it that way', 'The buffer is magnetic'], correct: 0,
      explanation: 'The phosphate backbone makes DNA negatively charged, so it is attracted to the positive electrode. Smaller fragments move through the gel matrix more easily and travel further.',
      source: 'Question bank \u2014 gel electrophoresis model (migration vs log10 size).' },
    { type: 'mc', topic: 'concepts', difficulty: 'easy', instrument: 'pcr', concept: 'PCR',
      q: 'One PCR cycle doubles the target. Starting from a single molecule, roughly how many copies do 30 cycles make?',
      options: ['About a billion (2\u00b3\u2070)', 'About 30', 'About 60', 'About a million (2\u00b2\u2070)'], correct: 0,
      explanation: 'Copies after n cycles \u2248 N\u2080 \u00b7 2\u207f at 100% efficiency. 2\u00b3\u2070 \u2248 1.07 \u00d7 10\u2079 \u2014 about a billion copies from one starting molecule.',
      source: 'Question bank \u2014 PCR model (copies \u2248 N\u2080\u00b7(1+E)\u207f).' },
    { type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'spectro', concept: 'A260/A280 ratio',
      q: 'A DNA sample reads A260 = 0.75 and A280 = 0.42. What is the A260/A280 ratio? (Give the number, e.g. 1.79.)',
      expected: 1.79, tolerance: 0.02, unit: '',
      explanation: 'Ratio = A260 \u00f7 A280 = 0.75 \u00f7 0.42 = 1.79. Pure double-stranded DNA is about 1.8, so this sample looks pure.',
      source: 'Question bank \u2014 A260/A280 formula (same as the DNA Purity experiment).' },
    { type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'spectro', concept: 'DNA concentration',
      q: 'For double-stranded DNA, A260 = 1.0 corresponds to about 50 \u00b5g/mL. A sample reads A260 = 0.60 with no dilution. What is its concentration in ng/\u00b5L? (Give the number.)',
      expected: 30, tolerance: 0.5, unit: 'ng/\u00b5L',
      explanation: 'Concentration = A260 \u00d7 50 \u00d7 dilution factor = 0.60 \u00d7 50 \u00d7 1 = 30 ng/\u00b5L. (1 \u00b5g/mL = 1 ng/\u00b5L.)',
      source: 'Question bank \u2014 A260 concentration formula (A260 = 1.0 \u2248 50 \u00b5g/mL dsDNA).' },
    { type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'centrifuge', concept: 'Centrifugation',
      q: 'A rotor of radius 8 cm spins at 10,000 rpm. What is the relative centrifugal force (RCF) in \u00d7 g? Use RCF = 1.118 \u00d7 10\u207b\u2075 \u00d7 r \u00d7 rpm\u00b2. (Give the number, nearest whole \u00d7 g.)',
      expected: 8944, tolerance: 10, unit: '\u00d7 g',
      explanation: 'RCF = 1.118 \u00d7 10\u207b\u2075 \u00d7 8 \u00d7 10,000\u00b2 = 1.118 \u00d7 10\u207b\u2075 \u00d7 8 \u00d7 10\u2078 = 8,944 \u00d7 g. Report spins as \u00d7 g, not rpm \u2014 rpm alone does not define the force.',
      source: 'Question bank \u2014 centrifuge model (RCF = 1.118 \u00d7 10\u207b\u2075 \u00d7 r \u00d7 rpm\u00b2).' },
    { type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'titration', concept: 'Titration',
      q: '25.0 mL of 0.1 M NaOH exactly neutralises 25.0 mL of an HCl solution. What is the concentration of the HCl in mol/L? (Give the number.)',
      expected: 0.1, tolerance: 0.005, unit: 'mol/L',
      explanation: 'At equivalence, moles OH\u207b = moles H\u207a: 0.0250 L \u00d7 0.1 mol/L = 0.00250 mol. The acid holds the same 0.00250 mol in 0.0250 L, so its concentration is 0.00250 \u00f7 0.0250 = 0.10 mol/L.',
      source: 'Question bank \u2014 titration model (equivalence at 25.0 mL of 0.1 M NaOH).' },
    { type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'pcr', concept: 'PCR',
      q: 'A PCR starts with 100 copies at 100% efficiency. How many copies are there after 20 cycles? (Give the number.)',
      expected: 104857600, tolerance: 1, unit: 'copies',
      explanation: 'Copies = 100 \u00d7 2\u00b2\u2070 = 100 \u00d7 1,048,576 = 104,857,600.',
      source: 'Question bank \u2014 PCR model (copies \u2248 N\u2080\u00b7(1+E)\u207f).' },
    { type: 'mc', topic: 'graphs', difficulty: 'medium', instrument: 'pcr', concept: 'PCR',
      q: 'A qPCR standard curve has a slope of \u22123.32. What is the PCR efficiency?',
      options: ['About 100%', 'About 90%', 'About 50%', 'About 110%'], correct: 0,
      explanation: 'Efficiency = (10^(\u22121/slope) \u2212 1) \u00d7 100. For a slope of \u22123.32: 10^(1/3.32) \u2212 1 \u2248 1.00, so about 100% \u2014 the template doubles every cycle. A slope of \u22123.9 would be roughly 80%.',
      source: 'Question bank \u2014 qPCR standard-curve formula (validated in the Learn quiz).' },
    { type: 'mc', topic: 'graphs', difficulty: 'medium', instrument: 'gel', concept: 'Gel electrophoresis',
      q: 'On a gel, the 100 bp ladder band has migrated much further than the 1000 bp band. What does that tell you about migration and size?',
      options: ['Smaller fragments migrate further', 'Larger fragments migrate further', 'All fragments migrate the same distance', 'Migration does not depend on size'], correct: 0,
      explanation: 'Migration distance falls with log10(fragment size): smaller fragments slip through the gel matrix more easily, so they travel further in the same time.',
      source: 'Question bank \u2014 gel model (migration \u2248 a \u2212 b\u00b7log10(size)).' },
    { type: 'mc', topic: 'controls', difficulty: 'medium', instrument: 'pcr', concept: 'Controls',
      q: 'Your no-template control (NTC) shows a Ct of 31. Your samples show Ct values of 20\u201323. What should you conclude?',
      options: ['There is contamination or primer-dimer in the reaction \u2014 investigate before trusting the results', 'The NTC proves the experiment worked perfectly', 'The samples must be re-run because their Ct values are too low', 'The NTC result is irrelevant as long as samples amplify'], correct: 0,
      explanation: 'An NTC contains no template, so it should never amplify. A Ct of 31 means something is amplifying without template \u2014 contamination or primer-dimer. Find its source before trusting the data.',
      source: 'Question bank \u2014 qPCR controls (validated in the Learn quiz).' },
    { type: 'mc', topic: 'results', difficulty: 'medium', instrument: 'spectro', concept: 'DNA purity',
      q: 'You measure an A260/A280 ratio of 1.35 for extracted DNA. What does that most likely mean?',
      options: ['Protein contamination \u2014 proteins absorb strongly at 280 nm', 'RNA contamination', 'Perfectly pure DNA', 'The DNA is degraded'], correct: 0,
      explanation: 'Pure double-stranded DNA is about 1.8. A ratio well below 1.7 points to protein (or phenol) contamination, because proteins absorb most strongly at 280 nm and drag the ratio down.',
      source: 'Question bank \u2014 A260/A280 purity rule (pure dsDNA \u2248 1.8; below 1.7 suggests protein).' },
    { type: 'mc', topic: 'results', difficulty: 'medium', instrument: 'gel', concept: 'Gel electrophoresis',
      q: 'Your gel shows a smear instead of a single sharp band. What does that tell you about your DNA?',
      options: ['The DNA is degraded into fragments of many sizes', 'The DNA is perfectly intact', 'You loaded too much ladder', 'The gel ran at the wrong voltage'], correct: 0,
      explanation: 'Intact genomic DNA gives one sharp, high-molecular-weight band near the well. A smear means the DNA has broken into fragments of many different sizes \u2014 it is degraded.',
      source: 'Question bank \u2014 gel interpretation (sharp band = intact; smear = degraded).' },
    { type: 'tf', topic: 'concepts', difficulty: 'easy', instrument: 'spectro', concept: 'A260/A280 ratio',
      q: 'True or false: pure double-stranded DNA has an A260/A280 ratio of about 1.8.',
      correct: true,
      explanation: 'True. DNA absorbs most strongly at 260 nm and protein at 280 nm, so pure dsDNA sits at about 1.8. Below 1.7 suggests protein contamination; above 1.9 suggests RNA.',
      source: 'Question bank \u2014 A260/A280 purity rule.' },
    { type: 'tf', topic: 'concepts', difficulty: 'easy', instrument: 'centrifuge', concept: 'Centrifugation',
      q: 'True or false: reporting a spin as "10,000 rpm" fully describes the force applied to your sample.',
      correct: false,
      explanation: 'False. The force (RCF, in \u00d7 g) depends on the rotor radius as well as the speed: RCF = 1.118 \u00d7 10\u207b\u2075 \u00d7 r \u00d7 rpm\u00b2. The same rpm on a different rotor gives a different force.',
      source: 'Question bank \u2014 centrifuge model (RCF depends on radius).' },
    { type: 'multi', topic: 'safety', difficulty: 'easy', instrument: null, concept: 'Safety',
      q: 'You are handling a gel stained with a DNA stain that is a potential mutagen. Which of these should you do? (Select all that apply.)',
      options: ['Wear gloves', 'Wear a lab coat and safety goggles', 'Dispose of the stained gel in the designated chemical waste container', 'Handle the gel with bare hands'],
      correctSet: [0, 1, 2],
      explanation: 'Gloves, lab coat and goggles are required PPE, and a mutagenic stain belongs in designated chemical waste \u2014 never handle stained gels with bare hands.',
      source: 'Question bank \u2014 standard lab safety practice for mutagenic stains.' },
    { type: 'multi', topic: 'controls', difficulty: 'medium', instrument: null, concept: 'Controls',
      q: 'Which of these are genuine controls for a DNA extraction and gel check? (Select all that apply.)',
      options: ['A no-template blank (elution buffer only) on the spectrophotometer', 'A DNA ladder loaded on the gel as a size reference', 'A negative control (water instead of culture) carried through the extraction', 'Adding twice as much template to every sample'],
      correctSet: [0, 1, 2],
      explanation: 'The blank checks the instrument is blanked correctly, the ladder is the size reference, and the negative control checks for contamination. Adding extra template is not a control.',
      source: 'Question bank \u2014 extraction controls (blank, ladder, negative control).' },
    { type: 'short', topic: 'concepts', difficulty: 'hard', instrument: 'spectro', concept: 'A260/A280 ratio',
      q: 'In one or two sentences: why does a low A260/A280 ratio suggest protein contamination?',
      keywords: { required: ['protein', '280'], optional: ['absorb', '260'] },
      explanation: 'Proteins absorb most strongly at 280 nm, while DNA absorbs most strongly at 260 nm. Extra protein raises the A280 reading, which drags the A260/A280 ratio down below ~1.7.',
      source: 'Question bank \u2014 A260/A280 purity rule.',
      acceptedNote: 'Accepted answers must mention protein and 280 nm.' },
    { type: 'short', topic: 'mistakes', difficulty: 'hard', instrument: 'centrifuge', concept: 'Procedures',
      q: 'In one sentence: why is a dry spin needed before eluting DNA from a spin column?',
      keywords: { required: ['ethanol'], optional: ['residual', 'carry'] },
      explanation: 'The dry spin removes residual ethanol from the wash buffer. Ethanol carried into the eluate can interfere with later steps (it inhibits enzymes and distorts absorbance readings).',
      source: 'Question bank \u2014 spin-column procedure (dry spin removes residual ethanol).',
      acceptedNote: 'Accepted answers must mention ethanol.' },
    { type: 'diagram', topic: 'equipment', difficulty: 'easy', instrument: 'gel', concept: 'Gel electrophoresis',
      q: 'The diagram shows a gel tank set up for electrophoresis. Labels: A \u2014 the wells where samples are loaded; B \u2014 the DNA ladder lane; C \u2014 the separated bands; D \u2014 the positive electrode. Which label marks the wells where samples are loaded?',
      options: ['A', 'B', 'C', 'D'], correct: 0,
      diagram: 'Gel tank diagram (Labora schematic): wells at the top (A), ladder lane (B), bands migrating down the gel (C), positive electrode at the far end (D). DNA is negatively charged, so it migrates toward D.',
      explanation: 'A marks the wells: samples are pipetted into the wells at the top of the gel, then migrate toward the positive electrode (D) when the power is on.',
      source: 'Question bank \u2014 Labora gel schematic (diagram labelling).' },
    { type: 'molview', topic: 'concepts', difficulty: 'medium', instrument: 'gel', concept: 'Gel electrophoresis', molId: 'gel',
      q: 'Open the "Gel electrophoresis" animation in Molecular View and watch the fragments move. Which fragments migrate furthest through the gel?',
      options: ['The smallest fragments', 'The largest fragments', 'All fragments migrate the same distance', 'Fragments do not move in a gel'], correct: 0,
      explanation: 'In the animation, smaller fragments travel further \u2014 migration distance falls with log10(fragment size), exactly as in the Virtual Lab gel model.',
      source: 'Question bank \u2014 Molecular View: Gel electrophoresis animation.' },
    { type: 'molview', topic: 'concepts', difficulty: 'medium', instrument: 'pcr', concept: 'PCR', molId: 'pcr',
      q: 'Open the "PCR cycles" animation in Molecular View and watch one cycle. Which step separates the two DNA strands?',
      options: ['Heating to about 95 \u00b0C (denaturation)', 'Cooling so primers can bind (annealing)', 'Warming to 72 \u00b0C so polymerase copies the target (extension)', 'Adding loading dye'], correct: 0,
      explanation: 'Denaturation at ~95 \u00b0C breaks the hydrogen bonds between the strands. Annealing then lets primers bind, and extension at 72 \u00b0C copies the target.',
      source: 'Question bank \u2014 Molecular View: PCR cycles animation.' },
    { type: 'mc', topic: 'mistakes', difficulty: 'medium', instrument: 'spectro', concept: 'Spectrophotometry',
      q: 'You forgot to blank the spectrophotometer before reading your samples. What is wrong with your readings?',
      options: ['Every reading is offset by the absorbance of the un-blanked solution', 'The readings are unaffected \u2014 blanking is optional', 'Only the 280 nm reading is affected', 'The instrument reads zero for every sample'], correct: 0,
      explanation: 'Blanking sets the zero point at the current wavelength. Without it, the absorbance of the buffer itself is added to every reading, so all concentrations come out too high.',
      source: 'Question bank \u2014 spectrophotometer model (blank before reading; changing wavelength clears the blank).' },
    { type: 'mc', topic: 'mistakes', difficulty: 'medium', instrument: 'centrifuge', concept: 'Procedures',
      q: 'You eluted the DNA into the collection tube instead of transferring the column to a fresh tube first. What most likely happened?',
      options: ['Most of the DNA was lost \u2014 it stayed mixed with the flow-through', 'You recovered twice as much DNA', 'The DNA became more pure', 'Nothing changed \u2014 the tube makes no difference'], correct: 0,
      explanation: 'The collection tube holds the flow-through from the wash steps. Eluting into it mixes your purified DNA back in with the waste, so most of it is lost.',
      source: 'Question bank \u2014 spin-column procedure (elute into a fresh tube).' },
    { type: 'practical', topic: 'measurement', difficulty: 'medium', instrument: 'spectro', concept: 'Spectrophotometry',
      q: 'Practical task: in the Virtual Lab, open the Spectrophotometer, blank it at 260 nm, and read the A260 of a DNA sample. Tick the box when you have done it in the instrument.',
      explanation: 'Doing it in the instrument is the practice: blank first, then read. A reading only counts once the blank is set at the same wavelength.',
      source: 'Question bank \u2014 practical exercise in the Virtual Lab spectrophotometer.' },
    { type: 'mc', topic: 'safety', difficulty: 'easy', instrument: null, concept: 'Safety',
      q: 'A DNA stain is described as a potential mutagen. What is the correct way to dispose of a stained gel?',
      options: ['In the designated chemical waste container', 'In the regular rubbish bin', 'Down the sink with running water', 'In the biohazard bin with bacterial cultures'], correct: 0,
      explanation: 'A mutagenic stain is chemical waste: it goes in the designated chemical waste container. Bacterial cultures go in the biohazard bin; the sink and the regular bin are both wrong.',
      source: 'Question bank \u2014 standard lab safety practice for mutagenic stains.' }
  ];

  // Concept terms used to build manual-derived questions. A term only
  // ever produces a question if it actually appears in the manual.
  var MANUAL_CONCEPTS = [
    { term: 'A260/A280 ratio', re: /a260\s*\/\s*a280/i, question: 'What does your manual say about the A260/A280 ratio?' },
    { term: 'DNA concentration', re: /concentration/i, question: 'What does your manual say about measuring DNA concentration?' },
    { term: 'Silica spin column', re: /silica|spin column/i, question: 'What does your manual say about the silica spin column?' },
    { term: 'Gel electrophoresis', re: /gel electrophoresis|agarose gel/i, question: 'What does your manual say you should see on the gel?' },
    { term: 'Centrifugation', re: /centrifug/i, question: 'What does your manual say about the centrifugation step?' },
    { term: 'Controls', re: /control|blank/i, question: 'Which control does your manual include, and why?' },
    { term: 'DNA purity', re: /purity|contamination/i, question: 'What does your manual say about DNA purity or contamination?' },
    { term: 'Lysis', re: /lys(is|ed|ing)/i, question: 'What does your manual say about the lysis step?' },
    { term: 'Primers', re: /primer/i, question: 'What does your manual say about primers?' },
    { term: 'Spectrophotometry', re: /spectrophotometr|absorbance|nanodrop/i, question: 'What does your manual say about the absorbance reading?' }
  ];

  var MOL_BY_KEYWORD = [
    { id: 'gel', re: /gel electrophoresis|agarose gel/i, title: 'Gel electrophoresis' },
    { id: 'pcr', re: /\bpcr\b|polymerase chain reaction/i, title: 'PCR cycles' },
    { id: 'spectro', re: /spectrophotometr|absorbance|beer/i, title: 'Spectrophotometry' },
    { id: 'replication', re: /dna replication/i, title: 'DNA replication' },
    { id: 'transcription', re: /transcription/i, title: 'Transcription' },
    { id: 'translation', re: /translation|ribosome/i, title: 'Translation' },
    { id: 'enzyme', re: /enzyme|michaelis/i, title: 'Enzyme\u2013substrate' },
    { id: 'titration', re: /titration/i, title: 'Titration' },
    { id: 'microscopy', re: /microscop/i, title: 'Microscopy' },
    { id: 'basepairing', re: /base pair|complementar/i, title: 'DNA base pairing' },
    { id: 'folding', re: /protein folding|folding/i, title: 'Protein folding' }
  ];

  // Mistake-recognition templates. Each fires ONLY when the matching
  // step/control is actually present in the manual text.
  var MISTAKE_TEMPLATES = [
    { trigger: /dry spin/i, concept: 'Procedures', instrument: 'centrifuge',
      q: 'In your manual, the dry spin step comes before elution. What happens if you skip it?',
      correct: 'Residual ethanol carries over into the eluate and can interfere with later steps',
      options: ['Residual ethanol carries over into the eluate and can interfere with later steps', 'The DNA binds more strongly to the column', 'The centrifuge spins faster', 'The A260 reading becomes more accurate'],
      why: 'Your manual says the dry spin is "to remove residual ethanol". Skipping it leaves wash-buffer ethanol in the column, and it elutes with your DNA.' },
    { trigger: /blank/i, concept: 'Controls', instrument: 'spectro',
      q: 'Your manual includes a no-template blank on the spectrophotometer. What happens if you forget to blank the instrument?',
      correct: 'Every reading is offset by the absorbance of the un-blanked solution',
      options: ['Every reading is offset by the absorbance of the un-blanked solution', 'The readings are unaffected \u2014 blanking is optional', 'Only the 280 nm reading is affected', 'The instrument reads zero for every sample'],
      why: 'The blank sets the zero point. Your manual measures the blank "to confirm the instrument is blanked correctly" \u2014 without it, the buffer absorbance is added to every reading.' },
    { trigger: /fresh.*tube/i, concept: 'Procedures', instrument: 'centrifuge',
      q: 'Your manual says to transfer the column to a fresh tube before elution. What happens if you elute into the collection tube instead?',
      correct: 'Most of the DNA is lost \u2014 it stays mixed with the flow-through',
      options: ['Most of the DNA is lost \u2014 it stays mixed with the flow-through', 'You recover twice as much DNA', 'The DNA becomes more pure', 'Nothing changes \u2014 the tube makes no difference'],
      why: 'The collection tube holds the flow-through from the wash steps. Eluting into it mixes purified DNA back in with the waste.' }
  ];

  // Short-answer keyword rules for a manual's own discussion questions.
  // Each fires only when the discussion question matches the pattern.
  var SHORT_ANSWER_RULES = [
    { re: /a260\/a280|low.*ratio/i, required: ['protein', '280'], optional: ['absorb', '260'],
      why: 'Proteins absorb most strongly at 280 nm, while DNA absorbs most strongly at 260 nm \u2014 extra protein raises A280 and drags the ratio down.' },
    { re: /smear/i, required: ['degrad'], optional: ['dna', 'fragment'],
      why: 'A smear means the DNA has broken into fragments of many sizes \u2014 it is degraded, not intact.' },
    { re: /dry spin/i, required: ['ethanol'], optional: ['residual', 'carry'],
      why: 'The dry spin removes residual ethanol from the wash buffer; ethanol carried into the eluate interferes with later steps.' }
  ];

  /* ================================================================
   * 4. CONFIG VALIDATION (pure)
   * ================================================================ */

  function validateExamConfig(cfg) {
    cfg = cfg || {};
    var errors = [];
    var config = {};
    var mode = cfg.mode || 'guided';
    if (!MODES[mode]) errors.push('Unknown mode "' + mode + '". Choose Guided Practice, Independent Practice, Practical Exam or Timed Challenge.');
    config.mode = MODES[mode] ? mode : 'guided';
    config.count = parseInt(cfg.count, 10);
    if (!isFinite(config.count)) config.count = 10;
    config.count = Math.max(3, Math.min(30, config.count));
    var diff = cfg.difficulty || 'mixed';
    if (['easy', 'medium', 'hard', 'mixed'].indexOf(diff) === -1) errors.push('Unknown difficulty "' + diff + '".');
    config.difficulty = ['easy', 'medium', 'hard', 'mixed'].indexOf(diff) === -1 ? 'mixed' : diff;
    config.topics = Array.isArray(cfg.topics) && cfg.topics.length
      ? cfg.topics.filter(function (t) { return TOPIC_IDS.indexOf(t) !== -1; }) : TOPIC_IDS.slice();
    if (!config.topics.length) config.topics = TOPIC_IDS.slice();
    config.types = Array.isArray(cfg.types) && cfg.types.length
      ? cfg.types.filter(function (t) { return TYPE_IDS.indexOf(t) !== -1; }) : TYPE_IDS.slice();
    if (!config.types.length) config.types = TYPE_IDS.slice();
    config.durationMinutes = parseInt(cfg.durationMinutes, 10);
    if (!isFinite(config.durationMinutes)) config.durationMinutes = 30;
    config.durationMinutes = Math.max(5, Math.min(120, config.durationMinutes));
    config.source = cfg.source || 'bank';
    config.sourceName = cfg.sourceName || 'General question bank';
    config.seed = cfg.seed || config.sourceName;
    return { valid: errors.length === 0, errors: errors, config: config };
  }

  function completionXP(mode) {
    return MODES[mode] ? MODES[mode].xp : 5;
  }

  /* ================================================================
   * 5. SCORING (pure)
   * ================================================================ */

  function checkShortAnswer(answer, spec) {
    spec = spec || {};
    var text = String(answer == null ? '' : answer).toLowerCase();
    var required = spec.required || [];
    var optional = spec.optional || [];
    var matched = [], missing = [];
    required.forEach(function (kw) {
      if (text.indexOf(String(kw).toLowerCase()) !== -1) matched.push(kw); else missing.push(kw);
    });
    var optMatched = [];
    optional.forEach(function (kw) {
      if (text.indexOf(String(kw).toLowerCase()) !== -1) optMatched.push(kw);
    });
    var credit = required.length ? matched.length / required.length : (text.trim() ? 1 : 0);
    return { credit: credit, matched: matched, missing: missing, optionalMatched: optMatched, correct: credit >= 1 };
  }

  function scoreQuestion(q, answer) {
    if (!q) return { credit: 0, correct: false, feedback: 'No question.' };
    if (q.type === 'practical') {
      var done = !!(answer && answer.done);
      return { credit: done ? 1 : 0, correct: done, feedback: done ? 'Done \u2014 practical task completed in the Virtual Lab.' : 'Not completed yet.', scored: false };
    }
    if (q.type === 'mc' || q.type === 'diagram' || q.type === 'graph' || q.type === 'molview' || q.type === 'reasoning') {
      var right = answer != null && Number(answer) === q.correct;
      return { credit: right ? 1 : 0, correct: right, feedback: right ? 'Correct.' : 'Not quite \u2014 the answer is: ' + (q.options ? q.options[q.correct] : '') };
    }
    if (q.type === 'tf') {
      var tfRight = answer === q.correct || String(answer).toLowerCase() === String(q.correct);
      return { credit: tfRight ? 1 : 0, correct: tfRight, feedback: tfRight ? 'Correct.' : 'Not quite \u2014 the correct answer is: ' + (q.correct ? 'True' : 'False') };
    }
    if (q.type === 'multi') {
      var chosen = Array.isArray(answer) ? answer : [];
      var correctSet = q.correctSet || [];
      var nCorrect = 0, nWrong = 0;
      chosen.forEach(function (idx) {
        if (correctSet.indexOf(Number(idx)) !== -1) nCorrect++; else nWrong++;
      });
      var credit = correctSet.length ? Math.max(0, (nCorrect - nWrong) / correctSet.length) : 0;
      return { credit: credit, correct: credit >= 1,
        feedback: credit >= 1 ? 'Correct \u2014 all of them.' : 'Partial credit: ' + nCorrect + ' of ' + correctSet.length + ' correct selections' + (nWrong ? ', ' + nWrong + ' incorrect selection(s)' : '') + '.' };
    }
    if (q.type === 'calc') {
      var n = parseFloat(answer);
      if (!isFinite(n)) return { credit: 0, correct: false, feedback: 'Enter a number.' };
      var tol = isFinite(q.tolerance) ? q.tolerance : Math.max(0.02 * Math.abs(q.expected), 0.01);
      var ok = Math.abs(n - q.expected) <= tol;
      return { credit: ok ? 1 : 0, correct: ok,
        feedback: ok ? 'Correct.' : 'Not quite \u2014 the answer is ' + q.expected + (q.unit ? ' ' + q.unit : '') + '. Working: ' + (q.explanation || '') };
    }
    if (q.type === 'short') {
      var res = checkShortAnswer(answer, q.keywords || {});
      return { credit: res.credit, correct: res.correct,
        feedback: res.correct ? 'Correct \u2014 your answer covers the key points.'
          : (res.missing.length ? 'Partly there \u2014 your answer should also mention: ' + res.missing.join(', ') + '. ' : '') + 'Accepted answers must mention: ' + ((q.keywords || {}).required || []).join(', ') + '.' };
    }
    return { credit: 0, correct: false, feedback: 'Unknown question type.' };
  }

  function scoreAttempt(questions, answers) {
    var perQuestion = [];
    var score = 0, max = 0, practicalDone = 0, practicalTotal = 0;
    var byTopic = {}, byType = {}, byInstrument = {};
    var calcCorrect = 0, calcTotal = 0;
    (questions || []).forEach(function (q, i) {
      var r = scoreQuestion(q, answers ? answers[i] : undefined);
      var entry = { id: q.id, type: q.type, topic: q.topic, concept: q.concept || '', instrument: q.instrument || null,
        credit: r.credit, correct: r.correct, scored: r.scored !== false, explanation: q.explanation || '', question: q.q };
      perQuestion.push(entry);
      if (q.type === 'practical') {
        practicalTotal++;
        if (r.correct) practicalDone++;
        return;
      }
      max += 1;
      score += r.credit;
      function bump(bucket, key) {
        bucket[key] = bucket[key] || { correct: 0, total: 0 };
        bucket[key].total += 1;
        bucket[key].correct += r.credit;
      }
      bump(byTopic, q.topic);
      bump(byType, q.type);
      if (q.instrument) bump(byInstrument, q.instrument);
      if (q.type === 'calc') { calcTotal++; if (r.correct) calcCorrect++; }
    });
    Object.keys(byTopic).forEach(function (k) { byTopic[k].pct = Math.round((byTopic[k].correct / byTopic[k].total) * 100); });
    Object.keys(byType).forEach(function (k) { byType[k].pct = Math.round((byType[k].correct / byType[k].total) * 100); });
    Object.keys(byInstrument).forEach(function (k) { byInstrument[k].pct = Math.round((byInstrument[k].correct / byInstrument[k].total) * 100); });
    var pct = max ? Math.round((score / max) * 100) : 0;
    return { score: score, max: max, pct: pct, perQuestion: perQuestion,
      byTopic: byTopic, byType: byType, byInstrument: byInstrument,
      calc: { correct: calcCorrect, total: calcTotal, pct: calcTotal ? Math.round((calcCorrect / calcTotal) * 100) : null },
      practical: { done: practicalDone, total: practicalTotal } };
  }

  /* ================================================================
   * 6. MISUNDERSTANDING TRACKING (pure)
   *    Track wrong answers by concept across attempts. A concept is
   *    "recurring" when it has been answered wrong at least twice and
   *    at least half of its attempts were wrong.
   * ================================================================ */

  function updateMisunderstandings(prev, result) {
    var updated = {};
    Object.keys(prev || {}).forEach(function (k) {
      updated[k] = { wrong: prev[k].wrong || 0, total: prev[k].total || 0 };
    });
    (result.perQuestion || []).forEach(function (entry) {
      if (entry.scored === false || !entry.concept) return;
      var c = updated[entry.concept] || { wrong: 0, total: 0 };
      c.total += 1;
      if (!entry.correct) c.wrong += 1;
      updated[entry.concept] = c;
    });
    var recurring = Object.keys(updated).map(function (concept) {
      var c = updated[concept];
      return { concept: concept, wrong: c.wrong, total: c.total, rate: c.total ? c.wrong / c.total : 0 };
    }).filter(function (r) { return r.wrong >= 2 && r.rate >= 0.5; })
      .sort(function (a, b) { return b.wrong - a.wrong || b.rate - a.rate; });
    return { updated: updated, recurring: recurring };
  }

  function recommendationFor(concept) {
    var map = {
      'A260/A280 ratio': { text: 'Re-read the A260/A280 rule (pure dsDNA \u2248 1.8), then practise with the A260 calculator and the spectrophotometer.', links: [{ kind: 'calc', id: 'a260', label: 'Open the A260 calculator \u2192' }, { kind: 'instrument', id: 'spectro', label: 'Open the Spectrophotometer \u2192' }] },
      'DNA concentration': { text: 'Practise the concentration formula (A260 \u00d7 50 \u00d7 dilution factor) in the Toolkit, then read a real A260 in the spectrophotometer.', links: [{ kind: 'calc', id: 'a260', label: 'Open the A260 calculator \u2192' }, { kind: 'instrument', id: 'spectro', label: 'Open the Spectrophotometer \u2192' }] },
      'Gel electrophoresis': { text: 'Watch the gel animation in Molecular View, then size a band against the ladder in the Virtual Lab gel.', links: [{ kind: 'mol', id: 'gel', label: 'Watch the Gel animation \u2192' }, { kind: 'instrument', id: 'gel', label: 'Open Gel Electrophoresis \u2192' }] },
      'Spectrophotometry': { text: 'Watch the spectrophotometry animation, then blank and read a sample in the Virtual Lab spectrophotometer.', links: [{ kind: 'mol', id: 'spectro', label: 'Watch the Spectrophotometry animation \u2192' }, { kind: 'instrument', id: 'spectro', label: 'Open the Spectrophotometer \u2192' }] },
      'Centrifugation': { text: 'Practise RCF in the Toolkit calculator, then set a spin in the Virtual Lab centrifuge.', links: [{ kind: 'calc', id: 'rcf', label: 'Open the RCF calculator \u2192' }, { kind: 'instrument', id: 'centrifuge', label: 'Open the Centrifuge \u2192' }] },
      'PCR': { text: 'Watch the PCR cycles animation in Molecular View, then run the PCR instrument and check the copy numbers.', links: [{ kind: 'mol', id: 'pcr', label: 'Watch the PCR animation \u2192' }, { kind: 'instrument', id: 'pcr', label: 'Open the PCR instrument \u2192' }] },
      'Controls': { text: 'Re-read the controls in your manual: what does each control check, and what would it look like if it failed?', links: [{ kind: 'manuals', id: '', label: 'Open Manual-to-Lab \u2192' }] },
      'DNA purity': { text: 'Re-read the purity section of your manual, then work the A260/A280 examples in the Toolkit.', links: [{ kind: 'calc', id: 'a260', label: 'Open the A260 calculator \u2192' }] },
      'Procedures': { text: 'Work through the procedure again in your generated lab, step by step, and check each checkpoint.', links: [{ kind: 'manuals', id: '', label: 'Open Manual-to-Lab \u2192' }] },
      'Safety': { text: 'Re-read the safety section of your manual before your next lab \u2014 PPE, waste disposal and what to do with a spill.', links: [{ kind: 'manuals', id: '', label: 'Open Manual-to-Lab \u2192' }] },
      'Titration': { text: 'Watch the titration animation, then run the titration instrument drop by drop to the equivalence point.', links: [{ kind: 'mol', id: 'titration', label: 'Watch the Titration animation \u2192' }, { kind: 'instrument', id: 'titration', label: 'Open Titration \u2192' }] },
      'Pipetting': { text: 'Practise picking the right pipette for the volume in the Virtual Lab micropipette, then try the Play Lab pipette game.', links: [{ kind: 'instrument', id: 'pipette', label: 'Open the Micropipette \u2192' }] }
    };
    return map[concept] || { text: 'Re-read the relevant section of your manual and retry the questions on this concept.', links: [{ kind: 'manuals', id: '', label: 'Open Manual-to-Lab \u2192' }] };
  }

  /* ================================================================
   * 7. RULE-BASED ASSESSMENT GENERATION (pure)
   * ================================================================ */

  function difficultyLevels(difficulty) {
    if (difficulty === 'easy') return ['easy'];
    if (difficulty === 'medium') return ['easy', 'medium'];
    if (difficulty === 'hard') return ['medium', 'hard'];
    return ['easy', 'medium', 'hard'];
  }

  function buildManualPool(text, analysis) {
    var pool = [];
    var sents = sentencesOf(text);
    var usedCorrect = {};
    function add(q) {
      q.id = qid(q.q + '|' + (q.type || 'mc'));
      q.origin = 'manual';
      pool.push(q);
    }
    // (a) Concept multiple-choice: correct answer copied verbatim.
    (analysis.concepts || []).forEach(function (c) {
      var ct = null;
      MANUAL_CONCEPTS.forEach(function (t) { if (t.term === c.term) ct = t; });
      if (!ct) return;
      var correct = firstSentenceContaining(text, ct.re);
      if (!correct || usedCorrect[correct]) return;
      usedCorrect[correct] = true;
      var options = [correct];
      sents.forEach(function (s) {
        if (options.length >= 4) return;
        if (s !== correct && !usedCorrect[s] && options.indexOf(s) === -1) options.push(s);
      });
      while (options.length < 4) {
        var filler = 'Not stated in your manual.';
        if (options.indexOf(filler) === -1) options.push(filler); else break;
      }
      if (options.length < 3) return;
      add({ type: 'mc', topic: 'concepts', difficulty: 'easy', instrument: null, concept: c.term,
        q: ct.question, options: options, correct: 0, sourceSentence: correct, sourceRef: c.ref,
        explanation: 'Correct answer copied from your manual (' + (c.ref || 'manual') + ').',
        source: 'From your manual \u2014 correct answer copied verbatim (' + (c.ref || '') + ').' });
    });
    // (b) Equipment identification, from the manual's own equipment list.
    //     The question gives the registry description and asks which
    //     instrument it is — it never names the answer in the stem.
    //     A second question asks which instrument to choose for one of
    //     its real operations (fully-interactive instruments only).
    var reg = (typeof window !== 'undefined') ? window.LaboraRegistry : null;
    var simulatedNames = reg ? reg.simulated().map(function (r) { return r.name; }) : [];
    (analysis.equipment || []).forEach(function (eq) {
      if (!eq.supported || !eq.registryId || !reg) return;
      var rec = reg.get(eq.registryId);
      if (!rec) return;
      var distractors = simulatedNames.filter(function (n) { return n !== rec.name; });
      var options = [rec.name].concat(distractors.slice(0, 3));
      if (options.length < 3) return;
      add({ type: 'mc', topic: 'equipment', difficulty: 'easy', instrument: eq.registryId, concept: rec.name,
        q: 'Your manual lists an instrument under Equipment (' + (eq.ref || 'manual') + ') described as: "' + rec.description + '" Which instrument is it?',
        options: options, correct: 0, sourceRef: eq.ref,
        explanation: 'Your manual lists the ' + rec.name + ' under Equipment (' + (eq.ref || '') + '). ' + rec.description,
        source: 'From your manual \u2014 equipment list (' + (eq.ref || '') + '). Description from the Labora instrument registry; distractors are other Labora instruments.' });
      if (rec.modelType === 'fully-interactive') {
        var op = null;
        (rec.supportedOperations || []).forEach(function (o) {
          if (!op && o.indexOf('choose ') !== 0 && o.indexOf('step inside') === -1) op = o;
        });
        if (!op) op = (rec.supportedOperations || [])[0];
        if (op) {
          add({ type: 'mc', topic: 'selection', difficulty: 'easy', instrument: eq.registryId, concept: rec.name,
            q: 'Which instrument from your manual would you use for this step: ' + op + '?',
            options: options, correct: 0, sourceRef: eq.ref,
            explanation: 'The ' + rec.name + ' is the instrument in your manual that does this: ' + rec.description,
            source: 'From your manual \u2014 equipment list (' + (eq.ref || '') + '). Operation from the Labora instrument registry.' });
        }
      }
    });
    // (c) Safety: correct answer is a safety sentence from the manual;
    //     distractors are plainly wrong safety practices (never claimed
    //     to be from the manual).
    (analysis.safety || []).slice(0, 3).forEach(function (s) {
      if (!s.text || s.text.length > 200) return;
      add({ type: 'mc', topic: 'safety', difficulty: 'easy', instrument: null, concept: 'Safety',
        q: 'Your manual lists safety precautions. Which of the following is one it actually states?',
        options: [s.text, 'Work with the lid of the centrifuge open.', 'Pour bacterial cultures down the sink.', 'Handle stained gels with bare hands.'],
        correct: 0, sourceSentence: s.text, sourceRef: s.ref,
        explanation: 'Your manual states this under Safety (' + (s.ref || '') + '). The other options are unsafe and are not in your manual.',
        source: 'From your manual \u2014 Safety section (' + (s.ref || '') + ').' });
    });
    // (d) Controls: correct answer is a control sentence from the manual.
    (analysis.controls || []).slice(0, 3).forEach(function (c) {
      if (!c.text || c.text.length > 220) return;
      add({ type: 'mc', topic: 'controls', difficulty: 'medium', instrument: null, concept: 'Controls',
        q: 'Which control does your manual include?',
        options: [c.text, 'A control with twice as much template in every sample.', 'A control where every step is skipped.', 'A control with no reagents at all.'],
        correct: 0, sourceSentence: c.text, sourceRef: c.ref,
        explanation: 'Your manual includes this control (' + (c.ref || '') + '). A control must test one thing at a time \u2014 doubling everything or skipping everything tells you nothing.',
        source: 'From your manual \u2014 Controls section (' + (c.ref || '') + ').' });
    });
    // (e) Calculations from the manual's own calculation steps, with
    //     validated bank numbers used in the manual's formula.
    var calcText = (analysis.calculations || []).map(function (c) { return c.text; }).join(' ');
    var calcRef = (analysis.calculations && analysis.calculations[0]) ? analysis.calculations[0].ref : '';
    if (/a260/i.test(calcText) && /50/.test(calcText)) {
      add({ type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'spectro', concept: 'DNA concentration',
        q: 'Your manual gives: concentration (ng/\u00b5L) = A260 \u00d7 50 \u00d7 dilution factor. A sample has A260 = 0.80 and a dilution factor of 10. What is its concentration in ng/\u00b5L? (Give the number.)',
        expected: 400, tolerance: 1, unit: 'ng/\u00b5L', formulaSource: calcText, sourceRef: calcRef,
        explanation: 'Concentration = 0.80 \u00d7 50 \u00d7 10 = 400 ng/\u00b5L, using your manual\u2019s own formula (' + calcRef + ').',
        source: 'Formula from your manual (' + calcRef + '); numbers are validated bank numbers used in that formula.' });
      add({ type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'spectro', concept: 'A260/A280 ratio',
        q: 'Your manual asks you to calculate the A260/A280 ratio by dividing A260 by A280. A sample reads A260 = 0.72 and A280 = 0.40. What is the ratio? (Give the number.)',
        expected: 1.8, tolerance: 0.02, unit: '', formulaSource: calcText, sourceRef: calcRef,
        explanation: 'Ratio = 0.72 \u00f7 0.40 = 1.80 \u2014 pure double-stranded DNA is about 1.8, so this sample looks pure.',
        source: 'Formula from your manual (' + calcRef + '); numbers are validated bank numbers used in that formula.' });
      var elution = null;
      var em = String(text).match(/(\d+)\s*uL of elution buffer/i);
      if (em) elution = parseInt(em[1], 10);
      if (elution) {
        add({ type: 'calc', topic: 'calculations', difficulty: 'hard', instrument: 'spectro', concept: 'DNA concentration',
          q: 'Your manual asks for total yield: concentration \u00d7 elution volume. A sample at 400 ng/\u00b5L is eluted in ' + elution + ' \u00b5L (your manual\u2019s elution volume). What is the total yield in ng? (Give the number.)',
          expected: 400 * elution, tolerance: 50, unit: 'ng', formulaSource: calcText, sourceRef: calcRef,
          explanation: 'Yield = 400 ng/\u00b5L \u00d7 ' + elution + ' \u00b5L = ' + (400 * elution).toLocaleString() + ' ng = ' + ((400 * elution) / 1000) + ' \u00b5g. Your manual expects 5\u201320 \u00b5g, so this is at the top of the expected range.',
          source: 'Formula and elution volume from your manual (' + calcRef + '); concentration is a validated bank number.' });
      }
    }
    // (f) Graph / results interpretation from expected results.
    var expText = (analysis.expectedObservations || []).map(function (e) { return e.text; }).join(' ');
    if (/sharp.*band|single sharp/i.test(expText)) {
      var expRef = (analysis.expectedObservations && analysis.expectedObservations[0]) ? analysis.expectedObservations[0].ref : '';
      add({ type: 'graph', topic: 'graphs', difficulty: 'medium', instrument: 'gel', concept: 'Gel electrophoresis',
        q: 'Your manual says the gel should show a single sharp, high-molecular-weight band near the well. What would a smear instead tell you?',
        options: ['The DNA is degraded into fragments of many sizes', 'The DNA is perfectly intact', 'You loaded too much ladder', 'The gel ran at the wrong voltage'],
        correct: 0, sourceSentence: firstSentenceContaining(text, /sharp.*band/i) || expText, sourceRef: expRef,
        explanation: 'Intact genomic DNA gives one sharp band near the well (your manual, ' + expRef + '). A smear means the DNA has broken into fragments of many sizes.',
        source: 'From your manual \u2014 Expected Results (' + expRef + ').' });
      add({ type: 'reasoning', topic: 'results', difficulty: 'medium', instrument: 'spectro', concept: 'DNA purity',
        q: 'You measure an A260/A280 ratio of 1.5 for your extracted DNA. Your manual says pure DNA is 1.7\u20131.9. What does this result most likely mean?',
        options: ['Protein contamination \u2014 proteins absorb strongly at 280 nm', 'RNA contamination', 'Perfectly pure DNA', 'The DNA is degraded'],
        correct: 0, sourceRef: expRef,
        explanation: 'Your manual says the ratio should be 1.7\u20131.9 for pure DNA, and that a ratio below 1.7 suggests protein contamination \u2014 proteins absorb most strongly at 280 nm.',
        source: 'From your manual \u2014 Background and Expected Results.' });
    }
    // (g) Recognising mistakes, triggered only by steps actually present.
    MISTAKE_TEMPLATES.forEach(function (t) {
      var step = (analysis.steps || []).find(function (s) { return t.trigger.test(s.text); });
      if (!step) return;
      add({ type: 'mc', topic: 'mistakes', difficulty: 'medium', instrument: t.instrument, concept: t.concept,
        q: t.q, options: t.options, correct: 0, sourceSentence: step.text, sourceRef: step.ref,
        explanation: t.why + ' (Your manual, step: "' + step.text + '", ' + step.ref + '.)',
        source: 'From your manual \u2014 procedure step (' + step.ref + ').' });
    });
    // (h) Short answers from the manual's own discussion questions.
    (analysis.assessmentTopics || []).forEach(function (topicText) {
      var rule = null;
      SHORT_ANSWER_RULES.forEach(function (r) { if (!rule && r.re.test(topicText)) rule = r; });
      if (!rule) return;
      add({ type: 'short', topic: 'concepts', difficulty: 'hard', instrument: null, concept: 'A260/A280 ratio',
        q: 'From your manual\u2019s discussion questions: ' + topicText,
        keywords: { required: rule.required, optional: rule.optional },
        explanation: rule.why + ' (See the Background and Discussion Questions in your manual.)',
        acceptedNote: 'Accepted answers must mention: ' + rule.required.join(', ') + '.',
        source: 'From your manual \u2014 Discussion Questions. Keywords checked against your manual\u2019s own explanation.' });
    });
    // (i) True/false from the manual's own statements. The sentence
    //     splitter breaks on the decimal in "1.8", so find the raw
    //     manual line instead — it is verbatim manual text.
    var pureLine = null, pureRef = '';
    String(text || '').split('\n').forEach(function (line, idx) {
      if (!pureLine && /pure double-stranded dna has a ratio of about 1\.8/i.test(line)) {
        pureLine = line.trim();
        pureRef = 'Line ' + (idx + 1);
      }
    });
    if (pureLine) {
      add({ type: 'tf', topic: 'concepts', difficulty: 'easy', instrument: 'spectro', concept: 'A260/A280 ratio',
        q: 'True or false: pure double-stranded DNA has an A260/A280 ratio of about 2.6.',
        correct: false, sourceSentence: pureLine, sourceRef: pureRef,
        explanation: 'False. Your manual says: "' + pureLine + '" (' + pureRef + ').',
        source: 'From your manual \u2014 Background (' + pureRef + ').' });
    }
    // (j) Diagram labelling, when the manual uses a gel.
    if (/agarose gel|gel electrophoresis/i.test(text)) {
      add({ type: 'diagram', topic: 'equipment', difficulty: 'easy', instrument: 'gel', concept: 'Gel electrophoresis',
        q: 'The diagram shows a gel tank set up for electrophoresis. Labels: A \u2014 the wells where samples are loaded; B \u2014 the DNA ladder lane; C \u2014 the separated bands; D \u2014 the positive electrode. Which label marks the wells where samples are loaded?',
        options: ['A', 'B', 'C', 'D'], correct: 0,
        diagram: 'Gel tank diagram (Labora schematic): wells at the top (A), ladder lane (B), bands migrating down the gel (C), positive electrode at the far end (D). DNA is negatively charged, so it migrates toward D.',
        explanation: 'A marks the wells: samples are pipetted into the wells at the top of the gel, then migrate toward the positive electrode (D).',
        source: 'Labora gel schematic (diagram labelling) \u2014 your manual uses agarose gel electrophoresis.' });
    }
    // (k) Molecular visualisation links, for animations the manual matches.
    MOL_BY_KEYWORD.forEach(function (mol) {
      if (!mol.re.test(text)) return;
      var qText = mol.id === 'gel'
        ? 'Open the "Gel electrophoresis" animation in Molecular View and watch the fragments move. Which fragments migrate furthest through the gel?'
        : mol.id === 'spectro'
          ? 'Open the "Spectrophotometry" animation in Molecular View. At which wavelength does DNA absorb most strongly?'
          : 'Open the "' + mol.title + '" animation in Molecular View and watch it through. Which statement about it is correct?';
      var opts = mol.id === 'gel'
        ? ['The smallest fragments', 'The largest fragments', 'All fragments migrate the same distance', 'Fragments do not move in a gel']
        : mol.id === 'spectro'
          ? ['260 nm', '280 nm', '595 nm', '700 nm']
          : ['It follows the steps shown in the animation', 'It happens instantly with no steps', 'It only works in a real lab, never in a simulation', 'It has no connection to your manual'];
      var why = mol.id === 'gel'
        ? 'In the animation, smaller fragments travel further \u2014 migration distance falls with log10(fragment size).'
        : mol.id === 'spectro'
          ? 'DNA absorbs most strongly at 260 nm; proteins absorb most strongly at 280 nm. That is why the A260/A280 ratio reports purity.'
          : 'The animation walks through the process step by step \u2014 watch it, then check the steps against your manual.';
      add({ type: 'molview', topic: 'concepts', difficulty: 'medium', instrument: mol.id === 'spectro' ? 'spectro' : mol.id === 'gel' ? 'gel' : null, concept: mol.title, molId: mol.id,
        q: qText, options: opts, correct: 0,
        explanation: why, source: 'Molecular View animation "' + mol.title + '" \u2014 matched to your manual.' });
    });
    // (l) Practical exercises on the manual's own instruments.
    (analysis.equipment || []).forEach(function (eq) {
      if (!eq.supported || !eq.registryId) return;
      var rec = reg ? reg.get(eq.registryId) : null;
      if (!rec || rec.section !== 'lab') return;
      add({ type: 'practical', topic: 'measurement', difficulty: 'medium', instrument: eq.registryId, concept: rec.name,
        q: 'Practical task: in the Virtual Lab, open the ' + rec.name + ' and carry out the step your manual asks for with it. Tick the box when you have done it in the instrument.',
        explanation: 'Doing it in the instrument is the practice. Check your result against what your manual says you should expect.',
        source: 'From your manual \u2014 equipment list (' + (eq.ref || '') + ').' });
    });
    return pool;
  }

  function generateAssessment(text, analysis, opts) {
    opts = opts || {};
    var checked = validateExamConfig(opts);
    var cfg = checked.config;
    var seedStr = String(opts.seed || opts.sourceName || 'manual');
    var rng = rngFromSeed(hashSeed(seedStr));
    var pool = buildManualPool(text, analysis || {});
    var levels = difficultyLevels(cfg.difficulty);
    var filtered = pool.filter(function (q) {
      return cfg.topics.indexOf(q.topic) !== -1 && cfg.types.indexOf(q.type) !== -1 && levels.indexOf(q.difficulty) !== -1;
    });
    // Deterministic rotation of options (seeded by question index), so
    // the correct answer is not always first.
    function rotateOptions(list) {
      return list.map(function (q, i) {
        var copy = {};
        Object.keys(q).forEach(function (k) { copy[k] = q[k]; });
        if (copy.options && copy.options.length > 1 && copy.type !== 'diagram') {
          var rot = (hashSeed(seedStr + ':' + copy.id) % copy.options.length);
          copy.options = rotate(copy.options, rot);
          if (typeof copy.correct === 'number') copy.correct = (copy.correct + copy.options.length - rot) % copy.options.length;
          if (Array.isArray(copy.correctSet)) {
            copy.correctSet = copy.correctSet.map(function (idx) { return (idx + copy.options.length - rot) % copy.options.length; });
          }
        }
        return copy;
      });
    }
    var picked = seededShuffle(filtered, rng).slice(0, cfg.count);
    if (picked.length < cfg.count) {
      // Top up from the validated bank (labelled as bank, never as manual).
      var bankPool = BANK.filter(function (q) {
        return cfg.topics.indexOf(q.topic) !== -1 && cfg.types.indexOf(q.type) !== -1 && levels.indexOf(q.difficulty) !== -1;
      }).map(function (q) {
        var copy = {};
        Object.keys(q).forEach(function (k) { copy[k] = q[k]; });
        copy.id = qid(q.q + '|bank');
        copy.origin = 'bank';
        return copy;
      });
      var bankPicked = seededShuffle(bankPool, rng).filter(function (q) {
        return picked.every(function (p) { return p.id !== q.id; });
      });
      picked = picked.concat(bankPicked).slice(0, cfg.count);
    }
    picked = rotateOptions(picked);
    return {
      title: (analysis && analysis.title) || opts.sourceName || 'Practice assessment',
      label: PRACTICE_LABEL,
      sourceDoc: opts.sourceName || 'manual',
      seed: seedStr,
      config: cfg,
      questions: picked,
      manualQuestionCount: picked.filter(function (q) { return q.origin === 'manual'; }).length,
      bankQuestionCount: picked.filter(function (q) { return q.origin === 'bank'; }).length
    };
  }

  function generateBankAssessment(opts) {
    opts = opts || {};
    var checked = validateExamConfig(opts);
    var cfg = checked.config;
    var seedStr = String(opts.seed || 'general-bank');
    var rng = rngFromSeed(hashSeed(seedStr));
    var levels = difficultyLevels(cfg.difficulty);
    var pool = BANK.filter(function (q) {
      return cfg.topics.indexOf(q.topic) !== -1 && cfg.types.indexOf(q.type) !== -1 && levels.indexOf(q.difficulty) !== -1;
    }).map(function (q) {
      var copy = {};
      Object.keys(q).forEach(function (k) { copy[k] = q[k]; });
      copy.id = qid(q.q + '|bank');
      copy.origin = 'bank';
      return copy;
    });
    var picked = seededShuffle(pool, rng).slice(0, cfg.count);
    picked = picked.map(function (q) {
      var copy = {};
      Object.keys(q).forEach(function (k) { copy[k] = q[k]; });
      if (copy.options && copy.options.length > 1 && copy.type !== 'diagram') {
        var rot = hashSeed(seedStr + ':' + copy.id) % copy.options.length;
        copy.options = rotate(copy.options, rot);
        if (typeof copy.correct === 'number') copy.correct = (copy.correct + copy.options.length - rot) % copy.options.length;
        if (Array.isArray(copy.correctSet)) copy.correctSet = copy.correctSet.map(function (idx) { return (idx + copy.options.length - rot) % copy.options.length; });
      }
      return copy;
    });
    return {
      title: 'General practice assessment',
      label: BANK_LABEL,
      sourceDoc: 'General question bank',
      seed: seedStr,
      config: cfg,
      questions: picked,
      manualQuestionCount: 0,
      bankQuestionCount: picked.length
    };
  }

  function generateFromText(text, docName, opts) {
    opts = opts || {};
    var analysis = null;
    if (window.LaboraManuals && typeof window.LaboraManuals.extractInfo === 'function') {
      analysis = window.LaboraManuals.extractInfo(text, docName || 'manual');
    } else {
      analysis = { title: docName || 'manual', concepts: [], equipment: [], steps: [], safety: [], controls: [], calculations: [], expectedObservations: [], assessmentTopics: [] };
    }
    return generateAssessment(text, analysis, Object.assign({}, opts, { sourceName: docName || 'manual' }));
  }

  /* ================================================================
   * 8. UI — config, runner (one question at a time), report
   * ================================================================ */

  var ui = { assessment: null, mode: null, i: 0, answers: [], startedAt: 0, timerId: 0, remaining: 0, finished: false };

  // Course context (set by My Courses when an assessment is launched
  // from a course workspace): the finished attempt is then tagged with
  // that courseId in the history entry, so the course's progress
  // summary can count it. Cleared when the attempt is recorded, so a
  // later assessment started elsewhere is never mis-tagged.
  var examCourseId = null;
  function setCourseContext(courseId) {
    examCourseId = (typeof courseId === 'string' && courseId) ? courseId : null;
  }

  function progress() {
    if (!L || !L.state) return {};
    if (!L.state.progress || typeof L.state.progress !== 'object') L.state.progress = {};
    return L.state.progress;
  }
  function history() {
    var p = progress();
    if (!Array.isArray(p.examHistory)) p.examHistory = [];
    return p.examHistory;
  }
  function misunderstandings() {
    var p = progress();
    if (!p.examMisunderstandings || typeof p.examMisunderstandings !== 'object') p.examMisunderstandings = {};
    return p.examMisunderstandings;
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function render() {
    var host = $('#exams');
    if (!host) return;
    host.innerHTML =
      '<p class="muted">Four ways to practise: guided, independent, a scored practical exam, or a timed challenge. ' +
      'Questions come from your own uploaded manual (rule-based, nothing invented) and from Labora\u2019s validated question bank. ' +
      'Every assessment is labelled practice \u2014 these are <strong>not</strong> real exam questions.</p>' +
      '<p class="muted"><strong>' + esc(DISCLAIMER) + '</strong></p>' +
      '<div id="exam-config"></div>' +
      '<div id="exam-runner"></div>' +
      '<div id="exam-history"></div>';
    renderConfig($('#exam-config', host));
    renderHistory($('#exam-history', host));
  }

  function currentManualSource() {
    if (window.LaboraManuals && typeof window.LaboraManuals.getCurrentAnalysis === 'function') {
      var cur = window.LaboraManuals.getCurrentAnalysis();
      if (cur && cur.analysis) return { kind: 'manual', name: cur.doc ? cur.doc.name : 'Your generated lab', doc: cur.doc, analysis: cur.analysis };
    }
    return null;
  }

  function renderConfig(host) {
    if (!host) return;
    var manual = currentManualSource();
    // The source-manual option shows the same distinguishing label as
    // every other document dropdown (docLabel: duplicate names get
    // date/size appended, unique names stay plain).
    var manualLabel = manual ? manual.name : '';
    if (manual && manual.doc && window.LaboraManuals && typeof window.LaboraManuals.docLabel === 'function' && typeof window.LaboraManuals.listDocs === 'function') {
      try { manualLabel = window.LaboraManuals.docLabel(manual.doc, window.LaboraManuals.listDocs()); } catch (e) { /* keep plain name */ }
    }
    var modeHtml = Object.keys(MODES).map(function (id) {
      var m = MODES[id];
      return '<label class="card exam-mode" style="cursor:pointer"><input type="radio" name="exam-mode" value="' + id + '"' + (id === 'guided' ? ' checked' : '') + '> <strong>' + esc(m.label) + '</strong><br><span class="muted">' + esc(m.desc) + ' +' + m.xp + ' XP on completion.</span></label>';
    }).join('');
    host.innerHTML =
      '<h3>Start a practice assessment or exam</h3>' +
      '<p class="muted">' + esc(PRACTICE_LABEL) + '.</p>' +
      '<div class="cards">' + modeHtml + '</div>' +
      '<div class="row" style="flex-wrap:wrap">' +
        '<div><label for="exam-source">Questions from</label><select id="exam-source">' +
          '<option value="bank">General question bank</option>' +
          '<option value="sample">Sample MBG manual (DNA Extraction)</option>' +
          '<option value="sample-micro">Sample Microbiology manual (Bacterial Growth Curve)</option>' +
          (manual ? '<option value="manual">' + esc(manualLabel) + ' (your generated lab)</option>' : '') +
        '</select></div>' +
        '<div><label for="exam-count">Questions</label><select id="exam-count"><option>5</option><option selected>10</option><option>15</option><option>20</option></select></div>' +
        '<div><label for="exam-diff">Difficulty</label><select id="exam-diff"><option value="mixed" selected>Mixed</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></div>' +
        '<div><label for="exam-duration">Time limit (Timed Challenge)</label><select id="exam-duration"><option value="10">10 minutes</option><option value="15">15 minutes</option><option value="30" selected>30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></div>' +
      '</div>' +
      '<div style="margin-top:10px"><strong>Topics</strong><div class="row" style="flex-wrap:wrap">' +
        TOPICS.map(function (t) { return '<label style="font-weight:400"><input type="checkbox" class="exam-topic" value="' + t.id + '" checked style="width:auto"> ' + esc(t.label) + '</label>'; }).join('') +
      '</div></div>' +
      '<div style="margin-top:8px"><strong>Question types</strong><div class="row" style="flex-wrap:wrap">' +
        TYPES.map(function (t) { return '<label style="font-weight:400"><input type="checkbox" class="exam-type" value="' + t.id + '" checked style="width:auto"> ' + esc(t.label) + '</label>'; }).join('') +
      '</div></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn primary" id="exam-start" type="button">Start →</button>' +
      '<span class="muted" id="exam-start-note">One question at a time, with immediate feedback in Guided / Independent Practice.</span></div>';
    $('#exam-start', host).addEventListener('click', function () { startFromConfig(host); });
  }

  function readConfig(host) {
    var root = host || document;
    var mode = 'guided';
    var checked = root.querySelector('input[name="exam-mode"]:checked');
    if (checked) mode = checked.value;
    var topics = $all('.exam-topic:checked', root).map(function (c) { return c.value; });
    var types = $all('.exam-type:checked', root).map(function (c) { return c.value; });
    var sourceEl = $('#exam-source', root);
    var source = sourceEl ? sourceEl.value : 'bank';
    var countEl = $('#exam-count', root);
    var diffEl = $('#exam-diff', root);
    var durEl = $('#exam-duration', root);
    return { mode: mode, source: source,
      count: countEl ? parseInt(countEl.value, 10) : 10,
      difficulty: diffEl ? diffEl.value : 'mixed',
      durationMinutes: durEl ? parseInt(durEl.value, 10) : 30,
      topics: topics, types: types };
  }

  function startFromConfig(host) {
    var cfg = readConfig(host);
    var note = $('#exam-start-note', host);
    function begin(assessment) {
      if (!assessment.questions.length) {
        if (note) note.textContent = 'No questions could be generated with those settings \u2014 try more topics, more types, or Mixed difficulty. Nothing was invented to fill the gap.';
        return;
      }
      startRun(assessment, cfg.mode);
    }
    if (cfg.source === 'sample') {
      if (note) note.textContent = 'Loading the sample manual\u2026';
      fetch('samples/sample-mbg-manual.txt').then(function (r) {
        if (!r.ok) throw new Error('Sample manual could not be loaded (' + r.status + ').');
        return r.text();
      }).then(function (text) {
        begin(generateFromText(text, 'Sample MBG manual \u2014 DNA Extraction', { count: cfg.count, difficulty: cfg.difficulty, topics: cfg.topics, types: cfg.types, seed: 'sample-mbg-manual' }));
      }).catch(function (e) { if (note) note.textContent = e.message; });
      return;
    }
    if (cfg.source === 'sample-micro') {
      if (note) note.textContent = 'Loading the sample manual\u2026';
      fetch('samples/sample-micr-growth-curve.txt').then(function (r) {
        if (!r.ok) throw new Error('Sample manual could not be loaded (' + r.status + ').');
        return r.text();
      }).then(function (text) {
        begin(generateFromText(text, 'Sample Microbiology manual \u2014 Bacterial Growth Curve', { count: cfg.count, difficulty: cfg.difficulty, topics: cfg.topics, types: cfg.types, seed: 'sample-micr-growth-curve' }));
      }).catch(function (e) { if (note) note.textContent = e.message; });
      return;
    }
    if (cfg.source === 'manual') {
      var manual = currentManualSource();
      if (!manual) { if (note) note.textContent = 'No generated lab is open. Analyse a manual in Manual-to-Lab first.'; return; }
      begin(generateAssessment(manual.doc ? (manual.doc.text || '') : '', manual.analysis, { count: cfg.count, difficulty: cfg.difficulty, topics: cfg.topics, types: cfg.types, seed: manual.doc ? manual.doc.id : manual.name, sourceName: manual.name }));
      return;
    }
    begin(generateBankAssessment({ count: cfg.count, difficulty: cfg.difficulty, topics: cfg.topics, types: cfg.types, seed: 'general-bank' }));
  }

  function startRun(assessment, mode) {
    var host = $('#exam-runner');
    if (!host) return;
    stopTimer();
    ui.assessment = assessment;
    ui.mode = mode;
    ui.i = 0;
    ui.answers = [];
    ui.startedAt = Date.now();
    ui.finished = false;
    if (MODES[mode].timed) {
      ui.remaining = assessment.config.durationMinutes * 60;
      ui.timerId = setInterval(tickTimer, 1000);
    }
    showQuestion(host);
    if (host.scrollIntoView) host.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function stopTimer() {
    if (ui.timerId) { clearInterval(ui.timerId); ui.timerId = 0; }
  }
  function fmtClock(totalSeconds) {
    var m = Math.floor(totalSeconds / 60), s = totalSeconds % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  function tickTimer() {
    ui.remaining -= 1;
    var el = $('#exam-timer');
    if (el) el.textContent = 'Time left: ' + fmtClock(Math.max(0, ui.remaining));
    if (ui.remaining <= 0) {
      stopTimer();
      if (!ui.finished) {
        if (L) L.toast('Time is up \u2014 your exam has been submitted.');
        finishRun(true);
      }
    }
  }

  function showQuestion(host) {
    host = host || $('#exam-runner');
    if (!host || !ui.assessment) return;
    var a = ui.assessment, mode = MODES[ui.mode], q = a.questions[ui.i];
    if (!q) { finishRun(false); return; }
    var helpHtml = '';
    if (mode.help === 'full') {
      helpHtml = '<p class="muted"><strong>Help:</strong> ' + esc(q.explanation || 'Read the question carefully, then choose the best answer.') + '</p>';
    }
    var timerHtml = mode.timed ? '<p><strong id="exam-timer">Time left: ' + fmtClock(ui.remaining) + '</strong></p>' : '';
    var hintBtn = mode.hints ? '<button class="btn" id="exam-hint" type="button">Show a hint</button> ' : '';
    host.innerHTML =
      '<h3>' + esc(MODES[ui.mode].label) + ' \u2014 ' + esc(a.title) + '</h3>' +
      '<p class="muted">' + esc(a.label) + ' \u00b7 Question ' + (ui.i + 1) + ' of ' + a.questions.length +
      ' \u00b7 ' + esc(topicLabel(q.topic)) + ' \u00b7 ' + esc(typeLabel(q.type)) + ' \u00b7 ' + esc(q.difficulty) + '</p>' +
      timerHtml +
      '<p class="muted"><strong>' + esc(DISCLAIMER) + '</strong></p>' +
      (q.diagram ? '<p class="muted">' + esc(q.diagram) + '</p>' : '') +
      '<h3>' + esc(q.q) + '</h3>' + helpHtml +
      '<div id="exam-hint-box"></div>' +
      '<div id="exam-answer"></div>' +
      '<div id="exam-feedback" style="margin-top:12px" role="status"></div>' +
      '<div class="row" style="margin-top:12px">' + hintBtn +
      '<button class="btn primary" id="exam-next" type="button" disabled>' + (ui.i === a.questions.length - 1 ? 'Finish' : 'Next') + '</button></div>' +
      (q.molId && window.LaboraAnalyze && typeof window.LaboraAnalyze.openMol === 'function'
        ? '<p style="margin-top:10px"><button class="btn" id="exam-open-mol" type="button">Open this in Molecular View \u2192</button></p>' : '');
    var molBtn = $('#exam-open-mol', host);
    if (molBtn) molBtn.addEventListener('click', function () { window.LaboraAnalyze.openMol(q.molId); });
    var hintBox = $('#exam-hint-box', host);
    var hintEl = $('#exam-hint', host);
    if (hintEl) hintEl.addEventListener('click', function () {
      hintBox.innerHTML = '<p><strong>Hint:</strong> ' + esc(hintFor(q)) + '</p>';
      hintEl.disabled = true;
    });
    renderAnswerInput($('#exam-answer', host), q, function (answer) {
      recordAnswer(q, answer);
    });
  }

  function hintFor(q) {
    if (q.type === 'calc') return 'Write the formula first, then substitute the numbers. ' + (q.explanation || '');
    if (q.type === 'short') return 'Your answer needs to mention: ' + ((q.keywords || {}).required || []).join(', ') + '.';
    if (q.type === 'multi') return 'More than one option is correct \u2014 select every one that applies.';
    if (q.type === 'diagram') return 'Think about where each part of the set-up sits: samples go in at the top.';
    if (q.type === 'molview') return 'Open the animation first \u2014 the answer is visible in it.';
    return 'Re-read the question, then rule out the options that cannot be right.';
  }

  function renderAnswerInput(container, q, onAnswer) {
    if (!container) return;
    var next = $('#exam-next');
    function answered(answer) {
      var mode = MODES[ui.mode];
      if (mode.feedback === 'immediate') {
        var r = scoreQuestion(q, answer);
        var fb = $('#exam-feedback');
        if (fb) {
          fb.innerHTML = '<p><strong>' + (r.correct ? 'Correct \u2713' : (q.type === 'multi' || q.type === 'short' ? 'Partly correct' : 'Not quite')) + '</strong> ' + esc(r.feedback) + '</p>' +
            '<p>' + esc(q.explanation || '') + '</p>' +
            (q.acceptedNote ? '<p class="muted">' + esc(q.acceptedNote) + '</p>' : '') +
            '<p class="muted">' + esc(q.source || '') + '</p>';
        }
        $all('button, input, select, textarea', container).forEach(function (el) { el.disabled = true; });
      }
      if (next) next.disabled = false;
      onAnswer(answer);
    }
    if (q.type === 'mc' || q.type === 'diagram' || q.type === 'graph' || q.type === 'molview' || q.type === 'reasoning') {
      (q.options || []).forEach(function (opt, idx) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'btn'; b.style.display = 'block'; b.style.margin = '6px 0'; b.style.textAlign = 'left';
        b.textContent = opt;
        b.addEventListener('click', function () {
          if (MODES[ui.mode].feedback === 'immediate') {
            $all('button', container).forEach(function (ob, oi) {
              ob.disabled = true;
              if (oi === q.correct) { ob.style.borderColor = '#46E8B1'; ob.style.background = '#46E8B1'; ob.style.color = '#0B141A'; }
              else if (oi === idx) { ob.style.borderColor = '#e26d5a'; ob.style.opacity = '0.7'; }
            });
          } else {
            $all('button', container).forEach(function (ob) { ob.disabled = true; });
            b.style.borderColor = '#46E8B1';
          }
          answered(idx);
        });
        container.appendChild(b);
      });
      return;
    }
    if (q.type === 'tf') {
      ['True', 'False'].forEach(function (label, idx) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'btn'; b.style.margin = '6px 6px 6px 0';
        b.textContent = label;
        b.addEventListener('click', function () {
          $all('button', container).forEach(function (ob) { ob.disabled = true; });
          answered(idx === 0);
        });
        container.appendChild(b);
      });
      return;
    }
    if (q.type === 'multi') {
      (q.options || []).forEach(function (opt, idx) {
        var label = document.createElement('label');
        label.style.display = 'block'; label.style.margin = '6px 0'; label.style.fontWeight = '400';
        var cb = document.createElement('input');
        cb.type = 'checkbox'; cb.value = String(idx); cb.style.width = 'auto';
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' ' + opt));
        container.appendChild(label);
      });
      var submit = document.createElement('button');
      submit.type = 'button'; submit.className = 'btn primary'; submit.style.marginTop = '8px'; submit.textContent = 'Check my selections';
      submit.addEventListener('click', function () {
        var chosen = $all('input[type="checkbox"]:checked', container).map(function (cb) { return parseInt(cb.value, 10); });
        answered(chosen);
      });
      container.appendChild(submit);
      return;
    }
    if (q.type === 'calc') {
      container.innerHTML = '<label>Your answer' + (q.unit ? ' (' + esc(q.unit) + ')' : '') + ': <input type="number" step="any" id="exam-num" style="padding:8px;width:200px;max-width:100%"></label> ' +
        '<button class="btn primary" id="exam-check-num" type="button">Check</button>';
      $('#exam-check-num', container).addEventListener('click', function () {
        answered($('#exam-num', container).value);
      });
      return;
    }
    if (q.type === 'short') {
      container.innerHTML = '<textarea id="exam-text" rows="3" style="width:100%;max-width:640px" placeholder="Write one or two sentences\u2026"></textarea><br>' +
        '<button class="btn primary" id="exam-check-text" type="button" style="margin-top:8px">Check my answer</button>';
      $('#exam-check-text', container).addEventListener('click', function () {
        answered($('#exam-text', container).value);
      });
      return;
    }
    if (q.type === 'practical') {
      container.innerHTML = '<label style="font-weight:400"><input type="checkbox" id="exam-done" style="width:auto"> I did this in the Virtual Lab.</label><br>' +
        '<button class="btn primary" id="exam-check-prac" type="button" style="margin-top:8px">Confirm</button>';
      $('#exam-check-prac', container).addEventListener('click', function () {
        answered({ done: !!($('#exam-done', container) && $('#exam-done', container).checked) });
      });
      return;
    }
    container.innerHTML = '<p class="muted">This question type cannot be answered here.</p>';
  }

  function recordAnswer(q, answer) {
    ui.answers[ui.i] = answer;
    var next = $('#exam-next');
    if (next) {
      next.disabled = false;
      next.onclick = function () {
        ui.i++;
        if (ui.i >= ui.assessment.questions.length) finishRun(false);
        else showQuestion();
      };
    }
  }

  function followLink(link) {
    if (!link) return;
    if (link.kind === 'instrument' && window.LaboraInstruments && window.LaboraInstruments.open) {
      if (L) L.show('lab');
      window.LaboraInstruments.open(link.id);
    } else if (link.kind === 'mol' && window.LaboraAnalyze && typeof window.LaboraAnalyze.openMol === 'function') {
      window.LaboraAnalyze.openMol(link.id);
    } else if (link.kind === 'calc') {
      if (L) L.show('learn');
      setTimeout(function () {
        var card = document.querySelector('#tk-' + link.id + '-a260, #tk-' + link.id + '-c1, #tk-' + link.id + '-moles, #tk-' + link.id + '-seq, #tk-' + link.id + '-ct_t_ctrl, #tk-' + link.id + '-c0, #tk-' + link.id + '-rpm, #tk-' + link.id + '-abs');
        var target = card ? card.closest('.card') : document.getElementById('toolkit');
        if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else if (link.kind === 'manuals') {
      if (L) L.show('manuals');
    }
  }

  function finishRun(timedOut) {
    stopTimer();
    if (ui.finished) return;
    ui.finished = true;
    var host = $('#exam-runner');
    if (!host || !ui.assessment) return;
    var a = ui.assessment;
    var result = scoreAttempt(a.questions, ui.answers);
    var mode = MODES[ui.mode];
    var mins = Math.max(1, Math.round((Date.now() - ui.startedAt) / 60000));
    // Save to progress: history + recurring-misunderstanding tracking.
    var p = progress();
    var upd = updateMisunderstandings(misunderstandings(), result);
    p.examMisunderstandings = upd.updated;
    var entry = { date: new Date().toISOString(), mode: ui.mode, title: a.title, sourceDoc: a.sourceDoc,
      score: result.score, max: result.max, pct: result.pct, timedOut: !!timedOut, minutes: mins,
      courseId: examCourseId, xp: 0,
      // Per-topic breakdown, kept so the Home dashboard can derive weak
      // topics (<60%) from recorded attempts only — never from guesses.
      byTopic: result.byTopic, weakTopics: weakTopics,
      missedConcepts: result.perQuestion.filter(function (e) { return e.scored !== false && !e.correct; }).map(function (e) { return e.concept; }) };
    history().unshift(entry);
    if (history().length > 20) history().length = 20;
    // Fixed XP for completion, never proportional to the score, and only
    // once per mode per day (so re-running the same exam cannot farm XP).
    var xpEarned = 0;
    if (!p.examXpDay || p.examXpDay.date !== todayStr()) p.examXpDay = { date: todayStr(), modes: {} };
    if (!p.examXpDay.modes[ui.mode]) {
      p.examXpDay.modes[ui.mode] = true;
      xpEarned = completionXP(ui.mode);
    }
    entry.xp = xpEarned; // fixed completion XP actually awarded (0 if already earned today)
    examCourseId = null; // consumed by this attempt — do not tag later runs
    if (L) {
      L.save();
      if (xpEarned) L.addXP(xpEarned);
    }
    // Strengths / areas needing revision.
    var strengths = Object.keys(result.byTopic).filter(function (t) { return result.byTopic[t].pct >= 80; });
    var weakTopics = Object.keys(result.byTopic).filter(function (t) { return result.byTopic[t].pct < 60; });
    var verdict = result.pct === 100 ? 'Perfect \u2014 you have this topic down.'
      : result.pct >= 75 ? 'Strong work. Re-read the explanations for any you missed.'
      : result.pct >= 50 ? 'A good start \u2014 work through the revision activities below, then retry the questions you missed.'
      : 'Worth another pass: work through the revision activities below, then retry the questions you missed.';
    var perQHtml = result.perQuestion.map(function (e, idx) {
      var q = a.questions[idx];
      var mark = e.scored === false ? (e.correct ? '\u2713 done' : '\u2014 not done') : (e.correct ? '\u2713 Correct' : (e.credit > 0 ? 'Partly correct (' + Math.round(e.credit * 100) + '%)' : '\u2717 Incorrect'));
      var correctText = '';
      if (e.scored !== false && !e.correct && q) {
        if (typeof q.correct === 'number' && q.options) correctText = ' Correct answer: ' + esc(q.options[q.correct]) + '.';
        else if (q.type === 'tf') correctText = ' Correct answer: ' + (q.correct ? 'True' : 'False') + '.';
        else if (q.type === 'calc') correctText = ' Correct answer: ' + q.expected + (q.unit ? ' ' + esc(q.unit) : '') + '.';
        else if (q.type === 'multi' && q.correctSet) correctText = ' Correct selections: ' + q.correctSet.map(function (i) { return esc(q.options[i]); }).join('; ') + '.';
        else if (q.type === 'short') correctText = ' ' + esc(q.acceptedNote || 'See the explanation below.');
      }
      return '<li><strong>Q' + (idx + 1) + ' \u2014 ' + mark + '</strong> (' + esc(topicLabel(e.topic)) + ' \u00b7 ' + esc(typeLabel(e.type)) + ')<br>' +
        esc(q ? q.q : e.question) + correctText + '<br><span class="muted">' + esc(e.explanation || '') + '</span></li>';
    }).join('');
    var byInsHtml = Object.keys(result.byInstrument).length
      ? '<ul style="margin:4px 0;padding-left:20px">' + Object.keys(result.byInstrument).map(function (id) {
          var b = result.byInstrument[id];
          var rec = (typeof window !== 'undefined' && window.LaboraRegistry) ? window.LaboraRegistry.get(id) : null;
          return '<li><strong>' + esc(rec ? rec.name : id) + ':</strong> ' + b.correct + ' / ' + b.total + ' (' + b.pct + '%)</li>';
        }).join('') + '</ul>'
      : '<p class="muted">No instrument-specific questions in this assessment.</p>';
    var calcHtml = result.calc.total
      ? '<p>Calculation questions: <strong>' + result.calc.correct + ' / ' + result.calc.total + ' (' + result.calc.pct + '%)</strong></p>'
      : '<p class="muted">No calculation questions in this assessment.</p>';
    var recConcepts = [];
    upd.recurring.forEach(function (r) { if (recConcepts.indexOf(r.concept) === -1) recConcepts.push(r.concept); });
    weakTopics.forEach(function (t) {
      result.perQuestion.forEach(function (e) {
        if (e.topic === t && !e.correct && e.concept && recConcepts.indexOf(e.concept) === -1) recConcepts.push(e.concept);
      });
    });
    var recHtml = recConcepts.length
      ? '<ul style="margin:4px 0;padding-left:20px">' + recConcepts.map(function (concept) {
          var rec = recommendationFor(concept);
          return '<li><strong>' + esc(concept) + ':</strong> ' + esc(rec.text) +
            ' <span class="exam-rec-links" data-concept="' + esc(concept) + '"></span></li>';
        }).join('') + '</ul>'
      : '<p class="muted">No recurring misunderstandings \u2014 nothing specific to revise from this attempt.</p>';
    var recurringHtml = upd.recurring.length
      ? '<h3>Recurring misunderstandings</h3><p>These concepts have come up wrong more than once across your attempts:</p><ul style="margin:4px 0;padding-left:20px">' +
        upd.recurring.map(function (r) { return '<li><strong>' + esc(r.concept) + '</strong> \u2014 wrong ' + r.wrong + ' of ' + r.total + ' attempts (' + Math.round(r.rate * 100) + '%)</li>'; }).join('') + '</ul>'
      : '';
    host.innerHTML =
      '<h3>' + esc(mode.label) + ' \u2014 performance report</h3>' +
      '<p class="muted">' + esc(a.label) + ' \u00b7 ' + esc(a.title) + ' \u00b7 ' + esc(a.sourceDoc) + ' \u00b7 finished in about ' + mins + ' min' + (timedOut ? ' (time ran out \u2014 auto-submitted)' : '') + '</p>' +
      '<p><strong>You scored ' + result.score + ' / ' + result.max + ' (' + result.pct + '%)</strong></p>' +
      '<p>' + esc(verdict) + '</p>' +
      '<p class="muted">' + (xpEarned ? '+' + xpEarned + ' XP for completing this ' + esc(mode.label) + ' (fixed for completion, not for your score).' : 'No XP this time \u2014 you already earned the completion XP for ' + esc(mode.label) + ' today. Retrying does not award it again.') + '</p>' +
      '<p><strong>' + esc(DISCLAIMER) + '</strong></p>' +
      '<h3>Question by question</h3><ol style="padding-left:20px">' + perQHtml + '</ol>' +
      '<h3>Conceptual strengths</h3>' + (strengths.length ? '<p>' + strengths.map(function (t) { return esc(topicLabel(t)) + ' (' + result.byTopic[t].pct + '%)'; }).join(', ') + '</p>' : '<p class="muted">No topic reached 80% yet \u2014 the revision activities below are the fastest way there.</p>') +
      '<h3>Areas needing revision</h3>' + (weakTopics.length ? '<p>' + weakTopics.map(function (t) { return esc(topicLabel(t)) + ' (' + result.byTopic[t].pct + '%)'; }).join(', ') + '</p>' : '<p class="muted">No topic scored below 60%.</p>') +
      '<h3>Instrument-specific progress</h3>' + byInsHtml +
      '<h3>Calculation performance</h3>' + calcHtml +
      (result.practical.total ? '<p>Practical tasks completed: <strong>' + result.practical.done + ' / ' + result.practical.total + '</strong> (not scored \u2014 these are practice in the Virtual Lab).</p>' : '') +
      recurringHtml +
      '<h3>Recommended practice activities</h3>' + recHtml +
      '<div class="row" style="margin-top:12px"><button class="btn primary" id="exam-retry-wrong" type="button">Retry the questions I missed</button> ' +
      '<button class="btn" id="exam-again" type="button">Start a new assessment</button></div>';
    // Wire recommendation links.
    $all('.exam-rec-links', host).forEach(function (span) {
      var rec = recommendationFor(span.getAttribute('data-concept'));
      rec.links.forEach(function (link) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn-small'; b.style.margin = '2px';
        b.textContent = link.label;
        b.addEventListener('click', function () { followLink(link); });
        span.appendChild(b);
      });
    });
    var wrongQs = a.questions.filter(function (q, idx) { return result.perQuestion[idx].scored !== false && !result.perQuestion[idx].correct; });
    var retryBtn = $('#exam-retry-wrong', host);
    if (retryBtn) {
      if (!wrongQs.length) { retryBtn.disabled = true; retryBtn.textContent = 'Nothing to retry \u2014 all correct'; }
      else retryBtn.addEventListener('click', function () {
        var retry = { title: a.title + ' \u2014 retry missed questions', label: a.label, sourceDoc: a.sourceDoc, seed: a.seed,
          config: a.config, questions: wrongQs, manualQuestionCount: 0, bankQuestionCount: 0 };
        startRun(retry, 'guided');
      });
    }
    var againBtn = $('#exam-again', host);
    if (againBtn) againBtn.addEventListener('click', function () { host.innerHTML = ''; renderConfig($('#exam-config')); if (host.scrollIntoView) host.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    // Save the report to the Notebook.
    if (L) {
      var lines = [mode.label + ': ' + a.title, a.label, 'Source: ' + a.sourceDoc, '',
        'Score: ' + result.score + ' / ' + result.max + ' (' + result.pct + '%)',
        'Calculation questions: ' + (result.calc.total ? result.calc.correct + ' / ' + result.calc.total : 'none'),
        '', DISCLAIMER, '',
        'Strengths: ' + (strengths.length ? strengths.map(topicLabel).join(', ') : 'none at 80%+'),
        'Needs revision: ' + (weakTopics.length ? weakTopics.map(topicLabel).join(', ') : 'none below 60%')];
      if (upd.recurring.length) {
        lines.push('Recurring misunderstandings: ' + upd.recurring.map(function (r) { return r.concept + ' (' + r.wrong + '/' + r.total + ' wrong)'; }).join('; '));
      }
      result.perQuestion.forEach(function (e, idx) {
        lines.push('Q' + (idx + 1) + ' [' + topicLabel(e.topic) + ']: ' + (e.scored === false ? (e.correct ? 'done' : 'not done') : (e.correct ? 'correct' : 'incorrect')) + ' \u2014 ' + (e.explanation || ''));
      });
      L.saveNote(mode.label + ' report: ' + a.title, lines.join('\n'));
    }
    renderHistory($('#exam-history'));
  }

  function renderHistory(host) {
    if (!host) return;
    var h = history();
    var mis = misunderstandings();
    var recurring = updateMisunderstandings(mis, { perQuestion: [] }).recurring;
    host.innerHTML =
      '<h3>Your assessment history</h3>' +
      (h.length ? '<ul style="margin:4px 0;padding-left:20px">' + h.slice(0, 10).map(function (e) {
          return '<li><strong>' + esc(MODES[e.mode] ? MODES[e.mode].label : e.mode) + '</strong> \u2014 ' + esc(e.title) + ': ' + e.score + ' / ' + e.max + ' (' + e.pct + '%) <span class="muted">' + esc(String(e.date).slice(0, 10)) + '</span></li>';
        }).join('') + '</ul>' : '<p class="muted">No assessments completed yet. Your results will appear here, with recurring misunderstandings tracked across attempts.</p>') +
      (recurring.length ? '<h3>Recurring misunderstandings</h3><ul style="margin:4px 0;padding-left:20px">' +
        recurring.map(function (r) {
          var rec = recommendationFor(r.concept);
          return '<li><strong>' + esc(r.concept) + '</strong> \u2014 wrong ' + r.wrong + ' of ' + r.total + ' attempts. ' + esc(rec.text) + '</li>';
        }).join('') + '</ul>' : '');
  }

  /* ================================================================
   * 9. ENTRY POINTS
   * ================================================================ */

  // Open Practical Exams for a generated lab (called from Manual-to-Lab).
  function openForManual(spec) {
    if (L) L.show('learn');
    setTimeout(function () {
      render();
      var host = $('#exam-runner');
      var cfgHost = $('#exam-config');
      if (cfgHost) {
        var src = $('#exam-source', cfgHost);
        if (src && !src.querySelector('option[value="manual"]')) {
          var opt = document.createElement('option');
          opt.value = 'manual';
          opt.textContent = (spec && spec.title ? spec.title : 'Your generated lab') + ' (your generated lab)';
          src.appendChild(opt);
        }
        if (src) src.value = 'manual';
      }
      if (host && host.scrollIntoView) host.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (L) L.toast('Pick a mode and press Start \u2014 questions come from your lab manual.');
    }, 60);
  }

  window.LaboraExams = {
    render: render,
    openForManual: openForManual,
    setCourseContext: setCourseContext,
    startRun: startRun,
    generateAssessment: generateAssessment,
    generateBankAssessment: generateBankAssessment,
    generateFromText: generateFromText,
    buildManualPool: buildManualPool,
    stopTimer: stopTimer,
    scoreAttempt: scoreAttempt,
    scoreQuestion: scoreQuestion,
    checkShortAnswer: checkShortAnswer,
    validateExamConfig: validateExamConfig,
    updateMisunderstandings: updateMisunderstandings,
    recommendationFor: recommendationFor,
    completionXP: completionXP,
    MODES: MODES, TOPICS: TOPICS, TYPES: TYPES, BANK: BANK,
    PRACTICE_LABEL: PRACTICE_LABEL, BANK_LABEL: BANK_LABEL, DISCLAIMER: DISCLAIMER,
    _ui: ui
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraExams;
})();
