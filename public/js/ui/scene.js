// 대결 화면의 레이어, 상대 스프라이트 상태, 대사, 화면 효과 (DESIGN 6장).
import { $, el, sleep } from './dom.js';
import { pickOne, cryptoRng } from '../core/rng.js';
import { play, soundOn, toggleSound } from './sfx.js';

const FX_KEY = 'psst_fx';

const HAND_SVG = `<svg viewBox="0 0 200 160" aria-hidden="true">
  <path d="M0 160 L58 66 L112 96 L92 160 Z" fill="#0b0909" stroke="#3a322d" stroke-width="2"/>
  <path d="M56 70 C62 50 80 34 96 30 L132 18 C142 16 146 27 137 32 L112 42 L150 34 C161 33 162 45 152 48 L119 57 L148 55 C158 56 156 67 147 68 L118 72 L135 74 C144 77 140 86 131 86 L112 96 Z" fill="#ece9e2" stroke="#1b1715" stroke-width="3" stroke-linejoin="round"/>
</svg>`;

export function createScene(data) {
  let opponentId = null;
  let hold = null; // 잠깐 보여주는 상태의 타이머
  let ratio = 0;
  let current = '';
  let typing = null;
  let fxOn = localStorage.getItem(FX_KEY) !== 'off';

  const wrap = $('#opp');
  const dialog = $('#dialog');
  $('#counter').src = data.assets.fg_counter;
  $('#hands').innerHTML = `<div class="hand left">${HAND_SVG}</div><div class="hand right">${HAND_SVG}</div>`;
  document.body.classList.toggle('fx-off', !fxOn);

  const fxButton = $('#fx-toggle');
  const labelFx = () => { fxButton.textContent = `화면 효과 ${fxOn ? '켜짐' : '꺼짐'}`; };
  fxButton.addEventListener('click', () => {
    fxOn = !fxOn;
    localStorage.setItem(FX_KEY, fxOn ? 'on' : 'off');
    document.body.classList.toggle('fx-off', !fxOn);
    labelFx();
  });
  labelFx();

  const soundButton = $('#sound-toggle');
  const labelSound = () => { soundButton.textContent = `소리 ${soundOn() ? '켜짐' : '꺼짐'}`; };
  soundButton.addEventListener('click', () => {
    toggleSound();
    labelSound();
  });
  labelSound();

  /** 상태 그림을 150ms 크로스페이드로 바꾼다. */
  function show(state) {
    if (!opponentId || current === state) return;
    current = state;
    const { anchor, states } = data.sprites[opponentId];
    wrap.style.setProperty('--ax', anchor.x / 768);
    wrap.style.setProperty('--ay', anchor.y / 1152);
    wrap.dataset.state = state;
    const img = el('img', { src: states[state], alt: data.opponents[opponentId].name });
    const old = [...wrap.children];
    wrap.append(img);
    requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add('on')));
    setTimeout(() => old.forEach((o) => o.remove()), 180);
  }

  const idleState = () => (ratio >= 0.8 ? 'idle_2' : ratio >= 0.4 ? 'idle_1' : 'idle_0');

  function flashState(state, ms) {
    clearTimeout(hold);
    current = '';
    show(state);
    hold = setTimeout(() => {
      hold = null;
      show(idleState());
    }, ms);
  }

  function line(key) {
    const list = data.dialogue[opponentId]?.[key];
    return list?.length ? pickOne(list, cryptoRng) : '';
  }

  /** 대사창에 한 글자씩 출력한다. 클릭하면 전부 보여준다. */
  function say(text) {
    if (!text) return;
    clearInterval(typing);
    const name = $('#speaker');
    name.textContent = data.opponents[opponentId].name;
    name.style.color = `var(${data.opponents[opponentId].color})`;
    const body = $('#line');
    let n = 0;
    body.textContent = '';
    typing = setInterval(() => {
      body.textContent = text.slice(0, ++n);
      if (n >= text.length) clearInterval(typing);
    }, 25);
    dialog.onclick = () => {
      clearInterval(typing);
      body.textContent = text;
    };
  }

  function dante() {
    const tick = $('#tick');
    tick.textContent = '(째깍, 째깍)';
    tick.classList.remove('pulse');
    void tick.offsetWidth;
    tick.classList.add('pulse');
  }

  return {
    line,
    dante,
    pose: flashState,

    /** 마신 뒤의 소리와 번쩍임 (경쟁 모드). */
    drinkEffect(strong) {
      play('drink');
      if (!strong) return;
      play('strong');
      const flash = $('#flash');
      flash.classList.remove('on');
      void flash.offsetWidth;
      flash.classList.add('on');
    },

    setBackground(id) {
      $('#bg').src = data.assets[id];
    },

    setOpponent(id) {
      clearTimeout(hold);
      hold = null;
      if (opponentId !== id) wrap.replaceChildren();
      opponentId = id;
      current = '';
      ratio = 0;
      show('idle_0');
      $('#vignette').style.opacity = 0;
      $('#line').textContent = '';
      $('#speaker').textContent = '';
    },

    /** 취기에 따라 상대 그림과 화면 가장자리 효과를 맞춘다. */
    update(state) {
      ratio = state.opponent.intox / state.opponent.max;
      if (!hold && !state.result) show(idleState());
      const mine = Math.min(1, state.player.intox / state.player.maxIntox);
      $('#vignette').style.opacity = mine;
    },

    intro(firstRound) {
      say(line(firstRound ? 'intro' : 'idle'));
    },

    idle() {
      if (cryptoRng() < 0.35) say(line('idle'));
    },

    rule(ruleId) {
      const index = data.rules.list[ruleId].line;
      if (index === undefined || !data.opponents[opponentId].rules.includes(ruleId)) return;
      flashState('rule', 2000);
      say(data.dialogue[opponentId].rule[index]);
    },

    async playCard(cardId) {
      play('card');
      const img = el('img', { class: 'card-zoom', src: data.assets[`card_${cardId}`], alt: '' });
      $('#scene').append(img);
      await sleep(600);
      img.remove();
    },

    async afterTurn(info, state) {
      const strong = (who) => info.drunk[who].some((g) => g.abv >= 5);
      play('drink');
      if (strong('player')) {
        play('strong');
        const flash = $('#flash');
        flash.classList.remove('on');
        void flash.offsetWidth;
        flash.classList.add('on');
      }
      ratio = state.opponent.intox / state.opponent.max;
      const oppOut = state.result === 'win' || state.result === 'overkill_win';
      const playerOut = state.result === 'lose' || state.result === 'overkill_lose';
      clearTimeout(hold);
      hold = null;
      if (oppOut || state.result === 'draw') {
        play('win');
        show('lose');
        say(line('lose'));
        await sleep(1800);
        show('defeat');
      } else if (playerOut) {
        play('lose');
        show('win');
        say(line('win'));
      } else if (info.drunk.opponent.length) {
        flashState(strong('opponent') ? 'strong' : 'weak', 1500);
        if (ratio >= 0.8) say(line('danger'));
        else if (strong('opponent')) say(line('drink_strong'));
        else if (strong('player')) say(line('player_strong'));
        else say(line('drink_weak'));
      } else if (strong('player')) {
        say(line('player_strong'));
      }
    },

    clear() {
      clearTimeout(hold);
      hold = null;
      show('defeat');
    },
  };
}
