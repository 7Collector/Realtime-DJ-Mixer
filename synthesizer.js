// synthesizer.js
// Synthesizer to generate demo loops offline in the browser using Web Audio OfflineAudioContext.

function createKick(ctx, time) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  
  osc.connect(gain);
  gain.connect(ctx.destination);
  
  // Quick frequency sweep for kick thump
  osc.frequency.setValueAtTime(150, time);
  osc.frequency.exponentialRampToValueAtTime(45, time + 0.08);
  
  gain.gain.setValueAtTime(1.0, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
  
  osc.start(time);
  osc.stop(time + 0.2);
}

function createClap(ctx, time) {
  const sampleRate = ctx.sampleRate;
  const bufferSize = sampleRate * 0.25;
  const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
  const data = buffer.getChannelData(0);
  
  // White noise
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1200, time);
  filter.Q.setValueAtTime(3, time);
  
  const gain = ctx.createGain();
  
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  
  // Double trigger for classic clap feel
  gain.gain.setValueAtTime(0.0, time);
  gain.gain.linearRampToValueAtTime(0.8, time + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.15, time + 0.02);
  gain.gain.setValueAtTime(0.7, time + 0.022);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.2);
  
  noise.start(time);
  noise.stop(time + 0.25);
}

function createHihat(ctx, time, open = false) {
  const sampleRate = ctx.sampleRate;
  const dur = open ? 0.2 : 0.05;
  const bufferSize = sampleRate * dur;
  const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
  const data = buffer.getChannelData(0);
  
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(8000, time);
  
  const gain = ctx.createGain();
  
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  
  gain.gain.setValueAtTime(0.35, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + dur - 0.01);
  
  noise.start(time);
  noise.stop(time + dur);
}

// Synthesize a groovy House bassline and chord progression
function createHouseSynth(ctx, beatLen, duration) {
  // Bass Synth (Low Sawtooth)
  const bassNotes = [37.0, 37.0, 48.99, 41.2, 41.2, 41.2, 48.99, 43.65]; // D1, D1, G1, E1, E1, E1, G1, F1 (approx)
  // For A minor (8A) house loop: A1 (55Hz), C2 (65.4Hz), D2 (73.4Hz), G1 (49Hz)
  const scale = [55.0, 55.0, 65.4, 73.4, 73.4, 49.0, 55.0, 65.4];
  
  for (let i = 0; i < 16; i++) {
    const time = i * beatLen;
    // Bass note trigger on eighth notes or syncopated
    if (i % 2 === 0 || i === 3 || i === 7 || i === 11 || i === 15) {
      const noteFreq = scale[Math.floor(i / 2) % scale.length];
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      
      osc.type = 'sawtooth';
      osc2.type = 'square';
      osc2.detune.value = 12; // Detune slightly
      
      osc.frequency.setValueAtTime(noteFreq, time);
      osc2.frequency.setValueAtTime(noteFreq / 2, time); // Sub-bass octave below
      
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(180, time);
      filter.frequency.exponentialRampToValueAtTime(450, time + 0.05);
      filter.frequency.exponentialRampToValueAtTime(150, time + beatLen * 0.7);
      filter.Q.setValueAtTime(4, time);
      
      gain.gain.setValueAtTime(0.0, time);
      gain.gain.linearRampToValueAtTime(0.45, time + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, time + beatLen * 0.85);
      
      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(time);
      osc2.start(time);
      osc.stop(time + beatLen * 0.9);
      osc2.stop(time + beatLen * 0.9);
    }
    
    // Chord pad (A minor, C major, D major, G major)
    if (i % 4 === 0) {
      const chordIndex = i / 4;
      let chords = [
        [220.0, 261.63, 329.63, 392.00], // Am7
        [261.63, 329.63, 392.00, 493.88], // Cmaj7
        [293.66, 349.23, 440.00, 523.25], // D7
        [196.00, 246.94, 293.66, 392.00]  // G
      ];
      
      const chord = chords[chordIndex % chords.length];
      
      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, time);
        
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1000, time);
        filter.frequency.exponentialRampToValueAtTime(200, time + beatLen * 3.5);
        
        gain.gain.setValueAtTime(0.0, time);
        gain.gain.linearRampToValueAtTime(0.12, time + 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, time + beatLen * 3.8);
        
        osc.connect(filter);
        filter.connect(gain);
        
        // Soft stereo panning
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.sin(freq) * 0.5;
        gain.connect(panner);
        panner.connect(ctx.destination);
        
        osc.start(time);
        osc.stop(time + beatLen * 3.9);
      });
    }
  }
}

