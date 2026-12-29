import { DurableObject } from 'cloudflare:workers';
import { PLATFORMS, readSecret } from './donations.js';
import { parseTikTok, TikTokReader } from './tiktok.js';
import { censor, clean, hmacHex, json, randomHex, safeEqual } from './util.js';
import { parseYouTube, YouTubeReader } from './youtube.js';

const MINUTE = 60_000;
const GRACE = 5 * MINUTE; // OBS putus kurang dari 5 menit dianggap sesi yang sama
const MAX_SESSION = 12 * 60 * MINUTE; // Pengaman kalau lupa menyelesaikan sesi
const DONATION_SLOT = 8; // Slot 0 sampai 7 untuk tombol, 8 untuk sound donasi
const MAX_SOUND = 3 * 1024 * 1024;
const PART = 1024 * 1024; // Satu baris SQLite tidak bisa memuat file 3 MB
const COLORS = ['#FF8A65', '#6EE7B0', '#7CC8FF', '#FFD166', '#C7A6FF', '#FF9FC0', '#8FE3E0', '#C9E265', '#6EE7B0'];
const DEFAULTS = {
  youtube: { input: '', key: '' },
  tiktok: { input: '', key: '' },
  secrets: { trakteer: '', saweria: '', sociabuzz: '' },
  goal: { title: '', amount: 0, mode: 'session', since: 0 },
  words: [],
  position: 'center',
  link: '',
};

