// 라운드 진행과 판정. 브라우저와 Durable Object 가 함께 쓰므로 DOM 을 쓰지 않는다.
// data = { drinks, cards } (data/*.json). state 는 평범한 객체라 그대로 저장·전송할 수 있다.
import { cryptoRng, pickOne } from './rng.js';
import { drawBottles, pourGlasses, ABV_CAP } from './drinks.js';
import { cardForDrink, cardIdOf, effectiveLevel, effects, otherSide } from './cards.js';

export { otherSide };
export const SIDES = ['player', 'opponent'];
export const maxOf = (state, who) => (who === 'player' ? state.player.maxIntox : state.opponent.max);

export function resolve(p, o, rules = []) {
  const pOut = p.intox >= p.maxIntox;
  const oOut = o.intox >= o.max;
  if (pOut && oOut) return 'draw';
  if (oOut) {
    const overkill = o.intox >= o.max + 10;
    if (rules.includes('calculated_conclusion') && !overkill) {
      o.intox = o.max - 6;
      return 'continue';
    }
    return overkill ? 'overkill_win' : 'win';
  }
  if (pOut) return p.intox >= p.maxIntox + 10 ? 'overkill_lose' : 'lose';
  return 'continue';
}

function createSide(o) {
  return {
    intox: 0,
    handMax: o.handMax ?? 2,
    hand: [...(o.hand ?? [])],
    chooseDiscard: !!o.chooseDiscard, // 넘쳐도 받고, 무엇을 버릴지 직접 고른다
    cardMaxLevel: o.cardMaxLevel ?? {},
    basicCards: o.basicCards,
    deck: o.deck,
    rankedCards: o.rankedCards,
    rankedChance: o.rankedChance,
    reqBonus: o.reqBonus ?? 0, // 필요 취기 감소량
    lastDrunk: [],
    maxPenalty: 0,
    statuses: [],
    bonusChecks: 0,
  };
}

/**
 * 한 라운드를 만든다. 취기는 0 에서 시작한다.
 * player: { maxIntox, handMax, hand, cardMaxLevel, basicCards, deck }
 * opponent: { id, max, handMax, hand, cardMaxLevel, basicCards, deck }
 * cardMaxLevel 에 없는 카드는 Lv.1 까지만 해금된 것으로 본다.
 */
export function createRound({ player, opponent, pool = ['house_light', 'house_strong'] }) {
  return {
    player: { ...createSide(player), maxIntox: player.maxIntox },
    opponent: { ...createSide(opponent), id: opponent.id, max: opponent.max },
    pool: [...pool],
    persistentRules: [],
    turnNumber: 0,
    result: null,
    turn: null,
  };
}

/** 최대 취기에서 쿨다운 벌점을 깎는다. 필드 이름이 양쪽이 다르다. */
function applyMaxPenalty(state, who) {
  const side = state[who];
  side[who === 'player' ? 'maxIntox' : 'max'] -= side.maxPenalty;
  side.maxPenalty = 0;
}

function giveCard(side, entry, list) {
  // 손패 한도를 넘는 카드는 버린다. 직접 고르는 쪽은 일단 받는다 (discardCard).
  if (!entry || (side.hand.length >= side.handMax && !side.chooseDiscard)) return;
  side.hand.push(entry);
  list?.push(entry);
}

/** 병을 뽑아 붓는다. 규칙에 따라 병과 잔이 바뀐다. 술 교체 때도 쓴다. */
function pour(state, data, rng) {
  const rules = state.turn.rules;
  let pool = state.pool;
  if (rules.includes('all_in')) {
    const strong = pool.filter((id) => data.drinks[id].abv >= 5);
    if (strong.length) pool = strong;
  }
  const bottles = drawBottles(pool, rng);
  const slots = [0, 1, 2];
  const force = (drinkId) => {
    const i = pickOne(slots, rng);
    slots.splice(slots.indexOf(i), 1);
    bottles[i] = drinkId;
  };
  if (rules.includes('water_add')) force('water');
  if (rules.includes('spirit_add')) force('spirit');
  if (rules.includes('white_whale')) force('spirit');

  const glasses = pourGlasses(bottles, data.drinks, rng);
  if (rules.includes('double_rule')) {
    for (const g of glasses) g.abv = Math.min(ABV_CAP, g.abv * 2);
  }
  state.turn.bottles = bottles;
  state.turn.glasses = glasses;
}

