// Labora — Everyday student features (daily.js)
// Daily Lab Challenge (one a day, deterministic by date, +10 XP, streak),
// Concept of the Day (plain-English, one a day), and Quick Drills
// (3 × 5-question, 60-second drills, +5 XP each). All content is
// checked lab science — no invented facts, no fake measurements.
(function () {
  "use strict";
  var L = window.Labora;
  var debug = { challengeIndex: -1, challengeDone: false, drill: null };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(html) { return L.el(html); }
  function btn(label, fn, cls) {
    var b = el('<button type="button" class="btn ' + (cls || "") + '">' + label + "</button>");
    b.addEventListener("click", fn);
    return b;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function yestStr() { var d = new Date(); d.setDate(d.getDate() - 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function dayIndex() {
    var now = new Date(); var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var epoch = new Date(2026, 10, 28); // v1.4.0 launch day
    return Math.max(0, Math.floor((today - epoch) / 86400000));
  }
  function dailyState() {
    var p = L.state.progress.daily;
    if (!p || typeof p !== "object") { p = { streak: 0, lastDate: "", doneDate: "" }; L.state.progress.daily = p; }
    if (typeof p.streak !== "number" || p.streak < 0) p.streak = 0;
    return p;
  }
  function linkBtn(sec, label) {
    return btn(label || "Try it →", function () { L.show(sec); }, "");
  }
  // Gel migration model, shared with the Gel game: smaller = further down.
  function mig(bp) { return Math.round(95 - 38 * Math.log10(bp / 100)); }

  /* ============================================================
   * 1. DAILY LAB CHALLENGE — 16 rotating multiple-choice tasks
   * ============================================================ */
  var CHALLENGES = [
    { q: "In qPCR, Sample A has a Ct of 19.4 and Sample B has a Ct of 28.7 for the same gene. Which sample started with more template?",
      options: ["Sample A", "Sample B", "They started with the same amount", "Ct cannot tell you that"],
      answer: 0, why: "Lower Ct means more starting template: the fluorescence crosses the threshold sooner. Each cycle roughly doubles the DNA, so ~9 cycles earlier is about 2⁹ ≈ 500× more template.",
      sec: "experiments", link: "Try the qPCR experiment →" },
    { q: "Your DNA prep measures A260/A280 = 1.79. What does that tell you?",
      options: ["The DNA is heavily contaminated with protein", "The DNA is pure enough to use", "The DNA is mostly RNA", "The DNA concentration is 1.79 µg/mL"],
      answer: 1, why: "Pure double-stranded DNA has an A260/A280 of about 1.8. Below ~1.7 suggests protein or phenol contamination; above ~1.9 suggests RNA. The ratio says nothing about concentration on its own.",
      sec: "experiments", link: "Try the DNA Purity experiment →" },
    { q: "You need 100 mL of 0.5 M NaCl, and your stock is 2 M. How much stock do you pipette?",
      options: ["10 mL", "25 mL", "40 mL", "50 mL"],
      answer: 1, why: "C₁V₁ = C₂V₂, so 2 × V₁ = 0.5 × 100, giving V₁ = 25 mL. Add it to 75 mL of water to reach 100 mL total.",
      sec: "learn", link: "Practise in the Toolkit →" },
    { q: "On a gel, your sample band sits just past (below) the 500 bp ladder band. About how big is it?",
      options: ["About 100 bp", "About 250 bp", "About 450 bp", "About 1000 bp"],
      answer: 2, why: "Smaller fragments run further. A band just below the 500 bp ladder band is slightly smaller than 500 bp — about 450 bp. The 1000 bp band would sit well above it.",
      sec: "play", link: "Practise in the Gel game →" },
    { q: "Why does a PCR primer need a free 3′-OH group to work?",
      options: ["It binds the template at the 3′ end", "DNA polymerase can only add nucleotides to a free 3′-OH", "It stops the primer from binding the wrong strand", "It lets the primer survive the 95 °C step"],
      answer: 1, why: "DNA polymerase builds a new strand by adding nucleotides onto a free 3′-OH. Without it, the primer can bind but nothing extends — no product.",
      sec: "learn", link: "See PCR in Molecular View →" },
    { q: "You need to transfer 37 µL accurately. Which pipette should you use?",
      options: ["P20 (2–20 µL)", "P200 (20–200 µL)", "P1000 (200–1000 µL)", "Any of them — volume does not matter"],
      answer: 1, why: "Use the smallest pipette whose range covers your volume: 37 µL is inside the P200's 20–200 µL range. A P20 cannot reach 37 µL, and a P1000 is far too big to be accurate at 37 µL.",
      sec: "play", link: "Practise in the Micropipette game →" },
    { q: "A qPCR standard curve has a slope of −3.32. What is the amplification efficiency?",
      options: ["About 50%", "About 90%", "About 100%", "About 200%"],
      answer: 2, why: "At 100% efficiency the template doubles every cycle, so a 10-fold dilution shifts Ct by log₂(10) ≈ 3.32 cycles. A slope of −3.32 means the reaction is doubling properly.",
      sec: "experiments", link: "Try the qPCR experiment →" },
    { q: "After Gram staining, the cells look purple under the microscope. What are they?",
      options: ["Gram-negative — thin peptidoglycan, pink safranin", "Gram-positive — thick peptidoglycan keeps the crystal violet", "Not bacteria at all", "Impossible to tell from colour alone"],
      answer: 1, why: "Gram-positive cells have a thick peptidoglycan wall that traps the crystal violet–iodine complex through decolorizing, so they stay purple. Gram-negative cells lose it and take up the pink safranin counterstain.",
      sec: "play", link: "Practise in the Gram Staining game →" },
    { q: "You set up a PCR but forgot to add the template DNA. What will the gel show?",
      options: ["A bright band of the right size", "No band at all", "A band twice as bright", "Only the ladder"],
      answer: 1, why: "PCR copies what is there. With no template there is nothing to copy, so no product band appears — a good reminder that a no-template control should always be blank.",
      sec: "play", link: "Practise in the PCR Setup game →" },
    { q: "You load a centrifuge with tubes of different masses opposite each other. What happens when you spin it?",
      options: ["Nothing — the rotor self-balances", "It vibrates and wobbles, and can damage the rotor", "It spins faster than normal", "Only the heavier tubes pellet"],
      answer: 1, why: "Opposite positions must have equal mass. An unbalanced rotor vibrates, can walk across the bench, damage its bearings, and break tubes. Always balance with a matched tube opposite.",
      sec: "play", link: "Practise in the Centrifuge game →" },
    { q: "In a Bradford assay you read your unknown's A595 off the standard curve. Why do you need the curve at all?",
      options: ["Absorbance alone is a concentration", "The curve converts absorbance to concentration for your exact conditions", "The curve removes the need for a blank", "Bradford reagent only works with a curve"],
      answer: 1, why: "Absorbance is just a number until you calibrate it. The standard curve — known protein amounts vs their A595 — is what turns your unknown's absorbance into a concentration in mg/mL.",
      sec: "play", link: "Practise in the Bradford game →" },
    { q: "You do three 10-fold serial dilutions in a row (100 µL into 900 µL each time). What is the final dilution?",
      options: ["10⁻¹", "10⁻²", "10⁻³", "10⁻³⁰"],
      answer: 2, why: "Each step dilutes 10-fold: 10⁻¹, then 10⁻², then 10⁻³. The factors multiply — and each transfer only counts if you mix, or the real concentration is lower than the maths says.",
      sec: "play", link: "Practise in the Dilution game →" },
    { q: "You plate 0.1 mL of a 10⁻⁴ dilution and count 45 colonies. What is the original concentration?",
      options: ["4.5 × 10⁴ CFU/mL", "4.5 × 10⁵ CFU/mL", "4.5 × 10⁶ CFU/mL", "4.5 × 10⁷ CFU/mL"],
      answer: 2, why: "CFU/mL = colonies ÷ (volume plated × dilution) = 45 ÷ (0.1 × 10⁻⁴) = 45 ÷ 10⁻⁵ = 4.5 × 10⁶ CFU/mL. Only plates with 30–300 colonies give a reliable count.",
      sec: "experiments", link: "Try the Serial Dilution experiment →" },
    { q: "A qPCR melt curve shows one single sharp peak. What does that mean?",
      options: ["The reaction failed", "One specific product was made", "There is genomic DNA contamination", "The primers formed dimers"],
      answer: 1, why: "A single sharp melt peak means all the product melts at one temperature — one specific product. Extra peaks or a broad shoulder would suggest primer-dimer or non-specific products.",
      sec: "experiments", link: "Try the qPCR experiment →" },
    { q: "Why does SYBR Green need a melt curve, while a TaqMan probe usually does not?",
      options: ["SYBR Green binds any double-stranded DNA, including primer-dimer", "SYBR Green only works at low temperatures", "TaqMan probes cannot detect primer-dimer either", "SYBR Green is less sensitive"],
      answer: 0, why: "SYBR Green lights up any double-stranded DNA — your product and any primer-dimer. The melt curve checks that only one product is present. A TaqMan probe only fluoresces when it binds your exact target sequence, so it is specific by design.",
      sec: "learn", link: "See qPCR in Molecular View →" },
    { q: "Your DNA prep has A260/A230 = 1.2 (pure DNA is ~2.0–2.2). What is the most likely problem?",
      options: ["Protein contamination", "Salt, phenol or guanidine carryover", "RNA contamination", "The DNA is too concentrated"],
      answer: 1, why: "A low A260/A230 points to contaminants that absorb at 230 nm — salts, phenol, or guanidine from the extraction. They can inhibit enzymes, so the prep may need a clean-up even if A260/A280 looks fine.",
      sec: "experiments", link: "Try the DNA Purity experiment →" }
  ];

  function renderChallenge() {
    var host = $("#daily-challenge");
    if (!host) return;
    var idx = dayIndex() % CHALLENGES.length;
    var c = CHALLENGES[idx];
    var p = dailyState();
    var done = p.doneDate === todayStr();
    debug.challengeIndex = idx; debug.challengeDone = done;
    var streak = p.streak || 0;
    host.innerHTML = "";
    var head = el('<div class="daily-head"><h3>🧪 Daily Lab Challenge</h3><span class="streak-badge">🔥 ' + streak + '-day streak</span></div>');
    host.appendChild(head);
    host.appendChild(el('<p><strong>' + esc(c.q) + "</strong></p>"));
    if (done) {
      var doneBox = el('<div class="pl-panel"><p><strong>Done for today ✓</strong> — the answer was <strong>' + esc(c.options[c.answer]) + "</strong>.</p><p>" + esc(c.why) + "</p></div>");
      doneBox.appendChild(linkBtn(c.sec, c.link));
      host.appendChild(doneBox);
      host.appendChild(el('<p class="muted">Come back tomorrow for a new challenge — your streak is ' + streak + " day" + (streak === 1 ? "" : "s") + ".</p>"));
      return;
    }
    var opts = el('<div class="daily-options"></div>');
    c.options.forEach(function (opt, i) {
      opts.appendChild(btn(opt, function (ev) {
        var all = opts.querySelectorAll("button");
        all.forEach(function (b) { b.disabled = true; });
        var clicked = ev.currentTarget;
        if (i === c.answer) { clicked.style.borderColor = "#46E8B1"; clicked.style.background = "#1d3a2e"; }
        else { clicked.style.borderColor = "#ff8fa3"; clicked.style.background = "#3a1d24"; all[c.answer].style.borderColor = "#46E8B1"; all[c.answer].style.background = "#1d3a2e"; }
        var whyBox = el('<div class="pl-panel"><p>' + (i === c.answer ? "<strong>Correct ✓</strong> — " : "<strong>Not quite.</strong> The answer was <strong>" + esc(c.options[c.answer]) + "</strong>. ") + esc(c.why) + "</p></div>");
        whyBox.appendChild(linkBtn(c.sec, c.link));
        host.appendChild(whyBox);
        // Let the feedback sink in before the "Done for today" state replaces it.
        setTimeout(completeChallenge, 1600);
      }));
    });
    host.appendChild(opts);
    host.appendChild(el('<p class="muted">Answer today\'s challenge for +10 XP. Your streak: ' + streak + " day" + (streak === 1 ? "" : "s") + ".</p>"));
  }
  function completeChallenge() {
    var p = dailyState();
    if (p.doneDate === todayStr()) return; // already done today — no double XP
    p.streak = (p.lastDate === yestStr()) ? p.streak + 1 : 1;
    p.lastDate = todayStr(); p.doneDate = todayStr();
    L.addXP(10);
    L.save();
    debug.challengeDone = true;
    renderChallenge();
    L.toast("Daily Challenge done! +10 XP — streak: " + p.streak + " day" + (p.streak === 1 ? "" : "s"));
  }

  /* ============================================================
   * 2. CONCEPT OF THE DAY — 16 plain-English concepts
   * ============================================================ */
  var CONCEPTS = [
    { title: "Why pure DNA has A260/A280 ≈ 1.8", text: "DNA absorbs UV light most strongly at 260 nm; protein absorbs most at 280 nm. The ratio of the two readings tells you how much of your sample is DNA versus protein. Pure double-stranded DNA gives about 1.8. Below ~1.7 means protein (or phenol) is hanging around; above ~1.9 usually means RNA is in the mix. It says nothing about how much DNA you have — that comes from the A260 value itself.",
      sec: "experiments", link: "Measure it in the DNA Purity experiment →" },
    { title: "What a Ct value really means", text: "In qPCR, the Ct (cycle threshold) is the cycle at which fluorescence rises above background. The more template you start with, the sooner you get there — so a lower Ct means more starting DNA. Because the DNA roughly doubles every cycle, a difference of 1 Ct is about a 2-fold difference, and 3.3 cycles is about 10-fold. Ct is a comparison tool, not an absolute count, unless you run a standard curve.",
      sec: "experiments", link: "Try the qPCR experiment →" },
    { title: "Why primers need a free 3′-OH", text: "DNA polymerase cannot start a new strand from nothing — it can only add nucleotides onto an existing 3′-OH end. A primer provides that starting point: it binds the template, and the polymerase extends from its 3′ end. This is why PCR needs two primers (one per strand) and why a primer that binds but has no free 3′-OH gives you no product at all.",
      sec: "learn", link: "See PCR in Molecular View →" },
    { title: "How a standard curve works", text: "A standard curve turns a measurement (absorbance, Ct) into a concentration. You measure samples of known amount, plot measurement against amount, and fit a line. Then you read your unknown's measurement off that line. The R² tells you how straight the line is — near 1.0 means your standards behaved. If a standard is off the line, it was probably pipetted wrong, and your unknown read from that curve will be wrong too.",
      sec: "play", link: "Build one in the Bradford game →" },
    { title: "C₁V₁ = C₂V₂, in plain English", text: "Diluting does not change how many moles you have — it just spreads them in more liquid. So (starting concentration × starting volume) = (final concentration × final volume). Rearranged: volume of stock = (final concentration × final volume) ÷ stock concentration. It works for any dilution, as long as you mix properly and measure accurately.",
      sec: "learn", link: "Practise in the Toolkit →" },
    { title: "Why DNA runs toward the positive electrode", text: "DNA's phosphate backbone is negatively charged, so in an electric field it is pulled toward the positive electrode. The gel acts like a sieve: small fragments slip through the pores easily and travel furthest, large ones lag behind. That is why a gel separates DNA by size — and why the ladder, with bands of known size, lets you estimate an unknown band.",
      sec: "play", link: "Run a gel in the Gel game →" },
    { title: "Beer–Lambert: absorbance is proportional to concentration", text: "A = ε·c·l. Absorbance (A) equals the extinction coefficient (ε, a property of the molecule) times concentration (c) times path length (l, usually 1 cm). Double the concentration, double the absorbance — as long as you stay in the linear range. That is why you blank with water first (to set zero) and why very dark samples need diluting before you read them.",
      sec: "play", link: "Try the Spectrophotometer game →" },
    { title: "Why a centrifuge must be balanced", text: "A rotor spinning at thousands of rpm turns any mass imbalance into a large wobbling force. Opposite positions must hold equal mass, or the rotor vibrates, can walk across the bench, damage its bearings, and break tubes. The fix is simple: always load a matched balance tube opposite any single tube — usually the same volume of water.",
      sec: "play", link: "Balance one in the Centrifuge game →" },
    { title: "Why you must mix during a serial dilution", text: "A serial dilution only works if each tube is uniform before you take the next 100 µL. If you skip mixing, the top of the tube is more dilute than the bottom, so the volume you transfer carries fewer cells or molecules than the maths assumes — and every later tube is wrong too. Mix (vortex or pipette up and down) after every transfer, and change tips between tubes.",
      sec: "play", link: "Practise in the Dilution game →" },
    { title: "The 30–300 colony rule", text: "When counting colonies on a plate, only plates with 30–300 colonies give a trustworthy count. Below 30, random sampling error is huge (a few colonies either way changes your answer a lot). Above 300, colonies merge and you undercount. That is why you plate several dilutions: you want at least one plate to land in the countable range.",
      sec: "experiments", link: "Try the Serial Dilution experiment →" },
    { title: "What primer-dimer is", text: "Primers can sometimes bind to each other instead of the template, and the polymerase extends them into a short junk product called primer-dimer. It shows up as a small band (or a melt-curve peak at a low temperature) and, with SYBR Green, it adds fluorescence that is not your target. Good primer design and a no-template control are how you spot it.",
      sec: "play", link: "See it in the PCR Setup game →" },
    { title: "What a melt curve tells you", text: "After qPCR, the temperature is slowly raised and the DNA melts apart — double-stranded DNA releases its SYBR Green as it melts, so fluorescence drops. Each product melts at its own temperature, giving a peak. One sharp peak means one product. Extra peaks mean primer-dimer or non-specific products, and no peak means nothing amplified.",
      sec: "experiments", link: "Try the qPCR experiment →" },
    { title: "Why you blank with water, not sample", text: "Blanking sets the instrument's zero. Everything after is measured relative to the blank. If you blank with your sample, the instrument subtracts your sample's own absorbance from every later reading — your sample reads as zero and your numbers are meaningless. Blank with the same liquid your sample is in (usually water or buffer), never with the sample itself.",
      sec: "play", link: "Try the Spectrophotometer game →" },
    { title: "What transformation efficiency means", text: "Transformation efficiency is how many bacterial colonies you get per microgram of plasmid DNA — usually written as CFU/µg. It measures how good your competent cells and your technique are, not how much DNA you used. A high efficiency (10⁸ CFU/µg) means even tiny amounts of DNA give colonies; a low one means something went wrong — heat shock timing, cell handling, or the DNA itself.",
      sec: "experiments", link: "Try the Transformation experiment →" },
    { title: "Gel percentage picks the size range", text: "A higher-percentage agarose gel has smaller pores, so it separates small fragments well but large ones barely move. A low-percentage gel separates large fragments. As a rough guide: 0.8% for big fragments (1–10 kb), 1% for everyday PCR products, 2% for small fragments under 500 bp. Pick the gel for the sizes you need to see.",
      sec: "play", link: "Run a gel in the Gel game →" },
    { title: "Why PCR denatures at 95 °C", text: "Double-stranded DNA is held together by hydrogen bonds between base pairs. At 95 °C those bonds break and the strands separate, so primers can bind. Too cool and the DNA stays double-stranded; too hot for too long and the polymerase denatures too. Each cycle repeats this: separate, let primers bind, extend — doubling the target every time.",
      sec: "learn", link: "See PCR in Molecular View →" }
  ];

  function renderConcept() {
    var host = $("#concept-day");
    if (!host) return;
    var c = CONCEPTS[dayIndex() % CONCEPTS.length];
    host.innerHTML = "";
    host.appendChild(el("<h3>💡 Concept of the Day</h3>"));
    host.appendChild(el("<p><strong>" + esc(c.title) + "</strong></p>"));
    host.appendChild(el("<p>" + esc(c.text) + "</p>"));
    host.appendChild(linkBtn(c.sec, c.link));
  }

  /* ============================================================
   * 3. QUICK DRILLS — 3 × 5 questions, 60 seconds each, +5 XP
   * ============================================================ */
  var drillTimer = null;
  function stopDrillTimer() { if (drillTimer) { clearInterval(drillTimer); drillTimer = null; } }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  function pipetteFor(v) { if (v >= 2 && v <= 20) return "P20"; if (v > 20 && v <= 200) return "P200"; return "P1000"; }
  function genPipetteQs() {
    var qs = [];
    for (var i = 0; i < 5; i++) {
      if (Math.random() < 0.5) {
        var v = pick([5, 8, 12, 15, 18, 25, 37, 60, 120, 150, 180, 250, 400, 750, 900]);
        var right = pipetteFor(v);
        var wrong = shuffle(["P20", "P200", "P1000"].filter(function (p) { return p !== right; })).slice(0, 2);
        var opts = shuffle([right, wrong[0], wrong[1], "Any pipette — it makes no difference"]);
        qs.push({ html: "You need to transfer <strong>" + v + " µL</strong> accurately. Which pipette should you use?",
          options: opts, correct: opts.indexOf(right),
          why: v + " µL is inside the " + right + " range (" + (right === "P20" ? "2–20" : right === "P200" ? "20–200" : "200–1000") + " µL). Always use the smallest pipette whose range covers your volume." });
      } else {
        var p = pick(["P20", "P200", "P1000"]);
        var vv = p === "P20" ? pick([5, 12, 18]) : p === "P200" ? pick([25, 75, 135, 180]) : pick([250, 500, 850]);
        var disp = p === "P20" ? (vv < 10 ? "00" + vv + ".0" : "0" + vv + ".0") : p === "P200" ? vv + ".0" : (vv / 1000).toFixed(1);
        var wrongD = shuffle([String(vv * 10), String(vv / 10), disp.split("").reverse().join("")]).slice(0, 3);
        var o2 = shuffle([disp, wrongD[0], wrongD[1], wrongD[2]]);
        qs.push({ html: "Your " + p + " is set to transfer <strong>" + vv + " µL</strong>. What should the volume window read?",
          options: o2, correct: o2.indexOf(disp),
          why: "The window shows the volume in µL: " + disp + " means " + vv + " µL on a " + p + ". Read it before you draw — a mis-set dial is the most common pipetting error." });
      }
    }
    return qs;
  }
  function genDilutionQs() {
    var qs = [];
    for (var i = 0; i < 5; i++) {
      var c1 = pick([1, 2, 4, 5, 10]);
      var v1 = pick([1, 2, 5, 10, 12.5, 25, 50]);
      var v2 = pick([10, 25, 50, 100, 250, 500]);
      var c2 = Math.round((c1 * v1 / v2) * 1000) / 1000;
      if (c2 <= 0 || c2 >= c1) { i--; continue; }
      var opts = shuffle([v1, v1 * 2, v1 / 2, v1 * 10]);
      opts = opts.map(function (x) { return String(x) + " mL"; });
      var right = String(v1) + " mL";
      qs.push({ html: "Make <strong>" + v2 + " mL of " + c2 + " M</strong> from a <strong>" + c1 + " M</strong> stock. How much stock do you pipette?",
        options: opts, correct: opts.indexOf(right),
        why: "C₁V₁ = C₂V₂, so " + c1 + " × V₁ = " + c2 + " × " + v2 + ", giving V₁ = " + v1 + " mL. Make it up to " + v2 + " mL with water." });
    }
    return qs;
  }
  function genGelQs() {
    var LADDER = [100, 250, 500, 1000];
    var qs = [];
    var sizes = [150, 300, 450, 700, 850];
    for (var i = 0; i < 5; i++) {
      var trueBp = sizes[i % sizes.length];
      var wrong = shuffle(sizes.filter(function (s) { return s !== trueBp; })).slice(0, 3);
      var opts = shuffle([trueBp, wrong[0], wrong[1], wrong[2]]).map(function (b) { return String(b) + " bp"; });
      var right = String(trueBp) + " bp";
      var ladderHtml = LADDER.map(function (bp) {
        return '<div class="drill-band" style="top:' + mig(bp) + '%"></div><div class="drill-band-label" style="top:' + Math.max(0, mig(bp) - 4) + '%">' + bp + " bp</div>";
      }).join("");
      var gelHtml = '<div class="drill-gel"><div class="drill-lane">' + ladderHtml + '</div><div class="drill-lane"><div class="drill-band dim" style="top:' + mig(trueBp) + '%"></div><div class="drill-band-label" style="top:' + Math.max(0, mig(trueBp) - 4) + '%">Sample ?</div></div></div>' +
        '<p class="muted">Ladder (left): 100, 250, 500, 1000 bp. Sample (right): one band. Bands migrate by log₁₀(size) — smaller runs further down.</p>';
      qs.push({ html: gelHtml + "<p><strong>About how big is the sample band?</strong></p>",
        options: opts, correct: opts.indexOf(right),
        why: "The sample band sits at the position for " + trueBp + " bp — between the ladder bands, closer to " + (trueBp < 500 ? "the 250 bp band" : "the 500 bp band") + ". Compare its position with the ladder, not its brightness." });
    }
    return qs;
  }
  var DRILL_DEFS = [
    { id: "pipette", title: "💉 Pipette volumes", desc: "Pick the right pipette and dial setting. 5 questions, 60 seconds.", gen: genPipetteQs },
    { id: "dilution", title: "🧪 Dilution maths", desc: "C₁V₁ = C₂V₂, fast. 5 questions, 60 seconds.", gen: genDilutionQs },
    { id: "gel", title: "🧬 Gel sizing", desc: "Size a band against the ladder. 5 questions, 60 seconds.", gen: genGelQs }
  ];

  function renderDrills() {
    stopDrillTimer();
    var host = $("#daily-drills");
    if (!host) return;
    debug.drill = null;
    host.innerHTML = "";
    host.appendChild(el("<h3>⚡ Quick Drills — 60 seconds each</h3>"));
    host.appendChild(el('<p class="muted">Five questions, one minute, +5 XP when you finish. New numbers every time you play.</p>'));
    DRILL_DEFS.forEach(function (def) {
      var card = el('<div class="card drill-card"><h3>' + def.title + "</h3><p>" + def.desc + "</p></div>");
      var startBtn = btn("▶ Start drill", function () { startDrill(def, card); }, "primary");
      card.appendChild(startBtn);
      host.appendChild(card);
    });
  }
  function startDrill(def, card) {
    stopDrillTimer();
    var s = { def: def, qs: def.gen(), qi: 0, score: 0, timeLeft: 60, done: false };
    debug.drill = s;
    card.innerHTML = "";
    card.appendChild(el("<h3>" + def.title + "</h3>"));
    var timerEl = el('<p class="drill-timer">⏱ 60 s left</p>');
    var progEl = el('<p class="muted drill-progress"></p>');
    var qEl = el('<div class="drill-q"></div>');
    card.appendChild(timerEl); card.appendChild(progEl); card.appendChild(qEl);
    drillTimer = setInterval(function () {
      s.timeLeft--;
      timerEl.textContent = "⏱ " + Math.max(0, s.timeLeft) + " s left";
      if (s.timeLeft <= 0) { finishDrill(s, card, true); }
    }, 1000);
    function showQ() {
      if (s.done) return;
      if (s.qi >= s.qs.length) { finishDrill(s, card, false); return; }
      var q = s.qs[s.qi];
      debug.drill = s;
      progEl.textContent = "Question " + (s.qi + 1) + " of " + s.qs.length + " · Score so far: " + s.score;
      qEl.innerHTML = "";
      qEl.appendChild(el("<p>" + q.html + "</p>"));
      var opts = el('<div class="daily-options"></div>');
      q.options.forEach(function (opt, i) {
        opts.appendChild(btn(opt, function (ev) {
          if (s.done || qEl._locked) return;
          qEl._locked = true;
          var all = opts.querySelectorAll("button");
          all.forEach(function (b) { b.disabled = true; });
          var clicked = ev.currentTarget;
          if (i === q.correct) { s.score++; clicked.style.borderColor = "#46E8B1"; clicked.style.background = "#1d3a2e"; }
          else { clicked.style.borderColor = "#ff8fa3"; clicked.style.background = "#3a1d24"; all[q.correct].style.borderColor = "#46E8B1"; all[q.correct].style.background = "#1d3a2e"; }
          qEl.appendChild(el('<p class="muted">' + (i === q.correct ? "<strong>Correct ✓</strong> — " : "<strong>Not quite.</strong> ") + esc(q.why) + "</p>"));
          setTimeout(function () { qEl._locked = false; s.qi++; showQ(); }, 1100);
        }));
      });
      qEl.appendChild(opts);
    }
    showQ();
  }
  function finishDrill(s, card, timedOut) {
    if (s.done) return;
    s.done = true;
    stopDrillTimer();
    debug.drill = s;
    L.addXP(5);
    card.innerHTML = "";
    card.appendChild(el("<h3>" + s.def.title + "</h3>"));
    card.appendChild(el('<p><strong>Score: ' + s.score + " / " + s.qs.length + "</strong>" + (timedOut ? " — time ran out!" : " — finished!") + " +5 XP</p>"));
    card.appendChild(el('<p class="muted">' + (s.score === 5 ? "Perfect — you have this down." : s.score >= 3 ? "Solid. Play again for fresh numbers." : "Keep practising — the explanations above each question are the fastest way to improve.") + "</p>"));
    card.appendChild(btn("💾 Save result to Notebook", function () {
      L.saveNote(s.def.title + " — Quick Drill", "Score: " + s.score + " / " + s.qs.length + (timedOut ? " (time ran out)" : ""));
    }, "primary"));
    card.appendChild(btn("↻ Play again", function () { renderDrills(); }));
  }

  function render() {
    renderChallenge();
    renderConcept();
    renderDrills();
  }

  window.LaboraDaily = {
    render: render,
    _debug: function () { return debug; }
  };
})();
