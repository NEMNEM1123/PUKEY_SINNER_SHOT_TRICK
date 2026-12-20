// 경쟁 모드 한 매치의 상태 기계 (DESIGN 4장). DOM 과 타이머를 쓰지 않는다.
// 0번이 core 의 'player', 1번이 'opponent'. 시간은 now() 로 받는다.
import { cryptoRng, pickOne, shuffle } from './rng.js';
import { cardIdOf, effects, effectiveLevel } from './cards.js';
import {
  SIDES, createRound, startTurn, rerollBottles, usableLevel, removeFromHand, pickCount, pickable,
  pickGlasses, nextPicker, randomPick, drinkAndResolve, maxOf,
} from './rules.js';

export const RULES = {
  maxIntox: 30, startHand: 2, handMax: 5, winsNeeded: 3, rankedChance: 0.15, maxChain: 3,
  time: { reveal: 10_000, card: 20_000, react: 5_000, pick: 15_000, result: 5_000 },
};
export const POOL = ['house_light', 'house_strong', 'wrath', 'lust', 'sloth', 'gluttony', 'gloom', 'pride', 'envy'];
const REFLECTABLE = ['bell', 'kiss', 'blessing'];

const other = (i) => 1 - i;

export function createMatch(data, { rng = cryptoRng, now = Date.now, first = null } = {}) {
  const basics = Object.keys(data.cards).filter((id) => !data.cards[id].ranked && !data.cards[id].special);
  // 시작 손패와 손패 교체는 카드 전체에서 뽑는다.
  const ranked = Object.keys(data.cards).filter((id) => data.cards[id].ranked);
  const side = () => ({
    handMax: RULES.handMax,
    hand: Array.from({ length: RULES.startHand }, () => (rng() < RULES.rankedChance ? pickOne(ranked, rng) : pickOne(basics, rng))),
    cardMaxLevel: Object.fromEntries(basics.map((id) => [id, 4])),
    basicCards: ['check', 'double', 'cooloff'],
    deck: [...basics, ...ranked],
    rankedCards: ranked,
    rankedChance: RULES.rankedChance,
  });
  const match = {
    data, rng, now,
    round: 0,
    turnCount: 0,
    wins: [0, 0],
    overkill: [false, false],
    firstPicker: first ?? (rng() < 0.5 ? 0 : 1),
    rerollUsed: [false, false],
    events: [],
    seq: 0,
    over: false,
    winner: null,
    reason: null,
    lastResult: null,
    phase: 'reveal',
    deadline: 0,
  };
  match.state = newRound(match, [side(), side()]);
  beginTurn(match);
  return match;
}

function newRound(match, sides) {
  match.round += 1;
  return createRound({
    player: { ...sides[0], maxIntox: RULES.maxIntox },
    opponent: { ...sides[1], id: 'ranked', max: RULES.maxIntox },
    pool: POOL,
  });
}

/** 라운드가 끝나면 취기는 0, 손패는 유지한 채 다시 시작한다. */
function nextRound(match) {
  const old = match.state;
  const keep = SIDES.map((who) => ({ ...old[who], hand: old[who].hand.slice(0, RULES.handMax) }));
  match.state = newRound(match, keep);
  SIDES.forEach((who, i) => {
    match.state[who].lastDrunk = keep[i].lastDrunk;
    match.state[who].bonusChecks = keep[i].bonusChecks;
  });
}

function emit(match, event) {
  match.seq += 1;
  match.events.push({ seq: match.seq, ...event });
  if (match.events.length > 40) match.events.shift();
}

function setPhase(match, phase) {
  match.phase = phase;
  match.deadline = match.now() + RULES.time[phase];
}

function beginTurn(match) {
  const { state, data, rng } = match;
  match.turnCount += 1;
  if (match.turnCount > 1) match.firstPicker = other(match.firstPicker);
  startTurn(state, data, { rng, firstPicker: SIDES[match.firstPicker] });
  match.passes = 0;
  match.stack = [];
  match.infoUsed = [new Set(), new Set()];
  match.peeked = [[], []];
  match.cardTurn = match.firstPicker;
  if (match.rerollUsed[match.firstPicker]) startCards(match);
  else setPhase(match, 'reveal');
}

function startCards(match) {
  setPhase(match, 'card');
  autoPass(match);
}

/** 쓸 카드가 없는 게 겉으로 드러나는 경우(손패 0장, 즉시 선택 사용)는 자동으로 넘긴다. */
function autoPass(match) {
  while (match.phase === 'card') {
    const who = SIDES[match.cardTurn];
    if (match.state[who].hand.length && !match.state.turn.locked[who]) return;
    passTurn(match);
  }
}

function passTurn(match) {
  match.passes += 1;
  if (match.passes >= 2) {
    setPhase(match, 'pick');
    autoPick(match);
    return;
  }
  match.cardTurn = other(match.cardTurn);
  match.deadline = match.now() + RULES.time.card;
}

