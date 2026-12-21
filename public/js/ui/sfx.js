// 효과음. 음원 파일 없이 WebAudio 로 만든다.
// 부딪히는 소리는 배음이 어긋난 사인파를 짧게 울리고, 물·종이·깨지는 소리는 걸러낸 잡음으로 만든다.
const KEY = 'psst_sound';
let ctx = null;
let noiseBuffer = null;
let bus = null;
let on = globalThis.localStorage?.getItem(KEY) !== 'off';
const VOLUME_KEY = 'psst_volume';
const GAIN = 1.6;
let level = Number(globalThis.localStorage?.getItem(VOLUME_KEY) ?? 1);
if (!(level >= 0 && level <= 1)) level = 1;

/** 고음을 깎고, 작은 술집의 울림을 더한 출력단. */
function output() {
  if (bus) return bus;
  bus = ctx.createGain();
  bus.gain.value = GAIN * level;
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 7500;
  const limit = ctx.createDynamicsCompressor();
  const room = ctx.createConvolver();
  const length = Math.floor(ctx.sampleRate * 0.5);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const samples = impulse.getChannelData(c);
    for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  room.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.16;
  bus.connect(soft);
  soft.connect(limit);
  soft.connect(room);
  room.connect(wet);
  wet.connect(limit);
  limit.connect(ctx.destination);
  return bus;
}

/** 툭 튀지 않게 아주 짧게 올렸다가 서서히 줄인다. */
function envelope(t, dur, gain, attack) {
  const vol = ctx.createGain();
  vol.gain.setValueAtTime(0.0001, t);
  vol.gain.exponentialRampToValueAtTime(gain, t + attack);
  vol.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  vol.connect(output());
  return vol;
}

function tone(freq, { at = 0, dur = 0.12, gain = 0.1, to = freq, attack = 0.004 } = {}) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  osc.connect(envelope(t, dur, gain, attack));
  osc.start(t);
  osc.stop(t + dur);
}

/** 걸러낸 잡음. */
function noise({ at = 0, dur = 0.15, freq = 1500, to = freq, q = 1, gain = 0.12, type = 'bandpass', attack = 0.006 } = {}) {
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
  filter.connect(envelope(t, dur, gain, attack));
  source.start(t, Math.random() * 0.5);
  source.stop(t + dur);
}

/** 여러 배음이 저마다 다른 속도로 사그라든다. [배수, 크기, 길이 비율] */
function struck(partials, freq, { at = 0, dur = 0.3, gain = 0.1 } = {}) {
  const detune = 1 + (Math.random() - 0.5) * 0.015; // 칠 때마다 조금씩 다르게
  for (const [ratio, level, length] of partials) tone(freq * ratio * detune, { at, dur: dur * length, gain: gain * level });
}

const GLASS = [[1, 1, 1], [2.32, 0.5, 0.6], [4.25, 0.25, 0.35], [6.63, 0.1, 0.2]];
const WOOD = [[1, 1, 1], [2.76, 0.3, 0.45], [5.4, 0.1, 0.25]];
const CHIME = [[1, 1, 1], [2, 0.3, 0.7], [3.01, 0.12, 0.45], [4.2, 0.05, 0.3]];
const METAL = [[1, 1, 1], [1.48, 0.6, 0.8], [2.09, 0.45, 0.6], [2.56, 0.3, 0.45]];

const clink = (freq, opts) => { struck(GLASS, freq, opts); noise({ at: opts?.at, dur: 0.015, freq: 5000, type: 'highpass', gain: 0.03, attack: 0.001 }); };
const knock = (freq, opts = {}) => { struck(WOOD, freq, { dur: 0.09, ...opts }); noise({ at: opts.at, dur: 0.02, freq: freq * 4, gain: (opts.gain ?? 0.1) * 0.5, attack: 0.001 }); };
const coin = (freq, opts) => struck(METAL, freq, opts);
const melody = (list, step, opts) => list.forEach((f, i) => struck(CHIME, f, { at: i * step, ...opts }));
/** 액체 속 공기 방울 하나. */
const bubble = (at, freq, gain = 0.07) => tone(freq, { at, to: freq * 1.9, dur: 0.06, gain, attack: 0.012 });
const swish = (freq, to, opts = {}) => noise({ freq, to, q: 0.7, dur: 0.16, gain: 0.08, attack: 0.05, ...opts });
/** 낮게 쿵 울린다. */
const thud = (freq, { at = 0, dur = 0.3, gain = 0.25 } = {}) => {
  tone(freq, { at, to: freq * 0.5, dur, gain });
  noise({ at, dur: dur * 0.5, freq: freq * 3, type: 'lowpass', gain: gain * 0.6 });
};

