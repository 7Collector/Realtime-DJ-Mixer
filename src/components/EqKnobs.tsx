import React, { useRef, useState, useEffect } from 'react';

interface KnobProps {
  label: string;
  value: number; // dB: -26 to 6
  min?: number;
  max?: number;
  color: 'blue' | 'rose';
  onChange: (val: number) => void;
}

function Knob({ label, value, min = -26, max = 6, color, onChange }: KnobProps) {
  const knobRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const startY = useRef(0);
  const startVal = useRef(0);

  // Map value [-26, 6] to a 0-1 percentage
  const percentage = (value - min) / (max - min);

  // Rotation angles: from -135deg (min) to +135deg (max)
  const minAngle = -135;
  const maxAngle = 135;
  const angle = minAngle + percentage * (maxAngle - minAngle);

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    startY.current = e.clientY;
    startVal.current = value;
    e.preventDefault();
  };

  const handleDoubleClick = () => {
    onChange(0.0); // Reset to center
  };

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaY = startY.current - e.clientY; // drag up = positive
      const range = max - min;
      // Sensitivity: 150px drag covers the full range
      const step = (deltaY / 150) * range;
      const newVal = Math.max(min, Math.min(max, startVal.current + step));
      onChange(parseFloat(newVal.toFixed(1)));
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, min, max, value, onChange]);

  const activeColor = color === 'blue' ? '#00f2fe' : '#ff0844';
  const glowShadow = color === 'blue' 
    ? 'drop-shadow(0 0 4px rgba(0, 242, 254, 0.6))' 
    : 'drop-shadow(0 0 4px rgba(255, 8, 68, 0.6))';

  // SVG parameters for the ring
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  // Arc length matching our -135 to +135 degree range (270 degrees total)
  const angleRange = 270;
  const strokeDashoffset = circumference - (percentage * (angleRange / 360)) * circumference;
  const baseOffset = circumference - (angleRange / 360) * circumference;

  return (
    <div className="flex flex-col items-center select-none w-16">
      <div 
        ref={knobRef}
        onMouseDown={handleMouseDown}
        onDoubleClick={handleDoubleClick}
        className="relative w-12 h-12 cursor-ns-resize flex items-center justify-center rounded-full bg-black/40 border border-white/5 shadow-inner"
      >
        {/* Background track indicator */}
        <svg className="absolute w-full h-full -rotate-90 transform" viewBox="0 0 40 40">
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            stroke="rgba(255, 255, 255, 0.05)"
            strokeWidth="2.5"
            strokeDasharray={circumference}
            strokeDashoffset={baseOffset}
            strokeLinecap="round"
            style={{ transform: 'rotate(45deg)', transformOrigin: '50% 50%' }}
          />
          {/* Active colored track */}
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            stroke={activeColor}
            strokeWidth="2.5"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            style={{ 
              transform: 'rotate(45deg)', 
              transformOrigin: '50% 50%',
              filter: glowShadow
            }}
          />
        </svg>

        {/* Physical Cap */}
        <div 
          className="w-8 h-8 rounded-full bg-linear-to-b from-[#2e2f30] to-[#1c1d1e] shadow-md border border-[#3e3f40] flex items-center justify-center transition-transform"
          style={{ transform: `rotate(${angle}deg)` }}
        >
          {/* Pointer line */}
          <div className="w-0.5 h-3 bg-white/70 absolute top-1 rounded-full" />
        </div>
      </div>
      <span className="text-[10px] font-bold text-gray-400 mt-1 uppercase tracking-wider">{label}</span>
      <span className="text-[9px] font-mono text-gray-500">{value > 0 ? `+${value}` : value} dB</span>
    </div>
  );
}

interface EqKnobsProps {
  deckId: 'a' | 'b';
  low: number;
  mid: number;
  high: number;
  onChange: (band: 'low' | 'mid' | 'high', val: number) => void;
}

export function EqKnobs({ deckId, low, mid, high, onChange }: EqKnobsProps) {
  const color = deckId === 'a' ? 'blue' : 'rose';
  return (
    <div className="flex gap-2 items-center justify-center p-2 bg-black/25 rounded-xl border border-white/5">
      <Knob label="Hi" value={high} color={color} onChange={(val) => onChange('high', val)} />
      <Knob label="Mid" value={mid} color={color} onChange={(val) => onChange('mid', val)} />
      <Knob label="Low" value={low} color={color} onChange={(val) => onChange('low', val)} />
    </div>
  );
}
