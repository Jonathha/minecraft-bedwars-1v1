import { WebSocket } from 'ws';
import { ServerPlayerData, CheckResult } from './types';
import { MapId, getMapSpec, isItemAllowedOnMap } from '../../src/shared/arenaMaps';

export interface ServerShopItem {
  id: string;
  costType: 'iron' | 'gold' | 'diamond' | 'emerald';
  costAmount: number;
  count: number;
  blockType?: number;
}

export const SERVER_SHOP_CATALOG: Record<string, ServerShopItem> = {
  wool_16: { id: 'wool_16', costType: 'iron', costAmount: 4, count: 16, blockType: 8 },
  wood_16: { id: 'wood_16', costType: 'gold', costAmount: 4, count: 16, blockType: 4 },
  endstone_12: { id: 'endstone_12', costType: 'iron', costAmount: 24, count: 12, blockType: 3 },
  obsidian_4: { id: 'obsidian_4', costType: 'emerald', costAmount: 4, count: 4, blockType: 12 },
  sword_stone: { id: 'sword_stone', costType: 'iron', costAmount: 10, count: 1 },
  sword_iron: { id: 'sword_iron', costType: 'gold', costAmount: 7, count: 1 },
  sword_diamond: { id: 'sword_diamond', costType: 'emerald', costAmount: 4, count: 1 },
  gapple: { id: 'gapple', costType: 'gold', costAmount: 3, count: 1 },
  iron_armor: { id: 'iron_armor', costType: 'gold', costAmount: 12, count: 1 },
  diamond_armor: { id: 'diamond_armor', costType: 'emerald', costAmount: 6, count: 1 },
  ender_pearl: { id: 'ender_pearl', costType: 'emerald', costAmount: 0, count: 1 },
  // IDs usados pelo cliente (equipmentShopData.ts)
  armor_chain: { id: 'armor_chain', costType: 'iron', costAmount: 40, count: 1 },
  armor_iron: { id: 'armor_iron', costType: 'gold', costAmount: 12, count: 1 },
  armor_diamond: { id: 'armor_diamond', costType: 'emerald', costAmount: 6, count: 1 },
  golden_apple: { id: 'golden_apple', costType: 'gold', costAmount: 3, count: 1 },
  fireball: { id: 'fireball', costType: 'iron', costAmount: 40, count: 1 },
  shears: { id: 'shears', costType: 'iron', costAmount: 20, count: 1 },
  pickaxe_wood: { id: 'pickaxe_wood', costType: 'iron', costAmount: 10, count: 1 },
  pickaxe_iron: { id: 'pickaxe_iron', costType: 'gold', costAmount: 3, count: 1 },
};

