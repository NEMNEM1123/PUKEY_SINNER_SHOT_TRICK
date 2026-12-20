// 로그인과 저장 동기화 (클라이언트).
import { el, modal } from './ui/dom.js';
import { play } from './ui/sfx.js';
import { loadLocal, saveLocal } from './story/storage.js';
import { newMeta, loadMeta } from './story/progress.js';

const TOKEN = 'psst_token';
const USER = 'psst_user';

export const getToken = () => localStorage.getItem(TOKEN);
export const getUser = () => (getToken() ? JSON.parse(localStorage.getItem(USER) ?? 'null') : null);

export async function api(path, { method = 'GET', body, keepalive } = {}) {
  const headers = {};
  if (getToken()) headers.authorization = `Bearer ${getToken()}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`/api/${path}`, { method, headers, body: body && JSON.stringify(body), keepalive });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== 'login') clearSession();
    throw new Error(data.error ?? `서버에 연결할 수 없습니다 (${res.status})`);
  }
  return data;
}

function clearSession() {
  localStorage.removeItem(TOKEN);
  localStorage.removeItem(USER);
}

const hasProgress = (m) => m.updatedAt > 0;
const summary = (m) => `레벨 ${m.level} · 칸토 ${m.story.canto} · 엔케팔린 ${m.enkephalin}`;

/** 서버 저장과 이 기기의 저장을 맞춘다. */
export async function syncSave() {
  const user = getUser();
  if (!user) return;
  let local = loadLocal();
  const { save } = await api('save');
  const remote = save && loadMeta(save);
  // 다른 계정의 저장은 이어받지 않는다.
  if (local.owner && local.owner !== user.id) local = newMeta();

  let chosen = local;
  if (remote) {
    if (local.owner === user.id) chosen = remote.updatedAt > local.updatedAt ? remote : local;
    else if (!hasProgress(local)) chosen = remote;
    else {
      const useRemote = await modal('어느 저장을 쓸까요?', [
        el('p', {}, `계정: ${summary(remote)}`),
        el('p', {}, `이 기기: ${summary(local)}`),
        el('p', { class: 'note' }, '고르지 않은 쪽은 덮어써집니다.'),
      ], [{ label: '계정의 저장', value: true }, { label: '이 기기의 저장', value: false }]);
      chosen = useRemote ? remote : { ...local, updatedAt: Math.max(Date.now(), remote.updatedAt + 1) };
    }
  }
  chosen.owner = user.id;
  saveLocal(chosen, { touch: false });
  if (chosen !== remote && hasProgress(chosen)) await api('save', { method: 'PUT', body: { save: chosen } });
}

let timer = null;
let pending = null;

function flush(keepalive = false) {
  clearTimeout(timer);
  if (!pending || !getUser()) return;
  const save = pending;
  pending = null;
  api('save', { method: 'PUT', body: { save }, keepalive }).catch((e) => console.warn('저장 동기화 실패', e.message));
}

/** 게임 중 저장이 바뀔 때마다 잠시 뒤 서버에 올린다. */
export function queueSync(meta) {
  if (!getUser()) return;
  meta.owner = getUser().id;
  pending = meta;
  clearTimeout(timer);
  timer = setTimeout(flush, 1500);
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', () => flush(true));

async function authenticate(path, nickname, password) {
  const { token, user } = await api(path, { method: 'POST', body: { nickname, password } });
  localStorage.setItem(TOKEN, token);
  localStorage.setItem(USER, JSON.stringify(user));
  await syncSave();
}

/** 로그인·회원가입 창. 로그인돼 있으면 로그아웃 창. */
export async function accountDialog() {
  const user = getUser();
  if (user) {
    const out = await modal(user.nickname, el('p', {}, '로그인 중입니다. 스토리 저장이 계정에 동기화됩니다.'),
      [{ label: '로그아웃', value: true }, { label: '닫기', value: false }]);
    if (out) {
      await api('logout', { method: 'POST' }).catch(() => {});
      clearSession();
    }
    return;
  }
  let message = '';
  let name = '';
  for (;;) {
    const nickname = el('input', { name: 'nickname', placeholder: '닉네임 (2~12자)', autocomplete: 'username', maxlength: 12, value: name });
    const password = el('input', { name: 'password', type: 'password', placeholder: '비밀번호 (6자 이상)', autocomplete: 'current-password', maxlength: 72 });
    const action = await modal('계정', [nickname, password, message && el('p', { class: 'error' }, message)], [
      { label: '로그인', value: 'login', data: 'login' },
      { label: '회원가입', value: 'register', data: 'register' },
      { label: '닫기', value: null },
    ]);
    if (!action) return;
    name = nickname.value;
    try {
      await authenticate(action, name, password.value);
      play('reward');
      return;
    } catch (e) {
      message = e.message;
      play('error');
    }
  }
}
