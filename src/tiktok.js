import { clean } from './util.js';

const API = 'https://ws.eulerstream.com';

/** Menerima @username, username, atau link profil dan live. */
export function parseTikTok(input) {
  const value = String(input ?? '').trim();
  return (value.match(/tiktok\.com\/@([\w.]{2,30})/i) ?? value.match(/^@?([\w.]{2,30})$/))?.[1] ?? null;
}

/** Mengembalikan { chat } atau { viewers }. Jenis pesan lain diabaikan. */
export function parseEvent({ type, data = {} } = {}) {
  const user = data.user ?? {};
  const name = clean(user.nickname || user.uniqueId, 60) || 'Penonton';
  const id = `tiktok:${data.msgId ?? data.common?.msgId ?? crypto.randomUUID()}`;
  if (type === 'WebcastChatMessage') {
    const text = clean(data.comment ?? data.content, 500);
    return text ? { chat: { id, src: 'tiktok', name, text } } : null;
  }
  if (type === 'WebcastGiftMessage') {
    const gift = data.giftDetails ?? data.gift ?? {};
    // Gift beruntun dikirim berkali-kali. Hanya hitungan terakhir yang ditampilkan.
    if (gift.giftType === 1 && !data.repeatEnd) return null;
    return { chat: { id, src: 'tiktok', name, text: '', gift: `${clean(gift.giftName ?? gift.name, 40) || 'Gift'} x${Number(data.repeatCount) || 1}` } };
  }
  if (type === 'WebcastRoomUserSeqMessage') {
    const viewers = Number(data.viewerCount ?? data.total);
    return Number.isFinite(viewers) ? { viewers } : null;
  }
  return null;
}

export class TikTokReader {
  constructor({ key, username, base, onChat, onStatus }) {
    Object.assign(this, { key, username, base: base || API, onChat, onStatus });
    this.running = true;
    this.viewers = 0;
    this.connect();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    try {
      this.socket?.close(1000);
    } catch {
      // Sudah tertutup
    }
  }

  retry(ms, state, message = '') {
    if (!this.running) return;
    this.viewers = 0;
    this.onStatus({ state, viewers: 0, message });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.connect(), ms);
  }

  async connect() {
    try {
      const response = await fetch(`${this.base}?${new URLSearchParams({ uniqueId: this.username, apiKey: this.key })}`, { headers: { Upgrade: 'websocket' } });
      const socket = response.webSocket;
      if (!socket) {
        const denied = response.status === 401 || response.status === 403;
        return this.retry(denied ? 300_000 : 60_000, 'error', denied ? 'Euler Stream menolak API key.' : `Euler Stream sedang bermasalah (HTTP ${response.status}).`);
      }
      if (!this.running) return socket.close(1000);
      this.socket = socket;
      socket.accept();
      socket.addEventListener('message', (event) => this.receive(event.data));
      socket.addEventListener('close', (event) => this.closed(event.code));
    } catch {
      this.retry(30_000, 'error', 'Euler Stream belum bisa dihubungi. Mencoba lagi.');
    }
  }

  receive(raw) {
    let messages;
    try {
      messages = JSON.parse(raw).messages ?? [];
    } catch {
      return;
    }
    if (messages.length) this.fails = 0;
    for (const message of messages) {
      const result = parseEvent(message);
      if (result?.chat) this.onChat(result.chat);
      if (result?.viewers !== undefined) this.viewers = result.viewers;
      if (result || message.type === 'roomInfo') this.onStatus({ state: 'live', viewers: this.viewers, message: '' });
    }
  }

  closed(code) {
    if (code === 4401 || code === 4403) return this.retry(300_000, 'error', 'Euler Stream menolak API key.');
    // 4404: belum live, 4005: live selesai
    if (code === 4404 || code === 4005) return this.retry(60_000, 'waiting');
    if (code === 4429) return this.retry(120_000, 'error', 'Sambungan Euler Stream sedang penuh. Tutup aplikasi lain yang memakai key yang sama.');
    // Jeda makin panjang supaya jatah harian tidak habis saat TikTok sedang bermasalah
    this.fails = Math.min((this.fails ?? 0) + 1, 5);
    this.retry(5_000 * 2 ** this.fails, 'waiting');
  }
}
