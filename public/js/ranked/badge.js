// rank_<n> 배지 위에 등급 글자를 겹친다 (DESIGN 6.5).
import { el } from '../ui/dom.js';

export function rankBadge(data, tier) {
  return el('div', { class: 'badge' }, el('img', { src: data.assets[tier.asset], alt: '' }), el('b', {}, tier.short));
}
