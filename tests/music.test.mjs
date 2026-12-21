import { test } from 'node:test';
import assert from 'node:assert/strict';

// 브라우저 API 없이 곡 데이터(barEvents)만 검증한다.
const { TRACKS, barEvents } = await import('../public/js/ui/music.js');

const INSTRUMENTS = ['epiano', 'bass', 'pad', 'drone', 'bell', 'tick', 'kick', 'hat', 'brush'];

test('모든 곡의 모든 마디가 올바른 음을 만든다', () => {
  for (const name of Object.keys(TRACKS)) {
    for (let bar = 0; bar < 64; bar++) {
      const events = barEvents(name, bar);
      assert.ok(events.length > 0, `${name} ${bar}마디가 비어 있다`);
      for (const e of events) {
        assert.ok(Number.isInteger(e.step) && e.step >= 0 && e.step < 16, `${name} ${bar}: step ${e.step}`);
        assert.ok(INSTRUMENTS.includes(e.inst), `${name}: 알 수 없는 악기 ${e.inst}`);
        assert.ok(Number.isFinite(e.midi) && e.midi >= 0 && e.midi < 128, `${name}: midi ${e.midi}`);
        assert.ok(e.dur > 0 && e.gain > 0 && e.gain < 0.5, `${name}: dur/gain`);
      }
    }
  }
});

test('같은 마디는 늘 같은 음이다', () => {
  for (const name of Object.keys(TRACKS)) {
    assert.deepEqual(barEvents(name, 5), barEvents(name, 5));
  }
});

test('곡은 8마디를 돈다', () => {
  for (const t of Object.values(TRACKS)) assert.equal(t.chords.length, 8);
});