export function validateAndProcessShopBuy(
  ws: WebSocket & { id?: string; team?: 'red' | 'blue' },
  player: ServerPlayerData,
  purchase: { itemId: string; costType?: string; costAmount?: number; count?: number; blockType?: number },
  mapId?: MapId
): CheckResult {
  const catalogItem = SERVER_SHOP_CATALOG[purchase.itemId];
  if (!catalogItem) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Shop Spoofing / Unknown Item',
        weight: 4.5,
        details: `Attempted to buy uncatalogued item ${purchase.itemId}`,
        timestamp: Date.now(),
        file: 'server/anticheat/serverShopValidator.ts',
        error: 'ERR_SHOP_UNKNOWN_ITEM',
        cause: `Item '${purchase.itemId}' não existe no catálogo oficial do servidor.`,
      },
    };
  }

  if (!isItemAllowedOnMap(purchase.itemId, mapId)) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Shop Spoofing / Restricted Mode Item',
        weight: 4.5,
        details: `Item '${purchase.itemId}' não é permitido neste mapa.`,
        timestamp: Date.now(),
        file: 'server/anticheat/serverShopValidator.ts',
        error: 'ERR_SHOP_ITEM_RESTRICTED',
        cause: `Este mapa permite apenas espada e equipamentos essenciais (sem '${purchase.itemId}').`,
      },
    };
  }

  if (!player.isFirstPacket && player.lastPosTime > 0) {
    const spec = getMapSpec(mapId);
    const shopPositions = [
      spec.redShopPos,
      spec.redUpgradePos,
      spec.blueShopPos,
      spec.blueUpgradePos,
    ];
    let nearestShopDist = Infinity;
    for (const sp of shopPositions) {
      const d = Math.hypot(sp.x - player.lastPos.x, sp.y - player.lastPos.y, sp.z - player.lastPos.z);
      if (d < nearestShopDist) nearestShopDist = d;
    }
    if (nearestShopDist > 8.5) {
      return {
        allowed: false,
        violation: {
          category: 'PLACEMENT',
          rule: 'Shop Spoofing / Out of Range',
          weight: 4.0,
          details: `Tentativa de compra a ${nearestShopDist.toFixed(1)}m do NPC da loja (máx: 8.5m).`,
          timestamp: Date.now(),
          file: 'server/anticheat/serverShopValidator.ts',
          error: 'ERR_SHOP_OUT_OF_RANGE',
          cause: 'Jogador tentou comprar na loja sem estar próximo a um NPC vendedor.',
        },
      };
    }
  }

  const now = Date.now();
  const elapsedSinceLastSync = Math.max(0, (now - (player.lastResourceSyncTime || player.matchStartTime)) / 1000);
  const passiveIron = Math.floor(elapsedSinceLastSync / 2.2);
  const passiveGold = Math.floor(elapsedSinceLastSync / 6.5);

  player.resources.iron += passiveIron;
  player.resources.gold += passiveGold;
  player.resources.diamond += Math.floor(elapsedSinceLastSync / 18);
  player.resources.emerald += Math.floor(elapsedSinceLastSync / 26);
  player.lastResourceSyncTime = now;

  const costType = catalogItem.costType;
  const costAmount = catalogItem.costAmount;
  const margin = costType === 'iron' ? 16 : costType === 'gold' ? 4 : 1;
  const availableResource = player.resources[costType];

  if (availableResource + margin < costAmount) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Shop Spoofing / Insufficient Funds',
        details: `Attempted to buy item ${catalogItem.id} costing ${costAmount} ${costType} with available balance ${availableResource}`,
        weight: 4.0,
        timestamp: now,
        file: 'server/anticheat/serverShopValidator.ts',
        error: 'ERR_SHOP_INSUFFICIENT_FUNDS',
        cause: `Saldo de ${costType} no servidor (${availableResource} + margem ${margin}) é insuficiente para comprar '${catalogItem.id}' que custa ${costAmount} ${costType}.`,
      },
    };
  }

  player.resources[costType] = Math.max(0, player.resources[costType] - costAmount);

  let targetBlockType = catalogItem.blockType;
  if (catalogItem.id === 'wool_16') {
    if (purchase.blockType === 6 || purchase.blockType === 7 || purchase.blockType === 8) {
      targetBlockType = purchase.blockType;
    } else if (ws.team) {
      targetBlockType = ws.team === 'red' ? 6 : 7;
    }
    if (!ws.team && targetBlockType) {
      ws.team = targetBlockType === 6 ? 'red' : targetBlockType === 7 ? 'blue' : undefined;
    }
  } else if (purchase.blockType && purchase.blockType === catalogItem.blockType) {
    targetBlockType = purchase.blockType;
  }

  if (typeof targetBlockType === 'number' && targetBlockType > 0) {
    const current = player.blockInventory.get(targetBlockType) || 0;
    const newCount = current + catalogItem.count;
    player.blockInventory.set(targetBlockType, newCount);
  }

  if (catalogItem.id === 'sword_stone') {
    player.maxWeaponDamage = Math.max(player.maxWeaponDamage || 4, 5);
  } else if (catalogItem.id === 'sword_iron') {
    player.maxWeaponDamage = Math.max(player.maxWeaponDamage || 4, 6);
  } else if (catalogItem.id === 'sword_diamond') {
    player.maxWeaponDamage = Math.max(player.maxWeaponDamage || 4, 7);
  } else if (catalogItem.id === 'golden_apple' || catalogItem.id === 'gapple') {
    player.goldenApples = (player.goldenApples || 0) + catalogItem.count;
  } else if (catalogItem.id === 'ender_pearl') {
    player.enderPearls = (player.enderPearls || 0) + catalogItem.count;
  }

  if (catalogItem.id === 'armor_chain') {
    player.armorTier = Math.max(player.armorTier || 0, 1);
  } else if (catalogItem.id === 'armor_iron' || catalogItem.id === 'iron_armor') {
    player.armorTier = Math.max(player.armorTier || 0, 2);
  } else if (catalogItem.id === 'armor_diamond' || catalogItem.id === 'diamond_armor') {
    player.armorTier = Math.max(player.armorTier || 0, 3);
  }

  return { allowed: true };
}