/** 고를 잔이 하나도 없으면 건너뛴다. 모두 골랐으면 마신다. */
function autoPick(match) {
  if (nextPicker(match.state)) return;
  drink(match);
}

function drink(match) {
  const { state, rng } = match;
  const info = drinkAndResolve(state, { rng });
  match.lastResult = { drunk: [info.drunk.player, info.drunk.opponent], gained: [info.gained.player, info.gained.opponent], outcome: info.outcome };
  emit(match, { kind: 'drink', ...match.lastResult });
  const winner = info.outcome.endsWith('win') ? 0 : info.outcome.endsWith('lose') ? 1 : null;
  if (winner !== null) {
    match.wins[winner] += 1;
    if (info.outcome.startsWith('overkill')) match.overkill[winner] = true;
  }
  if (info.outcome !== 'continue') emit(match, { kind: 'round', winner, round: match.round });
  setPhase(match, 'result');
}

function afterResult(match) {
  const champion = match.wins.findIndex((w) => w >= RULES.winsNeeded);
  if (champion >= 0) {
    finish(match, champion, 'normal');
    return;
  }
  if (match.state.result) nextRound(match);
  beginTurn(match);
}

function finish(match, winner, reason) {
  match.over = true;
  match.winner = winner;
  match.reason = reason;
  match.phase = 'over';
  match.deadline = 0;
  emit(match, { kind: 'over', winner, reason });
}

/** 기권·이탈. */
export function forfeit(match, loser, reason = 'forfeit') {
  if (!match.over) finish(match, other(loser), reason);
}

function reqMet(match, i, entry) {
  const card = match.data.cards[cardIdOf(entry)];
  const side = match.state[SIDES[i]];
  return effectiveLevel(card, 1, side.intox, 0, maxOf(match.state, SIDES[i])) > 0;
}

/** 지금 반응으로 쓸 수 있는 손패 번호. */
export function reactable(match, i) {
  if (match.phase !== 'react' || match.cardTurn !== i) return [];
  const top = match.stack.at(-1);
  const nullifies = match.stack.filter((s) => s.cardId === 'nullify').length;
  return match.state[SIDES[i]].hand
    .map((entry, index) => {
      const id = cardIdOf(entry);
      if (id === 'nullify' && nullifies < RULES.maxChain && reqMet(match, i, entry)) return index;
      if (id === 'reflect' && match.stack.length === 1 && REFLECTABLE.includes(top.cardId) && reqMet(match, i, entry)) return index;
      return -1;
    })
    .filter((index) => index >= 0);
}

/** 지금 카드 단계에서 쓸 수 있으면 단계, 아니면 0. */
export function cardLevel(match, i, index) {
  if (match.phase !== 'card' || match.cardTurn !== i) return 0;
  const who = SIDES[i];
  const entry = match.state[who].hand[index];
  if (!entry) return 0;
  const card = match.data.cards[cardIdOf(entry)];
  if (card.category === 'info' && match.infoUsed[i].has(cardIdOf(entry))) return 0;
  return usableLevel(match.state, match.data, who, index);
}

function declare(match, i, { index, target = null, face = null, discard = [] }) {
  const level = cardLevel(match, i, index);
  if (!level) throw new Error('지금은 쓸 수 없는 카드입니다');
  const who = SIDES[i];
  const turn = match.state.turn;
  const cardId = cardIdOf(match.state[who].hand[index]);
  const card = match.data.cards[cardId];
  if (card.target === 'glass' && !turn.glasses[target]) throw new Error('잔을 골라야 합니다');
  if (cardId === 'coin' && face !== 'water' && face !== 'spirit') throw new Error('동전의 면이 필요합니다');

  removeFromHand(match.state, who, index);
  turn.used[who] += 1;
  if (card.instant) turn.locked[who] = true;
  if (card.category === 'info') match.infoUsed[i].add(cardId);
  match.passes = 0;
  match.stack = [{ by: i, cardId, level, target: card.target === 'glass' ? target : null, face, discard }];
  openReaction(match, other(i));
  emit(match, { kind: 'card', by: i, cardId, level, target: match.stack[0].target });
  skipReaction(match);
}

function openReaction(match, responder) {
  match.cardTurn = responder;
  setPhase(match, 'react');
}

function react(match, i, index) {
  if (!reactable(match, i).includes(index)) throw new Error('지금은 쓸 수 없는 카드입니다');
  const who = SIDES[i];
  const cardId = cardIdOf(match.state[who].hand[index]);
  removeFromHand(match.state, who, index);
  match.stack.push({ by: i, cardId, level: 1 });
  emit(match, { kind: 'card', by: i, cardId, level: 1, target: null, reaction: true });
  openReaction(match, other(i));
  skipReaction(match);
}

