// main.js - Core DJ Mixer Application Logic
import { generateDemoTrack } from './synthesizer.js';

// Global Audio Context (lazy initialized)
let audioCtx = null;

// Track Database
const trackLibrary = [
  { id: 1, title: "Neon Horizon", artist: "Beat Synthesizer", genre: "Electro House", bpm: 120, key: "8A", duration: "08.00", type: "house", buffer: null },
  { id: 2, title: "Acid Core", artist: "303 Injector", genre: "Acid Techno", bpm: 125, key: "5A", duration: "07.68", type: "techno", buffer: null },
  { id: 3, title: "Drum & Bass Roller", artist: "Breakbeat Syndicate", genre: "Drum & Bass", bpm: 174, key: "4A", duration: "05.51", type: "dnb", buffer: null },
  { id: 4, title: "Deep Space", artist: "Cosmic Wave", genre: "Progressive House", bpm: 122, key: "7A", duration: "07.87", type: "ambient", buffer: null }
];

// DJ Mixer State
const state = {
  limiter: true,
  masterGain: 1.0,
  crossfader: 0.0, // -1 (Deck A) to +1 (Deck B)
  cueMonitor: { A: true, B: false },
  decks: {
    A: {
      playing: false,
      buffer: null,
      source: null,
      startTime: 0,
      pausedTime: 0,
      playbackRate: 1.0,
      pitchSlider: 0.5, // 0..1 (0.5 is center)
      bpm: 120.0,
      originalBpm: 120.0,
      key: "8A",
      title: "Neon Horizon",
      artist: "Beat Synthesizer",
      loopActive: false,
      loopSize: 4, // beats
      loopStart: 0,
      loopEnd: 0,
      
      // Audio nodes
      gainNode: null,
      eqHi: null,
      eqMid: null,
      eqLo: null,
      filterLow: null,
      filterHigh: null,
      analyser: null,
      
      // DOM Elements
      canvas: null,
      ctx: null,
      bpmDisplay: null,
      keyDisplay: null,
      pitchDisplay: null,
      timeElapsedDisplay: null,
      timeRemainingDisplay: null,
      titleDisplay: null,
      artistDisplay: null,
      playButton: null,
      cueButton: null,
      syncButton: null,
      loopActiveButton: null,
      
      // Knobs local values
      gainVal: 1.0,
      hiVal: 1.0,
      midVal: 1.0,
      loVal: 1.0,
      filterVal: 0.0,
    },
    B: {
      playing: false,
      buffer: null,
      source: null,
      startTime: 0,
      pausedTime: 0,
      playbackRate: 1.0,
      pitchSlider: 0.5,
      bpm: 125.0,
      originalBpm: 125.0,
      key: "5A",
      title: "Acid Core",
      artist: "303 Injector",
      loopActive: false,
      loopSize: 4,
      loopStart: 0,
      loopEnd: 0,
      
      // Audio nodes
      gainNode: null,
      eqHi: null,
      eqMid: null,
      eqLo: null,
      filterLow: null,
      filterHigh: null,
      analyser: null,
      
      // DOM Elements
      canvas: null,
      ctx: null,
      bpmDisplay: null,
      keyDisplay: null,
      pitchDisplay: null,
      timeElapsedDisplay: null,
      timeRemainingDisplay: null,
      titleDisplay: null,
      artistDisplay: null,
      playButton: null,
      cueButton: null,
      syncButton: null,
      loopActiveButton: null,
      
      // Knobs local values
      gainVal: 1.0,
      hiVal: 1.0,
      midVal: 1.0,
      loVal: 1.0,
      filterVal: 0.0,
    }
  },
  
  // Shared Master Audio Nodes
  masterLimiterNode: null,
  masterGainNode: null,
  analyserMasterL: null,
  analyserMasterR: null,
  splitter: null,
};

// Initial setup
window.addEventListener("DOMContentLoaded", () => {
  initDOMReferences();
  setupEventListeners();
  populateLibrary();
  renderWaveformsStatic();
  animateClock();
  
  // Start animation loops (VU & Scroll waveforms)
  requestAnimationFrame(animationLoop);
});

// Cache DOM elements
function initDOMReferences() {
  const getDeckDOM = (id) => ({
    canvas: document.getElementById(`deck-${id.toLowerCase()}-waveform`),
    bpmDisplay: document.getElementById(`deck-${id.toLowerCase()}-bpm`),
    keyDisplay: document.getElementById(`deck-${id.toLowerCase()}-key`),
    pitchDisplay: document.getElementById(`deck-${id.toLowerCase()}-pitch-readout`),
    timeElapsedDisplay: document.getElementById(`deck-${id.toLowerCase()}-time-elapsed`),
    timeRemainingDisplay: document.getElementById(`deck-${id.toLowerCase()}-time-remaining`),
    titleDisplay: document.getElementById(`deck-${id.toLowerCase()}-title`),
    artistDisplay: document.getElementById(`deck-${id.toLowerCase()}-artist`),
    playButton: document.getElementById(`deck-${id.toLowerCase()}-play`),
    cueButton: document.getElementById(`deck-${id.toLowerCase()}-cue`),
    syncButton: document.getElementById(`deck-${id.toLowerCase()}-sync`),
    loopActiveButton: document.getElementById(`deck-${id.toLowerCase()}-loop-toggle`),
  });
  
  state.decks.A = { ...state.decks.A, ...getDeckDOM('A') };
  state.decks.B = { ...state.decks.B, ...getDeckDOM('B') };
  
  state.decks.A.ctx = state.decks.A.canvas.getContext('2d');
  state.decks.B.ctx = state.decks.B.canvas.getContext('2d');
  
  // High DPI canvas support
  resizeCanvas(state.decks.A.canvas);
  resizeCanvas(state.decks.B.canvas);
}

function resizeCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * window.devicePixelRatio;
  canvas.height = rect.height * window.devicePixelRatio;
}