// Synthesize a hard driving Techno 303 acid loop
function createTechnoSynth(ctx, beatLen, duration) {
  // Techno utilizes a rumbling sub-kick and 303-style synth.
  // Acid Bassline (D minor key, key 5A)
  // Repeating 16th note pattern
  const pattern = [
    { note: 73.42, slide: false }, // D2
    { note: 73.42, slide: false }, // D2
    { note: 146.83, slide: true },  // D3
    { note: 73.42, slide: false }, 
    { note: 87.31, slide: false },  // F2
    { note: 87.31, slide: false }, 
    { note: 98.00, slide: false },  // G2
    { note: 110.00, slide: true }, // A2
    { note: 73.42, slide: false }, 
    { note: 73.42, slide: false }, 
    { note: 195.99, slide: true },  // G3
    { note: 174.61, slide: false }, // F3
    { note: 146.83, slide: false }, // D3
    { note: 130.81, slide: false }, // C3
    { note: 110.00, slide: false }, // A2
    { note: 98.00, slide: true }    // G2
  ];
  
  const stepLen = beatLen / 4; // 16th notes
  
  for (let step = 0; step < 64; step++) {
    const time = step * stepLen;
    const noteInfo = pattern[step % pattern.length];
    
    // Acid Synth (Sawtooth + high resonance bandpass)
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(noteInfo.note, time);
    
    // Slide (pitch glide)
    if (noteInfo.slide && step < 63) {
      const nextNote = pattern[(step + 1) % pattern.length].note;
      osc.frequency.exponentialRampToValueAtTime(nextNote, time + stepLen * 1.2);
    }
    
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(10, time); // Resonant 303 sound
    
    // Acid cutoff envelope: envelope starts higher on some steps (accent)
    const accent = (step % 8 === 2 || step % 8 === 6) ? 2200 : 900;
    filter.frequency.setValueAtTime(accent, time);
    filter.frequency.exponentialRampToValueAtTime(150, time + stepLen * 0.85);
    
    gain.gain.setValueAtTime(0.0, time);
    gain.gain.linearRampToValueAtTime(0.18, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, time + stepLen * 0.95);
    
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    
    osc.start(time);
    osc.stop(time + stepLen * 1.5);
    
    // Sub-kick rumble (add a secondary low sinus at 40Hz behind every kick)
    if (step % 4 === 0) {
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.frequency.setValueAtTime(42, time);
      subGain.gain.setValueAtTime(0.0, time);
      subGain.gain.linearRampToValueAtTime(0.3, time + 0.05);
      subGain.gain.exponentialRampToValueAtTime(0.001, time + stepLen * 3.5);
      
      subOsc.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(time);
      subOsc.stop(time + stepLen * 4);
    }
  }
}

