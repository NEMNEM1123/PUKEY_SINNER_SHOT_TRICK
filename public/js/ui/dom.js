import { play } from './sfx.js';
import './feedback.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

/** 버튼 목록을 띄우고 고른 값을 돌려준다. */
export function modal(title, body, choices, { background, dim } = {}) {
  const root = $('#overlay');
  return new Promise((resolve) => {
    const close = (value) => {
      root.hidden = true;
      root.replaceChildren();
      resolve(value);
    };
    const box = el('div', { class: 'panel modal' },
      title && el('h2', {}, title),
      el('div', { class: 'modal-body' }, ...[body].flat()),
      el('div', { class: 'modal-buttons' },
        choices.map((c) => el('button', { type: 'button', class: 'btn', disabled: c.disabled, 'data-choice': c.data, onclick: () => close(c.value) }, c.label))),
    );
    root.style.backgroundImage = background ? `linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.7)), url("${background}")` : '';
    root.classList.toggle('solid', !!background);
    root.classList.toggle('dim', !!dim);
    root.replaceChildren(box);
    root.hidden = false;
    play('open');
  });
}
