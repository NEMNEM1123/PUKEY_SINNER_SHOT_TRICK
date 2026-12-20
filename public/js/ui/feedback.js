// 모든 화면 공통: 누르는 소리와 물결 효과. dom.js 가 불러온다.
import { play } from './sfx.js';

export const fxEnabled = () => !document.body.classList.contains('fx-off')
  && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (typeof document !== 'undefined') {
  if (globalThis.localStorage?.getItem('psst_fx') === 'off') document.body?.classList.add('fx-off');

  document.addEventListener('pointerdown', (event) => {
    const target = event.target.closest?.('button, .menu-link, a');
    if (!target || target.disabled || !fxEnabled()) return;
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.cssText = `left:${event.clientX}px;top:${event.clientY}px`;
    document.body.append(ripple);
    setTimeout(() => ripple.remove(), 450);
  });

  // 잔, 카드, 상품은 따로 소리가 있다.
  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('button, .menu-link, a');
    if (target && !target.disabled && !target.matches('.glass, .card, .goods')) play('click');
  }, true);
  document.addEventListener('change', () => play('change'), true);
}
