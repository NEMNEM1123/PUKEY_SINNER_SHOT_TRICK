// 타이틀 화면. 이미지 경로는 data/assets.json 에서 읽는다.
import { accountDialog, getUser } from './account.js';
import { openSettings } from './ui/settings.js';
import { playMusic } from './ui/music.js';
import { loadLocal } from './story/storage.js';
import { difficultyOf } from './story/progress.js';

const assets = await fetch('data/assets.json').then((res) => {
  if (!res.ok) throw new Error(`assets.json 불러오기 실패: ${res.status}`);
  return res.json();
});

document.getElementById('title-bg').src = assets.bg_title;
playMusic('lounge');

const account = document.getElementById('account');
const label = () => { account.textContent = getUser() ? `계정: ${getUser().nickname}` : '로그인'; };
account.addEventListener('click', async () => {
  await accountDialog();
  label();
});
label();
document.getElementById('settings').addEventListener('click', () => openSettings());

// 스토리 모드: 저장이 있으면 마우스를 올릴 때(터치는 누를 때) 계속하기 / 새로하기가 펼쳐진다.
// 저장이 없으면 누르면 바로 시작한다 (난이도 선택은 스토리 화면에서).
const meta = loadLocal();
if (meta.updatedAt) {
  const entry = document.getElementById('story-entry');
  const link = document.getElementById('story-link');
  const sub = document.getElementById('story-sub');
  const difficulty = await fetch('data/difficulty.json').then((res) => (res.ok ? res.json() : null)).catch(() => null);
  const level = difficulty ? difficultyOf(meta, { difficulty }).label : '';
  document.getElementById('story-summary').textContent =
    `칸토 ${meta.story.canto} · 라운드 ${meta.story.round}/3 · Lv.${meta.level}${level ? ` · ${level}` : ''}`;

  const isOpen = () => entry.classList.contains('open');
  const open = (on) => {
    entry.classList.toggle('open', on);
    link.setAttribute('aria-expanded', String(on));
    sub.inert = !on;
  };
  entry.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') open(true); });
  entry.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') open(false); });
  link.addEventListener('click', (e) => {
    e.preventDefault();
    // 마우스로 눌렀을 때는 이미 올려서 열려 있으니 닫지 않는다. 터치와 키보드는 열고 닫는다.
    open(e.detail > 0 && lastPointer === 'mouse' ? true : !isOpen());
  });
  let lastPointer = '';
  link.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType; });
  entry.addEventListener('focusout', (e) => { if (!entry.contains(e.relatedTarget)) open(false); });
  document.addEventListener('pointerdown', (e) => { if (!entry.contains(e.target)) open(false); });
  open(false);
}
