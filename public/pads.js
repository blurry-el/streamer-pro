import { keepAwake } from './comments.js';
import { h, icon, round } from './ui.js';

const saved = () => {
  try {
    return Number(localStorage.getItem('volume') ?? 70);
  } catch {
    return 70;
  }
};

export function pads(app, root) {
  let volume = saved();
  let active = null;
  let play = 0;
  let audio = null;
  const info = h('span', { role: 'status' });
  const empty = h('div', { class: 'row' }, h('span', {}, 'Belum ada sound.'), h('button', { type: 'button', style: 'color:var(--ink)', onclick: () => (location.hash = '#/pengaturan/sound') }, 'Tambah sound'));
  const grid = h('div', { class: 'grid' });
  const output = h('output', {}, String(volume));
  const slider = h('input', {
    type: 'range', min: 0, max: 100, value: volume, 'aria-label': 'Volume',
    oninput() {
      volume = Number(slider.value);
      output.textContent = volume;
      try {
        localStorage.setItem('volume', volume);
      } catch {
        // Mode privat. Volumenya hanya berlaku di sesi ini.
      }
      if (audio) audio.volume = volume / 100;
      app.send({ type: 'volume', volume: volume / 100 });
    },
  });
  const release = keepAwake();

  function silence() {
    if (audio) {
      audio.onended = null;
      audio.pause();
      audio = null;
    }
    app.send({ type: 'stop' });
  }

  function press(slot) {
    const again = active === slot;
    silence();
    active = again ? null : slot;
    if (!again) {
      const id = ++play;
      if (app.state.overlays) app.send({ type: 'play', slot, volume: volume / 100, play: id });
      else {
        audio = new Audio(app.state.sounds[slot].url);
        audio.volume = volume / 100;
        audio.onended = () => view.ended(id);
        audio.play().catch(() => view.ended(id));
      }
    }
    view.update();
  }

  root.replaceChildren(h('div', { class: 'full pads' }, h('div', { class: 'inner' },
    h('div', { class: 'head' }, round(icon('back'), 'Kembali', () => (location.hash = '')), info), empty, grid,
    h('div', { class: 'volume' }, h('span', { 'aria-hidden': 'true' }, 'Volume'), slider, output))));

  const view = {
    update() {
      const sounds = app.state.sounds.slice(0, 8);
      info.textContent = !app.online ? 'Sambungan terputus. Mencoba lagi…' : app.state.overlays ? 'OBS terhubung' : 'OBS belum terhubung. Suara keluar di sini.';
      empty.hidden = sounds.some(Boolean);
      grid.replaceChildren(...sounds.map((sound, slot) => h('button', {
        type: 'button', class: `pad${sound ? ' filled' : ''}`, style: sound && `background:${sound.color}`, disabled: !sound, 'aria-pressed': String(active === slot), onclick: () => press(slot),
      }, h('span', {}, String(slot + 1)), h('span', {}, h('b', {}, sound?.title ?? 'Kosong'), active === slot ? 'Ketuk untuk berhenti' : '\u00a0'))));
    },
    ended(id) {
      if (id !== play || active === null) return;
      active = null;
      view.update();
    },
    close() {
      if (active !== null) silence();
      release();
    },
  };
  return view;
}
