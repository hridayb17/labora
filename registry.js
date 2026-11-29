// Labora instrument registry (registry.js) — the single source of truth
// for what Labora can actually simulate.
//
// The Manual-to-Lab engine (manuals.js) consults ONLY this registry when
// it assembles equipment for a generated lab. Anything mentioned in a
// manual that is not in here (or is in here as 'conceptual') is shown as
// "Unsupported — conceptual explanation only" and is never presented as
// simulated. Nothing here invents a capability: modelType reflects what
// the named Labora feature really does today.
//
//   modelType 'fully-interactive' — a live simulation with inputs and
//     computed output (Virtual Lab instruments, Play Lab games).
//   modelType 'simplified'        — a guided / simplified version exists
//     (e.g. a Play Lab game or a guided experiment), not the full
//     instrument behaviour.
//   modelType 'conceptual'        — Labora has no simulation of this.
//     It may only be explained in words, never run.
//
// `section` says where the simulation lives ('lab' = Virtual Lab,
// 'play' = Play Lab, 'experiments' = guided experiment, 'analyse' =
// 'Analyze' tools, '' = nowhere — conceptual only).
// `supportedOperations` lists what the simulation actually does.
// `assumptions` states the model's limits in plain language.
(function () {
  'use strict';

  var INSTRUMENTS = [
    // ---- Virtual Lab instruments (instruments.js, 12) ----
    {
      id: 'microscope', name: 'Microscope', discipline: 'cell biology',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['set objective magnification (4x/10x/40x/100x)', 'coarse and fine focus', 'adjust illumination', 'move the specimen stage', 'view labelled specimens (cheek cells, onion epidermis, Elodea leaf, Gram-stained bacteria)', 'identify a specimen from the view', 'estimate field of view and practical resolution'],
      description: 'Compound light microscope — objectives, focus, illumination, stage and specimen identification.',
      assumptions: 'Specimen views are labelled schematics, not photographs. Resolution limit ≈ 0.2 µm for visible light (Abbe limit). Focus blur (px) = 0.30 × |coarse − 50| + 0.15 × |fine − 50|; sharp below 1.5 px.'
    },
    {
      id: 'pipette', name: 'Micropipette', discipline: 'molecular biology',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['choose P20 (2–20 µL), P200 (20–200 µL) or P1000 (100–1000 µL)', 'set dial volume', 'attach or eject a tip', 'aspirate and dispense into tubes', 'track total volume aspirated and dispensed'],
      description: 'P20 / P200 / P1000 air-displacement pipettes, with tip attachment and tube volumes.',
      assumptions: 'Assumes correct technique (slow release, tip immersed, no air bubbles). Volumes are enforced against each pipette\'s range; aspirating or dispensing requires an attached tip; tubes hold 1500 µL.'
    },
    {
      id: 'spectro', name: 'Spectrophotometer', discipline: 'biochemistry',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['choose wavelength (260/280/595 nm presets)', 'blank before reading', 'read absorbance', 'calculate concentration by Beer–Lambert', 'build a calibration curve (least-squares fit, R²) and estimate an unknown'],
      description: 'Absorbance and Beer–Lambert concentration, with blanking and a calibration curve.',
      assumptions: 'Blanked at the current wavelength (changing wavelength clears the blank), 1 cm path length, absorbance linear at A ≈ 0.1–1.0. Cuvette absorbances are defined anchor values (230/260/280/595/700 nm) with linear interpolation between them.'
    },
    {
      id: 'titration', name: 'Titration', discipline: 'chemistry',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['add NaOH drop by drop (0.05 mL) or in a stream', 'read pH from the live titration curve', 'find the equivalence point', 'record the endpoint and compare it with the equivalence point', 'calculate the unknown acid concentration', 'log volume/pH readings'],
      description: 'Acid–base titration pH curve (25.0 mL of 0.1 M HCl vs 0.1 M NaOH), drop by drop.',
      assumptions: 'Strong acid vs strong base only; equivalence point fixed at 25.0 mL in this model; one drop = 0.05 mL; phenolphthalein turns pink above pH ≈ 8.2.'
    },
    {
      id: 'gel', name: 'Gel Electrophoresis', discipline: 'molecular biology',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['load samples into lanes', 'run the gel', 'size a DNA fragment against a ladder', 'estimate a band size by clicking it', 'annotate lanes', 'answer interpretation questions'],
      description: 'DNA migration vs fragment size on an agarose gel, with ladder-based band sizing.',
      assumptions: 'Migration distance ≈ a − b·log10(size in bp); constant voltage, standard agarose gel. Band sizes are estimated by log-linear interpolation between the bracketing ladder bands.'
    },
    {
      id: 'chrom', name: 'Chromatography', discipline: 'analytical chemistry',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['measure spot and solvent-front distances', 'calculate retention factor Rf'],
      description: 'Retention factor Rf from paper/thin-layer chromatography.',
      assumptions: 'Spot and solvent front measured from the same origin line; Rf is only comparable within the same system.'
    },
    {
      id: 'enzyme', name: 'Enzyme Kinetics', discipline: 'biochemistry',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['vary substrate concentration', 'calculate initial rate from the Michaelis–Menten model'],
      description: 'Michaelis–Menten rate vs substrate concentration.',
      assumptions: 'Steady state, single substrate, no inhibition, [S] ≫ [E].'
    },
    {
      id: 'centrifuge', name: 'Centrifuge', discipline: 'molecular biology',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['set rotor speed and radius', 'calculate relative centrifugal force (RCF)'],
      description: 'Relative centrifugal force (RCF) from rpm and rotor radius.',
      assumptions: 'RCF = 1.118 × 10⁻⁵ × r × rpm², r in cm. rpm alone does not define the force.'
    },
    {
      id: 'pcr', name: 'PCR / Thermal Cycler', discipline: 'molecular biology',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['set starting copies, cycles and efficiency', 'calculate amplicon copies after n cycles'],
      description: 'Amplicon copies vs cycles (copies ≈ N₀·(1+E)ⁿ).',
      assumptions: 'Ideal efficiency unless lowered; does not simulate primer annealing, polymerase errors or late-cycle plateau in detail.'
    },
    {
      id: 'phmeter', name: 'pH Meter', discipline: 'chemistry',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['two-point calibration (pH 4.00 and 7.00 buffers)', 'read pH from electrode voltage'],
      description: 'Two-point calibration and pH reading.',
      assumptions: 'Electrode calibrated, temperature 25 °C, slope ≈ 59.16 mV per pH unit (Nernst).'
    },
    {
      id: 'balance', name: 'Analytical Balance', discipline: 'chemistry',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['tare a container', 'weigh a sample to 0.1 mg'],
      description: 'Tare and weigh to 0.1 mg.',
      assumptions: 'Balance level, calibrated and draft-free; real readings drift with air currents and vibration.'
    },
    {
      id: 'dnaviewer', name: 'DNA Viewer', discipline: 'genetics',
      modelType: 'fully-interactive', section: 'lab',
      supportedOperations: ['enter a DNA sequence', 'calculate GC%', 'show complement and reverse complement', 'estimate Tm (Wallace rule)'],
      description: 'Sequence, GC%, complement, reverse complement.',
      assumptions: 'Only A, T, G, C accepted; Tm is the Wallace-rule estimate for short oligos only.'
    },
    // ---- Play Lab / guided-experiment equipment (simplified) ----
    {
      id: 'gram-stain', name: 'Gram Staining', discipline: 'microbiology',
      modelType: 'simplified', section: 'play',
      supportedOperations: ['apply reagents in order with rinses', 'time the decolorizer', 'call Gram-positive or Gram-negative under the microscope'],
      description: 'Gram staining game in Play Lab — reagent order and timed decolorizer on a random unknown.',
      assumptions: 'Simplified model: decolorizer timing is the main variable; real staining also depends on culture age and smear thickness.'
    },
    {
      id: 'vortex', name: 'Vortex Mixer', discipline: 'molecular biology',
      modelType: 'simplified', section: 'play',
      supportedOperations: ['mix a tube (used as a step inside Play Lab games)'],
      description: 'Vortex mixing as a step inside Play Lab games — no standalone instrument panel.',
      assumptions: 'Mixing is treated as complete when the step is done; no model of mixing time or shear.'
    },
    {
      id: 'water-bath', name: 'Water Bath / Heat Block', discipline: 'molecular biology',
      modelType: 'simplified', section: 'play',
      supportedOperations: ['incubate at a set temperature for a set time (as a step inside Play Lab games)'],
      description: 'Timed incubation as a step inside Play Lab games — no standalone instrument panel.',
      assumptions: 'Temperature is treated as held exactly; no ramp-up time or temperature-gradient model.'
    },
    // ---- Conceptual only: commonly mentioned, NOT simulated ----
    {
      id: 'hplc', name: 'HPLC', discipline: 'analytical chemistry',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'High-performance liquid chromatography — separates compounds in a liquid mobile phase under pressure.',
      assumptions: 'Not simulated in Labora. Retention time, resolution and peak area are not modelled.'
    },
    {
      id: 'mass-spec', name: 'Mass Spectrometer', discipline: 'analytical chemistry',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'Mass spectrometry — measures the mass-to-charge ratio of ions to identify molecules.',
      assumptions: 'Not simulated in Labora. No m/z spectra, fragmentation patterns or identification are modelled.'
    },
    {
      id: 'flow-cytometer', name: 'Flow Cytometer', discipline: 'cell biology',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'Flow cytometry — passes cells one by one through a laser and measures scatter and fluorescence per cell.',
      assumptions: 'Not simulated in Labora. No scatter plots, gating or per-cell fluorescence are modelled.'
    },
    {
      id: 'autoclave', name: 'Autoclave', discipline: 'microbiology',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'Autoclave — sterilises equipment and media with pressurised steam (typically 121 °C for 15–20 min).',
      assumptions: 'Not simulated in Labora. Sterilisation is described only; no temperature/pressure cycle is modelled.'
    },
    {
      id: 'incubator-shaker', name: 'Incubator Shaker', discipline: 'microbiology',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'Incubator shaker — grows liquid cultures at a controlled temperature while shaking for aeration.',
      assumptions: 'Not simulated in Labora. Growth curves, shaking speed and aeration are not modelled.'
    },
    {
      id: 'minus80-freezer', name: '−80 °C Freezer', discipline: 'molecular biology',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'Ultra-low temperature freezer for long-term storage of samples, enzymes and reagents.',
      assumptions: 'Not simulated in Labora. Storage is described only; no freeze–thaw or stability model exists.'
    },
    {
      id: 'nmr', name: 'NMR Spectrometer', discipline: 'chemistry',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'Nuclear magnetic resonance — determines molecular structure from the magnetic behaviour of nuclei.',
      assumptions: 'Not simulated in Labora. No spectra, chemical shifts or coupling are modelled.'
    },
    {
      id: 'ir-spectrometer', name: 'IR Spectrometer', discipline: 'chemistry',
      modelType: 'conceptual', section: '',
      supportedOperations: [],
      description: 'Infrared spectroscopy — identifies functional groups from how a sample absorbs infrared light.',
      assumptions: 'Not simulated in Labora. No IR spectra or peak assignments are modelled.'
    }
  ];

  // Name variants found in real lab manuals, mapped to registry ids.
  // 'nanodrop' is a brand of small-volume spectrophotometer, so it maps
  // to the spectrophotometer — it is NOT a separate instrument.
  var ALIASES = {
    'microscope': 'microscope', 'light microscope': 'microscope', 'compound microscope': 'microscope',
    'micropipette': 'pipette', 'pipette': 'pipette', 'p200': 'pipette', 'p20': 'pipette', 'p1000': 'pipette',
    'spectrophotometer': 'spectro', 'nanodrop': 'spectro', 'nano-drop': 'spectro', 'uv-vis': 'spectro', 'uv-vis spectrophotometer': 'spectro',
    'titration': 'titration', 'burette': 'titration',
    'gel electrophoresis': 'gel', 'agarose gel': 'gel', 'gel': 'gel', 'gel electrophoresis tank': 'gel',
    'chromatography': 'chrom', 'tlc': 'chrom', 'paper chromatography': 'chrom',
    'enzyme kinetics': 'enzyme',
    'centrifuge': 'centrifuge', 'microcentrifuge': 'centrifuge', 'micro-centrifuge': 'centrifuge',
    'pcr': 'pcr', 'thermal cycler': 'pcr', 'thermocycler': 'pcr', 'qpcr': 'pcr', 'quantitative pcr': 'pcr',
    'ph meter': 'phmeter', 'ph metre': 'phmeter',
    'analytical balance': 'balance', 'balance': 'balance',
    'dna viewer': 'dnaviewer', 'dna sequence': 'dnaviewer',
    'gram staining': 'gram-stain', 'gram stain': 'gram-stain',
    'vortex': 'vortex', 'vortex mixer': 'vortex',
    'water bath': 'water-bath', 'heat block': 'water-bath',
    'hplc': 'hplc', 'high-performance liquid chromatography': 'hplc',
    'mass spectrometer': 'mass-spec', 'mass spectrometry': 'mass-spec',
    'flow cytometer': 'flow-cytometer', 'flow cytometry': 'flow-cytometer',
    'autoclave': 'autoclave',
    'incubator shaker': 'incubator-shaker', 'shaking incubator': 'incubator-shaker',
    '-80 freezer': 'minus80-freezer', '−80 freezer': 'minus80-freezer', 'ultra-low freezer': 'minus80-freezer',
    'nmr': 'nmr', 'nmr spectrometer': 'nmr',
    'ir spectrometer': 'ir-spectrometer', 'infrared spectrometer': 'ir-spectrometer', 'ftir': 'ir-spectrometer'
  };

  function get(id) {
    for (var i = 0; i < INSTRUMENTS.length; i++) if (INSTRUMENTS[i].id === id) return INSTRUMENTS[i];
    return null;
  }
  function byName(name) {
    if (!name) return null;
    var key = String(name).trim().toLowerCase();
    if (ALIASES[key]) return get(ALIASES[key]);
    for (var i = 0; i < INSTRUMENTS.length; i++) {
      if (INSTRUMENTS[i].name.toLowerCase() === key) return INSTRUMENTS[i];
    }
    return null;
  }
  function isSimulated(id) {
    var r = get(id);
    return !!r && r.modelType !== 'conceptual';
  }
  function simulated() { return INSTRUMENTS.filter(function (r) { return r.modelType !== 'conceptual'; }); }
  function conceptual() { return INSTRUMENTS.filter(function (r) { return r.modelType === 'conceptual'; }); }

  window.LaboraRegistry = {
    INSTRUMENTS: INSTRUMENTS, ALIASES: ALIASES,
    get: get, byName: byName, isSimulated: isSimulated,
    simulated: simulated, conceptual: conceptual
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.LaboraRegistry;
})();