// Synthesize a high tempo Drum & Bass breakbeat & sub-bass slide
function createDnBSynth(ctx, beatLen, duration) {
  // DnB: BPM ~174 (Key: F minor, 4A)
  // Step length is 16th notes. DnB kick on 1, 3.5; Snare on 2, 4.
  // We'll write the drums specifically for DnB here, overlaying on top of standard loop structure.
  
  const stepLen = beatLen / 4;
  
  // DnB Drum Pattern (64 steps)
  // K = Kick, S = Snare/Clap, H = Hihat
  const kickSteps = [0, 10, 16, 26, 32, 42, 48, 58]; // syncopated DnB kicks
  const snareSteps = [4, 12, 20, 28, 36, 44, 52, 60];
  
  kickSteps.forEach(step => {
    createKick(ctx, step * stepLen);
  });
  
  snareSteps.forEach(step => {
    createClap(ctx, step * stepLen);
  });
  
  // Fast ride hihats (8th notes)
  for (let step = 0; step < 64; step += 2) {
    createHihat(ctx, step * stepLen, step % 4 === 2);
  }
  
  // DnB Sub Bass: F1 (43.6Hz) sliding to Bb0 (29.1Hz) or C2 (65.4Hz)
  const bassPattern = [
    { freq: 43.65, len: 4 }, // F1
    { freq: 43.65, len: 4 },
    { freq: 58.27, len: 4 }, // A#1
    { freq: 65.41, len: 4 }, // C2
  ];
  
  for (let bar = 0; bar < 4; bar++) {
    const time = bar * beatLen * 4;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(bassPattern[bar].freq, time);
    
    // Sub-bass sweep
    if (bar === 1) {
      osc.frequency.exponentialRampToValueAtTime(bassPattern[bar].freq * 1.5, time + beatLen * 2);
      osc.frequency.exponentialRampToValueAtTime(bassPattern[bar].freq, time + beatLen * 3.8);
    }
    
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(90, time);
    
    gain.gain.setValueAtTime(0.0, time);
    gain.gain.linearRampToValueAtTime(0.6, time + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.001, time + beatLen * 3.9);
    
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    
    osc.start(time);
    osc.stop(time + beatLen * 4);
    
    // High-pitched synth lead (reggae/jungle style offbeat pluck)
    for (let b = 0; b < 4; b++) {
      const pluckTime = time + b * beatLen + beatLen * 0.5; // offbeat
      const pluckOsc = ctx.createOscillator();
      const pluckGain = ctx.createGain();
      
      pluckOsc.type = 'square';
      pluckOsc.frequency.setValueAtTime(349.23 * (bar % 2 === 0 ? 1 : 1.2), pluckTime); // F4
      
      const pluckFilter = ctx.createBiquadFilter();
      pluckFilter.type = 'bandpass';
      pluckFilter.frequency.setValueAtTime(800, pluckTime);
      pluckFilter.frequency.exponentialRampToValueAtTime(200, pluckTime + 0.15);
      
      pluckGain.gain.setValueAtTime(0.0, pluckTime);
      pluckGain.gain.linearRampToValueAtTime(0.08, pluckTime + 0.005);
      pluckGain.gain.exponentialRampToValueAtTime(0.001, pluckTime + 0.18);
      
      pluckOsc.connect(pluckFilter);
      pluckFilter.connect(pluckGain);
      pluckGain.connect(ctx.destination);
      
      pluckOsc.start(pluckTime);
      pluckOsc.stop(pluckTime + 0.2);
    }
  }
}

// Progressive House / Chill Melodic Synth Loop
function createAmbientSynth(ctx, beatLen, duration) {
  // Prog House: BPM 122 (Key: D minor, 7A? Wait, D minor is 7A. Actually 7A is D minor, 8A is A minor).
  // Arpeggiator pattern
  const notes = [293.66, 329.63, 349.23, 440.00, 523.25, 587.33, 698.46, 880.00]; // D minor arpeggio
  const stepLen = beatLen / 2; // 8th notes
  
  for (let step = 0; step < 32; step++) {
    const time = step * stepLen;
    // Play arpeggio
    const noteFreq = notes[step % notes.length];
    
    const osc = ctx.createOscillator();
    const delay = ctx.createDelay();
    const delayGain = ctx.createGain();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(noteFreq, time);
    
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(500, time);
    filter.frequency.exponentialRampToValueAtTime(1500, time + 0.05);
    filter.frequency.exponentialRampToValueAtTime(300, time + stepLen * 0.95);
    
    gain.gain.setValueAtTime(0.0, time);
    gain.gain.linearRampToValueAtTime(0.15, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, time + stepLen * 1.5);
    
    // Connect Delay for spacey effect
    delay.delayTime.value = beatLen * 0.75; // Dotted eighth note delay
    delayGain.gain.value = 0.4;
    
    osc.connect(filter);
    filter.connect(gain);
    
    gain.connect(ctx.destination);
    
    // Delay loop
    gain.connect(delay);
    delay.connect(delayGain);
    delayGain.connect(ctx.destination);
    delayGain.connect(delay); // feedback
    
    osc.start(time);
    osc.stop(time + stepLen * 2.0);
  }
}

export function generateDemoTrack(bpm, type, audioCtx) {
  return generateAudioBuffer(bpm, type, audioCtx);
}
