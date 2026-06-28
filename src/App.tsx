import React, { useEffect, useState, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useEngineEvents } from './hooks/useEngineEvents';
import { Library as LibraryType, Track } from './types';

// ==========================================
// CUSTOM SKEUOMORPHIC ROTARY KNOB COMPONENT
// ==========================================
interface RotaryKnobProps {
  min: number;
  max: number;
  value: number;
  defaultValue: number;
  label: string;
  valueDisplay: string;
  onChange: (val: number) => void;
  className?: string;
}

function RotaryKnob({ min, max, value, defaultValue, label, valueDisplay, onChange, className }: RotaryKnobProps) {
  const knobRef = useRef<HTMLDivElement | null>(null);
  const startY = useRef(0);
  const startValue = useRef(0);
  const valueRef = useRef(value);

  // Keep value ref synchronized for stable wheel listener
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  // Setup non-passive wheel event listener on hover to allow scrolling
  useEffect(() => {
    const knob = knobRef.current;
    if (!knob) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault(); // Prevent page scroll
      const range = max - min;
      const step = 0.05 * range; // 5% range change per scroll notch
      const delta = -Math.sign(e.deltaY) * step;
      let newValue = valueRef.current + delta;
      newValue = Math.max(min, Math.min(max, newValue));
      onChange(newValue);
    };

    knob.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      knob.removeEventListener('wheel', handleWheel);
    };
  }, [min, max, onChange]);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault(); // Prevent text selection on parent containers
    const knob = knobRef.current;
    if (!knob) return;
    knob.setPointerCapture(e.pointerId);
    startY.current = e.clientY;
    startValue.current = value;
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const knob = knobRef.current;
    if (!knob || !knob.hasPointerCapture(e.pointerId)) return;
    const deltaY = startY.current - e.clientY;
    const range = max - min;
    const sensitivity = 0.005 * range;
    let newValue = startValue.current + deltaY * sensitivity;
    newValue = Math.max(min, Math.min(max, newValue));
    onChange(newValue);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const knob = knobRef.current;
    if (knob) {
      knob.releasePointerCapture(e.pointerId);
    }
  };

  const handleDoubleClick = () => {
    onChange(defaultValue);
  };

  const percent = (value - min) / (max - min);
  const deg = -135 + percent * 270;

  return (
    <div className={`knob-wrapper ${className || ""}`}>
      <div 
        ref={knobRef}
        className="knob"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        style={{ touchAction: 'none' }}
      >
        <div className="knob-knurl"></div>
        <div className="knob-cap" style={{ transform: `rotate(${deg}deg)` }}>
          <div className="knob-pointer"></div>
        </div>
      </div>
      <span className="knob-label">{label}</span>
      <span className="knob-value">{valueDisplay}</span>
    </div>
  );
}

// ==========================================
// CUSTOM SKEUOMORPHIC SLIDER / FADER COMPONENT
// ==========================================
interface FaderProps {
  vertical?: boolean;
  value: number; // 0..1
  onChange: (val: number) => void;
  trackClass?: string;
  handleClass?: string;
  inverted?: boolean;
}

