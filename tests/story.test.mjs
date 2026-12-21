import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newMeta, addXp, handMaxFor, springMaxFor, playerSetup, opponentSetup, opponentForCanto, drawRule, winRound, loseRound, newStory, rerollCost, roundReward, addEnkephalin, loadMeta, difficultyOf, springsLeft, springTotal } from '../public/js/story/progress.js';
import { restock, buy, cursedOffer } from '../public/js/story/shop.js';
import { aiPlayCards, aiPick } from '../public/js/story/ai.js';
import { createRound, startTurn, nextPicker, pickGlasses, drinkAndResolve, pickCount, discardCard, reactions, playCard } from '../public/js/core/rules.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url)));
const data = Object.fromEntries(['drinks', 'cards', 'cards_ranked', 'opponents', 'rules', 'shop', 'difficulty'].map((n) => [n, load(n)]));
data.cards = { ...data.cards, ...data.cards_ranked };

test('레벨 20 까지: 최대 취기 44, 손패는 기본 3장, 태엽 3', () => {
  const meta = newMeta();
  addXp(meta, 100000);
  assert.equal(meta.level, 20);
  assert.equal(playerSetup(meta, data).player.maxIntox, 44);
  assert.equal(handMaxFor(meta), 3);
  assert.deepEqual([2, 3, 6, 10].map(springMaxFor), [0, 1, 2, 3]);
});

test('상점: 첫 승리에 입고, 색욕·질투 조건, 순서, 구매가 해금에 반영', () => {
  const meta = newMeta();
  restock(meta, data.shop, { overkill: false });
  assert.ok(meta.shop.shelf.length >= 6);
  for (let i = 0; i < 300; i++) {
    meta.shop.shelf = [];
    for (const id of restock(meta, data.shop, { overkill: false })) {
      assert.ok(!['lust_1', 'envy_1', 'persona_1', 'wrath_2', 'lost_2', 'cursed_1'].includes(id), id);
    }
  }
  meta.enkephalin = 999;
  meta.shop.shelf = ['wrath_1', 'lost_1', 'ampoule_req_minus'].map((id) => ({ id, addedAt: 1 }));
  for (const id of ['wrath_1', 'lost_1', 'ampoule_req_minus']) assert.ok(buy(meta, data.shop, id).ok);
  const setup = playerSetup(meta, data);
  assert.ok(setup.pool.includes('wrath'));
  assert.equal(setup.player.cardMaxLevel.smash, 1);
  assert.equal(setup.player.cardMaxLevel.check, 2);
  assert.equal(setup.player.reqBonus, 3);
  assert.equal(meta.enkephalin, 849);
});

test('인격 조각은 드물게, 한 번에 하나만 입고된다', () => {
  const meta = newMeta();
  meta.shop.opened = true;
  const stocked = (roll) => {
    meta.shop.shelf = [];
    return restock(meta, data.shop, { overkill: false }, () => roll).filter((id) => id.startsWith('persona_'));
  };
  assert.deepEqual(stocked(0.01), ['persona_1']);
  assert.deepEqual(stocked(0.06), []);
  meta.shop.shelf = [{ id: 'persona_1', addedAt: 1 }];
  restock(meta, data.shop, { overkill: false }, () => 0.01);
  assert.equal(meta.shop.shelf.filter((s) => s.id.startsWith('persona_')).length, 1);
});

test('저주받은 태엽은 패배 후에만, 진열대는 12칸', () => {
  const meta = newMeta();
  assert.equal(cursedOffer(meta, data.shop), null);
  meta.story.lost = true;
  assert.equal(cursedOffer(meta, data.shop), 'cursed_1');
  for (let i = 0; i < 30; i++) restock(meta, data.shop, { overkill: true });
  assert.ok(meta.shop.shelf.length <= 12);
});

test('태엽이 없으면 전부 처음부터, 있으면 같은 라운드', () => {
  const meta = newMeta();
  meta.enkephalin = 321;
  meta.story.canto = 3;
  meta.level = 2;
  meta.shop.bought = ['wrath_1', 'pouch_1', 'persona_1', 'cursed_1'];
  const maxIntox = playerSetup(meta, data).player.maxIntox;
  meta.beaten = ['don_quixote'];
  meta.owner = 'u1';
  assert.equal(loseRound(meta).gameOver, true);
  assert.deepEqual([meta.story.canto, meta.level, meta.xp, meta.enkephalin], [1, 2, 0, 100]);
  assert.deepEqual(meta.shop.bought, ['persona_1', 'cursed_1']);
  assert.equal(playerSetup(meta, data).player.maxIntox, maxIntox);
  assert.deepEqual([meta.beaten, meta.endings, meta.owner], [['don_quixote'], ['spring_out'], 'u1']);

  addXp(meta, 30);
  assert.ok(springMaxFor(meta.level) >= 1);
  meta.enkephalin = 321;
  Object.assign(meta.story, { canto: 4, round: 2 });
  assert.equal(loseRound(meta).gameOver, false);
  assert.deepEqual([meta.story.canto, meta.story.round, meta.enkephalin], [4, 2, 321]);
});

