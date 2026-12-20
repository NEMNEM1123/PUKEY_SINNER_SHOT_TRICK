// 타이틀 화면. 이미지 경로는 data/assets.json 에서 읽는다.
import { accountDialog, getUser } from './account.js';
import { openSettings } from './ui/settings.js';

const assets = await fetch('data/assets.json').then((res) => {
  if (!res.ok) throw new Error(`assets.json 불러오기 실패: ${res.status}`);
  return res.json();
});

document.getElementById('title-bg').src = assets.bg_title;

const account = document.getElementById('account');
const label = () => { account.textContent = getUser() ? `계정: ${getUser().nickname}` : '로그인'; };
account.addEventListener('click', async () => {
  await accountDialog();
  label();
});
label();
document.getElementById('settings').addEventListener('click', () => openSettings());
