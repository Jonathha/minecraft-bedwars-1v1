import { ServerPlayerData, Vector3D } from './types';
import { checkServerFootprint, findServerSupportTopY } from './groundCheck';

export interface FlyState {
  prevPos: Vector3D;
  dXZ: number;
  dY: number;
  prevDY: number;
  rawDelta: number;
  timeDelta: number;
  speed: number;
  isSneaking: boolean;
  isKnockbackActive: boolean;
  isBurstPacket: boolean;
  isLagSpike: boolean;
  isStandingOnServerBlock: boolean;
  isFalling: boolean;
}

export function updateFlyState(
  player: ServerPlayerData,
  newPos: Vector3D,
  now: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  keys?: { sneak?: boolean },
  isGroundedClient?: boolean
): FlyState | null {
  const prevPos = player.lastPos;
  if (!prevPos) return null;

  const dX = newPos.x - prevPos.x;
  const dY = newPos.y - prevPos.y;
  const dZ = newPos.z - prevPos.z;
  const dXZ = Math.hypot(dX, dZ);
  const rawDelta = (now - player.lastPosTime) / 1000;
  const timeDelta = Math.max(rawDelta, 0.045);
  const speed = dXZ / timeDelta;

  const isKnockbackActive = Boolean(player.knockbackUntil && now < player.knockbackUntil);
  const isBurstPacket = rawDelta < 0.035;
  const isLagSpike = rawDelta > 0.14;
  if (rawDelta > 0.12) {
    player.lastLagTime = now;
  }
  const isSneaking = Boolean(keys?.sneak);
  const hasEdgeFootprint = isSneaking || Boolean(player.edgeSafeActive);

  const hasRecentPlaced = Boolean(
    player.recentPlacedBlocks?.some(b => {
      if (now - b.timestamp > 450) return false;
      const dx = Math.abs(newPos.x - b.x);
      const dz = Math.abs(newPos.z - b.z);
      const dy = newPos.y - (b.y + 0.5);
      return dx < 0.78 && dz < 0.78 && dy >= -0.02 && dy <= 0.15;
    })
  );
  const isStandingOnServerBlock = checkServerFootprint(newPos.x, newPos.y, newPos.z, roomBlocks, hasEdgeFootprint) || hasRecentPlaced;
  const isFalling = dY < -0.05 && !isStandingOnServerBlock;

  // Servidor só considera solo legítimo se houver bloco real do servidor sob os pés
  if (isStandingOnServerBlock) {
    player.airTicks = 0;
    // Só atualiza o chão de referência quando os pés estão realmente no topo do bloco (não nos 0.75 acima dele),
    // senão a altura medida no pulo começa de um chão já elevado.
    const supportTopY = findServerSupportTopY(newPos.x, newPos.y, newPos.z, roomBlocks, 0.28);
    if (supportTopY === null || newPos.y - supportTopY <= 0.15) {
      player.lastGroundY = newPos.y;
      player.lastLegitGroundedPos = { ...newPos };
    }
    if (!player.lastSetbackTime || now - player.lastSetbackTime > 4000) {
      player.setbackStreak = 0;
    }
    player.hoverBuffer = Math.max(0, (player.hoverBuffer || 0) - 0.8);
    player.fallBoostBuffer = Math.max(0, (player.fallBoostBuffer || 0) - 0.8);
    player.highJumpBuffer = Math.max(0, (player.highJumpBuffer || 0) - 0.8);
  } else if (isKnockbackActive) {
    player.airTicks = 0;
    player.hoverBuffer = 0;
    player.fallBoostBuffer = 0;
    player.highJumpBuffer = 0;
  } else {
    // No ar, incrementa ticks no ar continuamente
    player.airTicks = (player.airTicks || 0) + 1;
  }
  const prevDY = player.lastDY ?? 0;
  player.lastDY = dY;

  return {
    prevPos,
    dXZ,
    dY,
    prevDY,
    rawDelta,
    timeDelta,
    speed,
    isSneaking,
    isKnockbackActive,
    isBurstPacket,
    isLagSpike,
    isStandingOnServerBlock,
    isFalling,
  };
}
