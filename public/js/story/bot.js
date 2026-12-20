// 경쟁 모드의 AI 연습 상대. 서버(MatchRoom)에서 돈다.
import { cryptoRng, pickOne } from '../core/rng.js';
import { cardIdOf } from '../core/cards.js';
import { SIDES } from '../core/rules.js';
import { actor, cardLevel, reactable } from '../core/match.js';
import { aiPick, decide } from './ai.js';

const CFG = { weak: 0.6, strong: 0, cardUse: 0.8, cooloffAt: 0.65 };

/** 봇(i)이 지금 할 행동. */
export function botMessage(match, i, rng = cryptoRng) {
  const who = SIDES[i];
  if (actor(match) !== i) return null;
  if (match.phase === 'react') {
    const options = reactable(match, i);
    return options.length && rng() < 0.4 ? { type: 'react', index: options[0] } : { type: 'pass' };
  }
  if (match.phase === 'pick') return { type: 'pick_glass', indices: aiPick(match.state, who, CFG, rng) };
  if (match.phase !== 'card') return { type: 'pass' };

  const hand = match.state[who].hand;
  const usable = hand.map((entry, index) => ({ id: cardIdOf(entry), index, level: cardLevel(match, i, index) })).filter((o) => o.level);
  if (usable.length && rng() < CFG.cardUse) {
    const { id, index, level } = pickOne(usable, rng);
    let choice = decide(match.state, match.data, who, id, level, CFG, rng);
    if (!choice && ['peek', 'full_peek', 'confiscate', 'purge', 'swap_order', 'shuffle_again'].includes(id)) {
      choice = rng() < 0.5 ? {} : null;
    }
    if (choice) return { type: 'play_card', index, ...choice };
  }
  return { type: 'pass' };
}

