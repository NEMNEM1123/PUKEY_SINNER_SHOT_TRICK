// 스토리 모드: 휴식 메뉴 → 라운드 → 결과 → 저장.
import { $, el, modal } from '../ui/dom.js';
import { loadGameData, loadJson } from '../ui/data.js';
import { createView } from '../ui/view.js';
import { createScene } from '../ui/scene.js';
import { createBattle } from '../ui/battle.js';
import { playMusic } from '../ui/music.js';
import { springBreak } from '../ui/springbreak.js';
import { animateXp } from '../ui/xpbar.js';
import { createCutscene } from '../ui/cutscene.js';
import { showEnding } from '../ui/ending.js';
import { play } from '../ui/sfx.js';
import * as anim from '../ui/anim.js';
import { createRound } from '../core/rules.js';
import { pickOne, cryptoRng } from '../core/rng.js';
import { createMenu } from './menu.js';
import { restock } from './shop.js';
import { loadLocal, saveLocal } from './storage.js';
import { syncSave, queueSync } from '../account.js';
import {
  addXp, playerSetup, opponentSetup, opponentForCanto, rerollCost, drawRule, roundReward,
  winRound, loseRound, springsLeft, springTotal, addEnkephalin, MAX_ENKEPHALIN,
  xpToNext, MAX_LEVEL, newStory, difficultyOf,
} from './progress.js';

const data = await loadGameData();
data.story = await loadJson('data/story.json');
const view = createView(data);
for (const id of ['bg_bar', 'bg_bus', 'bg_shop', 'bg_title']) new Image().src = data.assets[id];
const scene = createScene(data);
const battle = createBattle({ data, view, scene });
const cutscene = createCutscene(data);

/** 대화 장면. opponent 를 주지 않으면 상대 그림 없이 해설과 단테만 나온다. */
let mood = 'lounge';
const setMood = (name) => { mood = name; playMusic(name); };
const talk = async (lines, opponent = null) => {
  const before = mood;
  setMood('somber');
  await cutscene(lines, { opponent, background: meta.story.lost ? 'bg_bus' : 'bg_bar' });
  setMood(before);
};
/** 한 번만 보여주는 장면: 본 기록은 저장에 남는다. */
async function talkOnce(key, lines, opponent) {
  if (meta.story.seen.includes(key)) return;
  await talk(lines, opponent);
  meta.story.seen.push(key);
  save();
}
// 로그인 상태면 먼저 서버 저장을 받아 온다. 실패해도 이 기기 저장으로 계속한다.
await syncSave().catch((e) => console.warn('저장 동기화 실패', e.message));
const meta = loadLocal();
const save = () => {
  saveLocal(meta);
  queueSync(meta);
};

let cfg = null;
const loadOpponent = () => {
  const id = opponentForCanto(data, meta.story.canto);
  cfg = { id, ...data.opponents[id] };
};
const menu = createMenu({ data, meta, save, say: (key) => scene.line(key) });

let lastStatus = null;
function renderStatus(rules = []) {
  const img = (id) => el('img', { src: data.assets[id], alt: '' });
  const springs = springsLeft(meta, data);
  $('#status').replaceChildren(...[
    el('div', { class: 'panel' }, img('enkephalin'), el('b', {}, meta.enkephalin)),
    springs > 0 && el('div', { class: 'panel' }, Array.from({ length: springs }, () => img('clock_spring'))),
    ...rules.map((id) => el('div', { class: 'panel rule' },
      el('b', {}, data.rules.list[id].name), el('small', {}, data.rules.list[id].desc))),
  ].filter(Boolean));
  const next = { money: meta.enkephalin, springs };
  if (lastStatus) {
    if (next.money !== lastStatus.money) anim.countUp($('#status .panel b'), lastStatus.money, next.money);
    if (next.springs !== lastStatus.springs) anim.pop($('#status').children[1]);
  }
  lastStatus = next;
}

