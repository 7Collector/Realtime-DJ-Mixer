import React from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Play, Pause, RotateCw, Trash2 } from 'lucide-react';
import { Track, DeckState } from '../types';
import { Waveform } from './Waveform';
import { CuePads } from './CuePads';

interface DeckControlProps {
  deckId: 'a' | 'b';
  deckState: DeckState | null;
  loadedTrack: Track | null;
}

export function DeckControl({ deckId, deckState, loadedTrack }: DeckControlProps) {
  const isPlaying = deckState?.playing || false;
  const volume = deckState?.volume !== undefined ? deckState.volume : 1.0;
  const positionSecs = deckState?.position_secs || 0.0;
  const durationSecs = loadedTrack?.duration_secs || 0.0;
  const bpm = loadedTrack?.bpm || null;

  const handlePlayToggle = async () => {
    if (!loadedTrack) return;
    try {
      if (isPlaying) {
        await invoke('pause', { deck: deckId });
      } else {
        await invoke('play', { deck: deckId });
      }
    } catch (err) {
      console.error("Play toggle error:", err);
    }
  };

  const handleSeek = async (secs: number) => {
    if (!loadedTrack) return;
    try {
      await invoke('seek', { deck: deckId, positionSecs: secs });
    } catch (err) {
      console.error("Seek error:", err);
    }
  };

  const handleVolumeChange = async (val: number) => {
    try {
      await invoke('set_volume', { deck: deckId, value: val });
    } catch (err) {
      console.error("Volume change error:", err);
    }
  };

  const handleSetLoop = async (beats: number) => {
    if (!loadedTrack || !bpm) return;
    const beatDuration = 60.0 / bpm;
    const loopDuration = beats * beatDuration;
    const startSecs = positionSecs;
    const endSecs = Math.min(durationSecs, startSecs + loopDuration);
    
    try {
      await invoke('set_loop', { deck: deckId, startSecs, endSecs });
    } catch (err) {
      console.error("Set loop error:", err);
    }
  };

  const handleClearLoop = async () => {
    try {
      await invoke('clear_loop', { deck: deckId });
    } catch (err) {
      console.error("Clear loop error:", err);
    }
  };

  const formatTime = (secs: number): string => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const isLoopActive = deckState?.active_loop !== null && deckState?.active_loop !== undefined;
  const themeColor = deckId === 'a' ? 'cyan' : 'rose';

  return (
    <div className={`glass-panel rounded-2xl p-5 flex flex-col gap-4 flex-1 transition duration-300 ${
      isPlaying 
        ? deckId === 'a' 
          ? 'border-cyan-500/20 shadow-[0_0_15px_rgba(6,182,212,0.05)]' 
          : 'border-rose-500/20 shadow-[0_0_15px_rgba(244,63,94,0.05)]'
        : ''
    }`}>
      {/* Deck Header & Track Info */}
      <div className="flex justify-between items-start gap-4 h-12">
        <div className="flex flex-col min-w-0">
          <span className={`text-[10px] font-bold uppercase tracking-wider ${
            deckId === 'a' ? 'text-cyan-400' : 'text-rose-400'
          }`}>
            Deck {deckId.toUpperCase()}
          </span>
          <h2 className="font-bold text-sm text-white truncate">
            {loadedTrack ? loadedTrack.title : "No Track Loaded"}
          </h2>
          <span className="text-xs text-gray-400 truncate">
            {loadedTrack ? loadedTrack.artist : "Select track from library below"}
          </span>
        </div>

        {/* BPM & Loop Badge */}
        {loadedTrack && (
          <div className="flex flex-col items-end shrink-0">
            <span className="text-xs font-mono font-bold text-gray-200">
              {bpm ? `${bpm.toFixed(1)} BPM` : "-- BPM"}
            </span>
            {isLoopActive && (
              <span className={`text-[9px] font-bold font-mono px-1.5 py-0.5 rounded-sm mt-1 animate-pulse uppercase tracking-wider ${
                deckId === 'a' ? 'bg-cyan-500/10 text-cyan-400' : 'bg-rose-500/10 text-rose-400'
              }`}>
                Loop Active
              </span>
            )}
          </div>
        )}
      </div>

      {/* Waveform Canvas seeking area */}
      <Waveform
        deckId={deckId}
        track={loadedTrack}
        positionSecs={positionSecs}
        durationSecs={durationSecs}
        onSeek={handleSeek}
      />

      <div className="flex gap-4">
        {/* Play/Pause, Loop Controls & Cue Pads (Layout) */}
        <div className="flex flex-col gap-4 flex-1 min-w-0">
          {/* Main Transport Buttons */}
          <div className="flex gap-2">
            <button
              onClick={handlePlayToggle}
              disabled={!loadedTrack}
              className={`flex-1 h-11 rounded-xl flex items-center justify-center gap-2 text-sm font-bold shadow-md cursor-pointer transition ${
                isPlaying
                  ? deckId === 'a'
                    ? 'bg-cyan-500 hover:bg-cyan-400 text-black shadow-cyan-500/20'
                    : 'bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/20'
                  : 'bg-white/10 hover:bg-white/15 text-white'
              } disabled:opacity-40 disabled:pointer-events-none`}
            >
              {isPlaying ? <Pause size={16} /> : <Play size={16} />}
              {isPlaying ? "PAUSE" : "PLAY"}
            </button>

            {/* Sync loop shortcuts based on BPM */}
            <div className="flex gap-1.5">
              <button
                onClick={() => handleSetLoop(4)}
                disabled={!loadedTrack || !bpm}
                title="Loop 4 Beats"
                className="h-11 px-3 bg-black/40 border border-white/5 hover:border-white/15 text-gray-300 hover:text-white rounded-xl text-xs font-bold font-mono flex items-center gap-1 cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
              >
                <RotateCw size={12} />
                4B
              </button>
              <button
                onClick={() => handleSetLoop(8)}
                disabled={!loadedTrack || !bpm}
                title="Loop 8 Beats"
                className="h-11 px-3 bg-black/40 border border-white/5 hover:border-white/15 text-gray-300 hover:text-white rounded-xl text-xs font-bold font-mono flex items-center gap-1 cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
              >
                <RotateCw size={12} />
                8B
              </button>
              {isLoopActive && (
                <button
                  onClick={handleClearLoop}
                  title="Exit Loop"
                  className="h-11 px-2.5 bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 rounded-xl flex items-center justify-center cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Hot Cue Pads */}
          <CuePads
            deckId={deckId}
            track={loadedTrack}
            positionSecs={positionSecs}
          />
        </div>

        {/* Vertical Volume Fader */}
        <div className="flex flex-col items-center gap-2 bg-black/25 rounded-xl border border-white/5 p-2 w-14 shrink-0 justify-between">
          <span className="text-[9px] font-bold text-gray-500 tracking-wider">VOL</span>
          <div className="h-28 relative flex justify-center">
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume}
              onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
              style={{
                writingMode: 'vertical-lr',
                WebkitAppearance: 'slider-vertical',
                width: '12px',
                height: '100%',
                cursor: 'ns-resize',
              }}
              className="accent-sky-400 rounded-lg cursor-ns-resize"
            />
          </div>
          <span className="text-[9px] font-mono text-gray-400">
            {Math.round(volume * 100)}%
          </span>
        </div>
      </div>
    </div>
  );
}