/** 규칙 → 술 공개 → 붓기·섞기 → 드로우. 끝나면 카드 사용 단계가 된다. */
export function startTurn(state, data, { rng = cryptoRng, firstPicker = 'player', rules = [] } = {}) {
  if (state.result) throw new Error('이미 끝난 라운드입니다');
  if (state.turn && !state.turn.done) throw new Error('지난 턴이 끝나지 않았습니다');

  const all = [...rules, ...state.persistentRules.filter((r) => !rules.includes(r))];
  if (rules.includes('calculated_conclusion') && !state.persistentRules.includes('calculated_conclusion')) {
    state.persistentRules.push('calculated_conclusion');
  }
  const first = all.includes('justice_charge') ? 'opponent' : firstPicker;
  const fresh = () => ({ drinks: 1, halve: false, kiss: null, smash: null, doping: 0 });

  state.turnNumber += 1;
  state.turn = {
    rules: all,
    bottles: [],
    glasses: [],
    drawn: { player: [], opponent: [] },
    known: { player: {}, opponent: {} },
    mods: { player: fresh(), opponent: fresh() },
    locked: { player: false, opponent: false }, // 즉시 선택 카드를 쓰면 true
    used: { player: 0, opponent: 0 },
    infoUsed: { player: [], opponent: [] },
    cardLimit: all.includes('chivalry') ? 1 : Infinity,
    reqAdd: all.includes('family_honor') ? 15 : 0,
    order: [first, otherSide(first)],
    picked: { player: null, opponent: null },
    sealed: null,
    bound: null,
    done: false,
  };
  pour(state, data, rng);

  for (const who of SIDES) {
    const side = state[who];
    const list = state.turn.drawn[who];
    for (const drinkId of side.lastDrunk) {
      giveCard(side, cardForDrink(drinkId, data.drinks, data.cards, rng, side), list);
    }
    for (let i = 0; i < side.bonusChecks; i++) giveCard(side, 'check', list);
    side.lastDrunk = [];
    side.bonusChecks = 0;
  }

  if (all.includes('chaos')) {
    for (const who of SIDES) effects.reset({ self: state[who], params: { checkChance: 0 }, data, rng });
  }
  if (all.includes('harpoon') && state.player.hand.length) {
    state.turn.bound = Math.floor(rng() * state.player.hand.length);
  }
  if (all.includes('siege')) state.turn.sealed = Math.floor(rng() * 3);
  if (all.includes('retreat')) state.opponent.intox = Math.max(0, state.opponent.intox - 5);

  return state.turn;
}

/** 카드를 쓰기 전에만 가능한 술 교체: 병을 다시 뽑아 붓는다. */
export function rerollBottles(state, data, { rng = cryptoRng } = {}) {
  const t = state.turn;
  if (!t || t.done || t.used.player || t.used.opponent || t.picked.player || t.picked.opponent) {
    throw new Error('지금은 술을 바꿀 수 없습니다');
  }
  pour(state, data, rng);
}

/** 손패의 handIndex 번째 카드를 지금 쓸 수 있으면 발동 단계, 아니면 0. */
export function usableLevel(state, data, who, handIndex) {
  const turn = state.turn;
  const side = state[who];
  const entry = side.hand[handIndex];
  if (!entry || !turn || turn.done || turn.locked[who] || turn.picked[who]) return 0;
  if (turn.used[who] >= turn.cardLimit) return 0;
  if (who === 'player' && turn.bound === handIndex) return 0;
  const [id, fixed] = entry.split(':');
  const card = data.cards[id];
  if (!card || card.reaction) return 0;
  if (card.category === 'info' && turn.infoUsed[who].includes(id)) return 0;
  if (card.special) return Number(fixed ?? 1);
  return effectiveLevel(card, side.cardMaxLevel[id] ?? 1, side.intox, turn.reqAdd - side.reqBonus, maxOf(state, who));
}

