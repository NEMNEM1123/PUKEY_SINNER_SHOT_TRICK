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
  return data;
}