test('칸토 1~6 을 모두 이기면 엔딩, 저주받은 태엽 3개면 나쁜 엔딩', () => {
  for (const [bought, ending] of [[[], 'normal'], [['cursed_1', 'cursed_2', 'cursed_3'], 'clockwork']]) {
    const meta = newMeta();
    meta.shop.bought = bought;
    let last;
    for (let i = 0; i < 18; i++) last = winRound(meta, data, { overkill: false });
    assert.equal(last.ending, ending);
    assert.equal(meta.beaten.length, 6);
  }
});

test('교체 비용과 규칙 풀', () => {
  assert.deepEqual([rerollCost(0), rerollCost(1), rerollCost(1, true)], [10, 20, 40]);
  const cfg = data.opponents.faust;
  for (let i = 0; i < 200; i++) assert.notEqual(drawRule(data, cfg, { canto: 6, round: 2 }), 'calculated_conclusion');
});

test('모든 상대 × 모든 규칙으로 AI 대 AI 라운드가 끝난다', () => {
  for (let canto = 1; canto <= 6; canto++) {
    const id = opponentForCanto(data, canto);
    const cfg = data.opponents[id];
    for (const rule of Object.keys(data.rules.list)) {
      const meta = newMeta();
      addXp(meta, 100000);
      meta.shop.bought = Object.keys(data.shop.items).filter((i) => !i.startsWith('cursed'));
      const setup = playerSetup(meta, data);
      const state = createRound({ player: setup.player, opponent: opponentSetup(data, id, 3), pool: setup.pool });
      while (!state.result) {
        startTurn(state, data, { rules: [rule] });
        while (state.player.hand.length > state.player.handMax) discardCard(state, 'player', 0);
        aiPlayCards(state, data, 'opponent', cfg.ai);
        aiPlayCards(state, data, 'player', cfg.ai);
        while (nextPicker(state)) {
          const who = nextPicker(state);
          const chosen = aiPick(state, who, cfg.ai);
          assert.equal(chosen.length, pickCount(state, who));
          pickGlasses(state, who, chosen);
        }
        drinkAndResolve(state);
        assert.ok(state.turnNumber < 3000, `${id} ${rule} 라운드가 끝나지 않음`);
      }
    }
  }
});

test('보상은 칸토·라운드가 오를수록 늘고, 보유량은 999 를 넘지 않는다', () => {
  assert.equal(roundReward(1, 1, { overkill: false }), 120);
  assert.equal(roundReward(1, 3, { overkill: false }), 160);
  assert.equal(roundReward(6, 1, { overkill: false }), 420);
  assert.equal(roundReward(2, 1, { overkill: true, doubles: 2 }), 540);
  const meta = { enkephalin: 990 };
  addEnkephalin(meta, 500);
  assert.equal(meta.enkephalin, 999);
  assert.equal(loadMeta({ enkephalin: 5000 }).enkephalin, 999);
});

test('확인 한 장을 들고 시작하고, 새로하기는 진행만 지운다', () => {
  const meta = newMeta();
  for (let i = 0; i < 50; i++) assert.equal(playerSetup(meta, data).player.hand[0], 'check');
  addXp(meta, 100000);
  const { hand, handMax } = playerSetup(meta, data).player;
  assert.equal(hand[0], 'check');
  assert.ok(hand.length <= handMax);
  meta.enkephalin = 500;
  meta.story.canto = 4;
  meta.shop.bought = ['wrath_1'];
  newStory(meta);
  assert.equal(meta.story.canto, 1);
  assert.equal(meta.level, 20);
  assert.equal(meta.enkephalin, 500);
  assert.deepEqual(meta.shop.bought, ['wrath_1']);
});

const storyRound = (hand, meta = newMeta()) => {
  const setup = playerSetup(meta, data);
  const state = createRound({ player: { ...setup.player, hand }, opponent: opponentSetup(data, 'faust', 1), pool: setup.pool });
  startTurn(state, data);
  return state;
};

test('손패 확장을 사면 한도가 늘고, 넘친 카드는 직접 버린다', () => {
  const meta = newMeta();
  meta.enkephalin = 999;
  meta.shop.shelf = ['pouch_1', 'pouch_2'].map((id) => ({ id, addedAt: 1 }));
  for (const id of ['pouch_1', 'pouch_2']) assert.ok(buy(meta, data.shop, id).ok);
  assert.equal(handMaxFor(meta), 5);

  const state = storyRound(['check', 'check', 'check']);
  state.player.lastDrunk = ['house_light'];
  state.turn.done = true;
  startTurn(state, data);
  assert.equal(state.player.hand.length, 4);
  state.turn.bound = 3;
  discardCard(state, 'player', 3);
  assert.equal(state.player.hand.length, 3);
  assert.equal(state.turn.bound, 2);
  // 상대는 지금처럼 한도를 넘지 않는다.
  state.opponent.hand = Array(state.opponent.handMax).fill('check');
  state.opponent.lastDrunk = ['house_light'];
  state.turn.done = true;
  startTurn(state, data);
  assert.equal(state.opponent.hand.length, state.opponent.handMax);
});

