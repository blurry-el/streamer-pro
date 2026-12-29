import { api, digits, duration, h, icon, PLATFORM, round, rupiah } from './ui.js';

const TABS = { akun: 'Akun live', donasi: 'Donasi', overlay: 'Overlay OBS', sound: 'Sound', laporan: 'Laporan' };
const note = () => h('p', { class: 'note', role: 'status' });
const say = (el, text, bad) => {
  el.textContent = text;
  el.classList.toggle('bad', !!bad);
};

/** Menjalankan aksi tombol sambil menampilkan hasil atau pesan salahnya. */
const run = (button, info, action, done = 'Tersimpan.') => async (event) => {
  event?.preventDefault?.();
  button.disabled = true;
  say(info, 'Memproses…');
  try {
    say(info, (await action()) ?? done);
  } catch (error) {
    say(info, error.message, true);
  }
  button.disabled = false;
};

const copy = (text, label = 'Salin link') => {
  const button = h('button', { type: 'button' }, label);
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text());
      button.textContent = 'Tersalin';
    } catch {
      button.textContent = 'Gagal menyalin';
    }
    setTimeout(() => (button.textContent = label), 1500);
  };
  return button;
};
const steps = (title, items) => h('details', {}, h('summary', {}, title), h('ol', {}, items.map((i) => h('li', {}, i))));
const outside = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

function account(app, name, { title, label, placeholder, guide }) {
  const current = app.state.settings[name];
  const input = h('input', { value: current.input, placeholder, autocomplete: 'off', spellcheck: 'false' });
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: current.hasKey ? 'Tersimpan. Isi hanya kalau ingin mengganti' : '' });
  const button = h('button', { class: 'primary' }, 'Simpan');
  const info = note();
  const form = h('form', { class: 'card' }, h('h2', {}, title), h('label', {}, label, input), h('label', {}, 'API key', key), button, info, guide);
  form.onsubmit = run(button, info, async () => {
    await app.act('settings', { [name]: { input: input.value, key: key.value } });
    key.value = '';
    key.placeholder = app.state.settings[name].hasKey ? 'Tersimpan. Isi hanya kalau ingin mengganti' : '';
  });
  return form;
}

const accounts = (app) => [h('div', { class: 'cards' },
  account(app, 'youtube', {
    title: 'YouTube', label: 'Link channel, @handle, atau link live', placeholder: '@namachannel',
    guide: steps('Cara mendapatkan API key', [
      ['Buka ', outside('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3 di Google Cloud'), ', lalu tekan Enable.'],
      'Buka Credentials, lalu Create credentials, dan pilih API key.',
      'Batasi key itu hanya untuk YouTube Data API v3.',
      'Live berstatus unlisted tidak bisa ditemukan otomatis. Tempel link live-nya di kolom atas.',
    ]),
  }),
  account(app, 'tiktok', {
    title: 'TikTok', label: 'Username', placeholder: '@namakamu',
    guide: steps('Cara mendapatkan API key', [
      ['Daftar gratis di ', outside('https://www.eulerstream.com', 'Euler Stream'), '.'],
      'Buat API key baru di dashboard-nya, lalu tempel di sini.',
      'Euler Stream bukan layanan resmi TikTok, jadi sambungannya bisa berhenti sewaktu-waktu.',
    ]),
  }))];

const HOOKS = {
  trakteer: ['Token webhook', ['Buka halaman Integrations di Trakteer, lalu pilih Webhook.', 'Tempel link webhook di atas, lalu aktifkan.', 'Salin token webhook dari halaman itu ke kolom Token.', 'Simpan, lalu kirim tes dari Trakteer.']],
  saweria: ['Stream key atau link widget', ['Buka Integrasi di Saweria, lalu nyalakan Webhook.', 'Tempel link webhook di atas, lalu simpan.', 'Buka Overlay, pilih Alert, lalu salin link widget-nya ke kolom di sini. Stream key diambil otomatis.', 'Simpan, lalu munculkan notifikasi tes dari Saweria.']],
  sociabuzz: ['Token webhook', ['Buka TRIBE, lalu Edit & Settings, Integrations, dan Webhook.', 'Nyalakan webhook, lalu tempel link webhook di atas.', 'Samakan Webhook Token di halaman itu dengan kolom Token di sini.', 'Simpan, lalu tekan Test Notification di SociaBuzz.']],
};

