# Streamer Pro

One dashboard for Indonesian streamers: YouTube and TikTok live chat, Trakteer, Saweria, and SociaBuzz donations, and a soundboard. It runs on your own Cloudflare account and fits the free plan. The interface is in Indonesian.

[Bahasa Indonesia](README.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/blurry-el/streamer-pro)

![Comment screen with YouTube, TikTok, Trakteer, and SociaBuzz messages next to the donation total](docs/komentar.png)

## Features

- **Merged chat.** YouTube chat, TikTok chat and gifts, and donations on one screen, with filters, pause, and pin to stream.
- **Three donation platforms.** Trakteer, Saweria, and SociaBuzz arrive by webhook and count toward one total and goal.
- **Phone soundboard.** Eight pads that play through OBS, plus one sound that plays on every donation.
- **OBS overlay.** One link for donation alerts, the goal, pinned comments, and sounds.
- **Automatic sessions.** Sessions follow Start and Stop Streaming in OBS.
- **Reports.** Duration, donations per platform, top donors, comment count, and peak viewers.
- **Message filter.** Links and your own word list are censored, including spellings like `w0rd` and `w.o.r.d`.

## Setup

Press **Deploy to Cloudflare**, set `ADMIN_PASSWORD` to at least 10 characters, and open the `workers.dev` address you get.

Or use a terminal with Node.js 22 or newer:

```sh
git clone https://github.com/blurry-el/streamer-pro.git
cd streamer-pro
npm install
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_PASSWORD
```

Then open **Pengaturan** (Settings) to connect your accounts:

| Platform | What you need | How it connects |
| --- | --- | --- |
| YouTube | YouTube Data API v3 key and channel link | Official API |
| TikTok | [Euler Stream](https://www.eulerstream.com) API key and username | Third party, unofficial |
| Trakteer | Webhook token | `X-Webhook-Token` header |
| Saweria | Stream key or Alert widget link | `Saweria-Callback-Signature` HMAC |
| SociaBuzz | TRIBE webhook token | `sb-webhook-token` header |

## Limitations

- TikTok has no official API for live chat. Euler Stream may change or stop, and its free plan has daily limits.
- YouTube allows 10,000 quota units per day. Chat is read every 8 seconds, which covers about 4 hours of streaming.
- Unlisted YouTube streams are not detected. Paste the stream link instead.
- One installation serves one streamer.

## Security and privacy

API keys and tokens stay in your own database and are never sent back to the browser. Every webhook is verified, and repeated deliveries are counted once. Comments are not stored, and donor emails are never read.

## Development

```sh
cp .dev.vars.example .dev.vars   # then edit it
npm run dev
npm test
npm run simulate -- "http://localhost:8787/hook/trakteer/..." "your-token" 25000
```

## License

[MIT](LICENSE). Plus Jakarta Sans is licensed under SIL OFL 1.1, and brand icons come from Simple Icons. This project is not affiliated with any platform it connects to.
