import { ServerPlayerData, CheckResult } from './types';
import { isSolidBlockOnServer } from './serverWorldBlocks';
import { checkPlacementReach, deductServerBlockInventory } from './serverPlacementReach';
import { hasFaceSupport, hasAnyNeighbor, isAimingAtPlacement } from './serverPlacementAim';

export { isSolidBlockOnServer };

export interface BlockPlacePayload {
  x: number;
  y: number;
  z: number;
  type: number;
  isVisual?: boolean;
  faceNormal?: { x: number; y: number; z: number };
  cameraDir?: { x: number; y: number; z: number };
  cameraPos?: { x: number; y: number; z: number };
}

export class PlacementDetector {
  private static readonly MAX_PLACE_REACH = 6.8;
  private static readonly MAX_PLACES_PER_SEC = 14;

  public static checkPlacement(
    player: ServerPlayerData,
    block: BlockPlacePayload,
    now: number = Date.now(),
    roomBlocks?: Array<{ x: number; y: number; z: number }>,
    matchPlayers?: Array<{ id: string; data: ServerPlayerData }>
  ): CheckResult {
    if (block.isVisual) {
      return {
        allowed: false,
        violation: {
          category: 'PLACEMENT',
          rule: 'Ghost Block / Unverified Item',
          weight: 4.5,
          details: `Attempted placement of unverified visual/fake block at (${block.x}, ${block.y}, ${block.z})`,
          timestamp: now,
          file: 'server/anticheat/placementDetector.ts',
          error: 'ERR_GHOST_BLOCK_UNVERIFIED',
          cause: 'Bloco marcado como isVisual ou não verificado pela loja do servidor.',
        },
      };
    }

    const isWool = block.type === 6 || block.type === 7 || block.type === 8;
    const woolCount = isWool && player.blockInventory
      ? (player.blockInventory.get(6) || 0) + (player.blockInventory.get(7) || 0) + (player.blockInventory.get(8) || 0)
      : 0;
    const blockCount = isWool ? woolCount : (player.blockInventory ? player.blockInventory.get(block.type) || 0 : 0);
    if (blockCount <= 0) {
      return {
        allowed: false,
        violation: {
          category: 'PLACEMENT',
          rule: 'Unauthorized Block / Inventory Spoofing',
          weight: 4.5,
          details: `Player attempted to place block type ${block.type} without server inventory balance`,
          timestamp: now,
          file: 'server/anticheat/placementDetector.ts',
          error: 'ERR_INVENTORY_SPOOF',
          cause: `Saldo de inventário no servidor do bloco tipo ${block.type} é ${blockCount} (saldo zerado após morte ou compra não sincronizada).`,
        },
      };
    }

    const reachResult = checkPlacementReach(player, block, now, this.MAX_PLACE_REACH);
    if (reachResult) return reachResult;

    if (now - player.lastPlaceResetTime > 1000) {
      player.placeCountWindow = 0;
      player.lastPlaceResetTime = now;
    }
    player.placeCountWindow += 1;

    if (player.placeCountWindow > this.MAX_PLACES_PER_SEC) {
      return {
        allowed: false,
        violation: {
          category: 'PLACEMENT',
          rule: 'FastPlace / Nuker Burst',
          weight: 3.0,
          details: `Placed ${player.placeCountWindow} blocks in 1 second window`,
          timestamp: now,
          file: 'server/anticheat/placementDetector.ts',
          error: 'ERR_FAST_PLACE',
          cause: `Taxa de colocação de blocos (${player.placeCountWindow}/s) excedeu o limite máximo de ${this.MAX_PLACES_PER_SEC}/s.`,
        },
      };
    }

    // Alvo já ocupado: rejeita sem punir
    if (isSolidBlockOnServer(block.x, block.y, block.z, roomBlocks)) return { allowed: false };

    // Impede autoritariamente colocar bloco dentro de outro jogador ou dentro do próprio tronco/cabeça
    const bMinX = block.x - 0.49;
    const bMaxX = block.x + 0.49;
    const bMinY = block.y - 0.49;
    const bMaxY = block.y + 0.49;
    const bMinZ = block.z - 0.49;
    const bMaxZ = block.z + 0.49;

    const candidates: Array<{ id: string; data: ServerPlayerData }> = matchPlayers ? [...matchPlayers] : [];
    if (!candidates.some(c => c.id === player.id)) {
      candidates.push({ id: player.id, data: player });
    }

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const p = candidate.data;
      if (!p || p.awaitingRespawn || !p.lastPos) continue;

      const isSelf = candidate.id === player.id;
      const radius = isSelf ? 0.25 : 0.28;
      // Para o próprio jogador, preserva tower-up legítimo sob os pés durante subida/ápice do pulo (nunca parado no chão); para outros jogadores, bloqueia corpo inteiro
      const dy = p.lastDY ?? 0;
      const isJumpTowering = isSelf && ((p.airTicks ?? 0) > 0 || dy > 0.02) && dy >= -0.35;
      const estFeetY = isJumpTowering
        ? Math.min(p.lastPos.y + 0.42, p.lastPos.y + Math.max(0, dy))
        : p.lastPos.y;
      const minBodyY = isSelf
        ? (isJumpTowering ? estFeetY + 0.55 : p.lastPos.y + 0.12)
        : p.lastPos.y + 0.02;
      const maxBodyY = p.lastPos.y + 1.70;

      const overlaps =
        p.lastPos.x + radius > bMinX &&
        p.lastPos.x - radius < bMaxX &&
        p.lastPos.z + radius > bMinZ &&
        p.lastPos.z - radius < bMaxZ &&
        maxBodyY > bMinY &&
        minBodyY < bMaxY;

      if (overlaps) {
        return {
          allowed: false,
          rejectReason: {
            rule: isSelf ? 'Blocked by Self Hitbox' : 'Blocked by Player Hitbox',
            reason: isSelf
              ? 'Não é possível colocar bloco dentro do próprio corpo.'
              : 'Não é possível colocar bloco dentro de outro jogador.',
            file: 'server/anticheat/placementDetector.ts',
            error: isSelf ? 'ERR_BLOCK_OCCUPIED_BY_SELF' : 'ERR_BLOCK_OCCUPIED_BY_PLAYER',
            cause: isSelf
              ? 'O servidor bloqueou a colocação de bloco sobrepondo o corpo do jogador.'
              : 'O servidor bloqueou a colocação de bloco dentro da hitbox de outro jogador na partida.',
          },
        };
      }
    }

