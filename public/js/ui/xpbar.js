// 경험치 바가 차오르고, 가득 차면 레벨이 오르며 다시 이어서 차오른다.
import { play } from './sfx.js';
import { fxEnabled } from './feedback.js';
import { pop, banner } from './anim.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 한 레벨의 바를 from → to (0~1) 로 채운다. 화면 효과를 끄면 바로 끝낸다.
 */
async function fillTo(fill, from, to) {
  fill.style.width = `${to * 100}%`;
  if (!fxEnabled() || from === to) return;
  const a = fill.animate([{ width: `${from * 100}%` }, { width: `${to * 100}%` }], {
    duration: Math.max(350, (to - from) * 900), easing: 'ease-out',
  });
  await a.finished.catch(() => {});
}

/**
 * els: { fill, level, xp } 노드. start: { level, xp }. gain: 받은 경험치.
 * need(level): 그 레벨에서 다음 레벨까지 필요한 경험치. max: 최대 레벨.
 * 노드가 화면에서 사라지면 (창을 닫으면) 멈춘다.
 */
export async function animateXp(els, start, gain, { need, max }) {
  const alive = () => els.fill.isConnected;
  const label = (level, xp) => {
    els.level.textContent = `Lv.${level}`;
    els.xp.textContent = level >= max ? '최대 레벨' : `경험치 ${xp} / ${need(level)}`;
  };
  let { level, xp } = start;
  let left = gain;
  label(level, xp);
  els.fill.style.width = `${level >= max ? 100 : (xp / need(level)) * 100}%`;
  await wait(fxEnabled() ? 500 : 0);

  while (alive() && left > 0 && level < max) {
    const n = need(level);
    const take = Math.min(left, n - xp);
    await fillTo(els.fill, xp / n, (xp + take) / n);
    if (!alive()) return;
    xp += take;
    left -= take;
    els.xp.textContent = `경험치 ${xp} / ${n}`;
    if (xp < n) break;
    // 가득 찼다: 레벨 업
    level += 1;
    xp = 0;
    play('levelup');
    banner(`레벨 업! Lv.${level}`);
    els.fill.parentNode.classList.add('full');
    await wait(fxEnabled() ? 700 : 0);
    els.fill.parentNode.classList.remove('full');
    if (!alive()) return;
    label(level, xp);
    pop(els.level);
    els.fill.style.width = '0%';
    await wait(fxEnabled() ? 250 : 0);
  }
  if (!alive()) return;
  label(level, xp);
  els.fill.style.width = `${level >= max ? 100 : (xp / need(level)) * 100}%`;
}