test('스토리에서 경쟁 카드: 엿보기, 압수, 순서 뒤집기, 무효화, 되받아치기', () => {
  const state = storyRound(['full_peek', 'confiscate', 'swap_order']);
  state.player.intox = 20;
  state.opponent.hand = ['check', 'double'];
  assert.deepEqual(playCard(state, data, 'player', 0).peeked, ['check', 'double']);
  playCard(state, data, 'player', 0);
  assert.equal(state.opponent.hand.length, 1);
  playCard(state, data, 'player', 0);
  assert.equal(state.turn.order[0], 'opponent');

  for (const [counter, drinks] of [['nullify', [1, 1]], ['reflect', [1, 2]]]) {
    const round = storyRound([counter]);
    round.player.intox = 24;
    round.opponent.intox = 50;
    round.opponent.hand = ['bell'];
    round.opponent.cardMaxLevel.bell = 4;
    assert.deepEqual(reactions(round, data, 'player', 'bell'), [0]);
    const used = playCard(round, data, 'opponent', 0, { counter: 0 });
    assert.equal(used.countered, counter);
    assert.deepEqual([round.turn.mods.player.drinks, round.turn.mods.opponent.drinks], drinks);
    assert.equal(round.player.hand.length, 0);
  }
});

test('단테의 기본 카드는 확인 75 : 두 잔 10 : 쿨다운 5', () => {
  const { player } = playerSetup(newMeta(), data);
  const count = (id) => player.basicCards.filter((c) => c === id).length;
  assert.deepEqual([count('check'), count('double'), count('cooloff')], [15, 2, 1]);
  assert.equal(player.basicCards.length, 18);
});

test('병 후보는 도수 1 이 훨씬 많다 (맥주 4 : 위스키 1)', () => {
  const { pool } = playerSetup(newMeta(), data);
  const light = pool.filter((id) => data.drinks[id].abv === 1).length;
  const strong = pool.filter((id) => data.drinks[id].abv >= 5).length;
  assert.deepEqual([light, strong], [4, 1]);
  // 특제 술을 전부 해금해도 도수 1 이 더 많다.
  const meta = newMeta();
  meta.shop.bought = Object.keys(data.drinks).filter((id) => data.drinks[id].sin).map((id) => `${id}_1`);
  const all = playerSetup(meta, data).pool;
  assert.ok(all.filter((id) => data.drinks[id].abv === 1).length > all.filter((id) => data.drinks[id].abv >= 5).length);
});

test('난이도: 상대 취기, 보상, 태엽, 내 최대 취기가 바뀐다', () => {
  assert.equal(newMeta().difficulty, 'normal');
  const meta = newMeta();
  addXp(meta, 100000); // 레벨 20: 태엽 3
  const base = opponentSetup(data, 'faust', 1, meta).max;
  assert.equal(base, 100);
  const at = (difficulty) => {
    newStory(meta, difficulty);
    return {
      oppMax: opponentSetup(data, 'faust', 1, meta).max,
      mine: playerSetup(meta, data).player.maxIntox,
      springs: springsLeft(meta, data),
      reward: roundReward(1, 1, { overkill: false, scale: difficultyOf(meta, data).reward }),
    };
  };
  assert.deepEqual(at('easy'), { oppMax: 80, mine: 49, springs: 4, reward: 150 });
  assert.deepEqual(at('normal'), { oppMax: 100, mine: 44, springs: 3, reward: 120 });
  assert.deepEqual(at('hard'), { oppMax: 125, mine: 44, springs: 2, reward: 102 });
});

test('난이도: 레벨 3 전에는 태엽 보정도 없고, 게임 오버 뒤에도 난이도가 남는다', () => {
  const meta = newMeta();
  newStory(meta, 'easy');
  assert.equal(springTotal(meta, data), 0);
  assert.equal(loseRound(meta, data).gameOver, true);
  assert.equal(meta.difficulty, 'easy');
  assert.equal(difficultyOf({ difficulty: 'nope' }, data).label, '보통');
});

test('스토리 장면: 모든 칸토에 대사가 있고 형식이 맞다', () => {
  const story = load('story');
  const lines = [...story.prologue, ...story.lose.flat(), ...Object.values(story.endings).flat()];
  for (let canto = 1; canto <= 6; canto++) {
    const c = story.cantos[canto];
    for (const key of ['win1', 'win2']) assert.ok(c[key].length >= 2, `${canto} ${key}`);
    assert.ok(c.clear.length >= 5, `${canto} clear`);
    if (canto > 1) assert.ok(c.pre.length >= 5, `${canto} pre`);
    lines.push(...c.pre, ...c.win1, ...c.win2, ...c.clear);
  }
  const states = new Set(['idle_0', 'idle_1', 'idle_2', 'strong', 'weak', 'rule', 'lose', 'defeat', 'win']);
  for (const [who, text, state] of lines) {
    assert.ok(['n', 'd', 'b'].includes(who), text);
    assert.ok(typeof text === 'string' && text.length > 0);
    if (who === 'd') assert.match(text, /^\(.*\)$/, '단테는 째깍 소리만'); // 괄호 안의 소리
    if (state) assert.ok(states.has(state), state);
  }
});
