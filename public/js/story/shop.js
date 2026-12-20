// 상점 입고와 구매 (DESIGN 3.7). DOM 을 쓰지 않는다. shop = data/shop.json
import { cryptoRng, pickOne } from '../core/rng.js';
import { addEnkephalin } from './progress.js';

function eligible(meta, shop, id) {
  const item = shop.items[id];
  const bought = meta.shop.bought;
  if (item.kind === 'ampoule' || item.kind === 'cursed' || item.kind === 'memo') return false;
  if (meta.shop.shelf.some((s) => s.id === id) || meta.shop.pendingOneRound.includes(id)) return false;
  if (!item.repeatable && bought.includes(id)) return false;
  if (item.requires && !bought.includes(item.requires)) return false;
  if (item.minCanto && meta.story.canto < item.minCanto && !meta.shop.opened) return false;
  if (item.needsOverkill && meta.overkillWins < item.needsOverkill) return false;
  const sins = bought.filter((b) => shop.items[b]?.kind === 'sin' && shop.items[b].step === 1).length;
  if (item.needsSins && sins < item.needsSins) return false;
  return true;
}

/** 승리 후 입고. 5~6개(오버킬 +1) + 한 라운드 앰플 1종 + 확률로 메모. */
export function restock(meta, shop, { overkill }, rng = cryptoRng) {
  const added = [];
  meta.shop.stockCount += 1;
  const put = (id) => {
    meta.shop.shelf.push({ id, addedAt: meta.shop.stockCount });
    added.push(id);
  };
  const count = 5 + (rng() < 0.5 ? 1 : 0) + (overkill ? 1 : 0);
  for (let i = 0; i < count; i++) {
    const ids = Object.keys(shop.items).filter((id) => shop.items[id].kind !== 'persona' && eligible(meta, shop, id));
    if (!ids.length) break;
    put(pickOne(ids, rng));
  }
  // 인격 조각은 드물게만 따로 입고된다. 진열대에 하나 있으면 더 들어오지 않는다.
  if (rng() < shop.personaChance && !meta.shop.shelf.some((s) => shop.items[s.id].kind === 'persona')) {
    const persona = Object.keys(shop.items).find((id) => shop.items[id].kind === 'persona' && eligible(meta, shop, id));
    if (persona) put(persona);
  }
  const ampoules = Object.keys(shop.items).filter((id) => shop.items[id].kind === 'ampoule'
    && !meta.shop.shelf.some((s) => s.id === id) && !meta.shop.pendingOneRound.includes(id));
  if (ampoules.length) put(pickOne(ampoules, rng));
  if (rng() < shop.memoChance && !meta.shop.shelf.some((s) => s.id === 'virgil_memo')) put('virgil_memo');
  while (meta.shop.shelf.length > shop.shelfMax) meta.shop.shelf.shift();
  meta.shop.hasNew = added.length > 0;
  return added;
}

/** 패배 후에만 살 수 있는 저주받은 태엽 (다음 단계 하나). */
export function cursedOffer(meta, shop) {
  if (!meta.story.lost) return null;
  return ['cursed_1', 'cursed_2', 'cursed_3'].find((id) => !meta.shop.bought.includes(id) && shop.items[id]) ?? null;
}

export function buy(meta, shop, id) {
  const item = shop.items[id];
  const onShelf = meta.shop.shelf.findIndex((s) => s.id === id);
  if (onShelf < 0 && id !== cursedOffer(meta, shop)) return { ok: false, reason: '진열대에 없습니다.' };
  if (meta.enkephalin < item.price) return { ok: false, reason: '엔케팔린이 모자랍니다.' };
  meta.enkephalin -= item.price;
  if (onShelf >= 0) meta.shop.shelf.splice(onShelf, 1);
  if (item.kind === 'memo') {
    addEnkephalin(meta, 50);
    const note = shop.notes.find((n) => !meta.notes.includes(n.id));
    if (note) meta.notes.push(note.id);
    return { ok: true, note };
  }
  if (item.oneRound) meta.shop.pendingOneRound.push(id);
  else meta.shop.bought.push(id);
  return { ok: true };
}
