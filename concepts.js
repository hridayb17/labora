// Labora Lab Concepts — a browsable, searchable library of core lab
// concepts and techniques across every bio major Labora serves:
// molecular & cellular biology, microbiology, biochemistry, cell
// biology, genetics, biotechnology, organic/analytical chemistry,
// bioinformatics and pharmaceutical sciences.
//
// Honesty rules (same as the rest of Labora):
//   * Every formula is either one of Labora's own stated models
//     (instruments.js / analyze.js Toolkit) or a standard textbook
//     formula, and every worked example shows its substitution and
//     arithmetic so it can be checked. No invented numbers.
//   * `sim: true` means a Labora simulation, game, experiment or
//     animation teaches it, linked below. `sim: false` means there is
//     NO interactive simulation yet: the card says so plainly and
//     links only to the closest available tool, labelled as closest.
//   * This library indexes Molecular View and the Toolkit; it does not
//     duplicate them.
(function () {
  'use strict';
  var L = window.Labora;
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var DISCIPLINES = ['Molecular Biology', 'Genetics', 'Cell Biology', 'Microbiology', 'Biochemistry', 'Organic Chemistry', 'Analytical Chemistry', 'Bioinformatics', 'Environmental Science', 'Food Science', 'Pharmaceutical Sciences'];

  // Link kinds:
  //   instrument -> Virtual Lab instrument (LaboraInstruments.open)
  //   game       -> Play Lab game (LaboraPlay.open)
  //   experiment -> Guided experiment (LaboraExperiments.open)
  //   mol        -> Molecular View animation (LaboraAnalyze.openMol)
  //   toolkit    -> Scientific Toolkit calculator (scrolls to its card)
  //   section    -> a Labora section (nav + optional sub anchor)
  //   concept    -> another entry in this library
  var CONCEPTS = [
    {
      id: 'pipetting', title: 'Pipetting', kind: 'technique',
      disciplines: ['Molecular Biology', 'Microbiology', 'Biochemistry'],
      sim: true,
      summary: 'A micropipette moves small, exact volumes of liquid — microlitres, not millilitres. You pick a pipette whose range covers your volume (P20 for 2–20 µL, P200 for 20–200 µL, P1000 for 100–1000 µL), fit a fresh sterile tip, press to the first stop to draw liquid up, and press to the second stop to push it all out. The most common errors are using the wrong pipette for the volume, reusing a tip between samples, and releasing the plunger too fast, which pulls in air bubbles.',
      formula: null,
      links: [
        { type: 'instrument', id: 'pipette', label: 'Micropipette instrument →' },
        { type: 'game', id: 'pipette', label: 'Play the Micropipette game →' }
      ],
      related: ['dilutions', 'aseptic', 'measurement']
    },
    {
      id: 'aseptic', title: 'Aseptic technique', kind: 'technique',
      disciplines: ['Microbiology', 'Molecular Biology', 'Cell Biology'],
      sim: false,
      summary: 'Aseptic technique is the set of habits that keeps cultures sterile and keeps you safe: work near a flame or in a hood, open tubes and plates only as long as needed, never set a cap or lid down on the bench, flame bottle necks before and after pouring, and use a fresh sterile tip or loop for every transfer. Contamination rarely announces itself — a plate that grows something unexpected days later is usually a technique failure from day one.',
      formula: null,
      links: [
        { type: 'game', id: 'gram', label: 'Closest: Gram Staining game (sterile handling) →' },
        { type: 'game', id: 'extraction', label: 'Closest: DNA Extraction game →' }
      ],
      related: ['gram', 'growth-curve', 'safety']
    },
    {
      id: 'dilutions', title: 'Dilutions & molarity', kind: 'technique',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry', 'Analytical Chemistry', 'Molecular Biology', 'Microbiology', 'Organic Chemistry'],
      sim: true,
      summary: 'Molarity is moles of solute per litre of solution: M = moles ÷ volume (L). A dilution keeps the number of moles the same while the volume grows, so C₁V₁ = C₂V₂: stock concentration × stock volume = target concentration × final volume. A 10-fold serial dilution repeats a 1-in-10 step, so after n steps the dilution factor is 10⁻ⁿ.',
      formula: {
        label: 'M = moles ÷ volume (L) · C₁V₁ = C₂V₂',
        expr: 'M = n ÷ V',
        example: 'Worked example: make 50 mL of a 1× solution from a 10× stock. V₁ = C₂V₂ ÷ C₁ = (1 × 50) ÷ 10 = 5.0 mL of stock, then add diluent to 50 mL (45.0 mL). For molarity: 0.5 mol in 250 mL is 0.5 ÷ 0.250 L = 2.00 M.'
      },
      links: [
        { type: 'toolkit', id: 'dilution', label: 'Dilution calculator (C₁V₁ = C₂V₂) →' },
        { type: 'toolkit', id: 'molarity', label: 'Molarity calculator →' },
        { type: 'toolkit', id: 'serial', label: 'Serial dilution calculator →' },
        { type: 'game', id: 'dilution', label: 'Play Serial Dilution & Plating →' },
        { type: 'experiment', id: 'dilution', label: 'Serial Dilution experiment →' }
      ],
      related: ['serial-cfu', 'stoichiometry', 'standard-curves']
    },
    {
      id: 'spectro', title: 'Spectrophotometry & Beer–Lambert', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry', 'Molecular Biology', 'Analytical Chemistry'],
      sim: true,
      summary: 'A spectrophotometer shines light of one wavelength through a sample and measures how much is absorbed. Beer–Lambert says absorbance A = ε × c × l: absorbance is proportional to concentration (c) when the extinction coefficient (ε) and path length (l, usually 1 cm) are fixed. You always blank first — with the same solvent and cuvette — so the reading is the sample alone, not the solvent. For double-stranded DNA, A₂₆₀ = 1.0 is about 50 µg/mL.',
      formula: {
        label: 'Beer–Lambert: A = ε × c × l · DNA: conc ≈ A₂₆₀ × 50 µg/mL',
        expr: 'A = ε · c · l',
        example: 'Worked example: a DNA sample reads A₂₆₀ = 0.75. Concentration ≈ 0.75 × 50 = 37.5 µg/mL. The same reading on the Spectrophotometer instrument gives A = 0.75 and 37.5 µg/mL.'
      },
      links: [
        { type: 'instrument', id: 'spectro', label: 'Spectrophotometer instrument →' },
        { type: 'mol', id: 'spectro', label: 'See it in Molecular View →' },
        { type: 'toolkit', id: 'beer', label: 'Beer–Lambert calculator →' },
        { type: 'toolkit', id: 'a260', label: 'DNA purity & concentration calculator →' }
      ],
      related: ['dna-purity', 'standard-curves', 'ir', 'nmr']
    },
    {
      id: 'gel', title: 'Gel electrophoresis', kind: 'technique',
      disciplines: ['Molecular Biology', 'Genetics', 'Biochemistry'],
      sim: true,
      summary: 'DNA is negatively charged, so in an electric field it moves toward the positive electrode. An agarose gel is a mesh: small fragments thread through it easily and travel far, large fragments get tangled and stay near the well. Distance travelled depends on fragment size, not on how much DNA was loaded. A ladder lane — fragments of known size — is the ruler: measure a band’s distance, compare it with the ladder, and estimate its size by log-linear interpolation.',
      formula: {
        label: 'Labora model: distance ≈ 95 − 38 · log₁₀(size in bp ÷ 100)',
        expr: 'distance ≈ 95 − 38·log₁₀(bp/100)',
        example: 'Worked example: a 1,000 bp fragment travels about 95 − 38 × log₁₀(10) = 95 − 38 = 57 units, while a 100 bp fragment travels 95 − 0 = 95 units — the smaller fragment goes further, as it should.'
      },
      links: [
        { type: 'instrument', id: 'gel', label: 'Gel Electrophoresis instrument →' },
        { type: 'game', id: 'gel', label: 'Play the Gel Electrophoresis game →' },
        { type: 'mol', id: 'gel', label: 'See it in Molecular View →' },
        { type: 'experiment', id: 'pcrgel', label: 'PCR & Gel experiment →' },
        { type: 'section', nav: 'analyse', sub: 'gel-scan', label: 'Gel Scan — analyse a real gel photo →' }
      ],
      related: ['pcr', 'dna-purity', 'restriction']
    },
    {
      id: 'pcr', title: 'PCR, qPCR & Ct', kind: 'concept',
      disciplines: ['Molecular Biology', 'Genetics', 'Microbiology'],
      sim: true,
      summary: 'PCR copies a chosen DNA target: each cycle denatures the double strand, anneals primers, and extends them, roughly doubling the copies. Ideal copies after n cycles ≈ N₀ × (1+E)ⁿ, where E is the efficiency (1.0 = exact doubling). Real PCR plateaus in late cycles as reagents run out. In quantitative PCR (qPCR) the Ct (threshold cycle) is the cycle where fluorescence first rises above background — a lower Ct means more starting template. Relative quantification compares a gene’s Ct with a reference gene’s Ct (the ΔΔCt method).',
      formula: {
        label: 'Copies after n cycles ≈ N₀ × (1+E)ⁿ',
        expr: 'N ≈ N₀·(1+E)ⁿ',
        example: 'Worked example: start with 100 copies, efficiency 1.0, 30 cycles: 100 × 2³⁰ = 100 × 1,073,741,824 ≈ 1.07 × 10¹¹ copies. In qPCR, a sample with Ct = 18 started with roughly 16× more template than one with Ct = 22, because 2⁽²²⁻¹⁸⁾ = 16.'
      },
      links: [
        { type: 'instrument', id: 'pcr', label: 'PCR / Thermal Cycler instrument →' },
        { type: 'game', id: 'pcr', label: 'Play the PCR Setup game →' },
        { type: 'mol', id: 'pcr', label: 'See it in Molecular View →' },
        { type: 'experiment', id: 'qpcr', label: 'Quantitative PCR experiment →' },
        { type: 'toolkit', id: 'ddct', label: 'ΔΔCt calculator →' }
      ],
      related: ['dna-purity', 'gel', 'central-dogma']
    },
    {
      id: 'dna-purity', title: 'DNA purity — A₂₆₀/A₂₈₀', kind: 'concept',
      disciplines: ['Molecular Biology', 'Biochemistry', 'Genetics'],
      sim: true,
      summary: 'DNA absorbs most strongly at 260 nm and protein at 280 nm, so the A₂₆₀/A₂₈₀ ratio reports purity: pure double-stranded DNA is about 1.8. Below ~1.7 suggests protein contamination; above ~2.0 suggests RNA contamination. Concentration comes from the A₂₆₀ alone: about 50 µg/mL per absorbance unit for dsDNA, times any dilution factor. A ratio never proves the DNA is intact — that is what a gel is for.',
      formula: {
        label: 'Conc ≈ A₂₆₀ × 50 × dilution (ng/µL) · Ratio = A₂₆₀ ÷ A₂₈₀',
        expr: 'conc ≈ A₂₆₀ × 50 × dilution',
        example: 'Worked example: A₂₆₀ = 0.85, A₂₈₀ = 0.46. Concentration ≈ 0.85 × 50 = 42.5 ng/µL; ratio = 0.85 ÷ 0.46 = 1.85 — pure dsDNA.'
      },
      links: [
        { type: 'instrument', id: 'spectro', label: 'Spectrophotometer instrument →' },
        { type: 'experiment', id: 'purity', label: 'DNA Purity experiment →' },
        { type: 'toolkit', id: 'a260', label: 'DNA purity & concentration calculator →' }
      ],
      related: ['spectro', 'gel', 'pcr']
    },
    {
      id: 'rcf', title: 'Centrifugation & RCF', kind: 'concept',
      disciplines: ['Molecular Biology', 'Biochemistry', 'Microbiology', 'Cell Biology'],
      sim: true,
      summary: 'A centrifuge spins samples so dense material pellets. The force is the relative centrifugal force (RCF), in “× g” — and rpm alone does not define it: the rotor radius matters just as much. RCF = 1.118 × 10⁻⁵ × r × rpm², with r in centimetres. Two rotors at the same rpm give different forces if their radii differ, which is why protocols report × g, not rpm. A rotor must always be balanced: equal masses opposite each other, or it wobbles and can be damaged.',
      formula: {
        label: 'RCF = 1.118 × 10⁻⁵ × r × rpm² (r in cm)',
        expr: 'RCF = 1.118×10⁻⁵ · r · rpm²',
        example: 'Worked example: r = 10 cm, 10,000 rpm. RCF = 1.118 × 10⁻⁵ × 10 × 10,000² = 1.118 × 10⁻⁵ × 10 × 10⁸ = 11,180 × g.'
      },
      links: [
        { type: 'instrument', id: 'centrifuge', label: 'Centrifuge instrument →' },
        { type: 'game', id: 'centrifuge', label: 'Play Centrifuge Balancing →' },
        { type: 'toolkit', id: 'rcf', label: 'RCF calculator →' }
      ],
      related: ['growth-curve', 'pipetting', 'measurement']
    },
    {
      id: 'microscopy', title: 'Microscopy & magnification', kind: 'technique',
      disciplines: ['Cell Biology', 'Microbiology', 'Molecular Biology'],
      sim: true,
      summary: 'A compound light microscope multiplies the objective magnification by the 10× eyepiece: a 40× objective gives 400× total. As magnification rises, the field of view shrinks — field diameter ≈ 18,000 µm ÷ total magnification — and the resolution limit for visible light is about 0.2 µm (the Abbe limit): structures closer than that blur together no matter how much you magnify. Focus, illumination and a thin, well-lit specimen matter more than magnification alone.',
      formula: {
        label: 'Total magnification = objective × 10 · Field of view ≈ 18,000 µm ÷ total magnification',
        expr: 'mag = objective × 10',
        example: 'Worked example: 40× objective → 400× total. Field of view ≈ 18,000 ÷ 400 = 45 µm across — about the width of a few cheek cells.'
      },
      links: [
        { type: 'instrument', id: 'microscope', label: 'Microscope instrument →' },
        { type: 'mol', id: 'microscopy', label: 'See it in Molecular View →' },
        { type: 'game', id: 'gram', label: 'Use the microscope in Gram Staining →' }
      ],
      related: ['gram', 'aseptic', 'measurement']
    },
    {
      id: 'gram', title: 'Gram staining', kind: 'technique',
      disciplines: ['Microbiology', 'Cell Biology'],
      sim: true,
      summary: 'Gram staining separates bacteria by cell-wall structure. Crystal violet stains all cells purple; iodine fixes the dye; the decolorizer (alcohol/acetone) washes it out of Gram-negative cells, whose thin peptidoglycan layer and outer membrane cannot hold it, but not out of Gram-positive cells, whose thick peptidoglycan traps it; safranin then counterstains the decolorized Gram-negatives pink. The decolorizer step is the timed, decisive one: too short and Gram-negatives stay purple; too long and Gram-positives turn pink.',
      formula: null,
      links: [
        { type: 'game', id: 'gram', label: 'Play the Gram Staining game →' },
        { type: 'experiment', id: 'gram', label: 'Gram Staining experiment →' },
        { type: 'mol', id: 'microscopy', label: 'See the cells in Molecular View →' }
      ],
      related: ['microscopy', 'aseptic', 'growth-curve']
    },
    {
      id: 'enzyme', title: 'Enzyme kinetics', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry', 'Molecular Biology'],
      sim: true,
      summary: 'Enzyme rate rises with substrate concentration and then levels off as the enzyme saturates. Michaelis–Menten describes it: v = Vmax × [S] ÷ (Km + [S]). Vmax is the fastest rate (all enzyme busy); Km is the substrate concentration at half Vmax, and a low Km means the enzyme binds its substrate tightly. At [S] = Km the rate is exactly Vmax/2. The model assumes steady state, one substrate, no inhibition, and far more substrate than enzyme.',
      formula: {
        label: 'Michaelis–Menten: v = Vmax·[S] ÷ (Km + [S])',
        expr: 'v = Vmax·[S] / (Km + [S])',
        example: 'Worked example: Vmax = 100 µM/min, Km = 2 mM, [S] = 2 mM. v = 100 × 2 ÷ (2 + 2) = 50 µM/min — half of Vmax, as expected at [S] = Km.'
      },
      links: [
        { type: 'instrument', id: 'enzyme', label: 'Enzyme Kinetics instrument →' },
        { type: 'mol', id: 'enzyme', label: 'See it in Molecular View →' },
        { type: 'experiment', id: 'enzyme', label: 'Enzyme Kinetics experiment →' }
      ],
      related: ['spectro', 'standard-curves', 'mechanisms']
    },
    {
      id: 'standard-curves', title: 'Standard curves', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry', 'Analytical Chemistry', 'Molecular Biology', 'Microbiology'],
      sim: true,
      summary: 'A standard curve turns a raw reading into a concentration. You measure known standards, plot reading against concentration, fit a straight line (least-squares: y = mx + b), and read unknowns off the line. The fit quality is R² — near 1.0 means the points sit on the line. The curve only works inside the range of the standards: an unknown brighter than your brightest standard must be diluted and re-read, not extrapolated.',
      formula: {
        label: 'Least-squares line: y = m·x + b · Unknown: x = (y − b) ÷ m',
        expr: 'x = (y − b) / m',
        example: 'Worked example: BSA standards give a line of A₅₉₅ = 0.75 × conc (mg/mL). An unknown reading A₅₉₅ = 0.38 gives conc = 0.38 ÷ 0.75 = 0.51 mg/mL.'
      },
      links: [
        { type: 'game', id: 'bradford', label: 'Play Bradford Standard Curve →' },
        { type: 'experiment', id: 'bradford', label: 'Bradford Protein Assay experiment →' },
        { type: 'instrument', id: 'spectro', label: 'Spectrophotometer instrument →' },
        { type: 'toolkit', id: 'beer', label: 'Beer–Lambert calculator →' }
      ],
      related: ['spectro', 'dilutions', 'measurement']
    },
    {
      id: 'growth-curve', title: 'Bacterial growth curves', kind: 'concept',
      disciplines: ['Microbiology', 'Biochemistry'],
      sim: false,
      summary: 'Bacteria in a closed culture pass through four phases: lag (adjusting, little division), log or exponential (dividing at a constant maximum rate), stationary (growth stops as nutrients run out), and death (cells die faster than they divide). OD₆₀₀ tracks growth in real time because the culture scatters more light as it gets denser — but it cannot tell live cells from dead ones, and it stops being proportional to cell number above an OD₆₀₀ of about 1.0. During log phase the specific growth rate is μ = ln(OD₂/OD₁) ÷ (t₂ − t₁), and the doubling time is ln(2) ÷ μ.',
      formula: {
        label: 'μ = ln(OD₂ ÷ OD₁) ÷ (t₂ − t₁) · Doubling time = ln(2) ÷ μ',
        expr: 'td = ln(2) / μ',
        example: 'Worked example (from the sample microbiology manual): OD₆₀₀ rises from 0.20 at 60 min to 0.80 at 120 min. μ = ln(4) ÷ 60 = 1.386 ÷ 60 = 0.0231 per min; doubling time = 0.693 ÷ 0.0231 = 30 minutes.'
      },
      links: [
        { type: 'game', id: 'dilution', label: 'Closest: Serial Dilution & Plating game (viable counts) →' },
        { type: 'experiment', id: 'dilution', label: 'Closest: Serial Dilution experiment →' },
        { type: 'section', nav: 'manuals', label: 'Closest: sample microbiology manual (growth curve) →' }
      ],
      related: ['serial-cfu', 'aseptic', 'gram']
    },
    {
      id: 'serial-cfu', title: 'Serial dilution & CFU counting', kind: 'technique',
      disciplines: ['Microbiology', 'Molecular Biology'],
      sim: true,
      summary: 'To count viable cells you dilute the culture in ten-fold steps, spread a known volume of a dilution on agar, and count the colonies — each colony grew from one viable cell (a colony-forming unit, CFU). CFU/mL = colonies ÷ (volume plated in mL × dilution factor). Only plates with 30–300 colonies are counted: fewer is not statistically reliable, more merge into a lawn and cannot be counted.',
      formula: {
        label: 'CFU/mL = colonies ÷ (volume plated × dilution factor)',
        expr: 'CFU/mL = colonies / (V × dilution)',
        example: 'Worked example (from the sample microbiology manual): 86 colonies from 0.1 mL of a 10⁻⁶ dilution. CFU/mL = 86 ÷ (0.1 × 10⁻⁶) = 86 ÷ 10⁻⁷ = 8.6 × 10⁸ CFU/mL.'
      },
      links: [
        { type: 'game', id: 'dilution', label: 'Play Serial Dilution & Plating →' },
        { type: 'experiment', id: 'dilution', label: 'Serial Dilution experiment →' },
        { type: 'toolkit', id: 'serial', label: 'Serial dilution calculator →' }
      ],
      related: ['growth-curve', 'dilutions', 'aseptic']
    },
    {
      id: 'basepairing', title: 'DNA structure & base pairing', kind: 'concept',
      disciplines: ['Genetics', 'Molecular Biology', 'Bioinformatics'],
      sim: true,
      summary: 'DNA is two antiparallel strands: A pairs with T (2 hydrogen bonds) and G pairs with C (3 hydrogen bonds), so GC-rich DNA melts at a higher temperature. GC% is (G+C) ÷ length × 100. The complement swaps each base (A↔T, G↔C); the reverse complement is the complement read backwards — the sequence of the opposite strand written 5′→3′. The Wallace rule estimates a short primer’s melting temperature: Tm ≈ 2×(A+T) + 4×(G+C) in °C.',
      formula: {
        label: 'GC% = (G+C) ÷ length × 100 · Tm ≈ 2(A+T) + 4(G+C)',
        expr: 'Tm ≈ 2(A+T) + 4(G+C)',
        example: 'Worked example: primer ATGCGTACGTTAGCCTGA (18 nt) has A=4, T=5, G=5, C=4. GC% = 9 ÷ 18 = 50%. Tm ≈ 2×(4+5) + 4×(5+4) = 18 + 36 = 54 °C.'
      },
      links: [
        { type: 'instrument', id: 'dnaviewer', label: 'DNA Viewer instrument →' },
        { type: 'toolkit', id: 'tm', label: 'Primer Tm calculator →' },
        { type: 'mol', id: 'basepairing', label: 'See base pairing in Molecular View →' }
      ],
      related: ['pcr', 'restriction', 'seq-identity']
    },
    {
      id: 'restriction', title: 'Restriction mapping', kind: 'concept',
      disciplines: ['Genetics', 'Molecular Biology'],
      sim: true,
      summary: 'Restriction enzymes cut DNA at specific short sequences. If you know where an enzyme cuts on a plasmid, you can predict the fragment sizes: the fragments are the distances between neighbouring cut sites around the circle. Running the digest on a gel and comparing the band sizes with your prediction tests whether the plasmid is the one you think it is.',
      formula: {
        label: 'Fragment sizes = distances between cut sites (sum = plasmid length)',
        expr: 'fragments sum to plasmid length',
        example: 'Worked example: a 5,000 bp plasmid cut at positions 1,000 and 3,500 gives two fragments: 3,500 − 1,000 = 2,500 bp and 5,000 − 2,500 = 2,500 bp — two bands of the same size, so one brighter band on the gel.'
      },
      links: [
        { type: 'experiment', id: 'restriction', label: 'Restriction Mapping experiment →' },
        { type: 'instrument', id: 'gel', label: 'Gel Electrophoresis instrument →' },
        { type: 'mol', id: 'gel', label: 'See it in Molecular View →' }
      ],
      related: ['gel', 'basepairing', 'pcr']
    },
    {
      id: 'crispr', title: 'CRISPR & gene editing', kind: 'concept',
      disciplines: ['Genetics', 'Molecular Biology', 'Biotechnology'],
      sim: true,
      summary: 'CRISPR-Cas9 edits DNA with two parts: a guide RNA that matches a 20-letter target sequence next to a PAM site, and the Cas9 protein that cuts both strands there. The cell then repairs the break — usually by non-homologous end joining, which often disables the gene, or by homology-directed repair if a template is supplied. The guide’s sequence is what makes the cut specific; a guide that also matches elsewhere in the genome can cut the wrong place (an off-target effect).',
      formula: null,
      links: [
        { type: 'mol', id: 'crispr', label: 'See CRISPR in Molecular View →' }
      ],
      related: ['basepairing', 'central-dogma', 'pcr']
    },
    {
      id: 'central-dogma', title: 'Central dogma: DNA → RNA → protein', kind: 'concept',
      disciplines: ['Molecular Biology', 'Genetics', 'Biochemistry'],
      sim: true,
      summary: 'Genetic information flows from DNA to RNA to protein. Replication copies DNA before a cell divides; transcription copies one gene into messenger RNA; translation reads that mRNA in three-letter codons, each specifying one amino acid, to build a protein. The flow is not one-way in every case — retroviruses copy RNA back into DNA — but for most genes the DNA → RNA → protein direction is the rule.',
      formula: null,
      links: [
        { type: 'mol', id: 'replication', label: 'Replication in Molecular View →' },
        { type: 'mol', id: 'transcription', label: 'Transcription in Molecular View →' },
        { type: 'mol', id: 'translation', label: 'Translation in Molecular View →' }
      ],
      related: ['basepairing', 'pcr', 'crispr']
    },
    {
      id: 'mitosis', title: 'Mitosis & the cell cycle', kind: 'concept',
      disciplines: ['Cell Biology', 'Genetics'],
      sim: true,
      summary: 'Mitosis divides one cell into two genetically identical daughters: chromosomes are duplicated in S phase, condensed and lined up in metaphase, pulled apart in anaphase, and packaged into two nuclei in telophase, followed by cytokinesis. Checkpoints pause the cycle if the DNA is damaged or the spindle is not attached — which is why the cell cycle matters in cancer biology as well as in basic cell biology.',
      formula: null,
      links: [
        { type: 'mol', id: 'mitosis', label: 'See mitosis in Molecular View →' },
        { type: 'instrument', id: 'microscope', label: 'Microscope instrument →' }
      ],
      related: ['microscopy', 'central-dogma']
    },
    {
      id: 'seq-identity', title: 'Sequence comparison & identity', kind: 'concept',
      disciplines: ['Bioinformatics', 'Genetics', 'Molecular Biology'],
      sim: true,
      summary: 'Comparing two DNA sequences starts by aligning them position by position and counting matches. Percent identity is matches ÷ aligned length × 100. It is a similarity score, not proof of relatedness on its own: short sequences can match by chance, and real alignments use gaps and scoring matrices that Labora does not model. The DNA Viewer gives you the basics — GC%, complement and reverse complement — that every comparison starts from.',
      formula: {
        label: 'Percent identity = matches ÷ aligned length × 100',
        expr: 'identity = matches / length × 100',
        example: 'Worked example: ATGCGT vs ATGCTT align as A✓ T✓ G✓ C✓ G✗ T✓ — 5 matches out of 6 positions, so 5 ÷ 6 × 100 = 83.3% identity.'
      },
      links: [
        { type: 'instrument', id: 'dnaviewer', label: 'DNA Viewer instrument →' },
        { type: 'toolkit', id: 'tm', label: 'Primer Tm calculator →' },
        { type: 'mol', id: 'basepairing', label: 'See base pairing in Molecular View →' }
      ],
      related: ['basepairing', 'pcr', 'restriction']
    },
    {
      id: 'controls', title: 'Controls & replicates', kind: 'concept',
      disciplines: ['Molecular Biology', 'Microbiology', 'Biochemistry', 'Cell Biology', 'Genetics', 'Organic Chemistry', 'Analytical Chemistry', 'Bioinformatics'],
      sim: true,
      summary: 'A control is a sample whose result you already know: a positive control must work (if it does not, the experiment failed), a negative control must stay blank (if it does not, something is contaminated), and a blank corrects for the background of the instrument itself. Replicates are repeats of the same condition: they tell you whether a result is real or noise. One measurement is an anecdote; three replicates give you a mean and a spread.',
      formula: null,
      links: [
        { type: 'experiment', id: 'qpcr', label: 'See controls in the qPCR experiment →' },
        { type: 'section', nav: 'workflow', label: 'Record real vs expected results in Pre/Post-lab →' }
      ],
      related: ['measurement', 'pcr', 'safety']
    },
    {
      id: 'measurement', title: 'Measurement & uncertainty', kind: 'concept',
      disciplines: ['Analytical Chemistry', 'Biochemistry', 'Molecular Biology', 'Organic Chemistry'],
      sim: false,
      summary: 'Every measurement has uncertainty: the instrument’s resolution (an analytical balance reads to 0.1 mg), the technique (how steadily you pipette), and random variation between repeats. Reporting a mean with its spread — for example 10.2 ± 0.1 — is honest; reporting ten decimal places from a rough measurement is not. Replicates shrink random error (the mean gets more reliable) but never fix a systematic error, like an uncalibrated balance or a pipette set to the wrong volume.',
      formula: {
        label: 'Mean = sum of readings ÷ number of readings',
        expr: 'mean = Σx / n',
        example: 'Worked example: three weighings, 10.1 g, 10.3 g and 10.2 g. Mean = (10.1 + 10.3 + 10.2) ÷ 3 = 30.6 ÷ 3 = 10.2 g.'
      },
      links: [
        { type: 'instrument', id: 'balance', label: 'Closest: Analytical Balance instrument →' },
        { type: 'section', nav: 'analyse', sub: 'gel-scan', label: 'Closest: Gel Scan measurement →' }
      ],
      related: ['controls', 'pipetting', 'standard-curves']
    },
    {
      id: 'safety', title: 'Lab safety', kind: 'concept',
      disciplines: ['Molecular Biology', 'Microbiology', 'Biochemistry', 'Cell Biology', 'Genetics', 'Organic Chemistry', 'Analytical Chemistry', 'Bioinformatics'],
      sim: false,
      summary: 'Safety is a habit, not a poster: know where the eyewash, fire extinguisher and spill kit are before you need them; wear the PPE your manual specifies; read the hazard information for every reagent; never pipette by mouth; label everything; and dispose of waste in the right stream (biohazard, chemical, sharps, glass). Labora simulations never replace your institution’s safety training — always follow your course manual and your supervisor in a real lab.',
      formula: null,
      links: [
        { type: 'section', nav: 'manuals', label: 'Read safety in your own manual (Manual-to-Lab) →' },
        { type: 'section', nav: 'workflow', label: 'Pre/Post-lab checklists →' }
      ],
      related: ['aseptic', 'controls']
    },
    // ---- Organic & analytical chemistry ----
    {
      id: 'stoichiometry', title: 'Stoichiometry', kind: 'concept',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry', 'Biochemistry'],
      sim: true,
      summary: 'Stoichiometry is bookkeeping for reactions: a balanced equation gives the mole ratios, and moles connect mass to particle number through molar mass (n = m ÷ M). Convert every quantity to moles first, use the equation’s ratios to find what reacts and what forms, then convert back to grams if the question asks for a mass. A balanced equation is a conservation law — atoms are neither created nor destroyed.',
      formula: {
        label: 'Moles n = mass ÷ molar mass (n = m ÷ M)',
        expr: 'n = m / M',
        example: 'Worked example: 5.00 g of NaCl (M = 58.44 g/mol). n = 5.00 ÷ 58.44 = 0.0856 mol.'
      },
      links: [
        { type: 'toolkit', id: 'stoich', label: 'Stoichiometry calculator →' },
        { type: 'toolkit', id: 'molarity', label: 'Molarity calculator →' }
      ],
      related: ['limiting', 'yield', 'dilutions']
    },
    {
      id: 'limiting', title: 'Limiting reagents', kind: 'concept',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry'],
      sim: true,
      summary: 'The limiting reagent is the reactant that runs out first, and it sets the maximum amount of product. To find it, convert each reactant to moles, divide by its coefficient in the balanced equation, and compare: the smallest result is limiting. The other reactants are in excess — some is left over when the reaction stops. The theoretical yield is the product made if the limiting reagent reacts completely.',
      formula: {
        label: 'Compare moles ÷ coefficient for each reactant — the smallest is limiting',
        expr: 'limiting = min(n / coefficient)',
        example: 'Worked example: 2H₂ + O₂ → 2H₂O with 4.0 g H₂ (4.0 ÷ 2.016 = 1.98 mol) and 32.0 g O₂ (32.0 ÷ 32.00 = 1.00 mol). H₂ ÷ 2 = 0.99; O₂ ÷ 1 = 1.00. H₂ is limiting, and the most water possible is 1.98 mol × 18.015 g/mol = 35.7 g.'
      },
      links: [
        { type: 'toolkit', id: 'stoich', label: 'Stoichiometry calculator →' }
      ],
      related: ['stoichiometry', 'yield', 'titration']
    },
    {
      id: 'yield', title: 'Percent yield', kind: 'concept',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry', 'Biochemistry'],
      sim: true,
      summary: 'Percent yield compares what you actually isolated with the theoretical maximum from the limiting reagent: % yield = actual ÷ theoretical × 100. Real yields are below 100% because reactions do not always go to completion, side reactions happen, and product is lost in transfers, filtrations and purification. A yield above 100% does not mean a great reaction — it means the product is wet, impure, or mis-weighed.',
      formula: {
        label: '% yield = actual mass ÷ theoretical mass × 100',
        expr: '% yield = (actual / theoretical) × 100',
        example: 'Worked example: theoretical yield 35.7 g, actual isolated 28.5 g. % yield = 28.5 ÷ 35.7 × 100 = 79.8%.'
      },
      links: [
        { type: 'toolkit', id: 'yield', label: 'Percent yield calculator →' },
        { type: 'toolkit', id: 'stoich', label: 'Stoichiometry calculator →' }
      ],
      related: ['limiting', 'stoichiometry', 'recrystallization']
    },
    {
      id: 'titration', title: 'Titration, pH & acid–base', kind: 'technique',
      disciplines: ['Pharmaceutical Sciences', 'Analytical Chemistry', 'Organic Chemistry', 'Biochemistry'],
      sim: true,
      summary: 'Titration finds an unknown concentration by adding a standard solution until the reaction is just complete — the equivalence point. For a strong acid with a strong base that is where moles of H⁺ equal moles of OH⁻, and the pH jumps sharply through 7. pH is −log₁₀[H⁺]: each pH unit is a ten-fold change in hydrogen-ion concentration. Phenolphthalein turns pink above about pH 8.2, just past the equivalence point, so the first permanent pale pink is the endpoint. A pH meter reads the same chemistry by electrode voltage after a two-point calibration (pH 4.00 and 7.00 buffers).',
      formula: {
        label: 'pH = −log₁₀[H⁺] · At equivalence: M_acid × V_acid = M_base × V_base',
        expr: 'pH = −log₁₀[H⁺]',
        example: 'Worked example: [H⁺] = 1.0 × 10⁻³ M gives pH = 3.00. In Labora’s titration, 25.0 mL of 0.1 M HCl needs 25.0 mL of 0.1 M NaOH: 0.1 × 25.0 = 0.1 × 25.0, and an unknown acid titrated to 25.0 mL is 0.1 × 25.0 ÷ 25.0 = 0.10 M.'
      },
      links: [
        { type: 'instrument', id: 'titration', label: 'Titration instrument →' },
        { type: 'instrument', id: 'phmeter', label: 'pH Meter instrument →' },
        { type: 'game', id: 'titration', label: 'Play the Titration game →' },
        { type: 'mol', id: 'titration', label: 'See it in Molecular View →' }
      ],
      related: ['chromatography', 'measurement', 'stoichiometry']
    },
    {
      id: 'chromatography', title: 'Chromatography', kind: 'technique',
      disciplines: ['Pharmaceutical Sciences', 'Organic Chemistry', 'Analytical Chemistry', 'Biochemistry'],
      sim: true,
      summary: 'Chromatography separates a mixture because its components spend different amounts of time stuck to a stationary phase versus moving with a mobile phase. On paper or thin-layer plates the result is a retention factor: Rf = distance moved by the compound ÷ distance moved by the solvent front, measured from the same origin line. Rf is always between 0 and 1 and is only comparable within the same system — same plate, same solvent, same conditions. HPLC is the same idea under pressure in a column; Labora explains it but does not simulate it.',
      formula: {
        label: 'Rf = distance moved by the compound ÷ distance moved by the solvent front',
        expr: 'Rf = d(compound) / d(solvent front)',
        example: 'Worked example: a spot travels 3.2 cm while the solvent front travels 8.0 cm. Rf = 3.2 ÷ 8.0 = 0.40.'
      },
      links: [
        { type: 'instrument', id: 'chrom', label: 'Chromatography instrument →' },
        { type: 'mol', id: 'chromatography', label: 'See it in Molecular View →' }
      ],
      related: ['distillation', 'extraction', 'titration']
    },
    {
      id: 'distillation', title: 'Distillation', kind: 'technique',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry'],
      sim: true,
      summary: 'Distillation separates liquids by boiling point: the mixture is heated, the more volatile component vaporizes first, the vapour is condensed, and the distillate is collected. Simple distillation works when the boiling points are far apart; fractional distillation adds a column of surfaces where vapour condenses and re-vaporizes many times, separating liquids whose boiling points are close. The thermometer must sit at the still head, in the vapour path — not in the boiling liquid — or the reading is wrong. Ethanol boils at 78.4 °C and water at 100 °C, so an ethanol/water mixture gives an ethanol-rich fraction first. One honest limit: ethanol and water form an azeotrope at 95.6% ethanol, so simple distillation can never produce pure ethanol — Labora\u2019s simplified model does not model the azeotrope and caps its ethanol-rich fraction at 90%.',
      formula: null,
      links: [
        { type: 'instrument', id: 'distillation', label: 'Distillation Apparatus instrument →' },
        { type: 'instrument', id: 'chrom', label: 'Related: Chromatography instrument (separation science) →' }
      ],
      related: ['chromatography', 'extraction', 'recrystallization']
    },
    {
      id: 'extraction', title: 'Extraction & separatory funnel', kind: 'technique',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry'],
      sim: false,
      summary: 'Liquid–liquid extraction moves a compound between two immiscible solvents, usually water and an organic solvent. The partition coefficient K is the ratio of the compound’s concentration in the organic layer to its concentration in the aqueous layer: a large K means the compound prefers the organic layer. After one extraction the fraction left in the aqueous layer is Vaq ÷ (Vaq + K × Vorg). Several small extractions beat one big one: the same total solvent extracts more when split into portions. Vent the funnel often — pressure builds up, especially with volatile solvents.',
      formula: {
        label: 'K = C_organic ÷ C_aqueous · Fraction left = Vaq ÷ (Vaq + K·Vorg)',
        expr: 'K = C_org / C_aq',
        example: 'Worked example: K = 4, 100 mL aqueous, one 50 mL organic extraction. Fraction left = 100 ÷ (100 + 4 × 50) = 100 ÷ 300 = 1/3. A second 50 mL extraction leaves (1/3)² = 1/9 — two small extractions recover more than one big one.'
      },
      links: [
        { type: 'instrument', id: 'chrom', label: 'Closest: Chromatography instrument (separation science) →' },
        { type: 'toolkit', id: 'dilution', label: 'Closest: Dilution calculator →' }
      ],
      related: ['distillation', 'chromatography', 'recrystallization']
    },
    {
      id: 'recrystallization', title: 'Recrystallization', kind: 'technique',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry'],
      sim: false,
      summary: 'Recrystallization purifies a solid by dissolving it in a minimum of hot solvent, filtering out what does not dissolve, and letting pure crystals grow as the solution cools — impurities stay dissolved in the cold solvent or are left behind on the filter. A good solvent dissolves the solid well when hot and poorly when cold, and does not react with it. The crystals are collected by vacuum filtration and washed with a little cold solvent; a sharp melting point afterwards is the classic check that the product is pure.',
      formula: null,
      links: [
        { type: 'toolkit', id: 'molarity', label: 'Closest: Molarity calculator (solution preparation) →' },
        { type: 'concept', id: 'chromatography', label: 'Related: Chromatography →' }
      ],
      related: ['extraction', 'distillation', 'yield']
    },
    {
      id: 'ir', title: 'IR spectroscopy', kind: 'concept',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry'],
      sim: false,
      summary: 'Infrared spectroscopy identifies functional groups: bonds absorb IR light at characteristic wavenumbers (cm⁻¹) and vibrate. Typical regions: a broad O–H stretch around 3300 cm⁻¹, C–H stretches near 2900 cm⁻¹, a sharp C=O stretch near 1700 cm⁻¹, and the fingerprint region below 1500 cm⁻¹, which is unique to each molecule but hard to read by eye. IR tells you which groups are present, not the full structure — that is why it is paired with NMR. Labora does not simulate IR spectra; the explanation and the ranges are standard textbook values.',
      formula: null,
      links: [
        { type: 'instrument', id: 'spectro', label: 'Closest: Spectrophotometer (spectroscopy) →' },
        { type: 'mol', id: 'spectro', label: 'Closest: spectroscopy in Molecular View →' }
      ],
      related: ['nmr', 'spectro', 'mechanisms']
    },
    {
      id: 'nmr', title: 'NMR spectroscopy', kind: 'concept',
      disciplines: ['Organic Chemistry', 'Analytical Chemistry', 'Biochemistry'],
      sim: false,
      summary: 'Nuclear magnetic resonance determines molecular structure from how nuclei behave in a magnetic field. In ¹H NMR, the chemical shift (δ, in ppm relative to TMS at 0 ppm) reports a proton’s environment — alkyl protons near 0.9–1.5 ppm, protons next to oxygen near 3–4 ppm, aromatic protons near 7–8 ppm. Integration gives the relative number of protons, and splitting (n+1 peaks for n neighbours) reveals how many protons sit next door. Labora does not simulate NMR spectra; the explanation and the typical shifts are standard textbook values.',
      formula: null,
      links: [
        { type: 'instrument', id: 'spectro', label: 'Closest: Spectrophotometer (spectroscopy) →' },
        { type: 'concept', id: 'basepairing', label: 'Related: DNA structure & base pairing →' }
      ],
      related: ['ir', 'spectro', 'basepairing']
    },
    {
      id: 'mechanisms', title: 'Reaction mechanisms', kind: 'concept',
      disciplines: ['Organic Chemistry', 'Biochemistry'],
      sim: false,
      summary: 'A mechanism is the step-by-step story of a reaction, drawn with curly arrows that show electron pairs moving from a nucleophile (electron-rich) to an electrophile (electron-poor). Substitution and elimination come in one-step (SN2, E2) and two-step (SN1, E1) versions: SN2 inverts the carbon in a single backside attack, while SN1 first loses the leaving group to form a carbocation, which a nucleophile can then attack from either side. The mechanism predicts the product, the stereochemistry, and the rate law — it is the part of organic chemistry that makes reactions make sense instead of needing to be memorized.',
      formula: null,
      links: [
        { type: 'mol', id: 'enzyme', label: 'Closest: a catalysed reaction in Molecular View →' },
        { type: 'instrument', id: 'titration', label: 'Closest: an acid–base reaction (Titration) →' }
      ],
      related: ['titration', 'enzyme', 'stoichiometry']
    },
    // ---- Environmental Science & Food Science ----
    // Labora has no simulation for these yet: both entries say so
    // plainly and link only to the closest real tool.
    {
      id: 'water-quality', title: 'Water quality — dissolved oxygen & turbidity', kind: 'concept',
      disciplines: ['Environmental Science', 'Analytical Chemistry'],
      sim: false,
      summary: 'Water quality is judged by measurable properties, not by how the water looks. Dissolved oxygen (DO) is the oxygen available to aquatic life, in mg/L: healthy surface water is usually 6–9 mg/L, and low DO stresses fish and signals organic pollution. Turbidity is how cloudy the water is, from suspended particles scattering light, reported in NTU (nephelometric turbidity units): clear water is below about 5 NTU, and high turbidity can carry pollutants and shield microbes from disinfection. pH matters too — most aquatic life prefers pH 6.5–8.5. Labora does not simulate DO or turbidity meters; the pH Meter measures water pH for real, and the Spectrophotometer is the closest tool for light-based water assays.',
      formula: null,
      links: [
        { type: 'instrument', id: 'phmeter', label: 'Closest: pH Meter instrument (water pH) →' },
        { type: 'instrument', id: 'spectro', label: 'Closest: Spectrophotometer (light-based assays) →' },
        { type: 'concept', id: 'titration', label: 'Related: Titration, pH & acid–base →' }
      ],
      related: ['titration', 'spectro', 'measurement']
    },
    {
      id: 'food-analysis', title: 'Food analysis — sugar, moisture & weighing', kind: 'concept',
      disciplines: ['Food Science', 'Analytical Chemistry', 'Biochemistry'],
      sim: false,
      summary: 'Food analysis turns a food sample into numbers. Sugar content is read with a refractometer in °Brix — grams of sugar per 100 g of solution, so orange juice at 11 °Brix is about 11% sugar by mass. Moisture content comes from weighing a sample, drying it, and weighing again: moisture % = (mass lost ÷ original mass) × 100. Both rest on the same foundation as every lab measurement — an accurate weighing on an analytical balance (to 0.1 mg) and a careful dilution or titration where the chemistry needs it. Labora does not simulate refractometers or moisture analysers; the Analytical Balance weighs by difference for real, and the Titration instrument is the closest tool for food acidity.',
      formula: {
        label: 'Moisture % = (mass lost ÷ original mass) × 100',
        expr: 'moisture % = (m_lost / m_original) × 100',
        example: 'Worked example: a 5.0000 g sample dried to 4.2500 g. Mass lost = 5.0000 − 4.2500 = 0.7500 g. Moisture = 0.7500 ÷ 5.0000 × 100 = 15.00%.'
      },
      links: [
        { type: 'instrument', id: 'balance', label: 'Closest: Analytical Balance instrument (weighing by difference) →' },
        { type: 'instrument', id: 'titration', label: 'Closest: Titration instrument (food acidity) →' },
        { type: 'concept', id: 'measurement', label: 'Related: Measurement & uncertainty →' }
      ],
      related: ['measurement', 'titration', 'dilutions']
    },
    // ---- Pharmaceutical Sciences ----
    // Dissolution and drug–receptor interaction have a real simulation
    // in Labora (instrument / Molecular View). The pharmacokinetics
    // entries below are explanation-only with defined-model worked
    // examples: Labora has no instrument that measures a drug in a
    // body, and none of these numbers is a measurement of a real drug
    // or a dosing recommendation.
    {
      id: 'dissolution', title: 'Dissolution — how a tablet releases its drug', kind: 'technique',
      disciplines: ['Pharmaceutical Sciences', 'Analytical Chemistry', 'Biochemistry'],
      sim: true,
      summary: 'Dissolution is how fast a solid dosage form releases its drug into solution. In a paddle apparatus a tablet sits in a stated volume of medium (here 900 mL phosphate buffer pH 6.8 at 37 °C, paddle 50 rpm) and samples are taken at set times (5, 10, 15, 30, 45, 60 min) and assayed — usually by UV absorbance against a standard curve. Each sample gives % released = amount dissolved ÷ label claim × 100. A fast (immediate-release) formulation climbs steeply and plateaus near 100%; a slower-release one climbs more gently. Dissolution is a bench test of the formulation, not a measurement in a body — it does not by itself say how much drug reaches the blood.',
      formula: {
        label: '% released = amount dissolved ÷ label claim × 100 · Model: % = Qmax × (1 − e^(−k·t))',
        expr: '% released = dissolved / label × 100',
        example: 'Worked example: a sample assay finds 85 mg dissolved from a tablet with a 100 mg label claim. % released = 85 ÷ 100 × 100 = 85%. In the Dissolution Tester model, Formulation A reaches 100 × (1 − e^(−0.35 × 10)) = 97.0% by 10 min, while Formulation B reaches 95 × (1 − e^(−0.08 × 10)) = 52.3% — the same time, very different release.'
      },
      links: [
        { type: 'instrument', id: 'dissolution', label: 'Run the Dissolution Tester →' },
        { type: 'toolkit', id: 'dissolution-pct', label: 'Dissolution % released calculator →' },
        { type: 'concept', id: 'auc', label: 'Related: AUC (total exposure) →' }
      ],
      related: ['auc', 'cmax', 'chromatography']
    },
    {
      id: 'receptor', title: 'Drug–receptor interaction & dose–response', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry'],
      sim: true,
      summary: 'Most drugs work by binding a receptor — a protein, usually in a cell membrane — the way a substrate binds an enzyme: by shape and chemistry. Occupancy is the fraction of receptors bound: occupancy = [L] ÷ (Kd + [L]), where [L] is the drug concentration and Kd is the concentration at which half the receptors are occupied. The response follows the Hill curve: response = Emax × [L] ÷ (EC50 + [L]) for a Hill coefficient of 1. EC50 is the dose giving half the maximum response; Emax is the ceiling — no dose gives more. A competitive antagonist competes for the same binding site: it shifts the curve to the right (EC50 rises) but a high enough agonist dose still reaches Emax. A non-competitive antagonist lowers the ceiling (Emax falls) and no agonist dose can overcome it.',
      formula: {
        label: 'Hill: response = Emax × [L] ÷ (EC50 + [L]) (n = 1) · Occupancy = [L] ÷ (Kd + [L])',
        expr: 'response = Emax·[L] / (EC50 + [L])',
        example: 'Worked example (defined model: EC50 = 10 nM, Emax = 100%): at [L] = 30 nM, response = 100 × 30 ÷ (10 + 30) = 75%. At [L] = 10 nM (the EC50) the response is exactly 50%. A competitive antagonist at 30 nM with Ki = 10 nM shifts EC50 to 10 × (1 + 30 ÷ 10) = 40 nM, so the same 30 nM agonist dose then gives 100 × 30 ÷ (40 + 30) = 42.9%.'
      },
      links: [
        { type: 'mol', id: 'receptor', label: 'See it in Molecular View →' },
        { type: 'toolkit', id: 'dose-volume', label: 'Dose ↔ volume calculator →' },
        { type: 'instrument', id: 'dissolution', label: 'Related: Dissolution Tester →' }
      ],
      related: ['enzyme', 'half-life', 'bioavailability']
    },
    {
      id: 'half-life', title: 'Half-life (t½)', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry'],
      sim: false,
      summary: 'The half-life is the time for a drug’s concentration in the blood to fall by half, when elimination follows first-order kinetics (a constant fraction removed per hour). After one half-life 50% remains, after two 25%, after three 12.5% — and after about five half-lives roughly 97% is gone. The elimination rate constant is k = ln(2) ÷ t½ ≈ 0.693 ÷ t½. Half-life is a property of the drug and the body together: it depends on both clearance (how fast the drug is removed) and volume of distribution (how widely it spreads). Labora has no instrument that measures a drug in a body — this entry is explanation only, with a defined-model worked example.',
      formula: {
        label: 'C(t) = C₀ × (1/2)^(t ÷ t½) · k = ln(2) ÷ t½',
        expr: 'C(t) = C₀·(1/2)^(t/t½)',
        example: 'Worked example (defined model): a drug starts at C₀ = 80 mg/L with a half-life of 4 hours. After 12 hours — three half-lives — C = 80 × (1/2)³ = 80 ÷ 8 = 10 mg/L. The elimination rate constant is k = 0.693 ÷ 4 = 0.173 per hour. After five half-lives (20 hours) about 97% is gone: 80 × (1/2)⁵ = 2.5 mg/L.'
      },
      links: [
        { type: 'concept', id: 'clearance', label: 'Related: Clearance →' },
        { type: 'concept', id: 'volume-distribution', label: 'Related: Volume of distribution →' },
        { type: 'toolkit', id: 'dose-volume', label: 'Closest: Dose ↔ volume calculator →' }
      ],
      related: ['clearance', 'bioavailability', 'cmax']
    },
    {
      id: 'cmax', title: 'Cmax & Tmax', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences'],
      sim: false,
      summary: 'Cmax is the highest drug concentration measured in the blood after a dose, and Tmax is the time it occurs. They describe the peak of the concentration–time curve: how high the drug gets, and how quickly. A fast-dissolving formulation usually reaches a higher Cmax sooner (shorter Tmax); a slower-release one peaks lower and later. Cmax says nothing about total exposure on its own — a high brief peak and a lower sustained level can have the same total exposure, which is what AUC measures. Labora has no instrument that measures a drug in a body — this entry is explanation only, using the same defined data as the AUC entry.',
      formula: {
        label: 'Cmax = highest measured concentration · Tmax = time of Cmax',
        expr: 'Cmax = max(C₀, C₁, …)',
        example: 'Worked example (defined model data): after one dose, concentrations are 0 mg/L at 0 h, 42 at 1 h, 68 at 2 h, 55 at 4 h and 30 at 8 h. Cmax = 68 mg/L and Tmax = 2 h — the highest value and the time it was measured.'
      },
      links: [
        { type: 'concept', id: 'auc', label: 'Related: AUC (total exposure) →' },
        { type: 'concept', id: 'half-life', label: 'Related: Half-life →' },
        { type: 'instrument', id: 'dissolution', label: 'Closest: Dissolution Tester (release drives the peak) →' }
      ],
      related: ['auc', 'bioavailability', 'dissolution']
    },
    {
      id: 'auc', title: 'AUC — area under the curve', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry'],
      sim: false,
      summary: 'AUC is the total exposure to a drug: the area under the concentration–time curve, in units like mg·h/L. It is calculated from measured concentrations with the trapezoidal rule — each pair of neighbouring points forms a trapezium, and the areas are added up. AUC is what bioavailability and clearance are calculated from, so it is the central number in pharmacokinetics. A bigger AUC means more total drug exposure, whether from a bigger dose, better absorption, or slower elimination. Labora has no instrument that measures a drug in a body — this entry is explanation only, with a defined-model worked example.',
      formula: {
        label: 'AUC = Σ (C₁ + C₂) ÷ 2 × (t₂ − t₁) — trapezoidal rule',
        expr: 'AUC = Σ (C₁+C₂)/2 × Δt',
        example: 'Worked example (same defined data as Cmax: 0, 42, 68, 55, 30 mg/L at 0, 1, 2, 4, 8 h). 0–1 h: (0+42)÷2×1 = 21; 1–2 h: (42+68)÷2×1 = 55; 2–4 h: (68+55)÷2×2 = 123; 4–8 h: (55+30)÷2×4 = 170. AUC₀₋₈ = 21 + 55 + 123 + 170 = 369 mg·h/L.'
      },
      links: [
        { type: 'concept', id: 'cmax', label: 'Related: Cmax & Tmax →' },
        { type: 'concept', id: 'bioavailability', label: 'Related: Bioavailability →' },
        { type: 'instrument', id: 'dissolution', label: 'Closest: Dissolution Tester →' }
      ],
      related: ['cmax', 'bioavailability', 'clearance']
    },
    {
      id: 'first-pass', title: 'First-pass metabolism', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences'],
      sim: false,
      summary: 'A drug swallowed by mouth is absorbed from the gut into the portal vein, which carries it straight to the liver before it reaches the rest of the body. The liver’s enzymes metabolise some of it on that first pass — so less than the absorbed dose ever reaches the systemic circulation. The fraction surviving is 1 − E, where E is the hepatic extraction ratio (the fraction the liver removes in one pass). A drug with a high extraction ratio loses most of its dose this way, which is why some drugs are given by a route that bypasses the liver. Real first-pass loss also depends on gut-wall metabolism and on how completely the dose is absorbed, which the simple model here does not include. Labora has no instrument that measures a drug in a body — this entry is explanation only.',
      formula: {
        label: 'Fraction reaching the blood = 1 − extraction ratio (E)',
        expr: 'surviving fraction = 1 − E',
        example: 'Worked example (defined model): a drug has a hepatic extraction ratio E = 0.6. Of a 100 mg oral dose that is fully absorbed, 100 × (1 − 0.6) = 40 mg reaches the systemic circulation before any other losses. A drug with E = 0.9 would let only 10 mg through.'
      },
      links: [
        { type: 'concept', id: 'bioavailability', label: 'Related: Bioavailability →' },
        { type: 'concept', id: 'half-life', label: 'Related: Half-life →' },
        { type: 'concept', id: 'clearance', label: 'Related: Clearance →' }
      ],
      related: ['bioavailability', 'clearance', 'receptor']
    },
    {
      id: 'bioavailability', title: 'Bioavailability (F)', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences'],
      sim: false,
      summary: 'Bioavailability (F) is the fraction of an administered dose that reaches the systemic circulation unchanged. An intravenous dose has F = 1 (100%) by definition — it goes straight into the blood. An oral dose loses some to incomplete absorption and to first-pass metabolism, so its F is lower. F is measured by comparing AUCs: F = (AUC_oral ÷ AUC_iv) × (Dose_iv ÷ Dose_oral). The dose correction matters only when the two doses differ; with equal doses it cancels out. F is never above 1. Labora has no instrument that measures a drug in a body — this entry is explanation only, with a defined-model worked example.',
      formula: {
        label: 'F = (AUC_oral ÷ AUC_iv) × (Dose_iv ÷ Dose_oral)',
        expr: 'F = (AUC_oral/AUC_iv) × (Dose_iv/Dose_oral)',
        example: 'Worked example (defined model data): the same 500 mg dose gives AUC_oral = 369 mg·h/L (the trapezoidal example) and AUC_iv = 615 mg·h/L. F = (369 ÷ 615) × (500 ÷ 500) = 0.60 = 60% — 60% of the oral dose reaches the blood.'
      },
      links: [
        { type: 'concept', id: 'auc', label: 'Related: AUC →' },
        { type: 'concept', id: 'first-pass', label: 'Related: First-pass metabolism →' },
        { type: 'concept', id: 'cmax', label: 'Related: Cmax & Tmax →' }
      ],
      related: ['auc', 'first-pass', 'clearance']
    },
    {
      id: 'clearance', title: 'Clearance (CL)', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry'],
      sim: false,
      summary: 'Clearance is the volume of blood completely cleared of drug per unit time — usually litres per hour. It is a rate of removal, not a speed: the same clearance clears a concentrated sample and a dilute one at the same volume rate, because it removes a constant fraction per hour, not a constant amount. For an intravenous bolus in a one-compartment model, CL = Dose ÷ AUC. Clearance is the sum of all the ways the body removes the drug (mainly liver metabolism and kidney excretion). Together with volume of distribution it sets the half-life: t½ = 0.693 × Vd ÷ CL. Labora has no instrument that measures a drug in a body — this entry is explanation only, with a defined-model worked example.',
      formula: {
        label: 'CL = Dose ÷ AUC (intravenous bolus, one compartment)',
        expr: 'CL = Dose / AUC',
        example: 'Worked example (defined model data): a 500 mg intravenous dose gives AUC = 369 mg·h/L. CL = 500 ÷ 369 = 1.36 L/h — the volume of blood completely cleared of drug per hour.'
      },
      links: [
        { type: 'concept', id: 'volume-distribution', label: 'Related: Volume of distribution →' },
        { type: 'concept', id: 'half-life', label: 'Related: Half-life →' },
        { type: 'concept', id: 'auc', label: 'Related: AUC →' }
      ],
      related: ['volume-distribution', 'half-life', 'bioavailability']
    },
    {
      id: 'volume-distribution', title: 'Volume of distribution (Vd)', kind: 'concept',
      disciplines: ['Pharmaceutical Sciences', 'Biochemistry'],
      sim: false,
      summary: 'Volume of distribution is the apparent volume the drug would occupy if it were evenly spread through the body at the concentration measured just after dosing: Vd = Dose ÷ C₀, where C₀ is the initial concentration extrapolated back to the moment of dosing. It is a calculated volume, not a real space in the body. A Vd near the body’s water volume (~42 L) means the drug stays mostly in body water; a Vd far larger means the drug concentrates in tissues, so the blood concentration looks low for the dose given. Together with clearance it sets the half-life: t½ = 0.693 × Vd ÷ CL. Labora has no instrument that measures a drug in a body — this entry is explanation only, with a defined-model worked example.',
      formula: {
        label: 'Vd = Dose ÷ C₀ · t½ = 0.693 × Vd ÷ CL',
        expr: 'Vd = Dose / C₀',
        example: 'Worked example (defined model data): a 500 mg intravenous dose gives an extrapolated initial concentration C₀ = 25 mg/L. Vd = 500 ÷ 25 = 20 L — the apparent volume the drug would occupy at C₀. With CL = 1.36 L/h, t½ = 0.693 × 20 ÷ 1.36 = 10.2 h.'
      },
      links: [
        { type: 'concept', id: 'clearance', label: 'Related: Clearance →' },
        { type: 'concept', id: 'half-life', label: 'Related: Half-life →' },
        { type: 'toolkit', id: 'dose-volume', label: 'Closest: Dose ↔ volume calculator →' }
      ],
      related: ['clearance', 'half-life', 'bioavailability']
    }
  ];

  var state = { q: '', discipline: 'All', kind: 'All' };

  function byId(id) {
    for (var i = 0; i < CONCEPTS.length; i++) if (CONCEPTS[i].id === id) return CONCEPTS[i];
    return null;
  }

  function simCount() { return CONCEPTS.filter(function (c) { return c.sim; }).length; }

  function linkButton(link) {
    var label = link.label || 'Open →';
    var attrs = ' type="button" class="btn btn-small concept-link"';
    if (link.type === 'instrument') attrs += ' data-clink="instrument" data-cid="' + esc(link.id) + '"';
    else if (link.type === 'game') attrs += ' data-clink="game" data-cid="' + esc(link.id) + '"';
    else if (link.type === 'experiment') attrs += ' data-clink="experiment" data-cid="' + esc(link.id) + '"';
    else if (link.type === 'mol') attrs += ' data-clink="mol" data-cid="' + esc(link.id) + '"';
    else if (link.type === 'toolkit') attrs += ' data-clink="toolkit" data-cid="' + esc(link.id) + '"';
    else if (link.type === 'section') attrs += ' data-clink="section" data-cnav="' + esc(link.nav) + '"' + (link.sub ? ' data-csub="' + esc(link.sub) + '"' : '');
    else if (link.type === 'concept') attrs += ' data-clink="concept" data-cid="' + esc(link.id) + '"';
    return '<button' + attrs + '>' + esc(label) + '</button>';
  }

  function cardHtml(c) {
    var h = '<article class="card concept-card" id="concept-' + esc(c.id) + '">' +
      '<h3>' + esc(c.title) + '</h3>' +
      '<p class="concept-badges"><span class="badge concept-kind">' + (c.kind === 'technique' ? 'Technique' : 'Concept') + '</span> ' +
      c.disciplines.map(function (d) { return '<span class="badge concept-disc">' + esc(d) + '</span>'; }).join(' ') + ' ' +
      (c.sim
        ? '<span class="badge concept-sim">Interactive in Labora</span>'
        : '<span class="badge concept-nosim">No interactive simulation yet — explanation only</span>') +
      '</p>' +
      '<p>' + esc(c.summary) + '</p>';
    if (c.formula) {
      h += '<div class="concept-formula"><p><strong>' + esc(c.formula.label) + '</strong></p>' +
        '<p class="pl-mono">' + esc(c.formula.expr) + '</p>' +
        '<p>' + esc(c.formula.example) + '</p></div>';
    }
    h += '<div class="concept-links"><p class="muted" style="margin:4px 0 6px">' +
      (c.sim ? 'Learn it in Labora:' : 'Closest available tool in Labora:') + '</p><div class="row">' +
      c.links.map(linkButton).join('') + '</div></div>';
    if (c.related && c.related.length) {
      h += '<p class="muted concept-related">Related: ' + c.related.map(function (r) {
        var rc = byId(r);
        return rc ? '<button type="button" class="concept-related-link" data-clink="concept" data-cid="' + esc(rc.id) + '">' + esc(rc.title) + '</button>' : '';
      }).join(' · ') + '</p>';
    }
    return h + '</article>';
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return CONCEPTS.filter(function (c) {
      if (state.discipline !== 'All' && c.disciplines.indexOf(state.discipline) === -1) return false;
      if (state.kind !== 'All' && c.kind !== state.kind) return false;
      if (!q) return true;
      var hay = (c.title + ' ' + c.summary + ' ' + (c.formula ? c.formula.label + ' ' + c.formula.expr + ' ' + c.formula.example : '') + ' ' + c.disciplines.join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function renderList() {
    var host = $('#concepts-list');
    if (!host) return;
    var list = filtered();
    if (!list.length) {
      host.innerHTML = '<p class="muted">No concepts match that search. Try a different word, or clear the filters — every entry is listed below with no filter applied.</p>' +
        '<p><button type="button" class="btn" id="concepts-clear">Clear search &amp; filters</button></p>';
      var cb = $('#concepts-clear');
      if (cb) cb.addEventListener('click', function () { state.q = ''; state.discipline = 'All'; state.kind = 'All'; render(); });
      return;
    }
    host.innerHTML = '<p class="muted" style="margin:0 0 4px">Showing ' + list.length + ' of ' + CONCEPTS.length + ' concepts · ' + simCount() + ' with an interactive simulation in Labora.</p>' +
      list.map(cardHtml).join('');
  }

  function render() {
    var host = $('#concepts');
    if (!host) return;
    host.innerHTML =
      '<p class="muted">Core lab concepts and techniques across every bio major — molecular &amp; cellular biology, microbiology, biochemistry, cell biology, genetics, biotechnology, organic and analytical chemistry, bioinformatics, environmental science, food science and pharmaceutical sciences. Every formula is a Labora model or a standard textbook formula, and every worked example shows its arithmetic. Entries with no simulation yet say so plainly.</p>' +
      '<div class="concept-controls" role="search">' +
      '<label for="concepts-q">Search concepts <input type="search" id="concepts-q" placeholder="e.g. titration, Rf, doubling time, NMR" value="' + esc(state.q) + '"></label>' +
      '<label for="concepts-disc">Discipline <select id="concepts-disc">' +
      ['All'].concat(DISCIPLINES).map(function (d) {
        return '<option value="' + esc(d) + '"' + (d === state.discipline ? ' selected' : '') + '>' + esc(d) + '</option>';
      }).join('') + '</select></label>' +
      '<div class="concept-kind-toggle" role="group" aria-label="Technique or concept">' +
      ['All', 'technique', 'concept'].map(function (k) {
        return '<button type="button" class="btn btn-small' + (state.kind === k ? ' primary' : '') + '" data-kind="' + k + '">' +
          (k === 'All' ? 'All' : k === 'technique' ? 'Techniques' : 'Concepts') + '</button>';
      }).join('') + '</div></div>' +
      '<div id="concepts-list" class="cards concepts-grid"></div>';
    renderList();
    var q = $('#concepts-q', host);
    if (q) q.addEventListener('input', function () { state.q = q.value; renderList(); });
    var disc = $('#concepts-disc', host);
    if (disc) disc.addEventListener('change', function () { state.discipline = disc.value; renderList(); });
    $all('[data-kind]', host).forEach(function (b) {
      b.addEventListener('click', function () { state.kind = b.getAttribute('data-kind'); render(); });
    });
    // Delegated deep-link handling: attach once — render() rebuilds the
    // host content on every filter change, and a second listener would
    // fire every deep link twice.
    if (!host.dataset.clinkWired) {
      host.addEventListener('click', function (ev) {
        var t = ev.target.closest ? ev.target.closest('[data-clink]') : null;
        if (!t) return;
        handleLink(t);
      });
      host.dataset.clinkWired = '1';
    }
  }

  function handleLink(t) {
    var type = t.getAttribute('data-clink');
    var id = t.getAttribute('data-cid');
    try {
      if (type === 'instrument') {
        if (L) L.show('lab');
        if (window.LaboraInstruments && window.LaboraInstruments.open) window.LaboraInstruments.open(id);
      } else if (type === 'game') {
        if (L) L.show('play');
        if (window.LaboraPlay && typeof window.LaboraPlay.open === 'function') window.LaboraPlay.open(id);
      } else if (type === 'experiment') {
        if (L) L.show('experiments');
        if (window.LaboraExperiments && window.LaboraExperiments.open) window.LaboraExperiments.open(id);
      } else if (type === 'mol') {
        if (window.LaboraAnalyze && typeof window.LaboraAnalyze.openMol === 'function') window.LaboraAnalyze.openMol(id);
        else if (L) L.show('learn');
      } else if (type === 'toolkit') {
        // Advanced calculators are collapsed in Beginner mode: expand
        // them first, so the link lands on a visible card.
        var card = document.getElementById('tk-card-' + id);
        if (card && card.classList.contains('tk-advanced')) document.body.classList.add('show-adv');
        if (L) L.show('learn', 'tk-card-' + id);
      } else if (type === 'section') {
        if (L) L.show(t.getAttribute('data-cnav'), t.getAttribute('data-csub') || undefined);
      } else if (type === 'concept') {
        state.q = ''; state.discipline = 'All'; state.kind = 'All';
        render();
        var el = document.getElementById('concept-' + id);
        if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (e) { /* a deep link must never break the library page */ }
  }

  window.LaboraConcepts = { render: render, CONCEPTS: CONCEPTS, DISCIPLINES: DISCIPLINES, byId: byId };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraConcepts;
})();
