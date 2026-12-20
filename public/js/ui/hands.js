// 단테의 두 손 (DESIGN 6.1). 그림은 오른손 한 장이고 왼손은 CSS 에서 좌우로 뒤집는다.
export const handsMarkup = (src) => ['left', 'right']
  .map((side) => `<div class="hand ${side}"><div class="hand-art"><img src="${src}" alt=""></div></div>`)
  .join('');
