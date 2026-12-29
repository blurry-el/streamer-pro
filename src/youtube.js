import { clean } from './util.js';

const MINUTE = 60_000;
const API = 'https://www.googleapis.com/youtube/v3';

/** Menerima link channel, @handle, ID channel, atau link video. */
export function parseYouTube(input) {
  const value = String(input ?? '').trim();
  const video = value.match(/(?:[?&]v=|youtu\.be\/|\/live\/|\/video\/)([\w-]{11})(?![\w-])/)?.[1];
  if (video) return { video };
  const id = value.match(/(?:^|\/channel\/)(UC[\w-]{22})(?![\w-])/)?.[1];
  if (id) return { id };
  const handle = value.match(/(?:^|youtube\.com\/)@([\p{L}\p{N}._-]{3,40})/u)?.[1] ?? value.match(/^([\p{L}\p{N}._-]{3,40})$/u)?.[1];
  return handle ? { handle } : null;
}

export function parseChat(item) {
  const s = item.snippet ?? {};
  const a = item.authorDetails ?? {};
  const text = clean(s.superChatDetails?.userComment ?? s.textMessageDetails?.messageText ?? s.displayMessage, 500);
  const paid = s.superChatDetails?.amountDisplayString ?? s.superStickerDetails?.amountDisplayString;
  const ignored = ['tombstone', 'chatEndedEvent', 'messageDeletedEvent', 'userBannedEvent', 'sponsorOnlyModeStartedEvent', 'sponsorOnlyModeEndedEvent'];
  if (ignored.includes(s.type) || (!text && !paid)) return null;
  return {
    id: `youtube:${item.id}`,
    src: 'youtube',
    name: clean(a.displayName, 60) || 'Penonton',
    text,
    ...(paid && { gift: clean(paid, 30) }),
    ...(a.isChatOwner ? { badge: 'Host' } : a.isChatModerator ? { badge: 'Mod' } : a.isChatSponsor ? { badge: 'Member' } : {}),
  };
}

export class YouTubeReader {
  constructor({ key, target, base, onChat, onStatus }) {
    Object.assign(this, { key, target, base: base || API, onChat, onStatus });
    this.running = true;
    this.run();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    this.wake?.();
  }

  sleep(ms) {
    return new Promise((resolve) => {
      this.wake = resolve;
      this.timer = setTimeout(resolve, ms);
    });
  }

  async call(path, params) {
    const response = await fetch(`${this.base}/${path}?${new URLSearchParams(params)}`, { headers: { 'x-goog-api-key': this.key }, signal: AbortSignal.timeout(15_000) });
    const body = await response.json().catch(() => ({}));
    if (response.ok) return body;
    const reason = body.error?.errors?.[0]?.reason ?? '';
    const error = new Error(
      /quota|rateLimit/i.test(reason) ? 'Kuota harian YouTube habis. Kuota kembali penuh sekitar pukul 14.00 atau 15.00 WIB.'
        : response.status === 400 || response.status === 403 ? 'YouTube menolak API key. Periksa key dan aktifkan YouTube Data API v3.'
          : `YouTube sedang bermasalah (HTTP ${response.status}).`,
    );
    error.reason = reason;
    throw error;
  }

  /** Mencari siaran lewat daftar unggahan (3 unit kuota), karena search.list jauh lebih mahal. */
  async findLive() {
    let ids = this.target.video;
    if (!ids) {
      if (!this.uploads) {
        const filter = this.target.id ? { id: this.target.id } : { forHandle: `@${this.target.handle}` };
        const channel = (await this.call('channels', { part: 'contentDetails', ...filter })).items?.[0];
        if (!channel) throw new Error('Channel YouTube tidak ditemukan. Periksa link atau handle-nya.');
        this.uploads = channel.contentDetails.relatedPlaylists.uploads;
      }
      const list = await this.call('playlistItems', { part: 'contentDetails', playlistId: this.uploads, maxResults: 10 });
      ids = (list.items ?? []).map((i) => i.contentDetails.videoId).join();
      if (!ids) return null;
    }
    const videos = await this.call('videos', { part: 'liveStreamingDetails', id: ids });
    const live = (videos.items ?? []).find((v) => v.liveStreamingDetails?.activeLiveChatId && v.liveStreamingDetails.actualStartTime && !v.liveStreamingDetails.actualEndTime);
    return live && { video: live.id, chat: live.liveStreamingDetails.activeLiveChatId, viewers: Number(live.liveStreamingDetails.concurrentViewers) || 0 };
  }

  async run() {
    let live = null;
    let page = '';
    let checked = 0;
    while (this.running) {
      let wait = MINUTE;
      try {
        if (!live || Date.now() - checked > MINUTE) {
          const found = await this.findLive();
          if (found?.chat !== live?.chat) page = '';
          live = found;
          checked = Date.now();
          if (this.running) this.onStatus({ state: live ? 'live' : 'waiting', viewers: live?.viewers ?? 0, message: '' });
        }
        if (live) {
          const chat = await this.call('liveChat/messages', { liveChatId: live.chat, part: 'snippet,authorDetails', maxResults: 200, ...(page && { pageToken: page }) });
          if (!this.running) return;
          page = chat.nextPageToken ?? page;
          for (const item of chat.items ?? []) {
            const message = parseChat(item);
            if (message) this.onChat(message);
          }
          // Satu panggilan memakai 5 dari 10.000 unit harian, jadi jarak 8 detik cukup untuk live beberapa jam
          wait = Math.max(8_000, Number(chat.pollingIntervalMillis) || 0);
          if (chat.offlineAt) live = null;
        }
      } catch (error) {
        if (!this.running) return;
        if (/liveChatEnded|liveChatNotFound|liveChatDisabled/.test(error.reason ?? '')) {
          live = null;
          this.onStatus({ state: 'waiting', viewers: 0, message: '' });
        } else {
          this.onStatus({ state: 'error', viewers: live?.viewers ?? 0, message: error.name === 'TimeoutError' ? 'YouTube terlalu lama menjawab. Mencoba lagi.' : error.message });
          wait = /quota|rateLimit/i.test(error.reason ?? '') ? 10 * MINUTE : MINUTE / 2;
        }
      }
      await this.sleep(wait);
    }
  }
}
