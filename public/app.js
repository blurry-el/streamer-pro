import { comments } from './comments.js';
import { settings } from './settings.js';
import { pads } from './pads.js';
import { api, connect, duration, h, icon, PLATFORM, round, rupiah } from './ui.js';

const root = document.querySelector('#app');

/** Keadaan bersama untuk semua halaman. Halaman yang sedang terbuka menerima perubahan lewat update(). */
export const app = {
  state: null,
  online: true,
  view: null,
  socket: null,
  send: (message) => app.socket?.send(message),
  async act(path, body) {
    app.set(await api(path, body));
  },
  set(state) {
    app.state = state;
    app.view?.update?.();
  },
};

const HOME = { off: 'Belum diatur', waiting: 'Menunggu live', live: 'Tersambung', error: 'Bermasalah' };

function home() {
  const clock = h('span', { class: 'clock' });
  const total = h('span');
  const toggle = h('button', { type: 'button' });
  const problem = h('p', { class: 'note bad', role: 'status' });
  const list = h('ul', { class: 'list' });
  const dot = h('span', { class: 'dot' });
  toggle.onclick = async () => {
    if (app.state.session && !confirm('Selesaikan sesi live ini? Laporannya akan disimpan.')) return;
    toggle.disabled = true;
    problem.textContent = '';
    try {
      await app.act('session', { on: !app.state.session });
    } catch (error) {
      problem.textContent = error.message;
    }
    toggle.disabled = false;
  };
  const tick = () => (clock.textContent = app.state.session ? duration(Date.now() - app.state.session.started) : 'Belum live');
  const timer = setInterval(tick, 1000);
  const tile = (kind, name, title, text, href) => h('button', { type: 'button', class: `tile ${kind}`, onclick: () => (location.hash = href) }, icon(name), h('span', {}, h('b', {}, title), text));
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'top' }, h('img', { src: 'img/ikon.svg', alt: '', width: 48 }), h('h1', {}, 'Streamer Pro'), round(icon('exit'), 'Keluar', logout)),
    h('section', { class: 'onair', 'aria-label': 'Sesi live' }, h('div', { class: 'grow' }, h('p', {}, dot, clock), total), toggle),
    problem,
    h('div', { class: 'tiles' },
      tile('a', 'chat', 'Komentar', 'Untuk layar kedua. YouTube, TikTok, dan donasi jadi satu.', '#/komentar'),
      tile('b', 'sound', 'Sound', 'Untuk HP. Ketuk tombol, suaranya keluar di siaran.', '#/sound'),
      tile('', 'settings', 'Pengaturan', 'Akun, donasi, overlay, sound, dan laporan.', '#/pengaturan')),
    h('section', { class: 'card' }, h('h2', {}, 'Sambungan'), list)));
  return {
    update() {
      const { session, status, settings: s, overlays } = app.state;
      tick();
      dot.classList.toggle('on', !!session);
      total.textContent = session ? `Donasi di sesi ini: ${rupiah(app.state.total)}` : 'Sesi dimulai otomatis saat OBS dengan overlay mulai streaming.';
      toggle.textContent = session ? 'Selesaikan sesi' : 'Mulai sesi';
      toggle.classList.toggle('stop', !!session);
      const row = (name, text, kind) => h('li', {}, h('span', {}, name), h('span', { class: kind }, text));
      list.replaceChildren(
        ...['youtube', 'tiktok'].map((name) => {
          const { state, message } = status[name];
          const ready = s[name].input && s[name].hasKey;
          return row(PLATFORM[name], message || (state === 'off' && ready ? 'Siap, menunggu sesi dimulai' : HOME[state]), state === 'error' ? 'bad' : ready ? 'good' : 'muted');
        }),
        ...Object.entries(s.platforms).map(([name, p]) => row(PLATFORM[name], p.last && !p.last.ok ? 'Token tidak cocok' : p.last ? 'Tersambung' : p.ready ? 'Belum pernah menerima pesan' : 'Belum diatur', p.last && !p.last.ok ? 'bad' : p.last ? 'good' : 'muted')),
        row('Overlay OBS', overlays ? 'Tersambung' : 'Belum terbuka', overlays ? 'good' : 'muted'));
    },
    close: () => clearInterval(timer),
  };
}

async function logout() {
  await api('logout', {}).catch(() => {});
  location.hash = '';
  location.reload();
}

function login(setup) {
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const button = h('button', { class: 'primary' }, 'Masuk');
  const info = h('p', { class: 'note bad', role: 'alert' });
  const form = h('form', {}, h('label', {}, 'Password', password), button, info);
  form.onsubmit = async (event) => {
    event.preventDefault();
    button.disabled = true;
    info.textContent = '';
    try {
      await api('login', { password: password.value });
      start();
    } catch (error) {
      info.textContent = error.message;
      button.disabled = false;
    }
  };
  root.replaceChildren(h('div', { class: 'login' }, h('img', { src: 'img/maskot-1.svg', alt: '' }), h('h1', {}, 'Streamer Pro'),
    setup ? form : h('p', {}, 'Password belum diatur. Tambahkan secret ', h('b', {}, 'ADMIN_PASSWORD'), ' di Cloudflare, minimal 10 karakter, lalu muat ulang halaman ini.')));
  password.focus();
}

const ROUTES = { komentar: comments, sound: pads, pengaturan: settings };
function route() {
  if (!app.state) return;
  const [, name, sub] = location.hash.split('/');
  app.view?.close?.();
  app.view = null;
  app.view = (ROUTES[name] ?? home)(app, root, sub);
  app.view.update?.();
  scrollTo(0, 0);
}
addEventListener('hashchange', route);

async function start() {
  try {
    const { setup, login: loggedIn } = await api('status');
    if (!loggedIn) return login(setup);
    app.state = await api('state');
  } catch (error) {
    root.replaceChildren(h('div', { class: 'login' }, h('p', { class: 'bad', role: 'alert' }, error.message), h('button', { type: 'button', onclick: start }, 'Coba lagi')));
    return;
  }
  app.socket?.close();
  app.socket = connect({
    onDenied: () => location.reload(),
    onChange(online) {
      if (app.online === online) return;
      app.online = online;
      app.view?.update?.();
    },
    onMessage(m) {
      if (m.type === 'state') return app.set(m.state);
      if (m.type === 'status') app.state.status = m.status;
      if (m.type === 'overlays') app.state.overlays = m.count;
      if (m.type === 'pinned') app.state.pinned = m.pinned;
      if (m.type === 'chat' || m.type === 'donation') {
        app.state.recent.push(m.message);
        app.state.recent.splice(0, app.state.recent.length - 200);
        app.view?.message?.(m.message);
        return;
      }
      if (m.type === 'ended') return app.view?.ended?.(m.play);
      app.view?.update?.();
    },
  });
  route();
}
start();
