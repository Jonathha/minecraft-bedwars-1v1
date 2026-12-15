import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { NetworkClient } from './networkClient';
import { GameEngine } from '../gameEngine';
import { rejectionLogStore } from '../anticheat/rejectionLogStore';
import { getBedCellsForTeam } from '../../shared/arenaMaps';

export function createEngineNetwork(engine: GameEngine): NetworkClient {
  return new NetworkClient({
    onMatchFound: (rId, team, opp, mapId, mode) => engine.startMatch(rId, team, opp, mapId, mode),
    onOpponentMove: (pos, rot, occluded, extra) => {
      if (engine.state !== 'match' || !engine.opponentMesh || !engine.opponentAlive) return;
      if (pos) {
        const refPos = engine.opponentTargetPos || engine.opponentMesh.position;
        const dx = pos.x - refPos.x;
        const dy = pos.y - refPos.y;
        const dz = pos.z - refPos.z;
        const moved = (dx * dx + dz * dz) > 0.0004;
        const targetYaw = (typeof rot === 'number' ? rot : 0) + Math.PI;
        const shouldSnap =
          !engine.opponentTargetPos ||
          engine.opponentMesh.position.y < -100 ||
          (dx * dx + dy * dy + dz * dz) > 16;

        if (!engine.opponentTargetPos) {
          engine.opponentTargetPos = new THREE.Vector3(pos.x, pos.y, pos.z);
        } else {
          engine.opponentTargetPos.set(pos.x, pos.y, pos.z);
        }
        engine.opponentTargetYaw = targetYaw;

        if (shouldSnap) {
          engine.opponentMesh.position.set(pos.x, pos.y, pos.z);
          engine.opponentMesh.rotation.y = targetYaw;
        }
        if (moved) engine.opponentLastMovedAt = performance.now();
      }
      if (extra) {
        if (extra.sneaking !== undefined) engine.opponentSneaking = extra.sneaking;
        if (extra.pitch !== undefined) engine.opponentPitch = extra.pitch;
        if (extra.heldItem !== undefined) {
          const oppTeam = engine.match.matchInfo.myTeam === 'red' ? 'blue' : 'red';
          engine.opponentMesh.setHeldItem?.(extra.heldItem, oppTeam);
        }
        if (extra.armorTier !== undefined) {
          engine.opponentMesh.setArmorTier?.(extra.armorTier);
        }
      }
      if (occluded !== undefined) {
        engine.opponentMesh.visible = !occluded;
        if (occluded) {
          engine.opponentTargetPos = null;
          engine.opponentMesh.position.set(0, -9999, 0);
        }
      }
    },
    onOpponentSwing: () => {
      if (engine.state === 'match' && engine.opponentAlive) {
        engine.opponentSwingTimer = 0.26;
      }
    },
    onOpponentDied: (team) => {
      if (team && team === engine.match.matchInfo.myTeam) {
        engine.match.handlePlayerDeath();
        return;
      }
      engine.match.stats.kills += 1;
      engine.opponentAlive = false;
      engine.opponentHurtTimer = 0;
      engine.opponentSwingTimer = 0;
      engine.opponentShieldUntil = 0;
      engine.opponentTargetPos = null;
      if (engine.opponentMesh) {
        engine.opponentMesh.visible = false;
        engine.opponentMesh.position.set(0, -9999, 0);
      }
      const oppTeam = engine.match.matchInfo.myTeam === 'red' ? 'blue' : 'red';
      const oppBedAlive = oppTeam === 'red' ? engine.match.matchInfo.redBed : engine.match.matchInfo.blueBed;
      if (!oppBedAlive && engine.state === 'match') {
        engine.match.stats.finalKill = true;
        engine.match.handleOpponentWin('final_kill');
      }
    },
    onOpponentRespawned: (pos, shieldDurationMs) => {
      engine.opponentAlive = true;
      engine.opponentHurtTimer = 0;
      engine.opponentSwingTimer = 0;
      engine.opponentShieldUntil = performance.now() + (shieldDurationMs ?? 500);
      engine.opponentTargetPos = new THREE.Vector3(pos.x, pos.y, pos.z);
      if (engine.opponentMesh) {
        engine.opponentMesh.position.set(pos.x, pos.y, pos.z);
        engine.opponentMesh.visible = true;
      }
    },
    onPlayerShield: (durationMs) => {
      engine.match.activateSpawnShield(durationMs);
      engine.onSyncUI?.();
    },
    onPlayerEdgeState: (data) => {
      engine.player?.applyServerEdgeState(data.active, data.broken, data.reason);
    },
    onPlayerTeleport: (pos) => {
      if (engine.state !== 'match' || engine.match.isRespawning) return;
      if (engine.player) {
        const vec = new THREE.Vector3(pos.x, pos.y, pos.z);
        engine.player.teleport(vec, engine.player.yaw, engine.player.pitch);
        engine.interaction?.stopPlace();
        engine.antiCheat.notifyTeleport(vec);
      }
    },
    onBlockPlaced: (b) => {
      if (engine.state === 'match') engine.world.setBlock(b.x, b.y, b.z, b.type);
    },
    onBlockConfirmed: (b) => {
      engine.interaction?.confirmPlacement(b.x, b.y, b.z);
    },
    onBlockRejected: (data) => {
      const p = data.pos;
      const rejectedEntry = engine.interaction?.rejectPlacement(p.x, p.y, p.z) ?? null;
      const blockType = rejectedEntry?.packet?.type ?? engine.world.getBlock(p.x, p.y, p.z);
      engine.world.removeBlock(p.x, p.y, p.z);

      // Refund rejected block item only when actively alive in match and matching a real pending non-visual, non-spoofed placement
      if (
        engine.state === 'match' &&
        !engine.match.isRespawning &&
        blockType > 0 &&
        rejectedEntry &&
        !rejectedEntry.packet?.isVisual &&
        data.error !== 'ERR_INVENTORY_SPOOF'
      ) {
        const existingItem = engine.hotbar.find(h => h && h.type === 'block' && h.blockType === blockType);
        if (existingItem) {
          existingItem.count++;
        } else {
          const emptySlotIdx = engine.hotbar.findIndex(h => !h || h.count <= 0);
          const blockMeta: Record<number, { id: string; name: string }> = {
            6: { id: 'wool', name: 'Lã Vermelha' },
            7: { id: 'wool', name: 'Lã Azul' },
            8: { id: 'wool', name: 'Lã Branca' },
            4: { id: 'wood', name: 'Madeira' },
            3: { id: 'endstone', name: 'Pedra do Fim' },
            12: { id: 'obsidian', name: 'Obsidiana' },
          };
          const meta = blockMeta[blockType] || { id: 'block', name: 'Bloco' };
          const newBlockItem = {
            id: meta.id,
            name: meta.name,
            type: 'block' as const,
            blockType: blockType,
            count: 1
          };
          if (emptySlotIdx !== -1) {
            engine.hotbar[emptySlotIdx] = newBlockItem;
          } else {
            engine.hotbar.push(newBlockItem);
          }
        }
        engine.onSyncUI?.();
      }

      if (engine.player) {
        const distY = engine.player.position.y - p.y;
        const distX = Math.abs(engine.player.position.x - p.x);
        const distZ = Math.abs(engine.player.position.z - p.z);
        if (distY > 0 && distY < 2.0 && distX < 1.0 && distZ < 1.0) {
          engine.player.isGrounded = false;
        }
      }

      rejectionLogStore.addLog({
        origin: 'server',
        rule: data.rule || 'Server Block Rejected',
        reason: data.reason || 'Colocação rejeitada pelo Anti-Cheat do Servidor',
        file: data.file || (data.details?.file as string) || (data.rule?.includes('Inventory') ? 'server/anticheat/placementDetector.ts' : data.rule?.includes('Air Place') ? 'server/anticheat/placementDetector.ts & serverWorldBlocks.ts' : 'server/anticheat/placementDetector.ts'),
        error: data.error || (data.details?.error as string) || (data.rule?.includes('Inventory') ? 'ERR_INVENTORY_SPOOF' : data.rule?.includes('Air Place') ? 'ERR_AIR_PLACE' : 'ERR_SERVER_REJECT'),
        cause: data.cause || (data.details?.cause as string) || data.reason || 'O servidor invalidou esta colocação de bloco durante a validação autoritativa.',
        blockPos: { x: p.x, y: p.y, z: p.z },
        playerPos: engine.player ? {
          x: Number(engine.player.position.x.toFixed(2)),
          y: Number(engine.player.position.y.toFixed(2)),
          z: Number(engine.player.position.z.toFixed(2)),
        } : undefined,
        condition: data.reason || (data.details ? JSON.stringify(data.details) : undefined),
        details: data.details,
      });
    },
    onConnectionChange: (connected) => {
      if (!connected) {
        engine.interaction?.clearPendingPlacements();
        engine.pendingShopSnapshots = [];
      }
    },
    onBlockBroken: (p) => {
      if (engine.state === 'match') engine.world.removeBlock(p.x, p.y, p.z);
    },
    onBlockBreakRejected: (data) => {
      if (engine.state === 'match' && data.blockType > 0) {
        engine.world.setBlock(data.pos.x, data.pos.y, data.pos.z, data.blockType, true);
      }
      rejectionLogStore.addLog({
        origin: 'server',
        rule: data.rule || 'Block Break Rejected',
        reason: data.reason || 'Quebra de bloco rejeitada pelo Anti-Cheat do Servidor',
        file: 'server/anticheat/serverBlockInteractionValidator.ts',
        error: data.error || 'ERR_SERVER_BREAK_REJECT',
        cause: data.cause || data.reason || 'O servidor rejeitou a quebra deste bloco.',
        blockPos: { x: data.pos.x, y: data.pos.y, z: data.pos.z },
        playerPos: engine.player ? {
          x: Number(engine.player.position.x.toFixed(2)),
          y: Number(engine.player.position.y.toFixed(2)),
          z: Number(engine.player.position.z.toFixed(2)),
        } : undefined,
      });
    },
    onBedBroken: (team, by) => {
      if (engine.state !== 'match') return;
      engine.match.handleBedDestroyed(team, by);
      const cells = getBedCellsForTeam(engine.match.matchInfo.mapId, team);
      for (const c of cells) {
        engine.world.removeBlock(c.x, c.y, c.z);
      }
    },
    onBedBreakRejected: (data) => {
      const mapId = engine.match.matchInfo.mapId;
      if (engine.state === 'match') {
        engine.match.matchInfo.redBed = data.redBed;
        engine.match.matchInfo.blueBed = data.blueBed;
        if (data.redBed) {
          for (const c of getBedCellsForTeam(mapId, 'red')) {
            engine.world.setBlock(c.x, c.y, c.z, BlockType.BED_RED);
          }
        }
        if (data.blueBed) {
          for (const c of getBedCellsForTeam(mapId, 'blue')) {
            engine.world.setBlock(c.x, c.y, c.z, BlockType.BED_BLUE);
          }
        }
        engine.onSyncUI?.();
      }
      const fallbackCell = getBedCellsForTeam(mapId, data.team || 'red')[0];
      rejectionLogStore.addLog({
        origin: 'server',
        rule: data.rule || 'Bed Break Rejected',
        reason: data.reason || 'Quebra de cama rejeitada pelo Anti-Cheat do Servidor',
        file: 'server/anticheat/serverBlockInteractionValidator.ts',
        error: data.error || 'ERR_SERVER_BED_BREAK_REJECT',
        cause: data.cause || data.reason || 'O servidor rejeitou a destruição da cama.',
        blockPos: { x: fallbackCell.x, y: fallbackCell.y, z: fallbackCell.z },
        playerPos: engine.player ? {
          x: Number(engine.player.position.x.toFixed(2)),
          y: Number(engine.player.position.y.toFixed(2)),
          z: Number(engine.player.position.z.toFixed(2)),
        } : undefined,
      });
    },
    onShopConfirmed: (itemId) => {
      engine.confirmShopPurchase(itemId);
    },
    onShopRejected: (data) => {
      engine.rejectShopPurchase(data.itemId);
      rejectionLogStore.addLog({
        origin: 'server',
        rule: data.rule || 'Shop Rejected',
        reason: data.reason || 'Compra rejeitada pelo servidor.',
        file: 'server/anticheat/serverShopValidator.ts',
        error: data.error || 'ERR_SHOP_REJECTED',
        cause: data.cause || data.reason || 'O servidor rejeitou a compra na loja.',
        blockPos: engine.player ? {
          x: Math.floor(engine.player.position.x),
          y: Math.floor(engine.player.position.y),
          z: Math.floor(engine.player.position.z),
        } : { x: 0, y: 0, z: 0 },
        playerPos: engine.player ? {
          x: Number(engine.player.position.x.toFixed(2)),
          y: Number(engine.player.position.y.toFixed(2)),
          z: Number(engine.player.position.z.toFixed(2)),
        } : undefined,
      });
    },
    onCombatDamage: (targetTeam, dmg, dir) => {
      if (engine.state !== 'match') return;
      if (targetTeam === engine.match.matchInfo.myTeam) {
        engine.match.takeDamage(dmg, new THREE.Vector3(dir.x, dir.y, dir.z));
      } else {
        engine.opponentHurtTimer = 0.42;
        engine.match.recordDamageDealt(dmg);
      }
    },
    onOpponentLeft: () => {
      if (engine.state !== 'match') return;
      if (engine.opponentMesh) {
        engine.opponentMesh.visible = false;
        engine.opponentMesh.position.set(0, -9999, 0);
      }
      engine.match.handleOpponentWin('opponent_left');
    },
    onMatchEnded: (data) => {
      if (engine.state !== 'match') return;
      if (data.winnerTeam && data.winnerTeam === engine.match.matchInfo.myTeam) {
        engine.match.handleOpponentWin(data.reason || 'final_kill');
      } else {
        engine.match.clearRespawnTimer();
        engine.interaction.stopBreak();
        engine.interaction.stopPlace();
        engine.interaction.clearPendingPlacements();
        engine.player.clearInputs();
        engine.player.setFreeCam(false);
        engine.player.velocity.set(0, 0, 0);
        engine.blockHighlightMesh.visible = false;
        if (data.winnerTeam) {
          engine.match.matchInfo.winner = data.winnerTeam;
        }
        engine.state = 'ended';
        document.exitPointerLock?.();
        engine.onLocalMatchSummary?.({
          roomId: engine.match.matchInfo.roomId,
          won: false,
          reason: data.reason,
          stats: engine.match.getFinalStatsSnapshot(),
        });
        engine.onSyncUI?.();
      }
    },
    onMatchAborted: (data) => {
      if (engine.state !== 'match') return;
      if (data.winnerTeam && data.winnerTeam === engine.match.matchInfo.myTeam) {
        engine.match.handleOpponentWin(data.reason || 'opponent_left');
      } else if (data.winnerTeam) {
        engine.match.clearRespawnTimer();
        engine.interaction.stopBreak();
        engine.interaction.stopPlace();
        engine.interaction.clearPendingPlacements();
        engine.player.clearInputs();
        engine.player.setFreeCam(false);
        engine.player.velocity.set(0, 0, 0);
        engine.blockHighlightMesh.visible = false;
        engine.match.matchInfo.winner = data.winnerTeam;
        engine.state = 'ended';
        document.exitPointerLock?.();
        engine.onLocalMatchSummary?.({
          roomId: engine.match.matchInfo.roomId,
          won: false,
          reason: data.reason,
          stats: engine.match.getFinalStatsSnapshot(),
        });
        engine.onSyncUI?.();
      } else {
        engine.enterLobby();
      }
    },
    onAntiCheatFlag: (data) => {
      const pPos = data.playerPos || (engine.player ? {
        x: Number(engine.player.position.x.toFixed(2)),
        y: Number(engine.player.position.y.toFixed(2)),
        z: Number(engine.player.position.z.toFixed(2)),
      } : { x: 0, y: 0, z: 0 });

      rejectionLogStore.addLog({
        origin: 'server',
        rule: data.rule,
        reason: data.details,
        file: data.file || 'server/anticheat/flyDetector.ts',
        error: data.error || 'ERR_ILLEGAL_MOVEMENT',
        cause: data.cause || 'Movimento rejeitado pelas regras físicas autoritativas do servidor.',
        blockPos: { x: Math.floor(pPos.x), y: Math.floor(pPos.y - 1), z: Math.floor(pPos.z) },
        playerPos: pPos,
        blockSupport: data.blockSupport,
        ping: data.ping,
        fps: data.fps,
        rttInfo: data.rttInfo || (data.ping !== undefined ? `Latência Data Center (us-east1): ${data.ping}ms` : undefined),
        condition: `VL: ${data.vl.toFixed(1)} | ${data.details}`,
        details: {
          category: data.category,
          rule: data.rule,
          vl: data.vl,
          ping: data.ping,
          fps: data.fps,
          blockSupport: data.blockSupport,
          rttInfo: data.rttInfo
        }
      });

      engine.antiCheat.movementLogger.logViolation(
        `SERVER:${data.category || 'MOVEMENT'}`,
        data.details,
        data.vl,
        {
          origin: 'server',
          ping: data.ping,
          fps: data.fps,
          rttInfo: data.rttInfo,
          playerPos: pPos,
          blockSupport: data.blockSupport
        }
      );
    },
    onPingUpdate: (ping) => {
      // Available if needed for HUD
    }
  });
}
