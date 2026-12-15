import React, { useEffect } from 'react';
import { GameEngine } from '../game/gameEngine';
import { AntiCheatFloatingButton } from './AntiCheatFloatingButton';
import { AntiCheatPanelHeader } from './AntiCheatPanelHeader';
import { AntiCheatPanelTabs } from './AntiCheatPanelTabs';
import { AntiCheatTabContent } from './AntiCheatTabContent';
import { useAntiCheatPanel } from '../hooks/useAntiCheatPanel';

interface AntiCheatTestPanelProps {
  engine: GameEngine | null;
  belowTopHud?: boolean;
  onSimulateBanModal?: () => void;
  onOpenRejectionLogs?: () => void;
}

export function AntiCheatTestPanel({
  engine,
  belowTopHud = false,
  onSimulateBanModal = () => {},
  onOpenRejectionLogs,
}: AntiCheatTestPanelProps) {
  const p = useAntiCheatPanel(engine);

  useEffect(() => {
    if (!p.isOpen) return;
    document.exitPointerLock?.();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        p.setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [p.isOpen, p.setIsOpen]);

  if (!p.isOpen) {
    return (
      <AntiCheatFloatingButton
        vlScore={p.vlScore}
        logsCount={p.logs.length}
        belowTopHud={belowTopHud}
        onOpen={() => p.setIsOpen(true)}
      />
    );
  }

  return (
    <div
      id="anticheat-hub-backdrop"
      onClick={() => p.setIsOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-2 sm:p-4"
    >
      <div
        id="anticheat-test-panel"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-neutral-950/95 border border-neutral-700/80 rounded-xl shadow-2xl p-3 sm:p-4 text-neutral-200 text-xs font-sans backdrop-blur-md max-h-[92dvh] sm:max-h-[88vh] flex flex-col"
      >
        <AntiCheatPanelHeader vlScore={p.vlScore} onClose={() => p.setIsOpen(false)} />

        <AntiCheatPanelTabs
          activeTab={p.activeTab}
          logsCount={p.logs.length}
          onSelectTab={p.setActiveTab}
        />

        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          <AntiCheatTabContent
            panel={p}
            onSimulateBanModal={onSimulateBanModal}
            onOpenRejectionLogs={onOpenRejectionLogs}
          />
        </div>
      </div>
    </div>
  );
}
