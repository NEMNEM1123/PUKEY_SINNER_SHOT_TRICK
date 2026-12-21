// 경쟁 모드 화면: 로비 → 대기열 → 대결. 판정은 전부 서버(MatchRoom)가 한다.
import { $, el, modal } from '../ui/dom.js';
import { loadGameData } from '../ui/data.js';
import { createView, fan } from '../ui/view.js';
import { createScene } from '../ui/scene.js';
import { spinCoin } from '../ui/battle.js';
import { cardIdOf } from '../core/cards.js';
import { api, getToken, getUser, accountDialog, syncSave } from '../account.js';
import { rankBadge } from './badge.js';
import { play } from '../ui/sfx.js';
import { playMusic } from '../ui/music.js';
import * as anim from '../ui/anim.js';

const data = await loadGameData();
const view = createView(data);
const scene = createScene(data);
const ROOM_KEY = 'psst_room';

scene.setBackground('bg_ranked');
while (!getUser()) {
  await accountDialog();
  if (!getUser()) {
    const retry = await modal('로그인이 필요합니다', '경쟁 모드는 계정이 있어야 합니다.', [{ label: '로그인', value: true }, { label: '타이틀로', value: false }]);
    if (!retry) {
      location.href = 'index.html';
      await new Promise(() => {});
    }
  }
}
await syncSave().catch((e) => console.warn('저장 동기화 실패', e.message));

