// 랭크 점수, 등급, 배치, 시즌, 매치 기록 (DESIGN 4.5).
import { json } from './auth.js';

export const SEASON_EPOCH = Date.UTC(2026, 11, 1); // 시즌 1 시작
export const SEASON_MS = 8 * 7 * 24 * 60 * 60 * 1000;
const K = 32;
const NAMES = ['9급', '8급', '7급', '6급', '5급', '4급', '3급', '2급', '1급'];
const DEMOTION_FROM = 1800; // 3급부터 강등이 있다

export const seasonAt = (now = Date.now()) => Math.max(1, Math.floor((now - SEASON_EPOCH) / SEASON_MS) + 1);

export function tierOf(points, { top = false } = {}) {
  if (top && points >= 2400) return { name: '특색', short: '특색', asset: 'rank_color', floor: 2400, next: null };
  const i = Math.min(8, Math.floor(points / 300));
  return { name: `${NAMES[i]} 해결사`, short: NAMES[i], asset: `rank_${9 - i}`, floor: i * 300, next: i < 8 ? (i + 1) * 300 : null };
}

export const freshRating = () => ({ elo: 1000, rank_points: 0, wins: 0, losses: 0, placement_left: 5 });

/** 지난 시즌 기록에서 이번 시즌 시작값을 만든다. 점수는 시즌마다 절반. */
export function carryOver(previous, season) {
  if (!previous) return freshRating();
  if (previous.season === season) return previous;
  let points = previous.rank_points;
  for (let s = previous.season; s < season; s++) points = Math.floor(Math.max(0, points * 0.5));
  return { ...freshRating(), elo: previous.elo, rank_points: points };
}

export const nextElo = (mine, theirs, won) => Math.round(mine + K * ((won ? 1 : 0) - 1 / (1 + 10 ** ((theirs - mine) / 400))));

/** 한 사람의 결과 반영. */
export function applyResult(rating, { opponentElo, won, overkill = false, leaver = false }) {
  const placement = rating.placement_left > 0;
  let delta;
  if (won) delta = (rating.elo - rating.rank_points >= 200 ? 35 : 25) + (overkill ? 5 : 0);
  else delta = leaver ? -30 : -20;
  if (placement) delta *= 2;

  const before = rating.rank_points;
  const floor = before < DEMOTION_FROM ? tierOf(before).floor : 0;
  const points = Math.max(floor, before + delta);
  return {
    elo: nextElo(rating.elo, opponentElo, won),
    rank_points: points,
    wins: rating.wins + (won ? 1 : 0),
    losses: rating.losses + (won ? 0 : 1),
    placement_left: Math.max(0, rating.placement_left - 1),
  };
}

export async function ratingOf(env, userId, season) {
  const row = await env.DB.prepare('SELECT * FROM ratings WHERE user_id = ? AND season <= ? ORDER BY season DESC LIMIT 1')
    .bind(userId, season).first();
  return carryOver(row, season);
}

export async function currentElo(env, userId) {
  return (await ratingOf(env, userId, seasonAt())).elo;
}

/** 매치 결과를 저장하고, 각 플레이어에게 보여줄 랭크 변화를 돌려준다. */
export async function recordMatch(env, matchId, players, match) {
  const season = seasonAt();
  const before = await Promise.all(players.map((p) => ratingOf(env, p.id, season)));
  const after = before.map((r, i) => applyResult(r, {
    opponentElo: before[1 - i].elo,
    won: match.winner === i,
    overkill: match.winner === i && match.overkill[i],
    leaver: match.winner !== i && match.reason === 'disconnect',
  }));
  const upsert = env.DB.prepare(
    `INSERT INTO ratings (user_id, season, elo, rank_points, wins, losses, placement_left) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(user_id, season) DO UPDATE SET elo = ?3, rank_points = ?4, wins = ?5, losses = ?6, placement_left = ?7`,
  );
  await env.DB.batch([
    ...after.map((r, i) => upsert.bind(players[i].id, season, r.elo, r.rank_points, r.wins, r.losses, r.placement_left)),
    env.DB.prepare('INSERT INTO matches (id, season, p1, p2, winner, score, overkills, ended_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(matchId, season, players[0].id, players[1].id, players[match.winner].id, `${match.wins[0]}-${match.wins[1]}`,
        match.overkill.filter(Boolean).length, match.reason, Date.now()),
  ]);
  return after.map((r, i) => ({
    tier: tierOf(r.rank_points), points: r.rank_points, delta: r.rank_points - before[i].rank_points, placementLeft: r.placement_left,
  }));
}

export async function myRank(env, user) {
  const r = await ratingOf(env, user.id, seasonAt());
  return { tier: tierOf(r.rank_points), points: r.rank_points, wins: r.wins, losses: r.losses, placementLeft: r.placement_left };
}

export async function ranking(env) {
  const season = seasonAt();
  const { results } = await env.DB.prepare(
    `SELECT u.nickname, r.rank_points, r.wins, r.losses FROM ratings r JOIN users u ON u.id = r.user_id
     WHERE r.season = ? ORDER BY r.rank_points DESC, r.elo DESC LIMIT 100`,
  ).bind(season).all();
  return json({
    season,
    endsAt: SEASON_EPOCH + season * SEASON_MS,
    list: results.map((row, i) => ({
      rank: i + 1, nickname: row.nickname, points: row.rank_points, wins: row.wins, losses: row.losses,
      tier: tierOf(row.rank_points, { top: i < 10 }),
    })),
  });
}
