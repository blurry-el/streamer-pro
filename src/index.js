export { Studio } from './studio.js';

// File di public/ dilayani langsung oleh Cloudflare. Sisanya diteruskan ke satu Durable Object,
// sehingga PC, HP, dan OBS selalu melihat keadaan yang sama.
export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!/^\/(api|hook|sound)\/|^\/ws$/.test(pathname)) return new Response('Tidak ditemukan', { status: 404 });
    return env.STUDIO.get(env.STUDIO.idFromName('studio')).fetch(request);
  },
};
