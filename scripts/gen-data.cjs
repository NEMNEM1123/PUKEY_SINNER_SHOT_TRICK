// data/shop.json, data/rules.json 을 만든다: node scripts/gen-data.cjs
const fs = require('fs');
const sins = [['wrath','분노'],['lust','색욕'],['sloth','나태'],['gluttony','탐식'],['gloom','우울'],['pride','오만'],['envy','질투']];
const drinks = JSON.parse(fs.readFileSync('public/data/drinks.json'));
const cards = JSON.parse(fs.readFileSync('public/data/cards.json'));
const roman = ['Ⅰ','Ⅱ','Ⅲ','Ⅳ','Ⅴ'];
const items = {};
for (const [id, ko] of sins) {
  const d = drinks[id], card = cards[d.card];
  for (let t = 1; t <= 5; t++) {
    items[`${id}_${t}`] = {
      name: `${ko}의 잔향 ${roman[t-1]}`, price: 50, icon: `sin_${id}`, tier: roman[t-1], kind: 'sin', sin: id, step: t,
      desc: t === 1 ? `${d.name}을(를) 술 후보에 추가. 마시면 ‘${card.name}’ 카드` : t < 5 ? `‘${card.name}’ ${t === 4 ? 'MAX' : 'Lv.' + t} 해금` : `다음 라운드 한정, ${d.name} 등장률 증가`,
      ...(t > 1 ? { requires: `${id}_${t-1}` } : {}),
      ...(t === 1 && id === 'lust' ? { needsOverkill: 1 } : {}),
      ...(t === 1 && id === 'envy' ? { needsSins: 4 } : {}),
      ...(t === 5 ? { repeatable: true, oneRound: true } : {}),
    };
  }
}
['Lv.2','Lv.3','MAX'].forEach((lv, i) => items[`lost_${i+1}`] = { name: `길 잃은 잔향 ${roman[i]}`, price: 50, icon: 'sin_lost', tier: roman[i], kind: 'lost', desc: `확인·두 잔·쿨다운 ${lv} 해금`, ...(i ? { requires: `lost_${i}` } : {}) });
for (let i = 1; i <= 7; i++) items[`persona_${i}`] = { name: '인격 조각', price: 50, icon: 'persona_shard', kind: 'persona', desc: '최대 취기 +5 (영구)', minCanto: 2 };
const amp = [['start_card','시작 손패 앰플','다음 라운드 시작 손패 +1','--sin-gluttony'],['req_minus','집중 앰플','다음 라운드 카드 필요 취기 −3','--sin-gloom'],['reward_double','성과급 앰플','다음 라운드 승리 보상 2배','--gold'],['free_reroll','교환 앰플','다음 라운드 술 교체 무료 2회','--sin-envy']];
for (const [id, name, desc, color] of amp) items[`ampoule_${id}`] = { name, price: 50, icon: 'round_ampoule', kind: 'ampoule', desc, color, repeatable: true, oneRound: true };
[5,8,12].forEach((bonus, i) => items[`cursed_${i+1}`] = { name: `저주받은 태엽 ${roman[i]}`, price: 10, icon: 'cursed_spring', tier: roman[i], kind: 'cursed', bonus, desc: `최대 취기 +${bonus}, 매 턴 술 교체 1회 추가 무료`, ...(i ? { requires: `cursed_${i}` } : {}) });
items.virgil_memo = { name: '베르길리우스의 메모', price: 0, icon: 'memo', kind: 'memo', desc: '엔케팔린 50 + 쪽지 1장', repeatable: true };
const notes = Array.from({ length: 6 }, (_, i) => ({ id: `virgil_0${i+1}`, title: `베르길리우스의 메모 ${i+1}`, text: '(쪽지 내용 미정)' }));
fs.writeFileSync('public/data/shop.json', JSON.stringify({ shelfMax: 8, memoChance: 0.2, items, notes }, null, 1) + '\n');

const line = (name, desc, extra) => ({ name, desc, ...extra });
fs.writeFileSync('public/data/rules.json', JSON.stringify({
  common: ['double_rule', 'water_add', 'spirit_add', 'chaos'],
  swapCost: 20, tollCost: 10, drinksPerRule: 3,
  list: {
    double_rule: line('더블', '이번 턴 도수 2배, 이번 라운드 보상 2배'),
    water_add: line('해장수 추가', '병 하나가 해장수가 된다'),
    spirit_add: line('원액 추가', '병 하나가 원액이 된다'),
    chaos: line('카오스', '손패가 무작위로 바뀐다'),
    justice_charge: line('정의의 돌격', '상대가 먼저 잔을 고른다', { line: 0 }),
    chivalry: line('기사도', '양쪽 모두 카드를 1장만 쓸 수 있다', { line: 1 }),
    raise_stakes: line('판돈 올리기', '라운드 보상 2배, 술 교체 비용 2배', { line: 0 }),
    all_in: line('올인', '도수 5 이상의 술만 나온다', { line: 1 }),
    harpoon: line('작살', '손패 1장이 묶인다', { line: 0 }),
    white_whale: line('흰 고래', '세 잔 중 하나는 원액', { line: 1 }),
    family_honor: line('가문의 체면', '카드 필요 취기 +15', { line: 0 }),
    toll: line('세가의 셈법', '카드를 쓸 때마다 엔케팔린 10', { line: 1 }),
    siege: line('포위망', '잔 하나가 봉쇄된다 (단테만)', { line: 0 }),
    retreat: line('전술적 후퇴', '오티스 취기 −5 (라운드당 1회)', { line: 1 }),
    faust_knows: line('파우스트는 알고 있습니다', '파우스트가 잔 내용을 모두 안다', { line: 0 }),
    calculated_conclusion: line('계산된 결론', '오버킬로만 쓰러뜨릴 수 있다 (라운드 끝까지)', { line: 1 }),
  },
}, null, 2) + '\n');