// Lazy init audio nodes
function initAudio() {
  if (audioCtx) return;
  
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  
  // Master Chain:
  // Deck Node Chain -> Crossfader Nodes -> Master Splitter -> Analysers -> Master Gain -> Limiter -> Destination
  
  state.masterGainNode = audioCtx.createGain();
  state.masterGainNode.gain.value = state.masterGain;
  
  state.masterLimiterNode = audioCtx.createDynamicsCompressor();
  state.masterLimiterNode.threshold.value = -1.0; // -1dB threshold
  state.masterLimiterNode.knee.value = 0.0; // hard knee
  state.masterLimiterNode.ratio.value = 20.0; // peak limiter
  state.masterLimiterNode.attack.value = 0.001; // 1ms attack
  state.masterLimiterNode.release.value = 0.1; // 100ms release
  
  // Master Level Analysers (Split Stereo)
  state.splitter = audioCtx.createChannelSplitter(2);
  state.analyserMasterL = audioCtx.createAnalyser();
  state.analyserMasterR = audioCtx.createAnalyser();
  state.analyserMasterL.fftSize = 1024;
  state.analyserMasterR.fftSize = 1024;
  
  // Route Master Chain
  state.masterGainNode.connect(state.masterLimiterNode);
  state.masterLimiterNode.connect(audioCtx.destination);
  
  // Set up both decks
  setupDeckAudioChain('A');
  setupDeckAudioChain('B');
  
  document.getElementById('status-dot').classList.add('online');
  document.getElementById('status-text').innerText = "AUDIO ENGINE: READY";
}

function setupDeckAudioChain(deckId) {
  const deck = state.decks[deckId];
  
  deck.gainNode = audioCtx.createGain();
  deck.gainNode.gain.value = deck.gainVal;
  
  deck.eqHi = audioCtx.createBiquadFilter();
  deck.eqHi.type = 'highshelf';
  deck.eqHi.frequency.value = 10000;
  deck.eqHi.gain.value = dbFromKnob(deck.hiVal);
  
  deck.eqMid = audioCtx.createBiquadFilter();
  deck.eqMid.type = 'peaking';
  deck.eqMid.frequency.value = 1500;
  deck.eqMid.Q.value = 1.0;
  deck.eqMid.gain.value = dbFromKnob(deck.midVal);
  
  deck.eqLo = audioCtx.createBiquadFilter();
  deck.eqLo.type = 'lowshelf';
  deck.eqLo.frequency.value = 250;
  deck.eqLo.gain.value = dbFromKnob(deck.loVal);
  
  deck.filterLow = audioCtx.createBiquadFilter();
  deck.filterLow.type = 'lowpass';
  deck.filterLow.frequency.value = 20000;
  
  deck.filterHigh = audioCtx.createBiquadFilter();
  deck.filterHigh.type = 'highpass';
  deck.filterHigh.frequency.value = 10;
  
  deck.analyser = audioCtx.createAnalyser();
  deck.analyser.fftSize = 512;
  
  // Routing: Source -> EQ Lo -> EQ Mid -> EQ Hi -> Filter Low -> Filter High -> Analyser -> Volume Gain -> Crossfader Gain -> Master Chain
  deck.eqLo.connect(deck.eqMid);
  deck.eqMid.connect(deck.eqHi);
  deck.eqHi.connect(deck.filterLow);
  deck.filterLow.connect(deck.filterHigh);
  deck.filterHigh.connect(deck.analyser);
  deck.analyser.connect(deck.gainNode);
  
  // Connect deck gain to Master Gain node (scaled by crossfader)
  updateCrossfaderGains();
}

function updateCrossfaderGains() {
  if (!audioCtx) return;
  
  // Crossfader standard constant-power curve
  // state.crossfader goes from -1 to +1
  const u = (state.crossfader + 1) / 2; // scale to 0..1
  
  const gainA = Math.cos(u * Math.PI / 2);
  const gainB = Math.sin(u * Math.PI / 2);
  
  // Apply master limiter toggle logic
  if (state.decks.A.gainNode) {
    // We disconnect and connect through splitter/master chain
    state.decks.A.gainNode.disconnect();
    state.decks.B.gainNode.disconnect();
    
    // Create crossfader gain scaling nodes or apply directly to gainNode
    // Actually, we route both decks through Master gain
    // Scale local deck outputs by crossfader coefficient
    const volumeA = state.decks.A.gainVal * gainA;
    const volumeB = state.decks.B.gainVal * gainB;
    
    state.decks.A.gainNode.gain.setValueAtTime(volumeA, audioCtx.currentTime);
    state.decks.B.gainNode.gain.setValueAtTime(volumeB, audioCtx.currentTime);
    
    // Splitting master signal to check L/R VUs
    state.decks.A.gainNode.connect(state.masterGainNode);
    state.decks.B.gainNode.connect(state.masterGainNode);
    
    // For stereo VU monitoring
    state.masterGainNode.connect(state.splitter);
    state.splitter.connect(state.analyserMasterL, 0);
    state.splitter.connect(state.analyserMasterR, 1);
  }
}

// Convert 0..2 knob value to dB scale (-40dB to +6dB)
function dbFromKnob(val) {
  if (val === 1) return 0;
  if (val > 1) {
    return (val - 1) * 6; // max +6dB
  } else {
    return (val - 1) * 40; // min -40dB (kill)
  }
}

// DB to Gain coefficient
function gainFromDb(db) {
  return Math.pow(10, db / 20);
}

