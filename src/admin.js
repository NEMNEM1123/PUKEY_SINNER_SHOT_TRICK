// 관리자 API. ADMIN_KEY 비밀값이 있어야 하며, 요청마다 서버에서 검사한다.
import { json, fail, sha256 } from './auth.js';
import { ratingOf, seasonAt, tierOf } from './rank.js';

export const MIN_KEY_LENGTH = 16;

/** 설정이 없거나 짧은 키는 항상 거부한다. 해시끼리 비교해 길이·내용이 시간에 드러나지 않게 한다. */
export async function isAdminKey(expected, given) {
  if (typeof expected !== 'string' || expected.length < MIN_KEY_LENGTH || typeof given !== 'string') return false;
  const [a, b] = await Promise.all([sha256(expected), sha256(given)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function decodeKey(value) {
  try {
    return value === null ? null : decodeURIComponent(value);
  } catch {
    return null;
  }
}

async function users(env, query) {
  const season = seasonAt();
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.nickname, u.created_at, r.rank_points, r.elo, r.wins, r.losses
     FROM users u LEFT JOIN ratings r ON r.user_id = u.id AND r.season = ?1
     WHERE u.nickname LIKE ?2 ESCAPE '\\' ORDER BY u.created_at DESC LIMIT 50`,
  ).bind(season, like).all();
  return json({ season, users: results });
}

async function matches(env) {
  const { results } = await env.DB.prepare(
    `SELECT m.score, m.ended_reason, m.created_at, a.nickname AS p1, b.nickname AS p2, w.nickname AS winner
     FROM matches m LEFT JOIN users a ON a.id = m.p1 LEFT JOIN users b ON b.id = m.p2 LEFT JOIN users w ON w.id = m.winner
     ORDER BY m.created_at DESC LIMIT 20`,
  ).all();
  return json({ matches: results });
}

const findUser = (env, id) => env.DB.prepare('SELECT id, salt FROM users WHERE id = ?').bind(String(id)).first();

async function setPoints(env, body) {
  const points = body?.points;
  if (!Number.isInteger(points) || points < 0 || points > 100000) return fail('점수는 0~100000 사이 정수입니다.');
  const user = await findUser(env, body.id);
  if (!user) return fail('없는 유저입니다.', 404);
  const season = seasonAt();
  const r = await ratingOf(env, user.id, season);
  await env.DB.prepare(
    `INSERT INTO ratings (user_id, season, elo, rank_points, wins, losses, placement_left) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(user_id, season) DO UPDATE SET rank_points = ?4`,
  ).bind(user.id, season, r.elo, points, r.wins, r.losses, r.placement_left).run();
  return json({ ok: true, tier: tierOf(points).name });
}

/** 비밀번호를 바꾸고 그 유저의 로그인을 모두 끊는다. */
async function setPassword(env, body) {
  const password = body?.password;
  if (typeof password !== 'string' || password.length < 6 || password.length > 72) return fail('비밀번호는 6~72자입니다.');
  const user = await findUser(env, body.id);
  if (!user) return fail('없는 유저입니다.', 404);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').bind(await sha256(user.salt + password), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);
  return json({ ok: true });
}

export async function adminRoute(request, env, pathname, readBody) {
  if (!(await isAdminKey(env.ADMIN_KEY, decodeKey(request.headers.get('x-admin-key'))))) return fail('관리자 키가 맞지 않습니다.', 401);
  const key = `${request.method} ${pathname}`;
  if (key === 'POST /api/admin/check') return json({ ok: true });
  if (key === 'GET /api/admin/users') return users(env, new URL(request.url).searchParams.get('q') ?? '');
  if (key === 'GET /api/admin/matches') return matches(env);
  if (key === 'POST /api/admin/points') return setPoints(env, await readBody(request));
  if (key === 'POST /api/admin/password') return setPassword(env, await readBody(request));
  return fail('없는 주소입니다.', 404);
}
