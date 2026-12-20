// 효과음. 음원 파일 없이 WebAudio 로 만든다.
const KEY = 'psst_sound';
let ctx = null;
let noiseBuffer = null;
let on = globalThis.localStorage?.getItem(KEY) !== 'off';

function envelope(t, dur, gain) {
  const vol = ctx.createGain();
  vol.gain.setValueAtTime(gain, t);
  vol.gain.exponentialRampToValueAtTime(0.001, t + dur);
  vol.connect(ctx.destination);
  return vol;
}

function tone(freq, { at = 0, dur = 0.12, type = 'triangle', gain = 0.12, to = freq } = {}) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  osc.connect(envelope(t, dur, gain));
  osc.start(t);
  osc.stop(t + dur);
}

/** 걸러낸 잡음: 물 붓는 소리, 깨지는 소리, 종이 스치는 소리에 쓴다. */
function noise({ at = 0, dur = 0.15, freq = 1500, to = freq, q = 1, gain = 0.12, type = 'bandpass' } = {}) {
  const t = ctx.currentTime + at;
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(freq, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + dur);
  source.connect(filter);
  filter.connect(envelope(t, dur, gain));
  source.start(t);
  source.stop(t + dur);
}

const notes = (list, step, opts) => list.forEach((f, i) => tone(f, { at: i * step, ...opts }));

export const SOUNDS = {
  // 화면 조작
  click: () => tone(520, { to: 380, dur: 0.05, gain: 0.07 }),
  open: () => noise({ dur: 0.18, freq: 500, to: 2200, gain: 0.05 }),
  change: () => notes([600, 800], 0.05, { dur: 0.06, gain: 0.06 }),
  error: () => notes([180, 150], 0.09, { dur: 0.1, type: 'square', gain: 0.06 }),
  // 술과 잔
  glass: () => { tone(1800, { dur: 0.09, type: 'sine' }); tone(2700, { dur: 0.06, type: 'sine', gain: 0.04 }); },
  unpick: () => tone(900, { to: 700, dur: 0.07, type: 'sine', gain: 0.08 }),
  claim: () => { noise({ dur: 0.16, freq: 900, to: 2400, gain: 0.07 }); tone(1500, { at: 0.14, dur: 0.1, type: 'sine', gain: 0.09 }); },
  bottle: () => notes([700, 900, 1100], 0.07, { dur: 0.1, type: 'sine', gain: 0.07 }),
  reroll: () => { noise({ dur: 0.3, freq: 2000, to: 300, gain: 0.1 }); notes([500, 640, 500, 820], 0.07, { dur: 0.07, gain: 0.07 }); },
  pour: () => { noise({ dur: 0.7, freq: 600, to: 1700, q: 6, gain: 0.16 }); [0.1, 0.25, 0.42, 0.55].forEach((at) => tone(350, { at, to: 600, dur: 0.08, type: 'sine', gain: 0.05 })); },
  shuffle: () => [0, 0.11, 0.22, 0.33].forEach((at, i) => { noise({ at, dur: 0.09, freq: 1200 + i * 250, gain: 0.08 }); tone(1600 + (i % 2) * 300, { at: at + 0.06, dur: 0.05, type: 'sine', gain: 0.04 }); }),
  cheers: () => { tone(2100, { dur: 0.35, type: 'sine', gain: 0.1 }); tone(2640, { at: 0.02, dur: 0.3, type: 'sine', gain: 0.07 }); },
  drink: () => { tone(300, { to: 180, dur: 0.1, type: 'sine' }); tone(260, { at: 0.12, to: 150, dur: 0.12, type: 'sine' }); tone(230, { at: 0.26, to: 120, dur: 0.14, type: 'sine' }); },
  shatter: () => { noise({ dur: 0.35, freq: 4000, type: 'highpass', gain: 0.18 }); [3100, 2500, 3700].forEach((f, i) => tone(f, { at: i * 0.04, dur: 0.12, type: 'sine', gain: 0.06 })); },
  // 취기
  intoxUp: () => tone(220, { to: 660, dur: 0.6, type: 'sawtooth', gain: 0.07 }),
  intoxDown: () => tone(880, { to: 330, dur: 0.5, type: 'sine', gain: 0.1 }),
  strong: () => { tone(160, { to: 50, dur: 0.35, type: 'sawtooth', gain: 0.18 }); tone(2400, { dur: 0.15, type: 'sine', gain: 0.06 }); },
  // 카드와 동전
  draw: () => noise({ dur: 0.1, freq: 3000, to: 1500, gain: 0.08 }),
  card: () => { noise({ dur: 0.08, freq: 2500, gain: 0.07 }); tone(420, { dur: 0.07 }); tone(640, { at: 0.06, dur: 0.1 }); },
  nullify: () => { tone(700, { to: 90, dur: 0.3, type: 'square', gain: 0.07 }); noise({ dur: 0.2, freq: 800, gain: 0.06 }); },
  flip: () => tone(1300, { dur: 0.03, type: 'square', gain: 0.025 }),
  stop: () => { tone(988, { dur: 0.08 }); tone(1319, { at: 0.07, dur: 0.2 }); },
  // 상점과 보상
  buy: () => { notes([1047, 1319], 0.06, { dur: 0.09, type: 'square', gain: 0.05 }); noise({ at: 0.1, dur: 0.18, freq: 6000, type: 'highpass', gain: 0.06 }); tone(2093, { at: 0.14, dur: 0.3, type: 'sine', gain: 0.08 }); },
  reward: () => notes([784, 988, 1175, 988, 1568], 0.07, { dur: 0.14, gain: 0.08 }),
  levelup: () => { notes([523, 659, 784, 1047, 1319], 0.08, { dur: 0.25 }); noise({ at: 0.3, dur: 0.4, freq: 7000, type: 'highpass', gain: 0.04 }); },
  // 진행
  rule: () => { tone(98, { dur: 0.7, type: 'sawtooth', gain: 0.14 }); tone(147, { at: 0.02, dur: 0.6, type: 'sawtooth', gain: 0.08 }); },
  turn: () => notes([660, 880], 0.1, { dur: 0.16, type: 'sine', gain: 0.1 }),
  warn: () => tone(1000, { dur: 0.09, type: 'square', gain: 0.05 }),
  match: () => notes([440, 554, 659, 880], 0.09, { dur: 0.18, type: 'square', gain: 0.05 }),
  round: () => notes([523, 784], 0.14, { dur: 0.3 }),
  tick: () => [0, 0.16].forEach((at) => noise({ at, dur: 0.025, freq: 3500, q: 8, gain: 0.25 })),
  blip: () => tone(440, { dur: 0.025, type: 'square', gain: 0.018 }),
  win: () => notes([523, 659, 784, 1047], 0.1, { dur: 0.22 }),
  lose: () => notes([392, 311, 233], 0.18, { dur: 0.3, type: 'sawtooth', gain: 0.1 }),
};

export function play(name) {
  // 사용자가 아직 화면을 누르지 않았으면 브라우저가 소리를 막는다. 쌓였다가 한꺼번에 나지 않게 버린다.
  if (!on || globalThis.navigator?.userActivation?.hasBeenActive === false) return;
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
