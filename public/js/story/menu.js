// 휴식 메뉴, 상점, 쪽지함, 상태 (DESIGN 3.7).
import { el, modal } from '../ui/dom.js';
import { play } from '../ui/sfx.js';
import * as anim from '../ui/anim.js';
import { openSettings } from '../ui/settings.js';
import { buy, cursedOffer } from './shop.js';
import { springsLeft, springTotal, handMaxFor, xpToNext, playerSetup, difficultyOf, MAX_LEVEL } from './progress.js';

export function createMenu({ data, meta, save, say }) {
  const icon = (id, cls = 'icon') => el('img', { class: cls, src: data.assets[id], alt: '' });
  const room = () => ({ background: data.assets[meta.story.lost ? 'bg_bus' : 'bg_bar'] });
  const wallet = () => el('p', { class: 'wallet' }, icon('enkephalin'), ` ${meta.enkephalin}`);

  async function shop() {
    meta.shop.hasNew = false;
    save();
    let message = '';
    let before = meta.enkephalin;
    for (;;) {
      const cursed = cursedOffer(meta, data.shop);
      const slots = meta.shop.shelf.map((s) => ({ ...s, isNew: s.addedAt === meta.shop.stockCount }));
      if (cursed) slots.push({ id: cursed, isNew: false });
      let chosen = null;
      const goods = el('div', { class: 'shelf' }, slots.map(({ id, isNew }) => {
        const item = data.shop.items[id];
        return el('button', {
          type: 'button', class: `goods ${item.kind}`, 'data-item': id,
          style: item.color ? `border-color:var(${item.color})` : null,
          disabled: meta.enkephalin < item.price,
          onclick: async (e) => {
            if (chosen) return;
            chosen = id;
            play('glass');
            await anim.fly(e.currentTarget, document.querySelector('.wallet'));
            document.querySelector('[data-choice="bought"]').click();
          },
        },
        isNew && el('em', {}, 'NEW'),
        el('span', { class: 'goods-icon' }, icon(item.icon, 'goods-img'), item.tier && el('i', {}, item.tier)),
        el('b', {}, item.name),
        el('small', {}, item.desc),
        el('strong', {}, item.price ? `${item.price}` : '무료'));
      }));
      for (let i = slots.length; i < data.shop.shelfMax; i++) goods.append(el('div', { class: 'goods empty' }, '빈 칸'));
      const purse = wallet();
      const closed = modal('상점', [
        purse,
        goods,
        !slots.length && el('p', {}, '진열대가 비어 있다. 이기면 새 잔향이 입고된다.'),
        message && el('p', {}, message),
      ], [
        { label: '구매', value: 'bought', data: 'bought' },
        { label: '돌아간다', value: null },
      ], { background: data.assets.bg_shop });
      if (before !== meta.enkephalin) {
        const amount = el('span');
        purse.replaceChildren(icon('enkephalin'), amount);
        anim.countUp(amount, before, meta.enkephalin, (n) => ` ${n}`);
        before = meta.enkephalin;
      }
      await closed;
      if (!chosen) return;
      const result = buy(meta, data.shop, chosen);
      play(result.ok ? 'buy' : 'error');
      if (result.ok) anim.banner(data.shop.items[chosen].name);
      message = !result.ok ? result.reason : result.note ? `${result.note.title}을(를) 얻었다.` : `${data.shop.items[chosen].name}을(를) 삼켰다.`;
      save();
    }
  }

  function notes() {
    const list = data.shop.notes.filter((n) => meta.notes.includes(n.id));
    return modal('쪽지함', list.length
      ? list.map((n) => el('p', {}, icon('memo'), ` ${n.title} — ${n.text}`))
      : el('p', {}, '아직 모은 쪽지가 없다.'), [{ label: '돌아간다', value: true }], room());
  }

  function status() {
    const setup = playerSetup(meta, data);
    const levels = Object.entries(setup.player.cardMaxLevel)
      .map(([id, lv]) => `${data.cards[id].name} ${lv >= 4 ? 'MAX' : `Lv.${lv}`}`);
    return modal('상태', [
      `레벨 ${meta.level}${meta.level < MAX_LEVEL ? ` (경험치 ${meta.xp}/${xpToNext(meta.level)})` : ' (최대)'}`,
      `최대 취기 ${setup.player.maxIntox}`,
      `손패 한도 ${handMaxFor(meta)}장`,
      `태엽 ${springsLeft(meta, data)}/${springTotal(meta, data)}`,
      `난이도 ${difficultyOf(meta, data).name} (${difficultyOf(meta, data).label})`,
      `황금가지 조각 ${meta.story.fragments}/6`,
      `카드 해금: ${levels.join(' · ')}`,
    ].map((t) => el('p', {}, t)), [{ label: '돌아간다', value: true }], room());
  }

  /** '대결한다'를 고르면 끝난다. */
  return async function rest(opponentName) {
    for (;;) {
      const lost = meta.story.lost;
      const choice = await modal(lost ? '메피스토펠레스호에서 깨어남' : '술집 “림보”', [
        wallet(),
        el('p', {}, `칸토 ${meta.story.canto} · ${opponentName} · 라운드 ${meta.story.round}/3`),
      ], [
        { label: meta.shop.hasNew ? '상점 (새 상품)' : '상점', value: 'shop', data: 'shop' },
        { label: '쪽지함', value: 'notes' },
        { label: '상태', value: 'status' },
        { label: meta.story.talked ? '한 잔, 한 대화 (완료)' : '한 잔, 한 대화', value: 'talk', disabled: meta.story.talked },
        { label: '대결한다', value: 'fight', data: 'fight' },
        { label: '설정', value: 'settings', data: 'settings' },
        { label: '타이틀로', value: 'title' },
      ], room());
      if (choice === 'fight') return;
      if (choice === 'title') {
        location.href = 'index.html';
        await new Promise(() => {});
      }
      if (choice === 'shop') await shop();
      if (choice === 'settings') await openSettings();
      if (choice === 'notes') await notes();
      if (choice === 'status') await status();
      if (choice === 'talk') {
        meta.story.talked = true;
        save();
        await modal(opponentName, [
          el('p', {}, say('idle')),
          el('p', {}, '(째깍, 째깍)'),
          el('p', { class: 'note' }, '다음 대결 시작 때 양쪽 취기 +1'),
        ], [{ label: '잔을 내려놓는다', value: true }], room());
      }
    }
  };
}
