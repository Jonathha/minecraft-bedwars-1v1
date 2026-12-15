import React from 'react';
import { AntiCheatControlsTabProps } from './antiCheatControlsProps';
import { AntiCheatRejectionsButton } from './AntiCheatRejectionsButton';
import { AntiCheatEspSection } from './AntiCheatEspSection';
import { AntiCheatAimbotSection } from './AntiCheatAimbotSection';
import { AntiCheatBotSection } from './AntiCheatBotSection';
import { AntiCheatMovementSection } from './AntiCheatMovementSection';
import { AntiCheatExploitsSection } from './AntiCheatExploitsSection';
import { AntiCheatControlsFooter } from './AntiCheatControlsFooter';

export function AntiCheatControlsTab(p: AntiCheatControlsTabProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
        <div className="space-y-2.5">
          <AntiCheatMovementSection
            flyEnabled={p.flyEnabled}
            freeCamEnabled={p.freeCamEnabled}
            speedEnabled={p.speedEnabled}
            speedValue={p.speedValue}
            onToggleFly={p.onToggleFly}
            onToggleFreeCam={p.onToggleFreeCam}
            onToggleSpeed={p.onToggleSpeed}
            onSpeedChange={p.onSpeedChange}
          />
          <AntiCheatExploitsSection
            onSpawnFakeGhostBlock={p.onSpawnFakeGhostBlock}
            onSpawnVisualWool={p.onSpawnVisualWool}
            onAutoTpBed={p.onAutoTpBed}
          />
          <AntiCheatRejectionsButton onOpenRejectionLogs={p.onOpenRejectionLogs} />
        </div>

        <div className="space-y-2.5">
          <AntiCheatEspSection
            espEnabled={p.espEnabled}
            antiEspEnabled={p.antiEspEnabled}
            fakeFovBypass={p.fakeFovBypass}
            occlusionStatus={p.occlusionStatus}
            opponentDistance={p.opponentDistance}
            onToggleEsp={p.onToggleEsp}
            onToggleAntiEsp={p.onToggleAntiEsp}
            onToggleFakeFovBypass={p.onToggleFakeFovBypass}
          />
          <div className="bg-neutral-900/90 rounded-lg p-2.5 border border-neutral-800">
            <AntiCheatAimbotSection
              aimbotEnabled={p.aimbotEnabled}
              aimbotFov={p.aimbotFov}
              onToggleAimbot={p.onToggleAimbot}
              onAimbotFovChange={p.onAimbotFovChange}
            />
          </div>
          <AntiCheatBotSection
            isBotActive={p.isBotActive}
            botMode={p.botMode}
            botAttack={p.botAttack}
            onEnterTestArena={p.onEnterTestArena}
            onSetBotMode={p.onSetBotMode}
            onTeleportBotBehindWall={p.onTeleportBotBehindWall}
            onTeleportBotNearPlayer={p.onTeleportBotNearPlayer}
            onTeleportBotToCenter={p.onTeleportBotToCenter}
            onToggleBotAttack={p.onToggleBotAttack}
          />
        </div>
      </div>

      <AntiCheatControlsFooter
        lastLog={p.lastLog}
        onSimulateBanModal={p.onSimulateBanModal}
        onResetVL={p.onResetVL}
      />
    </div>
  );
}