// Set up UI components & drag behaviors
function setupEventListeners() {
  // Global Knobs (Master Vol)
  setupKnobDrag(document.getElementById('master-gain-knob'), (val) => {
    state.masterGain = val;
    document.getElementById('master-gain-val').innerText = (20 * Math.log10(val || 0.001)).toFixed(1) + " dB";
    if (state.masterGainNode) {
      state.masterGainNode.gain.setValueAtTime(val, audioCtx.currentTime);
    }
  });
  
  // Limiter Switch
  document.getElementById('limiter-toggle').addEventListener('change', (e) => {
    state.limiter = e.target.checked;
    const led = document.getElementById('limiter-led');
    if (state.limiter) {
      led.classList.add('active');
      if (state.masterLimiterNode) state.masterLimiterNode.threshold.value = -1.0;
    } else {
      led.classList.remove('active');
      if (state.masterLimiterNode) state.masterLimiterNode.threshold.value = 10.0; // disable limit threshold
    }
  });
  
  // Channel controls (Knobs)
  const knobIds = [
    { id: 'ch1-gain', deck: 'A', param: 'gain' },
    { id: 'ch1-hi', deck: 'A', param: 'hi' },
    { id: 'ch1-mid', deck: 'A', param: 'mid' },
    { id: 'ch1-lo', deck: 'A', param: 'lo' },
    { id: 'ch1-filter', deck: 'A', param: 'filter' },
    
    { id: 'ch2-gain', deck: 'B', param: 'gain' },
    { id: 'ch2-hi', deck: 'B', param: 'hi' },
    { id: 'ch2-mid', deck: 'B', param: 'mid' },
    { id: 'ch2-lo', deck: 'B', param: 'lo' },
    { id: 'ch2-filter', deck: 'B', param: 'filter' },
  ];
  
  knobIds.forEach(k => {
    const el = document.getElementById(k.id);
    setupKnobDrag(el, (val) => {
      updateDeckParam(k.deck, k.param, val);
    });
  });
  
  // Faders
  setupFaderVerticalDrag(document.getElementById('ch1-fader-track'), document.getElementById('ch1-fader-handle'), (val) => {
    state.decks.A.gainVal = val;
    updateCrossfaderGains();
  });
  
  setupFaderVerticalDrag(document.getElementById('ch2-fader-track'), document.getElementById('ch2-fader-handle'), (val) => {
    state.decks.B.gainVal = val;
    updateCrossfaderGains();
  });
  
  // Crossfader
  setupFaderHorizontalDrag(document.getElementById('crossfader-track'), document.getElementById('crossfader-handle'), (val) => {
    state.crossfader = val;
    updateCrossfaderGains();
  });
  
  // Pitch Sliders
  setupFaderVerticalDrag(document.getElementById('deck-a-pitch-track'), document.getElementById('deck-a-pitch-handle'), (val) => {
    updatePitch('A', val);
  }, false); // invert pitch drag (top is negative/slower or positive/faster, usually DJ sliders have + at bottom. Let's do Standard: bottom is + pitch, top is - pitch)
  
  setupFaderVerticalDrag(document.getElementById('deck-b-pitch-track'), document.getElementById('deck-b-pitch-handle'), (val) => {
    updatePitch('B', val);
  }, false);
  
  // Pitch bend buttons
  document.getElementById('deck-a-bend-plus').addEventListener('mousedown', () => pitchBend('A', 0.05));
  document.getElementById('deck-a-bend-minus').addEventListener('mousedown', () => pitchBend('A', -0.05));
  document.getElementById('deck-b-bend-plus').addEventListener('mousedown', () => pitchBend('B', 0.05));
  document.getElementById('deck-b-bend-minus').addEventListener('mousedown', () => pitchBend('B', -0.05));
  
  document.addEventListener('mouseup', () => {
    resetPitchBend('A');
    resetPitchBend('B');
  });
  
  // Transport controls
  setupTransportHandlers('A');
  setupTransportHandlers('B');
  
  // Headphone cue monitor toggles
  document.getElementById('ch1-cue-monitor').addEventListener('click', (e) => {
    state.cueMonitor.A = !state.cueMonitor.A;
    e.target.classList.toggle('active', state.cueMonitor.A);
  });
  
  document.getElementById('ch2-cue-monitor').addEventListener('click', (e) => {
    state.cueMonitor.B = !state.cueMonitor.B;
    e.target.classList.toggle('active', state.cueMonitor.B);
  });
  
  // Loop Size Selectors
  const setupLoopSizeButtons = (deckId) => {
    const buttons = document.querySelectorAll(`#deck-${deckId.toLowerCase()} .btn-loop-size`);
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        buttons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const size = parseInt(btn.dataset.size);
        state.decks[deckId].loopSize = size;
        if (state.decks[deckId].loopActive) {
          recalculateLoop(deckId);
        }
      });
    });
    
    // Half/double loop buttons
    document.getElementById(`deck-${deckId.toLowerCase()}-loop-half`).addEventListener('click', () => {
      const activeBtn = document.querySelector(`#deck-${deckId.toLowerCase()} .btn-loop-size.active`);
      let size = state.decks[deckId].loopSize / 2;
      if (size < 0.25) size = 0.25;
      state.decks[deckId].loopSize = size;
      
      // Update sizes active label if exact matching
      buttons.forEach(b => b.classList.remove('active'));
      const match = document.querySelector(`#deck-${deckId.toLowerCase()} .btn-loop-size[data-size="${size}"]`);
      if (match) match.classList.add('active');
      
      if (state.decks[deckId].loopActive) recalculateLoop(deckId);
    });
    
    document.getElementById(`deck-${deckId.toLowerCase()}-loop-double`).addEventListener('click', () => {
      const activeBtn = document.querySelector(`#deck-${deckId.toLowerCase()} .btn-loop-size.active`);
      let size = state.decks[deckId].loopSize * 2;
      if (size > 64) size = 64;
      state.decks[deckId].loopSize = size;
      
      buttons.forEach(b => b.classList.remove('active'));
      const match = document.querySelector(`#deck-${deckId.toLowerCase()} .btn-loop-size[data-size="${size}"]`);
      if (match) match.classList.add('active');
      
      if (state.decks[deckId].loopActive) recalculateLoop(deckId);
    });
  };
  
  setupLoopSizeButtons('A');
  setupLoopSizeButtons('B');
  
  // Drag & drop file loaders
  const dropzone = document.getElementById('drop-zone');
  
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    // only remove if we leave window
    if (e.target === window || e.target === document.body || e.clientX === 0) {
      dropzone.classList.remove('dragover');
    }
  });
  
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleFilesImport(e.dataTransfer.files);
  });
  
  document.getElementById('file-import').addEventListener('change', (e) => {
    handleFilesImport(e.target.files);
  });
  
  // Seek bar scrub logic on waveform canvases
  setupWaveformScrub('A');
  setupWaveformScrub('B');
  
  // Window resize layout update
  window.addEventListener('resize', () => {
    resizeCanvas(state.decks.A.canvas);
    resizeCanvas(state.decks.B.canvas);
  });
}

// Custom Knob dragging handler
function setupKnobDrag(knob, callback) {
  const min = parseFloat(knob.dataset.min);
  const max = parseFloat(knob.dataset.max);
  const def = parseFloat(knob.dataset.default || 0);
  
  // Set default initial visual angle
  updateKnobVisual(knob, parseFloat(knob.dataset.value), min, max);
  
  knob.addEventListener('pointerdown', (e) => {
    initAudio(); // Lazy init AudioContext on first touch
    
    knob.setPointerCapture(e.pointerId);
    
    const startY = e.clientY;
    const startValue = parseFloat(knob.dataset.value);
    const range = max - min;
    const sensitivity = 0.005 * range; // speed of turning
    
    const onPointerMove = (eMove) => {
      const deltaY = startY - eMove.clientY;
      let newValue = startValue + deltaY * sensitivity;
      newValue = Math.max(min, Math.min(max, newValue));
      
      knob.dataset.value = newValue;
      updateKnobVisual(knob, newValue, min, max);
      callback(newValue);
    };
    
    const onPointerUp = (eUp) => {
      knob.releasePointerCapture(eUp.pointerId);
      knob.removeEventListener('pointermove', onPointerMove);
      knob.removeEventListener('pointerup', onPointerUp);
    };
    
    knob.addEventListener('pointermove', onPointerMove);
    knob.addEventListener('pointerup', onPointerUp);
  });
  
  // Double click reset to default value
  knob.addEventListener('dblclick', () => {
    knob.dataset.value = def;
    updateKnobVisual(knob, def, min, max);
    callback(def);
  });
}

