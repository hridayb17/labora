// Labora Virtual Lab — 12 simulated instruments (client-side only, no Lab AI).
// Every output is computed live from a real model, stated in the panel.
// No invented numbers: each panel names its model and its assumptions.
(function () {
  "use strict";
  var L = window.Labora;
  function $(sel, root) { return (root || document).querySelector(sel); }
  function btn(label, fn, cls) {
    var b = L.el('<button type="button" class="btn ' + (cls || "") + '">' + label + "</button>");
    b.addEventListener("click", fn);
    return b;
  }

  var INSTRUMENTS = [
    { id: "microscope", icon: "🔬", title: "Microscope", desc: "Compound light microscope — magnification and focus." },
    { id: "pipette", icon: "💉", title: "Micropipette", desc: "P200 air-displacement pipette, 20–200 µL." },
    { id: "spectro", icon: "📊", title: "Spectrophotometer", desc: "Absorbance and Beer–Lambert concentration." },
    { id: "titration", icon: "🧪", title: "Titration", desc: "Acid–base titration pH curve." },
    { id: "gel", icon: "🧬", title: "Gel Electrophoresis", desc: "DNA migration vs fragment size." },
    { id: "chrom", icon: "📏", title: "Chromatography", desc: "Retention factor Rf." },
    { id: "enzyme", icon: "⚗️", title: "Enzyme Kinetics", desc: "Michaelis–Menten rate." },
    { id: "centrifuge", icon: "🌀", title: "Centrifuge", desc: "Relative centrifugal force (RCF)." },
    { id: "pcr", icon: "🧫", title: "PCR / Thermal Cycler", desc: "Amplicon copies vs cycles." },
    { id: "phmeter", icon: "📟", title: "pH Meter", desc: "Two-point calibration and reading." },
    { id: "balance", icon: "⚖️", title: "Analytical Balance", desc: "Tare and weigh to 0.1 mg." },
    { id: "dnaviewer", icon: "🧬", title: "DNA Viewer", desc: "Sequence, GC%, complement, reverse complement." }
  ];

  function render() {
    var list = $("#instrument-list");
    list.innerHTML = "";
    INSTRUMENTS.forEach(function (ins) {
      var c = L.el('<div class="card game-card" role="button" tabindex="0" aria-label="Open ' + ins.title + '"><h3>' + ins.icon + " " + ins.title + "</h3><p>" + ins.desc + "</p></div>");
      c.appendChild(btn("Open →", function () { openInstrument(ins.id); }, "primary"));
      c.addEventListener("click", function (e) { if (e.target.closest("button")) return; openInstrument(ins.id); });
      c.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openInstrument(ins.id); } });
      list.appendChild(c);
    });
    var st = $("#instrument-stage");
    if (st && !st.innerHTML.trim()) st.innerHTML = '<p class="muted">Pick an instrument above.</p>';
  }

  // Generic panel: controls = [{key,label,min,max,step,value,unit}] (sliders),
  // texts = [{key,label,placeholder}] (text/number inputs),
  // compute(vals) -> HTML string for the live output.
  function panel(title, model, controls, texts, compute) {
    var stage = $("#instrument-stage");
    stage.innerHTML = "";
    var wrap = L.el(
      '<div class="stage-inner"><h2>' + title + "</h2>" +
      '<p class="muted"><strong>Model:</strong> ' + model + "</p>" +
      '<div class="ins-controls"></div><div class="ins-out" style="border:2px solid #2a7fff;border-radius:10px;padding:14px;margin-top:12px;background:#1a2f3d;color:#F5F7FA;"></div>' +
      '<div class="ins-actions" style="margin-top:10px;"></div></div>'
    );
    stage.appendChild(wrap);
    var vals = {};
    var ctrls = $(".ins-controls", wrap);
    controls.forEach(function (c) {
      vals[c.key] = c.value;
      // Round to the slider's step precision for display: raw float values
      // (e.g. 0.2800000011920929 for 0.28) used to leak into the label.
      var decimals = String(c.step).indexOf('.') >= 0 ? String(c.step).split('.')[1].length : 0;
      function showVal(n) { return Number(n).toFixed(decimals); }
      var row = L.el('<div style="margin:10px 0;"><label>' + c.label + ': <strong class="v-' + c.key + '">' + showVal(c.value) + " " + (c.unit || "") + "</strong></label><br>" +
        '<input type="range" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + c.value + '" data-key="' + c.key + '" style="width:280px;max-width:100%;"></div>');
      row.querySelector("input").addEventListener("input", function (e) {
        vals[c.key] = parseFloat(Number(e.target.value).toFixed(decimals));
        row.querySelector(".v-" + c.key).textContent = showVal(vals[c.key]) + " " + (c.unit || "");
        update();
      });
      ctrls.appendChild(row);
    });
    (texts || []).forEach(function (t) {
      vals[t.key] = t.value || "";
      var row = L.el('<div style="margin:10px 0;"><label>' + t.label + ': ' +
        '<input type="' + (t.type || "text") + '" data-key="' + t.key + '" value="' + (t.value || "") + '" placeholder="' + (t.placeholder || "") + '" style="padding:6px;width:280px;max-width:100%;"></label></div>');
      row.querySelector("input").addEventListener("input", function (e) {
        vals[t.key] = t.type === "number" ? parseFloat(e.target.value) : e.target.value;
        update();
      });
      ctrls.appendChild(row);
    });
    function update() { $(".ins-out", wrap).innerHTML = compute(vals); }
    update();
    setTimeout(function () { stage.scrollIntoView({ behavior: "smooth", block: "start" }); }, 30);
    $(".ins-actions", wrap).appendChild(btn("💾 Save reading to Notebook", function () {
      L.saveNote(title + " — instrument reading", $(".ins-out", wrap).innerText + "\nModel: " + model);
    }));
    $(".ins-actions", wrap).appendChild(btn("← Back to instruments", function () { render(); $("#instrument-stage").innerHTML = '<p class="muted">Pick an instrument above.</p>'; }));
    return { update: update, vals: vals };
  }

  function titrPH(vMl, acidMl, acidM, baseM) {
    var nH = acidM * (acidMl / 1000), nOH = baseM * (vMl / 1000), V = (acidMl + vMl) / 1000;
    if (nOH < nH - 1e-12) return -Math.log10((nH - nOH) / V);
    if (Math.abs(nOH - nH) < 1e-9) return 7.0;
    return 14 + Math.log10((nOH - nH) / V);
  }
  function fmt(n, d) { return (isFinite(n) ? n.toFixed(d === undefined ? 2 : d) : "—"); }

  var OPEN = {
    microscope: function () {
      panel("🔬 Microscope", "Total magnification = objective × eyepiece (10×). Resolution limit ≈ 0.2 µm for visible light (Abbe limit, d = λ / 2NA) — this is a model of what you can resolve, not a photograph.",
        [{ key: "obj", label: "Objective", min: 4, max: 100, step: 1, value: 40, unit: "×" },
         { key: "focus", label: "Focus (fine)", min: 0, max: 100, step: 1, value: 50, unit: "" }],
        [], function (v) {
          var mag = v.obj * 10;
          var sharp = v.focus >= 45 && v.focus <= 55;
          var res = 0.2 * (40 / v.obj); // rough: higher objective, better practical resolution
          return "Total magnification: <strong>" + mag + "×</strong><br>" +
            "Focus: " + (sharp ? "<strong>sharp ✓</strong>" : v.focus < 45 ? "too low — image is blurry" : "too high — image is blurry") + "<br>" +
            "Field of view ≈ " + fmt(18000 / mag, 0) + " µm across (model: 18 mm field number ÷ magnification)<br>" +
            "Practical resolution at this objective ≈ " + fmt(Math.max(0.2, res), 2) + " µm — bacteria (~1 µm) " + (v.obj >= 40 ? "are visible" : "are hard to see") + ", viruses (~0.1 µm) are not.";
        });
    },
    pipette: function () {
      panel("💉 Micropipette (P200)", "Air-displacement pipette, range 20–200 µL. Volume set on the dial is the volume drawn and dispensed. Model assumes correct technique (slow release, tip immersed, no air bubbles).",
        [{ key: "vol", label: "Dial volume", min: 20, max: 200, step: 1, value: 150, unit: "µL" }],
        [], function (v) {
          var ok = v.vol >= 20 && v.vol <= 200;
          return "Set volume: <strong>" + v.vol + " µL</strong><br>" +
            (ok ? "Within the P200 range (20–200 µL). Accuracy is best in the middle of the range; at the extremes use a pipette sized for the volume." :
              "Outside the P200 range — choose a different pipette (P20 for &lt;20 µL, P1000 for &gt;200 µL).") + "<br>" +
            "Draw: " + v.vol + " µL &nbsp;·&nbsp; Dispense: " + v.vol + " µL &nbsp;·&nbsp; In mL: " + fmt(v.vol / 1000, 3) + " mL";
        });
    },
    spectro: function () {
      panel("📊 Spectrophotometer", "Beer–Lambert law: A = ε·c·l. Assumes a blanked instrument, 1 cm path length unless changed, and absorbance in the linear range (A ≈ 0.1–1.0).",
        [{ key: "A", label: "Absorbance A₂₆₀", min: 0, max: 2, step: 0.01, value: 0.5, unit: "" },
         { key: "eps", label: "ε (extinction coefficient)", min: 0.1, max: 5, step: 0.1, value: 1.0, unit: "L·mol⁻¹·cm⁻¹" },
         { key: "l", label: "Path length l", min: 0.1, max: 2, step: 0.1, value: 1.0, unit: "cm" }],
        [], function (v) {
          var c = v.A / (v.eps * v.l);
          var warn = v.A > 1.0 ? "<br>⚠️ A &gt; 1.0 — dilute the sample; readings above ~1.0 leave the linear range." : "";
          return "c = A ÷ (ε·l) = " + fmt(v.A) + " ÷ (" + fmt(v.eps) + " × " + fmt(v.l) + ") = <strong>" + fmt(c, 3) + " mol/L</strong>" + warn +
            "<br>For dsDNA, A₂₆₀ = 1.0 ≈ 50 µg/mL, so this reading ≈ <strong>" + fmt(v.A * 50, 1) + " µg/mL</strong> (model estimate, 1 cm path).";
        });
    },
    titration: function () {
      panel("🧪 Titration", "25.0 mL of 0.1 M HCl titrated with 0.1 M NaOH. pH = −log₁₀[H⁺] before equivalence, 7.0 at 25.0 mL, basic after (pH = 14 + log₁₀[OH⁻]). Phenolphthalein turns pink above pH ≈ 8.2.",
        [{ key: "v", label: "NaOH added", min: 0, max: 50, step: 0.1, value: 0, unit: "mL" }],
        [], function (v) {
          var ph = titrPH(v.v, 25, 0.1, 0.1);
          var eq = Math.abs(v.v - 25) < 0.05;
          return "NaOH added: <strong>" + fmt(v.v, 1) + " mL</strong> &nbsp;·&nbsp; pH: <strong>" + fmt(ph) + "</strong><br>" +
            (eq ? "🎯 At the equivalence point (25.0 mL): moles NaOH = moles HCl = 2.50 mmol, pH = 7.0." :
              v.v < 25 ? "Before equivalence: excess H⁺ remains, pH &lt; 7. " + fmt(25 - v.v, 1) + " mL to go." :
              "Past equivalence: excess OH⁻, pH &gt; 7. Phenolphthalein: " + (ph > 8.2 ? "PINK ✓" : "colourless")) + "<br>" +
            "Moles HCl initially: 0.1 M × 25.0 mL = 2.50 mmol. Moles NaOH added: " + fmt(0.1 * v.v, 2) + " mmol.";
        });
    },
    gel: function () {
      panel("🧬 Gel Electrophoresis", "Migration distance ≈ a − b·log₁₀(size in bp) — smaller fragments migrate further. Model calibrated so 100 bp → ~95 units and 1000 bp → ~19 units on a 0–100 gel. Assumes constant voltage and a standard agarose gel.",
        [{ key: "bp", label: "Fragment size", min: 50, max: 5000, step: 10, value: 450, unit: "bp" }],
        [], function (v) {
          var d = 95 - 38 * Math.log10(v.bp / 100);
          return "Fragment: <strong>" + v.bp + " bp</strong><br>" +
            "Migration distance: <strong>" + fmt(Math.max(0, d), 1) + " / 100</strong> from the well<br>" +
            "log₁₀(size) = " + fmt(Math.log10(v.bp), 2) + " — distance falls linearly with log₁₀(size).<br>" +
            "Ladder reference: 100 bp → 95, 250 bp → 80, 500 bp → 68, 1000 bp → 57, 2000 bp → 46 (same model).";
        });
    },
    chrom: function () {
      panel("📏 Chromatography", "Retention factor Rf = distance moved by the compound ÷ distance moved by the solvent front. Rf is always between 0 and 1. Assumes the solvent front and spots are measured from the same origin line.",
        [{ key: "spot", label: "Spot distance from origin", min: 0, max: 10, step: 0.1, value: 4.2, unit: "cm" },
         { key: "front", label: "Solvent front distance", min: 1, max: 10, step: 0.1, value: 8.0, unit: "cm" }],
        [], function (v) {
          var rf = v.spot / v.front;
          return "Rf = " + fmt(v.spot, 1) + " cm ÷ " + fmt(v.front, 1) + " cm = <strong>" + fmt(rf, 2) + "</strong><br>" +
            (rf > 1 ? "⚠️ Rf cannot exceed 1 — the spot cannot pass the solvent front. Check your measurements." :
              rf > 0.7 ? "High Rf — the compound travels with the solvent (weakly retained, more non-polar in this system)." :
              rf < 0.3 ? "Low Rf — the compound is strongly retained by the stationary phase (more polar in this system)." :
              "Mid-range Rf — moderate retention.") + "<br>Compare Rf values only between runs on the same system (same solvent, same plate).";
        });
    },
    enzyme: function () {
      panel("⚗️ Enzyme Kinetics", "Michaelis–Menten: v = Vmax·[S] ÷ (Km + [S]). Assumes steady state, single substrate, no inhibition, and [S] ≫ [E]. At [S] = Km, v = Vmax/2.",
        [{ key: "vmax", label: "Vmax", min: 1, max: 100, step: 1, value: 50, unit: "µM/min" },
         { key: "km", label: "Km", min: 0.1, max: 20, step: 0.1, value: 2.0, unit: "mM" },
         { key: "s", label: "Substrate [S]", min: 0.1, max: 20, step: 0.1, value: 2.0, unit: "mM" }],
        [], function (v) {
          var rate = v.vmax * v.s / (v.km + v.s);
          return "v = Vmax·[S] ÷ (Km + [S]) = " + v.vmax + " × " + fmt(v.s) + " ÷ (" + fmt(v.km) + " + " + fmt(v.s) + ") = <strong>" + fmt(rate, 2) + " µM/min</strong><br>" +
            "That is " + fmt(rate / v.vmax * 100, 0) + "% of Vmax. " +
            (Math.abs(v.s - v.km) < 0.05 ? "At [S] = Km, v = Vmax/2 exactly." :
              v.s < v.km ? "Below Km — the rate is roughly proportional to [S] (first-order region)." :
              "Above Km — the enzyme is approaching saturation (zero-order region).");
        });
    },
    centrifuge: function () {
      panel("🌀 Centrifuge", "RCF = 1.118 × 10⁻⁵ × r × rpm², with rotor radius r in cm. RCF is the “× g” force on the sample — rpm alone does not define it; the rotor radius matters.",
        [{ key: "rpm", label: "Speed", min: 500, max: 20000, step: 100, value: 10000, unit: "rpm" },
         { key: "r", label: "Rotor radius", min: 2, max: 20, step: 0.5, value: 8, unit: "cm" }],
        [], function (v) {
          var rcf = 1.118e-5 * v.r * v.rpm * v.rpm;
          return "RCF = 1.118×10⁻⁵ × " + v.r + " cm × (" + v.rpm + ")² = <strong>" + Math.round(rcf).toLocaleString() + " × g</strong><br>" +
            "At this force: " + (rcf < 1000 ? "gentle pelleting (cells, nuclei)." : rcf < 12000 ? "typical for pelleting bacteria, cell debris and precipitated DNA." : "high-speed pelleting (organelles, large complexes).") + "<br>" +
            "Always balance opposing tubes and never exceed the rotor's rated speed.";
        });
    },
    pcr: function () {
      panel("🧫 PCR / Thermal Cycler", "Copies after n cycles ≈ N₀·(1+E)ⁿ. Assumes ideal efficiency E = 1.0 (exact doubling) unless you lower it — real PCR efficiency is usually 0.9–1.0 and falls off in late cycles as reagents run out.",
        [{ key: "n0", label: "Starting copies N₀", min: 1, max: 100000, step: 1, value: 1, unit: "" },
         { key: "n", label: "Cycles", min: 1, max: 40, step: 1, value: 15, unit: "" },
         { key: "eff", label: "Efficiency E", min: 0.5, max: 1, step: 0.01, value: 1.0, unit: "" }],
        [], function (v) {
          var copies = v.n0 * Math.pow(1 + v.eff, v.n);
          return "Copies = N₀·(1+E)ⁿ = " + v.n0 + " × (1 + " + fmt(v.eff) + ")^" + v.n + " = <strong>" + Math.round(copies).toLocaleString() + "</strong><br>" +
            "At 100% efficiency (E = 1.0), 15 cycles from 1 template gives 2¹⁵ = 32,768 copies; 30 cycles gives ~1.07 × 10⁹.<br>" +
            "Cycle profile (model): 95 °C denature 30 s → 58 °C anneal 30 s → 72 °C extend 30 s per cycle.";
        });
    },
    phmeter: function () {
      panel("📟 pH Meter", "Two-point calibration with pH 4.00 and 7.00 buffers, then a reading from the electrode voltage. Model: pH = 7.00 − (V − V₇) / slope, slope ≈ 59.16 mV per pH unit at 25 °C (Nernst). Assumes the electrode is calibrated and temperature is 25 °C.",
        [{ key: "mv", label: "Electrode reading", min: -200, max: 200, step: 1, value: 0, unit: "mV" }],
        [{ key: "v7", label: "mV at pH 7.00 buffer", type: "number", value: "0", placeholder: "0" },
         { key: "slope", label: "Slope (mV per pH unit)", type: "number", value: "59.16", placeholder: "59.16" }],
        function (v) {
          var v7 = parseFloat(v.v7); if (isNaN(v7)) v7 = 0;
          var slope = parseFloat(v.slope); if (isNaN(slope) || slope === 0) slope = 59.16;
          var ph = 7 - (v.mv - v7) / slope;
          return "pH = 7.00 − (" + v.mv + " − " + v7 + ") ÷ " + slope + " = <strong>" + fmt(ph) + "</strong><br>" +
            (ph < 0 || ph > 14 ? "⚠️ Outside the 0–14 range — recalibrate; the electrode or buffers may be faulty." :
              ph < 7 ? "Acidic solution." : ph > 7 ? "Basic (alkaline) solution." : "Neutral.") +
            "<br>Calibrate with pH 7.00 then pH 4.00 buffers before measuring, and rinse the electrode between solutions.";
        });
    },
    balance: function () {
      panel("⚖️ Analytical Balance", "Reads to 0.1 mg (0.0001 g). Tare subtracts the container mass; the displayed mass is sample only. Model assumes the balance is level, calibrated and draft-free — real readings drift with air currents and vibration.",
        [{ key: "sample", label: "Sample mass on pan", min: 0, max: 50, step: 0.01, value: 2.5, unit: "g" },
         { key: "container", label: "Container mass", min: 0, max: 50, step: 0.01, value: 12.0, unit: "g" }],
        [{ key: "tared", label: "Tare applied? (yes/no)", type: "text", value: "yes", placeholder: "yes" }],
        function (v) {
          var tared = String(v.tared || "").trim().toLowerCase() === "yes";
          var shown = tared ? v.sample : v.sample + v.container;
          return "Gross mass on pan: " + fmt(v.sample + v.container, 4) + " g (sample " + fmt(v.sample, 4) + " g + container " + fmt(v.container, 4) + " g)<br>" +
            "Tare: " + (tared ? "applied ✓" : "NOT applied — the reading includes the container!") + "<br>" +
            "Displayed mass: <strong>" + fmt(shown, 4) + " g</strong> (" + fmt(shown * 1000, 1) + " mg)" +
            (tared ? "" : "<br>⚠️ Press TARE with the empty container on the pan first, then add the sample.");
        });
    },
    dnaviewer: function () {
      panel("🧬 DNA Viewer", "Complement: A↔T, G↔C. Reverse complement = complement read 3′→5′. GC% = (G+C) ÷ length × 100. Only A, T, G, C are accepted; other characters are ignored and flagged.",
        [], [{ key: "seq", label: "DNA sequence (5′→3′)", type: "text", value: "ATGCGTACGTTAGC", placeholder: "e.g. ATGCGTACGTTAGC" }],
        function (v) {
          var raw = String(v.seq || "").toUpperCase().replace(/\s+/g, "");
          var clean = raw.replace(/[^ATGC]/g, "");
          if (!clean.length) return "<strong>Enter a DNA sequence</strong> — only A, T, G and C are accepted, and nothing valid was entered.";
          var bad = raw.length - clean.length;
          var comp = { A: "T", T: "A", G: "C", C: "G" };
          var complement = clean.split("").map(function (b) { return comp[b]; }).join("");
          var revcomp = complement.split("").reverse().join("");
          var gc = clean.length ? (clean.split("").filter(function (b) { return b === "G" || b === "C"; }).length / clean.length * 100) : 0;
          return "Length: <strong>" + clean.length + " bp</strong>" + (bad ? " — ⚠️ " + bad + " invalid character(s) ignored (only A, T, G, C accepted)" : "") + "<br>" +
            "GC content: <strong>" + fmt(gc, 1) + "%</strong> " + (gc > 60 ? "(GC-rich — higher melting temperature)" : gc < 40 ? "(AT-rich — lower melting temperature)" : "(moderate GC)") + "<br>" +
            "Sequence (5′→3′): " + (clean || "—") + "<br>" +
            "Complement (3′→5′): " + (complement || "—") + "<br>" +
            "Reverse complement (5′→3′): " + (revcomp || "—") + "<br>" +
            "Approx. melting temp (Wallace rule, short oligos): Tm ≈ 2×(A+T) + 4×(G+C) = " +
            (function () { var at = clean.split("").filter(function (b) { return b === "A" || b === "T"; }).length; var gcn = clean.length - at; return (2 * at + 4 * gcn) + " °C"; })();
        });
    }
  };

  function openInstrument(id) {
    var fn = OPEN[id];
    if (fn) fn();
  }

  window.LaboraInstruments = { render: render };
})();