/** 손패에서 카드를 빼고 묶인 카드 번호를 맞춘다. */
export function removeFromHand(state, who, handIndex) {
  state[who].hand.splice(handIndex, 1);
  if (who === 'player' && state.turn?.bound != null && handIndex < state.turn.bound) state.turn.bound -= 1;
}

/** 손패 한도를 넘었을 때 한 장을 버린다. 작살에 묶인 카드를 버리면 그 자리의 카드가 대신 묶인다. */
export function discardCard(state, who, handIndex) {
  const hand = state[who].hand;
  if (!hand[handIndex]) throw new Error('버릴 카드가 없습니다');
  const bound = state.turn?.bound;
  if (who === 'player' && bound === handIndex) {
    hand.splice(handIndex, 1);
    state.turn.bound = hand.length ? Math.min(bound, hand.length - 1) : null;
  } else removeFromHand(state, who, handIndex);
}

const REFLECTABLE = ['bell', 'kiss', 'blessing'];

/** 상대가 cardId 를 쓸 때 who 가 반응으로 낼 수 있는 손패 번호. */
export function reactions(state, data, who, cardId) {
  const turn = state.turn;
  const side = state[who];
  if (!turn || turn.done || turn.used[who] >= turn.cardLimit) return [];
  return side.hand.map((entry, index) => {
    const id = cardIdOf(entry);
    const card = data.cards[id];
    if (!card?.reaction || (who === 'player' && turn.bound === index)) return -1;
    if (id === 'reflect' && !REFLECTABLE.includes(cardId)) return -1;
    const req = turn.reqAdd - side.reqBonus;
    return effectiveLevel(card, 1, side.intox, req, maxOf(state, who)) ? index : -1;
  }).filter((index) => index >= 0);
}

/**
 * 손패의 카드를 쓴다. 잔을 고르는 카드는 target, 천국지옥은 face 도 필요하다.
 * counter 는 상대가 반응으로 낸 손패 번호 (무효화, 되받아치기).
 */
export function playCard(state, data, who, handIndex, { target = null, face = null, seen, discard, counter = null, rng = cryptoRng } = {}) {
  const level = usableLevel(state, data, who, handIndex);
  if (!level) throw new Error('지금은 쓸 수 없는 카드입니다');
  const entry = state[who].hand[handIndex];
  const cardId = cardIdOf(entry);
  const card = data.cards[cardId];
  if (card.target === 'glass' && !state.turn.glasses[target]) throw new Error('잔을 골라야 합니다');
  if (cardId === 'coin' && face !== 'water' && face !== 'spirit') throw new Error('동전의 면이 필요합니다');

  const foe = otherSide(who);
  let countered = null;
  if (counter !== null) {
    if (!reactions(state, data, foe, cardId).includes(counter)) throw new Error('지금은 쓸 수 없는 카드입니다');
    countered = cardIdOf(state[foe].hand[counter]);
    removeFromHand(state, foe, counter);
    state.turn.used[foe] += 1;
  }

  removeFromHand(state, who, handIndex);
  state.turn.used[who] += 1;
  if (card.instant) state.turn.locked[who] = true;
  if (card.category === 'info') state.turn.infoUsed[who].push(cardId);
  if (countered === 'nullify') return { cardId, level, target, countered };
  const params = card.levels[level - 1];
  if (countered === 'reflect' && cardId === 'blessing') {
    // 되받아친 축복은 원래 사용자가 마시는 취기를 그만큼 늘린다.
    state.turn.mods[who].gainMult = params.mult;
    return { cardId, level, target, countered };
  }
  const user = countered === 'reflect' ? foe : who;
  const outcome = effects[cardId]({
    state, who: user, self: state[user], params, level, target, face, seen, discard, data, rng,
  });
  applyMaxPenalty(state, user);
  return { cardId, level, target, countered, ...outcome };
}

/** who 가 고를 수 있는 잔 번호. 봉쇄된 잔은 단테만 못 고른다. */
export function pickable(state, who) {
  const t = state.turn;
  return t.glasses
    .map((g, i) => (g.takenBy || (who === 'player' && t.sealed === i) ? null : i))
    .filter((i) => i !== null);
}

/** who 가 골라야 하는 잔의 수 (남은 잔보다 많이 고를 수는 없다). */
export function pickCount(state, who) {
  const mod = state.turn.mods[who];
  return Math.min(mod.smash ? 1 : mod.drinks, pickable(state, who).length);
}

