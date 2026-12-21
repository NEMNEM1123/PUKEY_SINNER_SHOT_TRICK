// 스토리 진행과 성장. DOM 을 쓰지 않는다. meta 가 저장되는 값이다.
import { cryptoRng, pickOne } from '../core/rng.js';

export const BASIC_CARDS = ['check', 'double', 'cooloff'];
export const MAX_LEVEL = 20;
export const BASE_INTOX = 25;
export const BASE_HAND = 3;
/** 마신 잔마다 경쟁 전용 카드가 대신 나올 확률. */
const RANKED_CHANCE = 0.15;
/** 단테가 받는 기본 카드의 비율: 확인 75 : 두 잔 10 : 쿨다운 5 (= 15 : 2 : 1). */
const PLAYER_BASICS = [...Array(15).fill('check'), 'double', 'double', 'cooloff'];
export const MAX_ENKEPHALIN = 999;

export const addEnkephalin = (meta, amount) => {
  meta.enkephalin = Math.min(MAX_ENKEPHALIN, meta.enkephalin + amount);
};
export const ENDINGS = {
  normal: '정상 귀환',
  spring_out: '태엽 고갈',
  clockwork: '태엽에 먹힌 단테',
};

/** 난이도 표(data/difficulty.json)에서 이 저장의 난이도를 찾는다. 표가 없거나 모르는 값이면 보통. */
export function difficultyOf(meta, data) {
  const levels = data?.difficulty?.levels;
  if (!levels) return { oppMax: 1, reward: 1, springs: 0, playerMax: 0 };
  return levels[meta.difficulty] ?? levels[data.difficulty.default];
}

const freshStory = () => ({ canto: 1, round: 1, fragments: 0, springsUsed: 0, lost: false, talked: false, overkillRounds: 0, seen: [] });

/** 새로하기: 칸토 진행만 처음으로. 레벨, 엔케팔린, 해금은 남는다. 난이도를 고르면 바꾼다. */
export function newStory(meta, difficulty = meta.difficulty) {
  meta.story = freshStory();
  meta.difficulty = difficulty;
}

export function newMeta() {
  return {
    v: 1,
    updatedAt: 0,
    level: 1,
    xp: 0,
    enkephalin: 100,
    difficulty: 'normal',
    overkillWins: 0,
    story: freshStory(),
    shop: { shelf: [], bought: [], pendingOneRound: [], hasNew: false, stockCount: 0 },
    notes: [],
    beaten: [],
    endings: [],
    overkillClears: [],
  };
}

/** 저장본에 빠진 항목이 있으면 기본값으로 채운다. */
export function loadMeta(raw) {
  const base = newMeta();
  if (!raw || typeof raw !== 'object') return base;
  const meta = { ...base, ...raw, story: { ...base.story, ...raw.story }, shop: { ...base.shop, ...raw.shop } };
  meta.enkephalin = Math.min(MAX_ENKEPHALIN, meta.enkephalin);
  return meta;
}

export const xpToNext = (level) => 8 + 2 * level;
export const springMaxFor = (level) => [3, 6, 10].filter((l) => level >= l).length;
export const startCardsFor = (level) => [6, 15].filter((l) => level >= l).length;
/** 이 저장의 태엽 총수: 레벨로 얻는 수에 난이도 보정을 더한다. 레벨 3 전에는 보정도 없다. */
export const springTotal = (meta, data) =>
  springMaxFor(meta.level) ? Math.max(0, springMaxFor(meta.level) + difficultyOf(meta, data).springs) : 0;
export const springsLeft = (meta, data) => Math.max(0, springTotal(meta, data) - meta.story.springsUsed);

/** 마신 도수만큼 경험치. 오른 레벨 수를 돌려준다. */
export function addXp(meta, amount) {
  let ups = 0;
  if (meta.level >= MAX_LEVEL) return 0;
  meta.xp += Math.max(0, amount);
  while (meta.level < MAX_LEVEL && meta.xp >= xpToNext(meta.level)) {
    meta.xp -= xpToNext(meta.level);
    meta.level += 1;
    ups += 1;
  }
  return ups;
}

const owned = (meta, prefix) => meta.shop.bought.filter((id) => id.startsWith(prefix)).length;

/** 손패 한도: 기본 3장, 상점의 '손패 확장'으로 늘린다. */
export const handMaxFor = (meta) => BASE_HAND + owned(meta, 'pouch_');

