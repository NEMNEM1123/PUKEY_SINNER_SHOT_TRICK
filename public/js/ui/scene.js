// 대결 화면의 배경과 상대 그림. 3단계: 배경 bg_bar 와 idle_0 만 쓴다.
import { $ } from './dom.js';

export function createScene(data) {
  return {
    setBackground(id) {
      $('#bg').src = data.assets[id];
    },
    setOpponent(id) {
      $('#opp').src = data.sprites[id].states.idle_0;
      $('#opp').alt = data.opponents[id].name;
    },
  };
}
