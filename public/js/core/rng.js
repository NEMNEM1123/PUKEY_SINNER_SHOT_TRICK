// 난수 도우미. rng 는 [0, 1) 값을 돌려주는 함수이며, 테스트에서는 바꿔 끼운다.
// crypto.getRandomValues 는 브라우저, Workers, Node 에서 모두 쓸 수 있다.
export function cryptoRng() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

export function pickOne(list, rng) {
  return list[Math.floor(rng() * list.length)];
}

export function shuffle(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
