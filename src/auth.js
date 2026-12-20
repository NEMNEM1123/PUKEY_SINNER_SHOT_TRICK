// 회원가입·로그인·세션. 비밀번호 해시는 DESIGN 5.4 의 SHA-256(salt + 비밀번호).
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
export const fail = (message, status = 400) => json({ error: message }, status);

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

function checkCredentials({ nickname, password } = {}) {
  if (typeof nickname !== 'string' || !/^[가-힣A-Za-z0-9_]{2,12}$/.test(nickname)) {
    return '닉네임은 한글·영문·숫자·_ 2~12자입니다.';
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 72) {
    return '비밀번호는 6~72자입니다.';
  }
  return null;
}

async function openSession(env, user) {
  const token = randomHex(32);
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), user.id, Date.now() + SESSION_MS).run();
  return json({ token, user: { id: user.id, nickname: user.nickname, avatar: user.avatar } });
}

export async function register(env, body) {
  const problem = checkCredentials(body);
  if (problem) return fail(problem);
  const user = { id: crypto.randomUUID(), nickname: body.nickname, avatar: 'dante' };
  const salt = randomHex(16);
  try {
    await env.DB.prepare('INSERT INTO users (id, nickname, pw_hash, salt, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(user.id, user.nickname, await sha256(salt + body.password), salt, user.avatar, Date.now()).run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) return fail('이미 있는 닉네임입니다.', 409);
    throw e;
  }
  return openSession(env, user);
}

export async function login(env, body) {
  if (checkCredentials(body)) return fail('닉네임 또는 비밀번호가 틀렸습니다.', 401);
  const user = await env.DB.prepare('SELECT * FROM users WHERE nickname = ?').bind(body.nickname).first();
  if (!user || (await sha256(user.salt + body.password)) !== user.pw_hash) {
    return fail('닉네임 또는 비밀번호가 틀렸습니다.', 401);
  }
  return openSession(env, user);
}

/** 토큰에 해당하는 사용자. 없으면 null. */
export async function userFromToken(env, token) {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  return env.DB.prepare(
    'SELECT u.id, u.nickname, u.avatar FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
  ).bind(await sha256(token), Date.now()).first();
}

export const bearer = (request) => request.headers.get('authorization')?.replace(/^Bearer /, '') ?? null;

export async function logout(env, token) {
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true });
}
