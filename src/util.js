const encoder = new TextEncoder();

export const randomHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hmacHex(key, text) {
  const k = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, encoder.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Membandingkan dua teks tanpa membocorkan posisi karakter yang berbeda lewat lamanya proses. */
export async function safeEqual(a, b) {
  const key = randomHex(16);
  const [x, y] = await Promise.all([hmacHex(key, String(a)), hmacHex(key, String(b))]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** Membuang karakter kontrol dan pembalik arah tulisan, lalu memotong panjangnya. */
export const clean = (text, max) =>
  [...String(text ?? '').replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('');

const LINK = /(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|id|xyz|site|online|shop|store|live|link|info|biz|vip|club|top|io|me|gg|cc|co|app|dev|tv)\b(?:\/\S*)?/gi;
const LOOKALIKE = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };
const PLAIN = Object.fromEntries(Object.entries(LOOKALIKE).map(([k, v]) => [v, `[${v}${k === '$' ? '\\$' : k}]`]));

/** Menyensor link dan kata yang diatur streamer, termasuk ejaan seperti "k4t4" atau "k.a.t.a". */
export function censor(text, words = []) {
  let out = text.replace(LINK, '***');
  for (const word of words) {
    const letters = [...word.toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c));
    if (letters.length < 2) continue;
    const body = letters.map((c) => `${{ a: '[a4@]', s: '[s5$]' }[c] ?? PLAIN[c] ?? c}+`).join('[^\\p{L}\\p{N}\\s]*');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu'), '***');
  }
  return out;
}

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
