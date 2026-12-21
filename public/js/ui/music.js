// 배경음악. 음원 파일 없이 WebAudio 로 코드가 직접 연주한다 (효과음과 같은 방식).
// 곡은 마디마다 "무슨 음을 언제 칠지"를 계산하는 순수 함수(barEvents)와, 그것을 실제 소리로 바꾸는 연주기로 나뉜다.
// 곡 3개: lounge(술집, 타이틀, 휴식), battle(대결), somber(대화와 엔딩).
const KEY = 'psst_music';
const VOLUME_KEY = 'psst_music_volume';
const STEPS = 16; // 한 마디 = 16분음표 16개

let on = globalThis.localStorage?.getItem(KEY) !== 'off';
let level = Number(globalThis.localStorage?.getItem(VOLUME_KEY) ?? 0.6);
if (!(level >= 0 && level <= 1)) level = 0.6;

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** 같은 마디는 늘 같은 음이 나오게 하는 작은 난수. */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// ── 곡 정의 ──
// chords: 마디마다 { bass, tones }. 8마디를 돌린다.
export const TRACKS = {
  lounge: {
    bpm: 74, swing: 0.28, gain: 0.9,
    scale: [62, 65, 67, 69, 72, 74, 77], // 레 도리아 5음 위주
    chords: [
      { bass: 38, tones: [53, 57, 60, 64] },      // Dm9
      { bass: 38, tones: [53, 57, 60, 64] },
      { bass: 43, tones: [59, 64, 65] },          // G13
      { bass: 43, tones: [59, 64, 65] },
      { bass: 36, tones: [52, 55, 59, 62] },      // Cmaj7
      { bass: 41, tones: [52, 57, 60, 64] },      // Fmaj7
      { bass: 47, tones: [57, 62, 65] },          // Bm7b5
      { bass: 45, tones: [55, 61, 64, 70] },      // A7b9
    ],
  },
  battle: {
    bpm: 98, swing: 0, gain: 0.85,
    scale: [62, 63, 67, 69, 70, 74, 75], // 레 프리지아
    chords: [
      { bass: 26, tones: [50, 57] }, { bass: 26, tones: [50, 57] },
      { bass: 27, tones: [51, 58] }, { bass: 26, tones: [50, 57] },
      { bass: 26, tones: [50, 57] }, { bass: 31, tones: [55, 62] },
      { bass: 27, tones: [51, 58] }, { bass: 25, tones: [49, 56] },
    ],
  },
  somber: {
    bpm: 58, swing: 0, gain: 1,
    scale: [69, 71, 72, 76, 79, 81], // 라 단조
    chords: [
      { bass: 33, tones: [57, 60, 64] },          // Am
      { bass: 29, tones: [53, 57, 60] },          // F
      { bass: 36, tones: [55, 60, 64] },          // C
      { bass: 31, tones: [55, 59, 62] },          // G
      { bass: 33, tones: [57, 60, 64] },
      { bass: 29, tones: [53, 57, 60] },
      { bass: 38, tones: [57, 62, 65] },          // Dm
      { bass: 40, tones: [56, 59, 62] },          // E
    ],
  },
};

/**
 * track 의 bar 번째 마디에서 칠 음 목록.
 * { step: 0~15, inst, midi, dur(박 단위 아닌 16분음표 수), gain }
 */