async function playRound() {
  const { canto, round, talked } = meta.story;
  const levelBefore = meta.level;
  const setup = playerSetup(meta, data);
  const state = createRound({ player: setup.player, opponent: opponentSetup(data, cfg.id, round, meta), pool: setup.pool });
  if (talked) {
    state.player.intox = 1;
    state.opponent.intox = 1;
  }

  const book = { drinks: 0, pending: null, used: [], doubles: setup.rewardDouble ? 2 : 1, ruleDoubled: new Set() };
  let free = setup.freeRerollsPerTurn;
  let bonus = setup.bonusRerolls;
  let paid = 0;
  const stakes = () => state.turn?.rules.includes('raise_stakes');

  const hooks = {
    render: () => renderStatus(state.turn?.rules ?? []),

    async beforeTurn() {
      free = setup.freeRerollsPerTurn;
      paid = 0;
      let rule = book.pending;
      book.pending = null;
      if (!rule) return {};
      await scene.rule?.(rule);
      const info = data.rules.list[rule];
      const swap = await modal(`전용 규칙: ${info.name}`, el('p', {}, info.desc), [
        { label: '받아들인다', value: false, data: 'fight' },
        { label: `교체 (엔케팔린 ${data.rules.swapCost})`, value: true, disabled: meta.enkephalin < data.rules.swapCost },
      ]);
      if (swap) {
        meta.enkephalin -= data.rules.swapCost;
        play('buy');
        rule = drawRule(data, cfg, { canto, round, used: book.used, exclude: rule });
        save();
        view.log(`규칙을 교체했다: ${data.rules.list[rule].name}`);
        await scene.rule?.(rule);
      }
      book.used.push(rule);
      if ((rule === 'double_rule' || rule === 'raise_stakes') && !book.ruleDoubled.has(rule)) {
        book.ruleDoubled.add(rule);
        book.doubles *= 2;
      }
      view.log(`규칙 발동: ${data.rules.list[rule].name}`);
      return { rules: [rule] };
    },

    reroll: {
      label: () => (free > 0 ? `술 교체 (무료 ${free})` : bonus > 0 ? `술 교체 (앰플 ${bonus})` : `술 교체 (${rerollCost(paid, stakes())})`),
      can: () => free > 0 || bonus > 0 || meta.enkephalin >= rerollCost(paid, stakes()),
      pay() {
        if (free > 0) free -= 1;
        else if (bonus > 0) bonus -= 1;
        else {
          play('buy');
          meta.enkephalin -= rerollCost(paid, stakes());
          paid += 1;
          save();
        }
      },
    },

    canPay: () => !state.turn.rules.includes('toll') || meta.enkephalin >= data.rules.tollCost,
    payCard() {
      if (state.turn.rules.includes('toll')) {
        meta.enkephalin -= data.rules.tollCost;
        save();
      }
    },

    async afterTurn(info) {
      book.drinks += info.drunk.opponent.length;
      if (book.drinks >= data.rules.drinksPerRule && !state.result) {
        book.drinks -= data.rules.drinksPerRule;
        book.pending = drawRule(data, cfg, { canto, round, used: book.used });
      }
      await scene.afterTurn?.(info, state);
    },
  };

  const result = await battle(state, cfg, hooks);
  return { result, book, canto, round, levelBefore, endIntox: state.player.intox };
}

/** 승리 뒤에 보여주는 성장 현황. 경험치 바가 차오르고, 가득 차면 레벨이 오른다. */
function showGrowth(levelBefore, xpBefore, xp) {
  const row = (label, value) => el('div', { class: 'stat' }, el('span', {}, label), el('b', {}, value));
  const els = {
    level: el('div', { class: 'g-level' }, `Lv.${levelBefore}`),
    xp: el('div', { class: 'g-xp' }),
    fill: el('div'),
  };
  const done = modal('성장 현황', [
    el('div', { class: 'growth' },
      el('p', { class: 'g-gain' }, `경험치 +${xp} (마지막 취기)`),
      els.level,
      el('div', { class: 'xpbar' }, els.fill),
      els.xp),
    row('최대 취기', String(playerSetup(meta, data).player.maxIntox)),
    row('남은 되돌림', springTotal(meta, data) ? `${springsLeft(meta, data)} / ${springTotal(meta, data)}회` : '없음 (Lv.3부터)'),
  ], [{ label: '계속', value: true }], { dim: true });
  animateXp(els, { level: levelBefore, xp: xpBefore }, meta.level >= MAX_LEVEL && levelBefore >= MAX_LEVEL ? 0 : xp, { need: xpToNext, max: MAX_LEVEL });
  return done;
}

