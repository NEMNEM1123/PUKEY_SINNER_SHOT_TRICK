// 라운드 진행과 판정. 브라우저와 Durable Object 가 함께 쓰므로 DOM 을 쓰지 않는다.
// data = { drinks, cards } (data/*.json). state 는 평범한 객체라 그대로 저장·전송할 수 있다.
import { cryptoRng, pickOne } from './rng.js';
import { drawBottles, pourGlasses } from './drinks.js';
import { cardForDrink, effectiveLevel, effects } from './cards.js';

export const SIDES = ['player', 'opponent'];
export const otherSide = (who) => (who === 'player' ? 'opponent' : 'player');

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

function createSide({ handMax = 2, hand = [], cardMaxLevel = {} }) {
  return { intox: 0, handMax, hand: [...hand], cardMaxLevel, lastDrunk: [], maxPenalty: 0 };
}

/**
 * 한 라운드를 만든다. 취기는 0 에서 시작한다.
 * player: { maxIntox, handMax, hand, cardMaxLevel }
 * opponent: { id, max, handMax, hand, cardMaxLevel }
 * cardMaxLevel 에 없는 카드는 Lv.1 까지만 해금된 것으로 본다.
 */
export function createRound({ player, opponent, pool = ['house_light', 'house_strong'] }) {
  return {
    player: { ...createSide(player), maxIntox: player.maxIntox },
    opponent: { ...createSide(opponent), id: opponent.id, max: opponent.max },
    pool: [...pool],
    turnNumber: 0,
    result: null,
    turn: null,
  };
}

/** 최대 취기에서 amount 만큼 깎는다 (쿨다운). 필드 이름이 양쪽이 다르다. */
function applyMaxPenalty(state, who) {
  const side = state[who];
  const key = who === 'player' ? 'maxIntox' : 'max';
  side[key] -= side.maxPenalty;
  side.maxPenalty = 0;
}

/** 술 공개 → 붓기·섞기 → 드로우. 끝나면 카드 사용 단계가 된다. */
export function startTurn(state, data, { rng = cryptoRng, firstPicker = 'player' } = {}) {
  if (state.result) throw new Error('이미 끝난 라운드입니다');
  if (state.turn && !state.turn.done) throw new Error('지난 턴이 끝나지 않았습니다');

  const bottles = drawBottles(state.pool, rng);
  const glasses = pourGlasses(bottles, data.drinks, rng);

  const drawn = {};
  for (const who of SIDES) {
    const side = state[who];
    drawn[who] = [];
    for (const drinkId of side.lastDrunk) {
      const cardId = cardForDrink(drinkId, data.drinks, data.cards, rng);
      // 손패 한도를 넘는 카드는 버린다.
      if (cardId && side.hand.length < side.handMax) {
        side.hand.push(cardId);
        drawn[who].push(cardId);
      }
    }
    side.lastDrunk = [];
  }

  state.turnNumber += 1;
  state.turn = {
    bottles,
    glasses,
    drawn,
    revealed: { player: [], opponent: [] },
    mods: { player: { drinks: 1, halve: false }, opponent: { drinks: 1, halve: false } },
    locked: { player: false, opponent: false }, // 즉시 선택 카드를 쓰면 true
    order: [firstPicker, otherSide(firstPicker)],
    picked: { player: null, opponent: null },
    done: false,
  };
  return state.turn;
}

/** 지금 그 카드를 쓸 수 있으면 발동 단계, 아니면 0. */
export function usableLevel(state, data, who, cardId) {
  const turn = state.turn;
  if (!turn || turn.done || turn.locked[who] || turn.picked[who]) return 0;
  const side = state[who];
  return effectiveLevel(data.cards[cardId], side.cardMaxLevel[cardId] ?? 1, side.intox);
}

/** 손패의 handIndex 번째 카드를 쓴다. 확인 카드는 target(잔 번호)이 필요하다. */
export function playCard(state, data, who, handIndex, { target = null, rng = cryptoRng } = {}) {
  const side = state[who];
  const cardId = side.hand[handIndex];
  if (!cardId) throw new Error('없는 카드입니다');
  const level = usableLevel(state, data, who, cardId);
  if (!level) throw new Error('지금은 쓸 수 없는 카드입니다');

  const card = data.cards[cardId];
  const params = card.levels[level - 1];
  const outcome = effects[cardId]({ state, who, self: side, params, target, rng });
  applyMaxPenalty(state, who);
  side.hand.splice(handIndex, 1);
  if (card.instant) state.turn.locked[who] = true;
  return { cardId, level, ...outcome };
}

/** 다음에 잔을 골라야 하는 쪽. 모두 골랐으면 null. */
export function nextPicker(state) {
  return state.turn.order.find((who) => !state.turn.picked[who]) ?? null;
}

/** who 가 골라야 하는 잔의 수 (두 잔을 써도 남은 잔보다 많이 고를 수는 없다). */
export function pickCount(state, who) {
  const left = state.turn.glasses.filter((g) => !g.takenBy).length;
  return Math.min(state.turn.mods[who].drinks, left);
}

export function pickGlasses(state, who, indices) {
  const turn = state.turn;
  if (turn.done || nextPicker(state) !== who) throw new Error('고를 차례가 아닙니다');
  const need = pickCount(state, who);
  if (indices.length !== need || new Set(indices).size !== need) {
    throw new Error(`잔을 ${need}개 골라야 합니다`);
  }
  if (indices.some((i) => !turn.glasses[i] || turn.glasses[i].takenBy)) {
    throw new Error('고를 수 없는 잔입니다');
  }
  for (const i of indices) turn.glasses[i].takenBy = who;
  turn.picked[who] = [...indices];
}

/** 남은 잔 중에서 무작위로 필요한 만큼 고른다. */
export function randomPick(state, who, rng = cryptoRng) {
  const left = state.turn.glasses.map((g, i) => (g.takenBy ? null : i)).filter((i) => i !== null);
  const chosen = [];
  for (let n = pickCount(state, who); n > 0; n--) {
    const i = pickOne(left, rng);
    left.splice(left.indexOf(i), 1);
    chosen.push(i);
  }
  return chosen;
}

/** 건배 → 판정. 남은 잔은 버린다. 무승부('draw')면 새 라운드를 만들어 재대결한다. */
export function drinkAndResolve(state, rules = []) {
  const turn = state.turn;
  if (turn.done || nextPicker(state)) throw new Error('아직 마실 수 없습니다');

  const gained = {};
  for (const who of SIDES) {
    const side = state[who];
    const glasses = turn.picked[who].map((i) => turn.glasses[i]);
    let amount = glasses.reduce((sum, g) => sum + g.abv, 0);
    if (turn.mods[who].halve) amount = Math.ceil(amount / 2);
    const before = side.intox;
    side.intox = Math.max(0, side.intox + amount);
    side.lastDrunk = glasses.map((g) => g.drink);
    gained[who] = side.intox - before;
  }

  const outcome = resolve(state.player, state.opponent, rules);
  turn.done = true;
  if (outcome !== 'continue') state.result = outcome;
  return { outcome, gained };
}
