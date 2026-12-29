import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLATFORMS, readSecret } from '../src/donations.js';
import { parseEvent, parseTikTok } from '../src/tiktok.js';
import { censor, clean, hmacHex, safeEqual } from '../src/util.js';
import { parseChat, parseYouTube } from '../src/youtube.js';

const headers = (h) => new Headers(h);

test('Trakteer: token di header, nominal, dan notifikasi uji', async () => {
  const { verify, parse } = PLATFORMS.trakteer;
  const body = { transaction_id: 'abc', type: 'tip', supporter_name: 'Siti', supporter_message: 'Halo', quantity: 1, price: 5000, net_amount: 4750 };
  assert.equal(await verify(headers({ 'x-webhook-token': 'rahasia' }), body, 'rahasia'), true);
  assert.equal(await verify(headers({ 'x-webhook-token': 'salah' }), body, 'rahasia'), false);
  assert.equal(await verify(headers({}), body, 'rahasia'), false);
  assert.deepEqual(parse(body), { id: 'abc', name: 'Siti', text: 'Halo', amount: 5000, test: false });
  assert.equal(parse({ ...body, quantity: 3, price: 15000, net_amount: 14250 }).amount, 15000, 'price sebagai total');
  assert.equal(parse({ ...body, quantity: 3, price: 5000, net_amount: 14250 }).amount, 15000, 'price sebagai harga satuan');
  assert.equal(parse({ ...body, transaction_id: 'test-1' }).test, true);
  assert.equal(parse({ ...body, type: 'lain' }), null);
});

test('Saweria: tanda tangan HMAC dan stream key dari link widget', async () => {
  const { verify, parse } = PLATFORMS.saweria;
  const body = { version: '2022.01', id: 'd1f0', type: 'donation', amount_raw: 69420, donator_name: 'Budi', donator_email: 'budi@example.com', message: 'Gas!' };
  const signature = await hmacHex('kunci', `${body.version}${body.id}${body.amount_raw}${body.donator_name}${body.donator_email}`);
  assert.equal(await verify(headers({ 'saweria-callback-signature': signature }), body, 'kunci'), true);
  assert.equal(await verify(headers({ 'saweria-callback-signature': signature }), { ...body, amount_raw: 999999 }, 'kunci'), false);
  assert.deepEqual(parse(body), { id: 'd1f0', name: 'Budi', text: 'Gas!', amount: 69420, test: false });
  assert.equal(parse({ ...body, id: '00000000-0000-0000-0000-000000000000' }).test, true);
  assert.equal(readSecret('saweria', 'https://saweria.co/widgets/alert?streamKey=abc123'), 'abc123');
  assert.equal(readSecret('saweria', ' abc123 '), 'abc123');
});

test('SociaBuzz: token di header dan mata uang', async () => {
  const { verify, parse } = PLATFORMS.sociabuzz;
  const body = { id: 7, amount: 20000, currency: 'IDR', amount_settled: 19000, currency_settled: 'IDR', supporter: 'Dewi', message: 'Semangat' };
  assert.equal(await verify(headers({ 'sb-webhook-token': 't0ken' }), body, 't0ken'), true);
  assert.equal(await verify(headers({}), body, 't0ken'), false);
  assert.deepEqual(parse(body), { id: '7', name: 'Dewi', text: 'Semangat', amount: 20000, test: false });
  assert.equal(parse({ ...body, amount: 5, currency: 'USD', amount_settled: 80000 }).amount, 80000);
  assert.equal(parse({ ...body, amount: 5, currency: 'USD', amount_settled: 5, currency_settled: 'USD' }).amount, 0);
  assert.equal(parse({ ...body, message: 'Ini hanya test notifikasi' }).test, true);
});

test('YouTube: berbagai bentuk link', () => {
  assert.deepEqual(parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1'), { video: 'dQw4w9WgXcQ' });
  assert.deepEqual(parseYouTube('https://youtu.be/dQw4w9WgXcQ'), { video: 'dQw4w9WgXcQ' });
  assert.deepEqual(parseYouTube('https://www.youtube.com/live/dQw4w9WgXcQ?si=x'), { video: 'dQw4w9WgXcQ' });
  assert.deepEqual(parseYouTube('https://youtube.com/@nama.channel/live'), { handle: 'nama.channel' });
  assert.deepEqual(parseYouTube('@nama_channel'), { handle: 'nama_channel' });
  assert.deepEqual(parseYouTube('https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'), { id: 'UCabcdefghijklmnopqrstuv' });
  assert.equal(parseYouTube('https://contoh.com/a b'), null);
});

test('YouTube: komentar, Super Chat, dan pesan sistem', () => {
  const author = { displayName: 'Raka', isChatModerator: true };
  assert.deepEqual(parseChat({ id: '1', authorDetails: author, snippet: { type: 'textMessageEvent', displayMessage: 'Halo' } }), { id: 'youtube:1', src: 'youtube', name: 'Raka', text: 'Halo', badge: 'Mod' });
  assert.equal(parseChat({ id: '2', authorDetails: {}, snippet: { type: 'superChatEvent', displayMessage: 'Rp20.000 from X', superChatDetails: { amountDisplayString: 'Rp20.000', userComment: 'Gas' } } }).gift, 'Rp20.000');
  assert.equal(parseChat({ id: '3', snippet: { type: 'messageDeletedEvent' } }), null);
});

test('TikTok: username, komentar, dan gift beruntun', () => {
  assert.equal(parseTikTok('@nama.kamu'), 'nama.kamu');
  assert.equal(parseTikTok('https://www.tiktok.com/@nama_kamu/live'), 'nama_kamu');
  assert.equal(parseTikTok('nama kamu'), null);
  const user = { nickname: 'Sinta', uniqueId: 'sinta' };
  assert.deepEqual(parseEvent({ type: 'WebcastChatMessage', data: { msgId: '9', user, comment: 'Hadir' } }), { chat: { id: 'tiktok:9', src: 'tiktok', name: 'Sinta', text: 'Hadir' } });
  const gift = { msgId: '1', user, giftDetails: { giftName: 'Mawar', giftType: 1 }, repeatCount: 5 };
  assert.equal(parseEvent({ type: 'WebcastGiftMessage', data: gift }), null);
  assert.equal(parseEvent({ type: 'WebcastGiftMessage', data: { ...gift, repeatEnd: 1 } }).chat.gift, 'Mawar x5');
  assert.deepEqual(parseEvent({ type: 'WebcastRoomUserSeqMessage', data: { viewerCount: 12 } }), { viewers: 12 });
  assert.equal(parseEvent({ type: 'WebcastLikeMessage', data: {} }), null);
  assert.equal(parseEvent({}), null);
});

test('Saringan kata dan link', () => {
  assert.equal(censor('dasar jelek banget', ['jelek']), 'dasar *** banget');
  assert.equal(censor('J3L3K j.e.l.e.k jeeelek', ['jelek']), '*** *** ***');
  assert.equal(censor('kejelekan itu biasa', ['jelek']), 'kejelekan itu biasa');
  assert.equal(censor('cek https://judi.example/a dan slot-gacor.xyz', []), 'cek *** dan ***');
  assert.equal(censor('Rp5.000 buat kopi. Mantap!', []), 'Rp5.000 buat kopi. Mantap!');
  assert.equal(clean('a\u202Eb\n\n c', 10), 'a b c');
});

test('Perbandingan aman', async () => {
  assert.equal(await safeEqual('a', 'a'), true);
  assert.equal(await safeEqual('a', 'ab'), false);
});
