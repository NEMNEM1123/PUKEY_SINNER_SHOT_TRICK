// 스토리 저장 동기화.
import { json, fail } from './auth.js';

const MAX_SAVE = 64 * 1024;

export async function getSave(env, user) {
  const row = await env.DB.prepare('SELECT data FROM story_saves WHERE user_id = ?').bind(user.id).first();
  return json({ save: row ? JSON.parse(row.data) : null });
}

/** 더 새로운 저장만 덮어쓴다. */
export async function putSave(env, user, body) {
  const save = body?.save;
  if (!save || typeof save !== 'object' || !Number.isFinite(save.updatedAt)) return fail('저장 형식이 잘못됐습니다.');
  const data = JSON.stringify(save);
  if (data.length > MAX_SAVE) return fail('저장이 너무 큽니다.', 413);
  const updatedAt = Math.min(save.updatedAt, Date.now() + 60_000);
  const result = await env.DB.prepare(
    `INSERT INTO story_saves (user_id, data, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(user_id) DO UPDATE SET data = ?2, updated_at = ?3 WHERE ?3 >= story_saves.updated_at`,
  ).bind(user.id, data, updatedAt).run();
  return json({ ok: true, stored: result.meta.changes > 0 });
}