function updateKnobVisual(knob, value, min, max) {
  const cap = knob.querySelector('.knob-cap');
  const percent = (value - min) / (max - min);
  const deg = -135 + percent * 270; // 270 degree rotation range
  
  if (cap) cap.style.transform = `rotate(${deg}deg)`;
}

// Custom Fader vertical dragging handler
function setupFaderVerticalDrag(track, handle, callback, inverted = false) {
  track.addEventListener('pointerdown', (e) => {
    initAudio();
    track.setPointerCapture(e.pointerId);
    
    const updatePosition = (clientY) => {
      const rect = track.getBoundingClientRect();
      let relativeY = (rect.bottom - clientY) / rect.height; // 0 (bottom) to 1 (top)
      
      if (inverted) {
        // usually pitch is inverted so slider top is slower (-), bottom is faster (+)
        relativeY = (clientY - rect.top) / rect.height;
      }
      
      relativeY = Math.max(0, Math.min(1, relativeY));
      handle.style.bottom = `${relativeY * 100}%`;
      callback(relativeY);
    };
    
    updatePosition(e.clientY);
    
    const onPointerMove = (eMove) => {
      updatePosition(eMove.clientY);
    };
    
    const onPointerUp = (eUp) => {
      track.releasePointerCapture(eUp.pointerId);
      track.removeEventListener('pointermove', onPointerMove);
      track.removeEventListener('pointerup', onPointerUp);
    };
    
    track.addEventListener('pointermove', onPointerMove);
    track.addEventListener('pointerup', onPointerUp);
  });
}

// Custom Fader horizontal dragging handler (Crossfader)
function setupFaderHorizontalDrag(track, handle, callback) {
  track.addEventListener('pointerdown', (e) => {
    initAudio();
    track.setPointerCapture(e.pointerId);
    
    const updatePosition = (clientX) => {
      const rect = track.getBoundingClientRect();
      const relativeX = (clientX - rect.left) / rect.width; // 0 to 1
      const val = Math.max(0, Math.min(1, relativeX));
      handle.style.left = `${val * 100}%`;
      
      // Convert to -1 (left) to 1 (right)
      const crossVal = val * 2 - 1;
      callback(crossVal);
    };
    
    updatePosition(e.clientX);
    
    const onPointerMove = (eMove) => {
      updatePosition(eMove.clientX);
    };
    
    const onPointerUp = (eUp) => {
      track.releasePointerCapture(eUp.pointerId);
      track.removeEventListener('pointermove', onPointerMove);
      track.removeEventListener('pointerup', onPointerUp);
    };
    
    track.addEventListener('pointermove', onPointerMove);
    track.addEventListener('pointerup', onPointerUp);
  });
}

// Update EQ, Gain, and Filter nodes on the fly
function updateDeckParam(deckId, param, value) {
  const deck = state.decks[deckId];
  
  if (param === 'gain') {
    deck.gainVal = value;
    const db = value > 0 ? (20 * Math.log10(value)).toFixed(1) : "-inf";
    document.getElementById(`ch${deckId === 'A' ? 1 : 2}-gain-val`).innerText = `${db} dB`;
    updateCrossfaderGains();
  }
  else if (param === 'hi') {
    deck.hiVal = value;
    const db = dbFromKnob(value);
    document.getElementById(`ch${deckId === 'A' ? 1 : 2}-hi-val`).innerText = `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
    if (deck.eqHi) deck.eqHi.gain.setValueAtTime(db, audioCtx.currentTime);
  }
  else if (param === 'mid') {
    deck.midVal = value;
    const db = dbFromKnob(value);
    document.getElementById(`ch${deckId === 'A' ? 1 : 2}-mid-val`).innerText = `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
    if (deck.eqMid) deck.eqMid.gain.setValueAtTime(db, audioCtx.currentTime);
  }
  else if (param === 'lo') {
    deck.loVal = value;
    const db = dbFromKnob(value);
    document.getElementById(`ch${deckId === 'A' ? 1 : 2}-lo-val`).innerText = `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
    if (deck.eqLo) deck.eqLo.gain.setValueAtTime(db, audioCtx.currentTime);
  }
  else if (param === 'filter') {
    deck.filterVal = value;
    const valText = document.getElementById(`ch${deckId === 'A' ? 1 : 2}-filter-val`);
    
    if (Math.abs(value) < 0.05) {
      valText.innerText = "OFF";
      if (deck.filterLow) deck.filterLow.frequency.setValueAtTime(22000, audioCtx.currentTime);
      if (deck.filterHigh) deck.filterHigh.frequency.setValueAtTime(10, audioCtx.currentTime);
    } else if (value < 0) {
      // Lowpass Filter: maps -1..0 to 80Hz..20000Hz logarithmically
      valText.innerText = "LPF";
      const freq = 20000 * Math.pow(10, value * 2.4); // scale down to ~80Hz
      if (deck.filterLow) deck.filterLow.frequency.setValueAtTime(freq, audioCtx.currentTime);
      if (deck.filterHigh) deck.filterHigh.frequency.setValueAtTime(10, audioCtx.currentTime);
    } else {
      // Highpass Filter: maps 0..1 to 10Hz..4000Hz logarithmically
      valText.innerText = "HPF";
      const freq = 10 * Math.pow(10, value * 2.6); // scale up to ~4000Hz
      if (deck.filterHigh) deck.filterHigh.frequency.setValueAtTime(freq, audioCtx.currentTime);
      if (deck.filterLow) deck.filterLow.frequency.setValueAtTime(22000, audioCtx.currentTime);
    }
  }
}

// Adjust deck play rate and BPM based on pitch slider position
function updatePitch(deckId, sliderVal) {
  const deck = state.decks[deckId];
  deck.pitchSlider = sliderVal;
  
  // Standard DJ pitch slider: 0.5 is neutral. Range ±10% playback rate.
  // 0.0 is top (slowest: -10%), 1.0 is bottom (fastest: +10%)
  const pitchPercent = (sliderVal - 0.5) * 2 * 0.10;
  deck.playbackRate = 1.0 + pitchPercent;
  
  deck.bpm = deck.originalBpm * deck.playbackRate;
  
  // Update displays
  deck.bpmDisplay.innerText = deck.bpm.toFixed(2);
  deck.pitchDisplay.innerText = `${pitchPercent >= 0 ? '+' : ''}${(pitchPercent * 100).toFixed(2)}%`;
  
  // Apply to running source Node
  if (deck.playing && deck.source) {
    deck.source.playbackRate.setValueAtTime(deck.playbackRate, audioCtx.currentTime);
  }
}

function pitchBend(deckId, amount) {
  const deck = state.decks[deckId];
  if (!deck.playing || !deck.source) return;
  
  // Temporarily adjust playbackRate
  deck.source.playbackRate.setValueAtTime(deck.playbackRate + amount, audioCtx.currentTime);
}

function resetPitchBend(deckId) {
  const deck = state.decks[deckId];
  if (!deck.playing || !deck.source) return;
  
  deck.source.playbackRate.setValueAtTime(deck.playbackRate, audioCtx.currentTime);
}

// Render Track library rows
function populateLibrary() {
  const tbody = document.getElementById('library-tbody');
  tbody.innerHTML = "";
  
  trackLibrary.forEach((track, i) => {
    const tr = document.createElement('tr');
    tr.id = `library-row-${track.id}`;
    
    // Quick procedural artwork canvas representation
    const genreColor = getGenreColor(track.genre);
    
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>
        <div class="artwork-thumb" style="background-image: linear-gradient(135deg, ${genreColor}33, ${genreColor}bb)">
          <span>♫</span>
        </div>
      </td>
      <td><strong>${track.title}</strong></td>
      <td>${track.artist}</td>
      <td><span class="status-text" style="color: ${genreColor}">${track.genre}</span></td>
      <td class="align-right font-gold">${track.bpm}</td>
      <td class="align-center">${track.key}</td>
      <td class="align-right">${track.duration}</td>
      <td class="align-center">
        <button class="btn-load btn-load-a" onclick="window.loadTrackToDeck(${track.id}, 'A')">LOAD A</button>
        <button class="btn-load btn-load-b" onclick="window.loadTrackToDeck(${track.id}, 'B')">LOAD B</button>
      </td>
    `;
    
    tbody.appendChild(tr);
  });
  
  document.getElementById('library-count').innerText = trackLibrary.length;
}

