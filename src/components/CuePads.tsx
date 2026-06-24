import React from 'react';
import { invoke } from '@tauri-apps/api/core';
import { X } from 'lucide-react';
import { Track } from '../types';

interface CuePadsProps {
  deckId: 'a' | 'b';
  track: Track | null;
  positionSecs: number;
}

export function CuePads({ deckId, track, positionSecs }: CuePadsProps) {
  // We support 4 hot cue points
  const cueIndices = [0, 1, 2, 3];
  
  // Safe helper to extract cue point timestamp
  const getCueTime = (idx: number): number | null => {
    if (!track || !track.cue_points || idx >= track.cue_points.len || track.cue_points[idx] === 0.0) {
      // In Rust, we resize the vec, and unset cues default to 0.0
      // In JS, check if index exists and is greater than 0
      const t = track?.cue_points?.[idx];
      return t && t > 0 ? t : null;
    }
    return track.cue_points[idx] || null;
  };

  const handlePadClick = async (idx: number) => {
    if (!track) return;
    const time = getCueTime(idx);
    try {
      if (time === null) {
        // Set cue point at current position
        await invoke('set_cue_point', { deck: deckId, index: idx });
      } else {
        // Jump to cue point
        await invoke('jump_to_cue', { deck: deckId, index: idx });
      }
    } catch (err) {
      console.error("Cue pad error:", err);
    }
  };

  const handleClearCue = async (e: React.MouseEvent, idx: number) => {
    e.stopPropagation(); // Prevent trigger jump seek
    if (!track) return;
    try {
      await invoke('clear_cue', { deck: deckId, index: idx });
    } catch (err) {
      console.error("Clear cue error:", err);
    }
  };

  const formatTime = (secs: number): string => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const tenths = Math.floor((secs % 1) * 10);
    return `${m}:${s.toString().padStart(2, '0')}.${tenths}`;
  };

  const padColorClass = deckId === 'a' 
    ? 'hover:border-cyan-500 hover:shadow-[0_0_10px_rgba(6,182,212,0.4)] border-cyan-500/20 bg-cyan-500/5 text-cyan-400'
    : 'hover:border-rose-500 hover:shadow-[0_0_10px_rgba(244,63,94,0.4)] border-rose-500/20 bg-rose-500/5 text-rose-400';

  const activePadColorClass = deckId === 'a'
    ? 'bg-cyan-500/20 border-cyan-500 text-white shadow-[0_0_12px_rgba(6,182,212,0.5)]'
    : 'bg-rose-500/20 border-rose-500 text-white shadow-[0_0_12px_rgba(244,63,94,0.5)]';

  return (
    <div className="flex flex-col gap-2 p-3 bg-black/25 rounded-xl border border-white/5 w-full">
      <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider text-center">Hot Cues</div>
      <div className="grid grid-cols-4 gap-2">
        {cueIndices.map((idx) => {
          const cueTime = getCueTime(idx);
          const isSet = cueTime !== null;
          
          return (
            <button
              key={`cue-${deckId}-${idx}`}
              onClick={() => handlePadClick(idx)}
              onContextMenu={(e) => { e.preventDefault(); if (isSet) handleClearCue(e, idx); }}
              disabled={!track}
              className={`h-12 relative flex flex-col items-center justify-center rounded-lg border text-xs font-bold transition duration-200 disabled:opacity-30 disabled:pointer-events-none cursor-pointer ${
                isSet ? activePadColorClass : padColorClass
              }`}
            >
              <span>C{idx + 1}</span>
              {isSet && (
                <>
                  <span className="text-[8px] opacity-75 font-mono mt-0.5">{formatTime(cueTime)}</span>
                  <button
                    onClick={(e) => handleClearCue(e, idx)}
                    className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-black/50 hover:bg-black/80 flex items-center justify-center text-gray-400 hover:text-white transition"
                  >
                    <X size={8} />
                  </button>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