    // O bloco precisa encostar numa FACE de um bloco sólido; só diagonal é rejeitada sem punir (evita efeito dominó)
    if (!hasFaceSupport(block, roomBlocks)) {
      if (hasAnyNeighbor(block, roomBlocks)) return { allowed: false };
      return {
        allowed: false,
        violation: {
          category: 'PLACEMENT',
          rule: 'Air Place / Ghost Block Scaffold',
          weight: 1.0,
          details: `Tentativa de colocar bloco no ar ou sobre bloco falso em (${block.x}, ${block.y}, ${block.z}) sem bloco adjacente no servidor`,
          timestamp: now,
          file: 'server/anticheat/placementDetector.ts',
          error: 'ERR_SCAFFOLD_AIR_PLACE',
          cause: 'O bloco está sendo colocado no ar ou sobre uma superfície não existente no servidor.',
        },
      };
    }

    // Mira conferida pela rotação (yaw/pitch) que o servidor conhece, nunca pelo que vem no pacote do bloco
    if (player.lastPitch !== undefined && player.lastPos && !isAimingAtPlacement(player, block, roomBlocks)) {
      return {
        allowed: false,
        violation: {
          category: 'PLACEMENT',
          rule: 'Scaffold / No-Look Placement',
          weight: 1.0,
          details: `Colocou bloco em (${block.x}, ${block.y}, ${block.z}) sem estar mirando nele`,
          timestamp: now,
          file: 'server/anticheat/placementDetector.ts',
          error: 'ERR_SERVER_SCAFFOLD_NOLOOK',
          cause: 'A mira conhecida pelo servidor não aponta para o local do bloco colocado.',
        },
      };
    }

    deductServerBlockInventory(player, block.type, isWool, blockCount);
    player.lastPlaceTime = now;
    return { allowed: true };
  }
}
