import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ClientSocket, matches, send, broadcastMatch } from './matchmaking';
import { PredictionAntiCheat } from './anticheat/predictionAntiCheat';
import { handleServerViolation } from './anticheat/serverViolationHandler';
import { hasFaceSupport } from './anticheat/serverPlacementAim';
import { getArenaBarriers, isSolidBlockOnServer } from './anticheat/serverWorldBlocks';
import { canPlaceBlocksOnMap, getMapSpec, hasShopsOnMap } from '../src/shared/arenaMaps';
import { recordReplayEvent } from './replayRecorder';
import { resolveAuthoritativePlayerDeath } from './matchDeathHelper';
import { isRoomLocked } from './wsSessionHandler';

export function handlePlayerRespawn(ws: ClientSocket, antiCheat: ServerAntiCheatEngine) {
  if (isRoomLocked(ws)) return;
  const roomId = ws.room || `room_${ws.id}`;
  const respawnData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  let spawnPos = { x: 0, y: 1, z: 8 };
  if (ws.initializedRoom) {
    const deadElapsed = respawnData?.deathTime ? (Date.now() - respawnData.deathTime) : 0;
    if (!respawnData || !respawnData.awaitingRespawn || !respawnData.canRespawnOnDeath) return;
    if (deadElapsed < 2550) {
      const setback = respawnData.lastPos;
      if (setback) send(ws, 'player:teleport', { pos: setback });
      handleServerViolation(ws, respawnData, {
        category: 'TELEPORT',
        rule: 'Respawn Timer Bypass / Early Respawn',
        weight: 6.0,
        details: `Tentativa de respawn antecipado (${deadElapsed}ms / mínimo 2550ms).`,
        timestamp: Date.now(),
        file: 'server/wsActionHandler.ts',
        error: 'ERR_EARLY_RESPAWN_BYPASS',
        cause: 'Cliente tentou renascer antes do tempo obrigatório de 3 segundos.',
      }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
      return;
    }
    const roomMatch = matches.get(roomId);
    const mapSpec = getMapSpec(roomMatch?.mapId);
    spawnPos = ws.team === 'blue' ? { ...mapSpec.blueSpawn } : { ...mapSpec.redSpawn };
    respawnData.awaitingRespawn = false;
    respawnData.canRespawnOnDeath = false;
    respawnData.deathTime = undefined;
    respawnData.spawnAnchor = { ...spawnPos };
    respawnData.spawnProtectionUntil = Date.now() + 500;
    respawnData.teleportBypassUntil = Date.now() + 650;
  }
  if (ws.id) {
    antiCheat.resetPlayerRespawnState(ws.id, spawnPos);
    PredictionAntiCheat.handleRespawn(ws.id, spawnPos);
  }
  if (ws.initializedRoom) {
    send(ws, 'player:shield', { active: true, durationMs: 500 });
    if (ws.team === 'red' || ws.team === 'blue') {
      recordReplayEvent(roomId, { type: 'respawn', team: ws.team, pos: { ...spawnPos } });
    }
  }
  broadcastMatch(roomId, 'player:respawned', { id: ws.id, team: ws.team, pos: spawnPos, shieldDurationMs: 500 }, ws);
}

export function handlePlayerSwing(ws: ClientSocket, antiCheat: ServerAntiCheatEngine) {
  if (isRoomLocked(ws)) return;
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (ws.initializedRoom && !pData?.awaitingRespawn) {
    const roomId = ws.room || `room_${ws.id}`;
    if (ws.team === 'red' || ws.team === 'blue') {
      recordReplayEvent(roomId, { type: 'swing', team: ws.team });
    }
    broadcastMatch(roomId, 'player:swung', { id: ws.id, team: ws.team }, ws);
  }
}

export function handlePearlThrow(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  if (isRoomLocked(ws)) return;
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (pData?.awaitingRespawn) {
    handleServerViolation(ws, pData, {
      category: 'TELEPORT',
      rule: 'Action While Dead / Pearl Bypass',
      weight: 5.0,
      details: 'Tentativa de arremessar Ender Pearl durante o tempo de morte.',
      timestamp: Date.now(),
      file: 'server/wsActionHandler.ts',
      error: 'ERR_DEAD_PEARL_THROW',
      cause: 'Ações de jogo são bloqueadas durante a tela de morte de 3 segundos.',
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return;
  }
  if (pData && (pData.enderPearls || 0) <= 0) {
    handleServerViolation(ws, pData, {
      category: 'TELEPORT',
      rule: 'Unauthorized Ender Pearl / Inventory Spoofing',
      weight: 4.5,
      details: 'Tentativa de arremessar Ender Pearl sem saldo comprado no servidor.',
      timestamp: Date.now(),
      file: 'server/wsActionHandler.ts',
      error: 'ERR_PEARL_INVENTORY_SPOOF',
      cause: 'Jogador não possui Ender Pearl registrada no inventário do servidor.',
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return;
  }
  if (pData && msg.origin && typeof msg.origin.x === 'number' && typeof msg.origin.y === 'number' && typeof msg.origin.z === 'number') {
    const distFromPlayer = Math.hypot(msg.origin.x - pData.lastPos.x, msg.origin.z - pData.lastPos.z);
    if (distFromPlayer <= 4.0) {
      pData.enderPearls = Math.max(0, (pData.enderPearls || 0) - 1);
      pData.activePearl = {
        origin: { ...msg.origin },
        throwTime: Date.now(),
        dir: msg.dir || { x: 0, y: 0, z: 0 }
      };
    }
  }
}

export function handlePearlLand(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  if (isRoomLocked(ws)) return;
  const roomId = ws.room || `room_${ws.id}`;
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (pData?.awaitingRespawn) {
    const setback = pData.lastPos;
    if (setback) send(ws, 'player:teleport', { pos: setback });
    handleServerViolation(ws, pData, {
      category: 'TELEPORT',
      rule: 'Action While Dead / Pearl Teleport Bypass',
      weight: 6.0,
      details: 'Tentativa de teleporte com Ender Pearl durante o tempo de morte.',
      timestamp: Date.now(),
      file: 'server/wsActionHandler.ts',
      error: 'ERR_DEAD_PEARL_LAND',
      cause: 'Teleportes são bloqueados enquanto o jogador aguarda o respawn.',
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return;
  }
  const targetPos = msg.pos;
  const now = Date.now();

  if (!pData || !pData.activePearl || !targetPos || typeof targetPos.x !== 'number' || typeof targetPos.y !== 'number' || typeof targetPos.z !== 'number') {
    const setback = pData?.lastLegitGroundedPos || pData?.lastPos;
    if (setback) send(ws, 'player:teleport', { pos: setback });
    if (pData) {
      handleServerViolation(ws, pData, {
        category: 'TELEPORT',
        rule: 'Ender Pearl Spoof / Unregistered Throw',
        weight: 5.0,
        details: 'Tentativa de aterrissagem de Ender Pearl sem registro prévio de arremesso no servidor.',
        timestamp: now,
        file: 'server/wsActionHandler.ts',
        error: 'ERR_UNREGISTERED_PEARL',
        cause: 'Cliente enviou pouso de pérola sem arremesso correspondente registrado pelo servidor.'
      }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    }
    return;
  }

  const pearl = pData.activePearl;
  const flightTime = (now - pearl.throwTime) / 1000;
  const dist = Math.hypot(targetPos.x - pearl.origin.x, targetPos.z - pearl.origin.z);
  const minFlightTime = Math.max(0.08, (dist / 32.0) - 0.25);

  if (dist > 52.0 || flightTime < minFlightTime || targetPos.y < -15.0) {
    pData.activePearl = undefined;
    const setback = pData.lastLegitGroundedPos || pData.lastPos;
    if (setback) send(ws, 'player:teleport', { pos: setback });
    handleServerViolation(ws, pData, {
      category: 'TELEPORT',
      rule: 'Ender Pearl Trajectory / Distance Spoof',
      weight: 5.0,
      details: `Teleporte de pérola impossível: dist=${dist.toFixed(1)}m em ${flightTime.toFixed(2)}s (mínimo=${minFlightTime.toFixed(2)}s, maxDist=52m)`,
      timestamp: now,
      file: 'server/wsActionHandler.ts',
      error: 'ERR_PEARL_TRAJECTORY_SPOOF',
      cause: 'Tempo de voo ou alcance do teleporte divergiram da física balística oficial do servidor.'
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
  } else {
    pData.activePearl = undefined;
    pData.teleportBypassUntil = now + 600;
    pData.lastPos = { ...targetPos };
    pData.lastPosTime = now;
    pData.lastLegitGroundedPos = { ...targetPos };
    pData.lastGroundY = targetPos.y;
    pData.airTicks = 0;
    pData.posHistory = [{ pos: { ...targetPos }, timestamp: now }];
    if (ws.id) PredictionAntiCheat.handleRespawn(ws.id, targetPos);
    if (ws.team === 'red' || ws.team === 'blue') {
      recordReplayEvent(roomId, { type: 'teleport', team: ws.team, pos: { ...targetPos } });
    }
    broadcastMatch(roomId, 'player:teleported', { id: ws.id, team: ws.team, pos: targetPos }, ws);
  }
}

export function handleDirectTeleport(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  const setback = pData?.lastLegitGroundedPos || pData?.lastPos;
  if (setback) send(ws, 'player:teleport', { pos: setback });
  if (pData) {
    handleServerViolation(ws, pData, {
      category: 'TELEPORT',
      rule: 'Direct Teleport Spoof / Bypass Attempt',
      weight: 6.0,
      details: `Tentativa de teleporte direto desautorizado (X=${msg.pos?.x?.toFixed(1)}, Y=${msg.pos?.y?.toFixed(1)}, Z=${msg.pos?.z?.toFixed(1)})`,
      timestamp: Date.now(),
      file: 'server/wsActionHandler.ts',
      error: 'ERR_DIRECT_TELEPORT_SPOOF',
      cause: 'Tentativa de forçar teleporte livre sem validação física de Ender Pearl no servidor.'
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
  }
}

export function handlePlayerHeal(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  if (isRoomLocked(ws)) return;
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (!pData || pData.awaitingRespawn) return;
  if (msg.itemId === 'golden_apple') {
    if ((pData.goldenApples || 0) <= 0) {
      handleServerViolation(ws, pData, {
        category: 'PLACEMENT',
        rule: 'Unauthorized Heal / Golden Apple Spoof',
        weight: 4.5,
        details: 'Tentativa de usar Maçã Dourada sem saldo comprado no servidor.',
        timestamp: Date.now(),
        file: 'server/wsActionHandler.ts',
        error: 'ERR_HEAL_INVENTORY_SPOOF',
        cause: 'Jogador não possui Maçã Dourada registrada no inventário do servidor.',
      }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
      return;
    }
    pData.goldenApples = Math.max(0, (pData.goldenApples || 0) - 1);
    pData.health = Math.min(20, (pData.health ?? 20) + 8);
  }
}

export function handleShopBuy(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  if (isRoomLocked(ws)) return;
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (pData?.awaitingRespawn) {
    send(ws, 'shop:rejected', {
      itemId: msg.purchase?.itemId,
      rule: 'Action While Dead',
      reason: 'Compras são bloqueadas enquanto o jogador aguarda o respawn.',
      error: 'ERR_DEAD_SHOP_BUY',
    });
    handleServerViolation(ws, pData, {
      category: 'PLACEMENT',
      rule: 'Action While Dead / Shop Bypass',
      weight: 4.5,
      details: 'Tentativa de comprar item na loja durante o tempo de morte.',
      timestamp: Date.now(),
      file: 'server/wsActionHandler.ts',
      error: 'ERR_DEAD_SHOP_BUY',
      cause: 'Compras são bloqueadas enquanto o jogador aguarda o respawn.',
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return;
  }
  if (msg.purchase) {
    const activeMatch = ws.room ? matches.get(ws.room) : undefined;
    if (!hasShopsOnMap(activeMatch?.mapId)) {
      send(ws, 'shop:rejected', {
        itemId: msg.purchase.itemId,
        rule: 'Shop Disabled on Map',
        reason: 'A loja está desativada na Arena Plana.',
        error: 'ERR_SHOP_DISABLED_ON_MAP',
        cause: 'Na Arena Plana ambos os jogadores já iniciam equipados sem loja.',
      });
      return;
    }
    const check = antiCheat.processShopBuy(ws, msg.purchase, activeMatch?.mapId);
    if (!check.allowed) {
      send(ws, 'shop:rejected', {
        itemId: msg.purchase.itemId,
        rule: check.violation?.rule || 'Shop Rejected',
        reason: check.violation?.details || 'Compra rejeitada pelo servidor.',
        error: check.violation?.error || 'ERR_SHOP_REJECTED',
        cause: check.violation?.cause || check.violation?.details,
      });
    } else {
      send(ws, 'shop:confirmed', { itemId: msg.purchase.itemId });
    }
  }
}

export function handleBotBlockAction(ws: ClientSocket, msg: any) {
  const roomId = ws.room || `room_${ws.id}`;
  const match = matches.get(roomId);
  if (match && !canPlaceBlocksOnMap(match.mapId)) return;
  if (msg.type === 'bot:block_place') {
    if (match && match.isPractice && match.players.length === 1 && msg.block) {
      const bx = Math.round(msg.block.x);
      const by = Math.round(msg.block.y);
      const bz = Math.round(msg.block.z);
      const { barrierZ, barrierX } = getArenaBarriers(match.mapId);
      const maxAbsX = barrierX !== null ? barrierX - 1 : 22;
      if (
        Number.isFinite(bx) && Number.isFinite(by) && Number.isFinite(bz) &&
        msg.block.type === 7 &&
        Math.abs(bx) <= maxAbsX && by >= 1 && by <= 35 && Math.abs(bz) <= barrierZ - 1 &&
        !isSolidBlockOnServer(bx, by, bz, match.blocks, match.mapId) &&
        hasFaceSupport({ x: bx, y: by, z: bz }, match.blocks)
      ) {
        match.blocks.push({ x: bx, y: by, z: bz, type: 7 });
      }
    }
  } else if (msg.type === 'bot:block_break') {
    if (match && match.isPractice && match.players.length === 1 && msg.pos) {
      const bx = Math.round(msg.pos.x);
      const by = Math.round(msg.pos.y);
      const bz = Math.round(msg.pos.z);
      match.blocks = match.blocks.filter(b => !(b.x === bx && b.y === by && b.z === bz));
    }
  }
}

export function handlePlayerDeath(ws: ClientSocket, antiCheat: ServerAntiCheatEngine) {
  if (isRoomLocked(ws)) return;
  const deathData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (!ws.initializedRoom || !deathData || deathData.awaitingRespawn || !ws.id) return;
  const roomId = ws.room || `room_${ws.id}`;
  const room = matches.get(roomId);
  if (room && (ws.team === 'red' || ws.team === 'blue')) {
    resolveAuthoritativePlayerDeath({
      roomId,
      match: room,
      victimId: ws.id,
      victimTeam: ws.team,
      victimData: deathData,
      victimWs: ws,
      antiCheat,
      excludeVictimBroadcast: true,
    });
  } else {
    if (ws.id) antiCheat.resetPlayerDeathState(ws.id);
    deathData.awaitingRespawn = true;
    deathData.canRespawnOnDeath = true;
    deathData.deathTime = Date.now();
    deathData.spawnProtectionUntil = 0;
    broadcastMatch(roomId, 'player:died', { id: ws.id, team: ws.team }, ws);
  }
}