function getGenreColor(genre) {
  if (genre.includes("House")) return "#ffb703";
  if (genre.includes("Techno")) return "#ef233c";
  if (genre.includes("Drum")) return "#00ffcc";
  return "#3a86c8";
}

// Core deck operations (LOAD, PLAY, CUE, SYNC, SEEK)
async function loadTrack(trackId, deckId) {
  initAudio();
  
  const deck = state.decks[deckId];
  const track = trackLibrary.find(t => t.id === trackId);
  if (!track) return;
  
  // Stop existing playback
  if (deck.playing) {
    stopPlayback(deckId);
  }
  
  deck.title = track.title;
  deck.artist = track.artist;
  deck.originalBpm = track.bpm;
  deck.bpm = track.bpm * deck.playbackRate;
  deck.key = track.key;
  deck.currentTime = 0;
  deck.pausedTime = 0;
  deck.loopActive = false;
  deck.loopActiveButton.classList.remove('active');
  
  // Set UI displaying titles
  deck.titleDisplay.innerText = track.title;
  deck.artistDisplay.innerText = track.artist;
  deck.bpmDisplay.innerText = deck.bpm.toFixed(2);
  deck.keyDisplay.innerText = track.key;
  
  // Synthesize loop buffer if not loaded
  if (!track.buffer) {
    deck.titleDisplay.innerText = "RENDERING SYNTH...";
    track.buffer = await generateDemoTrack(track.bpm, track.type, audioCtx);
    deck.titleDisplay.innerText = track.title;
  }
  
  deck.buffer = track.buffer;
  deck.duration = track.buffer.duration;
  
  // Pre-calculate visual peaks for background
  deck.visualizerPeaks = getPeaksFromBuffer(deck.buffer, 400);
  
  // Reset loops
  recalculateLoop(deckId);
  
  // Render waveform static preview
  drawWaveform(deckId);
  
  // Highlight currently loaded tracks in the library
  document.querySelectorAll('#library-tbody tr').forEach(r => r.classList.remove('playing'));
  document.getElementById(`library-row-${trackId}`).classList.add('playing');
}
window.loadTrackToDeck = loadTrack; // Attach globally for HTML button access

function getPeaksFromBuffer(buffer, width) {
  const data = buffer.getChannelData(0); // Left channel
  const step = Math.ceil(data.length / width);
  const peaks = [];
  
  for (let i = 0; i < width; i++) {
    let max = 0;
    const start = i * step;
    const end = Math.min(start + step, data.length);
    for (let j = start; j < end; j++) {
      const val = Math.abs(data[j]);
      if (val > max) max = val;
    }
    peaks.push(max);
  }
  return peaks;
}

function startPlayback(deckId) {
  const deck = state.decks[deckId];
  if (!deck.buffer) return;
  
  if (deck.playing) return;
  
  // Audio Buffer Source Node creation
  deck.source = audioCtx.createBufferSource();
  deck.source.buffer = deck.buffer;
  deck.source.playbackRate.setValueAtTime(deck.playbackRate, audioCtx.currentTime);
  
  // Connect routing
  deck.source.connect(deck.eqLo);
  
  // Handle looping logic inside Web Audio
  if (deck.loopActive) {
    deck.source.loop = true;
    deck.source.loopStart = deck.loopStart;
    deck.source.loopEnd = deck.loopEnd;
  } else {
    deck.source.loop = false;
  }
  
  // Handle offset start
  const startOffset = deck.pausedTime;
  deck.source.start(0, startOffset);
  
  deck.startTime = audioCtx.currentTime - (startOffset / deck.playbackRate);
  deck.playing = true;
  
  // Update Buttons UI
  deck.playButton.classList.add('active');
  deck.playButton.querySelector('.play-icon').style.display = 'none';
  deck.playButton.querySelector('.pause-icon').style.display = 'inline';
}

