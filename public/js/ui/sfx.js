// 효과음. 음원 파일 없이 WebAudio 로 만든다.
const KEY = 'psst_sound';
let ctx = null;
let on = localStorage.getItem(KEY) !== 'off';

function tone(freq, { at = 0, dur = 0.12, type = 'triangle', gain = 0.12, to = freq } = {}) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  vol.gain.setValueAtTime(gain, t);
  vol.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(vol).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur);
}

const SOUNDS = {
  glass: () => tone(1800, { dur: 0.08, type: 'sine' }),
  card: () => { tone(420, { dur: 0.07 }); tone(640, { at: 0.06, dur: 0.1 }); },
  strong: () => { tone(160, { to: 50, dur: 0.35, type: 'sawtooth', gain: 0.18 }); tone(2400, { dur: 0.15, type: 'sine', gain: 0.06 }); },
  drink: () => { tone(300, { to: 180, dur: 0.1, type: 'sine' }); tone(260, { at: 0.12, to: 150, dur: 0.12, type: 'sine' }); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.1, dur: 0.22 })),
  lose: () => [392, 311, 233].forEach((f, i) => tone(f, { at: i * 0.18, dur: 0.3, type: 'sawtooth', gain: 0.1 })),
};

export function play(name) {
  if (!on) return;
  try {
    ctx ??= new AudioContext();
    ctx.resume();
    SOUNDS[name]?.();
  } catch { /* 소리를 못 내는 환경 */ }
}

export const soundOn = () => on;
export function toggleSound() {
  on = !on;
  localStorage.setItem(KEY, on ? 'on' : 'off');
  return on;
}
