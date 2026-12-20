// 카드 뽑기와 효과. cards 는 data/cards.json 의 내용이다.
// 손패 항목은 'check' 처럼 카드 id 이거나, 단계가 고정된 'ampoule:3' 형태다.
import { pickOne, shuffle } from './rng.js';

export const cardIdOf = (entry) => entry.split(':')[0];
export const otherSide = (who) => (who === 'player' ? 'opponent' : 'player');

/** 현재 취기로 발동되는 카드 단계. 0 이면 사용 불가. */
export function effectiveLevel(card, unlockedMax, intox, extraReq = 0, max = 0) {
  let lv = 0;
  for (let i = 0; i < Math.min(unlockedMax, card.levels.length); i++) {
    const base = card.relativeToMax ? max + card.levels[i].req : card.levels[i].req;
    if (intox >= base + extraReq) lv = i + 1;
  }
  return lv;
}

/** 마신 술 한 잔에 대응하는 카드 id. 주는 카드가 없으면 null. */
export function cardForDrink(drinkId, drinks, cards, rng, side) {
  const basics = side?.basicCards ?? Object.keys(cards).filter((id) => cards[id].basic);
  // 경쟁 모드: 어느 술이든 일정 확률로 전용 카드가 기본 카드 대신 나온다.
  if (side?.rankedCards?.length && rng() < side.rankedChance) return pickOne(side.rankedCards, rng);
  const kind = drinks[drinkId].card;
  if (kind === 'basic') return pickOne(basics, rng);
  return kind && cards[kind] ? kind : null;
}

function snapshot(glass) {
  return { drink: glass.drink, abv: glass.abv };
}

function targetGlass(state, target) {
  const glass = state.turn.glasses[target];
  if (!glass) throw new Error('잔을 골라야 합니다');
  return glass;
}

// 카드 id → 효과. ctx = { state, who, self, params, level, target, face, seen, discard, data, rng }
export const effects = {
  check({ state, who, params, target, rng }) {
    const { glasses, known } = state.turn;
    targetGlass(state, target);
    const mine = known[who];
    const seen = [target];
    mine[target] = snapshot(glasses[target]);
    const unknown = glasses.map((_, i) => i).filter((i) => !mine[i]);
    if (unknown.length && rng() < params.extraChance) {
      const extra = pickOne(unknown, rng);
      mine[extra] = snapshot(glasses[extra]);
      seen.push(extra);
    }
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

  blessing({ state, who, params, target }) {
    const glass = targetGlass(state, target);
    glass.abv = Math.min(99, glass.abv * params.mult);
    if (state.turn.known[who][target]) state.turn.known[who][target] = snapshot(glass);
    return { mult: params.mult };
  },

  bell({ state, who, params, rng }) {
    const success = rng() >= params.failChance;
    if (success) state.turn.mods[otherSide(who)].drinks = 2;
    return { success };
  },

  smash({ state, who, params }) {
    state.turn.mods[who].smash = { chance: params.checkChance, count: params.checks };
    return {};
  },

  doping({ state, who, level }) {
    state.turn.mods[who].doping = level;
    return {};
  },

  coin({ state, who, target, face, data }) {
    const glass = targetGlass(state, target);
    if (face !== 'water' && face !== 'spirit') throw new Error('동전의 면이 필요합니다');
    glass.drink = face;
    glass.abv = data.drinks[face].abv;
    state.turn.known[who][target] = snapshot(glass);
    return { face };
  },

  kiss({ state, who, params }) {
    state.turn.mods[who].kiss = { checks: params.checks };
    return {};
  },

  reset({ self, params, data, rng }) {
    const deck = self.deck?.length ? self.deck : Object.keys(data.cards).filter((id) => data.cards[id].basic);
    self.hand = self.hand.map(() => pickOne(deck, rng));
    if (rng() < params.checkChance && self.hand.length < self.handMax) self.hand.push('check');
    return {};
  },

  ampoule({ self, params }) {
    self.statuses.push({ perGlass: -params.reduce, turns: 2 });
    return { reduce: params.reduce };
  },

  hangover({ self }) {
    self.statuses.push({ perGlass: 1, turns: 2 });
    return {};
  },

  // 아래는 경쟁 전용으로 만든 카드 (스토리에서도 쓴다). peeked 는 쓴 사람에게만 알려야 한다.
  peek({ state, who, rng }) {
    return { peeked: shuffle(state[otherSide(who)].hand, rng).slice(0, 2) };
  },

  full_peek({ state, who }) {
    return { peeked: [...state[otherSide(who)].hand] };
  },

  confiscate({ state, who, rng }) {
    const hand = state[otherSide(who)].hand;
    if (hand.length) hand.splice(Math.floor(rng() * hand.length), 1);
    return {};
  },

  // seen: 엿본 카드, discard: 그중에서 고른 것. 모자란 만큼은 무작위로 버린다.
  purge({ state, who, seen = [], discard = [], rng }) {
    const hand = state[otherSide(who)].hand;
    const left = [...seen];
    let count = 2;
    for (const id of discard.slice(0, 2)) {
      const known = left.indexOf(id);
      const at = hand.indexOf(id);
      if (known < 0 || at < 0) continue;
      left.splice(known, 1);
      hand.splice(at, 1);
      count -= 1;
    }
    while (count-- > 0 && hand.length) hand.splice(Math.floor(rng() * hand.length), 1);
    return {};
  },

  swap_order({ state }) {
    state.turn.order.reverse();
    return {};
  },

  shuffle_again({ state, rng }) {
    state.turn.glasses = shuffle(state.turn.glasses, rng);
    state.turn.known = { player: {}, opponent: {} };
    return {};
  },
};
