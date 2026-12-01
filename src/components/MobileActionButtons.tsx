import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Hand,
  Swords,
} from 'lucide-react';
import { GameState } from '../types/game';

interface MobileActionButtonsProps {
  gameState: GameState;
  isSpectating?: boolean;
  onJump: (isJumping: boolean) => void;
  onAttack: () => void;
  onAttackStart?: () => void;
  onAttackEnd?: () => void;
  onPlaceStart: () => void;
  onPlaceEnd: () => void;
  onInteract: () => void;
  onLook?: (deltaX: number, deltaY: number) => void;
}

const touchBtnClass =
  'pointer-events-auto rounded-md bg-stone-950/45 border border-white/25 backdrop-blur-[1px] text-white flex flex-col items-center justify-center active:bg-white/25 active:scale-95 transition-transform touch-none select-none';

const noCalloutStyle: React.CSSProperties = {
  WebkitTouchCallout: 'none',
  WebkitUserSelect: 'none',
};

const ATTACK_DRAG_MAX_OFFSET = 14;
const ATTACK_LOOK_DEADZONE = 3;
const ATTACK_HINT_STORAGE_KEY = 'bw_mobile_attack_drag_seen';

function readLearnedAttackDrag(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(ATTACK_HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function MobileActionButtons({
  gameState,
  isSpectating = false,
  onJump,
  onAttack,
  onAttackStart,
  onAttackEnd,
  onPlaceStart,
  onPlaceEnd,
  onInteract,
  onLook,
}: MobileActionButtonsProps) {
  const isMatch = gameState === 'match';
  const placePointerIdRef = useRef<number | null>(null);
  const attackPointerRef = useRef<{
    id: number;
    originX: number;
    originY: number;
    lastX: number;
    lastY: number;
    downAt: number;
    lookUnlocked: boolean;
  } | null>(null);
  const jumpPointerIdRef = useRef<number | null>(null);
  const tapSwingTimerRef = useRef<number | null>(null);

  const [isHoldingAttack, setIsHoldingAttack] = useState(false);
  const [tapSwingActive, setTapSwingActive] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [hasLearnedDrag, setHasLearnedDrag] = useState<boolean>(() => readLearnedAttackDrag());

  const markDragLearned = () => {
    if (hasLearnedDrag) return;
    setHasLearnedDrag(true);
    try {
      window.localStorage.setItem(ATTACK_HINT_STORAGE_KEY, '1');
    } catch {}
  };

  const clearTapSwingTimer = () => {
    if (tapSwingTimerRef.current !== null) {
      window.clearTimeout(tapSwingTimerRef.current);
      tapSwingTimerRef.current = null;
    }
  };

  const releaseAll = () => {
    clearTapSwingTimer();
    setTapSwingActive(false);
    if (placePointerIdRef.current !== null) {
      placePointerIdRef.current = null;
      onPlaceEnd();
    }
    if (attackPointerRef.current !== null) {
      attackPointerRef.current = null;
      setIsHoldingAttack(false);
      setDragOffset({ x: 0, y: 0 });
      onAttackEnd?.();
    }
    if (jumpPointerIdRef.current !== null) {
      jumpPointerIdRef.current = null;
      onJump(false);
    }
  };

  useEffect(() => {
    return () => {
      releaseAll();
    };
  }, [isMatch, isSpectating]);

  const handlePlacePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (placePointerIdRef.current !== null) return;
    placePointerIdRef.current = e.pointerId;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    onPlaceStart();
  };

  const handlePlacePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (placePointerIdRef.current !== e.pointerId) return;
    placePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    onPlaceEnd();
  };

  const handleAttackPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (attackPointerRef.current !== null) return;
    clearTapSwingTimer();
    setTapSwingActive(false);
    attackPointerRef.current = {
      id: e.pointerId,
      originX: e.clientX,
      originY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      downAt: performance.now(),
      lookUnlocked: false,
    };
    setIsHoldingAttack(true);
    setDragOffset({ x: 0, y: 0 });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    if (onAttackStart) onAttackStart();
    else onAttack();
  };

  const handleAttackPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const ptr = attackPointerRef.current;
    if (!ptr || ptr.id !== e.pointerId) return;

    const totalDx = e.clientX - ptr.originX;
    const totalDy = e.clientY - ptr.originY;
    const totalDist = Math.hypot(totalDx, totalDy);

    if (totalDist > 1) {
      const clampedDist = Math.min(totalDist, ATTACK_DRAG_MAX_OFFSET);
      const angle = Math.atan2(totalDy, totalDx);
      setDragOffset({
        x: Math.cos(angle) * clampedDist,
        y: Math.sin(angle) * clampedDist,
      });
    } else {
      setDragOffset({ x: 0, y: 0 });
    }

    if (!ptr.lookUnlocked) {
      if (totalDist >= ATTACK_LOOK_DEADZONE) {
        ptr.lookUnlocked = true;
        ptr.lastX = e.clientX;
        ptr.lastY = e.clientY;
      }
      return;
    }

    if (totalDist >= 8) {
      markDragLearned();
    }

    const dx = e.clientX - ptr.lastX;
    const dy = e.clientY - ptr.lastY;
    ptr.lastX = e.clientX;
    ptr.lastY = e.clientY;
    if (dx !== 0 || dy !== 0) {
      onLook?.(dx, dy);
    }
  };

  const handleAttackPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const ptr = attackPointerRef.current;
    if (!ptr || ptr.id !== e.pointerId) return;
    const heldMs = performance.now() - ptr.downAt;
    attackPointerRef.current = null;
    setIsHoldingAttack(false);
    setDragOffset({ x: 0, y: 0 });

    if (heldMs < 320) {
      clearTapSwingTimer();
      setTapSwingActive(true);
      tapSwingTimerRef.current = window.setTimeout(() => {
        setTapSwingActive(false);
        tapSwingTimerRef.current = null;
      }, 340);
    }

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    onAttackEnd?.();
  };

  const handleJumpPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (jumpPointerIdRef.current !== null) return;
    jumpPointerIdRef.current = e.pointerId;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    onJump(true);
  };

  const handleJumpPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (jumpPointerIdRef.current !== e.pointerId) return;
    jumpPointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    onJump(false);
  };

  return (
    <div className="self-end pb-10 sm:pb-9 pr-0.5 sm:pr-2 flex flex-col items-end gap-2 pointer-events-none">
      {isMatch ? (
        <>
          {!isSpectating && (
            <div className="flex gap-2 pointer-events-none">
              <button
                id="btn-mobile-place"
                type="button"
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={handlePlacePointerDown}
                onPointerUp={handlePlacePointerEnd}
                onPointerCancel={handlePlacePointerEnd}
                onLostPointerCapture={handlePlacePointerEnd}
                style={noCalloutStyle}
                className={`${touchBtnClass} w-12 h-12 sm:w-14 sm:h-14`}
                aria-label="Colocar bloco ou usar"
              >
                <Box className="w-5 h-5 text-sky-300" />
                <span className="text-[9px] font-bold uppercase tracking-tight mt-0.5">Usar</span>
              </button>
            </div>
          )}

          <div className="flex gap-2.5 sm:gap-3 pointer-events-none">
            {!isSpectating && (
              <div className="relative w-13 h-13 sm:w-14 sm:h-14 pointer-events-none">
                {!hasLearnedDrag && (
                  <span className="pointer-events-none absolute bottom-full mb-2.5 right-0 whitespace-nowrap text-[10px] font-bold text-white/90 select-none drop-shadow-[1px_1px_0_#000]">
                    Segure e arraste
                  </span>
                )}

                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute -inset-2 rounded-xl border transition-opacity duration-150 ${
                    isHoldingAttack
                      ? 'opacity-100 bg-stone-950/35 border-white/25'
                      : 'opacity-0 border-transparent'
                  }`}
                >
                  <ChevronUp className="w-3 h-3 text-white/40 absolute top-0.5 left-1/2 -translate-x-1/2" />
                  <ChevronDown className="w-3 h-3 text-white/40 absolute bottom-0.5 left-1/2 -translate-x-1/2" />
                  <ChevronLeft className="w-3 h-3 text-white/40 absolute left-0.5 top-1/2 -translate-y-1/2" />
                  <ChevronRight className="w-3 h-3 text-white/40 absolute right-0.5 top-1/2 -translate-y-1/2" />
                </div>

                <button
                  id="btn-mobile-attack"
                  type="button"
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={handleAttackPointerDown}
                  onPointerMove={handleAttackPointerMove}
                  onPointerUp={handleAttackPointerEnd}
                  onPointerCancel={handleAttackPointerEnd}
                  onLostPointerCapture={handleAttackPointerEnd}
                  style={{
                    ...noCalloutStyle,
                    transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) scale(${isHoldingAttack ? 0.94 : 1})`,
                  }}
                  className={`relative z-10 w-full h-full pointer-events-auto rounded-md backdrop-blur-[1px] text-white flex flex-col items-center justify-center touch-none select-none border ${
                    isHoldingAttack
                      ? 'bg-stone-900/80 border-red-300/75 shadow-[inset_0_2px_6px_rgba(0,0,0,0.65)] transition-colors duration-100'
                      : 'bg-stone-950/45 border-white/25 transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]'
                  }`}
                  aria-label="Atacar ou quebrar"
                >
                  <Swords
                    className={`w-5 h-5 text-red-300 ${
                      isHoldingAttack
                        ? 'animate-sword-cleave'
                        : tapSwingActive
                          ? 'animate-sword-cleave-once'
                          : ''
                    }`}
                  />
                  <span className="text-[9px] font-bold uppercase tracking-tight mt-0.5">
                    {isHoldingAttack ? 'Atacando' : 'Atacar'}
                  </span>
                </button>
              </div>
            )}

            <button
              id="btn-mobile-jump"
              type="button"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleJumpPointerDown}
              onPointerUp={handleJumpPointerEnd}
              onPointerCancel={handleJumpPointerEnd}
              onLostPointerCapture={handleJumpPointerEnd}
              style={noCalloutStyle}
              className={`${touchBtnClass} w-13 h-13 sm:w-14 sm:h-14`}
              aria-label={isSpectating ? 'Subir voando' : 'Pular'}
            >
              <ArrowUp className="w-5 h-5 text-emerald-300" />
              <span className="text-[9px] font-bold uppercase tracking-tight mt-0.5">
                {isSpectating ? 'Subir' : 'Pular'}
              </span>
            </button>
          </div>
        </>
      ) : (
        <div className="flex gap-2 pointer-events-none">
          <button
            id="btn-mobile-interact"
            type="button"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.stopPropagation();
              onInteract();
            }}
            style={noCalloutStyle}
            className={`${touchBtnClass} w-13 h-13`}
            aria-label="Interagir com NPC"
          >
            <Hand className="w-5 h-5 text-amber-300" />
            <span className="text-[9px] font-bold uppercase tracking-tight mt-0.5">NPC</span>
          </button>

          <button
            id="btn-mobile-jump"
            type="button"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleJumpPointerDown}
            onPointerUp={handleJumpPointerEnd}
            onPointerCancel={handleJumpPointerEnd}
            onLostPointerCapture={handleJumpPointerEnd}
            style={noCalloutStyle}
            className={`${touchBtnClass} w-13 h-13`}
            aria-label="Pular"
          >
            <ArrowUp className="w-5 h-5 text-emerald-300" />
            <span className="text-[9px] font-bold uppercase tracking-tight mt-0.5">Pular</span>
          </button>
        </div>
      )}
    </div>
  );
}
