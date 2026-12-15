import React from 'react';
import { Shield } from 'lucide-react';

/**
 * Propriedades para o cabeçalho superior do painel Anti-Cheat.
 */
interface AntiCheatPanelHeaderProps {
  vlScore?: number;
  onClose: () => void;
}

/**
 * Cabeçalho do Hub Anti-Cheat contendo ícone de escudo, título, VL e botão de fechar.
 */
export function AntiCheatPanelHeader({
  vlScore,
  onClose,
}: AntiCheatPanelHeaderProps) {
  return (
    <div className="shrink-0 flex items-center justify-between gap-2 border-b border-neutral-800 pb-2.5 mb-2.5">
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
        <Shield className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="font-semibold text-xs sm:text-sm text-neutral-100 truncate">Hub Painel Cheat &amp; Anti-Cheat</span>
        {vlScore !== undefined && (
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
            VL: {vlScore}
          </span>
        )}
      </div>
      <button
        id="btn-close-ac-panel"
        onClick={onClose}
        aria-label="Fechar painel"
        className="shrink-0 text-neutral-400 hover:text-white px-2.5 py-1 rounded bg-neutral-800/80 hover:bg-neutral-700 transition-colors cursor-pointer"
        title="Fechar painel (ESC)"
      >
        ✕
      </button>
    </div>
  );
}