function donations(app) {
  const live = [];
  const cards = Object.entries(HOOKS).map(([name, [label, guide]]) => {
    const secret = h('input', { type: 'password', autocomplete: 'off' });
    const button = h('button', { class: 'primary' }, 'Simpan');
    const remove = h('button', { type: 'button' }, 'Putuskan');
    const info = note();
    const status = h('p');
    const link = h('div', { class: 'code' });
    live.push(() => {
      const p = app.state.settings.platforms[name];
      link.textContent = location.origin + p.hook;
      status.textContent = p.last ? (p.last.ok ? `Tersambung. Pesan terakhir ${new Date(p.last.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Pesan terakhir ditolak karena tokennya tidak cocok') : p.ready ? 'Siap. Kirim notifikasi tes untuk memastikan.' : 'Belum diatur';
      status.className = p.last ? (p.last.ok ? 'good' : 'bad') : 'muted';
      secret.placeholder = p.ready ? 'Tersimpan. Isi hanya kalau ingin mengganti' : '';
      remove.hidden = !p.ready;
    });
    const form = h('form', { class: 'card' }, h('h2', {}, PLATFORM[name]), status, link, copy(() => link.textContent, 'Salin link webhook'), h('label', {}, label, secret), h('div', { class: 'row' }, button, remove), info, steps(`Cara menghubungkan ${PLATFORM[name]}`, guide));
    form.onsubmit = run(button, info, async () => {
      if (!secret.value.trim()) throw new Error('Isi kolomnya dulu.');
      await app.act('settings', { secret: { platform: name, value: secret.value } });
      secret.value = '';
    });
    remove.onclick = run(remove, info, () => app.act('settings', { secret: { platform: name, value: '' } }), 'Diputuskan.');
    return form;
  });

  const g = app.state.settings.goal;
  const thousands = (event) => {
    const n = digits(event.target.value);
    event.target.value = n ? n.toLocaleString('id-ID') : '';
  };
  const title = h('input', { value: g.title, maxlength: 40, placeholder: 'Mic baru' });
  const amount = h('input', { inputmode: 'numeric', value: g.amount ? g.amount.toLocaleString('id-ID') : '', placeholder: '500.000', oninput: thousands });
  const mode = h('select', {}, new Option('Per live, mulai dari Rp0', 'session'), new Option('Jangka panjang, berlanjut antar live', 'long'));
  mode.value = g.mode;
  const reset = h('input', { type: 'checkbox' });
  const resetRow = h('label', { class: 'check', hidden: g.mode !== 'long' }, reset, 'Ulangi hitungan dari Rp0');
  const saveGoal = h('button', { class: 'primary' }, 'Simpan target');
  const goalInfo = note();
  const goal = h('form', { class: 'card' }, h('h2', {}, 'Target donasi'), h('label', {}, 'Judul', title), h('label', {}, 'Nominal, kosongkan kalau tanpa target', amount), h('label', {}, 'Jenis', mode), resetRow, saveGoal, goalInfo);
  goal.onsubmit = run(saveGoal, goalInfo, async () => {
    await app.act('settings', { goal: { title: title.value, amount: digits(amount.value), mode: mode.value, reset: reset.checked } });
    reset.checked = false;
    resetRow.hidden = mode.value !== 'long';
  });

  const words = h('textarea', { rows: 4, value: app.state.settings.words.join(', '), placeholder: 'kata1, kata2' });
  const saveWords = h('button', { class: 'primary' }, 'Simpan saringan');
  const wordsInfo = note();
  const filter = h('form', { class: 'card' }, h('h2', {}, 'Saringan pesan donasi'), h('p', {}, 'Kata di bawah ini diganti ***, termasuk ejaan seperti k4t4 dan k.a.t.a. Link selalu disaring.'), h('label', {}, 'Kata, pisahkan dengan koma', words), saveWords, wordsInfo);
  filter.onsubmit = run(saveWords, wordsInfo, () => app.act('settings', { words: words.value.split(/[,\n]/) }));

  return [h('div', { class: 'cards' }, cards, goal, filter), () => live.forEach((f) => f())];
}

function overlay(app) {
  const url = () => location.origin + app.state.settings.overlay;
  const info = note();
  const test = h('button', { type: 'button' }, 'Kirim donasi percobaan');
  test.onclick = run(test, info, () => app.act('test', {}).then(() => (app.state.overlays ? 'Terkirim. Lihat overlay di OBS.' : 'Terkirim, tetapi overlay belum terbuka di OBS.')));
  const rotate = h('button', { type: 'button' }, 'Ganti link overlay');
  rotate.onclick = run(rotate, info, async () => {
    if (!confirm('Link lama langsung mati dan harus diganti di OBS. Lanjutkan?')) return '';
    await app.act('rotate', { what: 'overlay' });
    return 'Link overlay diganti.';
  });
  const hooks = h('button', { type: 'button' }, 'Ganti link webhook');
  hooks.onclick = run(hooks, info, async () => {
    if (!confirm('Link webhook di Trakteer, Saweria, dan SociaBuzz harus diganti semuanya. Lanjutkan?')) return '';
    await app.act('rotate', { what: 'hook' });
    return 'Link webhook diganti. Salin lagi dari tab Donasi.';
  });
  const position = h('select', {}, new Option('Tengah atas', 'center'), new Option('Kiri atas', 'left'), new Option('Kanan atas', 'right'));
  position.value = app.state.position;
  const link = h('input', { value: app.state.link, maxlength: 60, placeholder: 'trakteer.id/namakamu', autocomplete: 'off' });
  const save = h('button', { class: 'primary' }, 'Simpan');
  const saveInfo = note();
  const look = h('form', { class: 'card' }, h('h2', {}, 'Tampilan'), h('label', {}, 'Posisi notifikasi donasi', position), h('label', {}, 'Link donasi yang tampil di siaran', link), save, saveInfo);
  look.onsubmit = run(save, saveInfo, () => app.act('settings', { position: position.value, link: link.value }));
  return [h('div', { class: 'cards' },
    h('section', { class: 'card' }, h('h2', {}, 'Pasang di OBS'), h('p', {}, 'Link ini rahasia. Jangan diperlihatkan saat berbagi layar.'), h('div', { class: 'row' }, copy(url, 'Salin link overlay'), h('button', { type: 'button', onclick: () => open(url(), '_blank', 'noopener') }, 'Lihat overlay')),
      h('ol', {}, ['Di panel Sources, tekan +, lalu pilih Browser.', 'Tempel link overlay di kolom URL.', 'Isi Width 1920 dan Height 1080.', 'Centang Control audio via OBS.', 'Pastikan Shutdown source when not visible tidak dicentang.', 'Letakkan source ini di urutan paling atas.', 'Supaya kamu ikut mendengar, buka Advanced Audio Properties dan pilih Monitor and Output.'].map((t) => h('li', {}, t))), test, info),
    look,
    h('section', { class: 'card' }, h('h2', {}, 'Link bocor?'), h('p', {}, 'Ganti linknya, dan link lama langsung tidak berlaku.'), h('div', { class: 'row' }, rotate, hooks)))];
}

function sound(app) {
  let slot = 0;
  let file = null;
  let moving = false;
  let audio = null;
  const heading = h('h2');
  const slots = h('div', { class: 'slots' });
  const panel = h('h2');
  const picker = h('input', { type: 'file', accept: 'audio/*' });
  const title = h('input', { maxlength: 18, placeholder: 'Tepuk tangan' });
  const listen = h('button', { type: 'button' }, 'Dengarkan');
  const move = h('button', { type: 'button', 'aria-pressed': 'false' }, 'Pindahkan');
  const remove = h('button', { type: 'button' }, 'Hapus');
  const save = h('button', { class: 'primary' }, 'Simpan');
  const info = note();
  const silence = () => {
    audio?.pause();
    audio = null;
  };
  const current = () => app.state.sounds[slot];

  function draw() {
    heading.textContent = `Sound (${app.state.sounds.slice(0, 8).filter(Boolean).length} dari 8)`;
    slots.replaceChildren(...app.state.sounds.map((s, i) => h('button', { type: 'button', class: i === 8 && 'wide', style: s && `background:${s.color}`, 'aria-pressed': String(i === slot), onclick: () => pick(i) },
      h('small', {}, i === 8 ? 'Saat donasi masuk' : `Tombol ${i + 1}`), s?.title ?? (i === 8 ? 'Tanpa suara' : 'Kosong'))));
    panel.textContent = slot === 8 ? 'Sound saat donasi masuk' : `Tombol ${slot + 1}`;
    listen.hidden = remove.hidden = !current() && !file;
    move.hidden = slot === 8 || !current();
  }
  function select(i, message = '') {
    silence();
    slot = i;
    file = null;
    moving = false;
    picker.value = '';
    title.value = current()?.title ?? '';
    move.setAttribute('aria-pressed', 'false');
    say(info, message);
    draw();
  }
  async function pick(i) {
    if (!moving) return select(i);
    if (i === 8) return say(info, 'Pilih tombol 1 sampai 8 sebagai tujuan.', true);
    if (i === slot) return select(i);
    try {
      await app.act('sound-move', { slot, to: i });
      select(i, `Dipindah ke tombol ${i + 1}.`);
    } catch (error) {
      say(info, error.message, true);
    }
  }
  picker.onchange = () => {
    const chosen = picker.files[0];
    if (!chosen) return;
    if (chosen.size > 3 * 1024 * 1024) {
      picker.value = '';
      return say(info, 'File terlalu besar. Maksimal 3 MB.', true);
    }
    file = chosen;
    title.value ||= chosen.name.replace(/\.[^.]+$/, '').slice(0, 18);
    say(info, 'Dengarkan dulu, lalu simpan.');
    draw();
  };
  listen.onclick = () => {
    if (audio) return silence();
    audio = new Audio(file ? URL.createObjectURL(file) : current().url);
    audio.onended = silence;
    audio.play().catch(() => {
      silence();
      say(info, 'File ini tidak bisa diputar. Coba MP3 atau WAV.', true);
    });
  };
  move.onclick = () => {
    moving = !moving;
    move.setAttribute('aria-pressed', String(moving));
    say(info, moving ? 'Pilih tombol tujuan. Kalau sudah terisi, keduanya bertukar tempat.' : '');
  };
  remove.onclick = run(remove, info, async () => {
    if (!current()) {
      select(slot);
      return '';
    }
    if (!confirm('Hapus sound ini?')) return '';
    await app.act('sound-delete', { slot });
    select(slot);
    return 'Sound dihapus.';
  });
  const form = h('form', { class: 'card' }, panel, h('label', {}, 'File sound, maksimal 3 MB', picker), h('label', {}, 'Judul', title), h('div', { class: 'row' }, listen, move, remove), save, info);
  form.onsubmit = run(save, info, async () => {
    if (!file && !current()) throw new Error('Pilih file sound dulu.');
    if (file) app.set(await api(`sound/${slot}?title=${encodeURIComponent(title.value)}`, undefined, { method: 'PUT', headers: { 'content-type': file.type || 'audio/mpeg' }, body: file }));
    else await app.act('sound-title', { slot, title: title.value });
    select(slot);
  });
  select(0);
  return [h('div', { class: 'cards' }, h('section', { class: 'card' }, heading, slots), form), draw, silence];
}

function report() {
  const box = h('div', { class: 'cards' }, h('p', { class: 'muted' }, 'Memuat laporan…'));
  api('report').then(({ sessions }) => {
    if (!sessions.length) return box.replaceChildren(h('p', {}, 'Belum ada laporan. Laporan pertama muncul setelah sesi live dimulai.'));
    const fact = (name, value) => h('div', {}, h('dt', {}, name), h('dd', {}, value));
    box.replaceChildren(...sessions.map((s) => h('section', { class: 'card' },
      h('h2', {}, new Date(s.started).toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'short' })),
      !s.ended && h('p', { class: 'good' }, 'Sedang live'),
      h('dl', { class: 'facts' }, fact('Durasi', duration((s.ended ?? Date.now()) - s.started)), fact('Donasi', rupiah(s.donations.reduce((n, d) => n + d.amount, 0))), fact('Komentar', s.comments.toLocaleString('id-ID')), fact('Puncak YouTube', s.youtube_peak.toLocaleString('id-ID')), fact('Puncak TikTok', s.tiktok_peak.toLocaleString('id-ID'))),
      s.donations.length > 0 && h('ul', { class: 'list' }, s.donations.map((d) => h('li', {}, h('span', {}, `${PLATFORM[d.src]} (${d.count})`), h('span', {}, rupiah(d.amount))))),
      s.top.length > 0 && h('div', {}, h('p', { class: 'muted' }, 'Donatur teratas'), h('ul', { class: 'list' }, s.top.map((t) => h('li', {}, h('span', {}, t.name), h('span', {}, rupiah(t.amount)))))))));
  }).catch((error) => box.replaceChildren(h('p', { class: 'bad' }, error.message)));
  return [box];
}

export function settings(app, root, tab) {
  const active = TABS[tab] ? tab : 'akun';
  const [content, update, close] = { akun: accounts, donasi: donations, overlay, sound, laporan: report }[active](app);
  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'top' }, round(icon('back'), 'Kembali', () => (location.hash = '')), h('h1', {}, 'Pengaturan')),
    h('nav', { class: 'tabs', 'aria-label': 'Bagian pengaturan' }, Object.entries(TABS).map(([key, label]) => h('button', { type: 'button', 'aria-current': key === active && 'page', onclick: () => (location.hash = `#/pengaturan/${key}`) }, label))),
    content));
  return { update, close };
}
