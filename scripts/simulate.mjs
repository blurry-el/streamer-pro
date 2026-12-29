// Mengirim donasi bohongan ke server lokal, lengkap dengan token dan tanda tangan yang sah.
// Pemakaian: npm run simulate -- <link webhook> <token atau stream key> [nominal]
import { createHmac, randomUUID } from 'node:crypto';

const [link, secret, amountText = '25000'] = process.argv.slice(2);
const platform = link?.match(/\/hook\/(\w+)\//)?.[1];
const amount = Number(amountText);
const id = randomUUID();
const now = new Date().toISOString();
const name = 'Donatur Lokal';
const message = 'Halo dari npm run simulate';

const requests = {
  trakteer: () => [{ created_at: now, transaction_id: id, type: 'tip', supporter_name: name, supporter_message: message, unit: 'Kopi', quantity: 1, price: amount, net_amount: Math.round(amount * 0.95) }, { 'x-webhook-token': secret }],
  saweria: () => {
    const body = { version: '2022.01', created_at: now, id, type: 'donation', amount_raw: amount, cut: 0, donator_name: name, donator_email: 'donatur@example.com', donator_is_user: false, message };
    const data = body.version + body.id + body.amount_raw + body.donator_name + body.donator_email;
    return [body, { 'saweria-callback-signature': createHmac('sha256', secret).update(data).digest('hex') }];
  },
  sociabuzz: () => [{ id, amount, currency: 'IDR', amount_settled: Math.round(amount * 0.95), currency_settled: 'IDR', supporter: name, email_supporter: 'donatur@example.com', message, created_at: now }, { 'sb-webhook-token': secret }],
};

if (!requests[platform] || !secret) {
  console.error('Pemakaian: npm run simulate -- <link webhook> <token atau stream key> [nominal]');
  process.exit(1);
}
const [body, headers] = requests[platform]();
const response = await fetch(link, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
console.log(response.status, await response.text());