/** 손패가 없는 쪽은 반응할 수 없다는 것이 드러나 있으므로 기다리지 않는다. */
function skipReaction(match) {
  if (!match.state[SIDES[match.cardTurn]].hand.length) resolveStack(match);
}

/** 반응 연쇄를 위에서부터 풀고, 살아남으면 원래 카드 효과를 적용한다. */
function resolveStack(match) {
  const stack = match.stack;
  const alive = stack.map(() => true);
  let reflected = false;
  for (let k = stack.length - 1; k > 0; k--) {
    if (!alive[k]) continue;
    if (stack[k].cardId === 'nullify') alive[k - 1] = false;
    else if (stack[k].cardId === 'reflect') reflected = true;
  }
  const play = stack[0];
  match.stack = [];
  if (alive[0]) applyCard(match, play, reflected);
  else emit(match, { kind: 'nullified', by: play.by, cardId: play.cardId });

  match.cardTurn = other(play.by);
  setPhase(match, 'card');
  autoPass(match);
}

function applyCard(match, play, reflected) {
  const { state, data, rng } = match;
  const { by, cardId, level, target, face, discard } = play;
  const i = reflected ? other(by) : by;
  const who = SIDES[i];
  const foeSide = state[SIDES[other(by)]];
  const card = data.cards[cardId];
  const result = { kind: 'effect', by, cardId, reflected };

  if (reflected) emit(match, { kind: 'reflected', by, cardId });
  if (cardId === 'peek') {
    match.peeked[by] = shuffle(foeSide.hand, rng).slice(0, 2);
  } else if (cardId === 'full_peek') {
    match.peeked[by] = [...foeSide.hand];
  } else if (cardId === 'confiscate') {
    if (foeSide.hand.length) removeFromHand(state, SIDES[other(by)], Math.floor(rng() * foeSide.hand.length));
  } else if (cardId === 'purge') {
    let count = 2;
    const seen = [...match.peeked[by]];
    for (const id of discard.slice(0, 2)) {
      const known = seen.indexOf(id);
      const at = foeSide.hand.indexOf(id);
      if (known < 0 || at < 0) continue;
      seen.splice(known, 1);
      foeSide.hand.splice(at, 1);
      count -= 1;
    }
    while (count-- > 0 && foeSide.hand.length) foeSide.hand.splice(Math.floor(rng() * foeSide.hand.length), 1);
  } else if (cardId === 'swap_order') {
    state.turn.order.reverse();
  } else if (cardId === 'shuffle_again') {
    state.turn.glasses = shuffle(state.turn.glasses, rng);
    state.turn.known = { player: {}, opponent: {} };
  } else if (cardId === 'blessing' && reflected) {
    // 되받아친 축복은 원래 사용자가 마시는 취기를 그만큼 늘린다.
    state.turn.mods[SIDES[by]].gainMult = card.levels[level - 1].mult;
  } else {
    const before = state[who].maxPenalty;
    Object.assign(result, effects[cardId]({
      state, who, self: state[who], params: card.levels[level - 1], level, target, face, data, rng,
    }));
    if (state[who].maxPenalty !== before) {
      state[who][who === 'player' ? 'maxIntox' : 'max'] -= state[who].maxPenalty;
      state[who].maxPenalty = 0;
    }
  }
  // 확인 결과와 동전 면은 쓴 사람에게만 알린다.
  const secret = {};
  if (result.seen) secret.seen = result.seen.map((g) => ({ glass: g, abv: state.turn.known[who][g].abv }));
  if (result.face) secret.face = result.face;
  delete result.seen;
  delete result.face;
  emit(match, { ...result, private: { [i]: secret } });
}

/** DESIGN 5.5 형식(cardId, 잔의 index)을 손패 번호와 잔 목록으로 바꾼다. */
function normalize(match, i, input) {
  if ((input.type === 'play_card' || input.type === 'react') && input.cardId) {
    const index = match.state[SIDES[i]].hand.findIndex((e) => e === input.cardId || cardIdOf(e) === input.cardId);
    return { ...input, index };
  }
  if (input.type === 'pick_glass' && !input.indices) return { ...input, indices: [input.index] };
  return input;
}

