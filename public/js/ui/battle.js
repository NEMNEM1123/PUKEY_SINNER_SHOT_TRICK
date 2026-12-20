// 한 라운드 진행 (스토리 모드). 규칙 계산은 core/, 그리기는 view.js 가 맡는다.
import { $, el, modal } from './dom.js';
import { cardIdOf } from '../core/cards.js';
import {
  startTurn, rerollBottles, playCard, pickCount, pickable, pickGlasses, nextPicker, drinkAndResolve,
  discardCard, reactions,
} from '../core/rules.js';
import { aiNextCard, aiPick } from '../story/ai.js';
import { play } from './sfx.js';
import * as anim from './anim.js';

/** 천국지옥: 돌아가는 동전을 멈춘다. 단계가 높을수록 느리게 돈다. */
export function spinCoin(level) {
  const period = 90 / [1, 0.5, 0.25, 0.1][level - 1];
  let face = 'water';
  const label = el('div', { class: 'coin water' }, '해장수 −3');
  const timer = setInterval(() => {
    face = face === 'water' ? 'spirit' : 'water';
    label.className = `coin ${face}`;
    label.textContent = face === 'water' ? '해장수 −3' : '원액 9';
    play('flip');
  }, period);
  return modal('천국지옥', label, [{ label: '멈춘다', value: true }]).then(() => {
    clearInterval(timer);
    play('stop');
    anim.banner(face === 'water' ? '해장수!' : '원액!');
    return face;
  });
}

