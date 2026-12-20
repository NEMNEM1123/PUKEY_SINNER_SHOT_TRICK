// API 라우터. /api/* 만 Worker 로 오고 나머지는 정적 파일이다.
import { json, fail, register, login, logout, userFromToken, bearer } from './auth.js';
import { getSave, putSave } from './save.js';
import { getMe, putAvatar } from './profile.js';
import { ranking } from './rank.js';
import { adminRoute } from './admin.js';

export { Matchmaker } from './matchmaker.js';
export { MatchRoom } from './match_room.js';

/** 웹소켓은 헤더를 못 붙이므로 토큰을 subprotocol 로 받는다: ['psst', token] */
async function socketRoute(request, env, pathname) {
  if (request.headers.get('upgrade') !== 'websocket') return fail('웹소켓 전용 주소입니다.', 426);
  const token = request.headers.get('sec-websocket-protocol')?.split(',')[1]?.trim();
  const user = await userFromToken(env, token);
  if (!user) return fail('로그인이 필요합니다.', 401);
  const headers = new Headers(request.headers);
  headers.set('x-user', encodeURIComponent(JSON.stringify(user)));
  const forward = (ns, name) => ns.get(ns.idFromName(name)).fetch(new Request('https://do/ws', { headers }));
  if (pathname === '/api/ws/queue') return forward(env.MATCHMAKER, 'global');
  const room = pathname.match(/^\/api\/ws\/match\/([0-9a-f-]{36})$/);
  return room ? forward(env.MATCH_ROOM, room[1]) : fail('없는 주소입니다.', 404);
}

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
  if (pathname.startsWith('/api/admin/')) return adminRoute(request, env, pathname, readBody);
  if (pathname.startsWith('/api/ws/')) return socketRoute(request, env, pathname);
  if (key === 'GET /api/ranking') return ranking(env);
  if (key === 'POST /api/register') return register(env, (await readBody(request)) ?? {});
  if (key === 'POST /api/login') return login(env, (await readBody(request)) ?? {});
  if (key === 'POST /api/logout') return logout(env, bearer(request));

  const user = await userFromToken(env, bearer(request));
  if (!user) return fail('로그인이 필요합니다.', 401);
  if (key === 'GET /api/me') return getMe(env, user);
  if (key === 'PUT /api/avatar') return putAvatar(env, user, await readBody(request));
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
