import { duration, h, icon, PLATFORM, round, rupiah } from './ui.js';

const DONATIONS = ['trakteer', 'saweria', 'sociabuzz'];
const group = (src) => (DONATIONS.includes(src) ? 'donation' : src);

/** Menjaga layar tetap menyala selama halaman terbuka, kalau browser mendukung. */
export function keepAwake() {
  let lock;
  let active = true;
  const request = async () => {
    try {
      if (active && !document.hidden) lock = await navigator.wakeLock?.request('screen');
    } catch {
      // Baterai lemah atau tidak didukung. Layarnya boleh mati.
    }
  };
  document.addEventListener('visibilitychange', request);
  request();
  return () => {
    active = false;
    document.removeEventListener('visibilitychange', request);
    lock?.release();
  };
}

export function comments(app, root) {
  let filter = '';
  let paused = false;
  let waiting = [];
  const shown = new Set();
  const clock = h('span', { class: 'clock' });
  const viewers = { youtube: h('span', { class: 'muted' }), tiktok: h('span', { class: 'muted' }) };
  const begin = h('button', { type: 'button', class: 'primary', onclick: () => app.act('session', { on: true }).catch((error) => alert(error.message)) }, 'Mulai sesi');
  const warning = h('div', { class: 'warn', role: 'status' });
  const empty = h('p', { class: 'empty' });
  const chat = h('div', { class: 'chat' }, empty);
  const amount = h('b');
  const goal = h('div');
  const box = h('div', { class: 'total' }, h('img', { src: 'img/maskot-1.svg', alt: '' }), h('h2', {}, 'Donasi di sesi ini'), amount, goal, h('img', { src: 'img/maskot-2.svg', alt: '' }));

  const filters = [
    ['', icon('chat'), 'Semua komentar'],
    ['youtube', h('img', { src: 'img/youtube.svg', alt: '' }), 'Hanya YouTube'],
    ['tiktok', h('img', { src: 'img/tiktok.svg', alt: '' }), 'Hanya TikTok'],
    ['donation', icon('gift'), 'Hanya donasi'],
  ].map(([key, content, label]) => {
    const button = round(content, label, () => {
      filter = key;
      for (const other of filters) other.setAttribute('aria-pressed', other === button);
      for (const el of chat.querySelectorAll('.msg')) el.hidden = !!filter && el.dataset.group !== filter;
    }, { 'aria-pressed': String(key === '') });
    return button;
  });
  const pause = round(icon('pause'), 'Jeda', () => {
    paused = !paused;
    pause.replaceChildren(icon(paused ? 'play' : 'pause'));
    pause.title = paused ? 'Lanjutkan' : 'Jeda';
    pause.setAttribute('aria-label', pause.title);
    if (!paused) waiting.splice(0).forEach((m) => draw(m));
  });

  function draw(m, animate = true) {
    if (shown.has(m.id)) return;
    shown.add(m.id);
    empty.hidden = true;
    const button = h('button', {
      type: 'button', class: `msg ${m.src}${animate ? ' new' : ''}`, 'data-id': m.id, 'data-group': group(m.src), title: 'Tampilkan di siaran', 'aria-pressed': String(app.state.pinned?.id === m.id),
      onclick: () => app.send({ type: 'pin', id: app.state.pinned?.id === m.id ? null : m.id }),
    },
    h('small', {}, m.name, h('em', {}, PLATFORM[m.src]), m.badge && h('em', {}, m.badge), m.test && h('em', {}, 'Percobaan'), (m.amount || m.gift) && h('strong', {}, m.amount ? rupiah(m.amount) : m.gift)),
    m.text && h('span', {}, m.text));
    button.hidden = !!filter && button.dataset.group !== filter;
    chat.prepend(button);
    while (chat.childElementCount > 301) {
      const last = chat.querySelector('.msg:last-of-type');
      shown.delete(last.dataset.id);
      last.remove();
    }
  }

  const tick = () => {
    const { session } = app.state;
    clock.hidden = !session;
    begin.hidden = !!session;
    if (session) clock.textContent = `Live ${duration(Date.now() - session.started)}`;
  };
  const timer = setInterval(tick, 1000);
  const release = keepAwake();

  root.replaceChildren(h('div', { class: 'full' },
    h('div', { class: 'bar' }, round(icon('back'), 'Kembali', () => (location.hash = '')), clock, begin, viewers.youtube, viewers.tiktok, h('div', { class: 'filters' }, filters, pause)),
    warning,
    h('div', { class: 'split' }, chat, h('aside', { class: 'side' }, box))));
  app.state.recent.forEach((m) => draw(m, false));

  return {
    update() {
      const { status, settings, session, total, pinned } = app.state;
      tick();
      const problems = app.online ? [] : ['Sambungan terputus. Mencoba lagi…'];
      for (const name of ['youtube', 'tiktok']) {
        const { state, message, viewers: count } = status[name];
        viewers[name].textContent = state === 'live' ? `${PLATFORM[name]} ${count.toLocaleString('id-ID')} penonton` : `${PLATFORM[name]} belum live`;
        if (message) problems.push(message);
        else if (!settings[name].input || !settings[name].hasKey) problems.push(`${PLATFORM[name]} belum diatur.`);
      }
      warning.textContent = problems.join(' ');
      warning.hidden = !problems.length;
      empty.textContent = session ? 'Belum ada komentar. Komentar baru muncul di sini.' : 'Komentar mulai dibaca setelah sesi dimulai.';
      amount.textContent = rupiah(total);
      const g = app.state.goal;
      goal.replaceChildren(...(g ? [`${g.title || 'Target'}: ${rupiah(g.now)} dari ${rupiah(g.amount)}`, h('div', { class: 'meter' }, h('i', { style: `width:${Math.min(100, (g.now / g.amount) * 100)}%` }))] : []));
      for (const el of chat.querySelectorAll('.msg')) el.setAttribute('aria-pressed', el.dataset.id === pinned?.id);
      // Setelah sambungan putus, komentar yang terlewat ada di state terbaru
      for (const m of app.state.recent) this.message(m);
    },
    message(m) {
      if (shown.has(m.id)) return;
      if (paused) {
        if (!waiting.some((w) => w.id === m.id)) waiting.push(m);
        waiting = waiting.slice(-300);
        return;
      }
      draw(m);
      if (m.amount) {
        box.classList.remove('hop');
        void box.offsetWidth;
        box.classList.add('hop');
      }
    },
    close() {
      clearInterval(timer);
      release();
    },
  };
}
