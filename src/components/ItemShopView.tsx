import React, { useState } from 'react';
import { MapId, ResourceCounts, ShopItem } from '../types/game';
import { SHOP_ITEMS } from '../game/shops/shopData';
import { isItemAllowedOnMap } from '../shared/arenaMaps';
import { GenericItemIcon } from './MinecraftIcons';

interface ItemShopViewProps {
  resources: ResourceCounts;
  mapId?: MapId;
  onBuyItem: (item: ShopItem) => boolean;
}

export function ItemShopView({ resources, mapId, onBuyItem }: ItemShopViewProps) {
  const [activeCategory, setActiveCategory] = useState<'blocks' | 'weapons' | 'armor' | 'tools' | 'utility'>('blocks');
  const filteredItems = SHOP_ITEMS.filter(
    i => i.category === activeCategory && isItemAllowedOnMap(i.id, mapId)
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Category Tabs */}
      <div className="shrink-0 flex overflow-x-auto border-b border-stone-800 bg-stone-800/50">
        {(['blocks', 'weapons', 'armor', 'tools', 'utility'] as const).map(cat => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={`shrink-0 sm:flex-1 px-3 sm:px-2 py-2.5 text-xs font-bold uppercase whitespace-nowrap transition cursor-pointer ${
              activeCategory === cat
                ? 'bg-stone-700 text-white border-b-2 border-amber-400'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            {cat === 'blocks' ? 'Blocos' : cat === 'weapons' ? 'Armas' : cat === 'armor' ? 'Armadura' : cat === 'tools' ? 'Ferramentas' : 'Utilidade'}
          </button>
        ))}
      </div>

      {/* Item List */}
      <div className="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 overflow-y-auto flex-1 min-h-0">
        {filteredItems.map(item => {
          const canAfford = resources[item.costType] >= item.costAmount;
          return (
            <div
              key={item.id}
              className="flex justify-between items-center gap-2.5 p-3 rounded bg-stone-800/80 border border-stone-700"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 flex items-center justify-center bg-stone-900/80 rounded border border-stone-700/60 shrink-0">
                  <GenericItemIcon id={item.item.id} name={item.name} blockType={item.item.blockType} />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm text-stone-100 truncate">{item.name}</div>
                  <div className="text-xs text-stone-400">
                    Custo:{' '}
                    {item.costAmount === 0 ? (
                      <span className="font-semibold text-emerald-400">Grátis</span>
                    ) : (
                      <span className="font-semibold text-amber-300">{item.costAmount} {item.costType}</span>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => onBuyItem(item)}
                disabled={!canAfford}
                className={`shrink-0 px-3 py-1.5 rounded text-xs font-bold transition ${
                  canAfford
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer active:scale-95'
                    : 'bg-stone-700 text-stone-500 cursor-not-allowed'
                }`}
              >
                Comprar
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
