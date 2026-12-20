import { $, el } from '../ui/dom.js';
import { loadJson } from '../ui/data.js';
import { api } from '../account.js';
import { rankBadge } from './badge.js';

try {
  const [{ season, endsAt, list }, assets] = await Promise.all([api('ranking'), loadJson('data/assets.json')]);
  $('#season').textContent = `시즌 ${season} · ${new Date(endsAt).toLocaleDateString('ko-KR')} 종료${list.length ? '' : ' · 아직 기록이 없습니다.'}`;
  $('#rows').replaceChildren(...list.map((row) => el('tr', {},
    el('td', {}, row.rank),
    el('td', {}, rankBadge({ assets }, row.tier)),
    el('td', {}, row.nickname),
    el('td', {}, row.points),
    el('td', {}, `${row.wins}승 ${row.losses}패`),
  )));
} catch (e) {
  $('#season').textContent = e.message;
}