async function finishRound({ result, book, canto, round, levelBefore, endIntox }) {
  if (result === 'draw') {
    await modal('무승부', '둘 다 쓰러졌다. 같은 라운드를 다시 한다.', [{ label: '계속', value: true, data: 'fight' }]);
    return;
  }
  // 한 라운드 효과는 라운드가 끝나면 사라진다.
  meta.shop.pendingOneRound = [];
  if (result !== 'win' && result !== 'overkill_win') {
    const total = springTotal(meta, data);
    const left = springsLeft(meta, data);
    const { gameOver } = loseRound(meta, data);
    save();
    await springBreak(data, { total, left });
    if (gameOver) {
      await talk(data.story.endings.spring_out);
      setMood('somber');
      await showEnding(data, 'spring_out', meta.endings.length);
      setMood('lounge');
      await modal('처음부터', '레벨과 최대 취기만 남고, 엔케팔린도 삼킨 잔향도 모두 사라진다. 처음부터 다시 시작한다.', [{ label: '눈을 뜬다', value: true }]);
      // 처음부터 다시 시작하므로 이야기도 처음부터 다시 나온다.
      await talkOnce('prologue', data.story.prologue, 'don_quixote');
    } else {
      await talk(pickOne(data.story.lose, cryptoRng));
      await modal('패배', `태엽을 감아 되돌린다. 남은 태엽 ${springsLeft(meta, data)}개.`, [{ label: '눈을 뜬다', value: true }]);
    }
    return;
  }

  const overkill = result === 'overkill_win';
  const reward = roundReward(canto, round, { overkill, doubles: book.doubles, scale: difficultyOf(meta, data).reward });
  addEnkephalin(meta, reward);
  // 경험치는 라운드를 이긴 뒤, 그때 남아 있는 취기만큼.
  const xpBefore = meta.xp;
  addXp(meta, endIntox);
  const { cantoCleared, ending } = winRound(meta, data, { overkill });
  const added = restock(meta, data.shop, { overkill });
  save();

  const earned = el('p', {}, `엔케팔린 +${reward}`);
  play('reward');
  anim.countUp(earned, 0, reward, (n) => `엔케팔린 +${n}`);
  await modal(overkill ? '오버킬 승리' : '승리', [
    earned,
    el('p', { class: 'note' }, `보유 ${meta.enkephalin}${meta.enkephalin >= MAX_ENKEPHALIN ? ' (최대)' : ''}`),
    el('p', {}, `상점에 새 상품 ${added.length}개`),
  ], [{ label: '계속', value: true }], { dim: true });
  await showGrowth(levelBefore, xpBefore, endIntox);

  const boss = opponentForCanto(data, canto);
  const lines = data.story.cantos[canto];
  if (!cantoCleared) await talk(lines[`win${round}`], boss);
  if (cantoCleared) {
    await scene.clear?.();
    await talk(lines.clear, boss);
    play('levelup');
    await modal(`칸토 ${canto} 클리어`, [
      el('img', { class: 'bough', src: data.assets.golden_bough, alt: '' }),
      el('p', {}, scene.line?.('clear') ?? ''),
      el('p', {}, '황금가지 조각을 얻었다.'),
    ], [{ label: '계속', value: true }]);
  }
  if (ending) {
    await talk(data.story.endings[ending]);
    setMood('somber');
    await showEnding(data, ending, meta.endings.length);
    setMood('lounge');
  }
}

// 난이도를 고른다. 취소하면 null.
async function chooseDifficulty() {
  const { levels } = data.difficulty;
  const id = await modal('난이도', [
    ...Object.values(levels).map((d) => el('p', {}, el('b', {}, `${d.name} (${d.label})`), ` — ${d.desc}`)),
    el('p', { class: 'note' }, '난이도는 새로하기를 할 때만 바꿀 수 있다.'),
  ], [
    ...Object.entries(levels).map(([key, d]) => ({ label: `${d.name} · ${d.label}`, value: key, data: `difficulty-${key}` })),
    { label: '취소', value: null },
  ], { background: data.assets.bg_title });
  return id;
}

// 새로하기: 확인(저장이 있을 때) → 난이도. 끝까지 가면 true.
async function startNew() {
  if (meta.updatedAt) {
    const ok = await modal('새로하기', [
      el('p', {}, '칸토 1부터 다시 시작한다. 지금의 칸토 진행은 사라진다.'),
      el('p', { class: 'note' }, '레벨, 엔케팔린, 상점에서 산 해금은 남는다.'),
    ], [{ label: '새로 시작', value: true, data: 'confirm-new' }, { label: '취소', value: false }], { background: data.assets.bg_title });
    if (!ok) return false;
  }
  const difficulty = await chooseDifficulty();
  if (!difficulty) return false;
  newStory(meta, difficulty);
  return true;
}

const goTitle = async () => {
  location.href = 'index.html';
  await new Promise(() => {});
};

// 타이틀에서 ?mode=continue|new 로 들어오면 고르는 창을 건너뛴다.
const mode = new URLSearchParams(location.search).get('mode');
let starting = !meta.updatedAt;
if (starting) {
  // 처음 하는 사람은 난이도만 고른다. 취소하면 타이틀로.
  if (!(await startNew())) await goTitle();
} else if (mode === 'new') {
  starting = await startNew();
  if (!starting) await goTitle();
} else if (mode !== 'continue') {
  while (!starting) {
    const choice = await modal('스토리 모드', el('p', {}, `저장: 칸토 ${meta.story.canto} · 라운드 ${meta.story.round}/3 · Lv.${meta.level} · ${difficultyOf(meta, data).label}`), [
      { label: '계속하기', value: 'continue', data: 'continue' },
      { label: '새로하기', value: 'new', data: 'new' },
      { label: '타이틀로', value: 'title' },
    ], { background: data.assets.bg_title });
    if (choice === 'continue') break;
    if (choice === 'title') await goTitle();
    starting = await startNew();
  }
}

if (starting) {
  save();
  await talkOnce('prologue', data.story.prologue, 'don_quixote');
}

for (;;) {
  setMood('lounge');
  loadOpponent();
  scene.setBackground('bg_bar');
  scene.setOpponent(cfg.id);
  renderStatus();
  // 칸토의 첫 라운드에서 한 번, 상대와 처음 만나는 장면.
  if (meta.story.round === 1) await talkOnce(`pre_${meta.story.canto}`, data.story.cantos[meta.story.canto].pre, cfg.id);
  await menu(cfg.name);
  await scene.intro?.(meta.story.round === 1);
  view.clearLog();
  setMood('battle');
  const outcome = await playRound();
  setMood('lounge');
  await finishRound(outcome);
}
