// Labora Guided Experiments — 10 step-by-step experiments (client-side only).
// Each has numbered steps, checkpoints, inputs, a calculated result with working
// shown, and Save to Notebook. Assumptions are stated; nothing is faked.
(function () {
  "use strict";
  var L = window.Labora;
  function $(sel, root) { return (root || document).querySelector(sel); }
  function btn(label, fn, cls) {
    var b = L.el('<button type="button" class="btn ' + (cls || "") + '">' + label + "</button>");
    b.addEventListener("click", fn);
    return b;
  }
  function fmt(n, d) { return (isFinite(n) ? n.toFixed(d === undefined ? 2 : d) : "—"); }

  var EXPS = [
    { id: "qpcr", title: "1. Quantitative PCR (qPCR)", desc: "Relative quantification by the ΔΔCt method, 100% efficiency." },
    { id: "purity", title: "2. DNA Purity — A260/A280", desc: "Assess DNA purity and concentration from absorbance." },
    { id: "restriction", title: "3. Restriction Mapping", desc: "Predict fragment sizes from cut positions on a plasmid." },
    { id: "gram", title: "4. Gram Staining", desc: "Classify an unknown bacterium by cell-wall staining." },
    { id: "plasmid", title: "5. Plasmid DNA Isolation", desc: "Miniprep a plasmid and calculate yield and purity." },
    { id: "pcrgel", title: "6. PCR & Gel Electrophoresis", desc: "Amplify a target, run it, and size the product." },
    { id: "transformation", title: "7. Bacterial Transformation", desc: "Transform E. coli and calculate transformation efficiency." },
    { id: "bradford", title: "8. Bradford Protein Assay", desc: "Build a standard curve and read an unknown concentration." },
    { id: "enzyme", title: "9. Enzyme Kinetics", desc: "Measure rate vs substrate and estimate Vmax and Km." },
    { id: "dilution", title: "10. Serial Dilution", desc: "Dilute a culture and calculate CFU/mL from a plate count." }
  ];

  function render() {
    var list = $("#exp-list");
    list.innerHTML = "";
    EXPS.forEach(function (e) {
      var c = L.el('<div class="card game-card" role="button" tabindex="0" aria-label="Open ' + e.title + '"><h3>' + e.title + "</h3><p>" + e.desc + "</p></div>");
      c.appendChild(btn("Open →", function () { openExp(e.id); }, "primary"));
      c.addEventListener("click", function (ev) { if (ev.target.closest("button")) return; openExp(e.id); });
      c.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openExp(e.id); } });
      list.appendChild(c);
    });
    var st = $("#exp-stage");
    if (st && !st.innerHTML.trim()) st.innerHTML = '<p class="muted">Pick an experiment above.</p>';
  }

  // Molecular View 2.0 deep link: the animation that shows what this
  // experiment is doing at the molecular scale (or null when none fits).
  var EXP_MOL = { qpcr: 'pcr', purity: 'spectro', restriction: 'gel', gram: 'microscopy', plasmid: 'replication', pcrgel: 'gel', transformation: 'gene-expression', bradford: 'spectro', enzyme: 'enzyme', dilution: 'diffusion' };

  // Framework: def = {title, intro, steps[], checks[], inputs[], compute(vals)->html, assumptions}
  function openExp(id) {
    var def = DEFS[id];
    if (!def) return;
    var stage = $("#exp-stage");
    stage.innerHTML = "";
    var wrap = L.el(
      '<div class="stage-inner"><h2>' + def.title + "</h2>" +
      '<p class="muted">' + def.intro + "</p>" +
      (def.assumptions ? '<p class="muted"><strong>Assumptions:</strong> ' + def.assumptions + "</p>" : "") +
      '<h3>Procedure</h3><ol class="exp-steps"></ol>' +
      '<div class="exp-checks" style="margin:10px 0;"></div>' +
      '<h3>Your data</h3><div class="exp-inputs"></div>' +
      '<div class="exp-actions" style="margin-top:10px;"></div>' +
      '<div class="exp-confirm" style="display:none;"></div>' +
      '<div class="exp-result" style="border:2px solid #2a7fff;border-radius:10px;padding:14px;margin-top:12px;background:#1a2f3d;color:#F5F7FA;display:none;"></div>' +
      '<div class="exp-save" style="margin-top:10px;"></div></div>'
    );
    stage.appendChild(wrap);
    setTimeout(function () { if (stage && stage.scrollIntoView) { try { stage.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { /* jsdom / old browsers: scrolling is a nicety */ } } }, 30);
    // Procedure toggle: visible in Beginner (guided), collapsed in Expert
    // (CSS hides .exp-steps/.exp-checks until .show-proc is set). The
    // button is always there, so either mode can flip it.
    var showProc = !(L.state && L.state.mode === 'expert');
    var procBtn = L.el('<button type="button" class="btn" data-exp-proc style="margin-top:10px"></button>');
    function paintProc() { procBtn.textContent = showProc ? 'Hide procedure ↑' : 'Show procedure ↓'; wrap.classList.toggle('show-proc', showProc); }
    procBtn.addEventListener('click', function () { showProc = !showProc; paintProc(); });
    var procH = wrap.querySelector('h3');
    if (procH) procH.parentNode.insertBefore(procBtn, procH.nextSibling);
    paintProc();
    var ol = $(".exp-steps", wrap);
    def.steps.forEach(function (s) { var li = document.createElement("li"); li.textContent = s; ol.appendChild(li); });
    var checks = $(".exp-checks", wrap);
    (def.checks || []).forEach(function (c) {
      var lab = L.el('<label class="exp-check-row"><input type="checkbox" class="exp-check"> <span>' + c + "</span></label>");
      checks.appendChild(lab);
    });
    var vals = {};
    var inputsEl = $(".exp-inputs", wrap);
    def.inputs.forEach(function (inp) {
      vals[inp.key] = inp.value;
      var row = L.el('<div style="margin:8px 0;"><label>' + inp.label + ': ' +
        '<input type="number" step="' + (inp.step || "any") + '" value="' + inp.value + '" data-key="' + inp.key + '" style="padding:6px;width:140px;"> ' + (inp.unit || "") + "</label></div>");
      row.querySelector("input").addEventListener("input", function (e) { vals[inp.key] = parseFloat(e.target.value); });
      inputsEl.appendChild(row);
    });
    var resEl = $(".exp-result", wrap);
    var confirmEl = $(".exp-confirm", wrap);
    function doCalculate() {
      confirmEl.style.display = "none"; confirmEl.innerHTML = "";
      // Validate inputs first: a blank or non-numeric field used to flow
      // into the formulas as NaN and print "NaN bp" / "Infinity transformants/µg".
      var bad = def.inputs.filter(function (inp) { return !isFinite(vals[inp.key]); });
      if (bad.length) {
        resEl.style.display = "block";
        resEl.innerHTML = "<h3>Check your numbers</h3><p>Enter a number for: <strong>" + bad.map(function (b) { return b.label; }).join(", ") + "</strong>. Blank or non-numeric values cannot be calculated.</p>";
        return;
      }
      resEl.style.display = "block";
      var html;
      try { html = def.compute(vals); }
      catch (err) {
        // A compute error used to leave an empty result box (DNA Purity did
        // this when its compute referenced undeclared variables). Never
        // show an empty box: show the error instead.
        resEl.innerHTML = "<h3>Result</h3><p><strong>Could not calculate this result.</strong> " + (err && err.message ? err.message : String(err)) + "</p>";
        return;
      }
      resEl.innerHTML = "<h3>Result</h3>" + html;
      var saveBtn = btn("💾 Save result to Notebook", function () {
        L.saveNote(def.title + " — result", resEl.innerText);
      }, "primary");
      var sv = $(".exp-save", wrap);
      sv.innerHTML = "";
      sv.appendChild(saveBtn);
      L.toast("Result calculated — save it to your Notebook.");
    }
    $(".exp-actions", wrap).appendChild(btn("Calculate result", function () {
      var unchecked = checks.querySelectorAll(".exp-check:not(:checked)").length;
      if (unchecked > 0) {
        // In-app confirm (replaces the native confirm() dialog): the user
        // chooses here on the page instead of in a browser pop-up.
        confirmEl.style.display = "block";
        confirmEl.innerHTML = "";
        var box = L.el('<div style="border:2px solid #F3B96B;border-radius:10px;padding:12px;margin-top:10px;background:#1a2f3d;"><p><strong>You have ' + unchecked + ' unchecked checkpoint(s).</strong> Did you actually do those steps? Calculating anyway gives a result that may not match what you did in the lab.</p></div>');
        box.appendChild(btn("Calculate anyway", function () { doCalculate(); }, "primary"));
        box.appendChild(btn("Go back and check", function () { confirmEl.style.display = "none"; confirmEl.innerHTML = ""; }));
        confirmEl.appendChild(box);
        return;
      }
      doCalculate();
    }, "primary"));
    $(".exp-actions", wrap).appendChild(btn("← Back to experiments", function () { render(); $("#exp-stage").innerHTML = '<p class="muted">Pick an experiment above.</p>'; }));
    // Deep link into Molecular View (Learn) on the matching animation.
    var molId = EXP_MOL[id];
    if (molId && window.LaboraAnalyze && typeof window.LaboraAnalyze.openMol === 'function') {
      $(".exp-actions", wrap).appendChild(btn("See it in Molecular View \u2192", function () { window.LaboraAnalyze.openMol(molId); }));
    }
  }

  var DEFS = {
    qpcr: {
      title: "1. Quantitative PCR (qPCR)",
      intro: "Compare expression of a target gene between treated and control samples using a reference (housekeeping) gene. Ct is the cycle where fluorescence crosses the threshold — lower Ct means more starting template.",
      assumptions: "PCR efficiency is 100% (template exactly doubles each cycle), the reference gene is equally expressed in both conditions, and all Ct values are from the same threshold.",
      steps: [
        "Extract RNA from treated and control samples and check quality (A260/A280 ≈ 2.0 for RNA).",
        "Reverse-transcribe equal amounts of RNA to cDNA.",
        "Set up qPCR reactions in triplicate: target gene + reference gene, treated + control, plus no-template controls.",
        "Run the cycler: 95 °C denature, 58 °C anneal, 72 °C extend, 40 cycles, with SYBR Green or a TaqMan probe.",
        "Record the Ct for each reaction and average the triplicates.",
        "Calculate ΔCt, ΔΔCt and fold change below."
      ],
      checks: ["No-template controls show no amplification (Ct undetermined)", "Reference gene Ct is similar in treated and control samples", "Melt curve shows a single peak (SYBR Green)"],
      inputs: [
        { key: "ctT_t", label: "Ct — target gene, treated", value: 22.0 },
        { key: "ctR_t", label: "Ct — reference gene, treated", value: 18.0 },
        { key: "ctT_c", label: "Ct — target gene, control", value: 24.0 },
        { key: "ctR_c", label: "Ct — reference gene, control", value: 18.0 }
      ],
      compute: function (v) {
        var dCtT = v.ctT_t - v.ctR_t, dCtC = v.ctT_c - v.ctR_c;
        var ddCt = dCtT - dCtC, fold = Math.pow(2, -ddCt);
        return "ΔCt (treated) = " + fmt(v.ctT_t) + " − " + fmt(v.ctR_t) + " = <strong>" + fmt(dCtT) + "</strong><br>" +
          "ΔCt (control) = " + fmt(v.ctT_c) + " − " + fmt(v.ctR_c) + " = <strong>" + fmt(dCtC) + "</strong><br>" +
          "ΔΔCt = " + fmt(dCtT) + " − " + fmt(dCtC) + " = <strong>" + fmt(ddCt) + "</strong><br>" +
          "Fold change = 2^(−ΔΔCt) = 2^(" + fmt(-ddCt) + ") = <strong>" + fmt(fold, 2) + "×</strong> — the target gene is " +
          (fold > 1 ? "up-regulated " + fmt(fold, 2) + "-fold in the treated sample." : fold < 1 ? "down-regulated to " + fmt(fold, 2) + "× of control." : "unchanged.") +
          "<br><em>Reference:</em> at 100% efficiency, 15 cycles from 1 template copy gives 2¹⁵ = 32,768 copies; a 1-cycle Ct difference ≈ a 2-fold difference in starting template.";
      }
    },
    purity: {
      title: "2. DNA Purity — A260/A280",
      intro: "Nucleic acids absorb at 260 nm, proteins at 280 nm. The ratio tells you about contamination; the A260 value gives concentration.",
      assumptions: "Measurement in water/TE buffer, 1 cm path length, blanked instrument; dsDNA: A260 = 1.0 ≈ 50 µg/mL.",
      steps: [
        "Blank the spectrophotometer with the same buffer your DNA is in.",
        "Dilute the DNA sample if needed and record the dilution factor.",
        "Measure A260 and A280.",
        "Calculate the ratio and concentration below."
      ],
      checks: ["Instrument blanked with matching buffer", "Dilution factor recorded"],
      inputs: [
        { key: "a260", label: "A260", value: 0.5 },
        { key: "a280", label: "A280", value: 0.28 },
        { key: "dil", label: "Dilution factor", value: 1 }
      ],
      compute: function (v) {
        if (v.a280 <= 0) return "<strong>Enter an A280 greater than 0</strong> — the ratio is A260 ÷ A280, and dividing by zero has no meaning.";
        var ratio = v.a260 / v.a280;
        var conc = v.a260 * 50 * v.dil; // µg/mL (dsDNA: A260 = 1.0 ≈ 50 µg/mL)
        var verdict = ratio >= 1.7 && ratio <= 1.9 ? "Pure dsDNA is usually ~1.8 — this looks good." :
          ratio < 1.7 ? "Below 1.7 — likely protein or phenol contamination." :
          "Above 1.9 — likely RNA contamination (RNA pushes the ratio toward ~2.0).";
        return "A260/A280 = " + fmt(v.a260) + " ÷ " + fmt(v.a280) + " = <strong>" + fmt(ratio) + "</strong> — " + verdict + "<br>" +
          "Concentration = A260 × 50 µg/mL × dilution = " + fmt(v.a260) + " × 50 × " + v.dil + " = <strong>" + fmt(conc, 1) + " µg/mL</strong> (" + fmt(conc / 1000, 3) + " µg/µL).";
      }
    },
    restriction: {
      title: "3. Restriction Mapping",
      intro: "Cut a circular plasmid with restriction enzymes and predict the fragment sizes you should see on a gel. Fragments must add up to the plasmid size.",
      assumptions: "Circular plasmid, complete digestion, cut positions given in bp from position 0.",
      steps: [
        "Note the plasmid size and the cut position of each enzyme.",
        "Digest the plasmid with the enzyme(s) and incubate at 37 °C.",
        "Run the digest on an agarose gel alongside a ladder.",
        "Compare the bands you see with the predicted fragments below."
      ],
      checks: ["Enzyme buffer and temperature correct for the enzyme", "Ladder loaded on the gel"],
      inputs: [
        { key: "size", label: "Plasmid size", value: 5000, unit: "bp" },
        { key: "cut1", label: "Enzyme A cut position", value: 1200, unit: "bp" },
        { key: "cut2", label: "Enzyme B cut position (0 = single digest)", value: 3400, unit: "bp" }
      ],
      compute: function (v) {
        if (v.size <= 0) return "<strong>Enter a plasmid size greater than 0.</strong>";
        if (v.cut1 < 0 || v.cut1 > v.size || v.cut2 < 0 || v.cut2 > v.size)
          return "<strong>Cut positions must be between 0 and the plasmid size (" + v.size + " bp).</strong> A cut outside the plasmid cannot happen.";
        if (v.cut2 === 0 || v.cut2 === v.cut1) {
          return "Single digest with one cut in a circular plasmid → <strong>1 fragment of " + v.size + " bp</strong> (the plasmid is linearised).<br>" +
            "On the gel you should see one band at " + v.size + " bp.";
        }
        var a = Math.min(v.cut1, v.cut2), b = Math.max(v.cut1, v.cut2);
        var f1 = b - a, f2 = v.size - f1;
        return "Two cuts at " + a + " bp and " + b + " bp in a " + v.size + " bp plasmid.<br>" +
          "Fragment 1 = " + b + " − " + a + " = <strong>" + f1 + " bp</strong><br>" +
          "Fragment 2 = " + v.size + " − " + f1 + " = <strong>" + f2 + " bp</strong><br>" +
          "Check: " + f1 + " + " + f2 + " = " + (f1 + f2) + " bp = plasmid size ✓ — expect two bands on the gel.";
      }
    },
    gram: {
      title: "4. Gram Staining",
      intro: "Distinguish bacteria by cell-wall structure: Gram-positive cells keep the crystal violet–iodine complex (purple); Gram-negative cells lose it and take up safranin (pink).",
      assumptions: "Fresh culture, correct reagent order, decolorizer timed at 5–8 s. See the Gram Staining game in Play Lab for the timed interactive version.",
      steps: [
        "Prepare a heat-fixed smear of the unknown on a slide.",
        "Flood with crystal violet for 1 minute, then rinse.",
        "Flood with iodine (mordant) for 1 minute, then rinse.",
        "Decolorize with alcohol for 5–8 seconds — time it — then rinse immediately.",
        "Counterstain with safranin for 1 minute, rinse and blot dry.",
        "Observe under oil immersion (100× objective) and record colour and shape below."
      ],
      checks: ["Smear heat-fixed (not overheated)", "Decolorizer timed at 5–8 s", "Slide observed at 100× oil immersion"],
      inputs: [
        { key: "colour", label: "Colour seen: 1 = purple, 0 = pink", value: 1 },
        { key: "shape", label: "Shape: 1 = cocci (round), 0 = rods", value: 1 }
      ],
      compute: function (v) {
        if ((v.colour !== 0 && v.colour !== 1) || (v.shape !== 0 && v.shape !== 1))
          return "<strong>Colour and shape must each be 0 or 1</strong> (colour: 1 = purple, 0 = pink; shape: 1 = cocci, 0 = rods).";
        var gramPos = v.colour === 1;
        return "Observed: <strong>" + (gramPos ? "purple" : "pink") + " " + (v.shape === 1 ? "cocci" : "rods") + "</strong><br>" +
          "Classification: <strong>Gram-" + (gramPos ? "positive" : "negative") + "</strong> — " +
          (gramPos ? "thick peptidoglycan retained the crystal violet–iodine complex." : "thin peptidoglycan lost the complex during decolorization; safranin counterstained the cells.") +
          "<br>Shape: " + (v.shape === 1 ? "cocci (round cells, e.g. Staphylococcus)" : "rods (e.g. E. coli)") + ". " +
          "If the result disagrees with the expected organism, check the decolorizer timing first: over-decolorizing flips Gram-positive cells pink; under-decolorizing leaves Gram-negative cells purple.";
      }
    },
    plasmid: {
      title: "5. Plasmid DNA Isolation",
      intro: "Alkaline-lysis miniprep: lyse cells, neutralize to precipitate chromosomal DNA and protein, bind plasmid to a silica column, wash, and elute.",
      assumptions: "Elution volume and culture volume as entered; A260 = 1.0 ≈ 50 µg/mL for dsDNA.",
      steps: [
        "Pellet 1–5 mL of overnight culture by centrifugation.",
        "Resuspend in buffer, lyse with alkaline SDS (do not vortex — it shears chromosomal DNA), then neutralize.",
        "Spin down the precipitate; load the cleared lysate on a silica column.",
        "Wash the column, dry-spin to remove ethanol, and elute into a fresh tube.",
        "Measure A260/A280 and calculate yield below."
      ],
      checks: ["Lysis step not vortexed", "Column dry-spun before elution", "Eluted into a fresh tube (not the collection tube)"],
      inputs: [
        { key: "a260", label: "A260 of eluate", value: 0.4 },
        { key: "a280", label: "A280 of eluate", value: 0.22 },
        { key: "vol", label: "Elution volume", value: 50, unit: "µL" }
      ],
      compute: function (v) {
        if (v.a280 <= 0) return "<strong>Enter an A280 greater than 0</strong> — the ratio is A260 ÷ A280.";
        var ratio = v.a260 / v.a280;
        var conc = v.a260 * 50; // µg/mL = ng/µL
        var total = conc * v.vol / 1000; // µg
        return "A260/A280 = <strong>" + fmt(ratio) + "</strong> " + (ratio >= 1.7 && ratio <= 1.9 ? "(pure plasmid DNA ✓)" : ratio < 1.7 ? "(possible protein contamination)" : "(possible RNA contamination)") + "<br>" +
          "Concentration = " + fmt(v.a260) + " × 50 = <strong>" + fmt(conc, 1) + " ng/µL</strong><br>" +
          "Total yield = " + fmt(conc, 1) + " ng/µL × " + v.vol + " µL = <strong>" + fmt(total, 2) + " µg</strong> of plasmid DNA.<br>" +
          "Typical miniprep yield from a high-copy plasmid is ~5–20 µg — if yours is much lower, check the culture density and the lysis step.";
      }
    },
    pcrgel: {
      title: "6. PCR & Gel Electrophoresis",
      intro: "Amplify a target sequence and confirm the product size on a gel against a ladder.",
      assumptions: "Ideal efficiency E = 1.0 (exact doubling per cycle); gel migration follows distance ≈ a − b·log₁₀(size).",
      steps: [
        "Set up the PCR: master mix, forward and reverse primers (0.5 µL each), template, water to 25 µL.",
        "Run 30 cycles: 95 °C denature, 58 °C anneal, 72 °C extend.",
        "Prepare an agarose gel with a DNA ladder (100–1000 bp).",
        "Load the product, run at 100 V, and stop when the ladder is well separated.",
        "Compare the product band with the ladder and calculate copies below."
      ],
      checks: ["Both primers added at 0.5 µL (not excess — excess causes primer-dimer)", "Ladder loaded", "No-template control included"],
      inputs: [
        { key: "n0", label: "Starting template copies", value: 1000 },
        { key: "cycles", label: "Cycles", value: 30 },
        { key: "band", label: "Product band position vs ladder: estimated size", value: 450, unit: "bp" }
      ],
      compute: function (v) {
        if (v.n0 <= 0) return "<strong>Enter a starting copy number greater than 0.</strong>";
        if (v.cycles < 1) return "<strong>Enter at least 1 cycle.</strong>";
        var copies = v.n0 * Math.pow(2, v.cycles);
        return "Amplification: copies ≈ N₀ × 2ⁿ = " + v.n0 + " × 2^" + v.cycles + " = <strong>" + copies.toExponential(2) + "</strong> (ideal efficiency).<br>" +
          "Product size estimated from the gel: <strong>" + v.band + " bp</strong>. " +
          "A single band at the expected size = successful PCR. A low band (&lt;50 bp) is primer-dimer (too much primer); no band means a missing component — check template, primers and master mix.";
      }
    },
    transformation: {
      title: "7. Bacterial Transformation",
      intro: "Introduce plasmid DNA into competent E. coli by heat shock and select transformants on antibiotic plates.",
      assumptions: "Plates counted are within the countable range (30–300 colonies); DNA amount is the amount added to the cells.",
      steps: [
        "Thaw competent cells on ice; add plasmid DNA and incubate on ice for 30 minutes.",
        "Heat-shock at 42 °C for 45 seconds, then return to ice for 2 minutes.",
        "Add SOC medium and recover at 37 °C for 1 hour.",
        "Plate a known volume on selective (antibiotic) plates and incubate overnight.",
        "Count colonies and calculate efficiency below."
      ],
      checks: ["Cells kept cold until heat shock", "Heat shock timed at 45 s", "Plated volume recorded"],
      inputs: [
        { key: "colonies", label: "Colonies on plate", value: 120 },
        { key: "dna", label: "DNA added", value: 10, unit: "ng" },
        { key: "plated", label: "Volume plated", value: 100, unit: "µL" },
        { key: "total", label: "Total recovery volume", value: 1000, unit: "µL" }
      ],
      compute: function (v) {
        if (v.dna <= 0) return "<strong>Enter the DNA amount added (ng, greater than 0)</strong> — efficiency is transformants per µg of DNA.";
        if (v.plated <= 0 || v.total <= 0) return "<strong>Plated volume and total recovery volume must be greater than 0.</strong>";
        var totalTransformants = v.colonies * (v.total / v.plated);
        var te = totalTransformants / (v.dna / 1000); // per µg
        return "Total transformants = " + v.colonies + " × (" + v.total + " ÷ " + v.plated + ") = <strong>" + Math.round(totalTransformants).toLocaleString() + "</strong><br>" +
          "DNA added = " + v.dna + " ng = " + fmt(v.dna / 1000, 3) + " µg<br>" +
          "Transformation efficiency = " + Math.round(totalTransformants).toLocaleString() + " ÷ " + fmt(v.dna / 1000, 3) + " µg = <strong>" + Math.round(te).toLocaleString() + " transformants/µg DNA</strong><br>" +
          "Good competent cells give 10⁶–10⁸ transformants/µg; below 10⁵ suggests poor competency or too much/little DNA.";
      }
    },
    bradford: {
      title: "8. Bradford Protein Assay",
      intro: "Coomassie dye binds protein and shifts absorbance to 595 nm. A standard curve of known BSA concentrations lets you read an unknown.",
      assumptions: "Standards and unknown are in the same buffer; readings are within the linear range of the curve; least-squares straight line.",
      steps: [
        "Prepare BSA standards (0–1.0 mg/mL) and your unknown (diluted if needed).",
        "Add Bradford reagent, mix, and incubate 5 minutes at room temperature.",
        "Read absorbance at 595 nm for standards and unknown.",
        "Enter the standard curve data below — the line of best fit is calculated for you — then read the unknown."
      ],
      checks: ["Standards and unknown in the same buffer", "Readings taken within 1 hour of adding reagent"],
      inputs: [
        { key: "s0", label: "Standard 0 mg/mL — A595", value: 0.02 },
        { key: "s25", label: "Standard 0.25 mg/mL — A595", value: 0.18 },
        { key: "s50", label: "Standard 0.5 mg/mL — A595", value: 0.34 },
        { key: "s75", label: "Standard 0.75 mg/mL — A595", value: 0.50 },
        { key: "s100", label: "Standard 1.0 mg/mL — A595", value: 0.66 },
        { key: "unk", label: "Unknown sample — A595", value: 0.30 }
      ],
      compute: function (v) {
        var xs = [0, 0.25, 0.5, 0.75, 1.0], ys = [v.s0, v.s25, v.s50, v.s75, v.s100];
        var n = xs.length, mx = xs.reduce(function (a, b) { return a + b; }, 0) / n, my = ys.reduce(function (a, b) { return a + b; }, 0) / n;
        var num = 0, den = 0;
        for (var i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) * (xs[i] - mx); }
        var slope = den ? num / den : 0, intercept = my - slope * mx;
        if (slope === 0) return "<strong>Cannot fit a standard curve</strong> — the standards all read the same absorbance, so the slope is zero. Check the standard absorbances.";
        var conc = slope ? (v.unk - intercept) / slope : 0;
        return "Standard curve (least squares): A595 = " + fmt(slope, 3) + " × [protein] + " + fmt(intercept, 3) + "<br>" +
          "Unknown: A595 = " + fmt(v.unk) + " → [protein] = (" + fmt(v.unk) + " − " + fmt(intercept, 3) + ") ÷ " + fmt(slope, 3) + " = <strong>" + fmt(conc, 3) + " mg/mL</strong><br>" +
          (conc < 0 ? "⚠️ Negative concentration — the unknown reads below the blank; re-run with less dilution or check the blank." :
            conc > 1.0 ? "⚠️ Above the top standard (1.0 mg/mL) — dilute the unknown and re-read; do not extrapolate past the curve." :
              "Within the standard range ✓. Multiply by your dilution factor if the unknown was diluted.");
      }
    },
    enzyme: {
      title: "9. Enzyme Kinetics",
      intro: "Measure initial reaction rate at several substrate concentrations and estimate Vmax and Km from the Michaelis–Menten model.",
      assumptions: "Steady state, initial rates only (substrate not depleted), single substrate, no inhibition.",
      steps: [
        "Prepare substrate solutions across a range (e.g. 0.5–10 mM).",
        "Start each reaction with enzyme and record absorbance over the first minute.",
        "Calculate the initial rate (ΔA/min converted with the extinction coefficient) for each [S].",
        "Enter three measured rates below — Vmax and Km are estimated from them."
      ],
      checks: ["Rates measured in the linear (initial) phase", "Same enzyme amount in every reaction", "Blank (no enzyme) subtracted"],
      inputs: [
        { key: "s1", label: "[S] 1", value: 1, unit: "mM" },
        { key: "v1", label: "Rate 1", value: 16.7, unit: "µM/min" },
        { key: "s2", label: "[S] 2", value: 4, unit: "mM" },
        { key: "v2", label: "Rate 2", value: 33.3, unit: "µM/min" },
        { key: "s3", label: "[S] 3", value: 10, unit: "mM" },
        { key: "v3", label: "Rate 3", value: 41.7, unit: "µM/min" }
      ],
      compute: function (v) {
        if (v.s1 <= 0 || v.s2 <= 0 || v.s3 <= 0 || v.v1 <= 0 || v.v2 <= 0 || v.v3 <= 0)
          return "<strong>Substrate concentrations and rates must all be greater than 0</strong> — the Lineweaver–Burk fit uses 1/[S] and 1/v.";
        // Lineweaver-Burk: 1/v = (Km/Vmax)(1/[S]) + 1/Vmax — least squares on the 3 points
        var xs = [1 / v.s1, 1 / v.s2, 1 / v.s3], ys = [1 / v.v1, 1 / v.v2, 1 / v.v3];
        var n = 3, mx = (xs[0] + xs[1] + xs[2]) / 3, my = (ys[0] + ys[1] + ys[2]) / 3;
        var num = 0, den = 0;
        for (var i = 0; i < 3; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) * (xs[i] - mx); }
        var slope = den ? num / den : 0, intercept = my - slope * mx;
        var vmax = intercept > 0 ? 1 / intercept : NaN, km = isFinite(vmax) ? slope * vmax : NaN;
        return "Lineweaver–Burk fit: 1/v = (Km/Vmax)·(1/[S]) + 1/Vmax<br>" +
          "Slope = " + fmt(slope, 3) + ", intercept = " + fmt(intercept, 4) + "<br>" +
          "Vmax = 1 ÷ intercept = <strong>" + fmt(vmax, 1) + " µM/min</strong><br>" +
          "Km = slope × Vmax = <strong>" + fmt(km, 2) + " mM</strong><br>" +
          "Check: at [S] = Km (" + fmt(km, 2) + " mM) the rate should be Vmax/2 ≈ " + fmt(vmax / 2, 1) + " µM/min. " +
          "With only three points this is a rough estimate — real Km/Vmax determination uses more substrate concentrations and a non-linear fit.";
      }
    },
    dilution: {
      title: "10. Serial Dilution",
      intro: "Dilute a bacterial culture stepwise and plate a dilution that gives a countable number of colonies (30–300) to calculate the original concentration.",
      assumptions: "Each colony comes from one viable cell (CFU); dilutions are accurate; plates counted are in the 30–300 range.",
      steps: [
        "Label tubes for a 10-fold series (10⁻¹ to 10⁻⁶).",
        "Add 9 mL sterile buffer to each tube; add 1 mL culture to the first, mix, and transfer 1 mL down the series.",
        "Plate 0.1 mL of the 10⁻⁴, 10⁻⁵ and 10⁻⁶ dilutions on agar.",
        "Incubate overnight, count the plate in the 30–300 range, and calculate CFU/mL below."
      ],
      checks: ["Fresh pipette tip for each transfer", "Tubes mixed before each transfer", "Counted plate has 30–300 colonies"],
      inputs: [
        { key: "colonies", label: "Colonies counted", value: 84 },
        { key: "dilution", label: "Dilution factor of that plate (e.g. 0.00001 for 10⁻⁵)", value: 0.00001, step: "0.000001" },
        { key: "plated", label: "Volume plated", value: 0.1, unit: "mL" }
      ],
      compute: function (v) {
        if (v.dilution <= 0 || v.plated <= 0) return "<strong>Dilution factor and volume plated must be greater than 0</strong> — CFU/mL divides by both.";
        var cfu = v.colonies / (v.dilution * v.plated);
        return "CFU/mL = colonies ÷ (dilution × volume plated) = " + v.colonies + " ÷ (" + v.dilution + " × " + v.plated + " mL) = <strong>" + cfu.toExponential(2) + " CFU/mL</strong><br>" +
          "That is about <strong>" + Math.round(cfu).toLocaleString() + " viable cells per mL</strong> in the original culture.<br>" +
          (v.colonies < 30 ? "⚠️ Fewer than 30 colonies — the count is statistically unreliable; plate a less-diluted sample." :
            v.colonies > 300 ? "⚠️ More than 300 colonies — too crowded to count accurately; plate a more-diluted sample." :
              "Colony count is in the reliable 30–300 range ✓.") +
          "<br>Serial dilution check: each 1 mL into 9 mL step is a 10-fold dilution, so after 5 steps the culture is 10⁻⁵ of the original.";
      }
    }
  };

  window.LaboraExperiments = { render: render, open: openExp };
})();
