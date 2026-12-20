// data/*.json 불러오기. 이미지 경로는 assets.json, sprites.json 에서만 읽는다.
export async function loadJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} 불러오기 실패: ${res.status}`);
  return res.json();
}

export async function loadGameData() {
  const names = ['drinks', 'cards', 'opponents', 'rules', 'shop', 'assets', 'sprites'];
  const files = await Promise.all(names.map((n) => loadJson(`data/${n}.json`)));
  return Object.fromEntries(names.map((n, i) => [n, files[i]]));
}