/** 플레이어 i 의 조작. 잘못된 조작은 Error 를 던진다. */
export function act(match, i, input) {
  if (match.over) throw new Error('끝난 매치입니다');
  const message = normalize(match, i, input);
  const { type } = message;
  if (type === 'surrender') return forfeit(match, i);
  if (match.phase === 'reveal') {
    if (i !== match.firstPicker) throw new Error('선 플레이어만 할 수 있습니다');
    if (type === 'use_reroll') {
      match.rerollUsed[i] = true;
      rerollBottles(match.state, match.data, { rng: match.rng });
      emit(match, { kind: 'reroll', by: i });
    } else if (type !== 'pass') throw new Error('지금은 할 수 없습니다');
    return startCards(match);
  }
  if (match.phase === 'card') {
    if (i !== match.cardTurn) throw new Error('차례가 아닙니다');
    if (type === 'pass') {
      passTurn(match);
      return autoPass(match);
    }
    if (type === 'play_card') return declare(match, i, message);
    throw new Error('지금은 할 수 없습니다');
  }
  if (match.phase === 'react') {
    if (i !== match.cardTurn) throw new Error('차례가 아닙니다');
    if (type === 'pass') return resolveStack(match);
    if (type === 'react') return react(match, i, message.index);
    throw new Error('지금은 할 수 없습니다');
  }
  if (match.phase === 'pick' && type === 'pick_glass') {
    const who = SIDES[i];
    const smash = !!match.state.turn.mods[who].smash;
    pickGlasses(match.state, who, message.indices);
    emit(match, { kind: 'pick', by: i, indices: message.indices, smash });
    match.deadline = match.now() + RULES.time.pick;
    return autoPick(match);
  }
  throw new Error('지금은 할 수 없습니다');
}

/** 제한 시간이 지났을 때의 기본 행동. */
export function timeout(match) {
  if (match.over) return;
  if (match.phase === 'reveal' || match.phase === 'card' || match.phase === 'react') {
    act(match, match.phase === 'reveal' ? match.firstPicker : match.cardTurn, { type: 'pass' });
  } else if (match.phase === 'pick') {
    const who = nextPicker(match.state);
    const i = SIDES.indexOf(who);
    act(match, i, { type: 'pick_glass', indices: randomPick(match.state, who, match.rng) });
  } else if (match.phase === 'result') {
    afterResult(match);
  }
}

/** 지금 행동해야 하는 쪽. 없으면 null. */
export function actor(match) {
  if (match.phase === 'reveal') return match.firstPicker;
  if (match.phase === 'card' || match.phase === 'react') return match.cardTurn;
  if (match.phase === 'pick') return SIDES.indexOf(nextPicker(match.state));
  return null;
}

/** 플레이어 i 가 볼 수 있는 정보만 담는다. */
export function viewFor(match, i) {
  const { state } = match;
  const turn = state.turn;
  const me = SIDES[i];
  const you = state[me];
  const opp = state[SIDES[other(i)]];
  const rel = (j) => (j === null || j === undefined ? null : j === i ? 'you' : 'opp');
  const pub = (s, who, j) => ({
    intox: s.intox, max: maxOf(state, who), roundWins: match.wins[j], statuses: s.statuses,
  });
  const events = match.events.map(({ private: secret, ...e }) => ({
    ...e,
    ...(e.by !== undefined ? { by: rel(e.by) } : {}),
    ...(e.winner !== undefined ? { winner: rel(e.winner) } : {}),
    ...(e.drunk ? { drunk: [e.drunk[i], e.drunk[other(i)]], gained: [e.gained[i], e.gained[other(i)]] } : {}),
    ...(secret?.[i] ?? {}),
  }));
  return {
    type: 'state',
    phase: match.phase,
    round: match.round,
    turn: match.turnCount,
    deadline: match.deadline,
    remainingMs: match.deadline ? Math.max(0, match.deadline - match.now()) : 0,
    you: {
      ...pub(you, me, i),
      hand: you.hand,
      levels: you.hand.map((_, k) => cardLevel(match, i, k)),
      reactable: reactable(match, i),
    },
    opp: { ...pub(opp, SIDES[other(i)], other(i)), handCount: opp.hand.length },
    bottles: turn.bottles,
    glasses: turn.glasses.map((g, k) => ({
      // 마신 뒤에는 마신 잔의 내용이 모두에게 공개된다.
      known: (turn.done && g.takenBy && g.takenBy !== 'broken' ? g : turn.known[me][k])?.abv ?? null,
      drink: (turn.done && g.takenBy && g.takenBy !== 'broken' ? g : turn.known[me][k])?.drink ?? null,
      takenBy: g.takenBy === 'broken' ? 'broken' : g.takenBy ? rel(SIDES.indexOf(g.takenBy)) : null,
    })),
    firstPicker: rel(SIDES.indexOf(turn.order[0])),
    toAct: rel(actor(match)),
    pickCount: match.phase === 'pick' && actor(match) === i ? pickCount(state, me) : 0,
    pickable: match.phase === 'pick' ? pickable(state, me) : [],
    smash: !!turn.mods[me].smash,
    canReroll: match.phase === 'reveal' && match.firstPicker === i,
    peeked: match.peeked[i],
    pending: match.phase === 'react' ? { by: rel(match.stack.at(-1).by), cardId: match.stack.at(-1).cardId } : null,
    over: match.over ? { winner: rel(match.winner), reason: match.reason } : null,
    events,
  };
}
