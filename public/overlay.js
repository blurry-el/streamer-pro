import { connect, h, PLATFORM, rupiah } from './ui.js';

// Dipasang di OBS sebagai Browser Source. Halaman ini hanya menampilkan dan tidak bisa mengubah pengaturan.
const $ = (selector) => document.querySelector(selector);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const obs = window.obsstudio;
const context = new AudioContext();
const buffers = new Map();
const queue = [];
let state;
let showing = false;
let playing = null;
let fresh = true;

const fit = () => ($('#stage').style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`);
addEventListener('resize', fit);
fit();

function fail(text) {
  $('#error').textContent = text;
  $('#error').hidden = false;
}

async function loadSounds() {
  for (const sound of state.sounds) {
    if (!sound || buffers.has(sound.url)) continue;
    try {
      buffers.set(sound.url, await context.decodeAudioData(await (await fetch(sound.url)).arrayBuffer()));
    } catch {
      console.error('Sound tidak bisa dibuka:', sound.title);
    }
  }
}

function play(sound, volume, onended) {
  const buffer = sound && buffers.get(sound.url);
  if (!buffer) return onended?.();
  context.resume();
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = buffer;
  gain.gain.value = volume;
  source.connect(gain).connect(context.destination);
  source.onended = () => onended?.();
  source.start();
  return { source, gain };
}

function stop() {
  if (!playing) return;
  playing.source.onended = null;
  playing.source.stop();
  playing = null;
}

function showGoal() {
  const { goal, link } = state;
  const box = $('#goal');
  box.hidden = !goal && !link;
  box.className = goal ? '' : 'link';
  $('#goal footer').textContent = link;
  $('#goal footer').hidden = !link;
  if (!goal) return;
  $('#goal h1').textContent = goal.title || 'Target donasi';
  $('#goal b').textContent = rupiah(goal.now);
  $('#goal p span').textContent = `dari ${rupiah(goal.amount)}`;
  $('#goal i').style.width = `${Math.min(100, (goal.now / goal.amount) * 100)}%`;
}

function showPinned(message) {
  $('#pinned').hidden = !message;
  if (!message) return;
  $('#pinned small').textContent = `${message.name} · ${PLATFORM[message.src]}${message.amount ? ` · ${rupiah(message.amount)}` : ''}`;
  $('#pinned p').textContent = message.text || message.gift || '';
}

async function showAlerts() {
  if (showing) return;
  showing = true;
  while (queue.length) {
    const { name, amount, text } = queue.shift();
    const alert = h('div', { class: `alert ${state.position}` },
      h('div', { class: 'box' }, h('p', {}, `${name} donasi `, h('b', {}, rupiah(amount))), text && h('p', { class: 'text' }, text)),
      h('img', { src: 'img/maskot-1.svg', alt: '' }), h('img', { src: 'img/maskot-2.svg', alt: '' }));
    $('#alerts').replaceChildren(alert);
    play(state.sounds[8], 1);
    await wait(6000);
    alert.classList.add('leave');
    await wait(400);
    alert.remove();
    await wait(300);
  }
  showing = false;
}

const token = location.hash.slice(1);
if (!token) fail('Link overlay tidak lengkap. Salin lagi dari dashboard.');
else {
  const socket = connect({
    token,
    onChange: (online) => { if (!online) fresh = true; },
    onDenied: () => fail('Link overlay sudah diganti. Salin link baru dari dashboard.'),
    onMessage(m) {
      if (m.type === 'state') {
        state = m.state;
        showGoal();
        showPinned(state.pinned);
        loadSounds();
        // OBS bisa saja sudah live sebelum overlay ini tersambung
        if (fresh) obs?.getStatus?.((status) => { if (status?.streaming && !state.session) socket.send({ type: 'streaming', on: true }); });
        fresh = false;
      }
      if (m.type === 'pinned') showPinned(m.pinned);
      if (m.type === 'donation') {
        queue.push(m.message);
        showAlerts();
      }
      if (m.type === 'play') {
        stop();
        playing = play(state.sounds[m.slot], m.volume, () => {
          playing = null;
          socket.send({ type: 'ended', play: m.play });
        }) ?? null;
      }
      if (m.type === 'stop') stop();
      if (m.type === 'volume' && playing) playing.gain.gain.value = m.volume;
    },
  });
  addEventListener('obsStreamingStarted', () => socket.send({ type: 'streaming', on: true }));
  addEventListener('obsStreamingStopped', () => socket.send({ type: 'streaming', on: false }));
}
