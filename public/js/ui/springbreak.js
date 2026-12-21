// 패배했을 때 태엽이 부러지는 장면. 남은 태엽 줄에서 하나가 흔들리다 반으로 꺾여 떨어진다.
import { el } from './dom.js';
import { play } from './sfx.js';
import { fxEnabled } from './feedback.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * total: 이 저장의 태엽 총수, left: 부러지기 전에 남아 있던 수.
 * left 가 0 이면 이미 부러질 태엽이 없다 (게임 오버).
 * 누르거나 Space/Enter 를 누르면 끝난다.
 */
export function springBreak(data, { total, left }) {
  const src = data.assets.clock_spring;
  return new Promise((resolve) => {
    const slots = Math.max(total, 1);
    const target = left - 1; // 부러지는 칸
    const slot = (i) => {
      const gone = i >= left;
      return el('div', { class: `sb-slot${gone ? ' gone' : ''}`, 'data-slot': i },
        el('img', { src, alt: '' }),
        gone && el('u'));
    };
    const row = el('div', { class: 'sb-row' }, Array.from({ length: slots }, (_, i) => slot(i)));
    const note = el('p', { class: 'sb-note' });
    const next = el('button', { type: 'button', class: 'sb-next', hidden: true }, '계속');
    const root = el('div', { class: 'spring-break', role: 'dialog', 'aria-label': '패배' },
      el('div', { class: 'sb-flash' }),
      el('h2', { class: 'sb-title' }, '패배'),
      row, note, next);

    const finalText = left > 0
      ? `태엽이 부러졌다. 남은 태엽 ${left - 1}개`
      : total > 0 ? '되돌릴 태엽이 남아 있지 않다.' : '되돌릴 태엽이 아직 없다. (레벨 3부터)';
    const finish = () => {
      document.removeEventListener('keydown', onKey);
      root.classList.remove('on');
      setTimeout(() => root.remove(), 250);
      resolve();
    };
    const onKey = (event) => {
      if (document.querySelector('.settings-layer') || next.hidden) return;
      if (['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        finish();
      }
    };
    const ready = () => {
      note.textContent = finalText;
      note.classList.add('show');
      next.hidden = false;
      next.focus();
    };
    next.addEventListener('click', finish);
    document.addEventListener('keydown', onKey);
    document.body.append(root);
    requestAnimationFrame(() => root.classList.add('on'));

    (async () => {
      if (!fxEnabled()) {
        if (left > 0) root.querySelector(`[data-slot="${target}"]`).classList.add('gone');
        ready();
        return;
      }
      play('lose');
      await wait(900);
      if (left <= 0) {
        // 이미 다 부러진 줄이 한 번 떨린다.
        row.classList.add('shake');
        play('error');
        await wait(700);
        ready();
        return;
      }
      const node = root.querySelector(`[data-slot="${target}"]`);
      node.classList.add('strain'); // 점점 세게 떨며 붉어진다
      await wait(1100);
      play('snap');
      root.querySelector('.sb-flash').classList.add('on');
      // 한 장을 두 조각으로 나눠 반대쪽으로 떨어뜨린다.
      const half = (side) => el('img', { class: `sb-half ${side}`, src, alt: '' });
      const [l, r] = [half('l'), half('r')];
      node.querySelector('img').style.visibility = 'hidden';
      node.append(l, r, el('u', { class: 'crack' }));
      const fall = (n, dir) => n.animate([
        { transform: 'translate(0, 0) rotate(0)', opacity: 1 },
        { transform: `translate(${dir * 14}px, -14px) rotate(${dir * 14}deg)`, opacity: 1, offset: 0.25 },
        { transform: `translate(${dir * 42}px, 150px) rotate(${dir * 70}deg)`, opacity: 0 },
      ], { duration: 1100, easing: 'ease-in', fill: 'forwards' });
      fall(l, -1);
      fall(r, 1);
      // 조각 파편
      for (let i = 0; i < 9; i++) {
        const shard = el('i', { class: 'sb-shard' });
        node.append(shard);
        const a = (Math.PI * 2 * i) / 9 + Math.random() * 0.5;
        shard.animate([
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * 70}px, ${Math.sin(a) * 70 + 40}px) scale(0.3)`, opacity: 0 },
        ], { duration: 700 + Math.random() * 300, easing: 'ease-out', fill: 'forwards' });
      }
      await wait(250);
      node.classList.remove('strain');
      node.classList.add('gone');
      node.querySelector('img').style.visibility = '';
      await wait(900);
      ready();
    })();
  });
}
