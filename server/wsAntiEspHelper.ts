import { ClientSocket, send, broadcastMatch } from './matchmaking';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { isServerRayBlockedByVoxels } from './anticheat/serverWorldBlocks';

export const SERVER_ANTI_ESP_ENABLED = false;

export function broadcastSimulatedMoveWithAntiEsp(
  senderId: string,
  senderTeam: 'red' | 'blue' | undefined,
  roomId: string,
  match: any,
  pos: { x: number; y: number; z: number },
  rot: number,
  extraState: {
    pitch: number;
    sneaking: boolean;
    heldItem: { id: string; type?: string; blockType?: number } | null;
    armorTier: number;
  },
  antiCheat: ServerAntiCheatEngine,
  excludeWs?: ClientSocket
) {
  if (match && match.players && match.players.length > 0) {
    for (const other of match.players) {
      if ((excludeWs && other === excludeWs) || other.id === senderId || !other.id) continue;
      const otherData = antiCheat.getPlayerData(other.id);
      if (SERVER_ANTI_ESP_ENABLED && otherData && otherData.lastPos) {
        const dist = Math.hypot(pos.x - otherData.lastPos.x, pos.y - otherData.lastPos.y, pos.z - otherData.lastPos.z);
        const isOccluded = dist > 5.0 && isServerRayBlockedByVoxels(
          { x: otherData.lastPos.x, y: otherData.lastPos.y + 1.62, z: otherData.lastPos.z },
          { x: pos.x, y: pos.y + 1.1, z: pos.z },
          match.blocks
        );
        if (isOccluded) {
          send(other, 'player:moved', { id: senderId, team: senderTeam, occluded: true });
        } else {
          send(other, 'player:moved', { id: senderId, team: senderTeam, pos, rot, ...extraState, occluded: false });
        }
      } else {
        send(other, 'player:moved', { id: senderId, team: senderTeam, pos, rot, ...extraState });
      }
    }
  } else {
    broadcastMatch(roomId, 'player:moved', { id: senderId, team: senderTeam, pos, rot, ...extraState }, excludeWs);
  }
}

export function broadcastMovementWithAntiEsp(
  ws: ClientSocket,
  roomId: string,
  match: any,
  msg: any,
  antiCheat: ServerAntiCheatEngine
) {
  const senderData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (senderData?.awaitingRespawn) return;

  const extraState = {
    pitch: typeof msg.pitch === 'number' && Number.isFinite(msg.pitch) ? msg.pitch : 0,
    sneaking: Boolean(msg.keys?.sneak),
    heldItem: msg.heldItem && typeof msg.heldItem.id === 'string'
      ? {
          id: msg.heldItem.id,
          type: typeof msg.heldItem.type === 'string' ? msg.heldItem.type : undefined,
          blockType: typeof msg.heldItem.blockType === 'number' ? msg.heldItem.blockType : undefined,
        }
      : null,
    armorTier: typeof msg.armorTier === 'number' ? msg.armorTier : 0,
  };

  if (ws.id) {
    broadcastSimulatedMoveWithAntiEsp(ws.id, ws.team, roomId, match, msg.pos, msg.rot, extraState, antiCheat, ws);
  }
}