export function barEvents(name, bar) {
  const t = TRACKS[name];
  const i = bar % t.chords.length;
  const chord = t.chords[i];
  const next = t.chords[(i + 1) % t.chords.length];
  const r = rng(bar * 7919 + name.length * 104729 + i);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const ev = [];
  const add = (step, inst, midi, dur, gain) => ev.push({ step, inst, midi, dur, gain });

  if (name === 'lounge') {
    // 걷는 베이스: 근음, 5도, 근음(높게), 다음 코드로 붙는 음
    [[0, chord.bass], [4, chord.bass + 7], [8, chord.bass + 12], [12, next.bass + (next.bass > chord.bass ? -1 : 1)]]
      .forEach(([s, m]) => add(s, 'bass', m, 4, 0.16));
    // 전자 피아노 반주
    for (const s of [0, 6, 10]) if (s === 0 || r() < 0.8) chord.tones.forEach((m) => add(s, 'epiano', m, s === 0 ? 6 : 3, 0.05));
    // 브러시 소리
    for (const s of [2, 6, 10, 14]) add(s, 'hat', 0, 1, 0.025);
    for (const s of [4, 12]) add(s, 'brush', 0, 2, 0.03);
    // 드문드문 나오는 멜로디: 2마디 단위로 같은 모양이 돌아온다
    const m = rng((bar >> 1) * 31 + 7);
    let at = Math.floor(m() * 3) * 2;
    while (at < 15) {
      if (m() < 0.6) add(at, 'epiano', pick(TRACKS.lounge.scale) + (m() < 0.2 ? 12 : 0), 3 + Math.floor(m() * 3), 0.07);
      at += 2 + Math.floor(m() * 4) * 2;
    }
  } else if (name === 'battle') {
    // 시계 초침: 4분음표마다 똑딱, 박자마다 높낮이를 바꿈
    for (const s of [0, 4, 8, 12]) add(s, 'tick', s % 8 === 0 ? 1 : 0, 1, 0.06);
    // 심장 박동
    if (bar % 2 === 0) { add(0, 'kick', 0, 2, 0.28); add(3, 'kick', 0, 2, 0.2); }
    // 낮은 오스티나토
    for (const [s, off] of [[0, 0], [3, 0], [6, 1], [8, 0], [11, 0], [14, 1]]) add(s, 'bass', chord.bass + (off ? 1 : 0), 2, 0.2);
    // 어두운 드론
    if (bar % 2 === 0) chord.tones.forEach((mm) => add(0, 'drone', mm - 12, 16 * 2, 0.045));
    // 사이사이 어긋난 종 소리
    if (bar % 4 === 3) { add(2, 'bell', 81, 6, 0.04); add(2, 'bell', 87, 6, 0.03); }
    if (bar % 4 === 1 && r() < 0.7) add(10, 'bell', pick(TRACKS.battle.scale) + 12, 5, 0.035);
  } else {
    // somber: 길게 깔리는 화음과 느린 종 멜로디, 아주 작은 시계 소리
    chord.tones.forEach((mm) => add(0, 'pad', mm, 16, 0.045));
    add(0, 'bass', chord.bass, 16, 0.14);
    add(0, 'tick', 0, 1, 0.025); add(8, 'tick', 0, 1, 0.02);
    const m = rng(bar * 13 + 5);
    for (const s of [2, 6, 10, 14]) if (m() < 0.45) add(s, 'bell', pick(TRACKS.somber.scale), 8, 0.055);
  }
  return ev;
}

// ── 연주기 ──
let ctx = null;
let master = null;
let current = null; // { name, gain, timer, ... }
let wanted = null;  // 틀고 싶은 곡 (사용자가 화면을 누르기 전에는 못 튼다)
let noiseBuffer = null;

function graph() {
  if (master) return master;
  master = ctx.createGain();
  master.gain.value = level;
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 5200;
  const limit = ctx.createDynamicsCompressor();
  const room = ctx.createConvolver();
  const length = Math.floor(ctx.sampleRate * 1.6);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = impulse.getChannelData(c);
    for (let i = 0; i < length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.5;
  }
  room.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.32;
  master.connect(soft);
  soft.connect(limit);
  soft.connect(room);
  room.connect(wet);
  wet.connect(limit);
  limit.connect(ctx.destination);
  return master;
}

function voice(dest, t, dur, gain, attack, release = 0.25) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack);
  g.gain.setValueAtTime(Math.max(gain, 0.0002), t + Math.max(attack, dur - release));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(dest);
  return g;
}

