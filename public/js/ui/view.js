// 상태를 화면에 그린다. 입력은 handlers 로 넘긴다.
import { $, el } from './dom.js';
import { cardIdOf } from '../core/cards.js';
import { usableLevel, maxOf } from '../core/rules.js';
import { gain, dealCards } from './anim.js';
import { fxEnabled } from './feedback.js';
import { play } from './sfx.js';

/** 카드를 쓰면 턴이 어떻게 이어지는지. */
function useNote(card) {
  if (card.special) return '손패에 들고 있으면 효과가 이어진다';
  if (card.reaction) return '상대가 카드를 쓸 때 반응해서 쓴다';
  if (card.instant) return '쓰면 이번 턴 카드 사용이 끝나고 바로 잔 선택으로 넘어간다';
  return '쓰고 나서도 턴은 그대로 이어진다. 카드를 더 쓸 수 있다';
}

/** 손패를 부채꼴로: 가운데는 곧게, 바깥은 기울고 살짝 내려간다. */
export function fan(container) {
  const n = container.children.length;
  [...container.children].forEach((node, i) => {
    const t = n > 1 ? i / (n - 1) - 0.5 : 0;
    node.style.setProperty('--rot', `${(t * Math.min(24, n * 5)).toFixed(1)}deg`);
    node.style.setProperty('--drop', `${(Math.abs(t) * Math.min(14, n * 3)).toFixed(1)}px`);
  });
}

export function createView(data) {
  const drinkName = (id) => data.drinks[id].name;

  /** 카드를 눌렀을 때: 손패에서 그 카드만 튀어나와 가운데에 크게 보이고, 확인/취소를 고른다. */
  function openPreview(entry, opts, from) {
    if (document.querySelector('.card-preview')) return;
    const { usable, onclick, label = '사용' } = opts;
    const big = cardElement(entry, { ...opts, onclick: null, big: true });
    const confirm = usable && onclick
      ? el('button', { type: 'button', class: 'btn cp-ok', 'data-action': 'card-ok' }, label) : null;
    const cancel = el('button', { type: 'button', class: 'btn cp-cancel', 'data-action': 'card-cancel' }, confirm ? '취소' : '닫기');
    const root = el('div', { class: 'card-preview', role: 'dialog', 'aria-label': '카드 확인' },
      el('div', { class: 'cp-shade' }), big,
      !usable && el('p', { class: 'cp-why' }, '지금은 쓸 수 없다 (필요 취기가 모자라다)'),
      el('div', { class: 'cp-buttons' }, confirm, cancel));
    const close = (andUse) => {
      document.removeEventListener('keydown', onKey, true);
      const done = () => { root.remove(); if (andUse) onclick(); };
      if (!fxEnabled()) return done();
      root.classList.add('out');
      setTimeout(done, 160);
    };
    const onKey = (e) => {
      if (document.querySelector('.settings-layer')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(false); }
      else if (e.key === 'Enter' && confirm) { e.preventDefault(); e.stopImmediatePropagation(); close(true); }
    };
    document.addEventListener('keydown', onKey, true);
    confirm?.addEventListener('click', () => close(true));
    cancel.addEventListener('click', () => close(false));
    root.querySelector('.cp-shade').addEventListener('click', () => close(false));
    document.body.append(root);
    play('card');
    if (fxEnabled() && from) {
      // 손패의 자리에서 가운데로 튀어나온다.
      const a = from.getBoundingClientRect();
      const b = big.getBoundingClientRect();
      big.animate([
        { transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width}) rotate(-6deg)`, opacity: 0.6 },
        { transform: 'translate(0, -16px) scale(1.06)', opacity: 1, offset: 0.7 },
        { transform: 'none' },
      ], { duration: 380, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
    }
    (confirm ?? cancel).focus();
  }

  function cardElement(entry, { level = 0, usable = false, bound = false, onclick, big = false, label } = {}) {
    if (onclick && !big) {
      const opts = { level, usable, bound, onclick, label };
      const node = cardElement(entry, { ...opts, onclick: null });
      node.addEventListener('click', () => openPreview(entry, opts, node));
      return node;
    }
    const id = cardIdOf(entry);
    const card = data.cards[id];
    const shown = Math.max(1, level || Number(entry.split(':')[1] ?? 1));
    const info = card.levels[shown - 1];
    const req = card.special || card.reaction && !info.req ? null
      : card.relativeToMax ? `필요 취기 최대 ${info.req}` : `필요 취기 ${info.req}`;
    return el('button', {
      type: 'button',
      class: ['card', big ? 'big' : '', usable ? '' : 'locked', card.instant ? 'instant' : '', card.reaction ? 'reaction' : '', card.ranked ? 'secret' : ''].join(' '),
      'data-card': id,
      onclick,
    },
    el('span', { class: 'card-head' }, el('b', {}, card.name), card.special ? null : el('i', {}, `Lv.${shown}`)),
    data.assets[`card_${id}`] && el('img', { class: 'card-art', src: data.assets[`card_${id}`], alt: '' }),
    el('span', { class: 'card-text' }, info.text),
    el('span', { class: 'card-note' }, big ? useNote(card)
      : card.special ? '들고 있으면 효과' : card.reaction ? '반응용' : card.instant ? '쓰면 바로 잔 선택' : '턴 유지'),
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
        // 지금 취기로 쓸 수 있는 가장 높은 레벨을 보여준다. 쓸 수 없으면 1레벨.
        return cardElement(entry, {
          level: usable || 1,
          label: discard ? '버린다' : '사용',
          usable: discard || (!!usable && !!onCard),
          bound: state.turn?.bound === i,
          onclick: () => (discard || usable) && onCard?.(i),
        });
      }));
      fan($('#hand'));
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
