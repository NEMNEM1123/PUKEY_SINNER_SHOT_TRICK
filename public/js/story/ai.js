// 상대 AI. DOM 을 쓰지 않으므로 경쟁 모드의 연습 상대로도 쓴다.
// cfg = opponents.json 의 ai: { weak, strong, cardUse, cooloffAt }
import { cryptoRng, pickOne } from '../core/rng.js';
import { cardIdOf } from '../core/cards.js';
import { playCard, usableLevel, pickable, pickCount, maxOf } from '../core/rules.js';

/** AI 가 아는 잔 내용. '파우스트는 알고 있습니다' 때 상대는 전부 안다. */
function knowledge(state, who) {
  const t = state.turn;
  if (who === 'opponent' && t.rules.includes('faust_knows')) return { ...t.glasses };
  return t.known[who];
}

const byAbv = (map) => (a, b) => map[a].abv - map[b].abv;

/** 확률 편향에 따라 모르는 잔을 고른다. 편향은 실제 도수 기준이다 (DESIGN 3.5). */
function biasedPick(state, list, cfg, rng) {
  const sorted = [...list].sort(byAbv(state.turn.glasses));
  const r = rng();
  if (r < cfg.weak) return sorted[0];
  if (r < cfg.weak + cfg.strong) return sorted.at(-1);
  return pickOne(list, rng);
}

export function aiPick(state, who, cfg, rng = cryptoRng) {
  const t = state.turn;
  const known = knowledge(state, who);
  const open = pickable(state, who);
  const average = t.glasses.reduce((s, g) => s + g.abv, 0) / t.glasses.length;
  const chosen = [];
  for (let n = pickCount(state, who); n > 0; n--) {
    const left = open.filter((i) => !chosen.includes(i));
    const seen = left.filter((i) => known[i]).sort(byAbv(known));
    const unseen = left.filter((i) => !known[i]);
    let i;
    if (t.mods[who].smash) {
      // 깨는 잔은 아는 것 중 가장 센 잔, 모르면 아무 잔.
      i = seen.length && known[seen.at(-1)].abv >= average ? seen.at(-1) : pickOne(unseen.length ? unseen : left, rng);
    } else if (seen.length && (!unseen.length || known[seen[0]].abv <= average)) {
      i = seen[0];
    } else {
      i = biasedPick(state, unseen.length ? unseen : left, cfg, rng);
    }
    chosen.push(i);
  }
  return chosen;
}

/** 카드 하나를 지금 쓸지 판단한다. 쓰면 { target, face }, 아니면 null. */
export function decide(state, data, who, id, level, cfg, rng) {
  const side = state[who];
  const t = state.turn;
  const known = knowledge(state, who);
  const max = maxOf(state, who);
  const room = max - side.intox;
  const unknown = [0, 1, 2].filter((i) => !known[i]);
  const abvs = t.glasses.map((g) => g.abv).sort((a, b) => a - b);

  switch (id) {
    case 'check':
      return unknown.length ? { target: pickOne(unknown, rng) } : null;
    case 'cooloff':
      return side.intox / max >= cfg.cooloffAt && side.intox > 0 ? {} : null;
    case 'double': {
      // 센 잔을 알고 있고 나머지 둘을 마셔도 안전하면, 센 잔을 상대에게 남긴다.
      const seen = Object.keys(known).map(Number);
      const worst = seen.find((i) => known[i].abv === abvs[2] && abvs[2] > abvs[1]);
      const meFirst = t.order[0] === who;
      return meFirst && worst !== undefined && abvs[0] + abvs[1] < room ? {} : null;
    }
    case 'blessing': {
      const targets = [0, 1, 2].filter((i) => !known[i] || known[i].abv >= abvs[2]);
      return targets.length ? { target: pickOne(targets, rng) } : null;
    }
    case 'coin': {
      const inDanger = side.intox / max >= 0.6;
      const want = inDanger ? 'water' : 'spirit';
      const skill = [0.55, 0.7, 0.85, 0.95][level - 1];
      const other = want === 'water' ? 'spirit' : 'water';
      return { target: pickOne(unknown.length ? unknown : [0, 1, 2], rng), face: rng() < skill ? want : other };
    }
    case 'smash':
      return abvs[1] >= room ? {} : null;
    case 'bell':
      return {};
    case 'kiss':
      return {};
    case 'doping':
    case 'ampoule':
      return {};
    case 'reset':
      return side.hand.length > 1 ? {} : null;
    default:
      return null;
  }
}

/** 다음에 쓸 카드 { index, choice }. 없으면 null. skipped 에는 이번 턴에 안 쓰기로 한 카드가 쌓인다. */
export function aiNextCard(state, data, who, cfg, skipped, rng = cryptoRng) {
  for (;;) {
    const options = state[who].hand
      .map((entry, index) => ({ entry, index, level: usableLevel(state, data, who, index) }))
      .filter((o) => o.level && !skipped.has(o.entry))
      .sort((a, b) => Number(data.cards[cardIdOf(a.entry)].instant) - Number(data.cards[cardIdOf(b.entry)].instant));
    if (!options.length) return null;
    const { entry, index, level } = options[0];
    const choice = rng() < cfg.cardUse ? decide(state, data, who, cardIdOf(entry), level, cfg, rng) : null;
    if (choice) return { index, choice };
    skipped.add(entry);
  }
}

/** 상대의 카드 사용. 즉시 선택 카드는 마지막에 쓴다. 쓴 카드 목록을 돌려준다. */
export function aiPlayCards(state, data, who, cfg, rng = cryptoRng) {
  const used = [];
  const skipped = new Set();
  for (let guard = 0; guard < 20; guard++) {
    const next = aiNextCard(state, data, who, cfg, skipped, rng);
    if (!next) break;
    used.push(playCard(state, data, who, next.index, { ...next.choice, rng }));
  }
  return used;
}