function stopPlayback(deckId) {
  const deck = state.decks[deckId];
  if (!deck.playing) return;
  
  deck.pausedTime = (audioCtx.currentTime - deck.startTime) * deck.playbackRate;
  if (deck.pausedTime >= deck.duration) {
    deck.pausedTime = 0; // reset
  }
  
  try {
    deck.source.stop();
  } catch (err) {}
  
  deck.playing = false;
  deck.playButton.classList.remove('active');
  deck.playButton.querySelector('.play-icon').style.display = 'inline';
  deck.playButton.querySelector('.pause-icon').style.display = 'none';
}

function setupTransportHandlers(deckId) {
  const deck = state.decks[deckId];
  
  deck.playButton.addEventListener('click', () => {
    if (deck.playing) {
      stopPlayback(deckId);
    } else {
      startPlayback(deckId);
    }
  });
  
  // CUE: DJ Cue logic
  deck.cueButton.addEventListener('mousedown', () => {
    initAudio();
    
    if (deck.playing) {
      // Jumps to 0 (or start) and pauses
      stopPlayback(deckId);
      deck.pausedTime = 0;
      deck.cueButton.classList.add('active');
    } else {
      // Hold-to-play from start
      deck.pausedTime = 0;
      startPlayback(deckId);
      deck.cueButton.classList.add('active');
    }
  });
  
  deck.cueButton.addEventListener('mouseup', () => {
    if (!deck.playing) return;
    // Release jumps back to cue point (0) and pauses
    stopPlayback(deckId);
    deck.pausedTime = 0;
    deck.cueButton.classList.remove('active');
  });
  
  // SYNC: Matches this deck's BPM and grid phase to the other deck
  deck.syncButton.addEventListener('click', () => {
    const otherDeckId = deckId === 'A' ? 'B' : 'A';
    const other = state.decks[otherDeckId];
    
    if (!other.buffer) return;
    
    // Sync BPM
    deck.bpm = other.bpm;
    deck.playbackRate = deck.bpm / deck.originalBpm;
    
    const sliderVal = 0.5 + ((deck.playbackRate - 1.0) / 0.20); // map back to 0..1 fader position
    document.getElementById(`deck-${deckId.toLowerCase()}-pitch-handle`).style.bottom = `${sliderVal * 100}%`;
    
    deck.bpmDisplay.innerText = deck.bpm.toFixed(2);
    deck.pitchDisplay.innerText = `${(deck.playbackRate - 1.0) >= 0 ? '+' : ''}${((deck.playbackRate - 1.0) * 100).toFixed(2)}%`;
    
    // Apply pitch value to audio thread
    if (deck.playing && deck.source) {
      deck.source.playbackRate.setValueAtTime(deck.playbackRate, audioCtx.currentTime);
    }
    
    // Quantize play time alignment
    if (deck.playing && other.playing) {
      // Align beat phase
      const beatLen = 60 / deck.bpm;
      const otherElapsed = (audioCtx.currentTime - other.startTime) * other.playbackRate;
      const currentBeatIdx = Math.round(otherElapsed / beatLen);
      const targetTime = currentBeatIdx * beatLen;
      
      // Stop and restart aligned
      stopPlayback(deckId);
      deck.pausedTime = targetTime % deck.duration;
      startPlayback(deckId);
    }
    
    // Flash button feedback
    deck.syncButton.classList.add('active');
    setTimeout(() => deck.syncButton.classList.remove('active'), 250);
  });
  
  // LOOP TOGGLE
  deck.loopActiveButton.addEventListener('click', () => {
    deck.loopActive = !deck.loopActive;
    deck.loopActiveButton.classList.toggle('active', deck.loopActive);
    
    if (deck.loopActive) {
      recalculateLoop(deckId);
    }
    
    if (deck.playing && deck.source) {
      deck.source.loop = deck.loopActive;
      if (deck.loopActive) {
        deck.source.loopStart = deck.loopStart;
        deck.source.loopEnd = deck.loopEnd;
      }
    }
  });
  
  // SEEK BUTTONS
  document.getElementById(`deck-${deckId.toLowerCase()}-seek-back`).addEventListener('click', () => {
    seekDeck(deckId, -2.0);
  });
  document.getElementById(`deck-${deckId.toLowerCase()}-seek-forward`).addEventListener('click', () => {
    seekDeck(deckId, 2.0);
  });
}

function seekDeck(deckId, amountSecs) {
  const deck = state.decks[deckId];
  if (!deck.buffer) return;
  
  let wasPlaying = deck.playing;
  if (wasPlaying) stopPlayback(deckId);
  
  deck.pausedTime = Math.max(0, Math.min(deck.duration, deck.pausedTime + amountSecs));
  
  if (wasPlaying) startPlayback(deckId);
}

function recalculateLoop(deckId) {
  const deck = state.decks[deckId];
  if (!deck.buffer) return;
  
  const beatLen = 60 / deck.bpm;
  const loopDuration = deck.loopSize * beatLen;
  
  // Quantize loop start to the nearest beat grid
  const currentElapsed = deck.playing 
    ? (audioCtx.currentTime - deck.startTime) * deck.playbackRate
    : deck.pausedTime;
    
  const currentBeatIdx = Math.floor(currentElapsed / beatLen);
  deck.loopStart = currentBeatIdx * beatLen;
  deck.loopEnd = Math.min(deck.duration, deck.loopStart + loopDuration);
}

// Waveform Canvas click-to-seek scrub
function setupWaveformScrub(deckId) {
  const deck = state.decks[deckId];
  const canvas = deck.canvas;
  
  canvas.addEventListener('pointerdown', (e) => {
    if (!deck.buffer) return;
    
    const scrubTo = (clientX) => {
      const rect = canvas.getBoundingClientRect();
      const relativeX = (clientX - rect.left) / rect.width; // 0..1
      
      // Calculate selected time
      // The waveform displays scrollable range of e.g. 6 seconds around the playhead, 
      // but clicking scrubs to that absolute point in the track visible window
      // Visible range: [currentTime - 3s, currentTime + 3s]
      const visibleDuration = 6.0;
      const currentElapsed = deck.playing 
        ? (audioCtx.currentTime - deck.startTime) * deck.playbackRate
        : deck.pausedTime;
        
      const tMin = currentElapsed - visibleDuration / 2;
      const targetTime = tMin + relativeX * visibleDuration;
      
      const clampedTime = Math.max(0, Math.min(deck.duration, targetTime));
      
      let wasPlaying = deck.playing;
      if (wasPlaying) stopPlayback(deckId);
      
      deck.pausedTime = clampedTime;
      
      if (wasPlaying) startPlayback(deckId);
    };
    
    scrubTo(e.clientX);
    
    const onPointerMove = (eMove) => {
      scrubTo(eMove.clientX);
    };
    
    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
    
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  });
}

