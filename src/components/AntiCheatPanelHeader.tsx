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
    <div className="flex items-center justify-between border-b border-neutral-800 pb-2.5 mb-2.5">
      <div className="flex items-center gap-2">
        <Shield className="w-4 h-4 text-amber-400" />
        <span className="font-semibold text-sm text-neutral-100">Hub Painel Cheat &amp; Anti-Cheat</span>
        {vlScore !== undefined && (
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
            VL: {vlScore}
          </span>
        )}
      </div>
      <button
        id="btn-close-ac-panel"
        onClick={onClose}
        className="text-neutral-400 hover:text-white px-2 py-0.5 rounded bg-neutral-800/80 hover:bg-neutral-700 transition-colors cursor-pointer"
        title="Fechar painel (ESC)"
      >
        ✕
      </button>
    </div>
  );
}