export class Studio extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, started INTEGER NOT NULL, ended INTEGER,
        youtube_peak INTEGER NOT NULL DEFAULT 0, tiktok_peak INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS donations (id TEXT PRIMARY KEY, src TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL,
        amount INTEGER NOT NULL, at INTEGER NOT NULL, session INTEGER);
      CREATE INDEX IF NOT EXISTS donations_at ON donations (at);
      CREATE TABLE IF NOT EXISTS sounds (slot INTEGER PRIMARY KEY, title TEXT NOT NULL, type TEXT NOT NULL, token TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS sound_parts (token TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (token, part));
    `);
    for (const key of ['cookieKey', 'overlayToken', 'hookToken']) if (!this.get(key)) this.set(key, randomHex(24));
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.recent = []; // Komentar terakhir, supaya layar yang baru dibuka tidak kosong. Tidak pernah disimpan.
    this.pinned = null;
    this.comments = 0;
    this.status = { youtube: this.idle(), tiktok: this.idle() };
    this.logins = new Map();
    if (this.session()) this.startReaders();
  }

  // ---- Penyimpanan ----

  get(key) {
    const row = this.sql.exec('SELECT value FROM config WHERE key = ?', key).toArray()[0];
    return row ? JSON.parse(row.value) : structuredClone(DEFAULTS[key]);
  }

  set(key, value) {
    this.sql.exec('INSERT INTO config VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }

  session() {
    return this.sql.exec('SELECT id, started FROM sessions WHERE ended IS NULL ORDER BY id DESC LIMIT 1').toArray()[0] ?? null;
  }

  sum(where, ...args) {
    return this.sql.exec(`SELECT COALESCE(SUM(amount), 0) AS n FROM donations WHERE ${where}`, ...args).one().n;
  }

  sounds() {
    const rows = this.sql.exec('SELECT slot, title, token FROM sounds').toArray();
    return Array.from({ length: 9 }, (_, slot) => {
      const row = rows.find((r) => r.slot === slot);
      return row ? { title: row.title, url: `/sound/${row.token}`, color: COLORS[slot] } : null;
    });
  }

  idle() {
    return { state: 'off', viewers: 0, message: '' };
  }

  /** Bagian yang aman dilihat overlay, tanpa API key atau token apa pun. */
  publicState() {
    const session = this.session();
    const goal = this.get('goal');
    const total = session ? this.sum('session = ?', session.id) : 0;
    return {
      session,
      total,
      goal: goal.amount ? { title: goal.title, amount: goal.amount, now: goal.mode === 'session' ? total : this.sum('at >= ?', goal.since) } : null,
      sounds: this.sounds(),
      position: this.get('position'),
      link: this.get('link'),
      pinned: this.pinned,
    };
  }

  privateState() {
    const youtube = this.get('youtube');
    const tiktok = this.get('tiktok');
    const secrets = this.get('secrets');
    return {
      ...this.publicState(),
      overlays: this.ctx.getWebSockets('overlay').length,
      status: this.status,
      recent: this.recent,
      settings: {
        youtube: { input: youtube.input, hasKey: !!youtube.key },
        tiktok: { input: tiktok.input, hasKey: !!tiktok.key },
        platforms: Object.fromEntries(Object.keys(PLATFORMS).map((p) => [p, { ready: !!secrets[p], hook: `/hook/${p}/${this.get('hookToken')}`, last: this.get(`last:${p}`) ?? null }])),
        goal: this.get('goal'),
        words: this.get('words'),
        overlay: `/overlay#${this.get('overlayToken')}`,
      },
    };
  }

  // ---- Siaran ke semua layar ----

  send(role, message) {
    const data = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets(role)) {
      try {
        socket.send(data);
      } catch {
        // Layar itu sedang menutup. Ia akan mengambil keadaan terbaru saat tersambung lagi.
      }
    }
  }

  refresh() {
    this.send('panel', { type: 'state', state: this.privateState() });
    this.send('overlay', { type: 'state', state: this.publicState() });
  }

  // ---- Sesi live dan pembaca komentar ----

  startSession() {
    if (this.session()) return;
    const last = this.sql.exec('SELECT id, ended FROM sessions ORDER BY id DESC LIMIT 1').toArray()[0];
    if (last && Date.now() - last.ended < GRACE) this.sql.exec('UPDATE sessions SET ended = NULL WHERE id = ?', last.id);
    else {
      this.sql.exec('INSERT INTO sessions (started) VALUES (?)', Date.now());
      this.recent = [];
    }
    this.startReaders();
    this.refresh();
  }

  stopSession() {
    if (!this.session()) return;
    this.saveCounts();
    this.sql.exec('UPDATE sessions SET ended = ? WHERE ended IS NULL', Date.now());
    this.stopReaders();
    this.pinned = null;
    this.refresh();
  }

  startReaders() {
    this.stopReaders();
    const youtube = this.get('youtube');
    const tiktok = this.get('tiktok');
    const reader = (name) => ({
      onChat: (message) => this.addChat(message),
      onStatus: (status) => {
        if (JSON.stringify(status) === JSON.stringify(this.status[name])) return;
        this.status[name] = status;
        this.sql.exec(`UPDATE sessions SET ${name}_peak = MAX(${name}_peak, ?) WHERE ended IS NULL`, status.viewers);
        this.send('panel', { type: 'status', status: this.status });
      },
    });
    const target = parseYouTube(youtube.input);
    if (target && youtube.key) {
      this.status.youtube = { state: 'waiting', viewers: 0, message: '' };
      this.youtube = new YouTubeReader({ key: youtube.key, target, base: this.env.YOUTUBE_API_BASE, ...reader('youtube') });
    }
    const username = parseTikTok(tiktok.input);
    if (username && tiktok.key) {
      this.status.tiktok = { state: 'waiting', viewers: 0, message: '' };
      this.tiktok = new TikTokReader({ key: tiktok.key, username, base: this.env.EULER_API_BASE, ...reader('tiktok') });
    }
    this.ctx.storage.setAlarm(Date.now() + MINUTE);
  }

  stopReaders() {
    this.youtube?.stop();
    this.tiktok?.stop();
    this.youtube = this.tiktok = null;
    this.status = { youtube: this.idle(), tiktok: this.idle() };
  }

  /** Alarm membangunkan objek ini kalau Cloudflare memindahkannya di tengah live. */
  async alarm() {
    const session = this.session();
    if (!session) return;
    if (Date.now() - session.started > MAX_SESSION && !this.ctx.getWebSockets('overlay').length) return this.stopSession();
    this.saveCounts();
    await this.ctx.storage.setAlarm(Date.now() + MINUTE);
  }

  saveCounts() {
    if (!this.comments) return;
    this.sql.exec('UPDATE sessions SET comments = comments + ? WHERE ended IS NULL', this.comments);
    this.comments = 0;
  }

  addChat(message) {
    if (this.recent.some((m) => m.id === message.id)) return;
    this.comments++;
    this.remember(message);
    this.send('panel', { type: 'chat', message });
  }

  remember(message) {
    this.recent.push(message);
    if (this.recent.length > 200) this.recent.shift();
  }

  // ---- Donasi ----

  async receiveDonation(platform, token, request) {
    const definition = PLATFORMS[platform];
    if (!definition || !(await safeEqual(token, this.get('hookToken')))) return json({ error: 'Tidak ditemukan' }, 404);
    const secret = this.get('secrets')[platform];
    if (!secret) return json({ error: `${definition.label} belum diatur di Streamer Pro.` }, 403);
    const raw = await request.text();
    if (raw.length > 50_000) return json({ error: 'Terlalu besar' }, 413);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: 'Isi bukan JSON' }, 400);
    }
    if (!body || typeof body !== 'object') return json({ error: 'Isi bukan JSON' }, 400);
    if (!(await definition.verify(request.headers, body, secret))) {
      this.set(`last:${platform}`, { at: Date.now(), ok: false });
      this.refresh();
      return json({ error: 'Token atau tanda tangan tidak cocok' }, 401);
    }
    const donation = definition.parse(body);
    this.set(`last:${platform}`, { at: Date.now(), ok: true });
    if (donation?.amount) this.addDonation(platform, donation);
    else this.refresh();
    return json({ ok: true });
  }

  addDonation(src, { id, name, text, amount, test }) {
    const words = this.get('words');
    const now = Date.now();
    const message = { id: `${src}:${test || !id ? crypto.randomUUID() : id}`, src, name: censor(name, words), text: censor(text, words), amount, at: now, test: !!test };
    if (!test) {
      // Platform bisa mengirim ulang pesan yang sama, jadi ID yang sudah tercatat diabaikan
      const added = this.sql.exec('INSERT INTO donations VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING', message.id, src, message.name, message.text, amount, now, this.session()?.id ?? null).rowsWritten;
      if (!added) return;
    }
    this.remember(message);
    for (const role of ['panel', 'overlay']) this.send(role, { type: 'donation', message });
    this.refresh();
  }

  // ---- WebSocket ----

  async connect(request) {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Butuh WebSocket', { status: 426 });
    const [name, token] = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((s) => s.trim());
    const role = token ? 'overlay' : 'panel';
    const allowed = role === 'overlay' ? await safeEqual(token, this.get('overlayToken')) : this.sameOrigin(request) && (await this.loggedIn(request));
    const { 0: client, 1: server } = new WebSocketPair();
    const headers = name ? { 'sec-websocket-protocol': name } : {};
    if (!allowed) {
      // Ditutup setelah tersambung supaya halaman tahu penyebabnya, bukan sekadar "gagal"
      server.accept();
      server.close(4401, 'Akses ditolak');
      return new Response(null, { status: 101, webSocket: client, headers });
    }
    this.ctx.acceptWebSocket(server, [role]);
    server.send(JSON.stringify({ type: 'state', state: role === 'panel' ? this.privateState() : this.publicState() }));
    if (role === 'overlay') this.send('panel', { type: 'overlays', count: this.ctx.getWebSockets('overlay').length });
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  webSocketMessage(socket, raw) {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (this.ctx.getTags(socket).includes('overlay')) {
      if (m.type === 'streaming') m.on ? this.startSession() : this.stopSession();
      if (m.type === 'ended') this.send('panel', { type: 'ended', play: Number(m.play) || 0 });
      return;
    }
    const volume = Math.min(1, Math.max(0, Number(m.volume) || 0));
    if (m.type === 'play' && this.sounds()[m.slot]) this.send('overlay', { type: 'play', slot: m.slot, volume, play: Number(m.play) || 0 });
    if (m.type === 'stop') this.send('overlay', { type: 'stop' });
    if (m.type === 'volume') this.send('overlay', { type: 'volume', volume });
    if (m.type === 'pin') {
      this.pinned = this.recent.find((r) => r.id === m.id) ?? null;
      for (const role of ['panel', 'overlay']) this.send(role, { type: 'pinned', pinned: this.pinned });
    }
  }

  webSocketClose(socket) {
    const overlay = this.ctx.getTags(socket).includes('overlay');
    try {
      socket.close();
    } catch {
      // Sudah tertutup
    }
    if (overlay) this.send('panel', { type: 'overlays', count: this.ctx.getWebSockets('overlay').filter((s) => s !== socket).length });
  }

  webSocketError(socket) {
    this.webSocketClose(socket);
  }

  // ---- Login ----

  get password() {
    const value = this.env.ADMIN_PASSWORD ?? '';
    return value.length >= 10 && value !== 'ganti-password-ini' ? value : null;
  }

  sameOrigin(request) {
    return request.headers.get('origin') === new URL(request.url).origin;
  }

  // Password ikut menjadi kunci, jadi mengganti password mengeluarkan semua perangkat
  sign(expires) {
    return hmacHex(`${this.get('cookieKey')}:${this.password}`, String(expires));
  }

  async loggedIn(request) {
    if (!this.password) return false;
    const [, expires, signature] = request.headers.get('cookie')?.match(/(?:^|;\s*)sp=(\d+)\.([0-9a-f]{64})/) ?? [];
    return !!expires && Number(expires) > Date.now() && (await safeEqual(signature, await this.sign(expires)));
  }

  cookie(request, value, age) {
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
    return { 'set-cookie': `sp=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}` };
  }

  async login(request, body) {
    if (!this.password) return json({ error: 'ADMIN_PASSWORD belum diatur, atau kurang dari 10 karakter.' }, 503);
    const ip = request.headers.get('cf-connecting-ip') ?? '';
    const tries = (this.logins.get(ip) ?? []).filter((t) => Date.now() - t < 15 * MINUTE);
    if (tries.length >= 8) return json({ error: 'Terlalu banyak percobaan. Tunggu 15 menit.' }, 429);
    if (!(await safeEqual(String(body.password ?? ''), this.password))) {
      if (this.logins.size > 1000) this.logins.clear();
      this.logins.set(ip, [...tries, Date.now()]);
      return json({ error: 'Password salah.' }, 401);
    }
    this.logins.delete(ip);
    const age = 30 * 24 * 3600;
    const expires = Date.now() + age * 1000;
    return json({ ok: true }, 200, this.cookie(request, `${expires}.${await this.sign(expires)}`, age));
  }

  // ---- HTTP ----

  async fetch(request) {
    const url = new URL(request.url);
    const [, area, a, b] = url.pathname.split('/');
    if (area === 'ws') return this.connect(request);
    if (area === 'sound') return this.serveSound(a);
    if (area === 'hook') return request.method === 'POST' ? this.receiveDonation(a, b ?? '', request) : json({ error: 'Alamat ini hanya menerima webhook.' }, 405);
    try {
      return await this.api(request, a, b, url);
    } catch (error) {
      if (error instanceof Invalid) return json({ error: error.message }, 400);
      console.error(error);
      return json({ error: 'Terjadi kesalahan di server. Coba lagi.' }, 500);
    }
  }

  async api(request, action, slot, url) {
    if (action === 'status') return json({ setup: !!this.password, login: await this.loggedIn(request) });
    if (request.method !== 'GET' && !this.sameOrigin(request)) return json({ error: 'Permintaan ditolak.' }, 403);
    if (action === 'sound' && request.method === 'PUT') {
      if (!(await this.loggedIn(request))) return json({ error: 'Silakan masuk lagi.' }, 401);
      return this.saveSound(this.slot(slot), url.searchParams.get('title'), request);
    }
    const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
    if (action === 'login') return this.login(request, body);
    if (action === 'logout') return json({ ok: true }, 200, this.cookie(request, '', 0));
    if (!(await this.loggedIn(request))) return json({ error: 'Silakan masuk lagi.' }, 401);
    if (action === 'state') return json(this.privateState());
    if (action === 'report') return json({ sessions: this.report() });
    if (request.method !== 'POST') return json({ error: 'Tidak ditemukan' }, 404);

    if (action === 'session') body.on ? this.startSession() : this.stopSession();
    else if (action === 'settings') this.saveSettings(body);
    else if (action === 'test') this.addDonation(PLATFORMS[body.platform] ? body.platform : 'trakteer', { name: 'Bimo', text: 'Semangat live-nya! Ini donasi percobaan.', amount: 25_000, test: true });
    else if (action === 'rotate') {
      const key = body.what === 'hook' ? 'hookToken' : 'overlayToken';
      this.set(key, randomHex(24));
      if (key === 'overlayToken') for (const socket of this.ctx.getWebSockets('overlay')) socket.close(4401, 'Link diganti');
      this.refresh();
    } else if (action === 'sound-title') {
      this.sql.exec('UPDATE sounds SET title = ? WHERE slot = ?', this.title(body.title), this.slot(body.slot));
      this.refresh();
    } else if (action === 'sound-move') this.moveSound(this.slot(body.slot), this.slot(body.to));
    else if (action === 'sound-delete') {
      this.deleteSound(this.slot(body.slot));
      this.refresh();
    } else return json({ error: 'Tidak ditemukan' }, 404);
    return json(this.privateState());
  }

  saveSettings(body) {
    let restart = false;
    for (const [name, parse, message] of [
      ['youtube', parseYouTube, 'Isi link channel, @handle, atau link live YouTube.'],
      ['tiktok', parseTikTok, 'Isi username TikTok, misalnya @namakamu.'],
    ]) {
      if (!body[name]) continue;
      const input = clean(body[name].input, 200);
      if (input && !parse(input)) throw new Invalid(message);
      const key = clean(body[name].key, 300);
      // Key yang dikosongkan berarti tetap memakai yang lama, karena halaman tidak pernah menerima isinya
      this.set(name, { input, key: input ? key || this.get(name).key : '' });
      restart = true;
    }
    if (body.secret) {
      const { platform, value } = body.secret;
      if (!PLATFORMS[platform]) throw new Invalid('Platform tidak dikenal.');
      const secret = readSecret(platform, value);
      if (secret && !/^[\x21-\x7e]{6,200}$/.test(secret)) throw new Invalid('Token tidak valid. Salin lagi dari platformnya.');
      this.set('secrets', { ...this.get('secrets'), [platform]: secret });
      if (!secret) this.set(`last:${platform}`, null);
    }
    if (body.goal) {
      const old = this.get('goal');
      const amount = Math.round(Number(body.goal.amount) || 0);
      if (amount < 0 || amount > 1e10) throw new Invalid('Nominal target tidak valid.');
      const mode = body.goal.mode === 'long' ? 'long' : 'session';
      const since = mode === 'long' && (body.goal.reset || old.mode !== 'long') ? Date.now() : old.since;
      this.set('goal', { title: clean(body.goal.title, 40), amount, mode, since });
    }
    if (Array.isArray(body.words)) this.set('words', [...new Set(body.words.map((w) => clean(w, 40).toLowerCase()).filter((w) => w.length > 1))].slice(0, 200));
    if (['left', 'center', 'right'].includes(body.position)) this.set('position', body.position);
    if (typeof body.link === 'string') this.set('link', clean(body.link, 60));
    if (restart && this.session()) this.startReaders();
    this.refresh();
  }

  report() {
    return this.sql.exec('SELECT * FROM sessions ORDER BY id DESC LIMIT 30').toArray().map((s) => ({
      ...s,
      donations: this.sql.exec('SELECT src, COUNT(*) AS count, SUM(amount) AS amount FROM donations WHERE session = ? GROUP BY src ORDER BY amount DESC', s.id).toArray(),
      top: this.sql.exec('SELECT name, SUM(amount) AS amount FROM donations WHERE session = ? GROUP BY name ORDER BY amount DESC, name LIMIT 5', s.id).toArray(),
    }));
  }

  // ---- Sound ----

  slot(value) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > DONATION_SLOT) throw new Invalid('Nomor tombol tidak valid.');
    return n;
  }

  title(value) {
    const title = clean(value, 18);
    if (!title) throw new Invalid('Isi judul sound.');
    return title;
  }

  async saveSound(slot, title, request) {
    const type = (request.headers.get('content-type') ?? '').split(';')[0].toLowerCase();
    if (!/^audio\/[\w.+-]+$/.test(type)) throw new Invalid('File harus berupa audio, misalnya MP3 atau WAV.');
    const name = this.title(title);
    const data = await request.arrayBuffer();
    if (!data.byteLength) throw new Invalid('File kosong.');
    if (data.byteLength > MAX_SOUND) throw new Invalid('File terlalu besar. Maksimal 3 MB.');
    this.ctx.storage.transactionSync(() => {
      this.deleteSound(slot);
      const token = randomHex(16);
      this.sql.exec('INSERT INTO sounds VALUES (?, ?, ?, ?)', slot, name, type, token);
      for (let i = 0; i * PART < data.byteLength; i++) this.sql.exec('INSERT INTO sound_parts VALUES (?, ?, ?)', token, i, data.slice(i * PART, (i + 1) * PART));
    });
    this.refresh();
    return json(this.privateState());
  }

  deleteSound(slot) {
    this.sql.exec('DELETE FROM sound_parts WHERE token IN (SELECT token FROM sounds WHERE slot = ?)', slot);
    this.sql.exec('DELETE FROM sounds WHERE slot = ?', slot);
  }

  /** Kalau tujuan sudah terisi, keduanya bertukar tempat. */
  moveSound(from, to) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('UPDATE sounds SET slot = -1 WHERE slot = ?', to);
      this.sql.exec('UPDATE sounds SET slot = ? WHERE slot = ?', to, from);
      this.sql.exec('UPDATE sounds SET slot = ? WHERE slot = -1', from);
    });
    this.refresh();
  }

  serveSound(token) {
    const sound = this.sql.exec('SELECT type FROM sounds WHERE token = ?', String(token)).toArray()[0];
    if (!sound) return new Response('Tidak ditemukan', { status: 404 });
    const parts = this.sql.exec('SELECT data FROM sound_parts WHERE token = ? ORDER BY part', token).toArray().map((r) => r.data);
    return new Response(new Blob(parts), {
      headers: { 'content-type': sound.type, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" },
    });
  }
}

class Invalid extends Error {}
