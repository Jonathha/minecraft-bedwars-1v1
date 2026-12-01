import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';

interface MobileJoystickProps {
  onMove: (x: number, y: number) => void;
  sneaking: boolean;
  isSpectating?: boolean;
  onSneakToggle: () => void;
}

export const MobileJoystick: React.FC<MobileJoystickProps> = ({
  onMove,
  sneaking,
  isSpectating = false,
  onSneakToggle,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const activeTouchIdRef = useRef<number | null>(null);
  const [knobPos, setKnobPos] = useState({ x: 0, y: 0 });

  const updateFromTouch = (clientX: number, clientY: number) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const dx = clientX - centerX;
    const dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);
    const maxRadius = rect.width * 0.42;

    const clampedDist = Math.min(dist, maxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = dist > 2 ? Math.cos(angle) * clampedDist : 0;
    const ky = dist > 2 ? Math.sin(angle) * clampedDist : 0;

    setKnobPos({ x: kx, y: ky });
    onMove(kx / maxRadius, ky / maxRadius);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (activeTouchIdRef.current !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    activeTouchIdRef.current = touch.identifier;
    updateFromTouch(touch.clientX, touch.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (activeTouchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === activeTouchIdRef.current) {
        updateFromTouch(touch.clientX, touch.clientY);
        break;
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (activeTouchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeTouchIdRef.current) {
        activeTouchIdRef.current = null;
        setKnobPos({ x: 0, y: 0 });
        onMove(0, 0);
        break;
      }
    }
  };

  return (
    <div className="self-end pb-10 sm:pb-9 pl-0.5 sm:pl-2 flex flex-col items-start gap-1.5 pointer-events-none">
      <button
        id="btn-mobile-sneak"
        type="button"
        onContextMenu={(e) => e.preventDefault()}
        onTouchStart={(e) => {
          e.stopPropagation();
          onSneakToggle();
        }}
        style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
        className={`pointer-events-auto h-8 px-2.5 rounded-md border text-[10px] font-bold tracking-wide uppercase transition-colors touch-none select-none ${
          sneaking
            ? 'bg-amber-500/85 border-amber-200 text-stone-950 shadow-md'
            : 'bg-stone-950/40 border-white/25 text-white/90'
        }`}
        aria-pressed={sneaking}
      >
        {isSpectating ? (sneaking ? 'Descendo' : 'Descer') : (sneaking ? 'Agachado' : 'Agachar')}
      </button>

      {/* Compact Minecraft-style virtual thumbpad */}
      <div
        ref={padRef}
        onContextMenu={(e) => e.preventDefault()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
        className="pointer-events-auto w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-stone-950/35 border border-white/25 backdrop-blur-[1px] relative flex items-center justify-center touch-none select-none"
      >
        <ChevronUp className="w-3.5 h-3.5 text-white/35 absolute top-1" />
        <ChevronDown className="w-3.5 h-3.5 text-white/35 absolute bottom-1" />
        <ChevronLeft className="w-3.5 h-3.5 text-white/35 absolute left-1" />
        <ChevronRight className="w-3.5 h-3.5 text-white/35 absolute right-1" />

        <div
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-white/30 border border-white/60 shadow-md pointer-events-none"
          style={{ transform: `translate3d(${knobPos.x}px, ${knobPos.y}px, 0)` }}
        />
      </div>
    </div>
  );
};