function Fader({ vertical = true, value, onChange, trackClass, handleClass, inverted = false }: FaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);

  const handlePointerDown = (e: React.PointerEvent) => {
    const track = trackRef.current;
    if (!track) return;
    track.setPointerCapture(e.pointerId);
    updatePosition(e.clientY, e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const track = trackRef.current;
    if (!track || !track.hasPointerCapture(e.pointerId)) return;
    updatePosition(e.clientY, e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const track = trackRef.current;
    if (track) {
      track.releasePointerCapture(e.pointerId);
    }
  };

  const updatePosition = (clientY: number, clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (vertical) {
      let relativeY = (rect.bottom - clientY) / rect.height;
      if (inverted) {
        relativeY = (clientY - rect.top) / rect.height;
      }
      relativeY = Math.max(0, Math.min(1, relativeY));
      onChange(relativeY);
    } else {
      const relativeX = (clientX - rect.left) / rect.width;
      const val = Math.max(0, Math.min(1, relativeX));
      onChange(val);
    }
  };

  const posStyle = vertical 
    ? { bottom: `${value * 100}%` }
    : { left: `${value * 100}%` };

  return (
    <div 
      ref={trackRef}
      className={`slider-${vertical ? 'vertical' : 'horizontal'} ${trackClass || ""}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{ touchAction: 'none' }}
    >
      <div className={`slider-handle ${handleClass || ""}`} style={posStyle}>
        {vertical ? <div className="fader-metallic-line"></div> : <div className="crossfader-metallic-groove"></div>}
      </div>
    </div>
  );
}

// ==========================================
// DYNAMIC BEAT-SYNCED VU METER COMPONENT
// ==========================================
interface VUMeterProps {
  id: string;
  playing: boolean;
  bpm: number;
  positionSecs: number;
  volume: number;
}

function VUMeter({ id, playing, bpm, positionSecs, volume }: VUMeterProps) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!playing) {
      setLevel(0);
      return;
    }

    let animFrame: number;
    const beatPeriod = bpm > 0 ? 60 / bpm : 0.5;

    const update = () => {
      // Bounces on the beat with exponential decay + random noise jitter
      const t = positionSecs > 0 ? positionSecs : (Date.now() / 1000);
      const phase = (t % beatPeriod) / beatPeriod;
      const decay = Math.exp(-phase * 4);
      const jitter = Math.random() * 0.15;
      const computed = Math.min(1.0, Math.max(0.05, (decay + jitter) * volume));
      
      setLevel(Math.ceil(computed * 12)); // 12 segments
      animFrame = requestAnimationFrame(update);
    };

    update();
    return () => cancelAnimationFrame(animFrame);
  }, [playing, bpm, positionSecs, volume]);

  return (
    <div className="vu-meter" id={id}>
      {[...Array(12)].map((_, i) => {
        const segIdx = 11 - i; // top to bottom
        let activeClass = "";
        if (segIdx < level) {
          if (i <= 1) activeClass = "active-red";
          else if (i <= 3) activeClass = "active-orange";
          else activeClass = "active-green";
        }
        return <div key={i} className={`vu-segment ${activeClass}`}></div>;
      })}
    </div>
  );
}

// ==========================================
// SCROLLING WAVEFORM VISUALIZER COMPONENT
// ==========================================
interface WaveformCanvasProps {
  deckId: 'a' | 'b';
  track: Track | null;
  positionSecs: number;
  playing: boolean;
  durationSecs: number;
  bpm: number;
  loopActive: boolean;
  loopStart: number;
  loopEnd: number;
  onSeek: (percentage: number) => void;
}

function WaveformCanvas({ deckId, track, positionSecs, playing, durationSecs, bpm, loopActive, loopStart, loopEnd, onSeek }: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const isDragging = useRef(false);
  const lastUpdateRef = useRef({ time: Date.now(), pos: 0 });
  // Updated by the draw loop on every frame — used by handleInteraction for seek
  const currentPositionRef = useRef(positionSecs);

  // Keep track of latest position telemetry for 60fps interpolation
  useEffect(() => {
    lastUpdateRef.current = { time: Date.now(), pos: positionSecs };
    currentPositionRef.current = positionSecs;
  }, [positionSecs]);

  // Load peaks via tauri command
  useEffect(() => {
    if (!track || !track.waveform_peaks_path) {
      setPeaks([]);
      return;
    }
    invoke<number[]>('get_waveform_peaks', { peaksPath: track.waveform_peaks_path })
      .then(setPeaks)
      .catch(err => console.error("Failed to load peaks:", err));
  }, [track]);

  // Waveform 60 FPS animation/draw loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animFrame: number;

    const draw = () => {
      // 1. High DPI setup
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      ctx.clearRect(0, 0, w, h);

      // Empty State
      if (!track || peaks.length === 0) {
        ctx.strokeStyle = '#222';
        ctx.lineWidth = 1;
        for (let x = 0; x < w; x += 20) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
        }
        return;
      }

      // 2. Interpolate elapsed time smoothly between 20Hz telemetries
      const now = Date.now();
      const delta = (now - lastUpdateRef.current.time) / 1000;
      let elapsed = lastUpdateRef.current.pos;
      if (playing) {
        elapsed = Math.min(durationSecs, lastUpdateRef.current.pos + delta);
      }
      currentPositionRef.current = elapsed;

      const visibleDuration = 6.0; // 6 seconds window
      const tMin = elapsed - visibleDuration / 2;
      const tMax = elapsed + visibleDuration / 2;

      // 3. Draw Beat Grid Lines
      if (bpm > 0) {
        const beatLen = 60 / bpm;
        const firstBeat = Math.floor(tMin / beatLen);
        const lastBeat = Math.ceil(tMax / beatLen);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (let b = firstBeat; b <= lastBeat; b++) {
          const tBeat = b * beatLen;
          const x = ((tBeat - tMin) / visibleDuration) * w;
          if (x >= 0 && x <= w) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
            ctx.font = '10px Roboto Condensed';
            ctx.fillText((b % 4 + 1).toString(), x + 4, 14);
          }
        }
        ctx.setLineDash([]);
      }

      // 4. Draw Shaded Loop Overlays
      if (loopActive && loopEnd > loopStart) {
        const xStart = ((loopStart - tMin) / visibleDuration) * w;
        const xEnd = ((loopEnd - tMin) / visibleDuration) * w;
        ctx.fillStyle = 'rgba(0, 255, 204, 0.08)';
        ctx.fillRect(Math.max(0, xStart), 0, Math.min(w, xEnd) - Math.max(0, xStart), h);
        ctx.strokeStyle = 'rgba(0, 255, 204, 0.4)';
        ctx.lineWidth = 1;
        if (xStart >= 0 && xStart <= w) {
          ctx.beginPath(); ctx.moveTo(xStart, 0); ctx.lineTo(xStart, h); ctx.stroke();
        }
        if (xEnd >= 0 && xEnd <= w) {
          ctx.beginPath(); ctx.moveTo(xEnd, 0); ctx.lineTo(xEnd, h); ctx.stroke();
        }
      }

      // 5. Draw Amplitude Peaks
      const color = deckId === 'a' ? '#ffb703' : '#ef233c';
      ctx.fillStyle = color;
      const numPeaks = peaks.length;
      const timePerPeak = durationSecs / numPeaks;

      for (let x = 0; x < w; x++) {
        const t = tMin + (x / w) * visibleDuration;
        if (t >= 0 && t <= durationSecs) {
          const peakIdx = Math.floor(t / timePerPeak);
          const amp = peaks[peakIdx] || 0;
          const barH = amp * h * 0.85;
          const y = (h - barH) / 2;
          ctx.fillRect(x, y, 1.2, barH);
        }
      }

      // 6. Draw Fixed Center Playhead
      ctx.strokeStyle = '#00ffcc';
      ctx.lineWidth = 2;
      ctx.shadowColor = '#00ffcc';
      ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
      ctx.shadowBlur = 0; // reset

      animFrame = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(animFrame);
  }, [peaks, playing, durationSecs, bpm, loopActive, loopStart, loopEnd, deckId, track]);

  const handleInteraction = (clientX: number) => {
    if (durationSecs <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const relativeX = (clientX - rect.left) / rect.width;
    // Map the click position on the scrolling waveform (±3s visible window)
    // to the corresponding absolute track position.
    const elapsed = currentPositionRef.current;
    const visibleDuration = 6.0;
    const tMin = elapsed - visibleDuration / 2;
    const targetSecs = tMin + (1.0 - relativeX) * visibleDuration;
    const clamped = Math.max(0, Math.min(durationSecs, targetSecs));
    onSeek(clamped / durationSecs);
  };

  return (
    <canvas 
      ref={canvasRef}
      className="waveform-canvas"
      onPointerDown={(e) => {
        isDragging.current = true;
        canvasRef.current?.setPointerCapture(e.pointerId);
        handleInteraction(e.clientX);
      }}
      onPointerMove={(e) => {
        if (isDragging.current) handleInteraction(e.clientX);
      }}
      onPointerUp={(e) => {
        isDragging.current = false;
        canvasRef.current?.releasePointerCapture(e.pointerId);
      }}
    />
  );
}

// ==========================================
// MAIN COCKPIT REACT APP COMPONENT
// ==========================================
export default function App() {
  const playbackState = useEngineEvents();
  const [library, setLibrary] = useState<LibraryType>({ tracks: [], playlists: [] });
  const [clock, setClock] = useState("16:00:00");
  const [activeTab, setActiveTab] = useState("all");
  
  // Custom states that resolve master gain, filters, EQ locally before calling Tauri
  const [masterVolume, setMasterVolumeLocal] = useState(1.0);
  const [crossfader, setCrossfaderLocal] = useState(0.0); // -1..1
  const [, setLimiter] = useState(true);

  // Deck local knobs
  const [deckAKnobs, setDeckAKnobs] = useState({ gain: 1.0, hi: 0.0, mid: 0.0, lo: 0.0, filter: 0.0, pitch: 0.5 });
  const [deckBKnobs, setDeckBKnobs] = useState({ gain: 1.0, hi: 0.0, mid: 0.0, lo: 0.0, filter: 0.0, pitch: 0.5 });
  const jogStateA = useRef({ dragging: false, startY: 0, startPitch: 0.5, originalPitch: 0.5 });
  const jogStateB = useRef({ dragging: false, startY: 0, startPitch: 0.5, originalPitch: 0.5 });
  
  // Fetch lists from database
  const fetchLibrary = async () => {
    try {
      const data = await invoke<LibraryType>('get_library');
      setLibrary(data);
    } catch (err) {
      console.error("Failed to load library:", err);
    }
  };

  useEffect(() => {
    fetchLibrary();

    // Clock ticking
    const interval = setInterval(() => {
      setClock(new Date().toTimeString().split(' ')[0]);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Sync state variables whenever Tauri backend feeds us telemetry
  useEffect(() => {
    if (!playbackState) return;
    
    // Set mixer faders from Rust values
    // Rust uses 0..1 for crossfader, local UI uses -1..1 for display
    setMasterVolumeLocal(playbackState.mixer.master_volume);
    setCrossfaderLocal(playbackState.mixer.crossfader * 2.0 - 1.0);
    setLimiter(playbackState.mixer.recording); // recording status or local limiter flags
    
    // Resolve Deck Atomics
    setDeckAKnobs(prev => ({
      ...prev,
      gain: playbackState.decks.a.volume,
      hi: playbackState.decks.a.eq_high,
      mid: playbackState.decks.a.eq_mid,
      lo: playbackState.decks.a.eq_low,
    }));

    setDeckBKnobs(prev => ({
      ...prev,
      gain: playbackState.decks.b.volume,
      hi: playbackState.decks.b.eq_high,
      mid: playbackState.decks.b.eq_mid,
      lo: playbackState.decks.b.eq_low,
    }));

  }, [playbackState]);

  // Resolve telemetry
  const deckAState = playbackState?.decks.a || null;
  const deckBState = playbackState?.decks.b || null;
  const mixerState = playbackState?.mixer || null;

  // Resolve loaded metadata
  const loadedTrackA = library.tracks.find(t => t.id === deckAState?.track_id) || null;
  const loadedTrackB = library.tracks.find(t => t.id === deckBState?.track_id) || null;

  // Formatting helpers
  const formatTime = (secs: number): string => {
    const mins = Math.floor(secs / 60);
    const remainingSecs = Math.floor(secs % 60);
    const millis = Math.floor((secs % 1) * 100);
    return `${mins.toString().padStart(2, '0')}:${remainingSecs.toString().padStart(2, '0')}.${millis.toString().padStart(2, '0')}`;
  };

  // Helpers
  const sliderToPitch = (slider: number): number => {
    // slider 0..1, 0.5 = center. Converts to pitch factor for Rust backend.
    // 1.0 = normal, <1 = faster (positive %), >1 = slower (negative %)
    // DJ convention: slider RIGHT/UP = +% (faster), LEFT/DOWN = -% (slower)
    const pitchPct = (slider - 0.5) * 2 * 0.10; // ±10% range at slider extremes
    return 1.0 / (1.0 + pitchPct);
  };

  // Commands wrappers
  const handlePlayToggle = (deckId: 'a' | 'b', playing: boolean) => {
    invoke(playing ? 'pause' : 'play', { deck: deckId }).catch(console.error);
  };

  const handleCuePress = (deckId: 'a' | 'b') => {
    // Standard cue stops playback and jumps back to cue point
    invoke('pause', { deck: deckId })
      .then(() => invoke('seek', { deck: deckId, positionSecs: 0.0 }))
      .catch(console.error);
  };

  const handleSeek = (deckId: 'a' | 'b', amountSecs: number, currentPos: number) => {
    const target = Math.max(0, currentPos + amountSecs);
    invoke('seek', { deck: deckId, positionSecs: target }).catch(console.error);
  };

  const handleWaveformSeek = (deckId: 'a' | 'b', duration: number, percentage: number) => {
    invoke('seek', { deck: deckId, positionSecs: percentage * duration }).catch(console.error);
  };

  const handleLoadTrack = (trackId: string, deckId: 'a' | 'b') => {
    invoke('load_track', { deck: deckId, trackId }).catch(console.error);
  };

  const handleImportFile = async () => {
    try {
      const paths = await invoke<string[]>('select_audio_files');
      if (paths && paths.length > 0) {
        await invoke('import_tracks', { paths });
        fetchLibrary();
      }
    } catch (err) {
      console.error("Failed to select/import audio files:", err);
    }
  };

  const handleRecordingToggle = () => {
    if (!mixerState) return;
    if (mixerState.recording) {
      invoke('stop_recording').catch(console.error);
    } else {
      // Pick a default output path
      const defaultPath = `dj_mix_${Date.now()}.wav`;
      invoke('start_recording', { outputPath: defaultPath }).catch(console.error);
    }
  };

  // Adjust volume & EQ band faders/knobs
  const handleVolumeChange = (deckId: 'a' | 'b', val: number) => {
    if (deckId === 'a') setDeckAKnobs(p => ({ ...p, gain: val }));
    else setDeckBKnobs(p => ({ ...p, gain: val }));
    invoke('set_volume', { deck: deckId, value: val }).catch(console.error);
  };

  const handleEqChange = (deckId: 'a' | 'b', band: 'low' | 'mid' | 'high', val: number) => {
    if (deckId === 'a') setDeckAKnobs(p => ({ ...p, [band === 'low' ? 'lo' : band === 'high' ? 'hi' : 'mid']: val }));
    else setDeckBKnobs(p => ({ ...p, [band === 'low' ? 'lo' : band === 'high' ? 'hi' : 'mid']: val }));
    invoke('set_eq', { deck: deckId, band, valueDb: val }).catch(console.error);
  };

  const handleFilterChange = (deckId: 'a' | 'b', val: number) => {
    if (deckId === 'a') setDeckAKnobs(p => ({ ...p, filter: val }));
    else setDeckBKnobs(p => ({ ...p, filter: val }));
    // val is -1..1. Map to filter frequency:
    //   negative = HPF (20..1000 Hz), positive = LPF (100..20000 Hz), 0 = bypass
    let filterHz = 0.0;
    if (val > 0.01) {
      // LPF: val 0..1 maps to 20000..100 Hz (log scale)
      filterHz = 20000.0 * Math.pow(100.0 / 20000.0, val);
    } else if (val < -0.01) {
      // HPF: val -1..0 maps to 20..1000 Hz (log scale)
      const absVal = -val;
      filterHz = -(20.0 * Math.pow(1000.0 / 20.0, absVal));
    }
    invoke('set_filter', { deck: deckId, filterHz }).catch(console.error);
  };

  const handleMasterGainChange = (val: number) => {
    setMasterVolumeLocal(val);
    invoke('set_master_volume', { value: val }).catch(console.error);
  };

  const handleCrossfaderChange = (val: number) => {
    // val is 0..1 from Fader; Rust expects 0.0 (full A) to 1.0 (full B), center 0.5
    // Keep the local state as -1..1 for the UI meter display
    setCrossfaderLocal(val * 2 - 1);
    invoke('set_crossfader', { value: val }).catch(console.error);
  };

  const handleCueMonitorToggle = (deckId: 'a' | 'b') => {
    invoke('set_cue_source', { deck: deckId }).catch(console.error);
  };

  const handleSync = (deckId: 'a' | 'b') => {
    const currentDeckState = deckId === 'a' ? deckAState : deckBState;
    const otherDeckState = deckId === 'a' ? deckBState : deckAState;
    
    const currentTrack = deckId === 'a' ? loadedTrackA : loadedTrackB;
    const otherTrack = deckId === 'a' ? loadedTrackB : loadedTrackA;

    if (!currentDeckState || !otherDeckState || !currentTrack || !otherTrack) return;
    
    const otherBpm = otherTrack.bpm || 120;
    const originalBpm = currentTrack.bpm || 120;
    
    // Pitch factor required to match other BPM
    // If other is 130 and we're 120, we need 130/120 ≈ 1.083x speed
    const pitchFactor = otherBpm / originalBpm;
    // Convert to slider position (0..1, 0.5 = neutral), ±10% range
    const pitchPct = (1.0 / pitchFactor) - 1.0;
    const newPitchSlider = 0.5 - (pitchPct / 0.20);
    
    if (deckId === 'a') {
      setDeckAKnobs(p => ({ ...p, pitch: newPitchSlider }));
      invoke('set_pitch', { deck: 'a', pitch: sliderToPitch(newPitchSlider) }).catch(console.error);
    } else {
      setDeckBKnobs(p => ({ ...p, pitch: newPitchSlider }));
      invoke('set_pitch', { deck: 'b', pitch: sliderToPitch(newPitchSlider) }).catch(console.error);
    }
    
    // Sync phase position
    if (currentDeckState.playing && otherDeckState.playing) {
      invoke('seek', { deck: deckId, positionSecs: otherDeckState.position_secs }).catch(console.error);
    }
  };

  const handleLoopToggle = (deckId: 'a' | 'b', currentDeckState: any) => {
    if (!currentDeckState) return;
    
    if (currentDeckState.active_loop) {
      invoke('clear_loop', { deck: deckId }).catch(console.error);
    } else {
      handleSetLoopByBeats(deckId, 4);
    }
  };

  const handleSetLoopByBeats = (deckId: 'a' | 'b', beats: number) => {
    const deckState = deckId === 'a' ? deckAState : deckBState;
    const track = deckId === 'a' ? loadedTrackA : loadedTrackB;
    if (!deckState || !track) return;
    
    const start = deckState.position_secs;
    const bpm = track.bpm || 120;
    const beatLen = 60 / bpm;
    const end = Math.min(track.duration_secs, start + (beats * beatLen));
    invoke('set_loop', { deck: deckId, startSecs: start, endSecs: end }).catch(console.error);
  };

  // Jog wheel nudge — temporarily speeds up/slows down for beatmatching
  const handleJogStart = (deckId: 'a' | 'b', e: React.PointerEvent) => {
    const jog = deckId === 'a' ? jogStateA : jogStateB;
    jog.current = {
      dragging: true,
      startY: e.clientY,
      startPitch: deckId === 'a' ? deckAKnobs.pitch : deckBKnobs.pitch,
      originalPitch: deckId === 'a' ? deckAKnobs.pitch : deckBKnobs.pitch,
    };
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
  };

  const handleJogMove = (deckId: 'a' | 'b', e: React.PointerEvent) => {
    const jog = deckId === 'a' ? jogStateA : jogStateB;
    if (!jog.current.dragging) return;
    const deltaY = jog.current.startY - e.clientY;
    // Each 50px of drag = ±2% pitch
    const pitchDelta = (deltaY / 50) * 0.02;
    const newPitch = Math.max(0, Math.min(1, jog.current.startPitch + pitchDelta));
    if (deckId === 'a') {
      setDeckAKnobs(p => ({ ...p, pitch: newPitch }));
      invoke('set_pitch', { deck: 'a', pitch: sliderToPitch(newPitch) }).catch(console.error);
    } else {
      setDeckBKnobs(p => ({ ...p, pitch: newPitch }));
      invoke('set_pitch', { deck: 'b', pitch: sliderToPitch(newPitch) }).catch(console.error);
    }
  };

  const handleJogEnd = (deckId: 'a' | 'b', _e: React.PointerEvent) => {
    const jog = deckId === 'a' ? jogStateA : jogStateB;
    if (!jog.current.dragging) return;
    // Snap back to original pitch on release
    const orig = jog.current.originalPitch;
    if (deckId === 'a') {
      setDeckAKnobs(p => ({ ...p, pitch: orig }));
      invoke('set_pitch', { deck: 'a', pitch: sliderToPitch(orig) }).catch(console.error);
    } else {
      setDeckBKnobs(p => ({ ...p, pitch: orig }));
      invoke('set_pitch', { deck: 'b', pitch: sliderToPitch(orig) }).catch(console.error);
    }
    jog.current.dragging = false;
  };

  // Resolved dynamic fields
  const elapsedA = deckAState?.position_secs || 0;
  const elapsedB = deckBState?.position_secs || 0;
  const durationA = loadedTrackA?.duration_secs || 0;
  const durationB = loadedTrackB?.duration_secs || 0;
  const remainingA = Math.max(0, durationA - elapsedA);
  const remainingB = Math.max(0, durationB - elapsedB);
  
  const bpmA = loadedTrackA?.bpm || 0;
  const bpmB = loadedTrackB?.bpm || 0;

  return (
    <div className="dj-container">
      
      {/* TOP HEADER */}
      <header className="top-bar">
        <div className="top-bar-left">
          <div className="logo">PRO-MIX <span className="accent-gold">2000</span></div>
          <div className="system-status">
            <span className={`status-indicator ${playbackState ? 'online' : ''}`} id="status-dot"></span>
            <span className="status-text" id="status-text">
              {playbackState ? "AUDIO ENGINE: ACTIVE" : "CONNECTING IPC..."}
            </span>
          </div>
        </div>
        
        <div className="top-bar-center">
          <div className="master-control-panel">
            <RotaryKnob
              min={0}
              max={1.5}
              value={masterVolume}
              defaultValue={1.0}
              label="MASTER VOL"
              valueDisplay={`${(20 * Math.log10(masterVolume || 0.001)).toFixed(1)} dB`}
              onChange={handleMasterGainChange}
              className="master-vol"
            />
            
            <div className="limiter-container" onClick={handleRecordingToggle} style={{ cursor: 'pointer' }}>
              <span className="switch-label">RECORD</span>
              <span className={`limiter-led ${mixerState?.recording ? 'active' : ''}`} id="limiter-led"></span>
            </div>
          </div>
        </div>
        
        <div className="top-bar-right">
          <div className="system-clock" id="system-clock">{clock}</div>
          <div className="import-btn-wrapper">
            <button className="import-btn" onClick={handleImportFile}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>
              IMPORT FILE
            </button>
          </div>
        </div>
      </header>
      
      {/* MAIN DECK & MIXER AREA */}
      <main className="main-mixer-area">
        
        {/* DECK A (LEFT - GOLD ACCENTS) */}
        <section className="deck deck-a" id="deck-a">
          <div className="deck-top-grid">
            <div className="track-display">
              <div className="track-title-container">
                <span className="deck-indicator accent-gold">DECK A</span>
                <div className="track-title scrolling-text" id="deck-a-title">
                  {loadedTrackA ? loadedTrackA.title.toUpperCase() : "NO TRACK LOADED"}
                </div>
                <div className="track-artist" id="deck-a-artist">
                  {loadedTrackA ? loadedTrackA.artist : "Import a track to begin"}
                </div>
              </div>
            </div>
            
            <div className="led-screen screen-gold">
              <div className="led-row">
                <div className="led-col">
                  <span className="led-label">BPM</span>
                  <span className="led-value led-large" id="deck-a-bpm">
                    {bpmA > 0 ? bpmA.toFixed(2) : "000.00"}
                  </span>
                </div>
                <div className="led-col">
                  <span className="led-label">KEY</span>
                  <span className="led-value led-medium" id="deck-a-key">
                    {loadedTrackA ? "8A" : "--"}
                  </span>
                </div>
                <div className="led-col">
                  <span className="led-label">PITCH</span>
                  <span className="led-value led-medium" id="deck-a-pitch-readout">
                    {deckAKnobs.pitch >= 0.5 ? '+' : ''}{((deckAKnobs.pitch - 0.5) * 20).toFixed(2)}%
                  </span>
                </div>
              </div>
              <div className="led-row second-row">
                <div className="led-col">
                  <span className="led-label">ELAPSED</span>
                  <span className="led-value led-digital" id="deck-a-time-elapsed">
                    {formatTime(elapsedA)}
                  </span>
                </div>
                <div className="led-col">
                  <span className="led-label">REMAINING</span>
                  <span className="led-value led-digital accent-dim" id="deck-a-time-remaining">
                    -{formatTime(remainingA)}
                  </span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="waveform-container">
            <WaveformCanvas
              deckId="a"
              track={loadedTrackA}
              positionSecs={elapsedA}
              playing={deckAState?.playing || false}
              durationSecs={durationA}
              bpm={bpmA}
              loopActive={!!deckAState?.active_loop}
              loopStart={deckAState?.active_loop?.start_secs || 0}
              loopEnd={deckAState?.active_loop?.end_secs || 0}
              onSeek={(pct) => handleWaveformSeek('a', durationA, pct)}
            />
            <div className="playhead"></div>
          </div>
          
          <div className="deck-controls-floor">
            <div className="jog-wheel-container">
              <div className="jog-wheel" id="deck-a-jog"
                onPointerDown={(e) => handleJogStart('a', e)}
                onPointerMove={(e) => handleJogMove('a', e)}
                onPointerUp={(e) => handleJogEnd('a', e)}
                onPointerCancel={(e) => handleJogEnd('a', e)}
                style={{ touchAction: 'none' }}
              >
                <div className="jog-outer-bevel"></div>
                <div className="jog-knurl"></div>
                <div className="jog-face">
                  <div className="jog-grooves"></div>
                  <div className="jog-center-disc">
                    <div className="jog-logo">PRO</div>
                    <div 
                      className="jog-indicator" 
                      id="deck-a-jog-indicator"
                      style={{
                        transform: `rotate(${((elapsedA * 10) % 360).toFixed(1)}deg)`,
                        transition: deckAState?.playing ? 'none' : 'transform 0.1s ease'
                      }}
                    ></div>
                  </div>
                </div>
              </div>
            </div>
            
            <div className="pitch-slider-area">
              <span className="pitch-label">PITCH</span>
              <div className="pitch-scale">
                <span>-10</span><span>-8</span><span>-6</span><span>-4</span><span>-2</span><span>0</span><span>+2</span><span>+4</span><span>+6</span><span>+8</span><span>+10</span>
              </div>
              <Fader
                value={deckAKnobs.pitch}
                onChange={(val) => {
                  setDeckAKnobs(p => ({ ...p, pitch: val }));
                  invoke('set_pitch', { deck: 'a', pitch: sliderToPitch(val) }).catch(console.error);
                }}
                trackClass="pitch-slider-track"
                handleClass="pitch-handle"
              />
            </div>
            
            <div className="transport-control-group">
              <div className="loop-section">
                <span className="panel-section-title">LOOP CONTROLS</span>
                <div className="loop-buttons">
                  {[1, 2, 4, 8, 16].map(sz => (
                    <button
                      key={sz}
                      className="btn-hardware btn-loop-size active"
                      style={{ opacity: sz === 4 ? 1 : 0.6 }}
                      onClick={() => handleSetLoopByBeats('a', sz)}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <div className="loop-toggle-row">
                  <button 
                    className={`btn-hardware btn-loop-toggle ${deckAState?.active_loop ? 'active' : ''}`}
                    onClick={() => handleLoopToggle('a', deckAState)}
                  >
                    LOOP ACTIVE
                  </button>
                  <button className="btn-hardware btn-loop-half" onClick={() => handleSeek('a', -4.0, elapsedA)}>½X</button>
                  <button className="btn-hardware btn-loop-double" onClick={() => handleSeek('a', 4.0, elapsedA)}>2X</button>
                </div>
              </div>
              
              <div className="transport-row">
                <button className="btn-hardware transport-btn cue-btn" onClick={() => handleCuePress('a')}>CUE</button>
                <button 
                  className={`btn-hardware transport-btn play-btn ${deckAState?.playing ? 'active' : ''}`}
                  onClick={() => handlePlayToggle('a', deckAState?.playing || false)}
                >
                  {deckAState?.playing ? "❚❚" : "▶"}
                </button>
                <button className="btn-hardware transport-btn sync-btn accent-gold-bg" onClick={() => handleSync('a')}>SYNC</button>
                
                <div className="seek-group">
                  <button className="btn-hardware seek-btn" onClick={() => handleSeek('a', -5.0, elapsedA)}>◁</button>
                  <button className="btn-hardware seek-btn" onClick={() => handleSeek('a', 5.0, elapsedA)}>▷</button>
                </div>
              </div>
            </div>
          </div>
        </section>
        
        {/* CENTER MIXER PANEL */}
        <section className="center-mixer">
          
          {/* CHANNEL 1 */}
          <div className="mixer-channel channel-1">
            <div className="channel-title">CH 1</div>
            
            <RotaryKnob
              min={0}
              max={1.5}
              value={deckAKnobs.gain}
              defaultValue={1.0}
              label="GAIN"
              valueDisplay={`${(20 * Math.log10(deckAKnobs.gain || 0.001)).toFixed(1)} dB`}
              onChange={(val) => handleVolumeChange('a', val)}
            />
            <RotaryKnob
              min={-24.0}
              max={6.0}
              value={deckAKnobs.hi}
              defaultValue={0.0}
              label="HI"
              valueDisplay={`${deckAKnobs.hi >= 0 ? '+' : ''}${deckAKnobs.hi.toFixed(1)} dB`}
              onChange={(val) => handleEqChange('a', 'high', val)}
            />
            <RotaryKnob
              min={-24.0}
              max={6.0}
              value={deckAKnobs.mid}
              defaultValue={0.0}
              label="MID"
              valueDisplay={`${deckAKnobs.mid >= 0 ? '+' : ''}${deckAKnobs.mid.toFixed(1)} dB`}
              onChange={(val) => handleEqChange('a', 'mid', val)}
            />
            <RotaryKnob
              min={-24.0}
              max={6.0}
              value={deckAKnobs.lo}
              defaultValue={0.0}
              label="LO"
              valueDisplay={`${deckAKnobs.lo >= 0 ? '+' : ''}${deckAKnobs.lo.toFixed(1)} dB`}
              onChange={(val) => handleEqChange('a', 'low', val)}
            />
            <RotaryKnob
              min={-1.0}
              max={1.0}
              value={deckAKnobs.filter}
              defaultValue={0.0}
              label="FILTER"
              valueDisplay={Math.abs(deckAKnobs.filter) < 0.05 ? "OFF" : deckAKnobs.filter < 0 ? "LPF" : "HPF"}
              onChange={(val) => handleFilterChange('a', val)}
              className="filter-knob"
            />
            
            <button 
              className={`btn-hardware cue-monitor-btn ${mixerState?.cue_source_deck === 'a' ? 'active' : ''}`}
              onClick={() => handleCueMonitorToggle('a')}
            >
              CUE
            </button>
            
            <div className="fader-vu-row">
              <Fader
                value={deckAKnobs.gain}
                onChange={(val) => handleVolumeChange('a', val)}
                trackClass="channel-fader-track"
                handleClass="fader-handle"
              />
              <VUMeter
                id="ch1-vu"
                playing={deckAState?.playing || false}
                bpm={bpmA}
                positionSecs={elapsedA}
                volume={deckAKnobs.gain}
              />
            </div>
          </div>
          
          {/* MASTER VU COLUMNS */}
          <div className="mixer-center-meters">
            <span className="mixer-section-label">LEVEL METERS</span>
            <div className="master-vu-meters-container">
              <VUMeter
                id="master-vu-l"
                playing={deckAState?.playing || deckBState?.playing || false}
                bpm={Math.max(bpmA, bpmB)}
                positionSecs={Math.max(elapsedA, elapsedB)}
                volume={masterVolume * (1.0 - (crossfader + 1.0) / 2.0)}
              />
              <VUMeter
                id="master-vu-r"
                playing={deckAState?.playing || deckBState?.playing || false}
                bpm={Math.max(bpmA, bpmB)}
                positionSecs={Math.max(elapsedA, elapsedB)}
                volume={masterVolume * ((crossfader + 1.0) / 2.0)}
              />
            </div>
            
            <div className="mixer-center-info">
              <span className="mixer-logo-sub">DUAL DECK MIX</span>
              <span className="mixer-version">X-2000</span>
            </div>
          </div>
          
          {/* CHANNEL 2 */}
          <div className="mixer-channel channel-2">
            <div className="channel-title">CH 2</div>
            
            <RotaryKnob
              min={0}
              max={1.5}
              value={deckBKnobs.gain}
              defaultValue={1.0}
              label="GAIN"
              valueDisplay={`${(20 * Math.log10(deckBKnobs.gain || 0.001)).toFixed(1)} dB`}
              onChange={(val) => handleVolumeChange('b', val)}
            />
            <RotaryKnob
              min={-24.0}
              max={6.0}
              value={deckBKnobs.hi}
              defaultValue={0.0}
              label="HI"
              valueDisplay={`${deckBKnobs.hi >= 0 ? '+' : ''}${deckBKnobs.hi.toFixed(1)} dB`}
              onChange={(val) => handleEqChange('b', 'high', val)}
            />
            <RotaryKnob
              min={-24.0}
              max={6.0}
              value={deckBKnobs.mid}
              defaultValue={0.0}
              label="MID"
              valueDisplay={`${deckBKnobs.mid >= 0 ? '+' : ''}${deckBKnobs.mid.toFixed(1)} dB`}
              onChange={(val) => handleEqChange('b', 'mid', val)}
            />
            <RotaryKnob
              min={-24.0}
              max={6.0}
              value={deckBKnobs.lo}
              defaultValue={0.0}
              label="LO"
              valueDisplay={`${deckBKnobs.lo >= 0 ? '+' : ''}${deckBKnobs.lo.toFixed(1)} dB`}
              onChange={(val) => handleEqChange('b', 'low', val)}
            />
            <RotaryKnob
              min={-1.0}
              max={1.0}
              value={deckBKnobs.filter}
              defaultValue={0.0}
              label="FILTER"
              valueDisplay={Math.abs(deckBKnobs.filter) < 0.05 ? "OFF" : deckBKnobs.filter < 0 ? "LPF" : "HPF"}
              onChange={(val) => handleFilterChange('b', val)}
              className="filter-knob"
            />
            
            <button 
              className={`btn-hardware cue-monitor-btn ${mixerState?.cue_source_deck === 'b' ? 'active' : ''}`}
              onClick={() => handleCueMonitorToggle('b')}
            >
              CUE
            </button>
            
            <div className="fader-vu-row">
              <Fader
                value={deckBKnobs.gain}
                onChange={(val) => handleVolumeChange('b', val)}
                trackClass="channel-fader-track"
                handleClass="fader-handle"
              />
              <VUMeter
                id="ch2-vu"
                playing={deckBState?.playing || false}
                bpm={bpmB}
                positionSecs={elapsedB}
                volume={deckBKnobs.gain}
              />
            </div>
          </div>
          
          {/* CROSSFADER FLOOR */}
          <div className="mixer-crossfader-floor">
            <div className="crossfader-scale">
              <span>A</span><span></span><span></span><span></span><span>▲</span><span></span><span></span><span></span><span>B</span>
            </div>
            <Fader
              vertical={false}
              value={(crossfader + 1.0) / 2.0} // map -1..1 to 0..1 for slider
              onChange={handleCrossfaderChange}
              trackClass="crossfader-track"
              handleClass="crossfader-handle"
            />
          </div>
          
        </section>
        
        {/* DECK B (RIGHT - RED ACCENTS) */}
        <section className="deck deck-b" id="deck-b">
          <div className="deck-top-grid">
            <div className="track-display">
              <div className="track-title-container">
                <span className="deck-indicator accent-red">DECK B</span>
                <div className="track-title scrolling-text" id="deck-b-title">
                  {loadedTrackB ? loadedTrackB.title.toUpperCase() : "NO TRACK LOADED"}
                </div>
                <div className="track-artist" id="deck-b-artist">
                  {loadedTrackB ? loadedTrackB.artist : "Import a track to begin"}
                </div>
              </div>
            </div>
            
            <div className="led-screen screen-red">
              <div className="led-row">
                <div className="led-col">
                  <span className="led-label">BPM</span>
                  <span className="led-value led-large" id="deck-b-bpm">
                    {bpmB > 0 ? bpmB.toFixed(2) : "000.00"}
                  </span>
                </div>
                <div className="led-col">
                  <span className="led-label">KEY</span>
                  <span className="led-value led-medium" id="deck-b-key">
                    {loadedTrackB ? "5A" : "--"}
                  </span>
                </div>
                <div className="led-col">
                  <span className="led-label">PITCH</span>
                  <span className="led-value led-medium" id="deck-b-pitch-readout">
                    {deckBKnobs.pitch >= 0.5 ? '+' : ''}{((deckBKnobs.pitch - 0.5) * 20).toFixed(2)}%
                  </span>
                </div>
              </div>
              <div className="led-row second-row">
                <div className="led-col">
                  <span className="led-label">ELAPSED</span>
                  <span className="led-value led-digital" id="deck-b-time-elapsed">
                    {formatTime(elapsedB)}
                  </span>
                </div>
                <div className="led-col">
                  <span className="led-label">REMAINING</span>
                  <span className="led-value led-digital accent-dim" id="deck-b-time-remaining">
                    -{formatTime(remainingB)}
                  </span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="waveform-container">
            <WaveformCanvas
              deckId="b"
              track={loadedTrackB}
              positionSecs={elapsedB}
              playing={deckBState?.playing || false}
              durationSecs={durationB}
              bpm={bpmB}
              loopActive={!!deckBState?.active_loop}
              loopStart={deckBState?.active_loop?.start_secs || 0}
              loopEnd={deckBState?.active_loop?.end_secs || 0}
              onSeek={(pct) => handleWaveformSeek('b', durationB, pct)}
            />
            <div className="playhead"></div>
          </div>
          
          <div className="deck-controls-floor">
            <div className="jog-wheel-container">
              <div className="jog-wheel" id="deck-b-jog"
                onPointerDown={(e) => handleJogStart('b', e)}
                onPointerMove={(e) => handleJogMove('b', e)}
                onPointerUp={(e) => handleJogEnd('b', e)}
                onPointerCancel={(e) => handleJogEnd('b', e)}
                style={{ touchAction: 'none' }}
              >
                <div className="jog-outer-bevel"></div>
                <div className="jog-knurl"></div>
                <div className="jog-face">
                  <div className="jog-grooves"></div>
                  <div className="jog-center-disc">
                    <div className="jog-logo">PRO</div>
                    <div 
                      className="jog-indicator" 
                      id="deck-b-jog-indicator"
                      style={{
                        transform: `rotate(${((elapsedB * 10) % 360).toFixed(1)}deg)`,
                        transition: deckBState?.playing ? 'none' : 'transform 0.1s ease'
                      }}
                    ></div>
                  </div>
                </div>
              </div>
            </div>
            
            <div className="pitch-slider-area">
              <span className="pitch-label">PITCH</span>
              <div className="pitch-scale">
                <span>+10</span><span>+8</span><span>+6</span><span>+4</span><span>+2</span><span>0</span><span>-2</span><span>-4</span><span>-6</span><span>-8</span><span>-10</span>
              </div>
              <Fader
                value={deckBKnobs.pitch}
                onChange={(val) => {
                  setDeckBKnobs(p => ({ ...p, pitch: val }));
                  invoke('set_pitch', { deck: 'b', pitch: sliderToPitch(val) }).catch(console.error);
                }}
                trackClass="pitch-slider-track"
                handleClass="pitch-handle"
                
              />
            </div>
            
            <div className="transport-control-group">
              <div className="loop-section">
                <span className="panel-section-title">LOOP CONTROLS</span>
                <div className="loop-buttons">
                  {[1, 2, 4, 8, 16].map(sz => (
                    <button
                      key={sz}
                      className="btn-hardware btn-loop-size active"
                      style={{ opacity: sz === 4 ? 1 : 0.6 }}
                      onClick={() => handleSetLoopByBeats('b', sz)}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <div className="loop-toggle-row">
                  <button 
                    className={`btn-hardware btn-loop-toggle ${deckBState?.active_loop ? 'active' : ''}`}
                    onClick={() => handleLoopToggle('b', deckBState)}
                  >
                    LOOP ACTIVE
                  </button>
                  <button className="btn-hardware btn-loop-half" onClick={() => handleSeek('b', -4.0, elapsedB)}>½X</button>
                  <button className="btn-hardware btn-loop-double" onClick={() => handleSeek('b', 4.0, elapsedB)}>2X</button>
                </div>
              </div>
              
              <div className="transport-row">
                <button className="btn-hardware transport-btn cue-btn" onClick={() => handleCuePress('b')}>CUE</button>
                <button 
                  className={`btn-hardware transport-btn play-btn ${deckBState?.playing ? 'active' : ''}`}
                  onClick={() => handlePlayToggle('b', deckBState?.playing || false)}
                >
                  {deckBState?.playing ? "❚❚" : "▶"}
                </button>
                <button className="btn-hardware transport-btn sync-btn accent-red-bg" onClick={() => handleSync('b')}>SYNC</button>
                
                <div className="seek-group">
                  <button className="btn-hardware seek-btn" onClick={() => handleSeek('b', -5.0, elapsedB)}>◁</button>
                  <button className="btn-hardware seek-btn" onClick={() => handleSeek('b', 5.0, elapsedB)}>▷</button>
                </div>
              </div>
            </div>
          </div>
        </section>
        
      </main>
      
      {/* BOTTOM LIBRARY PANEL */}
      <footer className="library-panel">
        <aside className="library-sidebar">
          <ul className="sidebar-menu">
            <li className={`sidebar-item ${activeTab === 'all' ? 'active' : ''}`} onClick={() => setActiveTab('all')}>
              <svg className="sidebar-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
              <span>TRACKS</span>
            </li>
            <li className={`sidebar-item ${activeTab === 'playlists' ? 'active' : ''}`} onClick={() => setActiveTab('playlists')}>
              <svg className="sidebar-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              <span>PLAYLISTS</span>
            </li>
            <li className={`sidebar-item ${activeTab === 'smartlists' ? 'active' : ''}`} onClick={() => setActiveTab('smartlists')}>
              <svg className="sidebar-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              <span>SMARTLISTS</span>
            </li>
            <li className={`sidebar-item ${activeTab === 'history' ? 'active' : ''}`} onClick={() => setActiveTab('history')}>
              <svg className="sidebar-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <span>HISTORY</span>
            </li>
          </ul>
          
          <div className="sidebar-footer-info">
            <div>ITEMS: <span id="library-count">{library.tracks.length}</span></div>
            <div className="sample-rate-label">48.0 kHz / 24bit</div>
          </div>
        </aside>
        
        <section className="library-content">
          <div className="library-table-container">
            <table className="library-table">
              <thead>
                <tr>
                  <th style={{ width: "30px" }}>#</th>
                  <th style={{ width: "40px" }}></th>
                  <th>TITLE</th>
                  <th>ARTIST</th>
                  <th className="align-right">BPM</th>
                  <th className="align-center">KEY</th>
                  <th className="align-right">DURATION</th>
                  <th className="align-center" style={{ width: "130px" }}>LOAD ACTIONS</th>
                </tr>
              </thead>
              <tbody id="library-tbody">
                {library.tracks.map((track, i) => {
                  const isLoaded = (deckAState?.track_id === track.id) || (deckBState?.track_id === track.id);
                  return (
                    <tr key={track.id} className={isLoaded ? "playing" : ""}>
                      <td>{i + 1}</td>
                      <td>
                        <div className="artwork-thumb" style={{ backgroundColor: "#20222a", display: "flex", justifyContent: "center", alignItems: "center" }}>
                          <span>♫</span>
                        </div>
                      </td>
                      <td><strong>{track.title.toUpperCase()}</strong></td>
                      <td>{track.artist}</td>
                      <td className="align-right font-gold">{(track.bpm || 0).toFixed(0)}</td>
                      <td className="align-center">{track.cue_points.length > 0 ? "8A" : "1A"}</td>
                      <td className="align-right">
                        {Math.floor(track.duration_secs / 60)}:{(Math.floor(track.duration_secs % 60)).toString().padStart(2, '0')}
                      </td>
                      <td className="align-center">
                        <button className="btn-load btn-load-a mr-1" onClick={() => handleLoadTrack(track.id, 'a')}>LOAD A</button>
                        <button className="btn-load btn-load-b" onClick={() => handleLoadTrack(track.id, 'b')}>LOAD B</button>
                      </td>
                    </tr>
                  );
                })}
                {library.tracks.length === 0 && (
                  <tr>
                    <td colSpan={8} className="align-center" style={{ padding: "40px 0", color: "#666" }}>
                      No tracks in library. Click "IMPORT FILE" above to add audio files.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </footer>
      
    </div>
  );
}
