import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createRound, startTurn, playCard, usableLevel, pickCount, pickGlasses,
  randomPick, nextPicker, drinkAndResolve, resolve,
} from '../public/js/core/rules.js';
import { effectiveLevel, cardForDrink } from '../public/js/core/cards.js';
import { drawBottles, pourGlasses } from '../public/js/core/drinks.js';
import { cryptoRng } from '../public/js/core/rng.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url)));
const data = { drinks: load('drinks'), cards: load('cards') };
const rng0 = () => 0;
const rng99 = () => 0.999;

function setup({ hand = [], intox = 0, levels = {} } = {}) {
  const state = createRound({
    player: { maxIntox: 30, handMax: 5, hand, cardMaxLevel: levels },
    opponent: { id: 'don_quixote', max: 30 },
  });
  startTurn(state, data, { rng: rng99 });
  state.player.intox = intox;
  return state;
}

/** 잔 내용을 지정한다. */
function glasses(state, ...abvs) {
  state.turn.glasses.forEach((g, i) => { g.abv = abvs[i]; });
}

test('판정: 딱 맞아도 토하고, +10 이상은 오버킬', () => {
  const r = (p, o, rules) => resolve({ intox: p, maxIntox: 15 }, { intox: o, max: 6 }, rules);
  assert.equal(r(14, 5), 'continue');
  assert.equal(r(15, 0), 'lose');
  assert.equal(r(25, 0), 'overkill_lose');
  assert.equal(r(0, 6), 'win');
  assert.equal(r(0, 15), 'win');
  assert.equal(r(0, 16), 'overkill_win');
  assert.equal(r(15, 6), 'draw');
});

test('판정: 계산된 결론은 오버킬이 아니면 최대 −6 으로 되돌린다', () => {
  const o = { intox: 135, max: 130 };
  assert.equal(resolve({ intox: 0, maxIntox: 15 }, o, ['calculated_conclusion']), 'continue');
  assert.equal(o.intox, 124);
});

test('카드 단계: 해금 범위 안에서 문턱을 넘는 가장 높은 단계', () => {
  const { check } = data.cards;
  assert.equal(effectiveLevel(check, 4, 0), 0);
  assert.equal(effectiveLevel(check, 4, 1), 1);
  assert.equal(effectiveLevel(check, 4, 25), 3);
  assert.equal(effectiveLevel(check, 2, 99), 2);
  assert.equal(effectiveLevel(check, 4, 13, 15), 0);
});

test('술: 병 3개, 섞어도 내용은 같다', () => {
  const bottles = drawBottles(['house_light', 'house_strong'], cryptoRng);
  assert.equal(bottles.length, 3);
  const poured = pourGlasses(bottles, data.drinks, cryptoRng);
  assert.deepEqual(poured.map((g) => g.drink).sort(), [...bottles].sort());
});

test('드로우: 마신 잔마다 1장, 손패 한도를 넘으면 버린다', () => {
  assert.equal(cardForDrink('water', data.drinks, data.cards, rng0), null);
  assert.equal(cardForDrink('house_light', data.drinks, data.cards, rng0), 'check');
  const state = createRound({ player: { maxIntox: 99, handMax: 1 }, opponent: { id: 'x', max: 99 } });
  startTurn(state, data, { rng: rng0 });
  assert.equal(state.player.hand.length, 0);
  pickGlasses(state, 'player', [0]);
  pickGlasses(state, 'opponent', [1]);
  drinkAndResolve(state);
  state.player.lastDrunk.push('house_light');
  startTurn(state, data, { rng: rng0 });
  assert.equal(state.player.hand.length, 1);
  assert.equal(state.opponent.hand.length, 1);
});

test('확인: 고른 잔을 보고, 확률에 따라 하나 더 본다', () => {
  const lv1 = setup({ hand: ['check'], intox: 1 });
  assert.deepEqual(playCard(lv1, data, 'player', 0, { target: 2, rng: rng0 }).seen, [2]);
  assert.deepEqual(lv1.turn.revealed, { player: [2], opponent: [] });
  const lv2 = setup({ hand: ['check'], intox: 13, levels: { check: 2 } });
  assert.equal(playCard(lv2, data, 'player', 0, { target: 2, rng: rng0 }).seen.length, 2);
  assert.equal(lv2.player.hand.length, 0);
});

test('두 잔: 두 잔을 마시고, 이후 카드를 더 쓸 수 없다', () => {
  const state = setup({ hand: ['double', 'cooloff'], intox: 2 });
  glasses(state, 5, 5, 1);
  playCard(state, data, 'player', 0);
  assert.equal(usableLevel(state, data, 'player', 'cooloff'), 0);
  assert.equal(pickCount(state, 'player'), 2);
  pickGlasses(state, 'player', [0, 1]);
  assert.equal(pickCount(state, 'opponent'), 1);
  pickGlasses(state, 'opponent', [2]);
  drinkAndResolve(state);
  assert.equal(state.player.intox, 12);
  assert.equal(state.opponent.intox, 1);
  assert.equal(state.player.lastDrunk.length, 2);
});

test('두 잔: 절반이 걸리면 이번 턴 증가량이 절반', () => {
  const state = setup({ hand: ['double'], intox: 14, levels: { double: 2 } });
  glasses(state, 5, 5, 1);
  playCard(state, data, 'player', 0, { rng: rng0 });
  pickGlasses(state, 'player', [0, 1]);
  pickGlasses(state, 'opponent', [2]);
  drinkAndResolve(state);
  assert.equal(state.player.intox, 19);
});

test('쿨다운: 취기 −8, 최대 취기 감소, 취기는 0 미만이 되지 않는다', () => {
  const state = setup({ hand: ['cooloff'], intox: 5 });
  playCard(state, data, 'player', 0);
  assert.equal(state.player.intox, 0);
  assert.equal(state.player.maxIntox, 27);
});

test('잘못된 조작은 거부한다', () => {
  const state = setup({ hand: ['check'] });
  assert.throws(() => playCard(state, data, 'player', 0, { target: 0 }));
  assert.throws(() => pickGlasses(state, 'opponent', [0]));
  assert.throws(() => pickGlasses(state, 'player', [0, 1]));
  assert.throws(() => drinkAndResolve(state));
  pickGlasses(state, 'player', [0]);
  assert.throws(() => pickGlasses(state, 'opponent', [0]));
});

test('무작위 라운드 500번이 모두 끝까지 돈다', () => {
  for (let n = 0; n < 500; n++) {
    const state = createRound({
      player: { maxIntox: 15, handMax: 2 },
      opponent: { id: 'don_quixote', max: 6 },
    });
    while (!state.result) {
      startTurn(state, data);
      for (const who of ['player', 'opponent']) {
        for (let i = state[who].hand.length - 1; i >= 0; i--) {
          const id = state[who].hand[i];
          if (id && usableLevel(state, data, who, id)) playCard(state, data, who, i, { target: 0 });
        }
      }
      while (nextPicker(state)) {
        const who = nextPicker(state);
        pickGlasses(state, who, randomPick(state, who));
      }
      drinkAndResolve(state);
      assert.ok(state.turnNumber < 100);
    }
  }
});
