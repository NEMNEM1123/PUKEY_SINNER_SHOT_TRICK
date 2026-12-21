// 대화 장면: 왼쪽에 단테, 오른쪽에 상대(죄수), 가운데 아래에 대사창. 통상적인 대화 장면처럼 넘긴다.
// 줄 = [말한 이, 대사, 상대 그림 상태(선택)]. 말한 이: n 해설, d 단테, b 상대. data/story.json 참고.
import { el } from './dom.js';
import { play } from './sfx.js';
import { textDelay } from './settings.js';

// 단테 그림(assets.json 의 dante_bust)이 없을 때만 쓰는 SVG 실루엣.
const DANTE_SVG = `
<svg viewBox="0 0 300 520" aria-hidden="true">
  <path d="M40 520 L58 300 Q70 250 120 236 L180 236 Q230 250 242 300 L260 520 Z" fill="#17110f" stroke="#3a2c26" stroke-width="3"/>
  <path d="M120 236 L150 330 L180 236 Z" fill="#EDE6D6"/>
  <path d="M150 330 L132 520 L168 520 Z" fill="#C8102E"/>
  <circle cx="150" cy="130" r="86" fill="#EDE6D6" stroke="#C9A24A" stroke-width="8"/>
  <g stroke="#17110f" stroke-width="5" stroke-linecap="round">
    <path d="M150 58 V74 M150 186 V202 M78 130 H94 M206 130 H222"/>
  </g>
  <g class="cs-hands" stroke="#17110f" stroke-linecap="round" fill="none">
    <path class="cs-min" d="M150 130 V76" stroke-width="6"/>
    <path class="cs-hour" d="M150 130 L184 146" stroke-width="8"/>
  </g>
  <circle cx="150" cy="130" r="8" fill="#C8102E"/>
</svg>`;

export function createCutscene(data) {
  const names = { n: '', d: '단테', b: null };

  /** 장면을 재생한다. 끝나거나 건너뛰면 풀린다. opponent 가 없으면 상대 그림 없이 보여준다. */
  return function playScene(lines, { opponent = null, background = 'bg_bar' } = {}) {
    if (!lines?.length) return Promise.resolve();
    const boss = opponent && data.opponents[opponent];
    const states = opponent && data.sprites[opponent]?.states;
    if (states) for (const src of new Set(lines.map((l) => states[l[2] ?? 'idle_0']))) new Image().src = src;

    return new Promise((resolve) => {
      let index = -1;
      let typing = null;
      let full = '';
      let finished = true; // 현재 줄을 다 보여줬는가

      const bgImg = data.assets[background] && el('img', { class: 'cs-bg', src: data.assets[background], alt: '' });
      const dante = el('div', { class: 'cs-actor cs-dante' });
      if (data.assets.dante_bust) dante.append(el('img', { src: data.assets.dante_bust, alt: '단테' }));
      else dante.innerHTML = DANTE_SVG; // 그림이 없을 때의 실루엣
      const bossImg = states && el('img', { src: states.idle_0, alt: boss.name });
      const bossBox = states && el('div', { class: 'cs-actor cs-boss' }, bossImg);
      const nameTag = el('b', { class: 'cs-name' });
      const text = el('p', { class: 'cs-text' });
      const next = el('i', { class: 'cs-next', 'aria-hidden': 'true' }, '▼');
      const box = el('div', { class: 'cs-box' }, nameTag, text, next);
      const skip = el('button', { type: 'button', class: 'cs-skip', onclick: (e) => { e.stopPropagation(); end(); } }, '건너뛰기');
      const root = el('div', { class: 'cutscene', role: 'dialog', 'aria-label': '대화 장면' },
        bgImg, el('div', { class: 'cs-stage' }, dante, bossBox), box, skip);

      function end() {
        clearInterval(typing);
        document.removeEventListener('keydown', onKey);
        root.classList.remove('on');
        setTimeout(() => root.remove(), 200);
        resolve();
      }

      function show(i) {
        const [who, line, state = 'idle_0'] = lines[i];
        clearInterval(typing);
        const speaker = who === 'b' ? boss?.name ?? '' : names[who];
        nameTag.textContent = speaker;
        nameTag.style.color = who === 'b' && boss ? `var(${boss.color})` : 'var(--gold)';
        nameTag.hidden = !speaker;
        box.dataset.who = who;
        dante.classList.toggle('speaking', who === 'd');
        bossBox?.classList.toggle('speaking', who === 'b');
        bossBox?.classList.toggle('seen', lines.slice(0, i + 1).some((l) => l[0] === 'b'));
        if (who === 'b' && bossImg && states[state]) bossImg.src = states[state];
        // 해설 줄에서는 둘 다 한 단계 어둡게 한다.
        root.classList.toggle('narration', who === 'n');

        full = line;
        finished = false;
        next.hidden = true;
        text.textContent = '';
        const done = () => {
          finished = true;
          text.textContent = full;
          next.hidden = false;
        };
        const delay = textDelay();
        if (!delay) {
          done();
          return;
        }
        let n = 0;
        typing = setInterval(() => {
          text.textContent = full.slice(0, ++n);
          if (n % 3 === 1) play('blip');
          if (n >= full.length) {
            clearInterval(typing);
            done();
          }
        }, delay);
      }

      /** 글자가 나오는 중이면 한 번에 보여주고, 다 나왔으면 다음 줄로. */
      function advance() {
        if (!finished) {
          clearInterval(typing);
          finished = true;
          text.textContent = full;
          next.hidden = false;
          return;
        }
        if (++index >= lines.length) {
          end();
          return;
        }
        play('card');
        show(index);
      }

      function onKey(event) {
        if (document.querySelector('.settings-layer')) return; // 설정창이 떠 있으면 넘기지 않는다
        if (['Enter', ' ', 'ArrowRight'].includes(event.key)) {
          event.preventDefault();
          if (!event.repeat) advance();
        }
      }

      root.addEventListener('click', advance);
      document.addEventListener('keydown', onKey);
      document.body.append(root);
      requestAnimationFrame(() => root.classList.add('on'));
      play('open');
      advance();
    });
  };
}
