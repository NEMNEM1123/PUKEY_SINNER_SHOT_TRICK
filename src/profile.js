// 내 정보와 아바타. 스토리에서 이긴 수감자만 아바타로 고를 수 있다 (DESIGN 4.1).
import { json, fail } from './auth.js';
import { myRank } from './rank.js';

async function unlockedAvatars(env, user) {
  const row = await env.DB.prepare('SELECT data FROM story_saves WHERE user_id = ?').bind(user.id).first();
  const beaten = row ? JSON.parse(row.data).beaten : [];
  return ['dante', ...(Array.isArray(beaten) ? beaten.filter((x) => typeof x === 'string') : [])];
}

export async function getMe(env, user) {
  return json({ user, avatars: await unlockedAvatars(env, user), rank: await myRank(env, user) });
}

export async function putAvatar(env, user, body) {
  if (!(await unlockedAvatars(env, user)).includes(body?.avatar)) return fail('아직 해금하지 않은 아바타입니다.', 403);
  await env.DB.prepare('UPDATE users SET avatar = ? WHERE id = ?').bind(body.avatar, user.id).run();
  return json({ ok: true });
}
