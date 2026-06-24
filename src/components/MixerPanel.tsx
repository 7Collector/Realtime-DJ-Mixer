import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Circle, Square, Disc } from 'lucide-react';
import { DeckState, MixerState } from '../types';
import { EqKnobs } from './EqKnobs';

interface MixerPanelProps {
  deckAState: DeckState | null;
  deckBState: DeckState | null;
  mixerState: MixerState | null;
}

export function MixerPanel({ deckAState, deckBState, mixerState }: MixerPanelProps) {
  const crossfader = mixerState?.crossfader !== undefined ? mixerState.crossfader : 0.5;
  const masterVolume = mixerState?.master_volume !== undefined ? mixerState.master_volume : 0.8;
  const cueSource = mixerState?.cue_source_deck || 'a';
  const isRecording = mixerState?.recording || false;

  const [recTime, setRecTime] = useState(0);

  useEffect(() => {
    let timer: number | null = null;
    if (isRecording) {
      setRecTime(0);
      timer = window.setInterval(() => {
        setRecTime((prev) => prev + 1);
      }, 1000);
    } else {
      setRecTime(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecording]);

  const handleEqChange = async (deck: 'a' | 'b', band: 'low' | 'mid' | 'high', val: number) => {
    try {
      await invoke('set_eq', { deck, band, valueDb: val });
    } catch (err) {
      console.error("Failed to set EQ:", err);
    }
  };

  const handleCrossfaderChange = async (val: number) => {
    try {
      await invoke('set_crossfader', { value: val });
    } catch (err) {
      console.error("Failed to set crossfader:", err);
    }
  };

  const handleMasterVolumeChange = async (val: number) => {
    try {
      await invoke('set_master_volume', { value: val });
    } catch (err) {
      console.error("Failed to set master volume:", err);
    }
  };

  const handleCueSourceChange = async (deck: 'a' | 'b') => {
    try {
      await invoke('set_cue_source', { deck });
    } catch (err) {
      console.error("Failed to set cue source:", err);
    }
  };

  const toggleRecording = async () => {
    try {
      if (isRecording) {
        await invoke('stop_recording');
      } else {
        const timestamp = Date.now();
        const outputPath = `/home/rakshit/Development/Realtime-DJ-Mixer/mix_recording_${timestamp}.wav`;
        await invoke('start_recording', { outputPath });
      }
    } catch (err) {
      console.error("Recording error:", err);
    }
  };

  const formatDuration = (secs: number): string => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="glass-panel rounded-2xl p-5 flex flex-col items-center justify-between border border-white/5 w-full lg:w-96 shrink-0 gap-6">
      
      {/* Title & Recorder Panel */}
      <div className="flex w-full justify-between items-center border-b border-white/5 pb-3">
        <div className="flex items-center gap-1.5">
          <Disc size={18} className="text-sky-400 animate-spin" style={{ animationDuration: '4s' }} />
          <h2 className="font-bold text-sm text-white tracking-wider uppercase">Master Mixer</h2>
        </div>

        {/* Record Trigger Button */}
        <button
          onClick={toggleRecording}
          className={`h-9 px-3 rounded-lg text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
            isRecording
              ? 'bg-red-500 hover:bg-red-400 text-white animate-pulse'
              : 'bg-white/10 hover:bg-white/15 text-white'
          }`}
        >
          {isRecording ? <Square size={12} fill="white" /> : <Circle size={12} fill="#ff0844" stroke="none" />}
          {isRecording ? `REC [${formatDuration(recTime)}]` : "REC SESSION"}
        </button>
      </div>

      {/* Dual Deck EQ Strips */}
      <div className="flex w-full justify-around gap-4">
        {/* Deck A EQs */}
        <div className="flex flex-col gap-2 items-center">
          <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest">EQ DECK A</span>
          <EqKnobs
            deckId="a"
            low={deckAState?.eq_low || 0.0}
            mid={deckAState?.eq_mid || 0.0}
            high={deckAState?.eq_high || 0.0}
            onChange={(band, val) => handleEqChange('a', band, val)}
          />
        </div>

        {/* Deck B EQs */}
        <div className="flex flex-col gap-2 items-center">
          <span className="text-[10px] font-bold text-rose-400 uppercase tracking-widest">EQ DECK B</span>
          <EqKnobs
            deckId="b"
            low={deckBState?.eq_low || 0.0}
            mid={deckBState?.eq_mid || 0.0}
            high={deckBState?.eq_high || 0.0}
            onChange={(band, val) => handleEqChange('b', band, val)}
          />
        </div>
      </div>

      {/* Cue Monitoring Selector & Master Volume */}
      <div className="flex w-full gap-4 items-center justify-between border-t border-b border-white/5 py-4">
        {/* Cue Routing */}
        <div className="flex flex-col gap-2 items-center">
          <span className="text-[9px] font-bold text-gray-500 uppercase tracking-wider">Monitor Cue</span>
          <div className="flex bg-black/40 rounded-lg p-0.5 border border-white/5">
            <button
              onClick={() => handleCueSourceChange('a')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                cueSource === 'a'
                  ? 'bg-amber-500/20 text-amber-400 shadow-[inset_0_0_8px_rgba(245,158,11,0.2)]'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              CUE A
            </button>
            <button
              onClick={() => handleCueSourceChange('b')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                cueSource === 'b'
                  ? 'bg-amber-500/20 text-amber-400 shadow-[inset_0_0_8px_rgba(245,158,11,0.2)]'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              CUE B
            </button>
          </div>
        </div>

        {/* Master Volume Slider */}
        <div className="flex flex-col gap-2 items-center flex-1">
          <span className="text-[9px] font-bold text-gray-500 uppercase tracking-wider">Master Vol</span>
          <div className="flex items-center gap-2 w-full px-2">
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={masterVolume}
              onChange={(e) => handleMasterVolumeChange(parseFloat(e.target.value))}
              className="accent-sky-400 w-full"
            />
            <span className="text-[10px] font-mono text-gray-400 shrink-0 w-8 text-right">
              {Math.round(masterVolume * 100)}%
            </span>
          </div>
        </div>
      </div>

      {/* Crossfader Panel */}
      <div className="flex flex-col gap-2 items-center w-full">
        <div className="flex justify-between w-full text-[9px] font-bold text-gray-500 px-2">
          <span className="text-cyan-400 tracking-wider">A (LEFT)</span>
          <span>CROSSFADER</span>
          <span className="text-rose-400 tracking-wider">B (RIGHT)</span>
        </div>
        <div className="w-full relative px-2">
          {/* Fader Rail Visual */}
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={crossfader}
            onChange={(e) => handleCrossfaderChange(parseFloat(e.target.value))}
            className="w-full accent-sky-400 cursor-ew-resize h-8"
          />
        </div>
      </div>
      
    </div>
  );
}
