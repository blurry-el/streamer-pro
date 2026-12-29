# Streamer Pro

Komentar YouTube dan TikTok, donasi Trakteer, Saweria, dan SociaBuzz, serta soundboard dalam satu dashboard untuk streamer Indonesia. Dipasang di akun Cloudflare milik sendiri dan bisa berjalan di paket gratis.

[English](README.en.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/blurry-el/streamer-pro)

![Layar komentar berisi pesan YouTube, TikTok, Trakteer, dan SociaBuzz, dengan total donasi di sebelah kanan](docs/komentar.png)

## Fitur

- **Komentar jadi satu.** Chat YouTube, chat dan gift TikTok, serta donasi tampil di satu layar. Bisa disaring per platform, dijeda, dan disematkan ke siaran.
- **Donasi dari tiga platform.** Trakteer, Saweria, dan SociaBuzz masuk lewat webhook, lalu dijumlahkan ke total dan target yang sama.
- **Soundboard dari HP.** Delapan tombol sound yang suaranya keluar di OBS, ditambah satu sound yang berbunyi otomatis saat donasi masuk.
- **Overlay OBS.** Satu link untuk notifikasi donasi, target, komentar yang disematkan, dan sound.
- **Sesi otomatis.** Sesi dimulai dan selesai mengikuti tombol Start dan Stop Streaming di OBS.
- **Laporan live.** Durasi, donasi per platform, donatur teratas, jumlah komentar, dan puncak penonton.
- **Saringan pesan.** Link dan kata pilihan disensor, termasuk ejaan seperti `k4t4` dan `k.a.t.a`.

![Overlay di OBS dengan notifikasi donasi di atas dan target di kanan bawah](docs/overlay.png)

## Cara memasang

### Lewat tombol

1. Tekan tombol **Deploy to Cloudflare** di atas, lalu masuk ke akun Cloudflare dan GitHub.
2. Isi `ADMIN_PASSWORD` dengan password minimal 10 karakter.
3. Setelah selesai, buka alamat `workers.dev` yang diberikan Cloudflare.

### Lewat terminal

Butuh [Node.js](https://nodejs.org) 22 atau lebih baru.

```sh
git clone https://github.com/blurry-el/streamer-pro.git
cd streamer-pro
npm install
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_PASSWORD
```

## Cara menghubungkan

Semua diatur di menu **Pengaturan**, dan panduannya ada di tiap bagian.

| Platform | Yang dibutuhkan | Jalur |
| --- | --- | --- |
| YouTube | API key YouTube Data API v3 dan link channel | API resmi |
| TikTok | API key [Euler Stream](https://www.eulerstream.com) dan username | Pihak ketiga, tidak resmi |
| Trakteer | Token webhook | Header `X-Webhook-Token` |
| Saweria | Stream key atau link widget Alert | Tanda tangan HMAC `Saweria-Callback-Signature` |
| SociaBuzz | Token webhook TRIBE | Header `sb-webhook-token` |

### Overlay di OBS

1. Salin link overlay dari **Pengaturan > Overlay OBS**.
2. Di OBS, tambahkan source **Browser**, tempel linknya, lalu isi ukuran 1920 x 1080.
3. Centang **Control audio via OBS**, dan jangan centang **Shutdown source when not visible**.
4. Tekan **Kirim donasi percobaan** untuk memastikan overlay muncul.

Untuk memakai gambar sendiri, ganti `public/img/maskot-1.svg` dan `public/img/maskot-2.svg`.

## Batasan yang perlu diketahui

- **TikTok tidak punya API resmi untuk komentar live.** Euler Stream bisa berubah atau berhenti sewaktu-waktu. Paket gratisnya juga punya batas harian.
- **Kuota YouTube 10.000 unit per hari.** Komentar diambil setiap 8 detik, jadi satu hari cukup untuk sekitar 4 jam live. Kuota kembali penuh pada tengah malam waktu Pasifik.
- **Live YouTube berstatus unlisted** tidak ditemukan otomatis. Tempel link live-nya di pengaturan.
- **Donasi dalam mata uang asing** hanya dihitung kalau SociaBuzz menyertakan nilai rupiahnya.
- **Satu pemasangan untuk satu streamer.** Tidak ada sistem banyak akun.

## Keamanan dan privasi

- API key dan token tersimpan di database milikmu dan tidak pernah dikirim kembali ke browser.
- Setiap webhook diperiksa token atau tanda tangannya. Pesan yang dikirim ulang tidak dihitung dua kali.
- Link overlay dan webhook berisi kode rahasia yang bisa diganti kapan saja.
- Komentar tidak disimpan, hanya jumlahnya. Email donatur tidak diambil.
- Nama, pesan, dan nominal donasi disimpan untuk laporan.

Kalau menemukan celah keamanan, laporkan lewat **Security > Report a vulnerability** di repo ini, bukan lewat Issues.

## Menjalankan di komputer sendiri

```sh
cp .dev.vars.example .dev.vars   # lalu ganti isinya
npm run dev
npm test
```

Kirim donasi bohongan ke server lokal, dengan link webhook dan token dari halaman Pengaturan:

```sh
npm run simulate -- "http://localhost:8787/hook/trakteer/..." "token-kamu" 25000
```

### Susunan kode

| Lokasi | Isi |
| --- | --- |
| `src/studio.js` | Inti aplikasi: sesi, donasi, sound, login, dan sambungan langsung |
| `src/donations.js` | Pemeriksaan dan format tiap platform donasi |
| `src/youtube.js`, `src/tiktok.js` | Pembaca komentar |
| `public/` | Dashboard dan overlay, tanpa proses build |

Untuk menambah platform donasi, tambahkan satu entri berisi `verify` dan `parse` di `src/donations.js`, lalu nama dan panduannya di `public/ui.js`, `public/comments.js`, `public/settings.js`, dan `public/style.css`.

## Lisensi

[MIT](LICENSE). Font [Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans) memakai lisensi SIL OFL 1.1, dan ikon merek berasal dari [Simple Icons](https://simpleicons.org).

Proyek ini tidak berafiliasi dengan YouTube, TikTok, Euler Stream, Trakteer, Saweria, SociaBuzz, OBS, atau Cloudflare. Semua merek milik pemiliknya masing-masing.
