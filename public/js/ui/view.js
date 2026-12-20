// 상태를 화면에 그린다. 입력은 handlers 로 넘긴다.
import { $, el } from './dom.js';
import { cardIdOf } from '../core/cards.js';
import { usableLevel, maxOf } from '../core/rules.js';
import { gain, dealCards } from './anim.js';
import { fxEnabled } from './feedback.js';

export function createView(data) {
  const drinkName = (id) => data.drinks[id].name;

  function cardElement(entry, { level = 0, usable = false, bound = false, onclick } = {}) {
    const id = cardIdOf(entry);
    const card = data.cards[id];
    const shown = Math.max(1, level || Number(entry.split(':')[1] ?? 1));
    const info = card.levels[shown - 1];
    const req = card.special || card.reaction && !info.req ? null
      : card.relativeToMax ? `필요 취기 최대 ${info.req}` : `필요 취기 ${info.req}`;
    return el('button', {
      type: 'button',
      class: ['card', usable ? '' : 'locked', card.instant ? 'instant' : '', card.reaction ? 'reaction' : '', card.ranked ? 'secret' : ''].join(' '),
      'data-card': id,
      onclick,
    },
    el('span', { class: 'card-head' }, el('b', {}, card.name), card.special ? null : el('i', {}, `Lv.${shown}`)),
    data.assets[`card_${id}`] && el('img', { class: 'card-art', src: data.assets[`card_${id}`], alt: '' }),
    el('span', { class: 'card-text' }, info.text),
    req && el('span', { class: 'card-req' }, `${usable ? '' : '🔒 '}${req}`),
    bound && el('span', { class: 'card-req' }, '🔱 작살에 묶임'),
    );
  }

  const shown = {}; // 점수판에 마지막으로 보인 취기
  let lastButtons = '';

  return {
    cardElement,

    /** 새 라운드처럼 취기가 초기화될 때는 애니메이션 없이 그린다. */
    resetScore() {
      delete shown.player;
      delete shown.opponent;
    },

    renderScore(state, names) {
      $('#score').replaceChildren(...['opponent', 'player'].map((who) => {
        const max = maxOf(state, who);
        const ratio = Math.min(1, state[who].intox / max);
        return el('div', { class: `panel meter ${ratio >= 0.8 ? 'danger' : ''}` },
          el('span', {}, names[who]),
          el('strong', {}, `${state[who].intox} / ${max}`),
          el('div', { class: 'gauge' }, el('div', { class: 'needle', style: `transform:rotate(${ratio * 180 - 90}deg)` })),
          el('div', { class: 'bar' }, el('div', { style: `width:${ratio * 100}%` })),
          who === 'opponent' && el('small', {}, `손패 ${state.opponent.hand.length}장`),
          state[who].statuses.map((s) => el('small', {}, `잔당 취기 ${s.perGlass > 0 ? '+' : ''}${s.perGlass} (${s.turns}턴)`)),
        );
      }));
      ['opponent', 'player'].forEach((who, k) => {
        const after = state[who].intox;
        if (shown[who] !== undefined) gain($('#score').children[k], { before: shown[who], after, max: maxOf(state, who), who });
        shown[who] = after;
      });
    },

    /** 술병(공개 단계) 또는 샷잔 세 개를 그린다. */
    renderTable(state, { bottles = false, selected = [], reveal = false, onGlass } = {}) {
      const t = state.turn;
      const table = $('#table');
      if (bottles) {
        table.replaceChildren(...t.bottles.map((id) => el('div', { class: 'bottle' },
          data.assets[`bottle_${id}`] ? el('img', { src: data.assets[`bottle_${id}`], alt: '' }) : el('div', { class: 'bottle-shape' }),
          el('b', {}, drinkName(id)),
          el('span', {}, `도수 ${data.drinks[id].abv}`),
        )));
        return;
      }
      table.replaceChildren(...t.glasses.map((g, i) => {
        const seen = reveal ? g : t.known.player[i];
        const owner = g.takenBy === 'player' ? '나' : g.takenBy === 'opponent' ? '상대' : g.takenBy === 'broken' ? '깨짐' : '';
        const asset = data.assets[g.takenBy === 'broken' ? 'glass_broken' : 'glass_shot'];
        return el('button', {
          type: 'button',
          class: ['glass', selected.includes(i) ? 'selected' : '', g.takenBy ?? '', t.sealed === i ? 'sealed' : ''].join(' '),
          'data-glass': i,
          onclick: () => onGlass?.(i),
        },
        asset ? el('img', { src: asset, alt: '' }) : el('div', { class: 'glass-shape' }),
        el('b', {}, seen ? `${seen.abv}` : '?'),
        el('span', {}, owner || (t.sealed === i ? '봉쇄' : seen ? drinkName(seen.drink) : `${i + 1}번 잔`)),
        );
      }));
    },

    renderHand(state, { onCard, discard = false } = {}) {
      $('#hand').replaceChildren(...state.player.hand.map((entry, i) => {
        const usable = usableLevel(state, data, 'player', i);
        const id = cardIdOf(entry);
        const unlocked = state.player.cardMaxLevel[id] ?? 1;
        return cardElement(entry, {
          level: usable || unlocked,
          usable: discard || (!!usable && !!onCard),
          bound: state.turn?.bound === i,
          onclick: () => (discard || usable) && onCard?.(i),
        });
      }));
      dealCards($('#hand'), state.player.hand);
    },

    prompt(text) {
      const node = $('#prompt');
      if (node.textContent === text) return;
      node.textContent = text;
      if (fxEnabled()) node.animate([{ translate: '0 8px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 220 });
    },

    buttons(list) {
      // 버튼 구성이 바뀔 때만 떠오른다 (경쟁 모드는 자주 다시 그린다).
      const key = list.map((b) => b.id).join();
      const fresh = key !== lastButtons;
      lastButtons = key;
      $('#buttons').replaceChildren(...list.map((b) => el('button', {
        type: 'button', class: 'btn', 'data-action': b.id, disabled: b.disabled, onclick: b.onclick,
      }, b.label)));
      if (fresh && fxEnabled()) {
        [...$('#buttons').children].forEach((node, i) => node.animate(
          [{ translate: '0 14px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 250, delay: i * 50, fill: 'backwards' }));
      }
    },

    log(text) {
      const log = $('#log');
      log.prepend(el('li', {}, text));
      while (log.children.length > 6) log.lastChild.remove();
    },

    clearLog() {
      $('#log').replaceChildren();
    },
  };
}
