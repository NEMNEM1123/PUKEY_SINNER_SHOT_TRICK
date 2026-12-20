// 한 라운드 진행 (스토리 모드). 규칙 계산은 core/, 그리기는 view.js 가 맡는다.
import { $, el, modal } from './dom.js';
import { cardIdOf } from '../core/cards.js';
import {
  startTurn, rerollBottles, playCard, pickCount, pickable, pickGlasses, nextPicker, drinkAndResolve,
} from '../core/rules.js';
import { aiPlayCards, aiPick } from '../story/ai.js';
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
    const draw = () => {
      view.renderScore(state, names);
      scene.update?.(state);
      hooks.render?.(state);
    };

    /** 사용자의 다음 조작을 기다린다. */
    function waitInput({ cards = false, glasses = false, selected = [], buttons = [] }) {
      return new Promise((resolve) => {
        const done = (value) => {
          view.buttons([]);
          resolve(value);
        };
        view.renderTable(state, { selected, onGlass: glasses ? (i) => done({ glass: i }) : null });
        view.renderHand(state, { onCard: cards ? (i) => done({ card: i }) : null });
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
      view.log(text);
      await scene.playCard?.(used.cardId, who);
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
      await announce('player', playCard(state, data, 'player', index, options));
      draw();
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

    async function playerTurn() {
      // 상대가 선이면 카드를 먼저 다 쓴 뒤 상대가 고른다.
      while (nextPicker(state) === 'opponent') {
        view.prompt(`${cfg.name}이(가) 먼저 고릅니다. 카드를 쓰려면 지금 쓰세요.`);
        const input = await waitInput({ cards: true, buttons: [{ id: 'next', label: '선택으로' }] });
        if (input.card !== undefined) await useCard(input.card);
        else if (input.button === 'next') {
          state.turn.locked.player = true;
          await opponentPicks();
        }
      }
      const selected = [];
      while (!state.turn.picked.player && pickCount(state, 'player') > 0) {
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

      if (state.turn.drawn.player.length) {
        view.log(`드로우: ${state.turn.drawn.player.map((e) => data.cards[cardIdOf(e)].name).join(', ')}`);
      }
      await anim.pour();
      view.renderTable(state);
      await anim.shuffle();
      for (const used of aiPlayCards(state, data, 'opponent', cfg.ai)) {
        await announce('opponent', used);
        draw();
      }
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
