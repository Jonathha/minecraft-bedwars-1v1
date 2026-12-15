import React, { useEffect, useState } from 'react';
import { Flag, Maximize2, Minimize2 } from 'lucide-react';
import { GameState, HotbarItem, MatchInfo, ResourceCounts } from '../types/game';
import { GameStatusBars } from './GameStatusBars';
import { GameHotbar } from './GameHotbar';
import { MailboxButton } from './MailboxButton';
import { isCurrentlyFullscreen, isFullscreenSupported, toggleGameFullscreen } from '../utils/fullscreen';

interface GameHudProps {
  state: GameState;
  health: number;
  resources: ResourceCounts;
  matchInfo: MatchInfo;
  hotbar: (HotbarItem | null)[];
  selectedSlot: number;
  freeCamEnabled?: boolean;
  hurtActive?: boolean;
  shieldActive?: boolean;
  isRespawning?: boolean;
  onExitFreeCam?: () => void;
  onSelectSlot: (index: number) => void;
  onOpenReport?: () => void;
  mailboxUnreadCount?: number;
  mailboxAnalyzingCount?: number;
  onOpenMailbox?: () => void;
  isMobile?: boolean;
}

export const GameHud: React.FC<GameHudProps> = ({
  state, health, resources, matchInfo, hotbar, selectedSlot, freeCamEnabled, hurtActive, shieldActive, isRespawning, onExitFreeCam, onSelectSlot, onOpenReport, mailboxUnreadCount = 0, mailboxAnalyzingCount = 0, onOpenMailbox, isMobile = false
}) => {
  const isMatch = state === 'match' || state === 'ended';
  const isFlatArena = matchInfo.mapId === 'flat_stone';
  const [canFullscreen] = useState(() => isFullscreenSupported());
  const [isFullscreen, setIsFullscreen] = useState(() => isCurrentlyFullscreen());

  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(isCurrentlyFullscreen());
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  return (
    <div className="absolute inset-0 pointer-events-none select-none flex flex-col justify-between p-3 md:p-4 z-30 font-sans">
      {hurtActive && (
        <div
          className="fixed inset-0 pointer-events-none z-10 transition-opacity duration-150"
          style={{ boxShadow: 'inset 0 0 90px 28px rgba(220, 38, 38, 0.42)' }}
        />
      )}
      {shieldActive && (
        <div
          className="fixed inset-0 pointer-events-none z-10 transition-opacity duration-150"
          style={{ boxShadow: 'inset 0 0 38px 10px rgba(56, 189, 248, 0.28)' }}
        />
      )}
      {/* Top Section: Bed Status & Resource Counter */}
      <div className="w-full flex justify-between items-start gap-1.5 sm:gap-2">
        {isMatch ? (
          <div className="bg-stone-900/80 border border-stone-700/80 sm:border-2 rounded px-2 py-0.5 sm:px-3 sm:py-1 flex flex-col text-[10px] sm:text-xs md:text-sm font-bold shadow-lg">
            {isFlatArena ? (
              <div className="flex items-center gap-1.5 text-stone-200">
                <span className="text-amber-300">Arena Plana</span>
                <span className="text-stone-500">•</span>
                <span className="text-stone-300 font-semibold">Duelo 1v1</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2.5">
                <span className="flex items-center gap-1 sm:gap-1.5 text-red-400">
                  <img src="/textures/items/bed.png" alt="Cama" className="w-3 h-3 sm:w-4 sm:h-4 object-contain inline-block" style={{ imageRendering: 'pixelated' }} />
                  <span className="sm:hidden">{matchInfo.redBed ? 'V ✓' : 'V ✗'}</span>
                  <span className="hidden sm:inline">Vermelho: {matchInfo.redBed ? 'Cama [✓]' : 'Destruída [✗]'}</span>
                </span>
                <span className="text-stone-500">|</span>
                <span className="flex items-center gap-1 sm:gap-1.5 text-blue-400">
                  <img src="/textures/items/bed.png" alt="Cama" className="w-3 h-3 sm:w-4 sm:h-4 object-contain inline-block filter hue-rotate-180" style={{ imageRendering: 'pixelated' }} />
                  <span className="sm:hidden">{matchInfo.blueBed ? 'A ✓' : 'A ✗'}</span>
                  <span className="hidden sm:inline">Azul: {matchInfo.blueBed ? 'Cama [✓]' : 'Destruída [✗]'}</span>
                </span>
              </div>
            )}
            <div className="text-stone-300 text-[9px] sm:text-[11px] font-normal leading-tight">
              <span className="sm:hidden">Time: </span>
              <span className="hidden sm:inline">Sua equipe: </span>
              <strong className={matchInfo.myTeam === 'red' ? 'text-red-400' : 'text-blue-400'}>
                {matchInfo.myTeam === 'red' ? 'VERMELHO' : 'AZUL'}
              </strong>
            </div>
          </div>
        ) : null}

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {isMatch && !isFlatArena && (
            <div className="bg-stone-900/80 border border-stone-700/80 sm:border-2 rounded px-2 py-1 sm:px-3 sm:py-1.5 flex items-center gap-1.5 sm:gap-2.5 text-[10px] sm:text-xs md:text-sm font-bold shadow-lg">
              <span className="text-stone-300 flex items-center gap-0.5 sm:gap-1">
                <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 bg-stone-300 rounded-xs inline-block" /> {resources.iron}
              </span>
              <span className="text-amber-400 flex items-center gap-0.5 sm:gap-1">
                <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 bg-amber-400 rounded-xs inline-block" /> {resources.gold}
              </span>
              <span className="text-cyan-400 flex items-center gap-0.5 sm:gap-1">
                <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 bg-cyan-400 rounded-xs inline-block" /> {resources.diamond}
              </span>
              <span className="text-emerald-400 flex items-center gap-0.5 sm:gap-1">
                <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 bg-emerald-400 rounded-xs inline-block" /> {resources.emerald}
              </span>
            </div>
          )}

          {canFullscreen && (
            <button
              id="btn-hud-fullscreen"
              type="button"
              onClick={toggleGameFullscreen}
              title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              className="pointer-events-auto bg-stone-900/85 hover:bg-stone-800/90 border border-stone-700/80 sm:border-2 rounded p-1.5 sm:p-2 text-stone-200 shadow-lg cursor-pointer transition active:scale-95"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Corner Report Button (unobstructed top-left below bed status) */}
      {state === 'match' && onOpenReport && (
        <button
          id="btn-open-report"
          type="button"
          onClick={() => {
            document.exitPointerLock?.();
            onOpenReport();
          }}
          className="fixed top-[3.75rem] left-3 sm:top-16 sm:left-4 z-40 pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 bg-red-950/85 hover:bg-red-900/90 text-red-100 border border-red-500/60 rounded-md text-[11px] sm:text-xs font-semibold shadow-lg backdrop-blur-sm transition-all cursor-pointer active:scale-95"
        >
          <Flag className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-red-400" />
          <span>Denunciar</span>
        </button>
      )}

      {state === 'lobby' && onOpenMailbox && (
        <MailboxButton
          placement="lobby"
          isMobile={isMobile}
          unreadCount={mailboxUnreadCount}
          analyzingCount={mailboxAnalyzingCount}
          onClick={() => {
            document.exitPointerLock?.();
            onOpenMailbox();
          }}
        />
      )}

      {/* FreeCam Active Banner */}
      {freeCamEnabled && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-sky-950/90 border border-sky-500/70 text-sky-100 px-3 py-1.5 rounded-lg shadow-lg pointer-events-auto text-xs">
          <div className="flex flex-col">
            <span className="font-bold text-sky-300 leading-tight">FREECAM ATIVA (Visual)</span>
            <span className="text-[10px] text-sky-200/80">WASD mover • Espaço sobe • Shift desce</span>
          </div>
          {onExitFreeCam && (
            <button
              id="btn-exit-freecam-hud"
              onClick={onExitFreeCam}
              className="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white font-semibold rounded text-[11px] border border-sky-400/60 transition-colors cursor-pointer"
            >
              Sair [V]
            </button>
          )}
        </div>
      )}

      {/* Center Reticle / Crosshair */}
      {!isRespawning && isMatch && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-none">
          <div className="w-4 h-[2px] bg-white/80 shadow-[0_0_1px_#000]" />
          <div className="h-4 w-[2px] bg-white/80 absolute shadow-[0_0_1px_#000]" />
        </div>
      )}

      {/* Bottom Section: Minecraft Status Bars & Hotbar */}
      {!isRespawning && isMatch && (
        <div className="relative z-30 w-full flex flex-col items-center gap-1 mb-1 pointer-events-none">
          {isMatch && <GameStatusBars health={health} armorTier={isFlatArena ? 3 : undefined} />}
          <GameHotbar hotbar={hotbar} selectedSlot={selectedSlot} onSelectSlot={onSelectSlot} />
        </div>
      )}
    </div>
  );
};