// Render dynamic scrolling waveforms on Canvas
function drawWaveform(deckId) {
  const deck = state.decks[deckId];
  const canvas = deck.canvas;
  const ctx = deck.ctx;
  if (!canvas || !ctx) return;
  
  const w = canvas.width;
  const h = canvas.height;
  
  ctx.clearRect(0, 0, w, h);
  
  // Draw empty state grid if no buffer loaded
  if (!deck.buffer || !deck.visualizerPeaks) {
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    return;
  }
  
  // Calculate window times
  const elapsed = deck.playing 
    ? (audioCtx.currentTime - deck.startTime) * deck.playbackRate
    : deck.pausedTime;
    
  const visibleDuration = 6.0; // 6 seconds total window
  const tMin = elapsed - visibleDuration / 2;
  const tMax = elapsed + visibleDuration / 2;
  
  // 1. Draw Beat Grid Markers
  const beatLen = 60 / deck.bpm;
  const firstBeatIdx = Math.floor(tMin / beatLen);
  const lastBeatIdx = Math.ceil(tMax / beatLen);
  
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]); // Dotted grid markers
  
  for (let b = firstBeatIdx; b <= lastBeatIdx; b++) {
    const tBeat = b * beatLen;
    const x = ((tBeat - tMin) / visibleDuration) * w;
    if (x >= 0 && x <= w) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      
      // Beat count labels
      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.font = '10px Roboto Condensed';
      ctx.fillText((b % 4 + 1).toString(), x + 4, 14);
    }
  }
  ctx.setLineDash([]); // Reset
  
  // 2. Draw Active Shaded Loop Region
  if (deck.loopActive) {
    const xStart = ((deck.loopStart - tMin) / visibleDuration) * w;
    const xEnd = ((deck.loopEnd - tMin) / visibleDuration) * w;
    
    ctx.fillStyle = 'rgba(0, 255, 204, 0.08)';
    ctx.fillRect(Math.max(0, xStart), 0, Math.min(w, xEnd) - Math.max(0, xStart), h);
    
    ctx.strokeStyle = 'rgba(0, 255, 204, 0.5)';
    ctx.lineWidth = 1;
    if (xStart >= 0 && xStart <= w) {
      ctx.beginPath(); ctx.moveTo(xStart, 0); ctx.lineTo(xStart, h); ctx.stroke();
    }
    if (xEnd >= 0 && xEnd <= w) {
      ctx.beginPath(); ctx.moveTo(xEnd, 0); ctx.lineTo(xEnd, h); ctx.stroke();
    }
  }
  
  // 3. Draw Amplitude Peaks (Filled visualizer)
  const color = deckId === 'A' ? '#ffb703' : '#ef233c'; // deck color accents
  ctx.fillStyle = color;
  
  const peaks = deck.visualizerPeaks;
  const numPeaks = peaks.length;
  
  // Compute how many sample data samples per peak index
  const timePerPeak = deck.duration / numPeaks;
  
  const xMin = 0;
  const xMax = w;
  
  // Iterate across screen width (pixels)
  for (let x = 0; x < w; x++) {
    // Map screen pixel x to absolute track time
    const t = tMin + (x / w) * visibleDuration;
    
    if (t >= 0 && t <= deck.duration) {
      const peakIdx = Math.floor(t / timePerPeak);
      const amp = peaks[peakIdx] || 0;
      
      const barH = amp * h * 0.85; // fit heights nicely
      const y = (h - barH) / 2;
      
      ctx.fillRect(x, y, 1.2, barH);
    }
  }
  
  // 4. Draw Center Playhead line (always fixed at center)
  ctx.strokeStyle = '#00ffcc';
  ctx.lineWidth = 2;
  ctx.shadowColor = '#00ffcc';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();
  ctx.shadowBlur = 0; // reset shadow
}

function renderWaveformsStatic() {
  drawWaveform('A');
  drawWaveform('B');
}

// Global Animation loop for continuous elements (timers, VU meters, waveforms)
function animationLoop() {
  updateVUMeters();
  
  // Smoothly update running deck displays and redraw scrolling waveforms
  updateTimeDisplay('A');
  updateTimeDisplay('B');
  
  // Spin jog wheels
  spinJogWheels();
  
  requestAnimationFrame(animationLoop);
}

function spinJogWheels() {
  const spinSpeed = 0.05;
  ['A', 'B'].forEach(deckId => {
    const deck = state.decks[deckId];
    if (deck.playing) {
      const indicator = document.getElementById(`deck-${deckId.toLowerCase()}-jog-indicator`);
      const currentRot = parseFloat(indicator.dataset.rot || 0);
      const nextRot = (currentRot + spinSpeed * deck.playbackRate) % (2 * Math.PI);
      
      indicator.dataset.rot = nextRot;
      // Convert to degrees
      const deg = (nextRot * 180 / Math.PI);
      indicator.style.transform = `rotate(${deg}deg)`;
    }
  });
}

function updateTimeDisplay(deckId) {
  const deck = state.decks[deckId];
  if (!deck.buffer) return;
  
  let elapsed = deck.pausedTime;
  if (deck.playing) {
    elapsed = (audioCtx.currentTime - deck.startTime) * deck.playbackRate;
    if (elapsed >= deck.duration) {
      // Loop or stop
      if (deck.loopActive) {
        // quantize looping
      } else {
        stopPlayback(deckId);
        elapsed = 0;
        deck.pausedTime = 0;
      }
    }
  }
  
  deck.currentTime = elapsed;
  const remaining = Math.max(0, deck.duration - elapsed);
  
  deck.timeElapsedDisplay.innerText = formatTime(elapsed);
  deck.timeRemainingDisplay.innerText = `-${formatTime(remaining)}`;
  
  // Redraw scrolling waveform canvas
  drawWaveform(deckId);
}

function formatTime(secs) {
  const mins = Math.floor(secs / 60);
  const remainingSecs = Math.floor(secs % 60);
  const millis = Math.floor((secs % 1) * 100);
  
  const mStr = mins.toString().padStart(2, '0');
  const sStr = remainingSecs.toString().padStart(2, '0');
  const msStr = millis.toString().padStart(2, '0');
  
  return `${mStr}:${sStr}.${msStr}`;
}

