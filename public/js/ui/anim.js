// 잔 고르기, 마시기, 취기 반영 애니메이션. 화면 효과를 끄면 건너뛴다.
import { $, el, sleep } from './dom.js';
import { play } from './sfx.js';

const enabled = () => !document.body.classList.contains('fx-off')
  && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const glassImage = (i) => document.querySelector(`#table [data-glass="${i}"] img`);
const center = (node) => {
  const r = node.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
};
const done = (animation) => animation.finished.catch(() => {});

/** 고른 잔을 고른 사람 쪽으로 끌어당긴다. */
export async function claim(indices, who) {
  if (!enabled()) return;
  const dir = who === 'player' ? 1 : -1;
  play('glass');
  await Promise.all(indices.map((i) => {
    const glass = document.querySelector(`#table [data-glass="${i}"]`);
    if (!glass) return null;
    glass.classList.add(`claimed-${who}`);
    return done(glass.animate([
      { translate: '0 0', scale: '1' },
      { translate: `0 ${-22}px`, scale: '1.18', offset: 0.45 },
      { translate: `0 ${dir * 14}px`, scale: '1.05' },
    ], { duration: 420, easing: 'ease-out', fill: 'forwards' }));
  }));
}

/** 잔 하나를 들어 입으로 가져가 기울인다. */
async function lift(i, who, order) {
  const img = glassImage(i);
  if (!img) return;
  const from = center(img);
  const scene = $('#scene').getBoundingClientRect();
  const mine = who === 'player';
  const to = mine
    ? { x: scene.left + scene.width / 2, y: scene.bottom - scene.height * 0.06 }
    : { x: scene.left + scene.width / 2, y: scene.top + scene.height * 0.4 };
  const clone = el('img', {
    class: 'flying-glass', src: img.src, alt: '',
    style: `left:${from.x - from.width / 2}px;top:${from.y - from.height / 2}px;width:${from.width}px;height:${from.height}px`,
  });
  document.body.append(clone);
  img.style.visibility = 'hidden';

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const size = mine ? 3.4 : 1.25;
  const tilt = mine ? -24 : 58;
  const timing = { duration: 1100, delay: order * 450, easing: 'ease-in-out', fill: 'both' };
  const flight = clone.animate([
    { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
    { transform: `translate(${dx * 0.3}px, ${dy * 0.25 - 40}px) scale(${1 + (size - 1) * 0.3}) rotate(0deg)`, offset: 0.25 },
    { transform: `translate(${dx}px, ${dy}px) scale(${size}) rotate(${tilt * 0.3}deg)`, offset: 0.6 },
    { transform: `translate(${dx}px, ${dy - (mine ? 30 : 6)}px) scale(${size}) rotate(${mine ? tilt * 3 : tilt}deg)`, opacity: 1, offset: 0.88 },
    { transform: `translate(${dx}px, ${dy + (mine ? 40 : 0)}px) scale(${size}) rotate(${mine ? tilt * 3 : tilt}deg)`, opacity: 0 },
  ], timing);

  // 단테는 손이 잔을 함께 들어 올린다.
  const hand = mine && document.querySelector(`#hands .hand.${from.x < to.x - 1 ? 'left' : 'right'}`);
  if (hand) {
    const h = center(hand);
    const reach = { x: from.x - h.x, y: from.y - h.y + h.height * 0.34 };
    hand.animate([
      { translate: '0 0' },
      { translate: `${reach.x}px ${reach.y}px`, offset: 0.14 },
      { translate: `${reach.x + dx * 0.3}px ${reach.y + dy * 0.25 - 40}px`, offset: 0.28 },
      { translate: `${reach.x + dx}px ${reach.y + dy}px`, offset: 0.62 },
      { translate: '0 0' },
    ], { duration: 1200, delay: order * 450, easing: 'ease-in-out' });
  }
  await done(flight);
  clone.remove();
}

/** picks: { player: [잔 번호], opponent: [...] }, broken: 깨진 잔 번호 목록. 두 사람이 동시에 마신다. */
export async function drink(picks, broken = []) {
  if (!enabled()) return;
  for (const i of broken) {
    glassImage(i)?.animate([
      { translate: '0 0' }, { translate: '-8px 0', rotate: '-12deg' }, { translate: '8px 0', rotate: '12deg' }, { translate: '0 0' },
    ], { duration: 260, iterations: 2 });
  }
  const jobs = ['player', 'opponent'].flatMap((who) => picks[who].map((i, order) => lift(i, who, order)));
  if (jobs.length) play('drink');
  await Promise.all(jobs);
}

/** 점수판의 취기가 before 에서 after 로 차오르고, 늘어난 만큼 떠오른다. */
export function gain(meter, { before, after, max, who }) {
  if (!enabled() || before === after) return;
  const diff = after - before;
  const value = meter.querySelector('strong');
  const bar = meter.querySelector('.bar div');
  const needle = meter.querySelector('.needle');
  const ratio = (v) => Math.min(1, v / max);
  const timing = { duration: 900, easing: 'ease-out' };
  bar.animate([{ width: `${ratio(before) * 100}%` }, { width: `${ratio(after) * 100}%` }], timing);
  needle.animate([{ transform: `rotate(${ratio(before) * 180 - 90}deg)` }, { transform: `rotate(${ratio(after) * 180 - 90}deg)` }], timing);

  const start = performance.now();
  const step = (now) => {
    const t = Math.max(0, Math.min(1, (now - start) / timing.duration));
    value.textContent = `${Math.round(before + diff * t)} / ${max}`;
    if (t < 1 && value.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);

  const up = diff > 0;
  meter.animate([{ translate: '0 0' }, { translate: '-6px 0' }, { translate: '6px 0' }, { translate: '-3px 0' }, { translate: '0 0' }], { duration: up ? 420 : 0 });
  const r = meter.getBoundingClientRect();
  const label = el('div', {
    class: `gain ${up ? 'up' : 'down'}`,
    style: `left:${r.left - 8}px;top:${r.top + r.height / 2}px`,
  }, `${up ? '+' : ''}${diff}`);
  document.body.append(label);
  label.animate([
    { translate: '-100% -50%', scale: '0.5', opacity: 0 },
    { translate: '-100% -50%', scale: '1.35', opacity: 1, offset: 0.2 },
    { translate: '-100% -50%', scale: '1', opacity: 1, offset: 0.7 },
    { translate: '-100% -130%', scale: '1', opacity: 0 },
  ], { duration: 1500, easing: 'ease-out' }).finished.then(() => label.remove(), () => label.remove());

  // 단테가 취하면 화면이 한 번 출렁인다.
  if (up && who === 'player') {
    $('#scene').animate([
      { filter: 'blur(0px)' }, { filter: 'blur(3px)', offset: 0.35 }, { filter: 'blur(0px)' },
    ], { duration: 700 });
  }
}

export const settle = (ms) => (enabled() ? sleep(ms) : Promise.resolve());