/** 다음 라운드에 적용되는 단테의 능력치. */
export function playerSetup(meta, data, rng = cryptoRng) {
  const pending = meta.shop.pendingOneRound;
  const sins = Object.keys(data.drinks).filter((id) => data.drinks[id].sin && meta.shop.bought.includes(`${id}_1`));
  const cardMaxLevel = {};
  for (const c of BASIC_CARDS) cardMaxLevel[c] = 1 + owned(meta, 'lost_');
  for (const sin of sins) {
    cardMaxLevel[data.drinks[sin].card] = [1, 2, 3, 4].filter((t) => meta.shop.bought.includes(`${sin}_${t}`)).length;
  }
  const cursed = meta.shop.bought.filter((id) => id.startsWith('cursed_'));
  const maxIntox = BASE_INTOX + (meta.level - 1) + 5 * owned(meta, 'persona_')
    + cursed.reduce((s, id) => s + data.shop.items[id].bonus, 0) + difficultyOf(meta, data).playerMax;
  const deck = [...PLAYER_BASICS, ...sins.map((s) => data.drinks[s].card)];
  const handMax = handMaxFor(meta);
  const startCount = Math.min(handMax, startCardsFor(meta.level) + (pending.includes('ampoule_start_card') ? 1 : 0));
  // 확인 한 장은 언제나 들고 시작한다.
  const hand = ['check', ...Array.from({ length: startCount }, () => pickOne(deck, rng))].slice(0, handMax);
  // 병 후보: 도수 1 인 뒷골목 맥주를 네 번, 도수 5 인 둥지 위스키는 한 번만 넣는다.
  const pool = [...Array(4).fill('house_light'), 'house_strong', ...sins];
  for (const sin of sins) if (pending.includes(`${sin}_5`)) pool.push(sin, sin, sin);

  return {
    player: {
      maxIntox, handMax, hand, cardMaxLevel, deck, basicCards: PLAYER_BASICS, chooseDiscard: true,
      rankedCards: Object.keys(data.cards_ranked), rankedChance: RANKED_CHANCE,
      reqBonus: pending.includes('ampoule_req_minus') ? 3 : 0,
    },
    pool,
    freeRerollsPerTurn: 1 + cursed.length,
    bonusRerolls: pending.includes('ampoule_free_reroll') ? 2 : 0,
    rewardDouble: pending.includes('ampoule_reward_double'),
  };
}

export function opponentSetup(data, id, round, meta = null) {
  const cfg = data.opponents[id];
  const scale = meta ? difficultyOf(meta, data).oppMax : 1;
  const cardMaxLevel = {};
  for (const card of Object.keys(data.cards)) cardMaxLevel[card] = cfg.cardLevel;
  return {
    id,
    max: Math.max(1, Math.round(cfg.max[round - 1] * scale)),
    handMax: cfg.handMax,
    cardMaxLevel,
    basicCards: [...BASIC_CARDS, ...cfg.extraCards],
    deck: [...BASIC_CARDS, ...cfg.extraCards],
  };
}

export const opponentForCanto = (data, canto) =>
  Object.keys(data.opponents).find((id) => data.opponents[id].canto === canto);

/** 무료 교체를 다 쓰면 10, 20, 30 … 으로 오른다. */
export function rerollCost(paidSoFar, raiseStakes) {
  return 10 * (paidSoFar + 1) * (raiseStakes ? 2 : 1);
}

/** 상대가 다음 턴에 꺼낼 규칙. */
export function drawRule(data, cfg, { canto, round, used = [], exclude = null }, rng = cryptoRng) {
  const pool = [...cfg.rules, ...data.rules.common].filter((id) => {
    if (id === exclude) return false;
    if (id === 'calculated_conclusion') return canto === 6 && round === 3 && !used.includes(id);
    if (id === 'retreat') return !used.includes(id);
    return true;
  });
  return pickOne(pool, rng);
}

/** 칸토가 오르면 60, 같은 칸토에서 라운드가 오르면 20 씩 더 준다. */
export function roundReward(canto, round, { overkill, doubles = 1, scale = 1 }) {
  const base = 120 + 60 * (canto - 1) + 20 * (round - 1);
  return Math.round(base * (overkill ? 1.5 : 1) * doubles * scale);
}

/** 라운드 승리 처리. */
export function winRound(meta, data, { overkill }) {
  const s = meta.story;
  s.lost = false;
  s.talked = false;
  if (overkill) {
    meta.overkillWins += 1;
    s.overkillRounds += 1;
  }
  if (s.round < 3) {
    s.round += 1;
    return { cantoCleared: false, ending: null };
  }
  const id = opponentForCanto(data, s.canto);
  if (!meta.beaten.includes(id)) meta.beaten.push(id);
  meta.shop.opened = true; // 칸토 1을 넘긴 적이 있다 (상점 입고 조건)
  if (s.overkillRounds >= 3 && !meta.overkillClears.includes(id)) meta.overkillClears.push(id);
  s.fragments += 1;
  s.round = 1;
  s.overkillRounds = 0;
  if (s.canto < 6) {
    s.canto += 1;
    return { cantoCleared: true, ending: null };
  }
  const cursed = meta.shop.bought.filter((b) => b.startsWith('cursed_')).length;
  const ending = cursed === 3 ? 'clockwork' : 'normal';
  if (!meta.endings.includes(ending)) meta.endings.push(ending);
  meta.story = freshStory();
  return { cantoCleared: true, ending };
}

/** 라운드 패배 처리. 태엽이 있으면 같은 라운드 재도전, 없으면 게임 오버: 전부 처음부터. */
export function loseRound(meta, data) {
  const s = meta.story;
  s.talked = false;
  s.overkillRounds = 0;
  if (springsLeft(meta, data) > 0) {
    s.springsUsed += 1;
    s.lost = true;
    return { gameOver: false };
  }
  if (!meta.endings.includes('spring_out')) meta.endings.push('spring_out');
  // 레벨과 최대 취기만 가져간다. 최대 취기를 올린 상품(인격 조각, 저주받은 태엽)은 산 채로 둔다.
  // 그 밖에는 모두 지우고, 지금까지의 기록(엔딩, 이긴 상대)만 남는다.
  const { level, endings, beaten, overkillClears, difficulty } = meta;
  const bought = meta.shop.bought.filter((id) => id.startsWith('persona_') || id.startsWith('cursed_'));
  Object.assign(meta, newMeta(), { level, endings, beaten, overkillClears, difficulty });
  meta.shop.bought = bought;
  meta.story.lost = true;
  return { gameOver: true };
}