/** 다음에 잔을 골라야 하는 쪽. 모두 골랐으면 null. */
export function nextPicker(state) {
  return state.turn.order.find((who) => !state.turn.picked[who] && pickCount(state, who) > 0) ?? null;
}

/** 잔을 고른다. '잔 깨기'를 쓴 쪽은 고른 잔을 깨고 마시지 않는다. */
export function pickGlasses(state, who, indices) {
  const turn = state.turn;
  if (turn.done || nextPicker(state) !== who) throw new Error('고를 차례가 아닙니다');
  const need = pickCount(state, who);
  if (indices.length !== need || new Set(indices).size !== need) {
    throw new Error(`잔을 ${need}개 골라야 합니다`);
  }
  const open = pickable(state, who);
  if (indices.some((i) => !open.includes(i))) throw new Error('고를 수 없는 잔입니다');
  const mark = turn.mods[who].smash ? 'broken' : who;
  for (const i of indices) turn.glasses[i].takenBy = mark;
  turn.picked[who] = [...indices];
}

/** 남은 잔 중에서 무작위로 필요한 만큼 고른다. */
export function randomPick(state, who, rng = cryptoRng) {
  const left = pickable(state, who);
  const chosen = [];
  for (let n = pickCount(state, who); n > 0; n--) {
    const i = pickOne(left, rng);
    left.splice(left.indexOf(i), 1);
    chosen.push(i);
  }
  return chosen;
}

/** 건배 → 판정. 남은 잔은 버린다. 무승부('draw')면 새 라운드를 만들어 재대결한다. */
export function drinkAndResolve(state, { rng = cryptoRng } = {}) {
  const turn = state.turn;
  if (turn.done || nextPicker(state)) throw new Error('아직 마실 수 없습니다');

  const amounts = {};
  const drunk = {};
  for (const who of SIDES) {
    const side = state[who];
    const mod = turn.mods[who];
    const chosen = (turn.picked[who] ?? []).map((i) => turn.glasses[i]);
    drunk[who] = mod.smash ? [] : chosen.map((g) => ({ drink: g.drink, abv: g.abv }));
    if (mod.smash && chosen.length && rng() < mod.smash.chance) side.bonusChecks += mod.smash.count;

    const base = drunk[who].reduce((sum, g) => sum + g.abv, 0);
    let amount = base + side.statuses.reduce((s, e) => s + e.perGlass, 0) * drunk[who].length;
    if (base >= 0) amount = Math.max(0, amount); // 앰플만으로 취기가 내려가지는 않는다.
    if (mod.halve) amount = Math.ceil(amount / 2);
    if (mod.gainMult) amount *= mod.gainMult;
    amounts[who] = amount;

    side.statuses = side.statuses.map((e) => ({ ...e, turns: e.turns - 1 })).filter((e) => e.turns > 0);
    side.lastDrunk = drunk[who].map((g) => g.drink);
    if (mod.doping) for (let i = 0; i < drunk[who].length; i++) giveCard(side, `ampoule:${mod.doping}`);
    if (mod.kiss) side.bonusChecks += mod.kiss.checks;
  }

  // 입맞춤 떠넘기기: 내 증가분이 상대에게 간다. 둘 다 쓰면 서로 바뀐다.
  const kiss = { player: !!turn.mods.player.kiss, opponent: !!turn.mods.opponent.kiss };
  const final = { ...amounts };
  if (kiss.player && kiss.opponent) {
    final.player = amounts.opponent;
    final.opponent = amounts.player;
  } else {
    for (const who of SIDES) {
      if (kiss[who]) {
        final[otherSide(who)] += amounts[who];
        final[who] = 0;
      }
    }
  }

  const gained = {};
  for (const who of SIDES) {
    const side = state[who];
    const before = side.intox;
    side.intox = Math.max(0, side.intox + final[who]);
    gained[who] = side.intox - before;
  }

  const outcome = resolve(state.player, state.opponent, state.persistentRules);
  turn.done = true;
  if (outcome !== 'continue') state.result = outcome;
  return { outcome, gained, drunk };
}
