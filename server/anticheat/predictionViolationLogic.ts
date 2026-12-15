import { Vector3D } from './types';
import { getRoomBedState, getRoomBlocksMapId, isActiveBedCell, isStaticBaseBlockOnServer } from './serverWorldBlocks';
import { checkServerFootprint, PLAYER_HITBOX_RADIUS } from './groundCheck';

import { PredictionConstants } from './predictionConstants';

export interface ViolationFlags {
  isAscendingInAir: boolean;
  isClipping: boolean;
  isFloating: boolean;
  isPlatformUnreachable: boolean;
  isIllegalStep: boolean;
}

export function checkViolations(
  newPos: Vector3D,
  lastPos: Vector3D,
  lastLegitGroundedY: number,
  serverGrounded: boolean,
  jumpInput: boolean,
  isUnderKnockback: boolean,
  dt: number,
  roomBlocks?: any[],
  isSneaking = false,
  predictedVelY = 0
): ViolationFlags {
  const dy = newPos.y - lastPos.y;
  
  // A velocidade vertical máxima com margem de segurança para desníveis e saltos
  const maxPossibleAscent = (PredictionConstants.MAX_UPWARDS_VELOCITY * dt) + 0.6;
  const isAscendingInAir = !serverGrounded && dy > maxPossibleAscent;
  
  // Degraus legítimos (passo máximo é 1.0 bloco sem pular)
  const isIllegalStep = serverGrounded && !jumpInput && dy > 1.35;

  // Clipping checks: detecta penetração real > 0.04m em blocos sólidos estáticos considerando o corpo real (0.28 x 1.7)
  const clipMargin = 0.04;
  const effectiveR = PLAYER_HITBOX_RADIUS - clipMargin;
  const pMinY = newPos.y + 0.06;
  const pMaxY = newPos.y + 1.64;
  let isClipping = false;
  
  const minX = Math.floor(newPos.x - effectiveR + 0.5);
  const maxX = Math.floor(newPos.x + effectiveR + 0.4999);
  const minZ = Math.floor(newPos.z - effectiveR + 0.5);
  const maxZ = Math.floor(newPos.z + effectiveR + 0.4999);
  const minY = Math.floor(pMinY + 0.5);
  const maxY = Math.floor(pMaxY + 0.4999);

  const staticMapId = getRoomBlocksMapId(roomBlocks);
  const bedState = getRoomBedState(roomBlocks);
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = minY; y <= maxY; y++) {
        // Verifica apenas blocos estáticos do mapa (sem roomBlocks dinâmicos) para evitar falsos positivos ao colocar blocos
        if (isStaticBaseBlockOnServer(x, y, z, staticMapId, bedState)) {
          const blockTop = isActiveBedCell(x, y, z, roomBlocks, staticMapId) ? y + 0.0625 : y + 0.5;
          const blockBottom = y - 0.5;
          const overlapX = (newPos.x + effectiveR) > (x - 0.5) && (newPos.x - effectiveR) < (x + 0.5);
          const overlapZ = (newPos.z + effectiveR) > (z - 0.5) && (newPos.z - effectiveR) < (z + 0.5);
          const overlapY = blockTop > pMinY && blockBottom < pMaxY;

          if (overlapX && overlapZ && overlapY) {
            isClipping = true;
          }
        }
      }
    }
  }
    
  const isNewGrounded = checkServerFootprint(newPos.x, newPos.y, newPos.z, roomBlocks, isSneaking);
  const heightDiffFromGround = newPos.y - lastLegitGroundedY;

  // Durante a subida e ápice de um pulo legítimo previsto pelo servidor (até ~1.85m), subir/estabilizar no topo não é fly
  const withinPredictedJumpArc = predictedVelY > -1.35 && heightDiffFromGround <= 1.85;
  // Flutuando/Voando: jogador no ar mantendo altura ou subindo quando a gravidade do servidor já exige queda
  const isFloating =
    !serverGrounded &&
    !isNewGrounded &&
    !isUnderKnockback &&
    !withinPredictedJumpArc &&
    (newPos.y >= lastPos.y - 0.03 || dy > 0.05);
  
  // Considera inalcançável se o jogador estiver voando mais de 4.0 blocos acima de qualquer chão sólido
  const isPlatformUnreachable = !isUnderKnockback && heightDiffFromGround > 4.0;

  return { isAscendingInAir, isClipping, isFloating, isPlatformUnreachable, isIllegalStep };
}
