// 관리자 화면. 서버 기능은 요청마다 키를 검사받는다. 키는 탭을 닫으면 지워진다.
import { $, el, modal } from './ui/dom.js';
import { loadJson } from './ui/data.js';
import { loadLocal, saveLocal } from './story/storage.js';
import { newMeta } from './story/progress.js';
import { syncSave } from './account.js';

const KEY = 'psst_admin_key';
const say = (text) => { $('#message').textContent = text; };

async function admin(path, body) {
  const res = await fetch(`/api/admin/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-admin-key': encodeURIComponent(sessionStorage.getItem(KEY) ?? '') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `요청 실패 (${res.status})`);
  return data;
}

const run = (task) => async (event) => {
  event?.preventDefault();
  try {
    await task(event);
  } catch (e) {
    say(e.message);
  }
};

function fillSaveForm() {
  const meta = loadLocal();
  const f = $('#save-form').elements;
  f.level.value = meta.level;
  f.enkephalin.value = meta.enkephalin;
  f.canto.value = meta.story.canto;
  f.round.value = meta.story.round;
}

/** 저장을 고치고, 로그인 중이면 계정에도 올린다. */
async function editSave(change, done) {
  const meta = loadLocal();
  change(meta);
  saveLocal(meta);
  fillSaveForm();
  await syncSave();
  say(done);
}

async function loadUsers() {
  const q = $('#search').elements.q.value.trim();
  const { users } = await admin(`users?q=${encodeURIComponent(q)}`);
  $('#users').replaceChildren(...users.map((u) => {
    const points = el('input', { type: 'number', min: 0, max: 100000, value: u.rank_points ?? 0, 'aria-label': `${u.nickname} 점수` });
    return el('tr', {},
      el('td', {}, u.nickname),
      el('td', {}, points),
      el('td', {}, u.elo ?? '-'),
      el('td', {}, u.wins === null ? '-' : `${u.wins}승 ${u.losses}패`),
      el('td', {},
        el('button', { type: 'button', class: 'btn', onclick: run(async () => {
          await admin('points', { id: u.id, points: Number(points.value) });
          say(`${u.nickname} 점수를 저장했습니다.`);
          await loadUsers();
        }) }, '점수 저장'),
        el('button', { type: 'button', class: 'btn', onclick: run(async () => {
          const input = el('input', { type: 'text', maxlength: 72, placeholder: '새 비밀번호 (6자 이상)', autocomplete: 'off' });
          const ok = await modal(`${u.nickname} 비밀번호 재설정`, [input, el('p', { class: 'note' }, '이 유저의 로그인이 모두 끊깁니다.')],
            [{ label: '바꾼다', value: true }, { label: '취소', value: false }]);
          if (!ok) return;
          await admin('password', { id: u.id, password: input.value });
          say(`${u.nickname} 비밀번호를 바꿨습니다.`);
        }) }, '비밀번호')),
    );
  }));
}

async function loadMatches() {
  const { matches } = await admin('matches');
  $('#matches').replaceChildren(...(matches.length ? matches.map((m) => el('li', {},
    `${new Date(m.created_at).toLocaleString('ko-KR')} · ${m.p1} vs ${m.p2} · ${m.score} · 승자 ${m.winner} · ${m.ended_reason}`))
    : [el('li', {}, '기록이 없습니다.')]));
}

async function open() {
  await admin('check', {});
  $('#login').hidden = true;
  $('#console').hidden = false;
  say('');
  fillSaveForm();
  await Promise.all([loadUsers(), loadMatches()]);
}

$('#login').addEventListener('submit', run(async () => {
  sessionStorage.setItem(KEY, $('#key').value);
  $('#key').value = '';
  try {
    await open();
  } catch (e) {
    sessionStorage.removeItem(KEY);
    throw e;
  }
}));

$('#close').addEventListener('click', () => {
  sessionStorage.removeItem(KEY);
  location.reload();
});

$('#search').addEventListener('submit', run(loadUsers));

$('#save-form').addEventListener('submit', run(() => {
  const f = $('#save-form').elements;
  return editSave((meta) => {
    meta.level = Number(f.level.value);
    meta.xp = 0;
    meta.enkephalin = Math.min(999, Number(f.enkephalin.value));
    meta.story.canto = Number(f.canto.value);
    meta.story.round = Number(f.round.value);
    meta.story.fragments = meta.story.canto - 1;
  }, '저장에 적용했습니다.');
}));

$('#unlock').addEventListener('click', run(async () => {
  const shop = await loadJson('data/shop.json');
  // 저주받은 태엽은 나쁜 엔딩 조건이라 뺀다.
  const ids = Object.keys(shop.items).filter((id) => !['cursed', 'ampoule', 'memo'].includes(shop.items[id].kind) && !shop.items[id].oneRound);
  await editSave((meta) => { meta.shop.bought = [...new Set([...meta.shop.bought, ...ids])]; }, '모든 술·카드를 해금했습니다.');
}));

$('#heal').addEventListener('click', run(() => editSave((meta) => { meta.story.springsUsed = 0; }, '태엽을 되감았습니다.')));

$('#reset').addEventListener('click', run(async () => {
  const ok = await modal('저장 초기화', '이 브라우저의 스토리 저장(로그인 중이면 계정 저장도)이 처음 상태가 됩니다. 되돌릴 수 없습니다.',
    [{ label: '초기화', value: true }, { label: '취소', value: false }]);
  if (!ok) return;
  await editSave((meta) => Object.assign(meta, newMeta(), { owner: meta.owner }), '저장을 초기화했습니다.');
}));

if (sessionStorage.getItem(KEY)) await run(open)();