const socketUrl = (path) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws/${path}`;
const openSocket = (path) => new WebSocket(socketUrl(path), ['psst', getToken()]);
const avatarName = (id) => data.opponents[id]?.name ?? '단테';

/** 모달을 직접 채운다 (버튼이 창을 닫지 않는다). */
function panel(...children) {
  const root = $('#overlay');
  root.style.backgroundImage = `linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.7)), url("${data.assets.bg_ranked}")`;
  root.classList.add('solid');
  root.replaceChildren(el('div', { class: 'panel modal' }, ...children));
  root.hidden = false;
}
const closePanel = () => { $('#overlay').hidden = true; };
const button = (label, onclick, action) => el('button', { type: 'button', class: 'btn', 'data-action': action, onclick }, label);

async function lobby() {
  playMusic('lounge');
  const me = await api('me');
  const select = el('select', {
    onchange: async (e) => {
      await api('avatar', { method: 'PUT', body: { avatar: e.target.value } }).catch((err) => alertText(err.message));
    },
  }, me.avatars.map((id) => el('option', { value: id, selected: id === me.user.avatar }, avatarName(id))));
  const { tier, points, wins, losses, placementLeft } = me.rank;
  const progress = tier.next ? ((points - tier.floor) / (tier.next - tier.floor)) * 100 : 100;
  const extra = el('div', { class: 'rank-box' },
    rankBadge(data, tier),
    el('p', {}, `${tier.name} · ${points}점 · ${wins}승 ${losses}패`),
    el('div', { class: 'progress' }, el('div', { style: `width:${progress}%` })),
    placementLeft > 0 && el('p', { class: 'note' }, `배치 경기 ${placementLeft}판 남음 (점수 변동 2배)`),
  );
  panel(
    el('h2', {}, '경쟁 모드'),
    el('p', {}, me.user.nickname),
    extra,
    el('label', {}, '아바타 ', select),
    el('p', { class: 'note' }, '최대 취기 30 · 3선승 · 스토리에서 이긴 수감자를 아바타로 쓸 수 있습니다.'),
    el('div', { class: 'modal-buttons' },
      button('대전 찾기', () => queue(), 'find'),
      button('랭킹', () => { location.href = 'ranking.html'; }),
      button('타이틀로', () => { location.href = 'index.html'; })),
  );
  return extra;
}

const alertText = (message) => view.log(message);

function queue() {
  const ws = openSocket('queue');
  const started = Date.now();
  const time = el('p', {}, '0초');
  const offer = el('div', { class: 'modal-buttons' });
  let matched = false;
  const timer = setInterval(() => { time.textContent = `${Math.floor((Date.now() - started) / 1000)}초`; }, 500);
  panel(el('h2', {}, '상대를 찾는 중'), time, offer, el('div', { class: 'modal-buttons' }, button('취소', () => ws.close())));
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.type === 'offer_practice') {
      offer.replaceChildren(el('p', {}, '상대가 없습니다.'),
        button('AI 연습 상대와 대결 (랭크 미반영)', () => ws.send(JSON.stringify({ type: 'practice' })), 'practice'));
    }
    if (m.type === 'matched') {
      matched = true;
      play('match');
      anim.banner('상대 발견!');
      sessionStorage.setItem(ROOM_KEY, m.matchId);
      join(m.matchId);
    }
  };
  ws.onclose = () => {
    clearInterval(timer);
    if (!matched) lobby();
  };
}

function join(matchId) {
  playMusic('battle');
  let state = null;
  let lastSeq = 0;
  let lastPeek = '';
  let shownRound = 0;
  let warned = 0; // 마지막으로 경고음을 낸 초
  let wasMine = false;
  let drinking = false; // 마시는 동안에는 점수판을 바꾸지 않는다
  let motions = [];
  let choosing = null; // 카드 대상 고르는 중
  let selected = [];
  let deadline = 0;
  let finished = false;
  let retries = 0;
  let ws;

  const send = (message) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(message));
  const clock = setInterval(renderStatus, 500);

  function leave(title, body) {
    finished = true;
    playMusic('lounge');
    clearInterval(clock);
    sessionStorage.removeItem(ROOM_KEY);
    modal(title, body, [{ label: '로비로', value: true }]).then(() => {
      $('#table').replaceChildren();
      $('#hand').replaceChildren();
      $('#status').replaceChildren();
      $('#score').replaceChildren();
      view.buttons([]);
      view.clearLog();
      view.prompt('');
      $('#opp').replaceChildren();
      lobby();
    });
  }

  function connect() {
    ws = openSocket(`match/${matchId}`);
    ws.onopen = () => { retries = 0; };
    ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.type === 'error') view.log(m.message);
      if (m.type === 'aborted') leave('매치 취소', m.message);
      if (m.type === 'opponent_connection') {
        view.log(m.connected ? '상대가 다시 접속했습니다.' : '상대의 연결이 끊겼습니다. 60초 안에 돌아오지 않으면 승리합니다.');
      }
      if (m.type === 'state') receive(m);
    };
    ws.onclose = () => {
      if (finished) return;
      // 새로고침·끊김은 60초 안에 다시 붙으면 이어진다.
      if (retries++ < 25) setTimeout(connect, 2000);
      else leave('연결 끊김', '서버에 다시 연결하지 못했습니다.');
    };
  }

  function renderOpponent() {
    const avatar = state.avatars.opp;
    const wrap = $('#opp');
    if (data.sprites[avatar]) {
      if (wrap.dataset.who !== avatar) scene.setOpponent(avatar);
    } else if (wrap.dataset.who !== 'dante') {
      // 단테 그림이 없을 때만 CSS 실루엣으로 대신한다.
      wrap.replaceChildren(data.assets.dante_bust
        ? el('img', { class: 'on dante', src: data.assets.dante_bust, alt: '단테' })
        : el('div', { class: 'clock-head' }, el('i', {}), el('i', {})));
      wrap.removeAttribute('data-state');
    }
    wrap.dataset.who = data.sprites[avatar] ? avatar : 'dante';
  }

  /** view.js 가 읽는 모양으로 바꾼다. */
  function asState() {
    const side = (s) => ({ intox: s.intox, statuses: s.statuses });
    return {
      player: {
        ...side(state.you), maxIntox: state.you.max, hand: state.you.hand,
        cardMaxLevel: Object.fromEntries(Object.keys(data.cards).map((id) => [id, 4])),
      },
      opponent: { ...side(state.opp), max: state.opp.max, hand: { length: state.opp.handCount } },
      turn: {
        bottles: state.bottles,
        glasses: state.glasses.map((g) => ({ takenBy: g.takenBy === 'opp' ? 'opponent' : g.takenBy === 'you' ? 'player' : g.takenBy })),
        known: { player: Object.fromEntries(state.glasses.map((g, i) => [i, g.known === null ? undefined : { abv: g.known, drink: g.drink }])) },
        sealed: null,
      },
    };
  }

  function renderStatus() {
    if (!state || finished) return;
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (state.toAct === 'you' && left > 0 && left <= 5 && left !== warned) play('warn');
    warned = left;
    $('#status').replaceChildren(
      el('div', { class: 'panel' }, el('b', {}, `라운드 ${state.round} · 턴 ${state.turn}`)),
      el('div', { class: `panel ${left <= 5 ? 'rule' : ''}` }, el('b', {}, `남은 시간 ${left}초`)),
      el('div', { class: 'panel' }, el('b', {}, `선: ${state.firstPicker === 'you' ? '나' : '상대'}`)),
    );
  }

  const who = (side) => (side === 'you' ? '나' : state.names.opp);

  function describe(e) {
    const card = data.cards[e.cardId]?.name;
    if (e.kind === 'card') return `${who(e.by)}: ${card}${e.reaction ? ' (반응)' : ''}${e.target !== null ? ` → ${e.target + 1}번 잔` : ''}`;
    if (e.kind === 'nullified') return `${card}이(가) 무효화됐다.`;
    if (e.kind === 'reflected') return `${card}을(를) 되받아쳤다!`;
    if (e.kind === 'effect' && e.seen) return `확인: ${e.seen.map((s) => `${s.glass + 1}번 잔 ${s.abv}`).join(', ')}`;
    if (e.kind === 'effect' && e.face) return `동전: ${data.drinks[e.face].name}`;
    if (e.kind === 'effect' && e.cardId === 'bell') return e.success ? '착란의 종 성공!' : '착란의 종 실패.';
    if (e.kind === 'effect' && e.cardId === 'check') return `${who(e.by)}이(가) 잔 하나를 확인했다.`;
    if (e.kind === 'reroll') return `${who(e.by)}: 교체권 사용`;
    if (e.kind === 'pick') return `${who(e.by)}: ${e.indices.map((i) => `${i + 1}번`).join(', ')} 잔을 ${e.smash ? '깼다' : '골랐다'}.`;
    if (e.kind === 'drink') {
      const one = (k) => `${e.drunk[k].map((g) => `${data.drinks[g.drink].name}(${g.abv})`).join('+') || '마시지 않음'} → ${e.gained[k] >= 0 ? '+' : ''}${e.gained[k]}`;
      return `나: ${one(0)} / ${state.names.opp}: ${one(1)}`;
    }
    if (e.kind === 'round') return e.winner ? `라운드 ${e.round}: ${who(e.winner)} 승리` : `라운드 ${e.round}: 무승부`;
    return null;
  }

  function onEvent(e) {
    const text = describe(e);
    if (text) view.log(text);
    if (e.kind === 'card') scene.playCard(e.cardId);
    if (e.kind === 'nullified' || e.kind === 'reflected') {
      play('nullify');
      anim.banner(e.kind === 'nullified' ? '무효!' : '반사!');
    }
    if (e.kind === 'reroll') motions.push({ kind: 'reroll' });
    if (e.kind === 'round') {
      play('round');
      anim.banner(!e.winner ? '무승부' : e.winner === 'you' ? '라운드 승리!' : '라운드 패배');
    }
    if (e.kind === 'effect' && e.face) play('stop');
    if (e.kind === 'pick') motions.push({ kind: 'claim', indices: e.indices, who: e.by === 'you' ? 'player' : 'opponent' });
    if (e.kind === 'drink') motions.push({ kind: 'drink' });
    if (e.kind === 'drink') scene.drinkEffect(e.drunk[0].some((g) => g.abv >= 5));
    if (e.kind === 'over') play(e.winner === 'you' ? 'win' : 'lose');
    if (e.kind === 'drink' && data.sprites[state.avatars.opp]) {
      const out = state.opp.intox >= state.opp.max ? 'defeat' : state.you.intox >= state.you.max ? 'win'
        : e.drunk[1].some((g) => g.abv >= 5) ? 'strong' : 'weak';
      scene.pose(out, out === 'strong' || out === 'weak' ? 1500 : 4500);
    }
  }

  function receive(next) {
    const changed = !state || next.phase !== state.phase || next.turn !== state.turn || next.toAct !== state.toAct;
    state = next;
    deadline = Date.now() + state.remainingMs;
    if (changed) {
      choosing = null;
      selected = [];
    }
    closePanelOnce();
    renderOpponent();
    if (state.round !== shownRound) {
      shownRound = state.round;
      view.resetScore();
    }
    motions = [];
    for (const e of state.events) {
      if (e.seq <= lastSeq) continue;
      lastSeq = e.seq;
      onEvent(e);
    }
    const isDrink = motions.some((m) => m.kind === 'drink') && state.phase === 'result';
    if (isDrink) drinking = true;
    const bottleNames = () => [...document.querySelectorAll('#table .bottle b')].map((n) => n.textContent).join();
    const before = bottleNames();
    render();
    animate(isDrink);
    // 술병이 새로 나오면 떨어뜨리고, 잔으로 바뀌면 섞는다.
    if (state.phase === 'reveal') {
      if (motions.some((m) => m.kind === 'reroll')) play('reroll');
      if (bottleNames() !== before) anim.deal();
    } else if (before) {
      play('pour');
      anim.shuffle();
    }
    const mine = state.toAct === 'you' && !state.over;
    if (mine && !wasMine) play('turn');
    wasMine = mine;
    if (state.over) {
      const won = state.over.winner === 'you';
      const why = state.over.reason === 'normal' ? '' : state.over.reason === 'disconnect' ? ' (연결 끊김 몰수)' : ' (기권)';
      const rank = state.rank && el('div', { class: 'rank-box' }, rankBadge(data, state.rank.tier),
        el('p', {}, `${state.rank.tier.name} · ${state.rank.points}점 (${state.rank.delta >= 0 ? '+' : ''}${state.rank.delta})`));
      leave(won ? '매치 승리' : '매치 패배', [
        el('p', {}, `${state.you.roundWins} : ${state.opp.roundWins}${why}`),
        state.practice ? el('p', { class: 'note' }, '연습 대결은 랭크에 반영되지 않습니다.') : rank,
      ].filter(Boolean));
    }
  }

  /** 화면을 그린 뒤에 잔 움직임을 입힌다. */
  async function animate(isDrink) {
    if (!isDrink) {
      for (const m of motions) if (m.kind === 'claim') anim.claim(m.indices, m.who);
      return;
    }
    const at = (side) => state.glasses.map((g, i) => (g.takenBy === side ? i : -1)).filter((i) => i >= 0);
    await anim.drink({ player: at('you'), opponent: at('opp') }, at('broken'));
    drinking = false;
    if (!finished) render();
  }

  let closed = false;
  function closePanelOnce() {
    if (!closed) closePanel();
    closed = true;
  }

  async function playCardAt(index) {
    const entry = state.you.hand[index];
    const id = cardIdOf(entry);
    if (state.phase === 'react') return send({ type: 'react', cardId: entry });
    const card = data.cards[id];
    const message = { type: 'play_card', cardId: entry };
    if (card.target === 'glass') {
      choosing = { message, id, level: state.you.levels[index] };
      return render();
    }
    if (card.target === 'hand') {
      message.discard = await choosePurge();
      if (!message.discard) return render();
    }
    return send(message);
  }

  /** 대청소: 엿본 카드 중 최대 2장을 고른다. 나머지는 무작위. */
  async function choosePurge() {
    if (!state.peeked.length) return [];
    const chosen = new Set();
    const boxes = state.peeked.map((id, k) => el('label', {},
      el('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? chosen.add(k) : chosen.delete(k)) }),
      ` ${data.cards[cardIdOf(id)].name}`));
    const ok = await modal('버리게 할 카드 (최대 2장)', boxes, [{ label: '확정', value: true }, { label: '취소', value: false }]);
    return ok ? [...chosen].slice(0, 2).map((k) => state.peeked[k]) : null;
  }

  async function onGlass(i) {
    if (choosing) {
      const { message, id, level } = choosing;
      choosing = null;
      if (id === 'coin') message.face = await spinCoin(level);
      send({ ...message, target: i });
      return render();
    }
    if (state.phase !== 'pick' || state.toAct !== 'you' || !state.pickable.includes(i)) return;
    play(selected.includes(i) ? 'unpick' : 'glass');
    selected = selected.includes(i) ? selected.filter((x) => x !== i) : [...selected, i];
    if (selected.length === state.pickCount) send(state.pickCount === 1 ? { type: 'pick_glass', index: i } : { type: 'pick_glass', indices: selected });
    render();
  }

  function render() {
    const s = asState();
    const mine = state.toAct === 'you';
    if (!drinking) view.renderScore(s, { opponent: `${state.names.opp} ${'●'.repeat(state.opp.roundWins)}`, player: `나 ${'●'.repeat(state.you.roundWins)}` });
    renderStatus();
    view.renderTable(s, { bottles: state.phase === 'reveal', selected, onGlass });

    $('#hand').replaceChildren(...state.you.hand.map((entry, k) => {
      const usable = mine && (state.phase === 'card' ? state.you.levels[k] > 0 : state.you.reactable.includes(k));
      const level = state.you.levels[k] || Number(entry.split(':')[1] ?? 1);
      return view.cardElement(entry, { level, usable, onclick: () => usable && playCardAt(k) });
    }));
    fan($('#hand'));
    anim.dealCards($('#hand'), state.you.hand);

    const bottles = state.bottles.map((id) => `${data.drinks[id].name} ${data.drinks[id].abv}`).join(' · ');
    const buttons = [];
    let prompt = '상대를 기다리는 중…';
    const peek = state.peeked.map((id) => data.cards[cardIdOf(id)].name).join(', ');
    if (peek && peek !== lastPeek) view.log(`엿본 상대 손패: ${peek}`);
    lastPeek = peek;
    if (state.phase === 'reveal') {
      if (mine) {
        prompt = '이번 술입니다. 교체권은 매치당 1번.';
        buttons.push({ id: 'reroll', label: '교체권 사용', onclick: () => send({ type: 'use_reroll' }) });
        buttons.push({ id: 'pass', label: '붓고 섞기', onclick: () => send({ type: 'pass' }) });
      }
    } else if (state.phase === 'card' && mine) {
      prompt = choosing ? '대상 잔을 고르세요.' : `카드를 쓰거나 패스하세요. (술: ${bottles})`;
      buttons.push(choosing ? { id: 'cancel', label: '취소', onclick: () => { choosing = null; render(); } }
        : { id: 'pass', label: '패스', onclick: () => send({ type: 'pass' }) });
    } else if (state.phase === 'react' && mine) {
      prompt = `${state.names.opp}의 ‘${data.cards[state.pending.cardId].name}’ — 반응하시겠습니까?`;
      buttons.push({ id: 'pass', label: '넘기기', onclick: () => send({ type: 'pass' }) });
    } else if (state.phase === 'pick' && mine) {
      prompt = state.smash ? '깰 잔을 고르세요.' : `마실 잔을 고르세요. (${selected.length}/${state.pickCount})`;
    } else if (state.phase === 'result') {
      prompt = '건배!';
    }
    view.prompt(prompt);
    view.buttons([
      ...buttons,
      { id: 'status', label: '상태 보기', onclick: () => view.log(`이번 술: ${bottles}`) },
      { id: 'surrender', label: '기권', onclick: async () => {
        if (await modal('기권', '기권하면 패배합니다.', [{ label: '기권한다', value: true }, { label: '계속', value: false }])) send({ type: 'surrender' });
      } },
    ]);
  }

  connect();
}

const saved = sessionStorage.getItem(ROOM_KEY);
if (saved) join(saved);
else await lobby();