function osc(type, freq, t, dur, dest, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.detune.value = detune;
  o.connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

function noiseHit(dest, t, dur, freq, type, gain) {
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  src.connect(f);
  f.connect(voice(dest, t, dur, gain, 0.003, dur * 0.8));
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

const INSTRUMENTS = {
  epiano: (dest, t, e, sec) => {
    const f = hz(e.midi);
    const v = voice(dest, t, sec * 1.4, e.gain, 0.006, sec);
    osc('sine', f, t, sec * 1.4, v);
    const tine = voice(v, t, 0.5, 0.35, 0.002, 0.45); // 건반을 칠 때 나는 맑은 소리
    osc('sine', f * 3.5, t, 0.55, tine);
  },
  bass: (dest, t, e, sec) => {
    const v = voice(dest, t, sec, e.gain, 0.01, sec * 0.5);
    osc('triangle', hz(e.midi), t, sec, v);
    if (e.midi >= 40) osc('sine', hz(e.midi) / 2, t, sec, v);
  },
  pad: (dest, t, e, sec) => {
    const v = voice(dest, t, sec, e.gain, 1.4, 2.2);
    osc('sine', hz(e.midi), t, sec, v, -6);
    osc('triangle', hz(e.midi), t, sec, v, 7);
  },
  drone: (dest, t, e, sec) => {
    const v = voice(dest, t, sec, e.gain, 1.2, 1.6);
    osc('sawtooth', hz(e.midi), t, sec, v, -4);
    osc('sine', hz(e.midi) * 0.5, t, sec, v);
  },
  bell: (dest, t, e, sec) => {
    const f = hz(e.midi);
    for (const [ratio, lv, len] of [[1, 1, 1], [2.76, 0.4, 0.6], [5.4, 0.15, 0.35]]) {
      osc('sine', f * ratio, t, sec * len, voice(dest, t, sec * len, e.gain * lv, 0.003, sec * len * 0.9));
    }
  },
  tick: (dest, t, e) => {
    const f = e.midi ? 1900 : 1450;
    osc('sine', f, t, 0.05, voice(dest, t, 0.05, e.gain, 0.001, 0.045));
    noiseHit(dest, t, 0.02, 4500, 'highpass', e.gain * 0.5);
  },
  kick: (dest, t, e) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    o.connect(voice(dest, t, 0.26, e.gain, 0.004, 0.22));
    o.start(t);
    o.stop(t + 0.3);
  },
  hat: (dest, t, e) => noiseHit(dest, t, 0.05, 7000, 'highpass', e.gain),
  brush: (dest, t, e) => noiseHit(dest, t, 0.16, 2400, 'bandpass', e.gain),
};

function startTrack(name) {
  const def = TRACKS[name];
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(def.gain, ctx.currentTime + 1.6);
  gain.connect(graph());
  const stepSec = 60 / def.bpm / 4;
  const track = { name, gain, timer: 0, next: ctx.currentTime + 0.15, step: 0, events: [] };
  const pump = () => {
    while (track.next < ctx.currentTime + 0.3) {
      const slot = track.step % STEPS;
      if (slot === 0) track.events = barEvents(name, Math.floor(track.step / STEPS));
      // 홀수 8분음표를 살짝 늦춰 흔들리는 느낌을 낸다
      const swing = slot % 4 === 2 ? def.swing * stepSec * 2 : 0;
      for (const e of track.events) {
        if (e.step !== slot) continue;
        INSTRUMENTS[e.inst]?.(gain, track.next + swing, e, e.dur * stepSec);
      }
      track.next += stepSec;
      track.step += 1;
    }
  };
  pump();
  track.timer = setInterval(pump, 90);
  return track;
}

function stopTrack(track) {
  if (!track) return;
  clearInterval(track.timer);
  const t = ctx.currentTime;
  track.gain.gain.cancelScheduledValues(t);
  track.gain.gain.setValueAtTime(Math.max(track.gain.gain.value, 0.0002), t);
  track.gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
  setTimeout(() => track.gain.disconnect(), 1500);
}

function canPlay() {
  return on && level > 0 && globalThis.navigator?.userActivation?.hasBeenActive !== false;
}

function sync() {
  if (!canPlay() || !wanted) {
    if (current) { try { stopTrack(current); } catch { /* 이미 멈춤 */ } current = null; }
    return;
  }
  if (current?.name === wanted) return;
  try {
    ctx ??= new AudioContext();
    ctx.resume();
    stopTrack(current);
    current = startTrack(wanted);
  } catch { /* 소리를 못 내는 환경 */ }
}

/** 틀고 싶은 곡을 알린다. null 이면 끈다. 사용자가 화면을 한 번 누른 뒤에야 실제로 소리가 난다. */
export function playMusic(name) {
  wanted = name && TRACKS[name] ? name : null;
  sync();
}

if (globalThis.document) {
  // 처음 누르는 순간 (브라우저가 소리를 풀어 주는 때) 에 이어서 튼다.
  for (const type of ['pointerdown', 'keydown']) {
    document.addEventListener(type, () => sync(), { capture: true });
  }
  // 탭이 가려지면 멈춰서 배터리를 아낀다.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else if (canPlay()) ctx.resume();
  });
}

export const musicOn = () => on;
export function setMusic(value) {
  on = value;
  localStorage.setItem(KEY, on ? 'on' : 'off');
  sync();
}

export const musicVolume = () => level;
export function setMusicVolume(value) {
  level = Math.min(1, Math.max(0, value));
  localStorage.setItem(VOLUME_KEY, String(level));
  if (master) master.gain.value = level;
  sync();
}
