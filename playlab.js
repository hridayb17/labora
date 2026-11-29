// Labora Play Lab — 15 drag-and-drop bench games (client-side only, no Lab AI).
// Uses Labora.makeDraggable / Labora.dropZone (HTML5 drag) + Pointer Events
// touch drag + tap-to-place button fallbacks. Scoring 0-100, +15 XP on completion.
(function () {
  "use strict";
  var L = window.Labora;
  var selected = null; // tap-to-place: {data, el}
  var debugState = {}; // test hooks: live per-game state (true values, scores)
  // Interval registry: game timers (gel run clock, decolorizer, PCR cycles)
  // must die when the player leaves the game, or they keep ticking on a
  // detached stage — and the PCR one could even award XP after leaving.
  var activeTimers = [];
  function regTimer(id) { activeTimers.push(id); return id; }
  function clearTimers() { activeTimers.forEach(function (id) { clearInterval(id); }); activeTimers = []; }

  // ---------- shared helpers ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(html) { return L.el(html); }
  function btn(label, fn, cls) {
    var b = el('<button type="button" class="btn ' + (cls || "") + '">' + label + "</button>");
    b.addEventListener("click", fn);
    return b;
  }
  function note(text) { var p = el('<p class="muted">' + text + "</p>"); return p; }

  // Pointer Events touch drag: drag a floating clone; on release, drop onto
  // whatever dropzone is under the pointer (elementFromPoint).
  function enableTouchDrag(node, data) {
    var startX = 0, startY = 0, clone = null, dragging = false;
    node.addEventListener("pointerdown", function (e) {
      startX = e.clientX; startY = e.clientY; dragging = false;
    });
    node.addEventListener("pointermove", function (e) {
      if (startX === 0 && startY === 0) return;
      if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) < 8) return;
      if (!dragging) {
        dragging = true;
        document.body.classList.add("pl-dragging");
        clone = node.cloneNode(true);
        clone.style.cssText = "position:fixed;z-index:9999;pointer-events:none;opacity:0.85;transform:translate(-50%,-50%);margin:0;";
        document.body.appendChild(clone);
        node.style.opacity = "0.35";
      }
      clone.style.left = e.clientX + "px";
      clone.style.top = e.clientY + "px";
    });
    function end(e) {
      if (!dragging) { startX = 0; startY = 0; return; }
      var x = e.clientX, y = e.clientY;
      if (clone) clone.remove();
      document.body.classList.remove("pl-dragging");
      node.style.opacity = "";
      startX = 0; startY = 0; dragging = false;
      var t = document.elementFromPoint(x, y);
      var z = t && t.closest ? t.closest("[data-zone]") : null;
      if (z && z._handler) z._handler(data, z);
      else L.toast("Drop missed — release the item right on its target (it glows while you drag). Try again.");
    }
    node.addEventListener("pointerup", end);
    node.addEventListener("pointercancel", function () {
      if (clone) clone.remove(); document.body.classList.remove("pl-dragging"); node.style.opacity = ""; startX = 0; startY = 0; dragging = false;
    });
  }

  // Draggable bench item. Click/tap selects it for tap-to-place.
  function makeItem(label, data) {
    var d = el('<div class="draggable pl-item" role="button" tabindex="0" aria-label="' + label.replace(/"/g, "") + ' — drag me, or tap to select, then tap its target"><span class="pl-drag-handle" aria-hidden="true">⠿ drag</span><span class="pl-item-label">' + label + "</span></div>");
    L.makeDraggable(d, data);
    enableTouchDrag(d, data);
    d._onTap = function () {
      if (selected && selected.el) selected.el.style.outline = "";
      selected = { data: data, el: d };
      d.style.outline = "3px solid #2a7fff";
      L.toast("Selected " + label + " — now tap its target (or use the button).");
    };
    return d;
  }
  // Drop target. Clicking it drops the tap-selected item, if any.
  function makeZone(label, onDrop, hint) {
    var d = el('<div data-zone="1" class="dropzone pl-zone"><span class="pl-zone-label">' + label + "</span></div>");
    d._handler = onDrop;
    L.dropZone(d, function (data) { onDrop(data, d); });
    d.addEventListener("click", function () {
      if (selected) {
        var s = selected; selected = null;
        if (s.el) s.el.style.outline = "";
        onDrop(s.data, d);
      } else {
        L.toast("Tap an item first (e.g. the bottle), then tap this target — or drag the item here.");
      }
    });
    if (hint) d.title = hint;
    return d;
  }
  function highlight(node) {
    if (!node) return;
    node.style.boxShadow = "0 0 0 4px #ffd23f";
    setTimeout(function () { node.style.boxShadow = ""; }, 2500);
  }

  // ---------- shared models (same numbers as the instruments) ----------
  // Gel migration (0-100 scale): dist = 95 - 38*log10(bp/100).
  // 100 bp -> 95, 250 bp -> 80, 500 bp -> 68, 1000 bp -> 57, 2000 bp -> 46,
  // 3000 bp -> 39. The Gel game uses this same function.
  function gelMig(bp) { return Math.round(95 - 38 * Math.log10(bp / 100)); }
  // Micropipette ranges, as in the Micropipette instrument.
  var PIPETTE_RANGES = { P20: [2, 20], P200: [20, 200], P1000: [100, 1000] };
  function pipetteInRange(model, vol) {
    var r = PIPETTE_RANGES[model];
    return !!r && vol >= r[0] && vol <= r[1];
  }
  // Analytical balance: readability 0.0001 g, net = gross - tare.
  // (Same rounding as the Analytical Balance instrument.)
  function balanceNet(gross, tare) { return parseFloat((Math.round((gross - tare) / 0.0001) * 0.0001).toFixed(4)); }
  // pH electrode (25 C, as in the pH Meter instrument): offset +8 mV,
  // true slope 57.5 mV/pH, ideal Nernst slope 59.16 mV/pH.
  function phVoltage(ph) { return 8 - 57.5 * (ph - 7); }
  function phReadTwoPoint(buf1, buf2, sampleMv) { // buf: {ph, mv}
    var slope = -(buf2.mv - buf1.mv) / (buf2.ph - buf1.ph);
    var offset = buf1.mv + slope * (buf1.ph - 7);
    return 7 - (sampleMv - offset) / slope;
  }
  function phReadSingle(buf, sampleMv) { // one buffer only: slope assumed ideal
    var offset = buf.mv + 59.16 * (buf.ph - 7);
    return 7 - (sampleMv - offset) / 59.16;
  }
  // Scoring by relative error (0 = exact) and by absolute error.
  function scoreRelErr(relErr) {
    return relErr === 0 ? 100 : relErr <= 0.05 ? 90 : relErr <= 0.10 ? 75 : relErr <= 0.25 ? 50 : 25;
  }
  function scoreAbsErr(absErr, bands) { // bands: [[maxErr, score], ...] ascending
    for (var i = 0; i < bands.length; i++) if (absErr <= bands[i][0]) return bands[i][1];
    return bands[bands.length - 1][1];
  }

  // Shared multiple-choice panel for the quiz-style games: each option is
  // a draggable chip (makeItem) dropped on an answer zone; tapping a chip
  // then the zone works too, and every chip also has a "Choose" button.
  // onPick(opt, panel) decides what happens; panel.lock() disables the
  // options once the question is settled. A wrong answer in a retry game
  // simply does not lock, so the player can try again.
  function choicePanel(question, options, onPick) {
    var panel = el('<div class="pl-panel"><p>' + question + "</p></div>");
    var chipsRow = el('<div class="bench-items"></div>');
    var zone = makeZone("Answer — drop your choice here, or tap a choice then tap here", function (d) {
      if (panel._answered || !d || !d.opt) return;
      onPick(d.opt, panel);
    });
    options.forEach(function (opt) {
      chipsRow.appendChild(makeItem(opt.label, { kind: "choice", opt: opt }));
    });
    panel.appendChild(chipsRow);
    panel.appendChild(zone);
    var btnRow = el('<div class="row"></div>');
    var chooseBtns = [];
    options.forEach(function (opt) {
      var b = btn("Choose: " + opt.short, function () {
        if (panel._answered) return;
        onPick(opt, panel);
      });
      b.classList.add("pl-choose-btn");
      b.dataset.opt = opt.id;
      chooseBtns.push(b);
      btnRow.appendChild(b);
    });
    panel.appendChild(btnRow);
    var fb = el('<p class="pl-choice-fb" style="margin-top:8px"></p>');
    panel.appendChild(fb);
    panel._fb = fb;
    panel.lock = function () {
      panel._answered = true;
      chooseBtns.forEach(function (b) { b.disabled = true; });
      var chips = panel.querySelectorAll(".pl-item");
      for (var i = 0; i < chips.length; i++) { chips[i].style.opacity = "0.45"; chips[i].style.pointerEvents = "none"; }
    };
    panel.say = function (html) { fb.innerHTML = html; };
    return panel;
  }

  // Stage shell shared by every game.
  // Returns {stage, stepEl, hintEl, bench, controls, scoreEl}
  function shell(title, intro) {
    clearTimers(); // a previous game's timers stop here, not on a detached stage
    var stage = $("#game-stage");
    stage.innerHTML = "";
    var wrap = el(
      '<div class="stage-inner">' +
      "<h2>" + title + "</h2>" +
      '<p class="muted">' + intro + "</p>" +
      '<div class="pl-step"><strong>Current task: </strong><span class="pl-step-text"></span></div>' +
      '<div class="pl-hint muted" style="min-height:1.2em;"></div>' +
      '<div class="pl-bench"></div>' +
      '<div class="pl-controls" style="margin-top:10px;"></div>' +
      '<div class="pl-score" style="margin-top:10px;font-weight:700;"></div>' +
      '<div class="pl-result"></div>' +
      "</div>"
    );
    stage.appendChild(wrap);
    var api = {
      wrap: wrap,
      stepEl: $(".pl-step-text", wrap),
      hintEl: $(".pl-hint", wrap),
      bench: $(".pl-bench", wrap),
      controls: $(".pl-controls", wrap),
      scoreEl: $(".pl-score", wrap),
      resultEl: $(".pl-result", wrap),
      finished: false,
      setStep: function (t, h) { api.stepEl.textContent = t; api._hint = h || ""; if (L.state && L.state.mode === 'beginner' && h) { api.hintEl.textContent = "Hint: " + h; } },
      showHint: function () { api.hintEl.textContent = api._hint ? "Hint: " + api._hint : "No hint for this step."; },
      showMe: function (fn, msg) { if (fn) fn(); if (msg) { api.hintEl.textContent = "Show me: " + msg; L.toast(msg); } }
    };
    var hb = btn("💡 Hint", function () { api.showHint(); });
    var sb = btn("👀 Show me", function () { if (api._showMe) api._showMe(); });
    var bb = btn("← Back to games", function () { clearTimers(); render(); $("#game-stage").innerHTML = '<p class="muted">Pick a game above to play.</p>'; });
    api.controls.appendChild(hb); api.controls.appendChild(sb); api.controls.appendChild(bb);
    api._hintBtn = hb; api._showBtn = sb;
    return api;
  }
  function finish(api, gameTitle, score, summary) {
    if (api.finished) return;
    api.finished = true;
    score = Math.max(0, Math.min(100, Math.round(score)));
    api.scoreEl.textContent = "Score: " + score + " / 100";
    var res = el(
      '<div class="pl-result-box">' +
      "<h3>Finished — " + gameTitle + "</h3><p>" + summary + "</p>" +
      '<p><strong>Score: ' + score + " / 100</strong></p></div>"
    );
    var saveBtn = btn("💾 Save result to Notebook", function () {
      L.saveNote(gameTitle + " — Play Lab result", summary + "\nScore: " + score + " / 100");
    }, "primary");
    var againBtn = btn("↻ Play again", function () { openGame(api._gameId); });
    res.appendChild(saveBtn); res.appendChild(againBtn);
    api.resultEl.appendChild(res);
    L.addXP(15);
    L.toast("Game complete! +15 XP");
  }

  // ---------- game catalogue ----------
  var GAMES = [
    { id: "titration", icon: "🧪", title: "Titration", desc: "Titrate 0.1 M HCl with 0.1 M NaOH. Stop at the first permanent pale pink — the equivalence point is 25.0 mL." },
    { id: "pipette", icon: "💉", title: "Micropipette", desc: "Fit a tip, dial in exactly 150 µL, draw from Tube A and dispense into Tube B." },
    { id: "gel", icon: "🧬", title: "Gel Electrophoresis", desc: "Load three vials, run the gel, stop at the right time and size a band against the ladder." },
    { id: "spectro", icon: "🔬", title: "Spectrophotometer", desc: "Blank with water first, then read absorbance and work out concentration with Beer–Lambert." },
    { id: "gram", icon: "🦠", title: "Gram Staining", desc: "Stain a random unknown in the right order, time the decolorizer, and call it Gram-positive or Gram-negative." },
    { id: "pcr", icon: "🧫", title: "PCR Setup", desc: "Build the reaction against a live checklist, run 30 cycles and read the gel." },
    { id: "extraction", icon: "🧪", title: "DNA Extraction", desc: "Lyse, bind, wash and elute — then judge your yield and A260/A280 purity." },
    { id: "centrifuge", icon: "⚖️", title: "Centrifuge Balancing", desc: "Load six tubes into the rotor so opposite positions have equal mass — then spin without a wobble." },
    { id: "dilution", icon: "🧫", title: "Serial Dilution & Plating", desc: "Do a 10-fold serial dilution, plate the countable dilution, and calculate CFU/mL." },
    { id: "bradford", icon: "📊", title: "Bradford Standard Curve", desc: "Pipette BSA standards, add Bradford reagent, read A595 and find your unknown from the curve." },
    { id: "equip-id", icon: "🧰", title: "Equipment Identification", desc: "Five timed rounds: read the clue and name the instrument — descriptions first, then use-cases only.", isNew: true },
    { id: "measure", icon: "🎯", title: "Measurement Accuracy", desc: "Hit a target volume, mass and pH with the pipette, balance and pH meter — scored on how close you get.", isNew: true },
    { id: "micro-id", icon: "🔍", title: "Microscopy Identification", desc: "Identify four specimens from their labelled views and pick the objective that fits the field of view.", isNew: true },
    { id: "gel-puzzle", icon: "🧩", title: "Gel Interpretation Puzzle", desc: "A plasmid digest on a gel: find the uncut plasmid, size the fragments and judge whether the digest worked.", isNew: true },
    { id: "troubleshoot", icon: "🕵️", title: "Troubleshooting Mystery", desc: "Three failed experiments, three sets of clues — pick the most likely cause from the evidence.", isNew: true }
  ];

  function render() {
    var list = $("#game-list");
    list.innerHTML = "";
    GAMES.forEach(function (g) {
      var c = el(
        '<div class="card game-card' + (g.isNew ? " game-new" : "") + '" role="button" tabindex="0" aria-label="Play ' + g.title + '"><h3>' + g.icon + " " + g.title + "</h3><p>" + g.desc + "</p></div>"
      );
      c.appendChild(btn("▶ Play " + g.title, function () { openGame(g.id); }, "primary game-play-btn"));
      c.addEventListener("click", function (e) { if (e.target.closest("button")) return; openGame(g.id); });
      c.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openGame(g.id); } });
      list.appendChild(c);
    });
    var st = $("#game-stage");
    if (st && !st.innerHTML.trim()) st.innerHTML = '<p class="muted">Pick a game above to play.</p>';
  }

  function openGame(id) {
    selected = null;
    var fn = GAMES_IMPL[id];
    if (fn) fn();
    var stage = document.getElementById("game-stage");
    if (stage) setTimeout(function () { if (stage.scrollIntoView) { try { stage.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { /* jsdom / old browsers: scrolling is a nicety */ } } }, 30);
  }

  // ================= 1. TITRATION =================
  function titrPH(vMl) { // 25 mL of 0.1 M HCl + v mL of 0.1 M NaOH
    var nH = 0.1 * 0.025, nOH = 0.1 * (vMl / 1000), V = (25 + vMl) / 1000;
    if (nOH < nH - 1e-12) return -Math.log10((nH - nOH) / V);
    if (Math.abs(nOH - nH) < 1e-9) return 7.0;
    return 14 + Math.log10((nOH - nH) / V);
  }
  function gameTitration() {
    var api = shell("🧪 Titration", "25.0 mL of 0.1 M HCl + phenolphthalein in the flask. Add 0.1 M NaOH from the burette. Model: pH = −log₁₀[H⁺] before the equivalence point, 7.0 at 25.0 mL, basic after. Phenolphthalein turns pink above pH ≈ 8.2.");
    api._gameId = "titration";
    var s = { filled: false, flask: false, v: 0, swirled: false, pink: false };

    // --- Visual bench: burette + flask are the drop targets themselves ---
    var benchScene = el('<div class="bench-scene"></div>');
    var bottle = makeItem("🧴 NaOH bottle (0.1 M)", { kind: "naoh" });
    var flaskItem = makeItem("⚗️ HCl flask (25.0 mL, 0.1 M)", { kind: "flask" });
    var itemsRow = el('<div class="bench-items"></div>');
    itemsRow.appendChild(bottle); itemsRow.appendChild(flaskItem);

    var burette = makeZone("Burette — drop the NaOH bottle here to fill it", function (d) {
      if (d.kind !== "naoh") return L.toast("That is not the NaOH bottle — drag the NaOH bottle onto the burette.");
      if (s.filled) return L.toast("Burette is already full (50.0 mL).");
      s.filled = true;
      api.setStep("Drag the flask under the burette tip.", "The flask goes under the tip so drops land in the acid.");
      refresh();
    });
    burette.classList.add("bench-burette");
    burette.innerHTML = '<span class="pl-zone-label">🧴 Burette</span>' +
      '<div class="burette-tube"><div class="burette-liquid"></div><div class="burette-scale"></div></div>' +
      '<div class="burette-tip"></div><div class="burette-status">empty — drag the NaOH bottle here</div>';

    var flask = makeZone("Flask — drop the HCl flask here, under the burette tip", function (d) {
      if (d.kind !== "flask") return L.toast("That is not the HCl flask — drag the HCl flask under the burette tip.");
      if (s.flask) return L.toast("Flask is already in place.");
      s.flask = true;
      api.setStep("Add NaOH drop by drop. Watch the pH — swirl after each addition.", "Add a drop, then swirl. Near 25 mL, go drop by drop: the pH jumps fast there.");
      refresh();
    });
    flask.classList.add("bench-flask");
    flask.innerHTML = '<span class="pl-zone-label">⚗️ Flask</span>' +
      '<div class="flask-shape"><div class="flask-liquid"></div></div>' +
      '<div class="flask-status">not placed yet — drag the HCl flask here</div>';

    var readout = el('<div class="pl-readout"></div>');
    benchScene.appendChild(itemsRow);
    benchScene.appendChild(burette);
    benchScene.appendChild(flask);
    api.bench.appendChild(benchScene);
    api.bench.appendChild(readout);

    var dropBtn = btn("💧 Add one drop (0.05 mL)", function () { addNaOH(0.05); });
    var streamBtn = btn("🌊 Add a stream (0.5 mL)", function () { addNaOH(0.5); });
    var swirlBtn = btn("🌀 Swirl flask", function () {
      if (!s.flask) return L.toast("Place the flask first.");
      s.swirled = true;
      s.pink = titrPH(s.v) > 8.2;
      refresh();
      L.toast(s.pink ? "The solution stays pale pink after swirling." : "Colourless after swirling — keep adding NaOH.");
    });
    var stopBtn = btn("⏹ Stop titration", function () { stopTitration(); }, "primary");
    api.controls.appendChild(dropBtn); api.controls.appendChild(streamBtn);
    api.controls.appendChild(swirlBtn); api.controls.appendChild(stopBtn);
    api._showMe = function () {
      if (!s.filled) { highlight(bottle); api.hintEl.textContent = "Show me: drag the NaOH bottle onto the burette (or tap the bottle, then tap the burette)."; }
      else if (!s.flask) { highlight(flaskItem); api.hintEl.textContent = "Show me: drag the HCl flask under the burette tip."; }
      else { highlight(dropBtn); api.hintEl.textContent = "Show me: add NaOH a drop at a time, swirling after each addition. Stop at the first pink that survives swirling."; }
    };
    function addNaOH(dv) {
      if (!s.filled) return L.toast("Fill the burette first — drag the NaOH bottle onto it.");
      if (!s.flask) return L.toast("Place the flask under the tip first.");
      if (api.finished) return;
      s.v = Math.min(50, +(s.v + dv).toFixed(2));
      s.swirled = false; s.pink = false;
      if (s.v >= 50) L.toast("Burette is empty — you have added all 50.0 mL.");
      refresh();
    }
    function refresh() {
      var ph = titrPH(s.v);
      readout.innerHTML = 'NaOH added: <strong>' + s.v.toFixed(2) + ' mL</strong> &nbsp;·&nbsp; pH: <strong>' + ph.toFixed(2) + '</strong> &nbsp;·&nbsp; Burette remaining: ' + (50 - s.v).toFixed(2) + ' mL';
      var liquid = burette.querySelector(".burette-liquid");
      if (liquid) liquid.style.height = (s.filled ? ((50 - s.v) / 50 * 100) : 0) + "%";
      var bStatus = burette.querySelector(".burette-status");
      if (bStatus) bStatus.textContent = s.filled ? ("Filled — 50.0 mL NaOH (0.1 M), " + (50 - s.v).toFixed(2) + " mL left") : "empty — drag the NaOH bottle here";
      var flaskLiquid = flask.querySelector(".flask-liquid");
      var fStatus = flask.querySelector(".flask-status");
      if (flaskLiquid) {
        // The flask liquid is colourless until the solution is actually mixed:
        // NaOH landing in one spot makes only a local pink that vanishes on
        // swirling, so before swirling we never show pink — only after a swirl
        // at pH > 8.2 does the permanent pale pink appear.
        flaskLiquid.style.background = (!s.flask ? "transparent" : (s.swirled && s.pink ? "#ff9ecf" : "#dfe9f5"));
        flaskLiquid.style.opacity = !s.flask ? "0" : "1";
      }
      if (fStatus) fStatus.textContent = !s.flask ? "not placed yet — drag the HCl flask here" :
        ("25.0 mL HCl + " + s.v.toFixed(2) + " mL NaOH — pH " + ph.toFixed(2) +
          (s.swirled ? (s.pink ? " — pale pink, permanent after swirling ✓" : " — colourless after swirling") : " — swirl to mix and see the true colour"));
      if (!s.filled) api.setStep("Fill the burette: drag the NaOH bottle onto the burette.", "The burette holds 50.0 mL of 0.1 M NaOH.");
      else if (!s.flask) api.setStep("Drag the flask under the burette tip.", "The flask goes under the tip so drops land in the acid.");
      else api.setStep("Add NaOH, swirl, and stop at the first permanent pale pink.", "Near 25.0 mL the pH jumps — go drop by drop.");
    }
    function stopTitration() {
      if (!s.filled || !s.flask) return L.toast("Set up first: fill the burette and place the flask.");
      var err = Math.abs(s.v - 25.0);
      var score;
      if (err <= 0.1) score = 100;
      else if (err <= 0.5) score = 90;
      else if (err <= 1.0) score = 80;
      else if (err <= 2.0) score = 60;
      else if (err <= 5.0) score = 40;
      else score = 20;
      if (!s.pink && s.v < 25.0) score = Math.min(score, 50);
      var summary = "You stopped at " + s.v.toFixed(2) + " mL NaOH (pH " + titrPH(s.v).toFixed(2) + "). " +
        "The equivalence point is 25.0 mL, where moles of NaOH equal moles of HCl (0.1 M × 25.0 mL = 2.50 mmol each) and pH = 7.0. " +
        (err <= 0.5 && s.v <= 25.0 ? "Stopped right at the equivalence point — the solution is still colourless at pH 7.0; the first permanent pale pink appears with the next drop past 25.0 mL." :
          err <= 0.5 ? "Excellent endpoint control — the first permanent pale pink appeared just past the equivalence point." :
          err <= 2.0 ? "Close, but you overshot/undershot the endpoint — near 25 mL, add one drop at a time and swirl." :
            "Well past/short of the endpoint — the pH changes very steeply near 25.0 mL, so single drops matter there.");
      finish(api, "Titration", score, summary);
    }
    api.setStep("Fill the burette: drag the NaOH bottle onto the burette.", "The burette holds 50.0 mL of 0.1 M NaOH.");
    refresh();
  }

  function gamePipette() {
    var api = shell("💉 Micropipette", "Pipette a sample from Tube A into Tube B. The target volume is 150 µL. Model: a P200 micropipette, range 20–200 µL; the dial sets the volume you actually draw.");
    api._gameId = "pipette";
    var s = { tip: false, vol: 100, drawn: false, done: false };
    function zoneStatus(zone, text) { var st = zone.querySelector(".zone-status"); if (st) st.textContent = text; }
    // --- Visual bench: pipette shape + two tubes ---
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    var tipBox = makeItem("📦 Tip box (sterile tips)", { kind: "tip" });
    var pipetteItem = makeItem("🔬 Pipette (P200)", { kind: "pipette" });
    itemsRow.appendChild(tipBox); itemsRow.appendChild(pipetteItem);
    benchScene.appendChild(itemsRow);
    var pipette = makeZone("Pipette — drop a tip box item here to fit a tip", function (d) {
      if (d.kind !== "tip") return L.toast("That is not a pipette tip — drag the tip box onto the pipette.");
      if (s.tip) return L.toast("A tip is already fitted.");
      s.tip = true;
      pipette.querySelector(".pipette-shape").classList.add("tip-on");
      zoneStatus(pipette, "Tip fitted ✓ — set the dial to 150 µL, then draw from Tube A.");
      api.setStep("Set the volume dial to exactly 150 µL, then draw from Tube A.", "Use the slider or the −/+ buttons. The target is 150 µL.");
      refresh();
    });
    pipette.classList.add("bench-pipette");
    pipette.innerHTML = '<span class="pl-zone-label">🔬 Pipette (P200)</span>' +
      '<div class="pipette-shape"><div class="pipette-window">100 µL</div><div class="pipette-body"></div><div class="pipette-tip"></div></div>' +
      '<div class="zone-status">No tip — drag the tip box here to fit one.</div>';
    var tubeA = makeZone("Tube A — drag the pipette here to draw", function (d) {
      if (d.kind !== "pipette") return L.toast("Drag the pipette (with its tip) to Tube A.");
      if (!s.tip) return L.toast("Fit a tip first — never pipette without one.");
      if (s.drawn) return L.toast("You already drew a sample.");
      s.drawn = true;
      tubeA.querySelector(".tube-liquid").style.height = "20%";
      zoneStatus(tubeA, "Sample drawn (" + s.vol + " µL) — now dispense into Tube B.");
      api.setStep("Dispense into Tube B.", "Press the plunger — or drag the pipette to Tube B.");
      refresh();
    });
    tubeA.classList.add("bench-tube");
    tubeA.innerHTML = '<span class="pl-zone-label">🧪 Tube A (sample)</span>' +
      '<div class="tube-shape"><div class="tube-liquid"></div></div>' +
      '<div class="zone-status">Sample — drag the pipette here to draw.</div>';
    var tubeB = makeZone("Tube B — drag the pipette here to dispense", function (d) {
      if (d.kind !== "pipette") return L.toast("Drag the pipette to Tube B.");
      if (!s.drawn) return L.toast("Draw from Tube A first.");
      tubeB.querySelector(".tube-liquid").style.height = "55%";
      zoneStatus(tubeB, "Received " + s.vol + " µL ✓ — same blue sample as Tube A.");
      finishPipette();
    });
    tubeB.classList.add("bench-tube");
    tubeB.innerHTML = '<span class="pl-zone-label">🧪 Tube B (empty)</span>' +
      '<div class="tube-shape tube-b"><div class="tube-liquid"></div></div>' +
      '<div class="zone-status">Empty — drag the pipette here to dispense.</div>';
    benchScene.appendChild(pipette); benchScene.appendChild(tubeA); benchScene.appendChild(tubeB);
    var dial = el('<div class="pl-readout" style="grid-column:1 / -1;"><label>Volume dial: <strong class="vol-val">100 µL</strong></label><br>' +
      '<input type="range" min="20" max="200" step="1" value="100" class="vol-slider" style="width:260px;max-width:100%;"> ' +
      '<button type="button" class="btn vol-minus">−10</button> <button type="button" class="btn vol-plus">+10</button></div>');
    benchScene.appendChild(dial);
    api.bench.appendChild(benchScene);
    var fitBtn = btn("Fit a tip (button)", function () { pipette._handler({ kind: "tip" }, pipette); });
    var drawBtn = btn("Draw from Tube A (button)", function () { tubeA._handler({ kind: "pipette" }, tubeA); });
    var dispBtn = btn("Dispense into Tube B (button)", function () { tubeB._handler({ kind: "pipette" }, tubeB); });
    api.controls.appendChild(fitBtn); api.controls.appendChild(drawBtn); api.controls.appendChild(dispBtn);
    $(".vol-slider", dial).addEventListener("input", function (e) { s.vol = +e.target.value; refresh(); });
    $(".vol-minus", dial).addEventListener("click", function () { s.vol = Math.max(20, s.vol - 10); $(".vol-slider", dial).value = s.vol; refresh(); });
    $(".vol-plus", dial).addEventListener("click", function () { s.vol = Math.min(200, s.vol + 10); $(".vol-slider", dial).value = s.vol; refresh(); });
    api._showMe = function () {
      if (!s.tip) { highlight(tipBox); api.hintEl.textContent = "Show me: drag the tip box onto the pipette — or press “Fit a tip”. Always fit a tip first."; }
      else if (!s.drawn) { highlight(dial); api.hintEl.textContent = "Show me: set the dial to 150 µL, then drag the pipette to Tube A."; }
      else { highlight(tubeB); api.hintEl.textContent = "Show me: drag the pipette to Tube B to dispense."; }
    };
    function refresh() {
      $(".vol-val", dial).textContent = s.vol + " µL";
      var win = pipette.querySelector(".pipette-window");
      if (win) win.textContent = s.vol + " µL";
      if (s.tip) zoneStatus(pipette, "Tip fitted ✓ — volume " + s.vol + " µL" + (s.drawn ? " — sample drawn (" + s.vol + " µL)" : ""));
    }
    function finishPipette() {
      var err = Math.abs(s.vol - 150), score;
      if (err === 0) score = 100;
      else if (err <= 5) score = 90;
      else if (err <= 20) score = 70;
      else if (err <= 50) score = 50;
      else score = 30;
      finish(api, "Micropipette", score,
        "You transferred " + s.vol + " µL from Tube A to Tube B; the target was 150 µL. " +
        (err === 0 ? "Exactly on target — the dial was set correctly before drawing." :
          "Off by " + err + " µL — always check the dial reading against the protocol volume before you draw, and use a P200 (20–200 µL) for a 150 µL transfer."));
    }
    api.setStep("Fit a tip: drag the tip box onto the pipette.", "Never pipette without a tip — it contaminates the pipette and the sample.");
    refresh();
  }

  function gameGel() {
    var api = shell("🧬 Gel Electrophoresis", "Load the ladder and two samples, run the gel, stop at the right time and size the unknown band. Model: migration distance ≈ a − b·log₁₀(size in bp) — smaller fragments run further.");
    api._gameId = "gel";
    var s = { loaded: {}, plugged: false, running: false, t: 0, stopped: false, bandAt: 0 };
    var LADDER = [100, 250, 500, 1000];
    // migration (0-100 scale) — see the shared gelMig above.
    function mig(bp) { return gelMig(bp); }
    function zoneStatus(zone, text) { var st = zone.querySelector(".zone-status"); if (st) st.textContent = text; }
    // --- Visual bench: gel box with wells on top and lanes running down ---
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    var vials = [
      { kind: "ladder", label: "🧪 DNA ladder (100–1000 bp)" },
      { kind: "sample", label: "🧪 Sample X (unknown size)" },
      { kind: "control", label: "🧪 Control (700 bp)" }
    ];
    vials.forEach(function (v, i) {
      var item = makeItem(v.label, { kind: v.kind, well: i });
      item._well = i;
      itemsRow.appendChild(item);
    });
    benchScene.appendChild(itemsRow);
    var gelBox = el('<div class="gel-box" style="grid-column:1 / -1;"></div>');
    var wellsRow = el('<div class="gel-wells"></div>');
    var lanesRow = el('<div class="gel-lanes"></div>');
    var gelStatus = el('<div class="gel-status">Load the three vials into the wells.</div>');
    var wells = {};
    var lanes = {};
    ["Well 1", "Well 2", "Well 3"].forEach(function (w, i) {
      var z = makeZone(w + " — drop a vial here", function (d) {
        if (s.loaded[i]) return L.toast(w + " is already loaded.");
        s.loaded[i] = d.kind;
        zoneStatus(z, "Loaded: " + d.kind);
        checkLoaded();
      });
      z.classList.add("bench-well");
      z.innerHTML = '<span class="pl-zone-label">🕳️ ' + w + '</span><div class="well-hole"></div><div class="zone-status">Empty — drop a vial here.</div>';
      wells[i] = z;
      wellsRow.appendChild(z);
      var lane = el('<div class="gel-lane" data-lane="' + i + '"></div>');
      lanes[i] = lane;
      lanesRow.appendChild(lane);
    });
    gelBox.appendChild(wellsRow);
    gelBox.appendChild(lanesRow);
    gelBox.appendChild(gelStatus);
    benchScene.appendChild(gelBox);
    api.bench.appendChild(benchScene);
    var plugBtn = btn("🔌 Plug in power", function () {
      if (Object.keys(s.loaded).length < 3) return L.toast("Load all three wells first.");
      if (s.plugged) return L.toast("Power is already connected.");
      s.plugged = true; L.toast("Power connected — 100 V across the gel.");
      api.setStep("Press Run, watch the bands migrate, and stop when the ladder is well separated.", "DNA is negatively charged, so it runs toward the positive (red) electrode.");
      drawGel();
    });
    var runBtn = btn("▶ Run gel", function () {
      if (!s.plugged) return L.toast("Plug in the power first.");
      if (s.stopped) return L.toast("The run is finished — estimate the band size below.");
      s.running = true; L.toast("Running… bands are migrating.");
      api.setStep("Stop the run when the smallest ladder band is near the bottom — not off the end.", "If the 100 bp band runs off the gel, that information is lost.");
      drawGel();
    });
    var stopBtn = btn("⏹ Stop run", function () {
      if (!s.running) return L.toast("Start the run first.");
      s.running = false; s.stopped = true;
      api.setStep("Estimate the size of the Sample X band using the ladder.", "Compare its position with the ladder bands: 100, 250, 500 and 1000 bp.");
      drawGel();
      showSizeQuestion();
    });
    api.controls.appendChild(plugBtn); api.controls.appendChild(runBtn); api.controls.appendChild(stopBtn);
    api._showMe = function () {
      if (Object.keys(s.loaded).length < 3) { api.hintEl.textContent = "Show me: drag each vial into a different well (ladder, Sample X, control)."; }
      else if (!s.plugged) { highlight(plugBtn); api.hintEl.textContent = "Show me: plug in the power, then run the gel."; }
      else if (!s.stopped) { highlight(runBtn); api.hintEl.textContent = "Show me: press Run, let the bands separate, then press Stop before the smallest band runs off."; }
    };
    // Simulated run clock: bands migrate while running (1 s real = ~6 s gel time).
    // Registered so it stops when the player leaves the game (see clearTimers).
    var timer = regTimer(setInterval(function () {
      if (s.running && !s.stopped) { s.t += 2; if (s.t > 40) { s.t = 40; } drawGel(); }
    }, 500));
    function checkLoaded() {
      if (Object.keys(s.loaded).length === 3) {
        api.setStep("All wells loaded. Plug in the power.", "Ladder in one well lets you size the other bands.");
      }
      drawGel();
    }
    function bandHtml(bp, label, dim) {
      var top = Math.round(mig(bp) * (s.stopped ? 1 : (s.running ? Math.min(1, s.t / 40) : 0)));
      // Label sits just ABOVE its band (never on it, and clear of the
      // neighbouring lane's bands), with a dark pill behind the text.
      var labelTop = Math.max(0, top - 4);
      return '<div class="gel-band' + (dim ? ' dim' : '') + '" style="top:' + top + '%;"></div>' +
        '<div class="gel-band-label" style="top:' + labelTop + '%;">' + label + '</div>';
    }
    function drawGel() {
      Object.keys(lanes).forEach(function (w) {
        var kind = s.loaded[w];
        var lane = lanes[w];
        if (!kind) { lane.innerHTML = ""; return; }
        var html = "";
        if (kind === "ladder") LADDER.forEach(function (bp) { html += bandHtml(bp, bp + " bp"); });
        else if (kind === "sample") html += bandHtml(450, "Sample X ?", true);
        else html += bandHtml(700, "Control 700", true);
        lane.innerHTML = html;
      });
      gelStatus.textContent = "Run time: " + s.t + " min" + (s.stopped ? " — STOPPED" : s.running ? " — running…" : "") +
        (Object.keys(s.loaded).length === 0 ? " — load the vials to see bands." : " — smaller fragments run further down.");
    }
    function showSizeQuestion() {
      if (api._asked) return; api._asked = true;
      var q = el('<div class="pl-panel" style="margin-top:12px;"><p><strong>What size is the Sample X band?</strong> The ladder bands are 100, 250, 500 and 1000 bp. Sample X sits just below the 500 bp ladder band.</p></div>');
      [300, 450, 700, 1000].forEach(function (bp) {
        q.appendChild(btn(bp + " bp", function () {
          clearInterval(timer);
          var score = bp === 450 ? 100 : bp === 500 ? 80 : bp === 300 ? 50 : 30;
          var timeNote = s.t >= 25 && s.t <= 40 ? "Good timing — the ladder is well separated and nothing ran off the gel." :
            s.t < 25 ? "You stopped a little early — the bands were still close together, which makes sizing harder." :
            "You ran it long — the smallest bands were close to running off the end.";
          finish(api, "Gel Electrophoresis", score,
            "Sample X is 450 bp (it migrates just past the 500 bp ladder band; migration distance falls with log₁₀(size), so smaller fragments run further). You answered " + bp + " bp. " + timeNote +
            " The 700 bp control confirms the run worked.");
        }));
      });
      api.bench.appendChild(q);
    }
    api.setStep("Load the three vials into three different wells.", "One well per sample — and always include the ladder so you can size your bands.");
    drawGel();
  }

  function gameSpectro() {
    var api = shell("🔬 Spectrophotometer", "Measure the concentration of a DNA sample. Model: Beer–Lambert, A = ε·c·l, with ε = 1.0 L·mol⁻¹·cm⁻¹ and path length l = 1 cm. You must blank with water first — blanking with sample zeroes out your real reading.");
    api._gameId = "spectro";
    var s = { blanked: false, blankBad: false, sampleIn: false, A: null };
    var SAMPLE_A = 0.50; // true absorbance of the sample
    function zoneStatus(zone, text) { var st = zone.querySelector(".zone-status"); if (st) st.textContent = text; }
    function setCuvette(zone, cls) { var c = zone.querySelector(".cuvette-shape"); if (c) c.className = "cuvette-shape" + (cls ? " " + cls : ""); }
    // --- Visual bench: full instrument body (housing + lid + display) with
    // two cuvette slots inside the sample compartment ---
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    var waterCuv = makeItem("💧 Cuvette — water (blank)", { kind: "water" });
    var sampleCuv = makeItem("🧪 Cuvette — DNA sample", { kind: "sample" });
    itemsRow.appendChild(waterCuv); itemsRow.appendChild(sampleCuv);
    benchScene.appendChild(itemsRow);
    var specBody = el('<div class="spec-body"></div>');
    var specLid = el('<div class="spec-lid" title="Sample compartment lid — keep it closed while reading"></div>');
    var specTitle = el('<div class="spec-title">🔬 UV-Vis Spectrophotometer</div>');
    var display = el('<div class="spec-display">A₂₆₀ = — — —</div>');
    specBody.appendChild(specLid);
    specBody.appendChild(specTitle);
    specBody.appendChild(display);
    var blankZone = makeZone("Blank slot — drop the water cuvette here first", function (d) {
      if (d.kind === "water") {
        s.blanked = true;
        setCuvette(blankZone, "water");
        zoneStatus(blankZone, "Blanked with water ✓ (A = 0.00)");
        api.setStep("Now load the sample cuvette and read its absorbance.", "The blank sets the zero — everything is measured relative to water.");
      } else if (d.kind === "sample") {
        s.blankBad = true; s.blanked = true;
        setCuvette(blankZone, "bad");
        zoneStatus(blankZone, "⚠️ Blanked with SAMPLE — error! The instrument now reads the sample as zero.");
        api.setStep("You blanked with the sample. That was an error — reset and blank with water.", "Blanking with sample subtracts the sample's own absorbance from every later reading.");
      }
      refresh();
    });
    blankZone.classList.add("bench-spec");
    blankZone.innerHTML = '<span class="pl-zone-label">💧 Blank slot</span>' +
      '<div class="cuvette-shape"><div class="cuvette-liquid"></div></div>' +
      '<div class="zone-status">Empty — drop the water cuvette here first.</div>';
    var sampleZone = makeZone("Sample slot — drop the sample cuvette here", function (d) {
      if (d.kind !== "sample") return L.toast("That is the water cuvette — it goes in the blank slot.");
      if (!s.blanked) return L.toast("Blank with water first!");
      s.sampleIn = true;
      s.A = s.blankBad ? 0.00 : SAMPLE_A;
      setCuvette(sampleZone, "sample");
      zoneStatus(sampleZone, "Sample loaded ✓ — press “Read absorbance”.");
      api.setStep("Read the absorbance, then calculate the concentration.", "A = ε·c·l, so c = A ÷ (ε·l).");
      refresh();
    });
    sampleZone.classList.add("bench-spec");
    sampleZone.innerHTML = '<span class="pl-zone-label">🧪 Sample slot</span>' +
      '<div class="cuvette-shape"><div class="cuvette-liquid"></div></div>' +
      '<div class="zone-status">Empty — drop the sample cuvette here.</div>';
    specBody.appendChild(blankZone); specBody.appendChild(sampleZone);
    var specCompartment = el('<div class="spec-compartment">Sample compartment — lid closed while reading; the light beam passes through the cuvette.</div>');
    specBody.appendChild(specCompartment);
    benchScene.appendChild(specBody);
    var readout = el('<div class="pl-readout">Absorbance: — (blank first, then load the sample)</div>');
    benchScene.appendChild(readout);
    api.bench.appendChild(benchScene);
    var blankBtn = btn("Blank with water (button)", function () { blankZone._handler({ kind: "water" }, blankZone); });
    var loadBtn = btn("Load sample (button)", function () { sampleZone._handler({ kind: "sample" }, sampleZone); });
    var readBtn = btn("📖 Read absorbance", function () {
      if (!s.sampleIn) return L.toast("Load the sample cuvette first.");
      readout.innerHTML = "Absorbance at 260 nm: <strong>A = " + s.A.toFixed(2) + "</strong>" +
        (s.blankBad ? " (wrong — you blanked with the sample, so the true 0.50 reads as 0.00)" : "");
      display.textContent = "A₂₆₀ = " + s.A.toFixed(2);
      api.setStep("Calculate c = A ÷ (ε·l) = " + s.A.toFixed(2) + " ÷ (1.0 × 1) and enter it below.", "ε = 1.0 L·mol⁻¹·cm⁻¹, l = 1 cm.");
      showCalc();
    });
    var resetBtn = btn("↺ Reset instrument", function () { gameSpectro(); });
    api.controls.appendChild(blankBtn); api.controls.appendChild(loadBtn); api.controls.appendChild(readBtn); api.controls.appendChild(resetBtn);
    api._showMe = function () {
      if (!s.blanked) { highlight(waterCuv); api.hintEl.textContent = "Show me: drag the water cuvette into the blank slot first — never blank with the sample."; }
      else if (!s.sampleIn) { highlight(sampleCuv); api.hintEl.textContent = "Show me: now load the sample cuvette."; }
      else { highlight(readBtn); api.hintEl.textContent = "Show me: read the absorbance, then use c = A ÷ (ε·l)."; }
    };
    function refresh() {
      if (s.sampleIn) readout.innerHTML = "Absorbance: press “Read absorbance”.";
    }
    function showCalc() {
      if (api._asked) return; api._asked = true;
      var q = el('<div class="pl-panel" style="margin-top:12px;"><label>Concentration c (mol/L): <input type="number" step="0.01" class="conc-in" style="width:100px;padding:6px;"> mol/L</label> ' +
        '<span class="muted">Working: c = A ÷ (ε·l) = ' + s.A.toFixed(2) + ' ÷ (1.0 × 1 cm)</span></div>');
      q.appendChild(btn("Check answer", function () {
        var v = parseFloat($(".conc-in", q).value);
        if (isNaN(v)) return L.toast("Enter a number first.");
        if (s.blankBad) {
          finish(api, "Spectrophotometer", 25,
            "You blanked with the sample, so the instrument read A = 0.00 and your calculated concentration is 0 — the real sample absorbance is 0.50, giving c = 0.50 ÷ (1.0 × 1) = 0.50 mol/L. Always blank with the solvent (water/buffer), never with the sample.");
        } else {
          var err = Math.abs(v - 0.50);
          var score = err <= 0.01 ? 100 : err <= 0.05 ? 85 : err <= 0.15 ? 60 : 30;
          finish(api, "Spectrophotometer", score,
            "Measured A₂₆₀ = 0.50. Working: c = A ÷ (ε·l) = 0.50 ÷ (1.0 L·mol⁻¹·cm⁻¹ × 1 cm) = 0.50 mol/L. You entered " + v + " mol/L. " +
            (err <= 0.01 ? "Correct — and you blanked with water first, so the reading is trustworthy." : "Check the rearrangement: c = A ÷ (ε·l)."));
        }
      }, "primary"));
      api.bench.appendChild(q);
    }
    api.setStep("Blank the instrument: drag the water cuvette into the blank slot.", "The blank (water) sets absorbance to zero. Blanking with the sample would erase your real signal.");
    refresh();
  }

  // ================= 5. GRAM STAINING =================
  function gameGram() {
    var api = shell("🦠 Gram Staining", "Stain a random unknown bacterium. Order matters, and the decolorizer step is timed: too long flips a Gram-positive cell pink, too short leaves a Gram-negative cell purple. Model: crystal violet + iodine form a complex trapped by the thick peptidoglycan of Gram-positive cells; alcohol decolorizer removes it from thin-walled Gram-negative cells, which then take up safranin.");
    api._gameId = "gram";
    var unknown = Math.random() < 0.5 ? "pos" : "neg";
    var org = unknown === "pos" ? "Staphylococcus aureus (Gram-positive cocci)" : "Escherichia coli (Gram-negative rods)";
    var ORDER = ["violet", "iodine", "decolor", "safranin"];
    var s = { step: 0, rinsed: true, decolorSec: null, decolorState: null, viewed: false };
    var stepNames = { violet: "Crystal violet (primary stain)", iodine: "Iodine (mordant)", decolor: "Decolorizer (alcohol)", safranin: "Safranin (counterstain)" };
    function zoneStatus(zone, text) { var st = zone.querySelector(".zone-status"); if (st) st.textContent = text; }
    var smearCls = ""; // current smear colour class — rinsing must NOT wipe it
    function appearsPositive() {
      // What the cells actually look like, from the unknown + decolorizer timing.
      // Single source of truth: the slide smear AND the microscope text both use it.
      if (unknown === "pos") return s.decolorState !== "long";
      return s.decolorState === "short";
    }
    function setSlide(cls, statusText) {
      // cls === null/undefined means "keep the current smear colour" (e.g. a rinse).
      if (cls !== null && cls !== undefined) smearCls = cls;
      var smear = slide.querySelector(".slide-smear");
      if (smear) smear.className = "slide-smear" + (smearCls ? " " + smearCls : "");
      zoneStatus(slide, statusText);
    }
    var slide = makeZone("Slide — drop reagents here in order (rinse between steps)", function (d) {
      if (!d || !d.kind) return;
      if (s.step >= ORDER.length) return L.toast("Staining is done — take the slide to the microscope.");
      var expect = ORDER[s.step];
      if (d.kind === "rinse") {
        s.rinsed = true;
        setSlide(null, "Rinsed ✓ — next: " + stepNames[expect] + ".");
        api.setStep("Next: apply " + stepNames[expect] + ".", "Rinse between every reagent so stains do not mix on the slide.");
        return;
      }
      if (d.kind !== expect) {
        L.toast("Wrong order — next is " + stepNames[expect] + ". (Score −10)");
        api._penalty = (api._penalty || 0) + 10;
        return;
      }
      if (!s.rinsed && s.step > 0) {
        L.toast("Rinse first! You skipped the rinse between steps. (Score −5)");
        api._penalty = (api._penalty || 0) + 5;
      }
      if (d.kind === "decolor") { startDecolor(); return; }
      s.rinsed = false; s.step++;
      // The smear colour after safranin is the RESULT, not the reagent:
      // a Gram-positive-looking unknown stays purple, a Gram-negative one
      // takes up the pink safranin. (Before safranin the colour is the stain itself.)
      var smear = d.kind === "safranin" ? (appearsPositive() ? "violet" : "safranin") : d.kind;
      setSlide(smear, stepNames[d.kind] + " applied ✓ — rinse, then continue.");
      if (s.step >= ORDER.length) {
        api.setStep("Staining done. Drag the slide to the microscope, focus, and call it.", "The stain is complete — now look at the cells.");
      } else {
        api.setStep("Rinse the slide, then apply " + stepNames[ORDER[s.step]] + ".", "Rinse between every reagent.");
      }
    });
    slide.classList.add("bench-slide");
    slide.innerHTML = '<span class="pl-zone-label">🔬 Slide</span>' +
      '<div class="slide-shape"><div class="slide-smear"></div></div>' +
      '<div class="zone-status">Clean slide — apply Crystal violet first.</div>';
    var reagents = [
      { kind: "violet", label: "🟣 Crystal violet" },
      { kind: "iodine", label: "🟤 Iodine" },
      { kind: "decolor", label: "🧴 Decolorizer (alcohol)" },
      { kind: "safranin", label: "🔴 Safranin" },
      { kind: "rinse", label: "💧 Rinse (water)" }
    ];
    // --- Visual bench: reagent bottles, stained slide, microscope ---
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    reagents.forEach(function (r) { itemsRow.appendChild(makeItem(r.label, { kind: r.kind })); });
    var slideItem = makeItem("🔬 Stained slide", { kind: "slide" });
    itemsRow.appendChild(slideItem);
    benchScene.appendChild(itemsRow);
    benchScene.appendChild(slide);
    var scope = makeZone("Microscope — drag the finished slide here", function (d) {
      if (d.kind !== "slide") return L.toast("Drag the slide to the microscope.");
      if (s.step < ORDER.length) return L.toast("Finish staining first.");
      s.viewed = true;
      zoneStatus(scope, "Slide loaded — focus until the cells are sharp.");
      api.setStep("Focus the microscope, then make your call.", "Use the focus slider until the cells are sharp.");
      showMicroscope();
    });
    scope.classList.add("bench-scope");
    scope.innerHTML = '<span class="pl-zone-label">🔬 Microscope</span>' +
      '<div class="scope-shape"><div class="scope-eye"></div><div class="scope-body"></div><div class="scope-view">1000×</div><div class="scope-stage"></div><div class="scope-base"></div></div>' +
      '<div class="zone-status">Drag the finished slide here.</div>';
    benchScene.appendChild(scope);
    // Decolorizer progress bar: elapsed fill grows left→right over a 15 s
    // window, with the good 4–12 s zone marked in green. The timer is driven
    // by wall-clock Date.now() deltas (never by counting interval ticks),
    // so it runs at true real-time speed even if the browser throttles timers.
    var timerBar = el('<div style="grid-column:1 / -1;margin:10px 0;display:none;">' +
      '<div style="position:relative;height:18px;background:#1a2f3d;border:1px solid var(--border);border-radius:9px;overflow:hidden;">' +
      '<div class="decol-zone" style="position:absolute;left:26.7%;width:53.3%;top:0;bottom:0;background:rgba(70,232,177,.35);" title="Good window: 4–12 s"></div>' +
      '<div class="decol-fill" style="position:absolute;left:0;top:0;bottom:0;width:0%;background:#46E8B1;"></div>' +
      '</div>' +
      '<p class="muted decol-text"></p></div>');
    benchScene.appendChild(timerBar);
    api.bench.appendChild(benchScene);
    var decolTimer = null, decolStart = 0;
    function startDecolor() {
      if (decolTimer) return L.toast("Decolorizer is already running — press “Stop decolorizer”.");
      timerBar.style.display = "block";
      // Forgiving window: good = 4–12 s elapsed, auto-stop at 15 s.
      // (Was 5–8 s in a 10 s window — too tight to hit through any UI latency.)
      var total = 15, goodMin = 4, goodMax = 12;
      decolStart = Date.now();
      api.setStep("DECOLORIZER RUNNING — press “Stop decolorizer” at 4–12 seconds!", "Ideal: 4–12 s. Longer strips Gram-positive cells pink; shorter leaves Gram-negative cells purple.");
      var fill = $(".decol-fill", timerBar), txt = $(".decol-text", timerBar);
      fill.style.width = "0%";
      txt.textContent = "Decolorizing… elapsed 0.0 s — stop in the green zone (4–12 s).";
      decolTimer = regTimer(setInterval(function () {
        var elapsed = (Date.now() - decolStart) / 1000;
        fill.style.width = Math.min(100, elapsed / total * 100) + "%";
        fill.style.background = elapsed > goodMax ? "#e74c3c" : elapsed >= goodMin ? "#46E8B1" : "#F3B96B";
        txt.textContent = "Decolorizing… elapsed " + elapsed.toFixed(1) + " s — stop in the green zone (4–12 s).";
        if (elapsed >= total) { stopDecolor(true); }
      }, 100));
      var stopBtn = btn("⏹ Stop decolorizer", function () { stopDecolor(false); }, "primary");
      stopBtn.id = "decol-stop";
      api.controls.appendChild(stopBtn);
      api._decolStopBtn = stopBtn;
    }
    function stopDecolor(timedOut) {
      if (decolTimer) clearInterval(decolTimer); decolTimer = null;
      var sec = (Date.now() - decolStart) / 1000;
      s.decolorSec = sec;
      s.decolorState = sec > 12 ? "long" : sec < 4 ? "short" : "good";
      if (api._decolStopBtn) { api._decolStopBtn.remove(); api._decolStopBtn = null; }
      timerBar.style.display = "none";
      s.rinsed = false; s.step++;
      // After decolorizing, the smear shows what actually remains on the slide:
      // purple if the complex stayed, pale if it was stripped — matching the
      // microscope view exactly.
      setSlide(appearsPositive() ? "violet" : "decolor", "Decolorized for " + sec.toFixed(1) + " s (" + s.decolorState + ") — rinse, then safranin.");
      api.setStep("Rinse the slide, then apply Safranin.", timedOut ? "It ran the full 15 s — that is too long for a Gram-positive unknown." : "Decolorizer stopped at " + sec.toFixed(1) + " s.");
      L.toast("Decolorizer stopped at " + sec.toFixed(1) + " s (" + s.decolorState + ").");
    }
    function showMicroscope() {
      if (api._micro) return; api._micro = true;
      var m = el('<div style="margin-top:12px;"><label>Focus: <input type="range" min="0" max="100" value="20" class="focus-slider" style="width:260px;max-width:100%;"></label> <span class="focus-val muted">blurry</span>' +
        '<div class="micro-view" style="border:2px solid #555;border-radius:8px;min-height:80px;padding:10px;margin-top:8px;background:#111;color:#eee;font-family:monospace;">(out of focus — slide the focus control)</div></div>');
      var slider = $(".focus-slider", m), val = $(".focus-val", m), view = $(".micro-view", m);
      slider.addEventListener("input", function () {
        var f = +slider.value;
        var sharp = f >= 55 && f <= 75;
        val.textContent = f < 55 ? "blurry — keep focusing" : f > 75 ? "overshot — back off a little" : "sharp ✓";
        if (!sharp) { view.textContent = "(out of focus — slide the focus control)"; return; }
        // What the user actually sees depends on unknown + decolorizer timing
        // (same rule as the slide smear, so the two always agree).
        var appearsPos = appearsPositive();
        var shape = unknown === "pos" ? "round cocci in clusters" : "rod-shaped cells";
        view.textContent = appearsPos
          ? "You see PURPLE " + shape + " — Gram-positive appearance."
          : "You see PINK " + shape + " — Gram-negative appearance.";
        view.style.color = appearsPos ? "#c77dff" : "#ff8fa3";
        api.setStep("Make your call: is the unknown Gram-positive or Gram-negative?", "Purple = Gram-positive, pink = Gram-negative — but remember your decolorizer timing.");
        showCall(appearsPos);
      });
      api.bench.appendChild(m);
    }
    function showCall(appearsPos) {
      if (api._called) return; api._called = true;
      var q = el('<div style="margin-top:12px;"><strong>Your call:</strong> </div>');
      q.appendChild(btn("Gram-positive", function () { finishGram(true, appearsPos); }, "primary"));
      q.appendChild(btn("Gram-negative", function () { finishGram(false, appearsPos); }, "primary"));
      api.bench.appendChild(q);
    }
    function finishGram(calledPos, appearsPos) {
      var correct = (calledPos && unknown === "pos") || (!calledPos && unknown === "neg");
      var score = 100 - (api._penalty || 0);
      if (s.decolorState !== "good") score -= 15;
      if (!correct) score -= 40;
      var timing = s.decolorState === "good" ? "Your decolorizer timing was ideal (4–12 s)." :
        s.decolorState === "long" ? "You decolorized for " + s.decolorSec.toFixed(1) + " s — too long, which strips the crystal violet–iodine complex even from Gram-positive cells, so a Gram-positive unknown looks pink." :
        "You decolorized for only " + s.decolorSec.toFixed(1) + " s — too short, so the complex stays even in Gram-negative cells and they look purple.";
      finish(api, "Gram Staining", score,
        "The unknown was " + org + ". You called it Gram-" + (calledPos ? "positive" : "negative") + " — " + (correct ? "correct." : "incorrect.") + " " + timing +
        " Under the microscope it appeared " + (appearsPos ? "purple (Gram-positive appearance)" : "pink (Gram-negative appearance)") + ".");
    }
    api._showMe = function () {
      if (s.step < ORDER.length) { api.hintEl.textContent = "Show me: next is " + stepNames[ORDER[s.step]] + " — drag it onto the slide" + (s.step > 0 && !s.rinsed ? ", after rinsing." : ".") + " Order: crystal violet → iodine → decolorizer → safranin, rinsing between each."; }
      else if (!s.viewed) { highlight(slideItem); api.hintEl.textContent = "Show me: drag the stained slide to the microscope, then focus."; }
      else api.hintEl.textContent = "Show me: focus until the cells are sharp, then call Gram-positive (purple) or Gram-negative (pink).";
    };
    api.setStep("Apply Crystal violet to the slide.", "Order: crystal violet → iodine → decolorizer → safranin, with a rinse between each step.");
  }

  // ================= 6. PCR SETUP =================
  function gamePCR() {
    var api = shell("🧫 PCR Setup", "Build a 25 µL PCR: master mix, forward primer, reverse primer, template DNA and water. Then run 30 cycles and read the gel. Model: copies ≈ N₀·(1+E)ⁿ with efficiency E ≈ 1 (ideal), so one template roughly doubles each cycle.");
    api._gameId = "pcr";
    var s = { added: {}, primerVol: null, loaded: false, ran: false };
    var COMP = [
      { kind: "master", label: "Master mix (Taq, dNTPs, buffer)", vol: "12.5 µL" },
      { kind: "fprimer", label: "Forward primer", vol: "?" },
      { kind: "rprimer", label: "Reverse primer", vol: "?" },
      { kind: "template", label: "Template DNA", vol: "1.0 µL" },
      { kind: "water", label: "Nuclease-free water", vol: "to 25 µL" }
    ];
    function zoneStatus(zone, text) { var st = zone.querySelector(".zone-status"); if (st) st.textContent = text; }
    var checkEl = el('<div class="pl-panel" style="grid-column:1 / -1;"><strong>Live checklist</strong><ul class="pcr-check"></ul><p class="muted pcr-vol-warn"></p></div>');
    // --- Visual bench: filling PCR tube, thermal cycler, result gel ---
    var benchScene = el('<div class="bench-scene"></div>');
    benchScene.appendChild(checkEl);
    var itemsRow = el('<div class="bench-items"></div>');
    benchScene.appendChild(itemsRow);
    var tube = makeZone("PCR tube — drop components here", function (d) {
      if (s.added[d.kind]) return L.toast("Already added.");
      if (d.kind === "fprimer" || d.kind === "rprimer") {
        if (s.primerVol === null) {
          api.setStep("Choose the primer volume before adding primers.", "Standard: 0.5 µL of each 10 µM primer. 5 µL is far too much and causes primer-dimer.");
          api.hintEl.textContent = "That primer was not added yet — pick a primer volume (0.5 µL standard) first, then drag the primer again.";
          L.toast("Primer not added: choose a primer volume first, then drag the primer again.");
          showPrimerChoice(d.kind);
          return;
        }
      }
      s.added[d.kind] = true;
      var liq = tube.querySelector(".pcr-tube-liquid");
      if (liq) liq.style.height = (Object.keys(s.added).length / 5 * 100) + "%";
      zoneStatus(tube, Object.keys(s.added).length + " of 5 components added — " + Object.keys(s.added).join(", ") + ".");
      refreshCheck();
      if (Object.keys(s.added).length === 5) api.setStep("All components in. Load the tube into the thermal cycler.", "Check the checklist — any volume warnings?");
      else api.setStep("Keep adding components — " + (5 - Object.keys(s.added).length) + " left.", "Master mix, both primers, template and water.");
    });
    tube.classList.add("bench-pcr-tube");
    tube.innerHTML = '<span class="pl-zone-label">🧪 PCR tube (25 µL)</span>' +
      '<div class="pcr-tube-cap"></div><div class="pcr-tube-shape"><div class="pcr-tube-liquid"></div></div>' +
      '<div class="zone-status">Empty — drop components here.</div>';
    COMP.forEach(function (c) { itemsRow.appendChild(makeItem("🧪 " + c.label + " (" + c.vol + ")", { kind: c.kind })); });
    benchScene.appendChild(tube);
    var cycler = makeZone("Thermal cycler — drop the PCR tube here to load it", function (d) {
      if (d.kind !== "tube") return L.toast("Drag the PCR tube to the cycler.");
      if (Object.keys(s.added).length < 5) return L.toast("Add all 5 components first — check the checklist.");
      s.loaded = true;
      var disp = cycler.querySelector(".cycler-display");
      if (disp) disp.textContent = "Tube loaded ✓ — ready to run";
      zoneStatus(cycler, "Tube loaded ✓ — run 30 cycles.");
      api.setStep("Run 30 cycles: 95 °C denature, 58 °C anneal, 72 °C extend.", "Annealing at 58 °C is where the primers bind the template.");
      showRun();
    });
    cycler.classList.add("bench-cycler");
    cycler.innerHTML = '<span class="pl-zone-label">🔥 Thermal cycler</span>' +
      '<div class="cycler-box"><div class="cycler-lid"></div><div class="cycler-display">Idle — load a tube</div></div>' +
      '<div class="zone-status">Empty — drop the assembled PCR tube here.</div>';
    var tubeItem = makeItem("🧪 PCR tube (assembled)", { kind: "tube" });
    itemsRow.appendChild(tubeItem);
    benchScene.appendChild(cycler);
    var gelView = el('<div class="gel-box" style="grid-column:1 / -1;display:none;"><div class="gel-lanes"><div class="gel-lane" style="max-width:220px;margin:0 auto;"></div></div><div class="gel-status">Gel result will appear here after the run.</div></div>');
    benchScene.appendChild(gelView);
    api.bench.appendChild(benchScene);
    function refreshCheck() {
      var ul = $(".pcr-check", checkEl);
      ul.innerHTML = COMP.map(function (c) {
        var done = !!s.added[c.kind];
        var v = (c.kind === "fprimer" || c.kind === "rprimer") && s.primerVol !== null ? s.primerVol + " µL" : c.vol;
        return "<li>" + (done ? "✅" : "⬜") + " " + c.label + " — " + v + "</li>";
      }).join("");
      var warn = $(".pcr-vol-warn", checkEl);
      warn.textContent = s.primerVol !== null && s.primerVol > 1
        ? "⚠️ Volume warning: " + s.primerVol + " µL of each primer is far too much — expect primer-dimer on the gel."
        : s.primerVol !== null ? "Primer volume " + s.primerVol + " µL each — within the normal range." : "";
    }
    function showPrimerChoice(kind) {
      if (api._primerQ) return; api._primerQ = true;
      var q = el('<div style="margin-top:10px;"><strong>Primer volume (each primer)?</strong> </div>');
      q.appendChild(btn("0.5 µL (standard)", function () { s.primerVol = 0.5; api._primerQ = false; q.remove(); tube._handler({ kind: kind }, tube); }));
      q.appendChild(btn("5.0 µL (excess)", function () { s.primerVol = 5.0; api._primerQ = false; q.remove(); tube._handler({ kind: kind }, tube); }));
      api.bench.appendChild(q);
    }
    function showRun() {
      if (api._runShown) return; api._runShown = true;
      var r = el('<div style="margin-top:10px;"><button type="button" class="btn primary run-btn">▶ Run 30 cycles</button> <span class="run-status muted"></span></div>');
      $(".run-btn", r).addEventListener("click", function () {
        var st = $(".run-status", r);
        var n = 0;
        st.textContent = "Cycle 0 / 30…";
        var iv = regTimer(setInterval(function () {
          n++;
          st.textContent = "Cycle " + n + " / 30 — 95 °C → 58 °C → 72 °C…";
          var disp = cycler.querySelector(".cycler-display");
          if (disp) disp.textContent = "Cycle " + n + " / 30 — 95 °C → 58 °C → 72 °C";
          if (n >= 30) {
            clearInterval(iv);
            s.ran = true;
            st.textContent = "Done — 30 cycles complete.";
            if (disp) disp.textContent = "Done — 30 cycles complete ✓";
            showGel();
          }
        }, 120));
      });
      api.bench.appendChild(r);
    }
    function showGel() {
      gelView.style.display = "block";
      var missing = [];
      if (!s.added.template) missing.push("template DNA");
      if (!s.added.fprimer || !s.added.rprimer) missing.push("primer(s)");
      if (!s.added.master) missing.push("master mix");
      var lane = gelView.querySelector(".gel-lane");
      var status = gelView.querySelector(".gel-status");
      function band(topPct, label, dim) {
        var labelTop = Math.max(0, topPct - 4);
        return '<div class="gel-band' + (dim ? ' dim' : '') + '" style="top:' + topPct + '%;"></div>' +
          '<div class="gel-band-label" style="top:' + labelTop + '%;">' + label + '</div>';
      }
      if (missing.length) {
        lane.innerHTML = "";
        status.textContent = "No band — missing: " + missing.join(", ") + ". No complete reaction, no product.";
        finish(api, "PCR Setup", 40,
          "No band on the gel. You left out " + missing.join(", ") + " — PCR needs template, both primers, Taq/dNTPs (master mix) and water. Without any one of them there is nothing to amplify, so no 450 bp product appears.");
        return;
      }
      if (s.primerVol > 1) {
        lane.innerHTML = band(45, "450 bp (faint)") + band(92, "<50 bp primer-dimer");
        status.textContent = "Faint 450 bp product + strong low primer-dimer band.";
        finish(api, "PCR Setup", 55,
          "The gel shows a faint 450 bp product plus a strong low band (<50 bp) — primer-dimer. You used " + s.primerVol + " µL of each primer, far above the standard 0.5 µL; excess primer binds itself instead of the template. With 0.5 µL primers you would get a single clean 450 bp band.");
        return;
      }
      lane.innerHTML = band(45, "450 bp ✓");
      status.textContent = "Single bright band at 450 bp ✓";
      finish(api, "PCR Setup", 100,
        "Single bright band at 450 bp — a clean PCR. All five components were present at sensible volumes, and 30 cycles (95 °C denature, 58 °C anneal, 72 °C extend) amplified the template. Ideal-efficiency model: copies ≈ N₀ × 2³⁰.");
    }
    api._showMe = function () {
      if (Object.keys(s.added).length < 5) api.hintEl.textContent = "Show me: add the missing components to the tube — master mix, forward primer, reverse primer, template, water. Use 0.5 µL of each primer.";
      else if (!s.loaded) { highlight(tubeItem); api.hintEl.textContent = "Show me: drag the assembled PCR tube into the thermal cycler."; }
      else api.hintEl.textContent = "Show me: run 30 cycles, then read the gel — one band at 450 bp means success.";
    };
    api.setStep("Add the components to the PCR tube — watch the live checklist.", "Every component matters: no template, no primers or no master mix means no band.");
    refreshCheck();
  }

  function gameExtraction() {
    var api = shell("🧬 DNA Extraction", "Extract DNA from cells, step by step. Choices matter: skipping the wash leaves contaminants, skipping RNase leaves RNA, and eluting into the wrong tube loses most of your DNA. Model: pure DNA has A260/A280 ≈ 1.8.");
    api._gameId = "extraction";
    var STEPS = [
      { id: "lyse", label: "1. Lyse cells", desc: "Break the cells open to release DNA." },
      { id: "rnase", label: "2. RNase (optional)", desc: "Digest RNA so it does not contaminate the DNA. Optional — but skipping it shows up in the purity reading." },
      { id: "bind", label: "3. Bind to column", desc: "DNA binds the silica column; the rest flows through." },
      { id: "spin", label: "4. Spin", desc: "Centrifuge to pull the liquid through the column." },
      { id: "wash", label: "5. Wash", desc: "Wash away salts and proteins from the column." },
      { id: "dryspin", label: "6. Dry spin", desc: "Spin again to remove leftover wash buffer/ethanol." },
      { id: "transfer", label: "7. Move column to a fresh tube", desc: "The collection tube holds waste — eluting into it loses your DNA." },
      { id: "elute", label: "8. Elute", desc: "Add elution buffer and spin the DNA off the column." }
    ];
    var s = { i: 0, skippedRnase: false, skippedWash: false, elutedIntoWaste: false, done: false };
    function zoneStatus(zone, text) { var st = zone.querySelector(".zone-status"); if (st) st.textContent = text; }
    // --- Visual bench: sample tube, 8 stations in order, spin column, step pipeline ---
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    var sampleTube = makeItem("🧪 Sample tube (cells)", { kind: "sample" });
    itemsRow.appendChild(sampleTube);
    benchScene.appendChild(itemsRow);
    var stations = [];
    STEPS.forEach(function (st, idx) {
      var z = makeZone(st.label + " — drop the sample tube here", function (d) {
        if (!d || d.kind !== "sample") return L.toast("Drag the sample tube onto the station.");
        if (s.done) return L.toast("Extraction is finished — see your A260/A280 result below.");
        if (idx !== s.i) return L.toast("Not yet — next is “" + STEPS[s.i].label + "”. Do the steps in order.");
        doStep(false);
      });
      z.classList.add("bench-station");
      z.innerHTML = '<span class="pl-zone-label">' + st.label + '</span>' +
        '<div class="zone-status">' + (idx === 0 ? "Current — drop the sample tube here." : "Waiting…") + '</div>';
      stations.push(z);
      benchScene.appendChild(z);
    });
    var column = el('<div class="pl-panel" style="grid-column:1 / -1;text-align:center;"><strong>Spin column</strong>' +
      '<div class="ext-column"><div class="ext-col-body"></div><div class="ext-col-tip"></div><div class="ext-col-tube"></div></div>' +
      '<p class="muted">DNA binds the silica column; liquid spins through into the collection tube below.</p></div>');
    benchScene.appendChild(column);
    // --- Visual: the sample tube travels with you, the rotor spins on spin
    // steps, and the collection (waste) tube fills as liquid spins through ---
    var extVisual = el('<div class="pl-panel ext-visual" style="grid-column:1 / -1;"><strong>Your sample</strong>' +
      '<div class="ext-visual-row">' +
      '<div class="ext-visual-cell"><div class="tube-shape ext-sample-tube"><div class="tube-liquid"></div></div><div class="ext-tube-where">Sample tube — at: 1. Lyse cells</div></div>' +
      '<div class="ext-visual-cell"><div class="ext-rotor"><span></span><span></span><span></span><span></span></div><div class="ext-rotor-label">Centrifuge rotor — spins on steps 4 &amp; 6</div></div>' +
      '<div class="ext-visual-cell"><div class="tube-shape ext-waste-tube"><div class="tube-liquid"></div></div><div class="ext-tube-where">Collection (waste) tube — flow-through</div></div>' +
      '<div class="ext-visual-cell"><div class="tube-shape ext-elute-tube"><div class="tube-liquid"></div></div><div class="ext-tube-where">Fresh elution tube — DNA goes here</div></div>' +
      '</div></div>');
    benchScene.appendChild(extVisual);
    var stepList = el('<div class="ext-steps" style="grid-column:1 / -1;"></div>');
    benchScene.appendChild(stepList);
    api.bench.appendChild(benchScene);
    function drawSteps() {
      stepList.innerHTML = STEPS.map(function (st, idx) {
        var cls = idx < s.i ? "done" : idx === s.i ? "current" : "";
        return '<div class="ext-step ' + cls + '">' + st.label + '</div>';
      }).join("");
      stations.forEach(function (z, idx) {
        if (idx < s.i) zoneStatus(z, "Done ✓");
        else if (idx === s.i) zoneStatus(z, "Current — drop the sample tube here.");
        else zoneStatus(z, "Waiting…");
      });
      // --- keep the drawn visuals in step with the pipeline ---
      var where = extVisual.querySelector(".ext-tube-where");
      if (where) where.textContent = "Sample tube — at: " + (s.done ? "Eluted DNA ✓" : STEPS[s.i].label);
      var sampleLiq = extVisual.querySelector(".ext-sample-tube .tube-liquid");
      if (sampleLiq) {
        // cells (cloudy) → lysate (amber) → bound DNA (low, clear) → eluted DNA (blue)
        sampleLiq.style.height = s.done ? "55%" : s.i === 0 ? "60%" : s.i <= 2 ? "70%" : s.i < 7 ? "25%" : "45%";
        sampleLiq.style.background = s.done ? "linear-gradient(180deg,#7dd3fc,#38bdf8)" : s.i === 0 ? "#dfe9f5" : s.i <= 2 ? "linear-gradient(180deg,#f3b96b,#d97706)" : "linear-gradient(180deg,#a78bfa,#7c3aed)";
      }
      var rotor = extVisual.querySelector(".ext-rotor");
      if (rotor) {
        // Rotor spins while the current step is a spin (4. Spin, 6. Dry spin)
        var cur = s.done ? null : STEPS[s.i].id;
        if (cur === "spin" || cur === "dryspin") rotor.classList.add("spinning");
        else rotor.classList.remove("spinning");
      }
      var wasteLiq = extVisual.querySelector(".ext-waste-tube .tube-liquid");
      if (wasteLiq) {
        // Flow-through accumulates in the waste tube once liquid is spun through
        wasteLiq.style.height = s.i <= 3 ? "0%" : s.i <= 5 ? "45%" : "65%";
        wasteLiq.style.background = "linear-gradient(180deg,#fde68a,#d97706)";
      }
      var eluteTube = extVisual.querySelector(".ext-elute-tube");
      if (eluteTube) {
        var cur2 = s.done ? null : STEPS[s.i].id;
        eluteTube.style.boxShadow = (cur2 === "transfer" || cur2 === "elute") ? "0 0 0 3px #46E8B1" : "";
        var eluteLiq = extVisual.querySelector(".ext-elute-tube .tube-liquid");
        if (eluteLiq) {
          eluteLiq.style.height = s.done ? "55%" : "0%";
          eluteLiq.style.background = "linear-gradient(180deg,#7dd3fc,#38bdf8)";
        }
      }
    }
    var actionBtn = btn("Do next step", function () { doStep(false); }, "primary");
    var skipBtn = btn("Skip this step", function () { doStep(true); });
    api.controls.appendChild(actionBtn); api.controls.appendChild(skipBtn);
    api._showMe = function () {
      if (s.done) return;
      var st = STEPS[s.i];
      api.hintEl.textContent = "Show me: next is “" + st.label + "” — " + st.desc + (st.id === "rnase" ? " You can skip it, but the A260/A280 will show it." : st.id === "transfer" ? " Always move to a FRESH tube before eluting." : "") + " Drag the sample tube onto that station, or press “Do next step”.";
    };
    function doStep(skip) {
      if (s.done) return;
      var st = STEPS[s.i];
      if (skip) {
        if (st.id === "rnase") { s.skippedRnase = true; L.toast("RNase skipped — RNA will stay in the sample."); }
        else if (st.id === "wash") { s.skippedWash = true; L.toast("Wash skipped — salts/protein will contaminate the DNA."); }
        else if (st.id === "transfer") { s.elutedIntoWaste = false; L.toast("You skipped moving to a fresh tube — the next step will elute into the waste tube."); s.skippedTransfer = true; }
        else { L.toast("That step cannot be skipped — do it to continue."); return; }
      } else if (st.id === "elute") {
        // Elution target choice
        showEluteChoice();
        return;
      }
      s.i++;
      if (s.i >= STEPS.length) finishExtraction();
      else { drawSteps(); api.setStep("Next: " + STEPS[s.i].label + ".", STEPS[s.i].desc); }
      drawSteps();
    }
    function showEluteChoice() {
      if (api._eluteQ) return; api._eluteQ = true;
      var q = el('<div class="pl-panel" style="margin-top:10px;"><strong>Elute into which tube?</strong> </div>');
      q.appendChild(btn("Fresh clean tube ✓", function () {
        s.elutedIntoWaste = !!s.skippedTransfer;
        api._eluteQ = false; q.remove(); s.i++; finishExtraction();
      }, "primary"));
      q.appendChild(btn("Collection (waste) tube", function () {
        s.elutedIntoWaste = true;
        api._eluteQ = false; q.remove(); s.i++; finishExtraction();
      }));
      benchScene.appendChild(q);
      api.setStep("Choose the elution tube carefully.", "The collection tube contains flow-through waste. Eluting into it mixes your DNA back with waste — most of it is lost.");
    }
    function finishExtraction() {
      s.done = true;
      drawSteps();
      var ratio = 1.8, yieldNg = 120, notes = [];
      if (s.skippedWash) { ratio = 1.35; yieldNg = 90; notes.push("Skipping the wash left protein/salt behind — A260/A280 fell to ~1.35 (pure DNA ≈ 1.8; below ~1.7 means contamination)."); }
      if (s.skippedRnase) { ratio = 2.0; notes.push("Skipping RNase left RNA in the sample — RNA absorbs strongly at 260 nm, pushing A260/A280 up to ~2.0 and inflating the apparent yield."); }
      if (s.elutedIntoWaste) { yieldNg = 8; notes.push("Eluting into the collection (waste) tube lost almost all the DNA — the eluate mixed with flow-through waste. Yield collapsed to ~8 ng/µL."); }
      var score = 100;
      if (s.skippedWash) score -= 25;
      if (s.skippedRnase) score -= 20;
      if (s.elutedIntoWaste) score -= 45;
      finish(api, "DNA Extraction", score,
        "Result: yield " + yieldNg + " ng/µL, A260/A280 = " + ratio.toFixed(2) + " (pure DNA ≈ 1.8). " +
        (notes.length ? notes.join(" ") : "Clean extraction: all steps done in order, into a fresh tube — high yield and pure DNA."));
    }
    api.setStep("Next: 1. Lyse cells.", STEPS[0].desc);
    drawSteps();
  }

  // ================= 8. CENTRIFUGE BALANCING =================
  function gameCentrifuge() {
    var api = shell("⚖️ Centrifuge Balancing", "Load six tubes into the 6-position rotor, then spin at 4,000 rpm. Model: opposite positions must hold equal mass (within 0.1 g). An unbalanced rotor vibrates and can damage its bearings. Assumption: tube masses are as labelled; the rotor is rigid.");
    api._gameId = "centrifuge";
    var s = { slots: [null, null, null, null, null, null], failed: 0, spinning: false };
    debugState.centrifuge = s;
    var TUBES = [
      { id: "A", label: "Tube A — Sample 1 · 1.0 g", mass: 1.0 },
      { id: "B", label: "Tube B — Sample 2 · 1.0 g", mass: 1.0 },
      { id: "C", label: "Tube C — Sample 3 · 2.0 g", mass: 2.0 },
      { id: "D", label: "Tube D — Sample 4 · 2.0 g", mass: 2.0 },
      { id: "E", label: "Tube E — Sample 5 · 1.5 g", mass: 1.5 },
      { id: "F", label: "Tube F — Sample 6 · 1.5 g", mass: 1.5 }
    ];
    // Shuffle the rack order so the answer is never "put them in as listed".
    for (var sh = TUBES.length - 1; sh > 0; sh--) { var sj = Math.floor(Math.random() * (sh + 1)); var st = TUBES[sh]; TUBES[sh] = TUBES[sj]; TUBES[sj] = st; }
    var rackItems = {};
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    TUBES.forEach(function (t) {
      var item = makeItem("🧪 " + t.label, { kind: "tube", id: t.id, mass: t.mass });
      rackItems[t.id] = item;
      itemsRow.appendChild(item);
    });
    benchScene.appendChild(itemsRow);
    var rotorWrap = el('<div class="rotor-wrap"></div>');
    var rotor = el('<div class="rotor"><div class="rotor-disc"></div><div class="rotor-hub">4,000<br>rpm</div></div>');
    var rotorStatus = el('<div class="rotor-status">Rotor empty — load all six tubes.</div>');
    var zones = [];
    var suppressZoneClickUntil = 0; // a click right after a tube drag must not re-select
    function renderSlot(i) {
      var z = zones[i], t = s.slots[i];
      if (!z) return;
      z.querySelector(".zone-status").textContent = t ? t.id + " · " + t.mass.toFixed(1) + " g ✓" : "Empty";
      z.querySelector(".rotor-tube").textContent = t ? "🧪 " + t.mass.toFixed(1) + " g" : "—";
    }
    function clearRotorSelection() {
      if (selected && selected.el) selected.el.style.outline = "";
      selected = null;
    }
    // One drop handler for every path into a slot: rack drag/tap, rotor tap,
    // and rotor drag. A rack tube only loads into an empty slot; a tube
    // already in the rotor swaps with (or moves into) the target slot.
    function onRotorDrop(d, targetZone) {
      var target = targetZone._slot;
      if (s.spinning) return L.toast("The rotor is spinning — wait for it to stop.");
      if (!d) return;
      if (d.kind === "tube") {
        if (s.slots[target]) return L.toast("Slot " + (target + 1) + " is already loaded. Tap a loaded tube, then tap another slot, to swap them.");
        s.slots[target] = d;
        if (rackItems[d.id]) rackItems[d.id].style.display = "none";
        renderSlot(target);
        refreshRotor();
      } else if (d.kind === "rotor-tube") {
        var from = d.slot;
        if (from === target) { clearRotorSelection(); L.toast("Tube " + s.slots[from].id + " stays in Slot " + (from + 1) + "."); return; }
        var a = s.slots[from], b = s.slots[target];
        if (!a) return;
        s.slots[target] = a; s.slots[from] = b;
        renderSlot(from); renderSlot(target);
        clearRotorSelection();
        refreshRotor();
        L.toast(b ? "Swapped Tube " + a.id + " (Slot " + (from + 1) + ") with Tube " + b.id + " (Slot " + (target + 1) + ")." : "Moved Tube " + a.id + " from Slot " + (from + 1) + " to Slot " + (target + 1) + ".");
      }
    }
    // Pointer drag for a loaded tube: drag it onto another slot to swap/move.
    // (Rack tubes already drag via makeItem; loaded tubes are text inside a
    // zone, so they need their own drag — previously a drag only displaced
    // the slot visually and nothing swapped.)
    function enableTubeDrag(tubeEl, slot) {
      var startX = 0, startY = 0, clone = null, dragging = false;
      tubeEl.addEventListener("pointerdown", function (e) {
        if (!s.slots[slot] || s.spinning) return;
        startX = e.clientX; startY = e.clientY; dragging = false;
      });
      tubeEl.addEventListener("pointermove", function (e) {
        if (startX === 0 && startY === 0) return;
        if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) < 8) return;
        if (!dragging) {
          dragging = true;
          clone = tubeEl.cloneNode(true);
          clone.style.cssText = "position:fixed;z-index:9999;pointer-events:none;opacity:0.85;transform:translate(-50%,-50%);margin:0;";
          document.body.appendChild(clone);
          tubeEl.style.opacity = "0.35";
        }
        clone.style.left = e.clientX + "px"; clone.style.top = e.clientY + "px";
      });
      function end(e) {
        if (!dragging) { startX = 0; startY = 0; return; }
        var x = e.clientX, y = e.clientY;
        if (clone) clone.remove();
        tubeEl.style.opacity = "";
        startX = 0; startY = 0; dragging = false;
        suppressZoneClickUntil = Date.now() + 300;
        var t = document.elementFromPoint(x, y);
        var z = t && t.closest ? t.closest("[data-zone]") : null;
        if (z && z._handler) z._handler({ kind: "rotor-tube", slot: slot }, z);
        else L.toast("Drop missed — release the tube right on its target slot. Try again.");
      }
      tubeEl.addEventListener("pointerup", end);
      tubeEl.addEventListener("pointercancel", function () {
        if (clone) clone.remove(); tubeEl.style.opacity = ""; startX = 0; startY = 0; dragging = false;
      });
    }
    for (var i = 0; i < 6; i++) {
      (function (slot) {
        var ang = (slot * 60 - 90) * Math.PI / 180;
        var left = 50 + 36 * Math.cos(ang), top = 50 + 36 * Math.sin(ang);
        // Custom zone (not makeZone): tapping a loaded slot must SELECT that
        // tube for swapping, and makeZone's click handler only drops a
        // tap-selected rack item — it has no select-a-loaded-tube path.
        var z = el('<div data-zone="1" class="dropzone pl-zone rotor-slot"><span class="pl-zone-label">Slot ' + (slot + 1) + '</span><div class="rotor-tube">—</div><div class="zone-status">Empty</div></div>');
        z._slot = slot;
        z._handler = function (d, zone) { onRotorDrop(d, zone); };
        L.dropZone(z, function (data) { onRotorDrop(data, z); });
        z.addEventListener("click", function () {
          if (Date.now() < suppressZoneClickUntil) return;
          if (s.spinning) return L.toast("The rotor is spinning — wait for it to stop.");
          if (selected) {
            var sd = selected.data;
            clearRotorSelection();
            onRotorDrop(sd, z);
          } else if (s.slots[slot]) {
            selected = { data: { kind: "rotor-tube", slot: slot }, el: z };
            z.style.outline = "3px solid #2a7fff";
            L.toast("Selected Tube " + s.slots[slot].id + " in Slot " + (slot + 1) + " — tap another slot to swap it.");
          } else {
            L.toast("Tap a tube in the rack first, then tap this slot — or drag a tube here.");
          }
        });
        z.style.left = left + "%"; z.style.top = top + "%";
        zones.push(z);
        rotor.appendChild(z);
        enableTubeDrag(z.querySelector(".rotor-tube"), slot);
      })(i);
    }
    rotorWrap.appendChild(rotor);
    rotorWrap.appendChild(rotorStatus);
    benchScene.appendChild(rotorWrap);
    api.bench.appendChild(benchScene);
    function pairDiff(i) {
      var a = s.slots[i], b = s.slots[i + 3];
      if (!a || !b) return null;
      return Math.abs(a.mass - b.mass);
    }
    function refreshRotor() {
      var loaded = s.slots.filter(function (x) { return x; }).length;
      if (loaded === 0) rotorStatus.textContent = "Rotor empty — load all six tubes.";
      else if (loaded < 6) rotorStatus.textContent = loaded + " of 6 tubes loaded. Opposite slots must match: 1↔4, 2↔5, 3↔6.";
      else rotorStatus.textContent = "Rotor full. Check the balance, then spin.";
      api.setStep(loaded < 6 ? "Load all six tubes — opposite slots (1↔4, 2↔5, 3↔6) must have equal mass." : "Rotor full — press “Check balance”, then “Spin”.",
        "Equal mass opposite each other cancels the wobble. A 1.0 g tube opposite a 2.0 g tube is 1.0 g out of balance. Wrong spot? Tap a loaded tube, then tap another slot — or drag it there — to swap them.");
    }
    var checkBtn = btn("⚖️ Check balance", function () {
      var loaded = s.slots.filter(function (x) { return x; }).length;
      if (loaded < 6) return L.toast("Load all six tubes first.");
      var lines = [];
      for (var i = 0; i < 3; i++) {
        var d = pairDiff(i);
        lines.push("Slots " + (i + 1) + "↔" + (i + 4) + ": " + (d <= 0.1 ? "balanced ✓" : "OFF by " + d.toFixed(1) + " g ✗"));
      }
      rotorStatus.textContent = lines.join(" · ");
      L.toast(lines.every(function (l) { return /balanced/.test(l); }) ? "Balanced — safe to spin." : "Not balanced yet — swap tubes between slots.");
    });
    var spinBtn = btn("▶ Spin rotor", function () {
      if (s.spinning || api.finished) return;
      var loaded = s.slots.filter(function (x) { return x; }).length;
      if (loaded < 6) return L.toast("Load all six tubes first.");
      var bad = [];
      for (var i = 0; i < 3; i++) { var d = pairDiff(i); if (d > 0.1) bad.push("slots " + (i + 1) + "↔" + (i + 4) + " off by " + d.toFixed(1) + " g"); }
      if (bad.length) {
        s.failed++;
        rotor.classList.add("wobble");
        setTimeout(function () { rotor.classList.remove("wobble"); }, 1300);
        rotorStatus.textContent = "⚠️ WOBBLE! " + bad.join("; ") + ". Failed spin #" + s.failed + " — rebalance before spinning again.";
        api.setStep("That spin failed — the rotor wobbled. Swap tubes so opposite slots match.", "An unbalanced rotor vibrates and can damage bearings or break tubes. In a real lab you would stop it immediately.");
        return;
      }
      s.spinning = true;
      rotor.classList.add("spinning");
      rotorStatus.textContent = "Spinning at 4,000 rpm…";
      api.setStep("Spinning… the pellet is forming at the bottom of each tube.", "Centrifugal force pellets cells and debris; the liquid above (supernatant) stays clear.");
      setTimeout(function () {
        if (!document.contains(api.wrap) || api.finished) return;
        rotor.classList.remove("spinning");
        s.spinning = false;
        zones.forEach(function (z) { z.querySelector(".rotor-tube").textContent += " · pellet ✓"; });
        rotorStatus.textContent = "Spin complete — pellets formed in all six tubes. No wobble.";
        var score = Math.max(30, 100 - 20 * s.failed);
        finish(api, "Centrifuge Balancing", score,
          "Rotor balanced on the " + (s.failed === 0 ? "first try" : "try #" + (s.failed + 1)) + ": every opposite pair matched within 0.1 g (1↔4, 2↔5, 3↔6), so the spin ran smoothly at 4,000 rpm and pellets formed. " +
          (s.failed ? s.failed + " failed spin(s) cost points — each wobble is a real risk to the rotor and your samples. " : "") +
          "Rule for the real lab: never spin an odd tube alone — always load a matched balance tube opposite it.");
      }, 3000);
    });
    var resetBtn = btn("↺ Reset rotor", function () {
      if (s.spinning) return L.toast("Wait for the spin to finish.");
      s.slots = [null, null, null, null, null, null];
      zones.forEach(function (z, i) {
        z.querySelector(".zone-status").textContent = "Empty";
        z.querySelector(".rotor-tube").textContent = "—";
      });
      Object.keys(rackItems).forEach(function (id) { rackItems[id].style.display = ""; });
      refreshRotor();
    });
    api.controls.appendChild(checkBtn); api.controls.appendChild(spinBtn); api.controls.appendChild(resetBtn);
    api._showMe = function () {
      if (s.slots.filter(function (x) { return x; }).length < 6) { highlight(zones[s.slots.findIndex(function (x) { return !x; })]); api.hintEl.textContent = "Show me: drag a tube into an empty slot — and remember its opposite slot needs the same mass."; }
      else { highlight(checkBtn); api.hintEl.textContent = "Show me: press “Check balance” — it tells you which opposite pairs match before you risk a spin."; }
    };
    api.setStep("Load all six tubes — opposite slots (1↔4, 2↔5, 3↔6) must have equal mass.", "Equal mass opposite each other cancels the wobble. A 1.0 g tube opposite a 2.0 g tube is 1.0 g out of balance.");
    refreshRotor();
  }

  // ================= 9. SERIAL DILUTION & PLATING =================
  function gameDilution() {
    // Single source of truth: the stock concentration is generated ONCE here,
    // and the intro displays that same value — it can never disagree with
    // the "true concentration" the scoring compares against.
    var TRUE_CFU = [2.4e6, 4.2e7, 8.0e6, 1.5e7][Math.floor(Math.random() * 4)];
    function fmtCFU(x) { if (x >= 1e6) return (x / 1e6).toFixed(1) + " × 10⁶"; if (x >= 1e3) return (x / 1e3).toFixed(1) + " × 10³"; return String(Math.round(x)); }
    var api = shell("🧫 Serial Dilution & Plating", "Dilute an E. coli culture (stock " + fmtCFU(TRUE_CFU) + " CFU/mL) 10-fold, five times, then plate the countable dilution and calculate CFU/mL. Model: each transfer moves the chosen volume into 900 µL of broth; an unmixed tube transfers only half the expected cells. Assumption: cells are evenly mixed only after you mix; 100 µL is plated per plate.");
    api._gameId = "dilution";
    var s = { conc: [null, null, null, null, null], mixed: [false, false, false, false, false], unmixed: [false, false, false, false, false], wrongVol: [false, false, false, false, false], vol: 100, step: 0, phase: "dilute", plates: [], selectedPlate: -1 };
    debugState.dilution = { TRUE_CFU: TRUE_CFU, s: s, colonyCount: null };
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    var pipItem = makeItem("💉 Pipette — transfer (set volume below)", { kind: "pipette" });
    var plateItem = makeItem("🧫 Sterile agar plate", { kind: "plate" });
    itemsRow.appendChild(pipItem); itemsRow.appendChild(plateItem);
    benchScene.appendChild(itemsRow);
    // Volume selector
    var volRow = el('<div class="pl-panel"><strong>Transfer volume: </strong></div>');
    [50, 100, 200].forEach(function (v) {
      var b = btn(v + " µL" + (v === 100 ? " ✓ correct" : ""), function () {
        s.vol = v;
        volRow.querySelectorAll("button").forEach(function (x) { x.classList.remove("primary"); });
        b.classList.add("primary");
        L.toast("Pipette set to " + v + " µL." + (v === 100 ? " 100 µL into 900 µL is a 10-fold dilution." : " Careful — only 100 µL into 900 µL gives a 10-fold dilution."));
      }, v === 100 ? "primary" : "");
      volRow.appendChild(b);
    });
    benchScene.appendChild(volRow);
    // Dilution tubes
    var tubesRow = el('<div class="dil-tubes"></div>');
    var tubeZones = [];
    var tubeStatus = [];
    for (var i = 0; i < 5; i++) {
      (function (ti) {
        var z = makeZone("Tube " + (ti + 1) + " — 10⁻" + (ti + 1), function (d) {
          if (d.kind === "pipette") doTransfer(ti);
          else if (d.kind === "plate") doPlate(ti);
        });
        z.classList.add("dil-tube");
        z.innerHTML = '<span class="pl-zone-label">Tube ' + (ti + 1) + ' · 10⁻' + (ti + 1) + '</span>' +
          '<div class="tube-shape"><div class="tube-liquid" style="height:55%"></div></div>' +
          '<div class="zone-status">900 µL broth — empty</div>';
        tubeZones.push(z); tubeStatus.push(z.querySelector(".zone-status"));
        tubesRow.appendChild(z);
      })(i);
    }
    benchScene.appendChild(tubesRow);
    var mixBtn = btn("🌀 Mix last tube", function () {
      if (s.step === 0) return L.toast("Transfer into Tube 1 first.");
      // Mixing the last tube is still allowed after the phase flips to
      // plating — the player was told to mix after every transfer.
      var ti = s.step - 1;
      if (s.mixed[ti]) return L.toast("Tube " + (ti + 1) + " is already mixed.");
      s.mixed[ti] = true;
      tubeStatus[ti].textContent = "Mixed ✓ — uniform, ready for the next transfer.";
      api.setStep(s.step < 5 ? "Transfer " + s.vol + " µL into Tube " + (s.step + 1) + ", then mix." : "All five dilutions done — plate 100 µL from a dilution.",
        "Mixing makes the tube uniform, so the next 100 µL you take truly represents the dilution.");
    });
    api.controls.appendChild(mixBtn);
    var platesArea = el('<div class="plates-area"></div>');
    benchScene.appendChild(platesArea);
    var calcPanel = el('<div class="pl-panel" style="display:none"></div>');
    benchScene.appendChild(calcPanel);
    api.bench.appendChild(benchScene);
    function doTransfer(ti) {
      if (s.phase !== "dilute") return L.toast("Dilution is done — plate from a tube now.");
      if (ti !== s.step) return L.toast("Do the tubes in order — Tube " + (s.step + 1) + " is next.");
      if (ti > 0 && !s.mixed[ti - 1]) {
        // Unmixed source: the transfer carries only half the expected cells.
        s.unmixed[ti] = true;
      }
      var src = ti === 0 ? TRUE_CFU : s.conc[ti - 1];
      var factor = s.vol / (900 + s.vol);
      var nc = src * factor * (s.unmixed[ti] ? 0.5 : 1);
      s.conc[ti] = nc;
      s.mixed[ti] = false;
      if (s.vol !== 100) s.wrongVol[ti] = true;
      s.step++;
      tubeStatus[ti].textContent = "Filled (" + s.vol + " µL in) — NOT mixed yet" + (s.unmixed[ti] ? " · ⚠️ source was unmixed, so this tube is weaker than 10⁻" + (ti + 1) : "") + (s.wrongVol[ti] ? " · ⚠️ " + s.vol + " µL is not a 10-fold dilution!" : "");
      if (s.step === 5) {
        s.phase = "plate";
        api.setStep("All five dilutions done. Plate 100 µL: drag an agar plate onto a tube (or use the Plate buttons below).", "Plate a dilution you expect to land in the 30–300 colony range — too many and they merge, too few and the count is unreliable.");
        showPlateButtons();
      } else {
        api.setStep("Mix Tube " + ti + " — then transfer into Tube " + (s.step + 1) + ".", "If you skip mixing, the next transfer carries only half the cells it should.");
      }
    }
    function showPlateButtons() {
      var row = el('<div class="pl-panel"><strong>Plate 100 µL from: </strong></div>');
      for (var i = 0; i < 5; i++) {
        (function (ti) {
          row.appendChild(btn("Tube " + (ti + 1) + " (10⁻" + (ti + 1) + ")", function () { doPlate(ti); }));
        })(i);
      }
      platesArea.appendChild(row);
    }
    function colonyCount(ti) {
      var c = s.conc[ti] * 0.1; // 100 µL plated
      var jitter = 1 + (((ti * 37) % 11) - 5) / 100; // ±5%, deterministic per tube
      return Math.max(0, Math.round(c * jitter));
    }
    debugState.dilution.colonyCount = colonyCount;
    function doPlate(ti) {
      if (s.phase !== "plate") return L.toast("Finish all five dilutions first.");
      if (s.conc[ti] == null) return L.toast("Tube " + (ti + 1) + " is empty.");
      if (s.plates.length >= 3) return L.toast("You have already plated 3 plates — count one of them.");
      var count = colonyCount(ti);
      var plate = { tube: ti, dilution: ti + 1, count: count };
      s.plates.push(plate);
      var idx = s.plates.length - 1;
      var card = el('<div class="card plate-card"><h3>Plate ' + (idx + 1) + " — Tube " + (ti + 1) + " (10⁻" + (ti + 1) + ')</h3><p class="muted">Incubating… colonies appear in a few seconds.</p></div>');
      platesArea.appendChild(card);
      setTimeout(function () {
        if (!document.contains(api.wrap)) return;
        var dots = "";
        var show = Math.min(count, 300);
        for (var k = 0; k < show; k++) {
          var x = (k * 37) % 92, y = (k * 53) % 88;
          dots += '<span class="colony" style="left:' + x + "%;top:" + y + '%"></span>';
        }
        var note = count > 300 ? "<strong>Too many to count — a lawn.</strong> This dilution was too concentrated; pick a more dilute tube." :
          count < 30 ? "<strong>Only " + count + " colonies.</strong> Countable, but a low count is noisy — a plate with 30–300 is better." :
          "<strong>" + count + " colonies.</strong> In the countable 30–300 range — good plate to use.";
        card.innerHTML = '<h3>Plate ' + (idx + 1) + " — Tube " + (ti + 1) + " (10⁻" + (ti + 1) + ')</h3><div class="plate-dots">' + dots + "</div><p>" + note + "</p>";
        if (s.plates.length === 1) {
          calcPanel.style.display = "block";
          calcPanel.innerHTML = "";
          calcPanel.appendChild(el("<p><strong>Now calculate.</strong> Pick your best plate, count its colonies, and work out the original concentration: CFU/mL = colonies ÷ (volume plated in mL × dilution).</p>"));
          var row = el('<div class="row"></div>');
          var countInput = el('<input type="number" min="0" placeholder="Colonies counted" style="max-width:160px" aria-label="Colonies counted">');
          var cfuInput = el('<input type="number" min="0" placeholder="CFU/mL" style="max-width:200px" aria-label="CFU per mL">');
          row.appendChild(countInput); row.appendChild(cfuInput);
          row.appendChild(btn("Calculate CFU/mL", function () {
            var counted = parseFloat(countInput.value), cfu = parseFloat(cfuInput.value);
            if (!isFinite(counted) || !isFinite(cfu) || counted < 0 || cfu <= 0) return L.toast("Enter both numbers first — colonies counted, then your CFU/mL.");
            finishDilution(counted, cfu);
          }, "primary"));
          calcPanel.appendChild(row);
          calcPanel.appendChild(el('<p class="muted">Volume plated = 100 µL = 0.1 mL. Use the dilution of the plate you counted (e.g. 10⁻⁴ means × 10⁻⁴).</p>'));
          api.setStep("Count the colonies on your best plate, enter the count and your CFU/mL.", "Only the 30–300 range is reliable. Below 30 the sampling error is huge; above 300 colonies merge and you undercount.");
        }
      }, 2500);
    }
    function finishDilution(counted, cfu) {
      if (api.finished) return;
      // Score against the best plate the player actually made.
      var best = null;
      s.plates.forEach(function (p) { if (p.count >= 30 && p.count <= 300 && (!best || p.count > best.count)) best = p; });
      var ref = best || s.plates[0];
      if (!ref) return L.toast("Plate something first.");
      var countErr = Math.abs(counted - ref.count) / Math.max(1, ref.count);
      var ratio = cfu / TRUE_CFU;
      var score;
      if (ratio >= 0.75 && ratio <= 1.33) score = 100;
      else if (ratio >= 0.5 && ratio <= 2) score = 80;
      else if (ratio >= 0.25 && ratio <= 4) score = 60;
      else score = 40;
      if (countErr > 0.15) score = Math.min(score, 60);
      var notes = [];
      if (s.unmixed.some(function (x) { return x; })) notes.push("At least one tube was never mixed before the next transfer, so that tube (and everything after it) was weaker than the nominal dilution — that pulls a CFU estimate down.");
      if (s.wrongVol.some(function (x) { return x; })) notes.push("A transfer was not 100 µL into 900 µL, so that step was not a true 10-fold dilution — the dilution factors in your calculation were off.");
      if (countErr > 0.15) notes.push("Your colony count was more than 15% off the plate (" + ref.count + " colonies) — count carefully, or pick a plate in the 30–300 range.");
      if (!best) notes.push("None of your plates landed in the 30–300 countable range — next time, plate a different dilution.");
      finish(api, "Serial Dilution & Plating", score,
        "True concentration: " + fmtCFU(TRUE_CFU) + " CFU/mL. You counted " + counted + " colonies and calculated " + fmtCFU(cfu) + " CFU/mL" +
        " (your best plate: Plate from Tube " + (ref.tube + 1) + ", 10⁻" + ref.dilution + ", " + ref.count + " colonies). " +
        (notes.length ? notes.join(" ") : "Clean technique: every tube mixed, every transfer 100 µL into 900 µL, and a countable plate. That is exactly how a real CFU count works.") +
        " See also: Guided Experiment 10, Serial Dilution.");
    }
    api._showMe = function () {
      if (s.phase === "dilute") {
        if (s.step === 0) { highlight(pipItem); api.hintEl.textContent = "Show me: drag the pipette onto Tube 1 (100 µL into 900 µL = 10-fold), then press “Mix last tube”."; }
        else if (!s.mixed[s.step - 1]) { highlight(mixBtn); api.hintEl.textContent = "Show me: press “Mix last tube” before the next transfer — otherwise the next tube is weaker than it should be."; }
        else { highlight(pipItem); api.hintEl.textContent = "Show me: drag the pipette onto Tube " + (s.step + 1) + "."; }
      } else { highlight(plateItem); api.hintEl.textContent = "Show me: drag an agar plate onto a tube — aim for the dilution that should land in the 30–300 colony range."; }
    };
    api.setStep("Transfer 100 µL from the stock culture into Tube 1, then mix.", "100 µL into 900 µL is a 10-fold dilution. Mixing after every transfer is what makes the maths true.");
  }

  // ================= 10. BRADFORD STANDARD CURVE =================
  function gameBradford() {
    var api = shell("📊 Bradford Standard Curve", "Pipette BSA standards into cuvettes, add Bradford reagent, read A595 and find your unknown from the curve. Model: A595 = 0.05 + 0.85 × concentration (mg/mL), with ±0.015 reading noise; using the wrong pipette volume scales the absorbance by volume ÷ 100 µL. Assumption: the dye response is linear over 0–1 mg/mL.");
    api._gameId = "bradford";
    var STD = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
    var UNKNOWN = [0.35, 0.55, 0.75][Math.floor(Math.random() * 3)];
    var s = { vol: 100, filled: [null, null, null, null, null, null, null], volUsed: [null, null, null, null, null, null, null], reagent: [false, false, false, false, false, false, false], A: [null, null, null, null, null, null, null], read: false };
    debugState.bradford = { UNKNOWN: UNKNOWN, s: s };
    function noise(i) { return (((i * 13) % 7) - 3) * 0.005; } // deterministic ±0.015
    var benchScene = el('<div class="bench-scene"></div>');
    var itemsRow = el('<div class="bench-items"></div>');
    STD.forEach(function (c) {
      itemsRow.appendChild(makeItem("🧪 BSA " + c.toFixed(1) + " mg/mL", { kind: "standard", conc: c }));
    });
    itemsRow.appendChild(makeItem("🧪 Unknown sample", { kind: "unknown", conc: UNKNOWN }));
    itemsRow.appendChild(makeItem("🧪 Bradford reagent", { kind: "reagent" }));
    benchScene.appendChild(itemsRow);
    var volRow = el('<div class="pl-panel"><strong>Pipette volume per cuvette: </strong></div>');
    [50, 100, 200].forEach(function (v) {
      var b = btn(v + " µL" + (v === 100 ? " ✓ correct" : ""), function () {
        s.vol = v;
        volRow.querySelectorAll("button").forEach(function (x) { x.classList.remove("primary"); });
        b.classList.add("primary");
        L.toast("Pipette set to " + v + " µL." + (v === 100 ? "" : " Wrong volume changes the amount of protein — and the absorbance — in that cuvette."));
      }, v === 100 ? "primary" : "");
      volRow.appendChild(b);
    });
    benchScene.appendChild(volRow);
    var cuvRow = el('<div class="brad-cuvettes"></div>');
    var cuvZones = [], cuvStatus = [];
    var LABELS = STD.map(function (c) { return "Std " + c.toFixed(1); }).concat(["Unknown"]);
    for (var i = 0; i < 7; i++) {
      (function (ci) {
        var z = makeZone(LABELS[ci] + " cuvette", function (d) {
          if (s.read) return L.toast("Readings are done — check the curve below.");
          if (d.kind === "reagent") {
            if (s.filled[ci] == null) return L.toast("Fill this cuvette with a standard (or the unknown) first.");
            if (s.reagent[ci]) return L.toast("Reagent already added to this cuvette.");
            s.reagent[ci] = true;
            var cEl = z.querySelector(".cuvette-shape");
            if (cEl) { cEl.classList.add("brad"); cEl.querySelector(".cuvette-liquid").style.height = Math.min(90, 20 + (s.filled[ci] * 60)) + "%"; }
            cuvStatus[ci].textContent = "Reagent added ✓ — ready to read.";
            refreshSteps();
          } else {
            if (s.filled[ci] != null) return L.toast("This cuvette is already filled.");
            s.filled[ci] = d.conc; s.volUsed[ci] = s.vol;
            var lbl = d.kind === "unknown" ? "Unknown" : d.conc.toFixed(1) + " mg/mL";
            cuvStatus[ci].textContent = "Filled: " + lbl + " (" + s.vol + " µL)" + (s.vol !== 100 ? " · ⚠️ wrong volume!" : "") + " — add reagent.";
            refreshSteps();
          }
        });
        z.classList.add("bench-spec");
        z.innerHTML = '<span class="pl-zone-label">' + LABELS[ci] + '</span>' +
          '<div class="cuvette-shape"><div class="cuvette-liquid"></div></div>' +
          '<div class="zone-status">Empty — drop a vial here.</div>';
        cuvZones.push(z); cuvStatus.push(z.querySelector(".zone-status"));
        cuvRow.appendChild(z);
      })(i);
    }
    benchScene.appendChild(cuvRow);
    var readBtn = btn("📏 Read all A595", function () {
      if (s.read) return;
      for (var i = 0; i < 7; i++) {
        if (s.filled[i] == null) return L.toast("Fill every cuvette first.");
        if (!s.reagent[i]) return L.toast("Add Bradford reagent to every cuvette first.");
      }
      s.read = true;
      for (var j = 0; j < 7; j++) {
        s.A[j] = 0.05 + 0.85 * s.filled[j] * (s.volUsed[j] / 100) + noise(j);
      }
      showResults();
      api.setStep("Read your unknown off the curve and enter its concentration below.", "Find the unknown's A595 on the y-axis, go across to the fitted line, then down to the concentration.");
    });
    api.controls.appendChild(readBtn);
    var resultsArea = el('<div class="brad-results"></div>');
    benchScene.appendChild(resultsArea);
    api.bench.appendChild(benchScene);
    function linReg(xs, ys) {
      var n = xs.length, mx = 0, my = 0;
      xs.forEach(function (x) { mx += x; }); ys.forEach(function (y) { my += y; });
      mx /= n; my /= n;
      var sxy = 0, sxx = 0, syy = 0;
      for (var i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); syy += (ys[i] - my) * (ys[i] - my); }
      var slope = sxx ? sxy / sxx : 0, intercept = my - slope * mx;
      var r2 = (sxx && syy) ? (sxy * sxy) / (sxx * syy) : 0;
      return { slope: slope, intercept: intercept, r2: r2 };
    }
    function showResults() {
      var xs = STD.slice(), ys = STD.map(function (_, i) { return s.A[i]; });
      var fit = linReg(xs, ys);
      var rows = "";
      for (var i = 0; i < 7; i++) {
        // The unknown's true concentration stays hidden ("?") until the
        // player submits an estimate — printing it here gave the answer away.
        var concCell = (i === 6) ? '<span class="brad-unknown-conc">?</span>' : s.filled[i].toFixed(2);
        rows += "<tr><td>" + LABELS[i] + "</td><td>" + concCell + "</td><td>" + s.volUsed[i] + " µL</td><td>" + s.A[i].toFixed(3) + "</td></tr>";
      }
      // SVG scatter + fitted line (x: 0–1.1 mg/mL, y: 0–1.0 A)
      var W = 320, H = 220, ML = 36, MB = 28, MT = 10, MR = 10;
      function X(c) { return ML + (c / 1.1) * (W - ML - MR); }
      function Y(a) { return H - MB - (a / 1.0) * (H - MT - MB); }
      var pts = "";
      for (var k = 0; k < 6; k++) pts += '<circle cx="' + X(STD[k]).toFixed(1) + '" cy="' + Y(s.A[k]).toFixed(1) + '" r="5" fill="#46E8B1"/>';
      pts += '<circle cx="' + X(UNKNOWN).toFixed(1) + '" cy="' + Y(s.A[6]).toFixed(1) + '" r="6" fill="#F3B96B"/>';
      var y0 = fit.intercept, y1 = fit.slope * 1.1 + fit.intercept;
      var svg = '<svg viewBox="0 0 ' + W + " " + H + '" style="width:100%;max-width:420px;background:#0d1b26;border:1px solid var(--border);border-radius:10px">' +
        '<line x1="' + ML + '" y1="' + (H - MB) + '" x2="' + (W - MR) + '" y2="' + (H - MB) + '" stroke="#94A3B8"/>' +
        '<line x1="' + ML + '" y1="' + MT + '" x2="' + ML + '" y2="' + (H - MB) + '" stroke="#94A3B8"/>' +
        '<text x="150" y="' + (H - 6) + '" fill="#94A3B8" font-size="11">concentration (mg/mL)</text>' +
        '<text x="4" y="16" fill="#94A3B8" font-size="11">A595</text>' +
        '<line x1="' + X(0).toFixed(1) + '" y1="' + Y(y0).toFixed(1) + '" x2="' + X(1.1).toFixed(1) + '" y2="' + Y(y1).toFixed(1) + '" stroke="#2a7fff" stroke-width="2"/>' +
        pts + "</svg>";
      var offLine = [];
      STD.forEach(function (c, i) {
        var pred = fit.slope * c + fit.intercept;
        if (Math.abs(s.A[i] - pred) > 0.06) offLine.push("the " + c.toFixed(1) + " mg/mL standard (A595 " + s.A[i].toFixed(3) + " vs " + pred.toFixed(3) + " expected)");
      });
      resultsArea.innerHTML = "";
      resultsArea.appendChild(el("<h3>Standard curve</h3>"));
      resultsArea.appendChild(el('<table class="brad-table"><tr><th>Cuvette</th><th>Conc. (mg/mL)</th><th>Volume</th><th>A595</th></tr>' + rows + "</table>"));
      resultsArea.appendChild(el(svg));
      resultsArea.appendChild(el("<p><strong>Fit:</strong> A595 = " + fit.slope.toFixed(3) + " × conc + " + fit.intercept.toFixed(3) + " · R² = " + fit.r2.toFixed(3) + " (mint dots = standards, gold dot = unknown). " +
        (offLine.length ? "⚠️ Off the line: " + offLine.join("; ") + " — check the pipette volume used for those cuvettes." : "All standards sit on the line — clean pipetting.") + "</p>"));
      var row = el('<div class="row"></div>');
      var inp = el('<input type="number" step="0.01" min="0" placeholder="Unknown conc. (mg/mL)" style="max-width:220px" aria-label="Unknown concentration in mg per mL">');
      row.appendChild(inp);
      row.appendChild(btn("Check unknown", function () {
        var est = parseFloat(inp.value);
        if (!isFinite(est) || est < 0) return L.toast("Enter your estimate in mg/mL first.");
        // Now that the estimate is in, reveal the unknown's true value in the table.
        var unkCell = resultsArea.querySelector(".brad-unknown-conc");
        if (unkCell) unkCell.textContent = UNKNOWN.toFixed(2);
        var err = Math.abs(est - UNKNOWN) / UNKNOWN;
        var score = err <= 0.05 ? 100 : err <= 0.10 ? 85 : err <= 0.20 ? 65 : 40;
        finish(api, "Bradford Standard Curve", score,
          "True unknown: " + UNKNOWN.toFixed(2) + " mg/mL. You estimated " + est.toFixed(2) + " mg/mL (" + Math.round(err * 100) + "% off). " +
          "Fit: slope " + fit.slope.toFixed(3) + ", intercept " + fit.intercept.toFixed(3) + ", R² = " + fit.r2.toFixed(3) + ". " +
          (offLine.length ? "Your curve was pulled off by the pipetting error(s) above — with correct 100 µL volumes every standard lands on the line. " : "Clean curve, clean read. ") +
          "See also: Guided Experiment 8, Bradford Protein Assay.");
      }, "primary"));
      resultsArea.appendChild(row);
      resultsArea.appendChild(el('<p class="muted">Read the unknown off the curve: find its A595 (' + s.A[6].toFixed(3) + ') on the y-axis, go across to the line, then down to mg/mL.</p>'));
    }
    function refreshSteps() {
      var filled = s.filled.filter(function (x) { return x != null; }).length;
      var reag = s.reagent.filter(function (x) { return x; }).length;
      if (filled < 7) api.setStep("Fill all 7 cuvettes: 6 standards + the unknown (" + filled + "/7 filled).", "Use 100 µL per cuvette — the wrong volume changes that cuvette's absorbance.");
      else if (reag < 7) api.setStep("Add Bradford reagent to every cuvette (" + reag + "/7 done).", "The dye binds protein and turns blue — more protein, deeper blue, higher A595.");
      else api.setStep("All cuvettes ready — press “Read all A595”.", "The blank (0 mg/mL standard) sets the baseline; the curve turns absorbance into concentration.");
    }
    api._showMe = function () {
      if (s.read) { api.hintEl.textContent = "Show me: read the unknown's A595 off the fitted line — across from the gold dot, then down to mg/mL."; return; }
      var next = s.filled.findIndex(function (x) { return x == null; });
      if (next >= 0) { highlight(cuvZones[next]); api.hintEl.textContent = "Show me: fill the " + LABELS[next] + " cuvette next (drag its vial here)."; }
      else { highlight(readBtn); api.hintEl.textContent = "Show me: every cuvette has reagent — press “Read all A595”."; }
    };
    api.setStep("Fill all 7 cuvettes: 6 standards + the unknown (0/7 filled).", "Use 100 µL per cuvette — the wrong volume changes that cuvette's absorbance.");
  }

  // ================= 11. EQUIPMENT IDENTIFICATION =================
  // Five timed rounds (30 s each, 20 points per round, −5 per wrong pick).
  // Only instruments that exist in Labora appear; clues use the registry
  // descriptions and the instruments' own defined models. Rounds get
  // harder: descriptions first, then use-cases with no name given.
  var EQUIP_ID_ROUNDS = [
    { id: "microscope", name: "Microscope", icon: "🔬",
      clue: "Discipline: cell biology. “Compound light microscope — objectives, focus, illumination, stage and specimen identification.”",
      why: "Objectives, focus and specimens — that is the Microscope.",
      nudge: "Which instrument has objectives and a stage you move the specimen on?",
      options: ["Microscope", "Spectrophotometer", "Centrifuge", "pH Meter"] },
    { id: "pipette", name: "Micropipette", icon: "💉",
      clue: "Discipline: molecular biology. “P20 / P200 / P1000 air-displacement pipettes, with tip attachment and tube volumes.”",
      why: "P20 / P200 / P1000 with tips and tubes — that is the Micropipette.",
      nudge: "Which instrument is named by its volume range — P20, P200, P1000?",
      options: ["Micropipette", "Analytical Balance", "Vortex Mixer", "Gel Electrophoresis"] },
    { id: "spectro", name: "Spectrophotometer", icon: "🔬",
      clue: "You blanked with water, read A260 = 0.50, and want the DNA concentration from Beer–Lambert (A = ε·c·l). Which instrument did you just use?",
      why: "Blanking, absorbance and Beer–Lambert — that is the Spectrophotometer.",
      nudge: "Which instrument reads absorbance and turns it into concentration?",
      options: ["Spectrophotometer", "pH Meter", "Microscope", "Distillation Apparatus"] },
    { id: "centrifuge", name: "Centrifuge", icon: "⚖️",
      clue: "Your protocol says 10,000 ×g, but the rotor setting is in rpm. Which instrument turns rpm and rotor radius into relative centrifugal force (RCF = 1.118 × 10⁻⁵ × r × rpm²)?",
      why: "rpm and rotor radius into ×g — that is the Centrifuge.",
      nudge: "Which instrument spins tubes, where rpm alone does not define the force?",
      options: ["Centrifuge", "Vortex Mixer", "Water Bath", "Gram Staining"] },
    { id: "phmeter", name: "pH Meter", icon: "🧪",
      clue: "Two buffers first — pH 7.00 and pH 4.00 — then the sample. The readout is a slope in mV per pH unit, judged against the ideal Nernst slope of 59.16 mV/pH at 25 °C. Which instrument?",
      why: "Two-buffer calibration and a slope in mV/pH — that is the pH Meter.",
      nudge: "Which instrument is calibrated with buffers and reads a slope against the Nernst slope?",
      options: ["pH Meter", "Analytical Balance", "Spectrophotometer", "Titration"] }
  ];
  function gameEquipId() {
    var api = shell("🧰 Equipment Identification", "Five rounds, 30 seconds each. Read the clue, then drag the right instrument name onto the answer zone — or tap a name, then the zone, or use a Choose button. Rounds get harder: descriptions first, then use-cases only. Every instrument here exists in Labora.");
    api._gameId = "equip-id";
    var s = { round: 0, wrong: 0, score: 0, tLeft: 30 };
    debugState.equipId = { ROUNDS: EQUIP_ID_ROUNDS, s: s, options: null };
    var timerEl = el('<div class="pl-readout"></div>');
    var roundArea = el('<div class="equip-round"></div>');
    api.bench.appendChild(timerEl);
    api.bench.appendChild(roundArea);
    function refreshTimer() {
      timerEl.innerHTML = "Round <strong>" + (s.round + 1) + " of 5</strong> · Score so far: <strong>" + s.score + "</strong> · Time left: <strong>" + s.tLeft + " s</strong>";
    }
    var timer = regTimer(setInterval(tickTimer, 1000));
    debugState.equipId.tick = tickTimer; // test hook: one round-clock tick
    function tickTimer() {
      if (api.finished) return;
      s.tLeft -= 1;
      if (s.tLeft <= 0) timeoutRound();
      else refreshTimer();
    }
    function nextButton(label, fn) {
      var b = btn(label, fn, "primary");
      roundArea.appendChild(b);
      return b;
    }
    function timeoutRound() {
      var round = EQUIP_ID_ROUNDS[s.round];
      var panel = roundArea.querySelector(".pl-panel");
      if (panel) { panel.say("⏱ Time up — the answer was the <strong>" + round.name + "</strong>. " + round.why); if (panel.lock) panel.lock(); }
      s.wrong = 0;
      nextButton(s.round >= 4 ? "See results →" : "Next round →", advance);
      refreshTimer();
    }
    function advance() {
      if (s.round >= 4) { finishGame(); return; }
      s.round += 1; s.wrong = 0; s.tLeft = 30;
      renderRound();
    }
    function finishGame() {
      clearInterval(timer);
      var summary = "You scored " + s.score + " / 100 across five rounds (20 points per round, −5 per wrong pick, 0 if the 30 s ran out). " +
        "Rounds: Microscope, Micropipette, Spectrophotometer, Centrifuge, pH Meter — every clue came from that instrument's registry description or its defined model.";
      finish(api, "Equipment Identification", s.score, summary);
    }
    function renderRound() {
      var round = EQUIP_ID_ROUNDS[s.round];
      roundArea.innerHTML = "";
      var opts = round.options.map(function (n) {
        return { id: n.toLowerCase().replace(/[^a-z0-9]+/g, "-"), label: n, short: n, name: n };
      });
      debugState.equipId.options = opts;
      var panel = choicePanel("Round " + (s.round + 1) + " of 5 — " + round.clue, opts, function (opt, p) {
        if (opt.name === round.name) {
          var pts = Math.max(0, 20 - 5 * s.wrong);
          s.score += pts;
          p.say("✓ Correct — " + round.why + " (+" + pts + " points" + (s.wrong ? ", after " + s.wrong + " wrong pick" + (s.wrong > 1 ? "s" : "") : ", first try") + ").");
          p.lock();
          nextButton(s.round >= 4 ? "See results →" : "Next round →", advance);
          refreshTimer();
        } else {
          s.wrong += 1;
          p.say("✗ Not the " + opt.name + ". " + round.nudge + " (−5 points if you still get this round; " + Math.max(0, 20 - 5 * s.wrong) + " left for it.)");
        }
      });
      roundArea.appendChild(panel);
      api.setStep("Round " + (s.round + 1) + " of 5 — identify the instrument from the clue.", round.nudge);
      refreshTimer();
    }
    api._showMe = function () {
      var round = EQUIP_ID_ROUNDS[s.round];
      var chips = roundArea.querySelectorAll(".pl-item");
      for (var i = 0; i < chips.length; i++) {
        if (chips[i].textContent.indexOf(round.name) >= 0) highlight(chips[i]);
      }
      api.hintEl.textContent = "Show me: the answer is the " + round.name + " — drag its name onto the answer zone (or tap it, then tap the zone).";
    };
    renderRound();
  }

  // ================= 12. MEASUREMENT ACCURACY =================
  // Three tasks, one per instrument, each scored on accuracy against a
  // target. Every number comes from the instrument's defined model:
  // pipette ranges P20 2–20 / P200 20–200 / P1000 100–1000 µL; balance
  // capacity 220 g, readability 0.0001 g, defined item masses; pH
  // electrode offset +8 mV, true slope 57.5 mV/pH, ideal 59.16 mV/pH.
  var MEASURE_BALANCE_ITEMS = [
    { id: "boat", name: "Empty weighing boat", mass: 12.3456 },
    { id: "nacl", name: "Sodium chloride sample", mass: 2.5000 },
    { id: "paper", name: "Weighing paper", mass: 0.8500 },
    { id: "beaker", name: "Empty 100 mL beaker", mass: 45.6789 },
    { id: "glucose", name: "Glucose sample", mass: 5.0000 }
  ];
  function gameMeasure() {
    var api = shell("🎯 Measurement Accuracy", "Three bench tasks, one per instrument. Set each instrument as close to the target as you can — the score is the accuracy of what you actually deliver. Targets: a pipette volume, a balance mass of 2.5000 g of NaCl, and the pH of vinegar (2.40).");
    api._gameId = "measure";
    var TARGETS = [50, 150, 750];
    var targetVol = TARGETS[Math.floor(Math.random() * TARGETS.length)];
    var scores = { pipette: null, balance: null, ph: null };
    var notes = { pipette: "", balance: "", ph: "" };
    var s = { task: 0, model: "P200", vol: 100, pan: [], tare: 0, buffers: [], phRead: null };
    debugState.measure = { targetVol: targetVol, scores: scores, s: s };
    var taskArea = el('<div class="measure-tasks"></div>');
    var progEl = el('<div class="pl-readout"></div>');
    api.bench.appendChild(progEl);
    api.bench.appendChild(taskArea);
    function refreshProg() {
      function show(k) { return scores[k] == null ? "—" : scores[k] + " / 100"; }
      progEl.innerHTML = "Task <strong>" + (s.task + 1) + " of 3</strong> · Pipette: <strong>" + show("pipette") + "</strong> · Balance: <strong>" + show("balance") + "</strong> · pH meter: <strong>" + show("ph") + "</strong>";
    }
    function finishGame() {
      var total = Math.round((scores.pipette + scores.balance + scores.ph) / 3);
      var summary = "Pipette: " + notes.pipette + " Balance: " + notes.balance + " pH meter: " + notes.ph +
        " Overall score is the mean of the three tasks.";
      finish(api, "Measurement Accuracy", total, summary);
    }
    function nextBtn(label, fn) {
      var b = btn(label, fn, "primary");
      taskArea.appendChild(b);
      return b;
    }

    // --- Task 1: pipette ---
    function taskPipette() {
      taskArea.innerHTML = "";
      var panel = el('<div class="pl-panel"><p><strong>Task 1 — Pipette.</strong> Deliver exactly <strong>' + targetVol + ' µL</strong>. ' +
        "Pick the pipette model, set the dial, then aspirate and dispense. Ranges: P20 2–20 µL, P200 20–200 µL, P1000 100–1000 µL.</p></div>");
      taskArea.appendChild(panel);
      var modelRow = el('<div class="row"></div>');
      var modelBtns = {};
      ["P20", "P200", "P1000"].forEach(function (m) {
        var r = PIPETTE_RANGES[m];
        var b = btn(m + " (" + r[0] + "–" + r[1] + " µL)", function () {
          s.model = m;
          Object.keys(modelBtns).forEach(function (k) { modelBtns[k].classList.remove("primary"); });
          b.classList.add("primary");
          var nr = PIPETTE_RANGES[m];
          slider.min = nr[0]; slider.max = nr[1];
          s.vol = Math.max(nr[0], Math.min(nr[1], s.vol));
          slider.value = s.vol; num.value = s.vol;
          refreshDial();
        }, m === s.model ? "primary" : "");
        modelBtns[m] = b;
        modelRow.appendChild(b);
      });
      taskArea.appendChild(modelRow);
      var dial = el('<div class="pl-panel"><label>Volume dial: <strong class="vol-val">' + s.vol + ' µL</strong> (<span class="vol-model">P200</span>)</label><br>' +
        '<input type="range" min="20" max="200" step="1" value="100" class="vol-slider" style="width:260px;max-width:100%;"> ' +
        '<input type="number" min="2" max="1000" step="1" value="100" class="vol-num" style="max-width:110px" aria-label="Dial volume in microlitres"> µL ' +
        '<button type="button" class="btn vol-minus">−10</button> <button type="button" class="btn vol-plus">+10</button></div>');
      taskArea.appendChild(dial);
      var slider = dial.querySelector(".vol-slider");
      var num = dial.querySelector(".vol-num");
      function refreshDial() {
        dial.querySelector(".vol-val").textContent = s.vol + " µL";
        dial.querySelector(".vol-model").textContent = s.model;
      }
      slider.addEventListener("input", function () { s.vol = +slider.value; num.value = s.vol; refreshDial(); });
      num.addEventListener("input", function () {
        var v = parseFloat(num.value);
        if (!isFinite(v)) return;
        var r = PIPETTE_RANGES[s.model];
        s.vol = Math.max(r[0], Math.min(r[1], Math.round(v)));
        slider.value = s.vol; refreshDial();
      });
      dial.querySelector(".vol-minus").addEventListener("click", function () {
        var r = PIPETTE_RANGES[s.model];
        s.vol = Math.max(r[0], s.vol - 10); slider.value = s.vol; num.value = s.vol; refreshDial();
      });
      dial.querySelector(".vol-plus").addEventListener("click", function () {
        var r = PIPETTE_RANGES[s.model];
        s.vol = Math.min(r[1], s.vol + 10); slider.value = s.vol; num.value = s.vol; refreshDial();
      });
      var fb = el('<p class="pl-choice-fb"></p>');
      taskArea.appendChild(fb);
      var done = btn("💉 Aspirate & dispense", function () {
        var relErr = Math.abs(s.vol - targetVol) / targetVol;
        var score = scoreRelErr(relErr);
        scores.pipette = score;
        var inRange = pipetteInRange(s.model, targetVol);
        notes.pipette = "Target " + targetVol + " µL, delivered " + s.vol + " µL with the " + s.model +
          " (" + Math.round(relErr * 100) + "% off, " + score + " / 100)." +
          (inRange ? " The " + s.model + " covers the target." : " The " + s.model + " (" + PIPETTE_RANGES[s.model][0] + "–" + PIPETTE_RANGES[s.model][1] + " µL) cannot reach " + targetVol + " µL — pick the model whose range contains the target.");
        fb.innerHTML = (score === 100 ? "✓ Exact — " : score >= 75 ? "✓ Close — " : "✗ Off target — ") + notes.pipette;
        done.disabled = true;
        Object.keys(modelBtns).forEach(function (k) { modelBtns[k].disabled = true; });
        slider.disabled = true; num.disabled = true;
        s.task = 1; refreshProg();
        nextBtn("Next: balance →", taskBalance);
      }, "primary");
      taskArea.appendChild(done);
      api.setStep("Task 1 of 3 — deliver exactly " + targetVol + " µL with the pipette.", "Pick the model whose range contains the target, then set the dial to the target exactly.");
      refreshProg();
    }

    // --- Task 2: balance ---
    function taskBalance() {
      taskArea.innerHTML = "";
      var panel = el('<div class="pl-panel"><p><strong>Task 2 — Balance.</strong> Weigh out <strong>2.5000 g of NaCl</strong>. ' +
        "Drag items onto the pan (or tap an item, then the pan), tare the container, then weigh. Balance: capacity 220 g, readability 0.0001 g. " +
        "Defined masses: boat 12.3456 g, NaCl sample 2.5000 g, weighing paper 0.8500 g, beaker 45.6789 g, glucose 5.0000 g.</p></div>");
      taskArea.appendChild(panel);
      var itemsRow = el('<div class="bench-items"></div>');
      MEASURE_BALANCE_ITEMS.forEach(function (it) {
        itemsRow.appendChild(makeItem("⚖️ " + it.name + " (" + it.mass.toFixed(4) + " g)", { kind: "balance-item", item: it }));
      });
      taskArea.appendChild(itemsRow);
      var pan = makeZone("Pan — drop items here", function (d) {
        if (d.kind !== "balance-item" || !d.item) return L.toast("Drop a weighable item onto the pan.");
        if (s.pan.some(function (x) { return x.id === d.item.id; })) return L.toast(d.item.name + " is already on the pan.");
        s.pan.push(d.item);
        refreshPan();
      });
      pan.classList.add("pl-answer-zone");
      taskArea.appendChild(pan);
      var readout = el('<div class="pl-readout"></div>');
      taskArea.appendChild(readout);
      function gross() { var g = 0; s.pan.forEach(function (x) { g += x.mass; }); return g; }
      function refreshPan() {
        var g = gross();
        var st = pan.querySelector(".pl-zone-label");
        if (st) st.textContent = s.pan.length ? ("Pan: " + s.pan.map(function (x) { return x.name; }).join(", ")) : "Pan — drop items here";
        readout.innerHTML = "Gross: <strong>" + g.toFixed(4) + " g</strong> · Tare: <strong>" + s.tare.toFixed(4) + " g</strong> · Net: <strong>" + balanceNet(g, s.tare).toFixed(4) + " g</strong> (target 2.5000 g)";
      }
      var btnRow = el('<div class="row"></div>');
      MEASURE_BALANCE_ITEMS.forEach(function (it) {
        btnRow.appendChild(btn("Add " + it.name, function () { pan._handler({ kind: "balance-item", item: it }, pan); }));
      });
      taskArea.appendChild(btnRow);
      var fb = el('<p class="pl-choice-fb"></p>');
      taskArea.appendChild(fb);
      btnRow.appendChild(btn("⚖️ Tare (zero with container)", function () {
        s.tare = gross();
        fb.textContent = "Tared at " + s.tare.toFixed(4) + " g — the display now reads net mass only.";
        refreshPan();
      }));
      btnRow.appendChild(btn("↺ Remove all from pan", function () { s.pan = []; s.tare = 0; refreshPan(); }));
      var weighBtn = btn("📏 Weigh — record net mass", function () {
        if (!s.pan.length) return L.toast("Put something on the pan first.");
        var net = balanceNet(gross(), s.tare);
        var absErr = Math.abs(net - 2.5);
        var score = scoreAbsErr(absErr, [[0.0001, 100], [0.01, 90], [0.1, 70], [1, 50], [Infinity, 25]]);
        scores.balance = score;
        var hasBoat = s.pan.some(function (x) { return x.id === "boat"; });
        var hasNacl = s.pan.some(function (x) { return x.id === "nacl"; });
        notes.balance = "Net " + net.toFixed(4) + " g vs target 2.5000 g (" + score + " / 100)." +
          (score === 100 ? " Correct by difference: 14.8456 g gross − 12.3456 g tare = 2.5000 g." :
            (s.tare === 0 ? " You never tared — the net includes the container. Tare the boat first, then add the sample." :
              (!hasBoat ? " No container was tared — weigh the NaCl in the boat, tared." :
                (!hasNacl ? " The NaCl sample is not on the pan." : " The masses do not add up to 2.5000 g — check what is on the pan."))));
        fb.innerHTML = (score === 100 ? "✓ Exact — " : score >= 70 ? "✓ Close — " : "✗ Off target — ") + notes.balance;
        weighBtn.disabled = true;
        s.task = 2; refreshProg();
        nextBtn("Next: pH meter →", taskPH);
      }, "primary");
      taskArea.appendChild(weighBtn);
      api.setStep("Task 2 of 3 — weigh out 2.5000 g of NaCl.", "Put the boat on the pan, tare it, then add the NaCl sample — net is gross minus tare.");
      refreshPan(); refreshProg();
    }

    // --- Task 3: pH meter ---
    function taskPH() {
      taskArea.innerHTML = "";
      var panel = el('<div class="pl-panel"><p><strong>Task 3 — pH meter.</strong> Measure the pH of <strong>vinegar</strong> (true pH 2.40 in this model). ' +
        "Calibrate first: measure the pH 7.00 and pH 4.00 buffers, then the sample. Electrode: offset +8 mV, true slope 57.5 mV/pH; ideal Nernst slope 59.16 mV/pH at 25 °C. " +
        "With one buffer only, the slope is assumed ideal — your reading will be off.</p></div>");
      taskArea.appendChild(panel);
      var readout = el('<div class="pl-readout"></div>');
      taskArea.appendChild(readout);
      var fb = el('<p class="pl-choice-fb"></p>');
      taskArea.appendChild(fb);
      function refreshPH() {
        readout.innerHTML = "Buffers measured: <strong>" + (s.buffers.length ? s.buffers.map(function (b) { return "pH " + b.ph.toFixed(2) + " (" + b.mv.toFixed(1) + " mV)"; }).join(", ") : "none") + "</strong>" +
          (s.phRead == null ? "" : " · Vinegar reads: <strong>pH " + s.phRead.toFixed(2) + "</strong> (true pH 2.40)");
      }
      var row = el('<div class="row"></div>');
      [7, 4].forEach(function (ph) {
        row.appendChild(btn("🧪 Measure pH " + ph.toFixed(2) + " buffer", function () {
          if (s.buffers.some(function (b) { return b.ph === ph; })) return L.toast("pH " + ph.toFixed(2) + " buffer already measured.");
          var mv = phVoltage(ph);
          s.buffers.push({ ph: ph, mv: mv });
          fb.textContent = "pH " + ph.toFixed(2) + " buffer: electrode reads " + mv.toFixed(1) + " mV.";
          refreshPH();
        }));
      });
      var sampleBtn = btn("🧪 Measure the vinegar sample", function () {
        if (s.buffers.length === 0) return L.toast("Calibrate first — measure at least one buffer before the sample.");
        var vSample = phVoltage(2.40);
        var reading, method;
        if (s.buffers.length >= 2) {
          reading = phReadTwoPoint(s.buffers[0], s.buffers[1], vSample);
          method = "two-point calibration";
        } else {
          reading = phReadSingle(s.buffers[0], vSample);
          method = "single-point calibration (slope assumed ideal)";
        }
        s.phRead = reading;
        var absErr = Math.abs(reading - 2.40);
        var score = scoreAbsErr(absErr, [[0.001, 100], [0.05, 90], [0.15, 75], [0.3, 50], [Infinity, 25]]);
        scores.ph = score;
        refreshPH();
        notes.ph = "Vinegar reads pH " + reading.toFixed(2) + " vs true 2.40 (" + score + " / 100) with " + method + "." +
          (s.buffers.length >= 2 ? " Two-point calibration recovers the true slope (57.5 mV/pH) and offset (+8 mV), so the reading is exact." :
            " With one buffer the slope is assumed to be the ideal 59.16 mV/pH, but the real electrode slope is 57.5 mV/pH — measure a second buffer for a real calibration.");
        fb.innerHTML = (score === 100 ? "✓ Exact — " : score >= 75 ? "✓ Close — " : "✗ Off — ") + notes.ph;
        sampleBtn.disabled = true;
        s.task = 3; refreshProg();
        nextBtn("See results →", finishGame);
      }, "primary");
      row.appendChild(sampleBtn);
      taskArea.appendChild(row);
      api.setStep("Task 3 of 3 — measure the pH of vinegar.", "Measure both buffers first: a two-point calibration gives the true slope and offset.");
      refreshPH(); refreshProg();
    }
    api._showMe = function () {
      if (s.task === 0) { api.hintEl.textContent = "Show me: pick the pipette whose range contains " + targetVol + " µL, then set the dial to exactly " + targetVol + " µL."; }
      else if (s.task === 1) { api.hintEl.textContent = "Show me: put the boat on the pan, tare it, then add the NaCl sample — net = 14.8456 − 12.3456 = 2.5000 g."; }
      else { api.hintEl.textContent = "Show me: measure the pH 7.00 buffer, then the pH 4.00 buffer, then the vinegar sample."; }
    };
    taskPipette();
  }

  // ================= 13. MICROSCOPY IDENTIFICATION =================
  // Four specimens, the same labelled schematics as the Microscope
  // instrument (cheek cells, onion epidermis, Elodea leaf, Gram-stained
  // bacteria). Each round asks two things: identify the specimen, and
  // pick the objective for the field of view. Model: total magnification
  // = objective × 10× eyepiece; field of view ≈ 18,000 µm ÷ total
  // magnification (4× → 4,500 µm, 10× → 1,800 µm, 40× → 450 µm,
  // 100× → 180 µm); practical resolution ≈ 0.2 µm at 40×/100×, so
  // ~1 µm bacteria only resolve at high power. 12.5 points per answer.
  var MICRO_SPECIMENS = {
    cheek: {
      name: "Cheek cells (human)",
      hint: "Large, flat, irregular cells with one nucleus each — scraped from the inside of a cheek. No cell wall, no chloroplasts.",
      size: "about 60 µm across",
      svg: '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Cheek cells schematic"><rect width="300" height="300" fill="#f7f2df"/>' +
        '<polygon points="40,60 120,40 160,110 110,170 50,140" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
        '<polygon points="150,50 240,70 260,150 190,180 160,120" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
        '<polygon points="60,180 140,190 180,260 90,280 40,230" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
        '<polygon points="190,190 270,200 280,270 210,290 180,240" fill="#f3d9a4" stroke="#8a6d3b" stroke-width="2"/>' +
        '<circle cx="105" cy="105" r="14" fill="#b5533c"/><circle cx="205" cy="120" r="12" fill="#b5533c"/>' +
        '<circle cx="110" cy="235" r="13" fill="#b5533c"/><circle cx="230" cy="240" r="11" fill="#b5533c"/>' +
        '<text x="126" y="100" font-size="12" fill="#333">Nucleus</text>' +
        '<text x="60" y="60" font-size="12" fill="#333">Cell membrane</text>' +
        '<text x="150" y="270" font-size="12" fill="#333">Cytoplasm</text></svg>'
    },
    onion: {
      name: "Onion epidermis",
      hint: "Neat brick-like plant cells in rows, each with a cell wall and a nucleus — but no chloroplasts, so no green.",
      size: "about 100 µm long",
      svg: (function () {
        var s2 = '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Onion epidermis schematic"><rect width="300" height="300" fill="#f7f2df"/>';
        var x, y;
        for (y = 0; y < 5; y++) for (x = 0; x < 5; x++) {
          s2 += '<rect x="' + (20 + x * 52) + '" y="' + (25 + y * 50) + '" width="50" height="48" fill="#f2e7c9" stroke="#a08c5a" stroke-width="2"/>';
        }
        return s2 + '<ellipse cx="150" cy="150" rx="14" ry="9" fill="#b5533c"/>' +
          '<text x="172" y="146" font-size="12" fill="#333">Nucleus</text>' +
          '<text x="30" y="45" font-size="12" fill="#333">Cell wall</text>' +
          '<text x="200" y="270" font-size="12" fill="#333">Cytoplasm</text></svg>';
      })()
    },
    elodea: {
      name: "Elodea leaf",
      hint: "Plant leaf cells in rows, packed with green chloroplasts, with a large central vacuole pushing the cytoplasm to the edges.",
      size: "about 50 µm long",
      svg: (function () {
        var s2 = '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Elodea leaf schematic"><rect width="300" height="300" fill="#f7f2df"/>';
        var x, y;
        for (y = 0; y < 4; y++) for (x = 0; x < 4; x++) {
          s2 += '<rect x="' + (25 + x * 64) + '" y="' + (30 + y * 62) + '" width="62" height="60" fill="#dcecc8" stroke="#5a7d3a" stroke-width="2"/>';
        }
        var spots = [[60, 60], [110, 75], [160, 55], [220, 70], [80, 130], [140, 120], [200, 135], [250, 120], [70, 200], [130, 190], [190, 205], [240, 195], [100, 250], [170, 255], [230, 250]];
        spots.forEach(function (p) { s2 += '<ellipse cx="' + p[0] + '" cy="' + p[1] + '" rx="9" ry="6" fill="#3f7d2c"/>'; });
        return s2 + '<circle cx="150" cy="150" r="11" fill="#b5533c"/>' +
          '<text x="168" y="146" font-size="12" fill="#333">Nucleus</text>' +
          '<text x="60" y="50" font-size="12" fill="#333">Chloroplast</text>' +
          '<text x="200" y="285" font-size="12" fill="#333">Cell wall · Vacuole (centre)</text></svg>';
      })()
    },
    gram: {
      name: "Gram-stained bacteria",
      hint: "Tiny purple rods and round cocci — Gram-positive cells keep the purple crystal violet stain. Individual cells are only ~1 µm, so you need the 40× or 100× objective to see their shape.",
      size: "about 1 µm",
      svg: (function () {
        var s2 = '<svg viewBox="0 0 300 300" width="300" height="300" aria-label="Gram-stained bacteria schematic"><rect width="300" height="300" fill="#f7f2df"/>';
        var rods = [[50, 60, 20], [120, 50, -15], [200, 70, 35], [90, 120, 10], [170, 130, -25], [240, 140, 15], [60, 200, 30], [140, 210, -10], [210, 220, 20], [100, 260, 0], [180, 270, -30], [250, 250, 10]];
        rods.forEach(function (r) {
          s2 += '<g transform="rotate(' + r[2] + ' ' + r[0] + ' ' + r[1] + ')"><rect x="' + (r[0] - 16) + '" y="' + (r[1] - 6) + '" width="32" height="12" rx="6" fill="#6a3fb5"/></g>';
        });
        var cocci = [[90, 90], [150, 90], [230, 100], [60, 160], [200, 170], [120, 170], [260, 190], [90, 235], [170, 235], [240, 280], [40, 280]];
        cocci.forEach(function (p) { s2 += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="7" fill="#6a3fb5"/>'; });
        return s2 + '<text x="60" y="40" font-size="12" fill="#333">Rod (bacillus)</text>' +
          '<text x="190" y="110" font-size="12" fill="#333">Coccus</text>' +
          '<text x="120" y="290" font-size="12" fill="#333">Gram-positive — purple</text></svg>';
      })()
    }
  };
  var MICRO_ROUNDS = [
    { id: "cheek",
      objQ: "You are scanning the slide to find cells. Which objective gives the widest field of view?",
      obj: 4,
      objWhy: "The 4× objective gives 18,000 ÷ 40 = 4,500 µm across — the widest field, so dozens of ~60 µm cheek cells fit in one view while you scan." },
    { id: "onion",
      objQ: "You want to see the brick-like rows of cells across the tissue. Which objective frames about 1,800 µm across?",
      obj: 10,
      objWhy: "The 10× objective gives 18,000 ÷ 100 = 1,800 µm across — a whole row of ~100 µm onion cells fits in view, so the brick-like pattern is visible." },
    { id: "elodea",
      objQ: "You want one ~50 µm cell to fill the field of view so you can count its chloroplasts. Which objective?",
      obj: 100,
      objWhy: "The 100× objective gives 18,000 ÷ 1000 = 180 µm across — one ~50 µm Elodea cell fills a good part of the view, and its chloroplasts are large in the frame." },
    { id: "gram",
      objQ: "The cells are only ~1 µm. Which objective can actually resolve rods from cocci?",
      obj: 100,
      objWhy: "At 4× or 10× the practical resolution is too coarse for ~1 µm cells. At 100× the resolution is ~0.2 µm (the Abbe limit for visible light), so rods and cocci resolve — and the 180 µm field still holds many cells." }
  ];
  var MICRO_OBJECTIVES = [
    { id: "obj4", label: "4× objective (field ≈ 4,500 µm)", short: "4×", obj: 4 },
    { id: "obj10", label: "10× objective (field ≈ 1,800 µm)", short: "10×", obj: 10 },
    { id: "obj40", label: "40× objective (field ≈ 450 µm)", short: "40×", obj: 40 },
    { id: "obj100", label: "100× objective (field ≈ 180 µm)", short: "100×", obj: 100 }
  ];
  function gameMicroId() {
    var api = shell("🔍 Microscopy Identification", "Four specimens, two questions each. Identify the specimen from its labelled view, then pick the objective for the field of view. Total magnification = objective × 10× eyepiece; field of view ≈ 18,000 µm ÷ total magnification. 12.5 points per correct answer.");
    api._gameId = "micro-id";
    var order = ["cheek", "onion", "elodea", "gram"].sort(function () { return Math.random() - 0.5; });
    var s = { round: 0, score: 0 };
    debugState.microid = { order: order, s: s, current: null, options: null };
    var area = el('<div class="micro-round"></div>');
    api.bench.appendChild(area);
    function renderRound() {
      var round = MICRO_ROUNDS.filter(function (r) { return r.id === order[s.round]; })[0];
      var spec = MICRO_SPECIMENS[round.id];
      debugState.microid.current = round;
      area.innerHTML = "";
      var view = el('<div class="pl-panel"><p><strong>Specimen ' + (s.round + 1) + ' of 4.</strong> The cells in this view are ' + spec.size + '.</p><div class="ins-scope"><div class="ins-scope-inner">' + spec.svg + "</div></div></div>");
      area.appendChild(view);
      var specOpts = Object.keys(MICRO_SPECIMENS).map(function (id) {
        return { id: id, label: MICRO_SPECIMENS[id].name, short: MICRO_SPECIMENS[id].name, name: MICRO_SPECIMENS[id].name };
      });
      debugState.microid.options = specOpts;
      var q1 = choicePanel("<strong>What specimen is this?</strong> Look at the shape, the cell walls and the colour, then choose.", specOpts, function (opt, p) {
        if (opt.id === round.id) {
          s.score += 12.5;
          p.say("✓ Correct — this is <strong>" + spec.name + "</strong>. " + spec.hint);
        } else {
          p.say("✗ Not " + opt.name + ". Compare: " + MICRO_SPECIMENS[opt.id].hint + " This view shows something else — look again at the shape and colour.");
        }
        p.lock();
        renderObjQ(round, spec);
      });
      area.appendChild(q1);
      api.setStep("Specimen " + (s.round + 1) + " of 4 — identify it from the view.", "Cell walls? Chloroplasts? Purple rods? The shape and colour give it away.");
    }
    function renderObjQ(round, spec) {
      var q2 = choicePanel("<strong>" + round.objQ + "</strong> Field of view ≈ 18,000 µm ÷ (objective × 10).", MICRO_OBJECTIVES, function (opt, p) {
        if (opt.obj === round.obj) {
          s.score += 12.5;
          p.say("✓ Correct — " + round.objWhy);
        } else {
          var fov = Math.round(18000 / (opt.obj * 10));
          p.say("✗ " + opt.obj + "× gives a field of ≈ " + fov + " µm across. " + round.objWhy);
        }
        p.lock();
        var b = btn(s.round >= 3 ? "See results →" : "Next specimen →", function () {
          if (s.round >= 3) finishGame();
          else { s.round += 1; renderRound(); }
        }, "primary");
        area.appendChild(b);
      });
      area.appendChild(q2);
      api.setStep("Specimen " + (s.round + 1) + " of 4 — pick the objective for the field of view.", "Field of view ≈ 18,000 µm ÷ total magnification. Match the field to the job: scan wide, frame the tissue, or resolve ~1 µm cells.");
    }
    function finishGame() {
      var score = Math.round(s.score);
      var summary = "You scored " + score + " / 100 (12.5 points per correct answer, 8 answers). " +
        "Specimens: cheek cells (large flat cells, one nucleus, no wall), onion epidermis (brick-like rows, cell wall, no chloroplasts), Elodea leaf (green chloroplasts, vacuole), Gram-stained bacteria (purple ~1 µm rods and cocci). " +
        "Field of view ≈ 18,000 µm ÷ total magnification — 4×: 4,500 µm, 10×: 1,800 µm, 40×: 450 µm, 100×: 180 µm.";
      finish(api, "Microscopy Identification", score, summary);
    }
    api._showMe = function () {
      var round = debugState.microid.current;
      if (!round) return;
      api.hintEl.textContent = "Show me: this is " + MICRO_SPECIMENS[round.id].name + " — " + MICRO_SPECIMENS[round.id].hint + " The fitting objective is " + round.obj + "×.";
    };
    renderRound();
  }

  // ================= 14. GEL INTERPRETATION PUZZLE =================
  // A 3000 bp plasmid cut with restriction enzymes. Band positions use
  // the same gel migration model as the Gel game (95 − 38·log₁₀(bp/100)):
  // ladder 100/250/500/1000/2000 bp at 95/80/68/57/46; 3000 bp at 39.
  // EcoRI cuts once (linear 3000 bp — same position as uncut); BamHI
  // cuts twice (2000 + 1000 bp, which sum to 3000). Lane 5 was meant
  // to be a BamHI digest but looks exactly like the uncut plasmid.
  var GEL_PUZZLE_LANES = [
    { name: "Ladder", bands: [100, 250, 500, 1000, 2000] },
    { name: "Lane 2 — uncut plasmid", bands: [3000] },
    { name: "Lane 3 — EcoRI digest", bands: [3000] },
    { name: "Lane 4 — BamHI digest", bands: [2000, 1000] },
    { name: "Lane 5 — BamHI digest (?)", bands: [3000] }
  ];
  function gameGelPuzzle() {
    var api = shell("🧩 Gel Interpretation Puzzle", "A 3000 bp plasmid was digested with restriction enzymes and run on a gel. Ladder: 100, 250, 500, 1000, 2000 bp. Band positions follow the same migration model as the Gel game — smaller fragments run further. Answer three questions about the lanes.");
    api._gameId = "gel-puzzle";
    var s = { q: 0, score: 0 };
    debugState.gelpuzzle = { LANES: GEL_PUZZLE_LANES, s: s };
    var gelArea = el('<div class="gel-box" style="grid-column:1 / -1;"></div>');
    var lanesRow = el('<div class="gel-lanes"></div>');
    GEL_PUZZLE_LANES.forEach(function (lane, i) {
      var laneEl = el('<div class="gel-lane" data-lane="' + i + '"></div>');
      var html = "";
      lane.bands.forEach(function (bp) {
        html += '<div class="gel-band" style="top:' + gelMig(bp) + '%;"></div>';
        if (i === 0) html += '<div class="gel-band-label" style="top:' + Math.max(0, gelMig(bp) - 4) + '%;">' + bp + " bp</div>";
      });
      laneEl.innerHTML = html;
      lanesRow.appendChild(laneEl);
    });
    gelArea.appendChild(lanesRow);
    var namesRow = el('<div class="gel-lane-names" style="display:flex;gap:10px;justify-content:space-around;margin-top:6px;"></div>');
    GEL_PUZZLE_LANES.forEach(function (lane) {
      namesRow.appendChild(el('<div style="flex:1;max-width:120px;text-align:center;font-size:.8rem;">' + lane.name + "</div>"));
    });
    gelArea.appendChild(namesRow);
    gelArea.appendChild(el('<p class="muted">Ladder bands are labelled. Sample lanes are not — size them against the ladder. Migration: 100 bp → 95, 250 bp → 80, 500 bp → 68, 1000 bp → 57, 2000 bp → 46, 3000 bp → 39 (0–100 scale, top = 0).</p>'));
    api.bench.appendChild(gelArea);
    var qArea = el('<div class="gelpuzzle-q"></div>');
    api.bench.appendChild(qArea);
    function nextBtn(label, fn) {
      var b = btn(label, fn, "primary");
      qArea.appendChild(b);
      return b;
    }
    function askQ1() {
      s.q = 1;
      var opts = [
        { id: "lane2", label: "Lane 2 — uncut plasmid", short: "Lane 2", lane: 2 },
        { id: "lane3", label: "Lane 3 — EcoRI digest", short: "Lane 3", lane: 3 },
        { id: "lane4", label: "Lane 4 — BamHI digest", short: "Lane 4", lane: 4 },
        { id: "lane5", label: "Lane 5 — BamHI digest (?)", short: "Lane 5", lane: 5 }
      ];
      var p = choicePanel("<strong>Question 1 (30 points).</strong> Which lane holds the undigested (uncut) plasmid?", opts, function (opt, panel) {
        if (opt.lane === 2) {
          s.score += 30;
          panel.say("✓ Correct — Lane 2 is the uncut plasmid: a single band at the 3000 bp position (migration 39). Lane 5 looks identical, but Lane 5 was exposed to BamHI — it was <em>meant</em> to be cut.");
        } else if (opt.lane === 5) {
          panel.say("✗ Lane 5 looks the same as the uncut plasmid — and that is the point of Question 3. But Lane 5 was digested with BamHI, so it cannot be the uncut control. The uncut plasmid is Lane 2.");
        } else {
          panel.say("✗ Lane " + opt.lane + " is a digest, not the uncut plasmid. The uncut plasmid is a single band at the 3000 bp position — Lane 2.");
        }
        panel.lock();
        nextBtn("Question 2 →", askQ2a);
      });
      qArea.appendChild(p);
      api.setStep("Question 1 of 3 — find the undigested plasmid.", "The uncut plasmid is one band at 3000 bp. Which lane was never exposed to enzyme?");
    }
    function askQ2a() {
      s.q = 2;
      var opts = [
        { id: "lane2", label: "Lane 2 — uncut plasmid", short: "Lane 2", lane: 2 },
        { id: "lane3", label: "Lane 3 — EcoRI digest", short: "Lane 3", lane: 3 },
        { id: "lane4", label: "Lane 4 — BamHI digest", short: "Lane 4", lane: 4 },
        { id: "lane5", label: "Lane 5 — BamHI digest (?)", short: "Lane 5", lane: 5 }
      ];
      var p = choicePanel("<strong>Question 2a (20 points).</strong> Which lane shows a complete digest into two fragments?", opts, function (opt, panel) {
        if (opt.lane === 4) {
          s.score += 20;
          panel.say("✓ Correct — Lane 4 has two bands, so the plasmid was cut twice.");
        } else {
          panel.say("✗ Lane " + opt.lane + " has a single band — a plasmid cut once (or not at all) stays in one piece. Only Lane 4 shows two bands.");
        }
        panel.lock();
        nextBtn("Question 2b →", askQ2b);
      });
      qArea.appendChild(p);
      api.setStep("Question 2 of 3 — find the two-fragment digest.", "Two bands means two cuts. Which lane has two bands?");
    }
    function askQ2b() {
      var opts = [
        { id: "f2000-1000", label: "2000 bp + 1000 bp", short: "2000 + 1000 bp", frags: [2000, 1000] },
        { id: "f3000-1000", label: "3000 bp + 1000 bp", short: "3000 + 1000 bp", frags: [3000, 1000] },
        { id: "f1500-1500", label: "1500 bp + 1500 bp", short: "1500 + 1500 bp", frags: [1500, 1500] },
        { id: "f2000-500", label: "2000 bp + 500 bp", short: "2000 + 500 bp", frags: [2000, 500] }
      ];
      var p = choicePanel("<strong>Question 2b (20 points).</strong> What are the two fragment sizes in that lane? Size each band against the ladder — and check they add up to the 3000 bp plasmid.", opts, function (opt, panel) {
        if (opt.id === "f2000-1000") {
          s.score += 20;
          panel.say("✓ Correct — the upper band sits at the 2000 bp ladder position (migration 46) and the lower at 1000 bp (migration 57). 2000 + 1000 = 3000 bp, the whole plasmid — a complete digest.");
        } else {
          panel.say("✗ " + opt.label + " does not match the bands: the upper band lines up with the 2000 bp ladder band and the lower with the 1000 bp band — and the fragments must add up to the 3000 bp plasmid.");
        }
        panel.lock();
        nextBtn("Question 3 →", askQ3);
      });
      qArea.appendChild(p);
      api.setStep("Question 2 of 3 — size the two fragments.", "Compare each band with the ladder, and check the sizes add up to 3000 bp.");
    }
    function askQ3() {
      s.q = 3;
      var opts = [
        { id: "no-cut", label: "No — the enzyme didn't cut (e.g. inactive enzyme, wrong buffer, inhibitor)", short: "No — didn't cut", ok: true },
        { id: "yes-one", label: "Yes — one band means a complete digest", short: "Yes — complete", ok: false },
        { id: "yes-site", label: "Yes — BamHI has only one site in this plasmid", short: "Yes — one site", ok: false },
        { id: "no-runoff", label: "No — the DNA ran off the end of the gel", short: "No — ran off", ok: false }
      ];
      var p = choicePanel("<strong>Question 3 (30 points).</strong> Lane 5 was digested with BamHI but looks exactly like the uncut plasmid. Did the digest work?", opts, function (opt, panel) {
        if (opt.ok) {
          s.score += 30;
          panel.say("✓ Correct — Lane 5 is a single 3000 bp band, identical to the uncut plasmid, so BamHI did not cut at all. A complete digest would show the 2000 + 1000 bp bands of Lane 4. Likely causes: inactive enzyme, wrong buffer, or an inhibitor in the DNA prep.");
        } else if (opt.id === "yes-one") {
          panel.say("✗ One band does not mean a complete digest — it means the plasmid stayed in one piece. A complete BamHI digest of this plasmid gives two bands (2000 + 1000 bp), as in Lane 4.");
        } else if (opt.id === "yes-site") {
          panel.say("✗ BamHI has two sites here — Lane 4 proves it, with two fragments. If BamHI had one site, the digest would be a single linear 3000 bp band like Lane 3 (EcoRI) — but Lane 5 matches the <em>uncut</em> plasmid, which was never exposed to enzyme.");
        } else {
          panel.say("✗ Nothing ran off the gel — the ladder is complete down to 100 bp, and the 3000 bp band is well inside the gel. Lane 5 simply was not cut.");
        }
        panel.lock();
        nextBtn("See results →", finishGame);
      });
      qArea.appendChild(p);
      api.setStep("Question 3 of 3 — did the Lane 5 digest work?", "Compare Lane 5 with the uncut plasmid and with the working BamHI digest in Lane 4.");
    }
    function finishGame() {
      var summary = "Plasmid: 3000 bp. EcoRI cuts once, so Lane 3 is a single linear 3000 bp band at the same position as the uncut plasmid. BamHI cuts twice, so Lane 4 shows 2000 + 1000 bp (2000 + 1000 = 3000). Lane 5 is identical to the uncut plasmid, so its digest failed — inactive enzyme, wrong buffer or an inhibitor. You scored " + s.score + " / 100 (Q1 30, Q2 40, Q3 30).";
      finish(api, "Gel Interpretation Puzzle", s.score, summary);
    }
    api._showMe = function () {
      if (s.q === 1) api.hintEl.textContent = "Show me: the uncut plasmid is Lane 2 — the single 3000 bp band that was never exposed to enzyme.";
      else if (s.q === 2) api.hintEl.textContent = "Show me: Lane 4 has two bands — 2000 bp (migration 46) and 1000 bp (migration 57).";
      else api.hintEl.textContent = "Show me: Lane 5 matches the uncut plasmid exactly, so the digest did not work.";
    };
    askQ1();
  }

  // ================= 15. TROUBLESHOOTING MYSTERY =================
  // Three failed experiments. Each gives a story and a set of clues; the
  // player picks the most likely cause from the evidence. Every cause
  // and explanation is standard bench reasoning: a working positive
  // control rules out shared reagents, a clean melt curve rules out
  // primer-dimer, a clean no-template control rules out contamination,
  // and a standard-curve efficiency near 100% rules out bad chemistry.
  // 100/3 points per scenario (≈33.3).
  var TROUBLE_CASES = [
    { id: "pcr-noband", title: "No band after PCR",
      story: "You amplified a 700 bp fragment (30 cycles) and ran the products on a gel. Your lane is empty.",
      clues: [
        "The ladder is sharp and complete — the gel and the run worked.",
        "The positive control lane (same primers, known template) shows a bright 700 bp band.",
        "Your notes show the 1 µL addition came from the tube labelled “water”, not the template tube."
      ],
      options: [
        { id: "no-template", label: "Template DNA was never added", short: "No template", ok: true },
        { id: "primers-dead", label: "The primers have degraded", short: "Primers degraded", ok: false },
        { id: "anneal-high", label: "The annealing temperature was too high", short: "Annealing too high", ok: false },
        { id: "gel-backwards", label: "The gel was run backwards (wrong polarity)", short: "Gel backwards", ok: false }
      ],
      why: "The positive control rules out primers, cycler and gel: the same primers worked in the control lane, and the ladder ran correctly. A wrong annealing temperature or degraded primers would also have failed the control. The only difference is your tube — no template went in, so there was nothing to amplify." },
    { id: "qpcr-late", title: "qPCR Ct far too late",
      story: "Your gene of interest usually crosses threshold at Ct ≈ 22 with this input. Today it crossed at Ct 35.",
      clues: [
        "The melt curve has a single sharp peak at the expected Tm — one product, no primer-dimer.",
        "The no-template control is undetermined — no contamination.",
        "The standard curve efficiency is 98% (slope −3.36) — the chemistry is fine.",
        "Ct is 13 cycles late. Each 10-fold dilution shifts Ct by ≈ 3.3 cycles."
      ],
      options: [
        { id: "too-dilute", label: "The template is ~10⁴-fold too dilute", short: "Too dilute", ok: true },
        { id: "primer-dimer", label: "Primer-dimer is stealing the signal", short: "Primer-dimer", ok: false },
        { id: "wrong-channel", label: "The wrong fluorescence channel was read", short: "Wrong channel", ok: false },
        { id: "probe-dead", label: "The probe has degraded", short: "Probe degraded", ok: false }
      ],
      why: "13 cycles ÷ 3.3 cycles per 10-fold dilution ≈ 4 log₁₀ units — roughly 10⁴-fold less template than usual. Primer-dimer would show a second melt peak, contamination would show up in the no-template control, and bad chemistry would show up in the standard-curve efficiency. The reaction is fine; there is just far less template in it." },
    { id: "no-colonies", title: "No colonies after transformation",
      story: "You transformed E. coli with a plasmid carrying ampicillin resistance, plated on LB + ampicillin, and incubated overnight at 37 °C. No colonies.",
      clues: [
        "The same cells plated on LB without antibiotic grew a lawn — the cells are alive.",
        "A miniprep of the plasmid stock shows the expected band on a gel — the plasmid DNA is there.",
        "The water bath was never switched on, and the 42 °C, 45 s step has no tick in your protocol notes."
      ],
      options: [
        { id: "no-heatshock", label: "The heat shock was skipped, so the plasmid never entered the cells", short: "Heat shock skipped", ok: true },
        { id: "too-much-amp", label: "The ampicillin concentration was far too high", short: "Too much ampicillin", ok: false },
        { id: "lost-gene", label: "The plasmid lost its resistance gene", short: "Lost resistance gene", ok: false },
        { id: "too-cold", label: "The plates were incubated too cold", short: "Too cold", ok: false }
      ],
      why: "Cells are viable (lawn on plain LB) and the plasmid is intact (miniprep band), so neither the cells nor the DNA is the problem. Without the 42 °C heat shock the plasmid never crosses the cell membrane — no uptake means no resistance gene inside any cell, so nothing can grow on ampicillin. Too much ampicillin would still leave a few colonies, and a lost resistance gene would not match the miniprep band." }
  ];
  function gameTroubleshoot() {
    var api = shell("🕵️ Troubleshooting Mystery", "Three failed experiments, three sets of clues. Read the story and the clues, then drag the most likely cause onto the answer zone — or tap a cause, then the zone, or use a Choose button. Work by elimination: a clue that rules a cause out is as useful as one that points at it. About 33 points per case.");
    api._gameId = "troubleshoot";
    var s = { idx: 0, score: 0, correct: 0 };
    debugState.troubleshoot = { CASES: TROUBLE_CASES, s: s, current: null };
    var area = el('<div class="trouble-cases"></div>');
    api.bench.appendChild(area);
    function renderCase() {
      var c = TROUBLE_CASES[s.idx];
      debugState.troubleshoot.current = c;
      area.innerHTML = "";
      var story = el('<div class="pl-panel"><h3>Case ' + (s.idx + 1) + ' of 3 — ' + c.title + '</h3><p>' + c.story + '</p><p><strong>Clues:</strong></p><ul>' +
        c.clues.map(function (cl) { return "<li>" + cl + "</li>"; }).join("") + "</ul></div>");
      area.appendChild(story);
      var p = choicePanel("<strong>What is the most likely cause?</strong> Pick from the evidence — not from a guess.", c.options, function (opt, panel) {
        if (opt.ok) {
          s.score += 100 / 3; s.correct += 1;
          panel.say("✓ Correct — " + opt.label + ". " + c.why);
        } else {
          panel.say("✗ Not the most likely cause. " + c.why);
        }
        panel.lock();
        var b = btn(s.idx >= 2 ? "See results →" : "Next case →", function () {
          if (s.idx >= 2) finishGame();
          else { s.idx += 1; renderCase(); }
        }, "primary");
        area.appendChild(b);
      });
      area.appendChild(p);
      api.setStep("Case " + (s.idx + 1) + " of 3 — " + c.title + ".", "Eliminate first: which causes do the clues already rule out?");
    }
    function finishGame() {
      var score = Math.round(s.score);
      var summary = "You solved " + s.correct + " of 3 cases (" + score + " / 100). " +
        "Case 1 (no PCR band): the working positive control rules out primers, cycler and gel — the template was never added. " +
        "Case 2 (late qPCR Ct): 13 cycles late ÷ 3.3 cycles per 10-fold dilution ≈ 10⁴-fold too little template, with a clean melt curve, clean no-template control and 98% efficiency. " +
        "Case 3 (no colonies): viable cells and intact plasmid leave only uptake — the skipped heat shock.";
      finish(api, "Troubleshooting Mystery", score, summary);
    }
    api._showMe = function () {
      var c = debugState.troubleshoot.current;
      if (!c) return;
      var right = c.options.filter(function (o) { return o.ok; })[0];
      api.hintEl.textContent = "Show me: the most likely cause is “" + right.label + "”. " + c.why;
    };
    renderCase();
  }
  var GAMES_IMPL = {
    titration: gameTitration,
    pipette: gamePipette,
    gel: gameGel,
    spectro: gameSpectro,
    gram: gameGram,
    pcr: gamePCR,
    extraction: gameExtraction,
    centrifuge: gameCentrifuge,
    dilution: gameDilution,
    bradford: gameBradford,
    "equip-id": gameEquipId,
    measure: gameMeasure,
    "micro-id": gameMicroId,
    "gel-puzzle": gameGelPuzzle,
    troubleshoot: gameTroubleshoot
  };

  window.LaboraPlay = { render: render, open: openGame, _debug: function () { return debugState; },
    _models: { gelMig: gelMig, pipetteInRange: pipetteInRange, PIPETTE_RANGES: PIPETTE_RANGES, balanceNet: balanceNet, phVoltage: phVoltage, phReadTwoPoint: phReadTwoPoint, phReadSingle: phReadSingle, scoreRelErr: scoreRelErr, scoreAbsErr: scoreAbsErr } };
})();
