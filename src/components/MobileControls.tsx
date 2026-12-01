import React, { useRef } from 'react';
import { GameState } from '../types/game';
import { MobileActionButtons } from './MobileActionButtons';
import { MobileJoystick } from './MobileJoystick';

interface MobileControlsProps {
  gameState: GameState;
  isSpectating?: boolean;
  sneaking: boolean;
  onSneakToggle: () => void;
  onMove: (x: number, y: number) => void;
  onLook: (deltaX: number, deltaY: number) => void;
  onJump: (isJumping: boolean) => void;
  onAttack: () => void;
  onAttackStart?: () => void;
  onAttackEnd?: () => void;
  onPlaceStart: () => void;
  onPlaceEnd: () => void;
  onInteract: () => void;
}

export const MobileControls: React.FC<MobileControlsProps> = ({
  gameState,
  isSpectating = false,
  sneaking,
  onSneakToggle,
  onMove,
  onLook,
  onJump,
  onAttack,
  onAttackStart,
  onAttackEnd,
  onPlaceStart,
  onPlaceEnd,
  onInteract,
}) => {
  const lookAreaRef = useRef<HTMLDivElement>(null);
  const touchLookRef = useRef<{ id: number; lastX: number; lastY: number } | null>(null);

  const handleLookTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    const touch = e.changedTouches[0];
    if (!touch) return;
    if (typeof window !== 'undefined' && touch.clientX < window.innerWidth * 0.5) return;
    if (!touchLookRef.current) {
      touchLookRef.current = { id: touch.identifier, lastX: touch.clientX, lastY: touch.clientY };
    }
  };

  const handleLookTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (!touchLookRef.current) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === touchLookRef.current.id) {
        const deltaX = touch.clientX - touchLookRef.current.lastX;
        const deltaY = touch.clientY - touchLookRef.current.lastY;
        touchLookRef.current.lastX = touch.clientX;
        touchLookRef.current.lastY = touch.clientY;
        onLook(deltaX, deltaY);
        break;
      }
    }
  };

  const handleLookTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (!touchLookRef.current) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === touchLookRef.current.id) {
        touchLookRef.current = null;
        break;
      }
    }
  };

  return (
    <div className="absolute inset-0 pointer-events-none select-none z-25 flex justify-between px-3 pt-12 pb-2">
      {/* Right-half camera look layer (never triggers on left half) */}
      <div
        ref={lookAreaRef}
        onTouchStart={handleLookTouchStart}
        onTouchMove={handleLookTouchMove}
        onTouchEnd={handleLookTouchEnd}
        onTouchCancel={handleLookTouchEnd}
        className="absolute top-0 bottom-0 left-1/2 right-0 pointer-events-auto touch-none z-0"
      />

      <div className="relative z-10 self-end pointer-events-none">
        <MobileJoystick
          onMove={onMove}
          sneaking={sneaking}
          isSpectating={isSpectating}
          onSneakToggle={onSneakToggle}
        />
      </div>

      <div className="relative z-10 self-end pointer-events-none">
        <MobileActionButtons
          gameState={gameState}
          isSpectating={isSpectating}
          onJump={onJump}
          onAttack={onAttack}
          onAttackStart={onAttackStart}
          onAttackEnd={onAttackEnd}
          onPlaceStart={onPlaceStart}
          onPlaceEnd={onPlaceEnd}
          onInteract={onInteract}
          onLook={onLook}
        />
      </div>
    </div>
  );
};
