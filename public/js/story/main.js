// 스토리 모드: 휴식 메뉴 → 라운드 → 결과 → 저장.
import { $, el, modal } from '../ui/dom.js';
import { loadGameData } from '../ui/data.js';
import { createView } from '../ui/view.js';
import { createScene } from '../ui/scene.js';
import { createBattle } from '../ui/battle.js';
import { play } from '../ui/sfx.js';
import * as anim from '../ui/anim.js';
import { createRound } from '../core/rules.js';
import { createMenu } from './menu.js';
import { restock } from './shop.js';
import { loadLocal, saveLocal } from './storage.js';
import { syncSave, queueSync } from '../account.js';
import {
  ENDINGS, addXp, playerSetup, opponentSetup, opponentForCanto, rerollCost, drawRule, roundReward,
  winRound, loseRound, springsLeft, addEnkephalin, MAX_ENKEPHALIN,
  springMaxFor, xpToNext, MAX_LEVEL, newStory,
} from './progress.js';

const data = await loadGameData();
const view = createView(data);
for (const id of ['bg_bar', 'bg_bus', 'bg_shop', 'bg_title']) new Image().src = data.assets[id];
const scene = createScene(data);
const battle = createBattle({ data, view, scene });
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
  const springs = springsLeft(meta);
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
  const state = createRound({ player: setup.player, opponent: opponentSetup(data, cfg.id, round), pool: setup.pool });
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

/** 승리 뒤에 보여주는 성장 현황. 레벨 업은 여기서만 알린다. */
function showGrowth(levelBefore, xp) {
  const max = meta.level >= MAX_LEVEL;
  const need = xpToNext(meta.level);
  const row = (label, value) => el('div', { class: 'stat' }, el('span', {}, label), el('b', {}, value));
  if (meta.level > levelBefore) {
    play('levelup');
    anim.banner(`레벨 업! Lv.${meta.level}`);
  }
  return modal('성장 현황', [
    meta.level > levelBefore
      ? el('p', { class: 'levelup' }, `레벨 업! Lv.${levelBefore} → Lv.${meta.level}`)
      : el('p', { class: 'note' }, '이번 라운드에는 레벨이 오르지 않았다.'),
    row('획득 경험치', `+${xp} (마지막 취기)`),
    row('현재 레벨', `Lv.${meta.level}${max ? ' (최대)' : ''}`),
    row('경험치', max ? '최대' : `${meta.xp} / ${need}`),
    el('div', { class: 'progress' }, el('div', { style: `width:${max ? 100 : (meta.xp / need) * 100}%` })),
    row('최대 취기', String(playerSetup(meta, data).player.maxIntox)),
    row('남은 되돌림', springMaxFor(meta.level) ? `${springsLeft(meta)} / ${springMaxFor(meta.level)}회` : '없음 (Lv.3부터)'),
  ], [{ label: '계속', value: true }], { dim: true });
}

async function finishRound({ result, book, canto, round, levelBefore, endIntox }) {
  if (result === 'draw') {
    await modal('무승부', '둘 다 쓰러졌다. 같은 라운드를 다시 한다.', [{ label: '계속', value: true, data: 'fight' }]);
    return;
  }
  // 한 라운드 효과는 라운드가 끝나면 사라진다.
  meta.shop.pendingOneRound = [];
  if (result !== 'win' && result !== 'overkill_win') {
    const { gameOver } = loseRound(meta);
    save();
    if (gameOver) {
      await modal(`엔딩: ${ENDINGS.spring_out}`, '태엽이 다 풀렸다. 레벨과 엔케팔린, 해금은 남는다. 칸토 1부터 다시 시작한다.', [{ label: '눈을 뜬다', value: true }]);
    } else {
      await modal('패배', `태엽을 감아 시간을 되돌린다. 칸토 1부터 다시 시작한다. 남은 태엽 ${springsLeft(meta)}개.`, [{ label: '눈을 뜬다', value: true }]);
    }
    return;
  }

  const overkill = result === 'overkill_win';
  const reward = roundReward(canto, round, { overkill, doubles: book.doubles });
  addEnkephalin(meta, reward);
  // 경험치는 라운드를 이긴 뒤, 그때 남아 있는 취기만큼.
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
  await showGrowth(levelBefore, endIntox);

  if (cantoCleared) {
    await scene.clear?.();
    play('levelup');
    await modal(`칸토 ${canto} 클리어`, [
      el('img', { class: 'bough', src: data.assets.golden_bough, alt: '' }),
      el('p', {}, scene.line?.('clear') ?? ''),
      el('p', {}, '황금가지 조각을 얻었다.'),
    ], [{ label: '계속', value: true }]);
  }
  if (ending) {
    await modal(`엔딩: ${ENDINGS[ending]}`, ending === 'clockwork'
      ? '조각은 모였지만, 시계 속에서 저주받은 태엽이 멋대로 감기기 시작한다.'
      : '여섯 개의 황금가지 조각을 모아 메피스토펠레스호로 돌아간다.', [{ label: '처음부터', value: true }]);
  }
}

// 저장이 있으면 이어할지 새로 할지 고른다.
let starting = !meta.updatedAt;
while (!starting) {
  const choice = await modal('스토리 모드', el('p', {}, `저장: 칸토 ${meta.story.canto} · 라운드 ${meta.story.round}/3 · Lv.${meta.level}`), [
    { label: '이어하기', value: 'continue', data: 'continue' },
    { label: '새로하기', value: 'new', data: 'new' },
    { label: '타이틀로', value: 'title' },
  ], { background: data.assets.bg_title });
  if (choice === 'continue') break;
  if (choice === 'title') {
    location.href = 'index.html';
    await new Promise(() => {});
  }
  starting = await modal('새로하기', [
    el('p', {}, '칸토 1부터 다시 시작한다. 지금의 칸토 진행은 사라진다.'),
    el('p', { class: 'note' }, '레벨, 엔케팔린, 상점에서 산 해금은 남는다.'),
  ], [{ label: '새로 시작', value: true, data: 'confirm-new' }, { label: '취소', value: false }], { background: data.assets.bg_title });
  if (starting) newStory(meta);
}

if (starting) {
  await modal('술집 “림보”', [
    el('p', {}, '메피스토펠레스호가 뒷골목의 무허가 술집 “림보” 앞에 멈춘다.'),
    el('p', {}, '황금주의 향을 맡은 수감자들이 하나둘 취해버렸다. 저마다 “술 대결에서 나를 이기면 조각을 넘기겠다”며 잔을 내민다.'),
    el('p', {}, '(째깍, 째깍)'),
  ], [{ label: '들어간다', value: true }], { background: data.assets.bg_title });
  save();
}

for (;;) {
  loadOpponent();
  scene.setBackground('bg_bar');
  scene.setOpponent(cfg.id);
  renderStatus();
  await menu(cfg.name);
  await scene.intro?.(meta.story.round === 1);
  view.clearLog();
  await finishRound(await playRound());
}
