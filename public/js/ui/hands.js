// 단테의 두 손 (DESIGN 6.1). 그림 에셋이 없어 SVG 로 그린다. 왼손을 그리고 오른손은 좌우로 뒤집는다.
// 손가락은 [뿌리, 중간, 끝, 굵기]. 굵은 선을 윤곽·면·명암 순서로 겹쳐 칠한다.
const FINGERS = [
  ['M86 172 C78 150 70 132 66 112', 25], // 새끼
  ['M112 164 C106 134 100 106 101 76', 28], // 약지
  ['M140 162 C139 128 138 96 143 62', 29], // 중지
  ['M167 166 C171 138 176 110 186 84', 28], // 검지
];
const THUMB = ['M172 214 C194 200 208 184 221 160', 33];

const digit = ([d, w]) => `
  <path d="${d}" fill="none" stroke="#141012" stroke-width="${w + 6}" stroke-linecap="round"/>
  <path d="${d}" fill="none" stroke="#c9c3ba" stroke-width="${w}" stroke-linecap="round"/>
  <path d="${d}" fill="none" stroke="#f3efe7" stroke-width="${w * 0.62}" stroke-linecap="round" transform="translate(-2.5 -2)"/>`;

const PALM = 'M78 160 C92 146 118 142 142 144 C160 146 176 152 182 166 C188 184 184 210 172 236 C166 248 158 254 150 258 L94 252 C82 232 72 206 72 186 C71 175 73 166 78 160 Z';

const svg = (side) => `<svg viewBox="0 0 260 360" aria-hidden="true">
  <defs>
    <linearGradient id="glove-${side}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f6f2ea"/><stop offset="0.55" stop-color="#ded8ce"/><stop offset="1" stop-color="#aaa298"/>
    </linearGradient>
    <linearGradient id="coat-${side}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#0c0a0b"/><stop offset="0.45" stop-color="#2b2427"/><stop offset="1" stop-color="#100d0e"/>
    </linearGradient>
  </defs>
  ${FINGERS.map(digit).join('')}
  ${digit(THUMB)}
  <path d="${PALM}" fill="url(#glove-${side})"/>
  <path d="M78 160 C73 166 71 175 72 186 C72 206 82 232 94 252 M182 166 C186 176 187 188 184 200" fill="none" stroke="#141012" stroke-width="3" stroke-linecap="round"/>
  <!-- 손등 재봉선과 마디 주름 -->
  <g fill="none" stroke="#8f877d" stroke-width="2.4" stroke-linecap="round">
    <path d="M112 236 C108 214 104 196 100 178"/>
    <path d="M128 236 C128 212 128 192 126 172"/>
    <path d="M144 236 C149 214 153 196 156 178"/>
    <path d="M61 130 q8 -6 17 -5 M91 114 q10 -5 21 -2 M128 104 q11 -4 23 0 M164 118 q11 -1 20 5 M194 184 q8 4 12 12"/>
  </g>
  <!-- 소매: 검은 코트, 붉은 안감, 흰 셔츠 소맷단, 금 단추 -->
  <path d="M90 240 C112 250 140 254 160 244 L166 268 C138 280 108 276 84 264 Z" fill="#ece8df" stroke="#141012" stroke-width="3" stroke-linejoin="round"/>
  <path d="M76 258 C108 278 146 278 174 260 L198 360 L40 360 Z" fill="url(#coat-${side})" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
  <path d="M76 258 C108 278 146 278 174 260 L178 276 C148 295 106 295 71 274 Z" fill="#8f0f22" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M74 263 C108 284 146 284 175 265" fill="none" stroke="#C9A24A" stroke-width="1.8"/>
  <circle cx="160" cy="304" r="7.5" fill="#C9A24A" stroke="#6b5422" stroke-width="2.5"/>
  <circle cx="165" cy="328" r="7.5" fill="#C9A24A" stroke="#6b5422" stroke-width="2.5"/>
  <path d="M112 298 C106 318 98 338 90 360" fill="none" stroke="#000" stroke-width="3" opacity="0.7"/>
</svg>`;

export const handsMarkup = () => ['left', 'right']
  .map((side) => `<div class="hand ${side}"><div class="hand-art">${svg(side)}</div></div>`)
  .join('');
