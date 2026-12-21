// data/*.json 불러오기. 이미지 경로는 assets.json, sprites.json 에서만 읽는다.
export async function loadJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} 불러오기 실패: ${res.status}`);
  return res.json();
}

export async function loadGameData() {
  const names = ['drinks', 'cards', 'cards_ranked', 'opponents', 'rules', 'shop', 'assets', 'sprites', 'difficulty'];
  const files = await Promise.all(names.map((n) => loadJson(`data/${n}.json`)));
  const data = Object.fromEntries(names.map((n, i) => [n, files[i]]));
  const ids = Object.keys(data.opponents);
  const lines = await Promise.all(ids.map((id) => loadJson(`data/dialogue/${id}.json`)));
  data.dialogue = Object.fromEntries(ids.map((id, i) => [id, lines[i]]));
  data.cards = { ...data.cards, ...data.cards_ranked };
  // CSS 에서 쓰는 장식 그림. 경로는 assets.json 에서만 읽는다.
  const root = document.documentElement.style;
  for (const [name, id] of [['card-frame', 'ui_card_frame'], ['card-back', 'ui_card_back'], ['frame9', 'ui_frame9'], ['paper', 'ui_paper']]) {
    if (data.assets[id]) root.setProperty(`--ui-${name}`, `url("${new URL(data.assets[id], location.href).href}")`);
  }
  return data;
}
