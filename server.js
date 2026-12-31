import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ITEMS, MODES, newTrip, applySightings, markDone, skipItem, verdict, finishTrip } from './lib/rules.js';
import { parse, reply, endText } from './lib/say.js';
import { createBell } from './lib/bell.js';
import { telegram } from './lib/telegram.js';
import { createStore } from './lib/store.js';
import { pickVision } from './lib/vision.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webmanifest': 'application/manifest+json' };
const UUID = /^[a-f0-9-]{36}$/;
const MAX_JPEG = 600_000;

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

async function body(req, limit) {
  const parts = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'That picture is too large.');
    parts.push(c);
  }
  return Buffer.concat(parts);
}

// Fly's proxy sets Fly-Client-IP (https://fly.io/docs/networking/request-headers/). The last X-Forwarded-For entry is the
// one the nearest proxy added; earlier ones can be made up. No header (a local run): null, and only the shared limits count.
function visitor(req) {
  const ip = (req.headers['fly-client-ip'] || req.headers['x-forwarded-for']?.split(',').at(-1) || '').trim();
  // One IPv6 connection owns a whole /64, so count that, not each address in it.
  return ip.includes(':') && !ip.includes('.') ? ip.split('::')[0].split(':').slice(0, 4).join(':') : ip || null;
}