export function createBattle({ data, view, scene }) {
  /**
   * state: createRound 결과. cfg: opponents.json 항목(+id).
   * hooks: beforeTurn(state) → { rules }, reroll { cost(), pay(), label() }, canPay(card), payCard(), afterTurn(info), render(state)
   */
  return async function run(state, cfg, hooks = {}) {
    const names = { player: '단테', opponent: cfg.name };
    let peeked = []; // 이번 턴에 엿본 상대 손패
    const cardNames = (list) => list.map((e) => data.cards[cardIdOf(e)].name).join(', ') || '없음';
    const draw = () => {
      view.renderScore(state, names);
      scene.update?.(state);
      hooks.render?.(state);
    };

    /** 사용자의 다음 조작을 기다린다. */
    function waitInput({ cards = false, discard = false, glasses = false, selected = [], buttons = [] }) {
      return new Promise((resolve) => {
        const done = (value) => {
          view.buttons([]);
          resolve(value);
        };
        view.renderTable(state, { selected, onGlass: glasses ? (i) => done({ glass: i }) : null });
        view.renderHand(state, { onCard: cards || discard ? (i) => done({ card: i }) : null, discard });
        view.buttons([
          ...buttons.map((b) => ({ ...b, onclick: () => done({ button: b.id }) })),
          { id: 'status', label: '상태 보기', onclick: () => {
            const abvs = state.turn.glasses.map((g) => g.abv).sort((a, b) => a - b);
            view.log(`세 잔의 도수: ${abvs.join(', ')} (어느 잔인지는 모른다)`);
          } },
        ]);
      });
    }

    async function announce(who, used) {
      const card = data.cards[used.cardId];
      let text = `${names[who]} — ${card.name}${card.special ? '' : ` Lv.${used.level}`}`;
      if (used.cardId === 'bell') text += used.success ? ': 성공! 상대가 두 잔을 마신다' : ': 실패';
      if (used.cardId === 'check' && who === 'player') {
        text += `: ${used.seen.map((i) => `${i + 1}번 잔 ${state.turn.known.player[i].abv}`).join(', ')}`;
      }
      if ((used.cardId === 'blessing' || used.cardId === 'coin') && who === 'opponent') text += `: ${used.target + 1}번 잔`;
      if (used.countered === 'nullify') text += ' → 무효화!';
      if (used.countered === 'reflect') text += ' → 되받아치기!';
      view.log(text);
      await scene.playCard?.(used.cardId, who);
      if (used.countered) {
        play('nullify');
        await scene.playCard?.(used.countered, who === 'player' ? 'opponent' : 'player');
      }
      if (used.cardId === 'shuffle_again' && !used.countered) await anim.shuffle();
    }

    /** 손패가 한도를 넘었으면 넘친 만큼 고르게 해서 버린다. */
    async function discardExtra() {
      while (state.player.hand.length > state.player.handMax) {
        view.prompt(`손패 한도 ${state.player.handMax}장: 버릴 카드를 고르세요. (${state.player.hand.length - state.player.handMax}장)`);
        const input = await waitInput({ discard: true });
        const name = data.cards[cardIdOf(state.player.hand[input.card])].name;
        discardCard(state, 'player', input.card);
        play('card');
        view.log(`버림: ${name}`);
      }
    }

    /** 대청소: 엿본 카드 중 버리게 할 것을 고른다. */
    async function choosePurge() {
      if (!peeked.length) return [];
      const boxes = peeked.map((id) => el('input', { type: 'checkbox', value: id }));
      const ok = await modal('대청소', [
        el('p', {}, '엿본 카드 중 버리게 할 것을 2장까지 고른다. 모자라면 무작위로 버린다.'),
        ...boxes.map((box, k) => el('label', {}, box, ` ${cardNames([peeked[k]])}`)),
      ], [{ label: '버리게 한다', value: true }, { label: '취소', value: false }]);
      return ok ? boxes.filter((b) => b.checked).slice(0, 2).map((b) => b.value) : null;
    }

    async function useCard(index) {
      const entry = state.player.hand[index];
      const id = cardIdOf(entry);
      const card = data.cards[id];
      if (hooks.canPay && !hooks.canPay()) {
        view.log('엔케팔린이 모자라 카드를 쓸 수 없다.');
        play('error');
        anim.shake($('#hand').children[index]);
        return;
      }
      const options = {};
      if (id === 'purge') {
        options.seen = peeked;
        options.discard = await choosePurge();
        if (!options.discard) return;
      }
      if (card.target === 'glass') {
        view.prompt(`${card.name}: 잔을 고르세요.`);
        const pick = await waitInput({ glasses: true, buttons: [{ id: 'cancel', label: '취소' }] });
        if (pick.glass === undefined) return;
        options.target = pick.glass;
      }
      if (id === 'coin') {
        const [, fixed] = entry.split(':');
        options.face = await spinCoin(Number(fixed ?? Math.max(1, currentLevel(index))));
      }
      hooks.payCard?.();
      scene.dante?.();
      const used = playCard(state, data, 'player', index, options);
      await announce('player', used);
      draw();
      if (used.peeked) {
        peeked = used.peeked;
        view.log(`엿본 상대 손패: ${cardNames(peeked)}`);
        await modal('상대 손패', el('p', {}, cardNames(peeked)), [{ label: '확인', value: true }]);
      }
    }

    function currentLevel(index) {
      const id = cardIdOf(state.player.hand[index]);
      const info = data.cards[id];
      let level = 0;
      for (let i = 0; i < (state.player.cardMaxLevel[id] ?? 1); i++) {
        if (state.player.intox >= info.levels[i].req + state.turn.reqAdd - state.player.reqBonus) level = i + 1;
      }
      return level;
    }

    async function opponentPicks() {
      const chosen = aiPick(state, 'opponent', cfg.ai);
      const smash = state.turn.mods.opponent.smash;
      view.log(`${cfg.name}: ${chosen.map((i) => `${i + 1}번`).join(', ')} 잔을 ${smash ? '깼다' : '골랐다'}.`);
      await anim.claim(chosen, 'opponent');
      pickGlasses(state, 'opponent', chosen);
      view.renderTable(state);
    }

    /** 상대가 카드를 다 쓴다. 반응 카드를 낼 수 있으면 먼저 물어본다. */
    async function opponentCards() {
      const skipped = new Set();
      for (let guard = 0; guard < 20; guard++) {
        const next = aiNextCard(state, data, 'opponent', cfg.ai, skipped);
        if (!next) return;
        const id = cardIdOf(state.opponent.hand[next.index]);
        let counter = null;
        const options = hooks.canPay && !hooks.canPay() ? [] : reactions(state, data, 'player', id);
        if (options.length) {
          view.renderHand(state);
          counter = await modal(`${cfg.name}: ${data.cards[id].name}`, el('p', {}, data.cards[id].levels[0].text), [
            ...options.map((i) => {
              const name = data.cards[cardIdOf(state.player.hand[i])].name;
              return { label: name, value: i, data: 'react' };
            }),
            { label: '그냥 둔다', value: null, data: 'fight' },
          ]);
          if (counter !== null) {
            hooks.payCard?.();
            scene.dante?.();
          }
        }
        await announce('opponent', playCard(state, data, 'opponent', next.index, { ...next.choice, counter }));
        draw();
      }
    }

    async function playerTurn() {
      const selected = [];
      // '순서 뒤집기'를 쓰면 도중에도 먼저 고르는 쪽이 바뀐다.
      while (!state.turn.picked.player && pickCount(state, 'player') > 0) {
        if (nextPicker(state) === 'opponent') {
          // 상대가 선이면 카드를 먼저 다 쓴 뒤 상대가 고른다.
          selected.length = 0;
          view.prompt(`${cfg.name}이(가) 먼저 고릅니다. 카드를 쓰려면 지금 쓰세요.`);
          const input = await waitInput({ cards: true, buttons: [{ id: 'next', label: '선택으로' }] });
          if (input.card !== undefined) await useCard(input.card);
          else if (input.button === 'next') {
            state.turn.locked.player = true;
            await opponentPicks();
          }
          continue;
        }
        const need = pickCount(state, 'player');
        const smash = state.turn.mods.player.smash;
        view.prompt(smash ? '깰 잔을 고르세요.' : `마실 잔을 고르세요. (${selected.length}/${need})`);
        const input = await waitInput({ cards: selected.length === 0, glasses: true, selected });
        if (input.card !== undefined) await useCard(input.card);
        else if (input.glass !== undefined && pickable(state, 'player').includes(input.glass)) {
          const at = selected.indexOf(input.glass);
          play(at >= 0 ? 'unpick' : 'glass');
          if (at >= 0) selected.splice(at, 1);
          else selected.push(input.glass);
          if (selected.length === pickCount(state, 'player')) {
            view.renderTable(state, { selected });
            view.buttons([]);
            scene.dante?.();
            await anim.claim(selected, 'player');
            pickGlasses(state, 'player', selected);
          }
        }
      }
    }

    view.clearLog();
    view.resetScore();
    while (!state.result) {
      const options = (await hooks.beforeTurn?.(state)) ?? {};
      startTurn(state, data, options);
      draw();
      peeked = [];
      if (state.turn.drawn.player.length) view.log(`드로우: ${cardNames(state.turn.drawn.player)}`);
      view.renderTable(state, { bottles: true });
      await discardExtra();
      draw();
      let fresh = true;

      // 술 공개 (교체 선택)
      for (;;) {
        view.renderTable(state, { bottles: true });
        view.renderHand(state);
        view.prompt('이번 술입니다.');
        if (fresh) anim.deal();
        fresh = false;
        const action = await new Promise((resolve) => {
          const list = [{ id: 'pour', label: '붓고 섞기', onclick: () => resolve('pour') }];
          if (hooks.reroll) {
            list.push({ id: 'reroll', label: hooks.reroll.label(), disabled: !hooks.reroll.can(), onclick: () => resolve('reroll') });
          }
          view.buttons(list);
        });
        view.buttons([]);
        if (action === 'pour') break;
        hooks.reroll.pay();
        await anim.swapOut();
        rerollBottles(state, data);
        draw();
        fresh = true;
      }

      await anim.pour();
      view.renderTable(state);
      await anim.shuffle();
      await opponentCards();
      scene.idle?.();
      await playerTurn();
      while (nextPicker(state) === 'opponent') await opponentPicks();

      view.renderTable(state);
      view.renderHand(state);
      view.prompt('건배!');
      const picks = { player: [], opponent: [] };
      const broken = [];
      for (const who of ['player', 'opponent']) {
        const list = state.turn.picked[who] ?? [];
        if (state.turn.mods[who].smash) broken.push(...list);
        else picks[who] = list;
      }
      await anim.settle(250);
      await anim.drink(picks, broken);

      const info = drinkAndResolve(state);
      view.renderTable(state, { reveal: true });
      for (const who of ['player', 'opponent']) {
        const list = info.drunk[who].map((g) => `${data.drinks[g.drink].name}(${g.abv})`).join(' + ') || '마시지 않음';
        view.log(`${names[who]}: ${list} → 취기 ${info.gained[who] >= 0 ? '+' : ''}${info.gained[who]}`);
      }
      draw();
      view.renderHand(state);
      await hooks.afterTurn?.(info, state);

      view.prompt(state.result ? '승부가 났습니다.' : '다음 턴으로.');
      await new Promise((resolve) => view.buttons([{ id: 'continue', label: '계속', onclick: resolve }]));
      view.buttons([]);
    }
    $('#table').replaceChildren();
    return state.result;
  };
}