export const SOUNDS = {
  // 화면 조작
  click: () => knock(420, { gain: 0.16 }),
  open: () => swish(700, 1600, { gain: 0.1 }),
  change: () => { knock(520, { gain: 0.07 }); knock(700, { at: 0.06, gain: 0.07 }); },
  error: () => { knock(170, { gain: 0.2, dur: 0.13 }); knock(150, { at: 0.11, gain: 0.2, dur: 0.15 }); },
  // 술과 잔
  glass: () => clink(1900, { dur: 0.25, gain: 0.08 }),
  unpick: () => clink(1450, { dur: 0.14, gain: 0.05 }),
  claim: () => { swish(500, 900, { gain: 0.06 }); clink(1700, { at: 0.16, dur: 0.22, gain: 0.07 }); },
  bottle: () => [0, 0.09, 0.18].forEach((at, i) => { knock(240 + i * 30, { at, gain: 0.1 }); clink(1100 + i * 180, { at, dur: 0.18, gain: 0.04 }); }),
  reroll: () => { swish(1500, 400, { dur: 0.3, gain: 0.09 }); [0.1, 0.17, 0.26].forEach((at, i) => clink(1200 + i * 260, { at, dur: 0.16, gain: 0.045 })); },
  pour: () => {
    noise({ dur: 0.75, freq: 900, to: 2200, q: 1.5, gain: 0.07, attack: 0.1 });
    for (let at = 0.04; at < 0.68; at += 0.045) bubble(at, 280 + at * 500 + Math.random() * 220, 0.045);
  },
  shuffle: () => [0, 0.11, 0.22, 0.33].forEach((at, i) => { swish(1800, 1100, { at, dur: 0.1, gain: 0.05 }); clink(1500 + (i % 2) * 350, { at: at + 0.07, dur: 0.12, gain: 0.04 }); }),
  cheers: () => { clink(2050, { dur: 0.6, gain: 0.1 }); clink(2480, { at: 0.035, dur: 0.5, gain: 0.08 }); },
  drink: () => [0, 0.17, 0.35].forEach((at, i) => { bubble(at, 210 - i * 25, 0.16); noise({ at, dur: 0.07, freq: 500, type: 'lowpass', gain: 0.09 }); }),
  shatter: () => {
    noise({ dur: 0.3, freq: 3500, type: 'highpass', gain: 0.16, attack: 0.001 });
    for (let i = 0; i < 7; i++) clink(1800 + Math.random() * 2600, { at: 0.02 + Math.random() * 0.25, dur: 0.14, gain: 0.04 });
  },
  snap: () => {
    noise({ dur: 0.09, freq: 4200, type: 'highpass', gain: 0.2, attack: 0.001 });
    clink(2900, { dur: 0.5, gain: 0.09 });
    thud(90, { at: 0.05, dur: 0.4, gain: 0.18 });
    clink(1500, { at: 0.13, dur: 0.4, gain: 0.05 });
  },
  // 취기
  intoxUp: () => { for (let i = 0; i < 6; i++) bubble(i * 0.07, 260 + i * 70, 0.08); },
  intoxDown: () => { swish(2500, 700, { dur: 0.4, gain: 0.05 }); melody([880, 659], 0.13, { dur: 0.3, gain: 0.05 }); },
  strong: () => { thud(110, { dur: 0.5, gain: 0.3 }); swish(300, 1800, { at: 0.04, dur: 0.35, gain: 0.07 }); },
  // 카드와 동전
  draw: () => swish(3500, 1800, { dur: 0.11, gain: 0.18, attack: 0.02 }),
  card: () => { swish(2800, 1400, { dur: 0.1, gain: 0.08, attack: 0.02 }); knock(300, { at: 0.08, gain: 0.14 }); },
  nullify: () => { thud(160, { dur: 0.25 }); swish(3000, 500, { dur: 0.3, gain: 0.09, attack: 0.01 }); },
  flip: () => coin(2600, { dur: 0.05, gain: 0.02 }),
  stop: () => { knock(350, { gain: 0.12 }); coin(1750, { at: 0.02, dur: 0.45, gain: 0.07 }); },
  // 상점과 보상
  buy: () => { [0, 0.06, 0.13].forEach((at, i) => coin(2100 + i * 240, { at, dur: 0.2, gain: 0.05 })); coin(1600, { at: 0.2, dur: 0.4, gain: 0.05 }); },
  reward: () => { melody([523, 659, 784], 0.08, { dur: 0.45, gain: 0.07 }); for (let i = 0; i < 6; i++) coin(1900 + Math.random() * 900, { at: 0.2 + i * 0.05, dur: 0.15, gain: 0.03 }); },
  levelup: () => { melody([523, 659, 784, 1047], 0.09, { dur: 0.7, gain: 0.08 }); clink(2400, { at: 0.36, dur: 0.6, gain: 0.04 }); },
  // 진행
  rule: () => { thud(80, { dur: 0.7, gain: 0.3 }); struck(CHIME, 196, { at: 0.02, dur: 0.9, gain: 0.08 }); struck(CHIME, 208, { at: 0.02, dur: 0.9, gain: 0.05 }); },
  turn: () => melody([659, 880], 0.11, { dur: 0.35, gain: 0.07 }),
  warn: () => knock(880, { gain: 0.1 }),
  match: () => melody([440, 554, 659, 880], 0.1, { dur: 0.45, gain: 0.07 }),
  round: () => { thud(130, { gain: 0.14 }); melody([523, 784], 0.14, { dur: 0.55, gain: 0.08 }); },
  tick: () => { knock(1500, { dur: 0.03, gain: 0.08 }); knock(1150, { at: 0.18, dur: 0.035, gain: 0.08 }); },
  blip: () => knock(300 + Math.random() * 60, { dur: 0.035, gain: 0.025 }),
  win: () => melody([523, 659, 784, 1047], 0.11, { dur: 0.6, gain: 0.09 }),
  lose: () => { melody([392, 311, 233], 0.22, { dur: 0.7, gain: 0.09 }); thud(75, { at: 0.44, dur: 0.6, gain: 0.18 }); },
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
export function setSound(value) {
  on = value;
  localStorage.setItem(KEY, on ? 'on' : 'off');
}

export const volume = () => level;
export function setVolume(value) {
  level = Math.min(1, Math.max(0, value));
  localStorage.setItem(VOLUME_KEY, String(level));
  if (bus) bus.gain.value = GAIN * level;
}
