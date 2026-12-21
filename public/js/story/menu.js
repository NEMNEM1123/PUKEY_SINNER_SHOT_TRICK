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
    const diff = difficultyOf(meta, data);
    const need = xpToNext(meta.level);
    const maxed = meta.level >= MAX_LEVEL;
    const total = springTotal(meta, data);
    const left = springsLeft(meta, data);
    const hero = el('div', { class: 'status-hero' },
      el('div', { class: 'g-level' }, `Lv.${meta.level}`),
      el('div', { class: 'meta' },
        el('span', { class: 'badge-diff' }, `${diff.name} · ${diff.label}`),
        el('div', { class: 'xpbar' }, el('div', { style: `width:${maxed ? 100 : (meta.xp / need) * 100}%` })),
        el('div', { class: 'g-xp' }, maxed ? '최대 레벨' : `경험치 ${meta.xp} / ${need}`)));
    const pips = (n, on, src) => el('div', { class: 'pips' },
      Array.from({ length: n }, (_, i) => el('span', { class: `pip${i < on ? '' : ' off'}` }, el('img', { src, alt: '' }))));
    const card = (title, ...body) => el('div', { class: 'stat-card' }, el('h3', {}, title), ...body);
    const grid = el('div', { class: 'status-grid' },
      card('최대 취기', el('div', { class: 'big' }, String(setup.player.maxIntox))),
      card('손패 한도', el('div', { class: 'hand-slots' },
        Array.from({ length: Math.max(handMaxFor(meta), 3) }, () => el('i')))),
      card(`태엽 ${left}/${total}`, total
        ? pips(total, left, data.assets.clock_spring)
        : el('div', { class: 'note' }, 'Lv.3부터')),
      card(`황금가지 조각 ${meta.story.fragments}/6`, pips(6, meta.story.fragments, data.assets.golden_bough)),
      card('엔케팔린', el('div', { class: 'with-icon' }, icon('enkephalin'), el('span', { class: 'big' }, String(meta.enkephalin)))));
    const tiles = (list) => el('div', { class: 'tiles' }, list);
    const cardTile = (id) => {
      const lv = setup.player.cardMaxLevel[id];
      if (!lv) {
        return el('div', { class: 'tile card-locked' },
          el('img', { class: 'back', src: data.assets.ui_card_back, alt: '' }), el('b', {}, '???'));
      }
      return el('div', { class: 'tile' },
        el('img', { src: data.assets[`card_${id}`], alt: '' }),
        el('span', { class: `lv${lv >= 4 ? ' max' : ''}` }, lv >= 4 ? 'MAX' : `Lv.${lv}`),
        el('b', {}, data.cards[id].name));
    };
    // 도감: 모은 카드는 그림으로, 아직 못 모은 카드는 뒷면으로 보여준다.
    const allCards = Object.keys(data.cards).filter((id) => !data.cards[id].ranked && !data.cards[id].special);
    const sins = Object.keys(data.drinks).filter((id) => data.drinks[id].sin);
    const sinTile = (id) => {
      const have = meta.shop.bought.includes(`${id}_1`);
      return el('div', { class: `tile sin${have ? '' : ' locked'}` },
        el('img', { src: data.assets[`bottle_${id}`], alt: '' }),
        el('b', {}, have ? data.drinks[id].name : '???'),
        have && el('small', {}, data.cards[data.drinks[id].card]?.name ?? ''));
    };
    return modal('상태', [
      hero,
      grid,
      el('h3', { class: 'status-title' }, '카드'),
      tiles(allCards.map(cardTile)),
      el('h3', { class: 'status-title' }, '잔향 (죄악의 술)'),
      tiles(sins.map(sinTile)),
    ], [{ label: '돌아간다', value: true }], room());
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
