// Labora Manual-to-Lab (manuals.js) — document uploads + rule-based
// Manual-to-Lab engine. NO AI, NO invented instructions.
//
// What this does:
//   1. Accepts a real lab manual as PDF, DOCX or TXT (drag-and-drop,
//      file picker, or pasted text). Images are accepted for preview
//      only — OCR is NOT available, and the UI says so honestly.
//   2. Extracts structure from the text with deterministic rules
//      (headings, keywords, line references). Every extracted item
//      carries the line it came from and a confidence note.
//   3. Shows the extracted information for the user to correct
//      BEFORE anything is generated.
//   4. Builds a validated experiment spec (validateSpec) from the
//      corrected extraction. Equipment comes ONLY from the
//      LaboraRegistry; anything not in the registry is listed as
//      "Unsupported — conceptual explanation only" and never simulated.
//   5. "Enter My Virtual Lab" opens the generated lab as a guided
//      session reusing Labora's existing models and calculators.
//
// Storage: per-account via /api/documents when logged in, localStorage
// when signed out. Total cap 2 MB per account.
(function () {
  'use strict';
  var L = window.Labora;

  var SPEC_VERSION = 1;
  var LS_KEY = 'labora-manuals-v1';
  var MAX_TOTAL_BYTES = 2 * 1024 * 1024; // 2 MB per account / browser
  var MAX_DOC_TEXT = 500 * 1024;         // 500 KB extracted text per document
  var PREVIEW_CHARS = 500;

  var KNOWN_DISCIPLINES = ['molecular biology', 'genetics', 'chemistry', 'biochemistry', 'microbiology', 'cell biology', 'analytical chemistry'];
  var TOOLKIT_IDS = ['molarity', 'dilution', 'a260', 'tm', 'ddct', 'serial', 'rcf', 'beer', 'stoich', 'yield', 'dose-prep', 'pharm-percent', 'form-molarity', 'dissolution-pct', 'dose-volume', 'batch-qty'];
  var MOL_IDS = ['replication', 'transcription', 'translation', 'pcr', 'gel', 'enzyme', 'membrane', 'mitosis', 'crispr', 'titration', 'spectro', 'microscopy', 'basepairing', 'diffusion', 'chromatography', 'folding', 'gene-expression', 'receptor'];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }
  // Display label for a document. Documents with the same name (e.g. two
  // pastes both called "Pasted manual") are indistinguishable in a
  // dropdown, so a duplicate name gets its date/time and size appended.
  // A unique name is shown unchanged.
  function docLabel(doc, all) {
    if (!doc) return '';
    var list = all || docs;
    var dup = false;
    (list || []).forEach(function (x) { if (x.id !== doc.id && x.name === doc.name) dup = true; });
    if (!dup) return doc.name;
    var when = '';
    try {
      when = new Date(doc.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    } catch (e) { when = ''; }
    return doc.name + (when ? ' — ' + when : '') + ' · ' + fmtSize(doc.size || 0);
  }
  function uid() {
    return 'doc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function clampText(t) { return String(t).length > MAX_DOC_TEXT ? String(t).slice(0, MAX_DOC_TEXT) : String(t); }

  /* ================================================================
   * 1. RULE-BASED EXTRACTION (pure — no DOM, no network)
   * ================================================================ */

  var DISCIPLINE_KEYWORDS = {
    'molecular biology': ['dna', 'rna', 'plasmid', 'pcr', 'gel electrophoresis', 'primer', 'restriction', 'cloning', 'genomic dna'],
    'genetics': ['gene', 'allele', 'genotype', 'phenotype', 'inheritance', 'mutation', 'chromosome', 'genome'],
    'chemistry': ['titration', 'molarity', 'acid', 'base', 'ph ', 'buffer solution', 'reaction', 'mole'],
    'biochemistry': ['enzyme', 'protein', 'bradford', 'absorbance', 'kinetics', 'substrate', 'amino acid'],
    'microbiology': ['bacteria', 'e. coli', 'culture', 'colony', 'gram stain', 'agar', 'sterile', 'microbe'],
    'cell biology': ['cell', 'membrane', 'mitosis', 'organelle', 'cytoplasm', 'nucleus', 'microscope'],
    'analytical chemistry': ['chromatography', 'hplc', 'spectroscopy', 'retention', 'calibration curve', 'mass spectrometer']
  };

  // Concept terms the quiz builder and the calculators/molecular-view
  // linking look for. Each term is only ever reported if it actually
  // appears in the manual text.
  var CONCEPT_TERMS = [
    { term: 'A260/A280 ratio', re: /a260\s*\/\s*a280/i, question: 'What does your manual say about the A260/A280 ratio?' },
    { term: 'DNA concentration', re: /concentration/i, question: 'What does your manual say about measuring DNA concentration?' },
    { term: 'Silica spin column', re: /silica|spin column/i, question: 'What does your manual say about the silica spin column?' },
    { term: 'Gel electrophoresis', re: /gel electrophoresis|agarose gel/i, question: 'What does your manual say you should see on the gel?' },
    { term: 'PCR', re: /\bpcr\b|polymerase chain reaction/i, question: 'What does your manual say about PCR?' },
    { term: 'Centrifugation', re: /centrifug/i, question: 'What does your manual say about the centrifugation step?' },
    { term: 'Controls', re: /control|blank/i, question: 'Which control does your manual include, and why?' },
    { term: 'DNA purity', re: /purity|contamination/i, question: 'What does your manual say about DNA purity or contamination?' },
    { term: 'Lysis', re: /lys(is|ed|ing)/i, question: 'What does your manual say about the lysis step?' },
    { term: 'Primers', re: /primer/i, question: 'What does your manual say about primers?' },
    { term: 'Enzyme kinetics', re: /enzyme|michaelis|vmax|km\b/i, question: 'What does your manual say about the enzyme step?' },
    { term: 'Gram staining', re: /gram stain/i, question: 'What does your manual say about Gram staining?' },
    { term: 'Serial dilution', re: /serial dilution|dilution factor/i, question: 'What does your manual say about dilution?' },
    { term: 'Titration', re: /titrat/i, question: 'What does your manual say about the titration?' },
    { term: 'Spectrophotometry', re: /spectrophotometr|absorbance|nanodrop/i, question: 'What does your manual say about the absorbance reading?' }
  ];

  // Words that mark a chunk of an equipment list as equipment even when
  // it matches no registry entry — used to catch genuinely unsupported
  // items instead of silently dropping them.
  var EQUIPMENT_HINTS = ['meter', 'scope', 'cycler', 'centrifuge', 'cytometer', 'spectrometer', 'spectrophotometer', 'freezer', 'incubator', 'shaker', 'tank', 'bath', 'burner', 'hood', 'autoclave', 'pipette', 'gel', 'balance', 'chromatograph', 'analyser', 'analyzer', 'reader', 'imager', 'thermocycler'];

  // Headings may carry numbering and/or bold markers from pasted text
  // ("1. Objectives", "**Objective:**", "*Safety*") — the label regexes
  // below tolerate those so the heading is still recognised.
  var SECTION_HEADINGS = [
    { key: 'objectives', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(objectives?|aims?|purpose|learning outcomes?)(?:[*_]{1,2})?\b/i },
    { key: 'background', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(background|introduction|theory|principle|principles)(?:[*_]{1,2})?\b/i },
    { key: 'equipment', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(equipment|materials?|apparatus|reagents?|what you need)(?:[*_]{1,2})?\b/i },
    { key: 'procedure', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(procedure|method|protocol|steps?|workflow|experimental procedure)(?:[*_]{1,2})?\b/i },
    { key: 'results', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(expected results?|results?|observations?|what to expect)(?:[*_]{1,2})?\b/i },
    { key: 'calculations', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(calculations?|data analysis|analysis|working out)(?:[*_]{1,2})?\b/i },
    { key: 'controls', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(controls?)(?:[*_]{1,2})?\b/i },
    { key: 'safety', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(safety|hazards?|precautions?|risk)(?:[*_]{1,2})?\b/i },
    { key: 'assessment', re: /^\s*(?:\d+[.)]\s*)?(?:[*_]{1,2})?(discussion questions?|assessment|questions?|review questions?)(?:[*_]{1,2})?\b/i }
  ];

  function linesOf(text) {
    return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  }
  function ref(n) { return 'Line ' + n; }
  function isHeading(line) {
    return SECTION_HEADINGS.some(function (h) { return h.re.test(line); });
  }
  function sectionOf(line) {
    for (var i = 0; i < SECTION_HEADINGS.length; i++) {
      if (SECTION_HEADINGS[i].re.test(line)) return SECTION_HEADINGS[i].key;
    }
    return null;
  }
  // Text after a heading label on the same line: "Objective: <text>",
  // "**Aim:** <text>", "Safety — <text>". Only an explicit separator
  // (colon or dash) counts — a bare heading ("1. Objectives") has none,
  // and a heading with no separator must not swallow the next words as
  // a fragment. Without this, a one-line objective was discarded whole:
  // the heading line was consumed as a heading and its text never
  // reached the objectives list.
  function inlineAfterHeading(line, key) {
    var h = null;
    SECTION_HEADINGS.forEach(function (x) { if (x.key === key) h = x; });
    if (!h) return '';
    var m = line.match(h.re);
    if (!m) return '';
    var rest = line.slice(m[0].length);
    var sep = rest.match(/^\s*(?:[*_]{1,2})?\s*[:\u2013\u2014-]\s*(.+)$/);
    return sep ? sep[1].trim() : '';
  }
  function sentencesOf(text) {
    // Sentence candidates, split line-by-line so a heading line can never
    // merge with the next line into a fake "sentence", and so that
    // abbreviations such as "E. coli" do not produce fragments: only
    // complete sentences (ending in . ! ?) of 50–240 chars qualify.
    // Quiz answers are drawn from these sentences, so a fragment here
    // would become a fragmentary quiz option.
    var out = [];
    // Join the lines inside each paragraph first: real manuals (and PDF
    // text extraction) wrap sentences across lines, so splitting
    // line-by-line produced fragments such as "...has a ratio of about 1."
    // Paragraphs are blank-line separated, so a heading can never merge
    // with the body text that follows it.
    String(text || '').split(/\n\s*\n/).forEach(function (para) {
      var flat = para.replace(/\s+/g, ' ').trim();
      var m = flat.match(/[^.!?]+[.!?]+["']?/g);
      (m || []).forEach(function (s) {
        s = s.trim();
        // Drop a leading section heading that shares a paragraph with its
        // first sentence ("2. Background Genomic DNA is...").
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

  function detectDiscipline(text) {
    var lower = String(text || '').toLowerCase();
    var best = null, bestScore = 0;
    Object.keys(DISCIPLINE_KEYWORDS).forEach(function (d) {
      var score = 0;
      DISCIPLINE_KEYWORDS[d].forEach(function (kw) {
        var idx = lower.indexOf(kw), count = 0;
        while (idx !== -1 && count < 5) { count++; idx = lower.indexOf(kw, idx + kw.length); }
        score += count;
      });
      if (score > bestScore) { bestScore = score; best = d; }
    });
    if (!best) return { discipline: 'general', confidence: 'low', note: 'No discipline keywords were found in the manual text.' };
    var conf = bestScore >= 4 ? 'high' : bestScore >= 2 ? 'medium' : 'low';
    return { discipline: best, confidence: conf, note: bestScore + ' keyword match(es) for ' + best + ' in the manual text.' };
  }

  // Extract every equipment mention. Registry entries come first (longest
  // alias wins); anything in the equipment section that looks like
  // equipment but matches nothing is kept as unsupported (registryId null).
  function extractEquipment(lines, sections) {
    var found = [];
    var seen = {};
    function add(name, registryId, lineNo, confidence) {
      var key = (registryId || 'unsup:' + name.toLowerCase());
      if (seen[key]) return;
      seen[key] = true;
      var rec = registryId && window.LaboraRegistry ? window.LaboraRegistry.get(registryId) : null;
      found.push({
        name: name, registryId: registryId || null,
        supported: !!(rec && rec.modelType !== 'conceptual'),
        modelType: rec ? rec.modelType : 'unsupported',
        ref: ref(lineNo), confidence: confidence,
        explanation: rec ? rec.description : 'Not in Labora\u2019s instrument registry, so it cannot be simulated.'
      });
    }
    var reg = window.LaboraRegistry;
    var aliases = reg ? Object.keys(reg.ALIASES).sort(function (a, b) { return b.length - a.length; }) : [];
    function scanLine(line, lineNo, confidence) {
      var lower = line.toLowerCase();
      aliases.forEach(function (alias) {
        if (lower.indexOf(alias) !== -1) {
          var rec = reg.byName(alias);
          if (rec) add(rec.name, reg.ALIASES[alias], lineNo, confidence);
        }
      });
    }
    // Whole text first (mentions anywhere count), then the equipment
    // section for unknown items.
    lines.forEach(function (line, i) { scanLine(line, i + 1, 'medium'); });
    var eqLines = sections.equipment || [];
    eqLines.forEach(function (item) {
      var chunks = item.text.split(/[,;]|\s+and\s+/);
      chunks.forEach(function (chunk) {
        var c = chunk.replace(/^\s*(?:\d+[.)]\s*|[-•*]\s*)/, '').trim();
        if (c.length < 3 || c.length > 70) return;
        var lower = c.toLowerCase();
        if (aliases.some(function (a) { return lower.indexOf(a) !== -1; })) return; // already captured
        if (EQUIPMENT_HINTS.some(function (h) { return lower.indexOf(h) !== -1; })) {
          add(c.replace(/\s+/g, ' ').replace(/\(.*?\)/g, '').trim(), null, item.n, 'low');
        }
      });
    });
    return found;
  }

  function extractInfo(text, docName) {
    var lines = linesOf(text);
    var sections = {};
    var current = null;
    lines.forEach(function (line, i) {
      var key = sectionOf(line);
      if (key) {
        current = key;
        var inline = inlineAfterHeading(line, key);
        if (inline) (sections[key] = sections[key] || []).push({ n: i + 1, text: inline });
        return;
      }
      if (current && line.trim()) {
        (sections[current] = sections[current] || []).push({ n: i + 1, text: line.trim() });
      }
    });
    function sectionItems(key, confidence) {
      return (sections[key] || []).map(function (it) {
        return { text: it.text, ref: ref(it.n), confidence: confidence };
      });
    }
    var nonEmpty = lines.map(function (l, i) { return { n: i + 1, text: l.trim() }; }).filter(function (l) { return l.text; });
    var title = nonEmpty.length ? nonEmpty[0].text : 'Untitled manual';
    if (title.length > 140) title = title.slice(0, 137) + '…';
    var titleRef = nonEmpty.length ? ref(nonEmpty[0].n) : '—';

    var disc = detectDiscipline(text);

    var objectives = sectionItems('objectives', 'high');
    if (!objectives.length) {
      // Inline-labelled objectives the section scan could not see (e.g.
      // pasted text where the label shares a line with the text).
      nonEmpty.forEach(function (l) {
        var m = l.text.match(/^(?:\d+[.)]\s*)?(?:[*_]{1,2})?(?:objectives?|aims?|purpose)(?:[*_]{1,2})?\s*[:\u2013\u2014-]\s*(.+)$/i);
        if (m) objectives.push({ text: m[1].trim(), ref: ref(l.n), confidence: 'high' });
      });
    }
    if (!objectives.length) {
      // Fallback: lines starting with a verb near the top that read like aims.
      nonEmpty.slice(0, 12).forEach(function (l) {
        if (/^(?:to\s+)?(extract|measure|assess|explain|demonstrate|determine|investigate|perform|prepare|analyse|analyze|understand|calculate)\b/i.test(l.text) && !isHeading(l.text)) {
          objectives.push({ text: l.text, ref: ref(l.n), confidence: 'low' });
        }
      });
    }

    var backgroundItems = sectionItems('background', 'high');
    var background = backgroundItems.map(function (b) { return b.text; }).join(' ');
    if (background.length > 1200) background = background.slice(0, 1197) + '…';
    var backgroundRef = backgroundItems.length ? backgroundItems[0].ref + (backgroundItems.length > 1 ? '–' + backgroundItems[backgroundItems.length - 1].ref : '') : '—';

    var steps = [];
    (sections.procedure || []).forEach(function (it) {
      var t = it.text.replace(/^\s*(?:\d+[.)]\s*|[-•*]\s*)/, '').trim();
      if (!t) return;
      steps.push({ text: t, ref: ref(it.n), confidence: 'high', source: 'from your manual' });
    });
    if (!steps.length) {
      // Numbered lines anywhere in the text are the next-best procedure.
      nonEmpty.forEach(function (l) {
        var m = l.text.match(/^\s*\d+[.)]\s+(.+)$/);
        if (m && !isHeading(l.text)) steps.push({ text: m[1].trim(), ref: ref(l.n), confidence: 'medium', source: 'from your manual' });
      });
    }

    var equipment = extractEquipment(lines, sections);

    var concepts = [];
    CONCEPT_TERMS.forEach(function (ct) {
      var m = String(text).match(ct.re);
      if (!m) return;
      var idx = String(text).search(ct.re);
      var lineNo = 1;
      if (idx >= 0) lineNo = String(text).slice(0, idx).split('\n').length;
      concepts.push({ term: ct.term, ref: ref(lineNo), confidence: 'high' });
    });

    var expected = sectionItems('results', 'high');
    var calculations = sectionItems('calculations', 'high');
    if (!calculations.length) {
      nonEmpty.forEach(function (l) {
        if (/calculat|formula|concentration\s*\(|ratio\s*=|fold change/i.test(l.text) && !isHeading(l.text)) {
          calculations.push({ text: l.text, ref: ref(l.n), confidence: 'medium' });
        }
      });
    }
    var controls = sectionItems('controls', 'high');
    if (!controls.length) {
      nonEmpty.forEach(function (l) {
        if (/\b(blank|no-template control|negative control|positive control)\b/i.test(l.text) && !isHeading(l.text)) {
          controls.push({ text: l.text, ref: ref(l.n), confidence: 'medium' });
        }
      });
    }
    // A workflow step must never be filed under Safety — not when the
    // manual puts it under a safety heading, and not when the step
    // happens to mention a safety word ("Dry spin the column … to
    // remove residual ethanol"). Compare normalised text (leading
    // number/bullet stripped) against the workflow steps, and never take
    // a numbered line from the keyword fallback scan.
    function normStepText(t) { return String(t).replace(/^\s*(?:\d+[.)]\s*|[-•*]\s*)/, '').trim().toLowerCase(); }
    var stepTexts = {};
    steps.forEach(function (s) { stepTexts[normStepText(s.text)] = true; });
    var safety = sectionItems('safety', 'high').filter(function (it) {
      return !stepTexts[normStepText(it.text)];
    });
    if (!safety.length) {
      nonEmpty.forEach(function (l) {
        if (isHeading(l.text)) return;
        if (/^\s*\d+[.)]\s/.test(l.text)) return; // numbered workflow step
        if (stepTexts[normStepText(l.text)]) return; // already a workflow step
        if (/ppe|gloves?|goggles|lab coat|irritant|toxic|corrosive|flammable|hazard|dispose|fume hood|spill|biohazard|mutagen|waste/i.test(l.text)) {
          safety.push({ text: l.text, ref: ref(l.n), confidence: 'medium' });
        }
      });
    }
    var assessment = sectionItems('assessment', 'high');
    var terminology = concepts.map(function (c) { return { term: c.term, ref: c.ref, confidence: c.confidence }; });

    return {
      docName: docName || 'manual',
      title: title, titleRef: titleRef,
      discipline: disc.discipline, disciplineConfidence: disc.confidence, disciplineNote: disc.note,
      objectives: objectives, background: background, backgroundRef: backgroundRef,
      equipment: equipment, concepts: concepts,
      steps: steps, expectedObservations: expected,
      calculations: calculations, controls: controls, safety: safety,
      terminology: terminology,
      assessmentTopics: assessment.map(function (a) { return a.text; })
    };
  }

  /* ================================================================
   * 2. SPEC BUILDING + VALIDATION (pure)
   * ================================================================ */

  var CALC_RULES = [
    { id: 'a260', re: /a260|a₂₆₀/i },
    { id: 'ddct', re: /\bddct\b|ΔΔct|ct value|quantitative pcr|\bqpcr\b/i },
    { id: 'beer', re: /beer|absorbance|extinction/i },
    { id: 'dilution', re: /dilut/i },
    { id: 'serial', re: /serial dilution/i },
    { id: 'rcf', re: /centrifug|rcf|x g\b|× g/i },
    { id: 'tm', re: /primer|tm\b|melting temp/i },
    { id: 'molarity', re: /molarit/i },
    { id: 'stoich', re: /stoichiometr|limiting reagent|moles\b/i },
    { id: 'yield', re: /percent yield|% yield|theoretical yield/i }
  ];
  var MOL_RULES = [
    { id: 'gel', re: /gel electrophoresis|agarose gel/i },
    { id: 'pcr', re: /\bpcr\b|polymerase chain reaction/i },
    { id: 'replication', re: /dna replication/i },
    { id: 'transcription', re: /transcription/i },
    { id: 'translation', re: /translation|ribosome/i },
    { id: 'enzyme', re: /enzyme|michaelis/i },
    { id: 'mitosis', re: /mitosis/i },
    { id: 'crispr', re: /crispr/i },
    { id: 'membrane', re: /membrane transport/i },
    { id: 'titration', re: /titration/i },
    { id: 'spectro', re: /spectrophotometr|absorbance|beer/i },
    { id: 'microscopy', re: /microscop/i },
    { id: 'basepairing', re: /base pair|complementar/i },
    { id: 'diffusion', re: /diffusion/i },
    { id: 'chromatography', re: /chromatograph/i },
    { id: 'folding', re: /protein folding|folding/i },
    { id: 'gene-expression', re: /gene expression/i }
  ];
  var CALC_TITLES = { molarity: 'Molarity', dilution: 'Dilution — C₁V₁ = C₂V₂', a260: 'DNA purity & concentration (A₂₆₀)', tm: 'Primer Tm (Wallace rule)', ddct: 'ΔΔCt fold change', serial: 'Serial dilution', rcf: 'RCF (relative centrifugal force)', beer: 'Beer–Lambert concentration' };
  var MOL_TITLES = { replication: 'DNA replication', transcription: 'Transcription', translation: 'Translation', pcr: 'PCR cycles', gel: 'Gel electrophoresis', enzyme: 'Enzyme–substrate', membrane: 'Membrane transport', mitosis: 'Mitosis', crispr: 'CRISPR cut', titration: 'Titration — proton transfer', spectro: 'Spectrophotometry — light absorption', microscopy: 'Microscopy — cellular structures', basepairing: 'DNA base pairing', diffusion: 'Diffusion', chromatography: 'Chromatography separation', folding: 'Protein folding', 'gene-expression': 'Gene expression' };

  function buildQuiz(text, topics, kind) {
    // topics: [{term, question}] — correct answer is ALWAYS a sentence
    // copied verbatim from the manual; distractors are other manual
    // sentences (about different topics) or, if there are not enough,
    // the honest "Not stated in your manual." option.
    var allSents = sentencesOf(text);
    var used = {};
    var questions = [];
    topics.slice(0, 3).forEach(function (topic, qi) {
      var correct = firstSentenceContaining(text, topic.re);
      if (!correct || used[correct]) return;
      used[correct] = true;
      var options = [correct];
      for (var i = 0; i < allSents.length && options.length < 4; i++) {
        var s = allSents[i];
        if (s !== correct && !used[s] && options.indexOf(s) === -1) options.push(s);
      }
      while (options.length < 4) {
        var filler = 'Not stated in your manual.';
        if (options.indexOf(filler) === -1) options.push(filler); else break;
      }
      if (options.length < 3) return;
      // Deterministic rotation (no random shuffle — same manual, same quiz).
      var rot = qi % options.length;
      var rotated = options.slice(rot).concat(options.slice(0, rot));
      questions.push({
        kind: kind, question: topic.question,
        options: rotated, answerIndex: rotated.indexOf(correct),
        source: 'Correct answer copied from your manual.'
      });
    });
    return questions;
  }

  function buildSpec(analysis, text, edits) {
    edits = edits || {};
    var title = (edits.title || analysis.title || 'Untitled manual').trim();
    var discipline = edits.discipline || analysis.discipline;
    if (KNOWN_DISCIPLINES.indexOf(discipline) === -1) discipline = 'general';
    var objectives = edits.objectives != null ? edits.objectives : analysis.objectives.map(function (o) { return o.text; });
    var steps = edits.steps != null ? edits.steps : analysis.steps.map(function (s) { return s.text; });
    var stepRefs = analysis.steps.map(function (s) { return s.ref; });

    var supported = [], unsupported = [];
    (analysis.equipment || []).forEach(function (eq) {
      if (eq.supported && eq.registryId) {
        supported.push({ registryId: eq.registryId, name: eq.name, modelType: eq.modelType, ref: eq.ref, role: 'Mentioned in your manual (' + eq.ref + ').' });
      } else {
        unsupported.push({
          name: eq.name, registryId: eq.registryId, ref: eq.ref,
          explanation: eq.explanation || 'Not in Labora\u2019s instrument registry, so it cannot be simulated.',
          note: 'Unsupported — conceptual explanation only.'
        });
      }
    });

    var calculators = [];
    CALC_RULES.forEach(function (rule) {
      if (rule.re.test(text) && calculators.indexOf(rule.id) === -1) {
        calculators.push({ id: rule.id, title: CALC_TITLES[rule.id] });
      }
    });
    var molecularView = [];
    MOL_RULES.forEach(function (rule) {
      if (rule.re.test(text) && molecularView.indexOf(rule.id) === -1) {
        molecularView.push({ id: rule.id, title: MOL_TITLES[rule.id] });
      }
    });

    var specSteps = steps.filter(function (s) { return String(s).trim(); }).map(function (s, i) {
      return { n: i + 1, text: String(s).trim(), ref: stepRefs[i] || '—', source: 'from your manual' };
    });
    if (!specSteps.length) {
      specSteps = [{ n: 1, text: 'No numbered procedure was found in this manual. Add the steps from your manual before running the lab.', ref: '—', source: 'Labora note — not from your manual' }];
    }

    var checkpoints = [];
    (analysis.controls || []).slice(0, 3).forEach(function (c) { checkpoints.push(c.text); });
    (analysis.safety || []).slice(0, 2).forEach(function (s) { checkpoints.push(s.text); });
    if (!checkpoints.length) checkpoints.push('Read the safety notes in your manual before starting.');

    var preTopics = (analysis.concepts || []).slice(0, 3).map(function (c) {
      var ct = null;
      CONCEPT_TERMS.forEach(function (t) { if (t.term === c.term) ct = t; });
      return ct ? { term: ct.term, re: ct.re, question: ct.question } : null;
    }).filter(Boolean);
    var postTopics = [];
    (analysis.expectedObservations || []).slice(0, 2).forEach(function (o, i) {
      postTopics.push({ term: 'expected result', re: /should|expect|result/i, question: 'What result does your manual say you should expect?' });
    });
    (analysis.calculations || []).slice(0, 1).forEach(function () {
      postTopics.push({ term: 'calculation', re: /calculat|concentration|ratio/i, question: 'What calculation does your manual ask you to do with your results?' });
    });
    var preLab = buildQuiz(text, preTopics, 'pre-lab');
    var postLab = buildQuiz(text, postTopics.slice(0, 3), 'post-lab');

    var hasA260 = calculators.some(function (c) { return c.id === 'a260'; });
    var resultsFields = hasA260 ? [
      { key: 'a260', label: 'A260', type: 'number', value: 0.5 },
      { key: 'a280', label: 'A280', type: 'number', value: 0.28 },
      { key: 'dilution', label: 'Dilution factor', type: 'number', value: 1 }
    ] : [
      { key: 'observations', label: 'Your observations', type: 'text', value: '' }
    ];

    var observations = [];
    supported.forEach(function (eq) {
      if (eq.registryId === 'gel') observations.push({ model: 'Gel Electrophoresis', text: 'Migration distance falls with log10(fragment size) — size a band against the ladder, exactly as in the Virtual Lab gel model.' });
      if (eq.registryId === 'spectro') observations.push({ model: 'Spectrophotometer', text: 'For dsDNA, A260 = 1.0 ≈ 50 µg/mL (1 cm path). Concentration = A260 × 50 × dilution factor.' });
      if (eq.registryId === 'pcr') observations.push({ model: 'PCR', text: 'Copies after n cycles ≈ N₀·(1+E)ⁿ — exact doubling at 100% efficiency.' });
      if (eq.registryId === 'centrifuge') observations.push({ model: 'Centrifuge', text: 'RCF = 1.118 × 10⁻⁵ × r × rpm² — report spins as × g, not rpm.' });
    });

    return {
      schemaVersion: SPEC_VERSION,
      id: 'gen-' + Date.now().toString(36),
      title: title, discipline: discipline,
      source: { documentName: analysis.docName || 'manual', generatedFrom: 'manual', note: 'Generated by Labora\u2019s rule-based Manual-to-Lab engine. Steps marked "from your manual" are copied from the uploaded manual; nothing was invented.' },
      overview: objectives.length ? objectives.join(' ') : 'No objectives were found in the manual.',
      background: (edits.background != null ? edits.background : analysis.background) || 'No background section was found in the manual.',
      backgroundRef: analysis.backgroundRef || '—',
      equipment: supported, unsupported: unsupported,
      steps: specSteps, checkpoints: checkpoints,
      calculators: calculators, molecularView: molecularView,
      observations: { simulated: observations, note: 'Simulated observations use Labora\u2019s existing instrument models only — they are not measurements from your manual.' },
      quizzes: { preLab: preLab, postLab: postLab },
      resultsWorkspace: { fields: resultsFields, note: hasA260 ? 'A260/A280 and concentration use the same formula as the DNA Purity guided experiment (A260 = 1.0 ≈ 50 µg/mL dsDNA).' : 'Record what you observed. Labora does not invent results — enter your own readings.' },
      revision: (analysis.assessmentTopics || []).length ? analysis.assessmentTopics.slice(0, 5) : (analysis.concepts || []).map(function (c) { return c.term; }).slice(0, 5)
    };
  }

  function validateSpec(spec) {
    var errors = [];
    function bad(cond, msg) { if (cond) errors.push(msg); }
    if (!spec || typeof spec !== 'object') return { valid: false, errors: ['Spec is not an object.'] };
    bad(spec.schemaVersion !== SPEC_VERSION, 'schemaVersion must be ' + SPEC_VERSION + '.');
    bad(typeof spec.title !== 'string' || !spec.title.trim(), 'title is required.');
    bad(KNOWN_DISCIPLINES.indexOf(spec.discipline) === -1 && spec.discipline !== 'general', 'discipline must be a known discipline or "general".');
    bad(!Array.isArray(spec.steps) || !spec.steps.length, 'steps must be a non-empty list.');
    (spec.steps || []).forEach(function (s, i) {
      bad(!s.text || !String(s.text).trim(), 'step ' + (i + 1) + ' has no text.');
      bad(!s.source, 'step ' + (i + 1) + ' must say where it came from (from your manual, or a Labora note).');
    });
    bad(!Array.isArray(spec.equipment), 'equipment must be a list.');
    (spec.equipment || []).forEach(function (e) {
      var rec = window.LaboraRegistry ? window.LaboraRegistry.get(e.registryId) : null;
      bad(!rec, 'equipment "' + e.registryId + '" is not in the instrument registry.');
      bad(!!rec && rec.modelType === 'conceptual', 'equipment "' + e.registryId + '" is conceptual only and must not be listed as simulated equipment.');
    });
    (spec.unsupported || []).forEach(function (u) {
      bad(!u.name, 'unsupported item needs a name.');
      bad(!u.explanation, 'unsupported item "' + (u.name || '') + '" needs a conceptual explanation.');
    });
    bad(!Array.isArray(spec.calculators), 'calculators must be a list.');
    (spec.calculators || []).forEach(function (c) {
      bad(TOOLKIT_IDS.indexOf(c.id) === -1, 'calculator "' + c.id + '" is not a known Toolkit calculator.');
    });
    bad(!Array.isArray(spec.molecularView), 'molecularView must be a list.');
    (spec.molecularView || []).forEach(function (m) {
      bad(MOL_IDS.indexOf(m.id) === -1, 'molecular view "' + m.id + '" is not a known Molecular View.');
    });
    bad(!spec.quizzes || !Array.isArray(spec.quizzes.preLab) || !Array.isArray(spec.quizzes.postLab), 'quizzes must have preLab and postLab lists.');
    ['preLab', 'postLab'].forEach(function (kind) {
      ((spec.quizzes || {})[kind] || []).forEach(function (q, i) {
        bad(!q.question, kind + ' question ' + (i + 1) + ' has no question.');
        bad(!Array.isArray(q.options) || q.options.length < 3, kind + ' question ' + (i + 1) + ' needs at least 3 options.');
        bad(typeof q.answerIndex !== 'number' || q.answerIndex < 0 || !q.options || q.answerIndex >= q.options.length, kind + ' question ' + (i + 1) + ' has an invalid answerIndex.');
      });
    });
    bad(!spec.resultsWorkspace || !Array.isArray(spec.resultsWorkspace.fields), 'resultsWorkspace.fields must be a list.');
    return { valid: errors.length === 0, errors: errors };
  }

  /* ================================================================
   * 3. FILE EXTRACTION (PDF / DOCX / TXT / image preview)
   * ================================================================ */

  function readAsText(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { reject(new Error('Could not read that file.')); };
      r.readAsText(file);
    });
  }
  function readAsArrayBuffer(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('Could not read that file.')); };
      r.readAsArrayBuffer(file);
    });
  }
  function readAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { reject(new Error('Could not read that file.')); };
      r.readAsDataURL(file);
    });
  }

  function extractPdf(arrayBuffer, onProgress) {
    if (!window.pdfjsLib) {
      return Promise.reject(new Error('The PDF reader (pdf.js) did not load. Check your connection and reload the page — Labora loads it from its own files, not from a third-party site.'));
    }
    if (window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    }
    return window.pdfjsLib.getDocument({ data: arrayBuffer }).promise.then(function (pdf) {
      var pages = [];
      var chain = Promise.resolve();
      for (var p = 1; p <= pdf.numPages; p++) {
        (function (pageNum) {
          chain = chain.then(function () {
            if (onProgress) onProgress(pageNum, pdf.numPages);
            return pdf.getPage(pageNum).then(function (page) {
              return page.getTextContent().then(function (tc) {
                var lines = {};
                tc.items.forEach(function (it) {
                  var y = Math.round(it.transform[5]);
                  (lines[y] = lines[y] || []).push(it.str);
                });
                var ordered = Object.keys(lines).map(Number).sort(function (a, b) { return b - a; });
                pages.push(ordered.map(function (y) { return lines[y].join(' '); }).join('\n'));
              });
            });
          });
        })(p);
      }
      return chain.then(function () { return { text: pages.join('\n\n'), pages: pdf.numPages }; });
    }).catch(function (e) {
      throw new Error('Could not read that PDF (' + (e && e.message ? e.message : 'unreadable file') + '). It may be scanned images only, encrypted, or corrupted — try a text-based PDF, a DOCX, or paste the text instead.');
    });
  }

  function extractDocx(arrayBuffer) {
    if (!window.mammoth) {
      return Promise.reject(new Error('The DOCX reader (mammoth) did not load. Check your connection and reload the page.'));
    }
    return window.mammoth.extractRawText({ arrayBuffer: arrayBuffer }).then(function (res) {
      return { text: res.value || '', pages: null };
    }).catch(function (e) {
      throw new Error('Could not read that DOCX file (' + (e && e.message ? e.message : 'unreadable file') + '). Try saving it as a PDF or TXT and uploading again.');
    });
  }

  function extOf(name) {
    var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }

  // Returns a doc record {id, name, size, type, pages, text, imageDataUrl?, createdAt}
  // or rejects with an Error carrying a plain-language message.
  function extractFromFile(file, onProgress) {
    if (!file) return Promise.reject(new Error('No file was chosen.'));
    if (file.size === 0) return Promise.reject(new Error('That file is empty (0 bytes). Upload a manual with text in it.'));
    var ext = extOf(file.name);
    if (ext === 'txt' || file.type === 'text/plain') {
      return readAsText(file).then(function (text) {
        if (!text.trim()) throw new Error('That text file is empty. Upload a manual with text in it.');
        return { text: clampText(text), pages: null };
      });
    }
    if (ext === 'pdf' || file.type === 'application/pdf') {
      return readAsArrayBuffer(file).then(function (buf) { return extractPdf(buf, onProgress); });
    }
    if (ext === 'docx' || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      return readAsArrayBuffer(file).then(function (buf) { return extractDocx(buf); });
    }
    if (/^image\/(jpeg|png)$/.test(file.type) || ext === 'jpg' || ext === 'jpeg' || ext === 'png') {
      return readAsDataURL(file).then(function (url) {
        return { text: '', pages: null, imageDataUrl: url, imageOnly: true };
      });
    }
    return Promise.reject(new Error('Labora accepts PDF, DOCX, TXT, JPG and PNG. That file is a .' + (ext || 'unknown') + ' file.'));
  }

  /* ================================================================
   * 4. STORAGE — per-account on the server, localStorage signed out
   * ================================================================ */

  function loadLocal() {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch (e) { return []; }
  }
  function saveLocal(docs) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(docs)); } catch (e) { /* storage full: keep in memory only */ }
  }
  function loggedIn() { return !!(window.LaboraAuth && window.LaboraAuth.user); }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    opts.credentials = 'same-origin';
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok) throw new Error((body && body.error) || ('Request failed (' + r.status + ')'));
        return body;
      });
    });
  }

  var docs = [];          // current document list (server or local)
  var storageMode = 'local';
  var currentAnalysis = null; // {doc, analysis}
  var currentSpec = null;

  function totalBytes(list) {
    return list.reduce(function (sum, d) { return sum + (d.size || (d.text ? d.text.length : 0)); }, 0);
  }

  function refreshDocs() {
    if (loggedIn()) {
      storageMode = 'account';
      return api('/api/documents').then(function (res) {
        docs = res.documents || [];
        return docs;
      }).catch(function () {
        storageMode = 'local (server unreachable — showing this browser\u2019s copy)';
        docs = loadLocal();
        return docs;
      });
    }
    storageMode = 'local';
    docs = loadLocal();
    return Promise.resolve(docs);
  }

  function persistAdd(doc) {
    if (totalBytes(docs) + (doc.size || 0) > MAX_TOTAL_BYTES) {
      return Promise.reject(new Error('That would take you over the 2 MB document limit for your account. Delete an old document first.'));
    }
    if (loggedIn() && storageMode === 'account') {
      return api('/api/documents', { method: 'POST', body: JSON.stringify({ document: doc }) }).then(function (res) {
        docs.unshift(res.document);
        return res.document;
      });
    }
    docs.unshift(doc);
    saveLocal(docs);
    return Promise.resolve(doc);
  }
  function persistDelete(id) {
    if (loggedIn() && storageMode === 'account') {
      return api('/api/documents/' + encodeURIComponent(id), { method: 'DELETE' }).then(function () {
        docs = docs.filter(function (d) { return d.id !== id; });
      }).catch(function () {
        docs = docs.filter(function (d) { return d.id !== id; });
        saveLocal(docs);
      });
    }
    docs = docs.filter(function (d) { return d.id !== id; });
    saveLocal(docs);
    return Promise.resolve();
  }
  function persistReplace(id, doc) {
    // Replace = delete the old record, then add the new one.
    return persistDelete(id).then(function () { return persistAdd(doc); });
  }

  /* ================================================================
   * 5. UI
   * ================================================================ */

  function statusEl(host) { return $('.manual-status', host); }
  function setStatus(host, msg, isError) {
    var el = statusEl(host);
    if (el) { el.textContent = msg || ''; el.style.color = isError ? '#ff9a9a' : ''; }
  }
  function setProgress(host, done, total) {
    var bar = $('.manual-progress', host);
    var label = $('.manual-progress-label', host);
    if (!bar) return;
    if (!total) { bar.style.display = 'none'; if (label) label.textContent = ''; return; }
    bar.style.display = 'block';
    bar.value = done; bar.max = total;
    if (label) label.textContent = 'Processing… ' + done + ' / ' + total;
  }

  function render() {
    var uploadHost = $('#manual-upload');
    var listHost = $('#manual-list');
    if (!uploadHost || !listHost) return;
    renderUpload(uploadHost);
    // Fill the list synchronously from this browser's copy FIRST.
    // init()'s module health check runs synchronously right after
    // render(), so a list that only appears after a promise resolves
    // reads as "Manuals did not finish loading" and trips the red
    // banner on every first load — even though the list arrives a
    // microtask later. The server copy (when logged in) refreshes the
    // list a moment later via refreshDocs() below.
    docs = loadLocal();
    renderList(listHost);
    refreshDocs().then(function () { renderList(listHost); renderAnalysis(); });
  }

  function renderUpload(host) {
    host.innerHTML =
      '<p class="muted">Upload a lab manual (PDF, DOCX or TXT) and Labora will pull out the objectives, equipment, steps and calculations — then build you a virtual lab from them. Nothing is invented: every step is marked with where it came from in your manual.</p>' +
      '<div class="manual-drop" tabindex="0" role="button" aria-label="Drop a manual file here, or press Enter to choose a file" style="border:2px dashed var(--border);border-radius:10px;padding:22px;text-align:center;cursor:pointer;">' +
      '<p><strong>Drop your manual here</strong></p><p class="muted">or click to choose a file — PDF, DOCX, TXT, JPG or PNG. Multiple files are fine.</p></div>' +
      '<input type="file" class="manual-file" accept=".pdf,.docx,.txt,.jpg,.jpeg,.png" multiple style="display:none">' +
      '<progress class="manual-progress" style="display:none;width:100%;margin-top:10px"></progress>' +
      '<p class="muted manual-progress-label"></p>' +
      '<p class="manual-status" role="status"></p>' +
      '<div class="manual-image-preview"></div>' +
      '<h3>Or paste the manual text</h3>' +
      '<p class="muted">No file? Paste the manual text below — Labora never forces a full manual copy-paste, but paste works when you only have the text.</p>' +
      '<textarea class="manual-paste" rows="6" placeholder="Paste your lab manual text here…" style="width:100%;max-width:640px"></textarea>' +
      '<div class="row"><button class="btn primary manual-paste-btn" type="button">Use pasted text</button>' +
      '<button class="btn manual-sample-btn" type="button">Load the sample MBG manual</button>' +
      '<button class="btn manual-sample-btn-micro" type="button">Load the sample microbiology manual</button></div>' +
      '<p class="muted">Photos (JPG/PNG): Labora shows a preview, but OCR is not available — paste the text or upload a PDF/DOCX instead. Your documents are stored ' + (loggedIn() ? 'in your account (2 MB total limit).' : 'in this browser only — log in to sync them to your account (2 MB total limit).') + '</p>';

    var drop = $('.manual-drop', host);
    var input = $('.manual-file', host);
    function handleFiles(files) {
      var list = Array.prototype.slice.call(files || []);
      if (!list.length) return;
      var chain = Promise.resolve();
      list.forEach(function (file) {
        chain = chain.then(function () { return addFile(file, host); });
      });
      chain.then(function () { renderList($('#manual-list')); })
        .catch(function (e) { setStatus(host, e.message, true); setProgress(host, 0, 0); });
    }
    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.style.borderColor = '#46E8B1'; });
    drop.addEventListener('dragleave', function () { drop.style.borderColor = ''; });
    drop.addEventListener('drop', function (e) {
      e.preventDefault(); drop.style.borderColor = '';
      handleFiles(e.dataTransfer && e.dataTransfer.files);
    });
    input.addEventListener('change', function () { handleFiles(input.files); input.value = ''; });

    $('.manual-paste-btn', host).addEventListener('click', function () {
      var text = $('.manual-paste', host).value || '';
      if (!text.trim()) { setStatus(host, 'Paste some manual text first.', true); return; }
      var doc = { id: uid(), name: 'Pasted manual', size: text.length, type: 'text/plain', pages: null, text: clampText(text), createdAt: new Date().toISOString() };
      setStatus(host, 'Saving pasted text…');
      persistAdd(doc).then(function () {
        setStatus(host, 'Pasted text saved as "Pasted manual". Press Analyse to extract its structure.');
        $('.manual-paste', host).value = '';
        renderList($('#manual-list'));
      }).catch(function (e) { setStatus(host, e.message, true); });
    });
    $('.manual-sample-btn', host).addEventListener('click', function () {
      setStatus(host, 'Loading the sample manual…');
      fetch('samples/sample-mbg-manual.txt').then(function (r) {
        if (!r.ok) throw new Error('Sample manual could not be loaded (' + r.status + ').');
        return r.text();
      }).then(function (text) {
        var doc = { id: uid(), name: 'Sample MBG manual — DNA Extraction', size: text.length, type: 'text/plain', pages: null, text: clampText(text), createdAt: new Date().toISOString() };
        return persistAdd(doc);
      }).then(function () {
        setStatus(host, 'Sample manual loaded. Press Analyse next to it to see the extraction.');
        renderList($('#manual-list'));
      }).catch(function (e) { setStatus(host, e.message, true); });
    });
    // Second sample, from a different discipline: a microbiology growth
    // curve (OD600 + viable count). Same loader, same honesty — the
    // samples exist so every major can try Manual-to-Lab, not just MBG.
    $('.manual-sample-btn-micro', host).addEventListener('click', function () {
      setStatus(host, 'Loading the sample manual…');
      fetch('samples/sample-micr-growth-curve.txt').then(function (r) {
        if (!r.ok) throw new Error('Sample manual could not be loaded (' + r.status + ').');
        return r.text();
      }).then(function (text) {
        var doc = { id: uid(), name: 'Sample Microbiology manual — Bacterial Growth Curve', size: text.length, type: 'text/plain', pages: null, text: clampText(text), createdAt: new Date().toISOString() };
        return persistAdd(doc);
      }).then(function () {
        setStatus(host, 'Sample manual loaded. Press Analyse next to it to see the extraction.');
        renderList($('#manual-list'));
      }).catch(function (e) { setStatus(host, e.message, true); });
    });
  }

  function addFile(file, host) {
    setStatus(host, 'Reading ' + file.name + '…');
    setProgress(host, 0, 0);
    var progressShown = false;
    return extractFromFile(file, function (done, total) {
      progressShown = true;
      setProgress(host, done, total);
      setStatus(host, 'Reading ' + file.name + ' — page ' + done + ' of ' + total + '…');
    }).then(function (out) {
      setProgress(host, 0, 0);
      if (out.imageOnly) {
        var prev = $('.manual-image-preview', host);
        if (prev) prev.innerHTML = '<p><strong>Image preview</strong></p><img src="' + out.imageDataUrl + '" alt="Preview of ' + esc(file.name) + '" style="max-width:320px;border:1px solid var(--border);border-radius:10px"><p><strong>OCR is not available</strong> — Labora cannot read text from a photo. Paste the text or upload a PDF/DOCX instead.</p>';
        setStatus(host, file.name + ' is an image. Preview shown above — no text was extracted (OCR is not available).', true);
        return null;
      }
      if (!out.text || !out.text.trim()) throw new Error('No readable text was found in ' + file.name + '. It may be scanned images only — try a text-based PDF, a DOCX, or paste the text instead.');
      var doc = {
        id: uid(), name: file.name, size: file.size, type: file.type || extOf(file.name),
        pages: out.pages || null, text: clampText(out.text), createdAt: new Date().toISOString()
      };
      return persistAdd(doc).then(function () {
        setStatus(host, file.name + ' uploaded (' + fmtSize(file.size) + (out.pages ? ', ' + out.pages + ' pages' : '') + '). Press Analyse to extract its structure.');
        return doc;
      });
    }).catch(function (e) {
      setProgress(host, 0, 0);
      setStatus(host, e.message, true);
      throw e;
    });
  }

  function renderList(host) {
    if (!host) return;
    var html = '<h3>Your documents (' + docs.length + ') — ' + fmtSize(totalBytes(docs)) + ' of 2 MB used · stored ' + esc(storageMode) + '</h3>';
    if (!docs.length) {
      html += '<p class="muted">No documents yet. Upload a manual above, paste text, or load a sample manual — DNA Extraction (molecular biology) or Bacterial Growth Curve (microbiology).</p>';
      host.innerHTML = html;
      return;
    }
    docs.forEach(function (doc) {
      var courseAssign = '';
      if (window.LaboraCourses && typeof window.LaboraCourses.courseOptionsHtml === 'function') {
        courseAssign = '<label style="margin-left:8px">Course <select class="doc-course-select">' +
          window.LaboraCourses.courseOptionsHtml('') + '</select></label>' +
          ' <button class="btn" type="button" data-assign-course="' + esc(doc.id) + '">Assign to course</button>';
      }
      html += '<div class="card" style="margin-bottom:12px"><h3>' + esc(doc.name) + '</h3>' +
        '<p class="muted">' + fmtSize(doc.size || 0) + ' · ' + esc(doc.type || '') + (doc.pages ? ' · ' + doc.pages + ' pages' : '') + ' · ' + new Date(doc.createdAt).toLocaleDateString() + '</p>' +
        '<p>' + esc((doc.text || '').slice(0, PREVIEW_CHARS)) + ((doc.text || '').length > PREVIEW_CHARS ? '…' : '') + '</p>' +
        '<div class="row">' +
        '<button class="btn primary" type="button" data-analyse="' + esc(doc.id) + '">Analyse</button>' +
        '<button class="btn" type="button" data-replace="' + esc(doc.id) + '">Replace</button>' +
        '<button class="btn" type="button" data-delete="' + esc(doc.id) + '">Delete</button>' + courseAssign + '</div></div>';
    });
    host.innerHTML = html;
    host.querySelectorAll('[data-analyse]').forEach(function (b) {
      b.addEventListener('click', function () {
        var doc = docs.filter(function (d) { return d.id === b.getAttribute('data-analyse'); })[0];
        if (doc) analyseDoc(doc);
      });
    });
    host.querySelectorAll('[data-assign-course]').forEach(function (b) {
      b.addEventListener('click', function () {
        var card = b.closest('.card');
        var sel = card ? card.querySelector('.doc-course-select') : null;
        var courseId = sel ? sel.value : '';
        if (!courseId) { L.toast('Pick a course first.'); return; }
        if (window.LaboraCourses && window.LaboraCourses.assignManual(courseId, b.getAttribute('data-assign-course'))) {
          L.toast('Manual assigned to that course.');
        } else {
          L.toast('That manual is already assigned to this course.');
        }
      });
    });
    host.querySelectorAll('[data-delete]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-delete');
        persistDelete(id).then(function () {
          if (currentAnalysis && currentAnalysis.doc.id === id) { currentAnalysis = null; currentSpec = null; }
          renderList(host); renderAnalysis();
          L.toast('Document deleted.');
        });
      });
    });
    host.querySelectorAll('[data-replace]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-replace');
        var input = document.createElement('input');
        input.type = 'file'; input.accept = '.pdf,.docx,.txt';
        input.addEventListener('change', function () {
          var file = input.files && input.files[0];
          if (!file) return;
          var uploadHost = $('#manual-upload');
          extractFromFile(file, function (done, total) { setProgress(uploadHost, done, total); }).then(function (out) {
            setProgress(uploadHost, 0, 0);
            if (out.imageOnly || !out.text || !out.text.trim()) throw new Error('No readable text in that file — replace with a PDF, DOCX or TXT that contains text.');
            var doc = { id: uid(), name: file.name, size: file.size, type: file.type || extOf(file.name), pages: out.pages || null, text: clampText(out.text), createdAt: new Date().toISOString() };
            return persistReplace(id, doc);
          }).then(function () {
            if (currentAnalysis && currentAnalysis.doc.id === id) { currentAnalysis = null; currentSpec = null; }
            renderList(host); renderAnalysis();
            L.toast('Document replaced.');
          }).catch(function (e) { setStatus(uploadHost, e.message, true); });
        });
        input.click();
      });
    });
  }

  function analyseDoc(doc) {
    var analysis = extractInfo(doc.text || '', doc.name);
    currentAnalysis = { doc: doc, analysis: analysis };
    currentSpec = null;
    renderAnalysis();
    var host = $('#manual-analysis');
    if (host && host.scrollIntoView) if (host.scrollIntoView) setTimeout(function () { host.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
  }

  function fieldList(items, showRef) {
    if (!items || !items.length) return '<p class="muted">None found in the manual.</p>';
    return '<ul style="margin:4px 0;padding-left:20px">' + items.map(function (it) {
      var t = typeof it === 'string' ? it : it.text;
      var r = it && it.ref ? ' <span class="muted">(' + esc(it.ref) + (it.confidence ? ' · ' + it.confidence + ' confidence' : '') + ')</span>' : '';
      return '<li>' + esc(t) + (showRef ? r : '') + '</li>';
    }).join('') + '</ul>';
  }

  function renderAnalysis() {
    var host = $('#manual-analysis');
    if (!host) return;
    renderLab(); // a new analysis clears the old generated lab
    if (!currentAnalysis) {
      host.innerHTML = '<p class="muted">Analyse a document to see what Labora extracted from it. Check every field below and correct it before generating — nothing is generated from text you have not seen.</p>';
      return;
    }
    var a = currentAnalysis.analysis;
    var doc = currentAnalysis.doc;
    var eqHtml = '';
    if (!a.equipment.length) eqHtml = '<p class="muted">No equipment was recognised in the manual.</p>';
    else {
      eqHtml = '<ul style="margin:4px 0;padding-left:20px">' + a.equipment.map(function (eq) {
        var badge = eq.supported
          ? '<strong style="color:#46E8B1">Supported — ' + esc(eq.modelType) + '</strong>'
          : '<strong style="color:#F3B96B">Unsupported — conceptual explanation only</strong>';
        return '<li>' + esc(eq.name) + ' — ' + badge + ' <span class="muted">(' + esc(eq.ref) + ' · ' + esc(eq.confidence) + ' confidence)</span><br><span class="muted">' + esc(eq.explanation || '') + '</span></li>';
      }).join('') + '</ul>';
    }
    host.innerHTML =
      '<h3>Extracted from: ' + esc(doc.name) + '</h3>' +
      '<p class="muted">Every item below shows the line it came from and how confident the (rule-based, not AI) extraction is. Correct anything wrong, then press <strong>Generate my virtual lab</strong>.</p>' +
      '<label for="m-title">Lab title</label><input type="text" id="m-title" value="' + esc(a.title) + '">' +
      '<p class="muted">Title found at ' + esc(a.titleRef) + '.</p>' +
      '<label for="m-disc">Discipline</label><select id="m-disc">' +
      KNOWN_DISCIPLINES.concat(['general']).map(function (d) {
        return '<option value="' + d + '"' + (d === a.discipline ? ' selected' : '') + '>' + d + '</option>';
      }).join('') + '</select>' +
      '<p class="muted">' + esc(a.disciplineNote) + ' (' + esc(a.disciplineConfidence) + ' confidence)</p>' +
      '<h3>Objectives</h3>' + fieldList(a.objectives, true) +
      '<label for="m-obj">Correct the objectives (one per line)</label><textarea id="m-obj" rows="4" style="width:100%;max-width:640px">' + esc(a.objectives.map(function (o) { return o.text; }).join('\n')) + '</textarea>' +
      '<h3>Background</h3><p>' + esc(a.background || 'None found.') + '</p><p class="muted">Source: ' + esc(a.backgroundRef) + '</p>' +
      '<label for="m-bg">Correct the background</label><textarea id="m-bg" rows="4" style="width:100%;max-width:640px">' + esc(a.background) + '</textarea>' +
      '<h3>Equipment mentioned</h3>' + eqHtml +
      '<h3>Workflow steps (from your manual)</h3>' + fieldList(a.steps, true) +
      '<label for="m-steps">Correct the steps (one per line)</label><textarea id="m-steps" rows="6" style="width:100%;max-width:640px">' + esc(a.steps.map(function (s) { return s.text; }).join('\n')) + '</textarea>' +
      '<h3>Expected observations</h3>' + fieldList(a.expectedObservations, true) +
      '<h3>Calculations</h3>' + fieldList(a.calculations, true) +
      '<h3>Controls</h3>' + fieldList(a.controls, true) +
      '<h3>Safety</h3>' + fieldList(a.safety, true) +
      '<h3>Concepts &amp; terminology</h3>' + fieldList(a.concepts.map(function (c) { return { text: c.term, ref: c.ref, confidence: c.confidence }; }), true) +
      '<h3>Assessment topics</h3>' + (a.assessmentTopics.length ? fieldList(a.assessmentTopics) : '<p class="muted">None found in the manual.</p>') +
      '<div class="row"><button class="btn primary" type="button" id="m-generate">Generate my virtual lab</button></div>' +
      '<p class="muted" id="m-gen-status" role="status"></p>';

    $('#m-generate', host).addEventListener('click', function () {
      var edits = {
        title: $('#m-title', host).value,
        discipline: $('#m-disc', host).value,
        objectives: $('#m-obj', host).value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
        background: $('#m-bg', host).value,
        steps: $('#m-steps', host).value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean)
      };
      var spec = buildSpec(a, doc.text || '', edits);
      var check = validateSpec(spec);
      var status = $('#m-gen-status', host);
      if (!check.valid) {
        status.textContent = 'Could not generate a valid lab: ' + check.errors.join(' ');
        return;
      }
      currentSpec = spec;
      status.textContent = 'Virtual lab generated and validated (spec v' + SPEC_VERSION + ').';
      renderLab();
      var labHost = $('#manual-lab');
      if (labHost && labHost.scrollIntoView) setTimeout(function () { labHost.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
      L.toast('Virtual lab generated.');
    });
  }

  /* ================================================================
   * 6. GENERATED LAB VIEW — guided session
   * ================================================================ */

  function renderLab() {
    var host = $('#manual-lab');
    if (!host) return;
    if (!currentSpec) {
      host.innerHTML = '<p class="muted">Your generated lab will appear here after you press <strong>Generate my virtual lab</strong>.</p>';
      return;
    }
    var s = currentSpec;
    var eqHtml = s.equipment.length ? '<ul style="margin:4px 0;padding-left:20px">' + s.equipment.map(function (e) {
      var rec = window.LaboraRegistry ? window.LaboraRegistry.get(e.registryId) : null;
      var openBtn = rec && rec.section === 'lab'
        ? ' <button class="btn btn-small" type="button" data-open-ins="' + esc(e.registryId) + '">Open in Virtual Lab</button>'
        : rec && rec.section === 'play'
          ? ' <button class="btn btn-small" type="button" data-open-play="' + esc(e.registryId) + '">Open in Play Lab</button>' : '';
      return '<li><strong>' + esc(e.name) + '</strong> — ' + esc(e.modelType) + ' simulation. <span class="muted">' + esc(rec ? rec.description : '') + '</span>' + openBtn + '</li>';
    }).join('') + '</ul>' : '<p class="muted">No simulated equipment — this lab is explained conceptually.</p>';
    var unsupHtml = s.unsupported.length ? '<h3>Unsupported — conceptual explanation only</h3><ul style="margin:4px 0;padding-left:20px">' + s.unsupported.map(function (u) {
      return '<li><strong>' + esc(u.name) + '</strong> <span class="muted">(' + esc(u.ref) + ')</span><br><span class="muted">' + esc(u.explanation) + ' Labora does not simulate this — the explanation above is conceptual only.</span></li>';
    }).join('') + '</ul>' : '';
    var calcHtml = s.calculators.length ? '<ul style="margin:4px 0;padding-left:20px">' + s.calculators.map(function (c) {
      return '<li><button class="btn btn-small" type="button" data-open-calc="' + esc(c.id) + '">' + esc(c.title) + '</button></li>';
    }).join('') + '</ul>' : '<p class="muted">No Toolkit calculator matches this manual.</p>';
    var molHtml = s.molecularView.length ? '<ul style="margin:4px 0;padding-left:20px">' + s.molecularView.map(function (m) {
      return '<li><button class="btn btn-small" type="button" data-open-mol="' + esc(m.id) + '">' + esc(m.title) + '</button></li>';
    }).join('') + '</ul>' : '<p class="muted">No Molecular View matches this manual.</p>';
    var obsHtml = s.observations.simulated.length ? '<ul style="margin:4px 0;padding-left:20px">' + s.observations.simulated.map(function (o) {
      return '<li><strong>' + esc(o.model) + ':</strong> ' + esc(o.text) + '</li>';
    }).join('') + '</ul><p class="muted">' + esc(s.observations.note) + '</p>' : '<p class="muted">No simulated observations apply — ' + esc(s.observations.note) + '</p>';

    host.innerHTML =
      '<h3>' + esc(s.title) + '</h3>' +
      '<p class="muted">' + esc(s.discipline) + ' · Spec v' + s.schemaVersion + ' · ' + esc(s.source.note) + '</p>' +
      '<h3>Overview</h3><p>' + esc(s.overview) + '</p>' +
      '<h3>Background</h3><p>' + esc(s.background) + '</p><p class="muted">Source: ' + esc(s.backgroundRef) + '</p>' +
      '<h3>Equipment (simulated)</h3>' + eqHtml + unsupHtml +
      '<h3>Relevant calculators</h3>' + calcHtml +
      '<h3>Molecular view</h3>' + molHtml +
      '<h3>Simulated observations (from Labora\u2019s existing models only)</h3>' + obsHtml +
      '<div class="row"><button class="btn primary" type="button" id="m-enter">Enter My Virtual Lab →</button>' +
      '<button class="btn" type="button" id="m-exam">Take a practical exam on this lab →</button>' +
      '<button class="btn" type="button" id="m-workflow">Pre-lab / post-lab workflow →</button>' +
      '<button class="btn" type="button" id="m-save-spec">Save lab summary to Notebook</button></div>' +
      (window.LaboraCourses && typeof window.LaboraCourses.courseOptionsHtml === 'function'
        ? '<div class="row" style="margin-top:8px"><label>Assign this lab to a course <select id="m-course-select">' + window.LaboraCourses.courseOptionsHtml('') + '</select></label> ' +
          '<button class="btn" type="button" id="m-assign-course">Assign to course</button></div>'
        : '') +
      '<div id="m-session"></div>';

    host.querySelectorAll('[data-open-ins]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-open-ins');
        L.show('lab');
        if (window.LaboraInstruments && window.LaboraInstruments.open) window.LaboraInstruments.open(id);
      });
    });
    host.querySelectorAll('[data-open-play]').forEach(function (b) {
      b.addEventListener('click', function () { L.show('play'); });
    });
    host.querySelectorAll('[data-open-calc]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-open-calc');
        L.show('learn');
        setTimeout(function () {
          var card = document.querySelector('#tk-' + id + '-a260, #tk-' + id + '-c1, #tk-' + id + '-moles, #tk-' + id + '-seq, #tk-' + id + '-ct_t_ctrl, #tk-' + id + '-c0, #tk-' + id + '-rpm, #tk-' + id + '-abs');
          var target = card ? card.closest('.card') : null;
          if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      });
    });
    host.querySelectorAll('[data-open-mol]').forEach(function (b) {
      b.addEventListener('click', function () {
        // Open Molecular View on that exact animation when available;
        // otherwise just land on Learn.
        if (window.LaboraAnalyze && typeof window.LaboraAnalyze.openMol === 'function') {
          window.LaboraAnalyze.openMol(b.getAttribute('data-open-mol'));
        } else { L.show('learn'); }
      });
    });
    $('#m-save-spec', host).addEventListener('click', function () {
      var lines = ['Manual-to-Lab: ' + s.title, 'Discipline: ' + s.discipline, '', 'Overview: ' + s.overview, '', 'Steps:'];
      s.steps.forEach(function (st) { lines.push((st.n) + '. ' + st.text + ' (' + st.source + ', ' + st.ref + ')'); });
      if (s.unsupported.length) { lines.push('', 'Unsupported (conceptual only):'); s.unsupported.forEach(function (u) { lines.push('- ' + u.name + ': ' + u.explanation); }); }
      L.saveNote('Manual-to-Lab: ' + s.title, lines.join('\n'));
    });
    $('#m-enter', host).addEventListener('click', function () { renderSession($('#m-session')); });
    var assignBtn = $('#m-assign-course', host);
    if (assignBtn) assignBtn.addEventListener('click', function () {
      var sel = $('#m-course-select', host);
      var courseId = sel ? sel.value : '';
      if (!courseId) { L.toast('Pick a course first.'); return; }
      var ok = window.LaboraCourses.assignLab(courseId, {
        id: s.id, title: s.title, sourceDoc: s.source ? s.source.documentName : '',
        discipline: s.discipline,
        preLabCount: s.quizzes && s.quizzes.preLab ? s.quizzes.preLab.length : 0,
        postLabCount: s.quizzes && s.quizzes.postLab ? s.quizzes.postLab.length : 0
      });
      L.toast(ok ? 'Lab assigned to that course.' : 'That lab is already assigned to this course.');
    });
    $('#m-exam', host).addEventListener('click', function () {
      if (window.LaboraExams && typeof window.LaboraExams.openForManual === 'function') window.LaboraExams.openForManual(s);
      else { L.show('learn'); L.toast('Practical Exams are in the Learn section.'); }
    });
    $('#m-workflow', host).addEventListener('click', function () {
      if (window.LaboraWorkflow && typeof window.LaboraWorkflow.openForLab === 'function') {
        window.LaboraWorkflow.openForLab({ labId: s.id, labTitle: s.title });
      } else { L.toast('The pre/post-lab workflow did not load — press Retry on the page banner.'); }
    });
  }

  function renderSession(host) {
    if (!host || !currentSpec) return;
    var s = currentSpec;
    host.innerHTML =
      '<div class="stage-inner"><h2>' + esc(s.title) + ' — guided session</h2>' +
      '<p class="muted">Work through the steps from your manual, tick the checkpoints, then answer the quizzes and record your results. Steps marked "from your manual" are copied from the uploaded manual.</p>' +
      '<div class="row"><button type="button" class="btn" id="m-session-workflow">Pre-lab / post-lab workflow →</button></div>' +
      '<h3>Procedure</h3><ol class="exp-steps">' + s.steps.map(function (st) {
        return '<li>' + esc(st.text) + ' <span class="muted">(' + esc(st.source) + ', ' + esc(st.ref) + ')</span></li>';
      }).join('') + '</ol>' +
      '<h3>Checkpoints</h3>' + s.checkpoints.map(function (c) {
        return '<label class="exp-check-row"><input type="checkbox" class="exp-check"> <span>' + esc(c) + '</span></label>';
      }).join('') +
      '<div class="m-quiz"></div>' +
      '<h3>Results workspace</h3><div class="m-results"></div>' +
      '<h3>Revision</h3>' + (s.revision.length ? '<ul style="margin:4px 0;padding-left:20px">' + s.revision.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' : '<p class="muted">No revision topics were extracted from the manual.</p>') +
      '</div>';
    renderQuizBlock($('.m-quiz', host), 'Pre-lab quiz', s.quizzes.preLab);
    renderQuizBlock($('.m-quiz', host), 'Post-lab quiz', s.quizzes.postLab, true);
    renderResults($('.m-results', host), s);
    var wfBtn = $('#m-session-workflow', host);
    if (wfBtn) wfBtn.addEventListener('click', function () {
      if (window.LaboraWorkflow && typeof window.LaboraWorkflow.openForLab === 'function') {
        window.LaboraWorkflow.openForLab({ labId: s.id, labTitle: s.title });
      } else { L.toast('The pre/post-lab workflow did not load — press Retry on the page banner.'); }
    });
    if (host.scrollIntoView) setTimeout(function () { host.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
  }

  function renderQuizBlock(host, title, questions, isPost) {
    if (!host) return;
    var wrap = L.el('<div style="margin-top:16px"><h3>' + esc(title) + '</h3></div>');
    host.appendChild(wrap);
    if (!questions || !questions.length) {
      wrap.innerHTML += '<p class="muted">No quiz questions could be generated from the manual for this section — the manual text had no extractable concepts to ask about. Nothing was invented to fill the gap.</p>';
      return;
    }
    var state = { i: 0, score: 0 };
    function showQ() {
      if (state.i >= questions.length) {
        wrap.innerHTML = '<h3>' + esc(title) + ' — complete</h3><p><strong>You scored ' + state.score + ' / ' + questions.length + '.</strong></p>' +
          (isPost ? '<p class="muted">Post-lab quiz complete — record your results below and save them to your Notebook.</p>' : '<p class="muted">Pre-lab quiz complete — now work through the procedure above.</p>');
        // Record the completion in the pre/post-lab workflow (Phase 2
        // part 4): this is what My Courses counts, and it ticks the
        // matching checklist step. A failed call must never break the
        // quiz result the student is looking at.
        try {
          if (window.LaboraWorkflow && typeof window.LaboraWorkflow.recordQuizCompletion === 'function' && currentSpec) {
            window.LaboraWorkflow.recordQuizCompletion({
              labId: currentSpec.id, labTitle: currentSpec.title,
              kind: isPost ? 'post' : 'pre', score: state.score, max: questions.length
            });
          }
        } catch (e) { /* workflow unavailable: quiz result still stands */ }
        if (isPost) L.addXP(10);
        return;
      }
      var q = questions[state.i];
      wrap.innerHTML = '<h3>' + esc(title) + '</h3><p class="muted">Question ' + (state.i + 1) + ' of ' + questions.length + ' · Score so far: ' + state.score + '</p><p><strong>' + esc(q.question) + '</strong></p><div class="m-quiz-opts"></div><p class="m-quiz-feedback" role="status"></p>';
      var optsEl = $('.m-quiz-opts', wrap);
      q.options.forEach(function (opt, idx) {
        var b = L.el('<button type="button" class="btn" style="display:block;margin:6px 0;text-align:left">' + esc(opt) + '</button>');
        b.addEventListener('click', function () {
          var fb = $('.m-quiz-feedback', wrap);
          if (idx === q.answerIndex) {
            state.score++;
            fb.innerHTML = '<strong style="color:#46E8B1">Correct.</strong> ' + esc(q.source || 'Answer from your manual.');
          } else {
            fb.innerHTML = '<strong>Not quite.</strong> The correct answer is: ' + esc(q.options[q.answerIndex]) + ' <span class="muted">(' + esc(q.source || 'Answer from your manual.') + ')</span>';
          }
          optsEl.querySelectorAll('button').forEach(function (btn) { btn.disabled = true; });
          var next = L.el('<button type="button" class="btn primary" style="margin-top:8px">' + (state.i === questions.length - 1 ? 'See my score' : 'Next') + '</button>');
          next.addEventListener('click', function () { state.i++; showQ(); });
          wrap.appendChild(next);
        });
        optsEl.appendChild(b);
      });
    }
    showQ();
  }

  function renderResults(host, spec) {
    if (!host) return;
    var fields = spec.resultsWorkspace.fields;
    host.innerHTML = '<p class="muted">' + esc(spec.resultsWorkspace.note) + '</p>' +
      fields.map(function (f) {
        return '<div style="margin:8px 0"><label>' + esc(f.label) + ': <input type="' + (f.type === 'number' ? 'number' : 'text') + '" step="any" data-rf="' + esc(f.key) + '" value="' + esc(f.value == null ? '' : f.value) + '" style="padding:6px;width:200px;max-width:100%"></label></div>';
      }).join('') +
      '<div class="row"><button class="btn primary" type="button" id="m-calc-results">Calculate &amp; save to Notebook</button></div>' +
      '<div class="m-results-out" style="margin-top:10px"></div>';
    $('#m-calc-results', host).addEventListener('click', function () {
      var vals = {};
      host.querySelectorAll('[data-rf]').forEach(function (inp) {
        vals[inp.getAttribute('data-rf')] = inp.type === 'number' ? parseFloat(inp.value) : inp.value;
      });
      var out = $('.m-results-out', host);
      var lines = ['Manual-to-Lab results: ' + spec.title, ''];
      var html = '';
      if (isFinite(vals.a260) && isFinite(vals.a280) && vals.a280 > 0) {
        var ratio = vals.a260 / vals.a280;
        var conc = vals.a260 * 50 * (isFinite(vals.dilution) ? vals.dilution : 1);
        var verdict = ratio >= 1.7 && ratio <= 1.9 ? 'Pure dsDNA is usually ~1.8 — this looks good.' :
          ratio < 1.7 ? 'Below 1.7 — likely protein or phenol contamination.' : 'Above 1.9 — likely RNA contamination.';
        html = '<p>A260/A280 = ' + vals.a260 + ' ÷ ' + vals.a280 + ' = <strong>' + ratio.toFixed(2) + '</strong> — ' + verdict + '</p>' +
          '<p>Concentration = A260 × 50 µg/mL × dilution = <strong>' + conc.toFixed(1) + ' ng/µL</strong></p>';
        lines.push('A260 = ' + vals.a260, 'A280 = ' + vals.a280, 'A260/A280 = ' + ratio.toFixed(2) + ' — ' + verdict, 'Concentration ≈ ' + conc.toFixed(1) + ' ng/µL');
      } else if (vals.observations != null) {
        html = '<p>Observations recorded. Labora does not invent results — these are your own words.</p>';
        lines.push('Observations: ' + vals.observations);
      } else {
        html = '<p><strong>Enter numbers for A260 and A280 (A280 must be greater than 0)</strong> before calculating.</p>';
        out.innerHTML = html;
        return;
      }
      lines.push('', 'Spec v' + spec.schemaVersion + ' · Generated from: ' + spec.source.documentName);
      out.innerHTML = html;
      L.saveNote('Manual-to-Lab results: ' + spec.title, lines.join('\n'));
    });
  }

  // Deep link (Phase 3, Calendar): open a manual by id — its analysis
  // and a freshly generated virtual lab, with the lab's simulation
  // links and pre/post-lab quizzes. The generated spec id ('gen-…')
  // is minted on every Generate, so the manual id is the stable link;
  // regenerating here reuses exactly the Generate button's path
  // (buildSpec + validateSpec on the same analysis). If the manual is
  // gone, the Manual-to-Lab page opens with an honest message instead.
  function openDoc(docId) {
    var doc = null;
    docs.forEach(function (d) { if (d.id === docId) doc = d; });
    if (!doc) {
      // The document list loads asynchronously (server when logged in);
      // fall back to the synchronously readable local copy.
      loadLocal().forEach(function (d) { if (d.id === docId) doc = d; });
    }
    if (!doc) {
      if (L) { L.show('manuals'); L.toast('That manual is not on this device any more — it may have been deleted.'); }
      return false;
    }
    analyseDoc(doc);
    try {
      var a = currentAnalysis && currentAnalysis.analysis;
      if (a) {
        var spec = buildSpec(a, doc.text || '', {});
        if (validateSpec(spec).valid) { currentSpec = spec; renderLab(); }
      }
    } catch (e) { /* the analysis view still opens; only the lab step failed */ }
    if (L) L.show('manuals');
    var labHost = $('#manual-lab');
    if (labHost && labHost.scrollIntoView) setTimeout(function () { labHost.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    return true;
  }

  window.LaboraManuals = {
    render: render,
    openDoc: openDoc,
    extractInfo: extractInfo, buildSpec: buildSpec, validateSpec: validateSpec,
    extractFromFile: extractFromFile,
    listDocs: function () { return docs.slice(); },
    docLabel: docLabel,
    getCurrentSpec: function () { return currentSpec; },
    getCurrentAnalysis: function () { return currentAnalysis; },
    SPEC_VERSION: SPEC_VERSION, MAX_TOTAL_BYTES: MAX_TOTAL_BYTES,
    TOOLKIT_IDS: TOOLKIT_IDS, MOL_IDS: MOL_IDS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraManuals;
})();
