import React, { useRef, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Track } from '../types';

interface WaveformProps {
  deckId: 'a' | 'b';
  track: Track | null;
  positionSecs: number;
  durationSecs: number;
  onSeek: (secs: number) => void;
}

export function Waveform({ deckId, track, positionSecs, durationSecs, onSeek }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const isDragging = useRef(false);

  useEffect(() => {
    if (!track || !track.waveform_peaks_path) {
      setPeaks([]);
      return;
    }

    async function loadPeaks() {
      try {
        const data = await invoke<number[]>('get_waveform_peaks', { peaksPath: track.waveform_peaks_path });
        setPeaks(data);
      } catch (err) {
        console.error("Failed to load waveform peaks:", err);
      }
    }

    loadPeaks();
  }, [track]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Handle high DPI displays
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    ctx.clearRect(0, 0, width, height);

    if (!track || peaks.length === 0) {
      // Draw placeholder line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
      
      // Text
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(track ? "Generating Waveform..." : "No Track Loaded", width / 2, height / 2);
      return;
    }

    const progress = durationSecs > 0 ? positionSecs / durationSecs : 0;

    // Create premium color gradients
    const gradPlayed = ctx.createLinearGradient(0, 0, 0, height);
    const gradUnplayed = ctx.createLinearGradient(0, 0, 0, height);

    if (deckId === 'a') {
      gradPlayed.addColorStop(0, '#00f2fe'); // cyan
      gradPlayed.addColorStop(0.5, '#4facfe'); // blue
      gradPlayed.addColorStop(1, '#00f2fe');

      gradUnplayed.addColorStop(0, 'rgba(0, 242, 254, 0.1)');
      gradUnplayed.addColorStop(0.5, 'rgba(79, 172, 254, 0.1)');
      gradUnplayed.addColorStop(1, 'rgba(0, 242, 254, 0.1)');
    } else {
      gradPlayed.addColorStop(0, '#ff0844'); // red/rose
      gradPlayed.addColorStop(0.5, '#ffb199'); // orange/peach
      gradPlayed.addColorStop(1, '#ff0844');

      gradUnplayed.addColorStop(0, 'rgba(255, 8, 68, 0.1)');
      gradUnplayed.addColorStop(0.5, 'rgba(255, 177, 153, 0.1)');
      gradUnplayed.addColorStop(1, 'rgba(255, 8, 68, 0.1)');
    }

    const barWidth = 2;
    const gap = 1;
    const totalBarWidth = barWidth + gap;
    const numBars = Math.floor(width / totalBarWidth);

    // Draw bars
    for (let i = 0; i < numBars; i++) {
      const peakIdx = Math.floor((i / numBars) * peaks.length);
      const val = peaks[peakIdx] || 0.0;
      const barHeight = Math.max(1, val * height * 0.85);
      const x = i * totalBarWidth;
      const y = (height - barHeight) / 2;

      const isPlayed = (i / numBars) <= progress;
      ctx.fillStyle = isPlayed ? gradPlayed : gradUnplayed;
      ctx.fillRect(x, y, barWidth, barHeight);
    }

    // Draw active loop region if any
    const activeLoop = track.loop_regions?.find(() => true); // We can just draw active loops or look for loop markers
    // Wait, the active loop state comes from DeckState, which is managed in AppState. We can also check if the track has loops.
    // Let's just draw cue points.
    
    // Draw cue points
    if (track.cue_points) {
      track.cue_points.forEach((cueSecs, index) => {
        if (cueSecs > 0 && durationSecs > 0) {
          const cueX = (cueSecs / durationSecs) * width;
          
          // Draw cue vertical line
          ctx.strokeStyle = '#f43f5e';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cueX, 0);
          ctx.lineTo(cueX, height);
          ctx.stroke();

          // Draw cue indicator tag
          ctx.fillStyle = '#f43f5e';
          ctx.fillRect(cueX, 0, 16, 12);
          
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 8px Inter, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(`C${index + 1}`, cueX + 3, 9);
        }
      });
    }

    // Draw playhead vertical line
    const playheadX = progress * width;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.stroke();

    // Draw time text overlays (elapsed left, remaining right)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(formatTime(positionSecs), 5, height - 5);

    ctx.textAlign = 'right';
    const remainingSecs = Math.max(0, durationSecs - positionSecs);
    ctx.fillText("-" + formatTime(remainingSecs), width - 5, height - 5);

  }, [peaks, positionSecs, durationSecs, deckId, track]);

  const formatTime = (secs: number): string => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const ms = Math.floor((secs % 1) * 100);
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
  };

  const handleInteraction = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas || durationSecs <= 0) return;

    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, x / rect.width));
    onSeek(percentage * durationSecs);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    isDragging.current = true;
    handleInteraction(e.clientX);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isDragging.current) {
      handleInteraction(e.clientX);
    }
  };

  const handleMouseUpOrLeave = () => {
    isDragging.current = false;
  };

  return (
    <div className="w-full relative select-none">
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUpOrLeave}
        onMouseLeave={handleMouseUpOrLeave}
        className="w-full h-16 bg-black/30 rounded-lg cursor-ew-resize border border-white/5"
      />
    </div>
  );
}
