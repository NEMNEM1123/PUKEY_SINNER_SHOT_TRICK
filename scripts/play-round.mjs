// 콘솔에서 한 라운드를 자동으로 진행한다: npm run round
import { readFileSync } from 'node:fs';
import {
  createRound, startTurn, playCard, usableLevel, pickGlasses,
  randomPick, nextPicker, drinkAndResolve, SIDES,
} from '../public/js/core/rules.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url)));
const data = { drinks: load('drinks'), cards: load('cards') };
const NAMES = { player: '단테', opponent: '돈키호테' };
const RESULTS = {
  win: '승리', overkill_win: '오버킬 승리', lose: '패배', overkill_lose: '오버킬 패배', draw: '무승부 (재대결)',
};

const state = createRound({
  player: { maxIntox: 15, handMax: 2 },
  opponent: { id: 'don_quixote', max: 6 },
});

while (!state.result) {
  const turn = startTurn(state, data);
  console.log(`\n[턴 ${state.turnNumber}] 병: ${turn.bottles.map((id) => `${data.drinks[id].name}(${data.drinks[id].abv})`).join(', ')}`);
  for (const who of SIDES) {
    if (turn.drawn[who].length) console.log(`${NAMES[who]} 드로우: ${turn.drawn[who].map((id) => data.cards[id].name).join(', ')}`);
    for (let i = state[who].hand.length - 1; i >= 0; i--) {
      const id = state[who].hand[i];
      if (!id || !usableLevel(state, data, who, id)) continue;
      const used = playCard(state, data, who, i, { target: Math.floor(Math.random() * 3) });
      console.log(`${NAMES[who]} 카드: ${data.cards[id].name} Lv.${used.level}`);
    }
  }
  while (nextPicker(state)) {
    const who = nextPicker(state);
    const chosen = randomPick(state, who);
    pickGlasses(state, who, chosen);
    console.log(`${NAMES[who]} 선택: ${chosen.map((i) => `${i + 1}번 잔`).join(', ')}`);
  }
  const { gained } = drinkAndResolve(state);
  for (const who of SIDES) {
    const max = who === 'player' ? state.player.maxIntox : state.opponent.max;
    console.log(`${NAMES[who]} 취기 +${gained[who]} → ${state[who].intox}/${max}`);
  }
}
console.log(`\n결과: ${RESULTS[state.result]}`);
