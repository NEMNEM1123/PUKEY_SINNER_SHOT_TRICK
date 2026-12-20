// API 라우터. /api/* 만 Worker 로 오고 나머지는 정적 파일이다.
import { json, fail, register, login, logout, userFromToken, bearer } from './auth.js';
import { getSave, putSave } from './save.js';

async function readBody(request) {
  const text = await request.text();
  if (text.length > 100_000) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function route(request, env) {
  const { pathname } = new URL(request.url);
  const key = `${request.method} ${pathname}`;
  if (key === 'POST /api/register') return register(env, (await readBody(request)) ?? {});
  if (key === 'POST /api/login') return login(env, (await readBody(request)) ?? {});
  if (key === 'POST /api/logout') return logout(env, bearer(request));

  const user = await userFromToken(env, bearer(request));
  if (!user) return fail('로그인이 필요합니다.', 401);
  if (key === 'GET /api/me') return json({ user });
  if (key === 'GET /api/save') return getSave(env, user);
  if (key === 'PUT /api/save') return putSave(env, user, await readBody(request));
  return fail('없는 주소입니다.', 404);
}

export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await route(request, env);
    } catch (e) {
      console.error(e);
      return fail('서버 오류가 났습니다.', 500);
    }
  },
};