// Analyser peak amplitude meter updates
function updateVUMeters() {
  if (!audioCtx) return;
  
  // Helper to draw vertical VUs
  const lightVUMeter = (analyserNode, elementId) => {
    const segments = document.querySelectorAll(`#${elementId} .vu-segment`);
    if (!segments.length) return;
    
    const bufferLength = analyserNode.fftSize;
    const dataArray = new Uint8Array(bufferLength);
    analyserNode.getByteTimeDomainData(dataArray);
    
    // Peak finding amplitude
    let max = 128;
    for (let i = 0; i < bufferLength; i++) {
      if (dataArray[i] > max) max = dataArray[i];
    }
    const amplitude = (max - 128) / 128; // scale 0..1
    
    const numSegments = segments.length;
    // Map logarithmic amplitude db scale to lights
    let level = Math.ceil(amplitude * numSegments * 1.5); // scale volume peak
    level = Math.min(numSegments, Math.max(0, level));
    
    segments.forEach((seg, index) => {
      // VU is stacked from top to bottom (index 0 is RED/top, index 11 is GREEN/bottom)
      const relativeIdx = numSegments - 1 - index;
      
      // Clear previous classes
      seg.className = seg.className.replace(/\bactive-\w+\b/g, '');
      
      if (relativeIdx < level) {
        // Light segment based on height
        if (index <= 1) {
          seg.classList.add('active-red');
        } else if (index <= 3) {
          seg.classList.add('active-orange');
        } else {
          seg.classList.add('active-green');
        }
      }
    });
  };
  
  // Light Channel VUs
  if (state.decks.A.analyser) lightVUMeter(state.decks.A.analyser, 'ch1-vu');
  if (state.decks.B.analyser) lightVUMeter(state.decks.B.analyser, 'ch2-vu');
  
  // Light Master VUs
  if (state.analyserMasterL) lightVUMeter(state.analyserMasterL, 'master-vu-l');
  if (state.analyserMasterR) lightVUMeter(state.analyserMasterR, 'master-vu-r');
}

// User File Import Logic
function handleFilesImport(files) {
  if (!files || files.length === 0) return;
  initAudio();
  
  Array.from(files).forEach((file) => {
    const reader = new FileReader();
    
    reader.onload = async (e) => {
      const arrayBuffer = e.target.result;
      
      const newTrack = {
        id: trackLibrary.length + 1,
        title: file.name.replace(/\.[^/.]+$/, "").toUpperCase(),
        artist: "LOCAL IMPORT",
        genre: "USER UPLOAD",
        bpm: 124, // fallback default
        key: "1A", // default
        duration: "00:00",
        buffer: null
      };
      
      // Show loading indicator
      document.getElementById('status-dot').className = 'status-indicator';
      document.getElementById('status-text').innerText = "DECODING AUDIO FILE...";
      
      try {
        const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        
        newTrack.buffer = decodedBuffer;
        
        // Calculate duration string
        const durationSecs = decodedBuffer.duration;
        const mins = Math.floor(durationSecs / 60);
        const secs = Math.floor(durationSecs % 60);
        newTrack.duration = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        
        // Basic procedural BPM estimation (count amplitude envelope peaks)
        newTrack.bpm = estimateBpmFromBuffer(decodedBuffer);
        
        trackLibrary.push(newTrack);
        populateLibrary();
        
        document.getElementById('status-dot').className = 'status-indicator online';
        document.getElementById('status-text').innerText = `SUCCESSFULLY IMPORTED: ${newTrack.title}`;
      } catch (err) {
        console.error("Decoding error: ", err);
        document.getElementById('status-dot').className = 'status-indicator';
        document.getElementById('status-text').innerText = "DECODING ERROR - TRY ANOTHER FILE";
      }
    };
    
    reader.readAsArrayBuffer(file);
  });
}

// Dynamic basic BPM Detector algorithm
function estimateBpmFromBuffer(buffer) {
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  
  // We check the first 15 seconds to be fast
  const maxDurationToCheck = 15;
  const samplesToCheck = Math.min(data.length, sampleRate * maxDurationToCheck);
  
  // Calculate amplitude envelope (moving average window)
  const windowSize = Math.floor(sampleRate * 0.05); // 50ms window
  let currentSum = 0;
  
  // Warm up sum
  for (let i = 0; i < windowSize; i++) {
    currentSum += Math.abs(data[i]);
  }
  
  const envelope = [];
  for (let i = windowSize; i < samplesToCheck; i++) {
    currentSum += Math.abs(data[i]) - Math.abs(data[i - windowSize]);
    if (i % 200 === 0) { // downsample envelope
      envelope.push({ val: currentSum / windowSize, index: i });
    }
  }
  
  // Find local peaks in envelope above average threshold
  let sumEnv = 0;
  envelope.forEach(e => sumEnv += e.val);
  const avgEnv = sumEnv / envelope.length;
  const threshold = avgEnv * 1.5;
  
  const peaks = [];
  for (let i = 1; i < envelope.length - 1; i++) {
    if (envelope[i].val > threshold && 
        envelope[i].val > envelope[i - 1].val && 
        envelope[i].val > envelope[i + 1].val) {
      
      const timeSecs = envelope[i].index / sampleRate;
      // enforce peak spacing (min 0.3s -> max 200 BPM)
      if (peaks.length === 0 || (timeSecs - peaks[peaks.length - 1]) > 0.3) {
        peaks.push(timeSecs);
      }
    }
  }
  
  if (peaks.length < 3) return 124; // fallback
  
  // Calculate delta differences
  const deltas = [];
  for (let i = 1; i < peaks.length; i++) {
    deltas.push(peaks[i] - peaks[i - 1]);
  }
  
  // Find median interval
  deltas.sort((a, b) => a - b);
  const medianDelta = deltas[Math.floor(deltas.length / 2)];
  
  // Convert interval delta to BPM
  let estBpm = 60 / medianDelta;
  
  // Clamp to realistic range
  while (estBpm < 80) estBpm *= 2;
  while (estBpm > 180) estBpm /= 2;
  
  return Math.round(estBpm);
}

// Digital clock ticking
function animateClock() {
  const clock = document.getElementById('system-clock');
  const tick = () => {
    const d = new Date();
    clock.innerText = d.toTimeString().split(' ')[0];
  };
  tick();
  setInterval(tick, 1000);
}
