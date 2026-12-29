// Pembantu kecil bersama. Teks selalu dimasukkan sebagai teks, bukan HTML, karena nama dan pesan datang dari orang lain.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') || key === 'value' || key === 'checked') el[key] = value;
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== undefined && c !== null && c !== false));
  return el;
}

const ICONS = {
  back: 'M19 12H5M12 5l-7 7 7 7',
  chat: 'M4 5h16v11H11l-5 4v-4H4z',
  sound: 'M9 18V5l10-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 7 7 6 7 4.500S10 2.500 12 7c2-4.500 5-4 5-2.500S15 7 12 7',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 5l12 7-12 7z',
  exit: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
};
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
export const round = (content, label, onclick, props = {}) => h('button', { type: 'button', class: 'round', 'aria-label': label, title: label, onclick, ...props }, content);

export const rupiah = (n) => `Rp${Number(n || 0).toLocaleString('id-ID')}`;
export const digits = (text) => Number(String(text).replace(/\D/g, ''));
export const PLATFORM = { youtube: 'YouTube', tiktok: 'TikTok', trakteer: 'Trakteer', saweria: 'Saweria', sociabuzz: 'SociaBuzz' };
export const duration = (ms) => [ms / 36e5, (ms / 6e4) % 60, (ms / 1e3) % 60].map((n) => String(Math.floor(Math.max(0, n))).padStart(2, '0')).join(':');

export async function api(path, body, options = {}) {
  let response;
  try {
    response = await fetch(`/api/${path}`, body === undefined ? options : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Tidak bisa terhubung. Periksa internet, lalu coba lagi.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? `Gagal (HTTP ${response.status}).`), { status: response.status });
  return data;
}

/** WebSocket yang menyambung ulang sendiri. onDenied dipanggil kalau server menolak aksesnya. */
export function connect({ token, onMessage, onDenied, onChange }) {
  let socket;
  let tries = 0;
  let timer;
  let heartbeat;
  let closed = false;
  const open = () => {
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`, token ? ['streamer-pro', token] : ['streamer-pro']);
    socket.onopen = () => {
      heartbeat = setInterval(() => socket.readyState === 1 && socket.send('ping'), 25_000);
    };
    socket.onmessage = ({ data }) => {
      if (data === 'pong') return;
      tries = 0;
      onChange?.(true);
      onMessage(JSON.parse(data));
    };
    socket.onclose = ({ code }) => {
      clearInterval(heartbeat);
      if (closed) return;
      onChange?.(false);
      if (code === 4401) return onDenied?.();
      timer = setTimeout(open, Math.min(30_000, 1000 * 2 ** tries++));
    };
  };
  open();
  return {
    send: (message) => socket.readyState === 1 && socket.send(JSON.stringify(message)),
    close: () => {
      closed = true;
      clearTimeout(timer);
      clearInterval(heartbeat);
      socket.close();
    },
  };
}
