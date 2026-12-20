// 카드 뽑기와 효과. cards 는 data/cards.json 의 내용이다.
import { pickOne } from './rng.js';

/** 현재 취기로 발동되는 카드 단계. 0 이면 사용 불가. */
export function effectiveLevel(card, unlockedMax, intox, extraReq = 0) {
  let lv = 0;
  for (let i = 0; i < unlockedMax; i++) {
    const req = card.relativeToMax ? null : card.levels[i].req + extraReq;
    if (req !== null && intox >= req) lv = i + 1;
  }
  return lv;
}

/** 마신 술 한 잔에 대응하는 카드 id. 주는 카드가 없으면 null. */
export function cardForDrink(drinkId, drinks, cards, rng) {
  const kind = drinks[drinkId].card;
  if (kind === 'basic') {
    return pickOne(Object.keys(cards).filter((id) => cards[id].basic), rng);
  }
  return kind && cards[kind] ? kind : null;
}

// 카드 id → 효과. ctx = { state, who, self, params, target, rng }
export const effects = {
  check({ state, who, params, target, rng }) {
    const { glasses, revealed } = state.turn;
    if (!glasses[target]) throw new Error('확인할 잔을 골라야 합니다');
    const known = revealed[who];
    const seen = [];
    const reveal = (i) => {
      if (!known.includes(i)) known.push(i);
      seen.push(i);
    };
    reveal(target);
    const unknown = glasses.map((_, i) => i).filter((i) => !known.includes(i));
    if (unknown.length && rng() < params.extraChance) reveal(pickOne(unknown, rng));
    return { seen };
  },

  double({ state, who, params, rng }) {
    const mod = state.turn.mods[who];
    mod.drinks = 2;
    // 절반이 걸렸는지는 마실 때까지 알리지 않는다.
    mod.halve = rng() < params.halveChance;
    return {};
  },

  cooloff({ self, params }) {
    self.intox = Math.max(0, self.intox - params.reduce);
    self.maxPenalty += params.maxPenalty;
    return { reduced: params.reduce, maxPenalty: params.maxPenalty };
  },
};
