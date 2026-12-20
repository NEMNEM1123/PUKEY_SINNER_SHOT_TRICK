// 타이틀 화면. 이미지 경로는 data/assets.json 에서 읽는다.
const assets = await fetch('data/assets.json').then((res) => {
  if (!res.ok) throw new Error(`assets.json 불러오기 실패: ${res.status}`);
  return res.json();
});

document.getElementById('title-bg').src = assets.bg_title;
