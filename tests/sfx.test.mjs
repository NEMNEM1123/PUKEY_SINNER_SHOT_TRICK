import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// WebAudio 가 받아들이지 않는 값(0 이하 지수 램프, 음수 시각)을 잡는 가짜 컨텍스트.
const param = () => ({
  value: 0,
  setValueAtTime(v, t) { assert.ok(Number.isFinite(v) && t >= 0); },
  exponentialRampToValueAtTime(v, t) { assert.ok(v > 0 && Number.isFinite(v) && t > 0); },
});
const node = () => ({ connect: (n) => n, start() {}, stop() {}, frequency: param(), gain: param(), Q: param() });
// 원본은 사인파와 잡음만 쓴다 (기계음이 나는 사각·톱니파 금지).
let made = 0;
globalThis.AudioContext = class {
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  resume() {}
  createOscillator() { made++; return node(); }
  createGain() { return node(); }
  createBiquadFilter() { return node(); }
  createBufferSource() { made++; return node(); }
  createConvolver() { return node(); }
  createDynamicsCompressor() { return node(); }
  createBuffer() { return { getChannelData: () => new Float32Array(100) }; }
};

const { SOUNDS, play } = await import('../public/js/ui/sfx.js');

test('모든 효과음이 오류 없이 만들어진다', () => {
  play('click'); // 컨텍스트 준비
  for (const [name, make] of Object.entries(SOUNDS)) {
    const before = made;
    make();
    assert.ok(made > before, name);
  }
});

test('코드에서 부르는 효과음 이름은 모두 있다', () => {
  const root = new URL('../public/js/', import.meta.url);
  for (const file of readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js'))) {
    const source = readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8');
    for (const [, name] of source.matchAll(/\bplay\('(\w+)'\)/g)) assert.ok(SOUNDS[name], `${file}: ${name}`);
  }
});
