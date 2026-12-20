import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch, act, timeout, actor, viewFor, reactable, cardLevel, forfeit } from '../public/js/core/match.js';
import { botMessage } from '../public/js/story/bot.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url)));
const data = { drinks: load('drinks'), cards: { ...load('cards'), ...load('cards_ranked') } };

/** 0번이 선이고 카드 단계인 매치. 손패와 취기를 지정한다. */
function setup(hand0, hand1, intox = 25) {
  const m = createMatch(data, { rng: () => 0.999, first: 0 });
  act(m, 0, { type: 'pass' });
  m.state.player.hand = [...hand0];
  m.state.opponent.hand = [...hand1];
  m.state.player.intox = intox;
  m.state.opponent.intox = intox;
  return m;
}
const play = (m, i, extra = {}) => act(m, i, { type: 'play_card', index: 0, ...extra });
const pass = (m) => act(m, actor(m), { type: 'pass' });
/** 반응 창이 열려 있으면 닫는다 (손패가 없으면 이미 닫혀 있다). */
const close = (m) => { if (m.phase === 'react') pass(m); };

test('카드 단계: 번갈아 한 장씩, 연속 두 번 패스하면 선택', () => {
  const m = setup(['cooloff'], ['cooloff']);
  assert.throws(() => act(m, 1, { type: 'pass' }));
  pass(m);
  assert.equal(actor(m), 1);
  pass(m);
  assert.equal(m.phase, 'pick');
});

test('무효화: 효과가 사라진다', () => {
  const m = setup(['cooloff', 'check'], ['nullify', 'check']);
  play(m, 0);
  assert.equal(m.phase, 'react');
  act(m, 1, { type: 'react', index: 0 });
  if (m.phase === 'react') pass(m);
  assert.equal(m.state.player.intox, 25);
  assert.equal(m.phase, 'card');
});

test('무효화 연쇄: 2번이면 원래 효과, 3번이면 무효, 4번째는 불가', () => {
  const two = setup(['cooloff', 'nullify'], ['nullify']);
  play(two, 0);
  act(two, 1, { type: 'react', index: 0 });
  act(two, 0, { type: 'react', index: 0 });
  close(two);
  assert.equal(two.state.player.intox, 17);

  const three = setup(['cooloff', 'nullify'], ['nullify', 'nullify', 'nullify']);
  play(three, 0);
  act(three, 1, { type: 'react', index: 0 });
  act(three, 0, { type: 'react', index: 0 });
  act(three, 1, { type: 'react', index: 0 });
  assert.deepEqual(reactable(three, 0), []);
  pass(three);
  assert.equal(three.state.player.intox, 25);
});

test('되받아치기: 종·축복의 대상이 바뀌고, 무효화할 수 있다', () => {
  const bell = setup(['bell'], ['reflect']);
  bell.state.player.intox = 30 - 4;
  play(bell, 0);
  act(bell, 1, { type: 'react', index: 0 });
  close(bell);
  assert.equal(bell.state.turn.mods.player.drinks, 2);
  assert.equal(bell.state.turn.mods.opponent.drinks, 1);

  const bless = setup(['blessing'], ['reflect']);
  play(bless, 0, { target: 0 });
  act(bless, 1, { type: 'react', index: 0 });
  close(bless);
  assert.equal(bless.state.turn.mods.player.gainMult, 3);

  const undone = setup(['bell', 'nullify'], ['reflect']);
  play(undone, 0);
  act(undone, 1, { type: 'react', index: 0 });
  act(undone, 0, { type: 'react', index: 0 });
  close(undone);
  assert.equal(undone.state.turn.mods.opponent.drinks, 2);
});

test('정보 카드: 한 턴에 같은 카드 1장, 손패는 본 사람에게만', () => {
  const m = setup(['peek', 'peek'], ['bell', 'cooloff', 'smash']);
  play(m, 0);
  close(m);
  assert.equal(viewFor(m, 0).peeked.length, 2);
  assert.equal(viewFor(m, 1).peeked.length, 0);
  pass(m);
  assert.equal(cardLevel(m, 0, 0), 0);
});

test('대청소: 엿본 카드를 골라 버린다', () => {
  const m = setup(['full_peek', 'purge'], ['bell', 'cooloff', 'smash']);
  play(m, 0);
  close(m);
  pass(m);
  play(m, 0, { discard: ['smash', 'bell'] });
  close(m);
  assert.deepEqual(m.state.opponent.hand, ['cooloff']);
});

test('순서 뒤집기와 다시 섞기', () => {
  const m = setup(['swap_order', 'check'], ['shuffle_again']);
  play(m, 0);
  close(m);
  assert.equal(viewFor(m, 0).firstPicker, 'opp');
  pass(m);
  play(m, 0, { target: 0 });
  close(m);
  assert.notEqual(viewFor(m, 0).glasses[0].known, null);
  play(m, 1);
  close(m);
  assert.equal(viewFor(m, 0).glasses[0].known, null);
});

test('시점별 상태: 상대 손패와 모르는 잔은 보내지 않는다', () => {
  const m = setup(['check'], ['smash', 'bell']);
  play(m, 0, { target: 1 });
  close(m);
  const mine = viewFor(m, 0);
  const theirs = viewFor(m, 1);
  assert.equal(mine.opp.handCount, 2);
  assert.ok(!('hand' in mine.opp));
  assert.notEqual(mine.glasses[1].known, null);
  assert.equal(theirs.glasses[1].known, null);
  assert.ok(mine.events.at(-1).seen);
  assert.ok(!theirs.events.at(-1).seen);
  assert.ok(!JSON.stringify(theirs).includes('"seen"'));
});

test('제한 시간만으로도 매치가 끝까지 가고, 3승이면 끝난다', () => {
  for (let n = 0; n < 30; n++) {
    const m = createMatch(data);
    for (let step = 0; !m.over; step++) {
      timeout(m);
      assert.ok(step < 3000);
    }
    assert.equal(Math.max(...m.wins), 3);
    assert.equal(m.reason, 'normal');
  }
});

test('봇 대 봇 200매치: 오류 없이 끝난다', () => {
  for (let n = 0; n < 200; n++) {
    const m = createMatch(data);
    for (let step = 0; !m.over; step++) {
      const i = actor(m);
      if (i === null) timeout(m);
      else act(m, i, botMessage(m, i));
      viewFor(m, 0);
      viewFor(m, 1);
      assert.ok(step < 5000);
    }
  }
});

test('기권하면 상대 승리', () => {
  const m = createMatch(data);
  forfeit(m, 0, 'disconnect');
  assert.equal(m.winner, 1);
  assert.equal(m.reason, 'disconnect');
});

test('cardId 메시지: 단계가 붙은 앰플도 쓸 수 있다', () => {
  for (const cardId of ['ampoule', 'ampoule:2']) {
    const m = setup(['ampoule:2'], ['check']);
    act(m, 0, { type: 'play_card', cardId });
    close(m);
    assert.equal(m.state.player.statuses[0].perGlass, -2);
  }
});