export function createApp({ vision, store, bell = null, now = Date.now, maxFrames = 150, maxDaily = 300, maxLooksEach = 100, maxTripsEach = 40, maxTrips = 1000 }) {
  const busy = new Set();
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const full = 'Matt has looked at enough rooms for today. Try again tomorrow.';
  // Addresses are only counted in memory for the day, never saved.
  let counts = { day: '', seen: new Map() };
  const count = (key, max) => {
    if (counts.day !== today()) counts = { day: today(), seen: new Map() };
    const n = counts.seen.get(key) ?? 0;
    if (n >= max) throw new HttpError(429, full);
    counts.seen.set(key, n + 1);
  };
  const spend = (req) => {
    const who = visitor(req);
    if (who) count(`look ${who}`, maxLooksEach);
    if (!store.spend(today(), maxDaily)) throw new HttpError(429, full);
  };

  async function api(req, res, url) {
    let home = /(?:^|;\s*)home=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
    const send = (status, data) => { res.writeHead(status, headers); res.end(JSON.stringify(data)); };
    if (req.method !== 'GET' && req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) throw new HttpError(403, 'Wrong site.');
    if (!home) {
      home = randomUUID();
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      headers['set-cookie'] = `home=${home}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}`;
    }
    const [, , what, id, action, file] = url.pathname.split('/');
    const route = `${req.method} ${what ?? ''}${id ? '/:id' : ''}${action ? '/' + action : ''}`;

    if (route === 'GET items') return send(200, { items: ITEMS, modes: MODES });
    if (route === 'GET latest') return send(200, { trip: await store.latest(home) });
    if (route === 'GET ask') return send(200, await (async () => {
      const about = parse(url.searchParams.get('q'));
      const trips = new Map([[undefined, await store.latest(home)]]);
      for (const t of about.topics) trips.set(t.item, await store.latest(home, t.item));
      return reply(about, (item) => trips.get(item), { tz: url.searchParams.get('tz') ?? 'UTC', now: now() });
    })());
    if (route === 'DELETE home') { await store.forget(home); bell?.forget(home); return send(200, { ok: true }); }
    // Fly's clock calls this from inside the Sprite. Calling it more often changes nothing: every message is sent once.
    if (route === 'POST tick') { if (visitor(req)) throw new HttpError(404, 'Not found.'); await bell?.tick(); return send(200, { ok: true }); }
    if (route === 'GET bell') {
      if (bell && url.searchParams.has('wait')) { count(`ring ${visitor(req)}`, 2000); await bell.tick(); }
      return send(200, { on: !!bell, ...bell?.state(home) });
    }
    if (what === 'bell' && bell && req.method === 'POST') {
      count(`bell ${visitor(req)}`, 200);
      if (id === 'pair') return send(200, await bell.pair(home));
      if (id === 'off') return send(200, { on: true, ...bell.cancel(home) });
      let wish;
      try { wish = JSON.parse(await body(req, 1000)); } catch { throw new HttpError(400, 'Pick a time.'); }
      return send(200, { on: true, ...bell.set(home, wish ?? {}) });
    }
    if (route === 'POST trips') {
      const mode = url.searchParams.get('mode') ?? 'home';
      if (!Object.hasOwn(MODES, mode)) throw new HttpError(400, 'No such check.');
      const who = visitor(req);
      if (who) count(`trip ${who}`, maxTripsEach);
      count('trips', maxTrips);
      const trip = newTrip(randomUUID(), now(), mode);
      await store.save(home, trip);
      return send(201, { trip });
    }
    if (what === 'trips' && id && !UUID.test(id)) throw new HttpError(404, 'No such trip.');
    if (route === 'GET trips/:id/photo') {
      const jpeg = await store.photo(home, id, file ?? '');
      if (!jpeg) throw new HttpError(404, 'No such photo.');
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
      return res.end(jpeg);
    }
    if (['frame', 'finish', 'done', 'skip'].includes(action) && req.method === 'POST') {
      if (busy.has(id)) throw new HttpError(409, 'Matt is still looking at the last frame.');
      busy.add(id);
      try {
        const trip = await store.load(home, id);
        if (!trip) throw new HttpError(404, 'No such trip.');
        if (trip.finishedAt) throw new HttpError(409, 'This check is already finished.');
        if (action === 'finish') {
          const v = finishTrip(trip, now(), url.searchParams.has('anyway'));
          if (!trip.finishedAt) return send(200, { trip, verdict: v });
          await store.save(home, trip);
          return send(200, { trip, verdict: v, text: endText(trip) });
        }
        if (action === 'done' || action === 'skip') {
          if (!(action === 'done' ? markDone : skipItem)(trip, file ?? '', now())) throw new HttpError(404, 'Nothing to tick off.');
          await store.save(home, trip);
          return send(200, { trip, verdict: verdict(trip) });
        }
        const jpeg = await body(req, MAX_JPEG);
        if (jpeg.length < 100 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new HttpError(415, 'That is not a JPEG picture.');
        if (trip.frames >= maxFrames) throw new HttpError(429, 'This check is too long. Start a new one.');
        spend(req);
        const at = now();
        let sightings;
        try { sightings = await vision(jpeg, trip.mode); } catch (e) {
          console.error('vision failed:', e.message);
          throw new HttpError(502, 'Matt could not see that one. Hold still and keep going.');
        }
        trip.frames += 1;
        const name = (k) => `${k}-${trip.frames}.jpg`;
        const events = sightings.flatMap((s) => applySightings(trip, [s], { now: at, photo: name(s.item) }));
        for (const s of sightings) if (trip.items[s.item].photo === name(s.item)) await store.savePhoto(home, id, name(s.item), jpeg);
        await store.save(home, trip);
        return send(200, { trip, events, sightings, verdict: verdict(trip), ms: now() - at });
      } finally { busy.delete(id); }
    }
    throw new HttpError(404, 'Not found.');
  }

  async function page(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');
    const root = path.join(here, 'public');
    let name;
    try { name = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, 'Bad address.'); }
    const full = path.normalize(path.join(root, name === '/' ? 'index.html' : name));
    if (!full.startsWith(root + path.sep)) throw new HttpError(404, 'Not found.');
    let data;
    try { data = await readFile(full); } catch { throw new HttpError(404, 'Not found.'); }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(full)] ?? 'application/octet-stream',
      'cache-control': full.endsWith('.mp4') ? 'public, max-age=3600' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'camera=(self), microphone=()',
      'content-security-policy': "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
    });
    res.end(data);
  }

  return http.createServer(async (req, res) => {
    try {
      if (!URL.canParse(req.url, 'http://x')) throw new HttpError(400, 'Bad address.');
      const url = new URL(req.url, 'http://x');
      await (url.pathname.startsWith('/api/') ? api : page)(req, res, url);
    } catch (e) {
      const status = e.status ?? 500;
      if (status === 500) console.error(e);
      if (res.headersSent) return res.destroy();
      res.writeHead(status, { 'content-type': 'application/json', ...(status === 413 ? { connection: 'close' } : {}) });
      res.end(JSON.stringify({ error: status === 500 ? 'Something broke. Try again.' : e.message }));
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT || 8080);
  const maxDaily = Number(process.env.MATT_DAILY || 300);
  if (!Number.isInteger(maxDaily) || maxDaily < 0) throw new Error('MATT_DAILY must be a whole number');
  const root = process.env.MATT_DATA || path.join(here, 'data');
  const store = createStore(root);
  // MATT_TELEGRAM is the Telegram connector's gateway address. Without it, Matt simply does not offer messages.
  const bell = process.env.MATT_TELEGRAM ? createBell({ root, store, call: telegram(process.env.MATT_TELEGRAM), url: process.env.MATT_URL || `http://localhost:${port}` }) : null;
  createApp({ maxDaily, vision: pickVision(), store, bell })
    .listen(port, () => console.log(`Matt is worrying at http://localhost:${port}`));
}
