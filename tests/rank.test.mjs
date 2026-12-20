import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tierOf, applyResult, carryOver, seasonAt, freshRating, nextElo, SEASON_EPOCH, SEASON_MS } from '../src/rank.js';

const settled = (over) => ({ ...freshRating(), placement_left: 0, ...over });

test('등급 구간', () => {
  assert.deepEqual([0, 299, 300, 1800, 2399, 2400].map((p) => tierOf(p).short), ['9급', '9급', '8급', '3급', '2급', '1급']);
  assert.equal(tierOf(2500, { top: true }).short, '특색');
  assert.equal(tierOf(0).asset, 'rank_9');
});

test('승리 +25, 오버킬 +5, 패배 −20, 이탈 −30', () => {
  const base = settled({ rank_points: 950 });
  const go = (o) => applyResult(base, { opponentElo: 1000, ...o }).rank_points - 950;
  assert.equal(go({ won: true }), 25);
  assert.equal(go({ won: true, overkill: true }), 30);
  assert.equal(go({ won: false }), -20);
  assert.equal(go({ won: false, leaver: true }), -30);
});

test('실력치가 점수보다 200 이상 높으면 승리 +35, 배치 5판은 2배', () => {
  assert.equal(applyResult(settled({ rank_points: 100 }), { opponentElo: 1000, won: true }).rank_points, 135);
  const first = applyResult(freshRating(), { opponentElo: 1000, won: true });
  assert.equal(first.rank_points, 70);
  assert.equal(first.placement_left, 4);
});

test('3급 미만은 강등 없음, 3급부터 강등, 점수는 0 미만이 되지 않는다', () => {
  const lose = (p) => applyResult(settled({ rank_points: p }), { opponentElo: 1000, won: false }).rank_points;
  assert.equal(lose(905), 900);
  assert.equal(lose(5), 0);
  assert.equal(lose(1805), 1785);
});

test('Elo 와 시즌 초기화', () => {
  assert.equal(nextElo(1000, 1000, true), 1016);
  assert.equal(seasonAt(SEASON_EPOCH), 1);
  assert.equal(seasonAt(SEASON_EPOCH + SEASON_MS), 2);
  const next = carryOver({ season: 1, elo: 1200, rank_points: 901, wins: 9, losses: 1, placement_left: 0 }, 2);
  assert.deepEqual([next.elo, next.rank_points, next.wins, next.placement_left], [1200, 450, 0, 5]);
});
