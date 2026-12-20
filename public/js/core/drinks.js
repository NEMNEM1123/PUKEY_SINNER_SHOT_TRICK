// 술병 뽑기, 붓기·섞기. drinks 는 data/drinks.json 의 내용이다.
import { pickOne, shuffle } from './rng.js';

export const GLASS_COUNT = 3;
export const ABV_CAP = 99;

/** 등장 가능한 술(pool)에서 병 3개를 뽑는다. 같은 술이 겹칠 수 있다. */
export function drawBottles(pool, rng) {
  return Array.from({ length: GLASS_COUNT }, () => pickOne(pool, rng));
}

/** 병을 세 잔에 따르고 섞는다. */
export function pourGlasses(bottles, drinks, rng) {
  return shuffle(bottles, rng).map((id) => ({
    drink: id,
    abv: Math.min(drinks[id].abv, ABV_CAP),
    takenBy: null,
  }));
}
