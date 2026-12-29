import { clean, hmacHex, safeEqual } from './util.js';

// Tiap platform punya cara sendiri untuk membuktikan bahwa pesannya asli.
// verify() memeriksa bukti itu, parse() menyeragamkan isinya.
// Email donatur sengaja tidak pernah diambil.

const rupiah = (value) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 && n <= 1e10 ? n : 0;
};
const donor = (name) => clean(name, 40) || 'Anonim';

export const PLATFORMS = {
  trakteer: {
    label: 'Trakteer',
    async verify(headers, body, secret) {
      return safeEqual(headers.get('x-webhook-token') ?? '', secret);
    },
    parse(body) {
      if (body.type && body.type !== 'tip') return null;
      const price = Number(body.price);
      const quantity = Math.max(1, Number(body.quantity) || 1);
      // Dokumentasinya menyebut price sebagai total. Kalau uang bersihnya lebih besar, berarti price adalah harga satuan.
      const amount = rupiah(Number(body.net_amount) > price ? price * quantity : price);
      const id = String(body.transaction_id ?? '');
      return { id, name: donor(body.supporter_name), text: clean(body.supporter_message, 300), amount, test: id.startsWith('test') };
    },
  },
  saweria: {
    label: 'Saweria',
    async verify(headers, body, secret) {
      const data = ['version', 'id', 'amount_raw', 'donator_name', 'donator_email'].map((k) => body[k] ?? '').join('');
      return safeEqual(headers.get('saweria-callback-signature') ?? '', await hmacHex(secret, data));
    },
    parse(body) {
      if (body.type && body.type !== 'donation') return null;
      const id = String(body.id ?? '');
      return { id, name: donor(body.donator_name), text: clean(body.message, 300), amount: rupiah(body.amount_raw), test: /^[0-]+$/.test(id) };
    },
  },
  sociabuzz: {
    label: 'SociaBuzz',
    async verify(headers, body, secret) {
      return safeEqual(headers.get('sb-webhook-token') ?? '', secret);
    },
    parse(body) {
      const settled = String(body.currency_settled ?? '').toUpperCase() === 'IDR' ? body.amount_settled : null;
      const direct = String(body.currency ?? 'IDR').toUpperCase() === 'IDR' ? body.amount : null;
      const text = clean(body.message, 300);
      return { id: String(body.id ?? ''), name: donor(body.supporter), text, amount: rupiah(direct ?? settled), test: /^ini hanya test notifikasi/i.test(text) };
    },
  },
};

/** Saweria memakai stream key, yang paling mudah disalin dari link widget-nya. */
export function readSecret(platform, input) {
  const value = String(input ?? '').trim();
  if (platform === 'saweria') return value.match(/[?&]streamKey=([\w-]+)/i)?.[1] ?? value;
  return value;
}
