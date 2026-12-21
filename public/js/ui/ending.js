// 엔딩 화면: 일러스트가 화면을 채우고, 엔딩 이름이 한 글자씩 떠오른다. data/story.json 의 endingCards 참고.
import { el } from './dom.js';
import { play } from './sfx.js';

const TOTAL = 3;

/** 엔딩 하나를 보여준다. 읽은 뒤 누르면 풀린다. count 는 지금까지 모은 엔딩 수. */
export function showEnding(data, key, count) {
  const card = data.story.endingCards[key];
  const image = data.assets[`ending_${key}`];
  return new Promise((resolve) => {
    const letters = [...card.title].map((ch, i) =>
      el('span', { style: `--i:${i}` }, ch === ' ' ? '\u00a0' : ch));
    const next = el('button', { type: 'button', class: 'end-next', hidden: true, 'data-ending-next': '' }, '계속');
    const root = el('div', { class: `ending ${card.tone}`, role: 'dialog', 'aria-label': `엔딩: ${card.title}` },
      image && el('img', { class: 'end-img', src: image, alt: '' }),
      el('div', { class: 'end-shade' }),
      el('div', { class: 'end-text' },
        el('p', { class: 'end-no' }, `엔딩 ${card.no}`),
        el('h1', { class: 'end-title' }, ...letters),
        el('div', { class: 'end-rule' }, el('i'), el('b', {}, '◆'), el('i')),
        el('p', { class: 'end-tag' }, card.tagline),
        el('p', { class: 'end-count' }, `모은 엔딩 ${Math.min(count, TOTAL)} / ${TOTAL}`),
        next));

    const finish = () => {
      document.removeEventListener('keydown', onKey);
      root.classList.remove('on');
      setTimeout(() => root.remove(), 400);
      resolve();
    };
    const onKey = (event) => {
      if (document.querySelector('.settings-layer') || next.hidden) return;
      if (['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        finish();
      }
    };
    next.addEventListener('click', finish);
    document.addEventListener('keydown', onKey);
    document.body.append(root);
    requestAnimationFrame(() => root.classList.add('on'));
    play('levelup');
    // 글자가 다 떠오르면 버튼이 나온다. 화면 효과를 끈 경우는 바로.
    const reveal = document.body.classList.contains('fx-off') ? 0 : 1800 + letters.length * 110;
    setTimeout(() => { next.hidden = false; next.focus(); }, reveal);
  });
}
