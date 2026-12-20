// 매치 기록. (랭크 점수 계산은 10단계에서 추가)
export async function currentElo() {
  return 1000;
}

export async function recordMatch(env, matchId, players, match) {
  await env.DB.prepare(
    'INSERT INTO matches (id, season, p1, p2, winner, score, overkills, ended_reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(matchId, 1, players[0].id, players[1].id, players[match.winner].id, `${match.wins[0]}-${match.wins[1]}`,
    match.overkill.filter(Boolean).length, match.reason, Date.now()).run();
  return null;
}
