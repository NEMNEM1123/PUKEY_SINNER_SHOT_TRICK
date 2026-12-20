import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createRound, startTurn, playCard, usableLevel, pickCount, pickable, pickGlasses, nextPicker, drinkAndResolve,
} from '../public/js/core/rules.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url)));
const data = { drinks: load('drinks'), cards: load('cards') };
const low = () => 0;
const high = () => 0.999;

function setup(card, level, { intox, max = 60 } = {}) {
  const state = createRound({
    player: { maxIntox: max, handMax: 7, hand: [card], cardMaxLevel: { [card]: level } },
    opponent: { id: 'x', max: 200 },
  });
  startTurn(state, data, { rng: high });
  state.turn.glasses.forEach((g, i) => { g.abv = [5, 5, 1][i]; });
  const req = data.cards[card].levels[level - 1].req;
  state.player.intox = intox ?? (data.cards[card].relativeToMax ? max + req : req);
  return state;
}

/** 단테는 first, 상대는 남은 잔을 차례대로 고르고 마신다. */
function finish(state, first = [0], rng = high) {
  while (nextPicker(state)) {
    const who = nextPicker(state);
    const open = pickable(state, who);
    pickGlasses(state, who, who === 'player' ? first : open.slice(0, pickCount(state, who)));
  }
  return drinkAndResolve(state, { rng });
}

test('모든 카드의 모든 단계: 필요 취기에서 그 단계가 발동한다', () => {
  for (const [id, card] of Object.entries(data.cards)) {
    if (card.special) continue;
    for (let lv = 1; lv <= card.levels.length; lv++) {
      const state = setup(id, lv);
      assert.equal(usableLevel(state, data, 'player', 0), lv, `${id} Lv.${lv}`);
      state.player.intox -= 1;
      assert.equal(usableLevel(state, data, 'player', 0), lv - 1, `${id} Lv.${lv} 미달`);
    }
  }
});

test('축복: ×2~×5, 중첩, 상한 99', () => {
  for (let lv = 1; lv <= 4; lv++) {
    const s = setup('blessing', lv);
    playCard(s, data, 'player', 0, { target: 0 });
    assert.equal(s.turn.glasses[0].abv, 5 * (lv + 1));
  }
  const s = setup('blessing', 4);
  s.player.hand.push('blessing', 'blessing');
  for (let i = 0; i < 3; i++) playCard(s, data, 'player', 0, { target: 0 });
  assert.equal(s.turn.glasses[0].abv, 99);
});

test('착란의 종: 성공하면 상대가 두 잔, 실패율 적용', () => {
  const ok = setup('bell', 1);
  assert.equal(playCard(ok, data, 'player', 0, { rng: high }).success, true);
  assert.equal(pickCount(ok, 'opponent'), 2);
  finish(ok);
  assert.equal(ok.opponent.intox, 6);
  assert.equal(playCard(setup('bell', 1), data, 'player', 0, { rng: low }).success, false);
  assert.equal(playCard(setup('bell', 4), data, 'player', 0, { rng: low }).success, true);
});

test('잔 깨기: 마시지 않고, 단계에 따라 다음 턴 확인 카드', () => {
  const expected = [0, 1, 1, 2];
  for (let lv = 1; lv <= 4; lv++) {
    const s = setup('smash', lv);
    const before = s.player.intox;
    playCard(s, data, 'player', 0);
    finish(s, [0], low);
    assert.equal(s.turn.glasses[0].takenBy, 'broken');
    assert.equal(s.player.intox, before);
    startTurn(s, data, { rng: high });
    assert.equal(s.player.hand.filter((c) => c === 'check').length, expected[lv - 1], `Lv.${lv}`);
  }
});

test('도핑과 강화 앰플: 마신 잔 수만큼 받고, 2턴 동안 잔당 감소', () => {
  const s = setup('doping', 3);
  playCard(s, data, 'player', 0);
  finish(s);
  assert.deepEqual(s.player.hand, ['ampoule:3']);
  startTurn(s, data, { rng: high });
  s.turn.glasses.forEach((g) => { g.abv = 5; });
  const start = s.player.intox;
  assert.equal(usableLevel(s, data, 'player', 0), 3);
  playCard(s, data, 'player', 0);
  finish(s);
  assert.equal(s.player.intox, start + 2);
  assert.equal(s.player.statuses[0].turns, 1);
});

test('천국지옥: 잔을 해장수나 원액으로 바꾼다', () => {
  for (const [face, abv] of [['water', -3], ['spirit', 9]]) {
    const s = setup('coin', 1);
    playCard(s, data, 'player', 0, { target: 1, face });
    assert.equal(s.turn.glasses[1].abv, abv);
    assert.equal(s.turn.known.player[1].drink, face);
  }
});

test('입맞춤 떠넘기기: 내 증가분이 상대에게, 확인 0~3장', () => {
  for (let lv = 1; lv <= 4; lv++) {
    const s = setup('kiss', lv);
    const before = s.player.intox;
    playCard(s, data, 'player', 0);
    finish(s);
    assert.equal(s.player.intox, before);
    assert.equal(s.opponent.intox, 10);
    startTurn(s, data, { rng: high });
    assert.equal(s.player.hand.filter((c) => c === 'check').length, lv - 1);
  }
});

test('리셋 샷: 손패 교체, MAX 는 확인 추가', () => {
  const s = setup('reset', 4);
  s.player.hand.push('cooloff', 'cooloff');
  playCard(s, data, 'player', 0, { rng: low });
  assert.deepEqual(s.player.hand, ['check', 'check', 'check']);
});

test('손패 한도: 넘치는 카드는 받지 않는다', () => {
  const s = setup('doping', 1);
  s.player.handMax = 1;
  playCard(s, data, 'player', 0);
  s.turn.mods.player.drinks = 2;
  finish(s, [0, 1]);
  assert.equal(s.player.hand.length, 1);
});
