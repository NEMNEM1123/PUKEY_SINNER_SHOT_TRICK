// 설정창: 소리, 음량, 화면 효과, 대사 속도. 이 기기의 localStorage 에만 저장한다.
// 다른 창(#overlay)이 떠 있어도 부딪히지 않게 자기 레이어를 따로 쓴다.
import { el } from './dom.js';
import { play, soundOn, setSound, volume, setVolume } from './sfx.js';
import { musicOn, setMusic, musicVolume, setMusicVolume } from './music.js';

const FX = 'psst_fx';
const TEXT = 'psst_text';

/** 대사 한 글자가 나오는 간격(ms). 0 이면 한 번에 보여준다. */
const SPEEDS = { slow: 50, normal: 25, fast: 10, instant: 0 };
export const textDelay = () => SPEEDS[localStorage.getItem(TEXT)] ?? SPEEDS.normal;

const fxOn = () => localStorage.getItem(FX) !== 'off';
const applyFx = () => document.body.classList.toggle('fx-off', !fxOn());

let layer = null;
let hotkey = false;

/** Esc 로 설정창을 연다. 열려 있을 때 닫는 일은 창 자신이 맡는다. 대결 화면에서 한 번만 건다. */
export function installSettingsHotkey() {
  if (hotkey) return;
  hotkey = true;
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.repeat || layer) return;
    event.preventDefault();
    openSettings();
  });
}

export function openSettings() {
  if (layer) return Promise.resolve();
  return new Promise((resolve) => {
    const row = (label, control) => el('label', { class: 'setting' }, el('span', {}, label), control);
    const toggle = (name, isOn, set) => {
      const button = el('button', { type: 'button', class: 'btn', 'data-setting': name });
      const label = () => {
        button.textContent = isOn() ? '켜짐' : '꺼짐';
        button.setAttribute('aria-pressed', String(isOn()));
      };
      button.addEventListener('click', () => {
        set(!isOn());
        label();
      });
      label();
      return button;
    };

    const slider = el('input', { type: 'range', min: 0, max: 100, step: 5, 'data-setting': 'volume' });
    slider.value = Math.round(volume() * 100);
    const percent = el('b', {}, `${slider.value}%`);
    slider.addEventListener('input', () => {
      setVolume(slider.value / 100);
      percent.textContent = `${slider.value}%`;
    });
    slider.addEventListener('change', () => play('glass'));

    const musicSlider = el('input', { type: 'range', min: 0, max: 100, step: 5, 'data-setting': 'music-volume' });
    musicSlider.value = Math.round(musicVolume() * 100);
    const musicPercent = el('b', {}, `${musicSlider.value}%`);
    musicSlider.addEventListener('input', () => {
      setMusicVolume(musicSlider.value / 100);
      musicPercent.textContent = `${musicSlider.value}%`;
    });

    const speed = el('select', { 'data-setting': 'text' },
      [['slow', '느리게'], ['normal', '보통'], ['fast', '빠르게'], ['instant', '한 번에']]
        .map(([value, label]) => el('option', { value }, label)));
    speed.value = SPEEDS[localStorage.getItem(TEXT)] === undefined ? 'normal' : localStorage.getItem(TEXT);
    speed.addEventListener('change', () => localStorage.setItem(TEXT, speed.value));

    const close = () => {
      layer.remove();
      layer = null;
      document.removeEventListener('keydown', onKey);
      resolve();
    };
    const onKey = (event) => { if (event.key === 'Escape') close(); };

    layer = el('div', { class: 'settings-layer', role: 'dialog', 'aria-label': '설정' },
      el('div', { class: 'panel modal' },
        el('h2', {}, '설정'),
        el('div', { class: 'modal-body' },
          row('소리', toggle('sound', soundOn, setSound)),
          row('음량', el('span', { class: 'volume' }, slider, percent)),
          row('배경음악', toggle('music', musicOn, setMusic)),
          row('음악 음량', el('span', { class: 'volume' }, musicSlider, musicPercent)),
          row('화면 효과', toggle('fx', fxOn, (on) => {
            localStorage.setItem(FX, on ? 'on' : 'off');
            applyFx();
          })),
          row('대사 속도', speed),
        ),
        el('div', { class: 'modal-buttons' },
          el('button', { type: 'button', class: 'btn', 'data-setting': 'close', onclick: close }, '닫기'))));
    document.addEventListener('keydown', onKey);
    document.body.append(layer);
    play('open');
  });
}
