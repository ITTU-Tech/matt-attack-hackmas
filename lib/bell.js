// Matt acts on his own: you say when you leave, and he messages you if the check is not done.
// Nobody types a phone number or an address. You open the chat with a one-time code, so he can only write to people who asked.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { ITEMS, MODES } from './rules.js';
import { parse, reply, openText, when } from './say.js';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const BEFORE = 15 * MIN, AFTER = 10 * MIN; // the clock ticks every 5 minutes, so the first message comes 10 to 15 minutes early
const FRESH = 3 * HOUR; // a check counts for this leaving time if it ended at most this long before it

const clock = (ms, tz) => when(ms, tz, ms).slice(-5);
// The same time on the next day's clock, also when summer time starts or ends.
function tomorrow(at, tz) {
  const [h, m] = clock(at, tz).split(':').map(Number);
  const [h2, m2] = clock(at + DAY, tz).split(':').map(Number);
  let off = h * 60 + m - (h2 * 60 + m2);
  if (off > 720) off -= 1440; else if (off < -720) off += 1440;
  return at + DAY + off * MIN;
}

export function createBell({ root, store, call, now = Date.now, url }) {
  const file = path.join(root, 'bells.json');
  const read = () => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; return { offset: 0, homes: {} }; } };
  // Read, change and write in one go, with nothing awaited in between: two requests cannot lose each other's change.
  const change = (fn) => {
    const all = read();
    const out = fn(all);
    mkdirSync(root, { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(all));
    renameSync(`${file}.tmp`, file);
    return out;
  };
  const edit = (home, fields) => change((all) => { if (all.homes[home]) Object.assign(all.homes[home], fields); });
  const forget = (home) => change((all) => { delete all.homes[home]; });
  const state = (home) => { const h = read().homes[home]; return { linked: !!h?.chat, at: h?.at ?? null, daily: !!h?.daily }; };

  async function send(home, chat, text) {
    try { await call('sendMessage', { chat_id: chat, text, link_preview_options: { is_disabled: true } }); return true; } catch (e) {
      console.error(e.message);
      if (e.status === 403 && home) forget(home); // you blocked him, so he stops
      return false;
    }
  }

  async function hear({ message: m }) {
    if (m?.chat?.type !== 'private' || typeof m.text !== 'string') return;
    const chat = m.chat.id;
    const code = /^\/start ([a-f0-9]{16})$/.exec(m.text)?.[1];
    if (code) {
      const ok = change((all) => {
        const home = Object.keys(all.homes).find((k) => all.homes[k].code === code && now() - all.homes[k].codeAt < HOUR);
        if (!home) return false;
        for (const [k, h] of Object.entries(all.homes)) if (h.chat === chat && k !== home) delete all.homes[k]; // one chat, one home
        Object.assign(all.homes[home], { chat, code: null });
        return true;
      });
      return send(null, chat, ok ? 'Hello! I am Matt. I worry. Go back to the page and tell me when you leave. You can also ask me here: "Did I turn off the stove?" Send /stop and I stop.' : `That code is too old or was used already. Get a new one at ${url}`);
    }
    const [home, h] = Object.entries(read().homes).find(([, v]) => v.chat === chat) ?? [];
    if (!home) return send(null, chat, `I don't know you yet. Open ${url} and tap Connect Telegram.`);
    if (/^\/stop\b/.test(m.text)) { forget(home); return send(null, chat, 'OK. I stop writing. I will worry quietly.'); }
    const about = parse(m.text);
    const trips = new Map([[undefined, await store.latest(home)]]);
    for (const t of about.topics) trips.set(t.item, await store.latest(home, t.item));
    const a = reply(about, (item) => trips.get(item), { tz: h.tz, now: now() });
    const jpeg = a.photos[0] && await store.photo(home, a.photos[0].trip, a.photos[0].photo);
    if (jpeg && a.text.length < 1000) try { return await call('sendPhoto', { chat_id: chat, caption: a.text, photo: jpeg }); } catch (e) { console.error(e.message); }
    return send(home, chat, a.text);
  }

  async function listen() {
    let news;
    try { news = await call('getUpdates', { offset: read().offset, timeout: 0, allowed_updates: ['message'] }); } catch (e) { return console.error(e.message); }
    for (const u of news) {
      change((all) => { all.offset = u.update_id + 1; }); // first, so a message that breaks something is not read forever
      try { await hear(u); } catch (e) { console.error('message failed:', e); }
    }
  }

  async function worry() {
    for (const [home, h] of Object.entries(read().homes)) {
      if (!h.chat || !h.at) continue;
      const t = now();
      if (t < h.at - BEFORE) continue;
      const trip = await store.latest(home);
      const recent = trip && trip.startedAt >= h.at - FRESH ? trip : null;
      const late = t >= h.at + AFTER;
      if (!recent?.finishedAt && t < h.at + HOUR && (late || !h.warned)) {
        const at = clock(h.at, h.tz);
        const what = recent?.frames ? `and your check isn't finished. ${openText(recent)}` : `and you haven't shown me anything. ${MODES[h.mode ?? 'home'].map((k) => (k === 'things' ? 'Your things?' : `The ${ITEMS[k].label === 'AC' ? 'AC' : ITEMS[k].label.toLowerCase()}?`)).join(' ')}`;
        if (!await send(home, h.chat, late ? `MATT ATTACK! It's past ${at}, ${what} If you already left, ask someone at home to look.` : `You leave at ${at} ${what} Show me before you go: ${url}`)) continue;
      }
      edit(home, late ? { at: h.daily ? next(h, t) : null, warned: false } : { warned: true });
    }
  }
  const next = (h, t) => { let at = h.at; do at = tomorrow(at, h.tz); while (at <= t); return at; };

  let running = null;
  let name = null;
  return {
    state, forget,
    // One round at a time: a second caller waits for the first round instead of sending everything twice.
    tick: () => running ??= (async () => { await listen(); await worry(); })().finally(() => { running = null; }),
    async pair(home) {
      name ??= (await call('getMe')).username;
      const code = randomBytes(8).toString('hex');
      change((all) => { all.homes[home] = { ...all.homes[home], code, codeAt: now() }; });
      return { url: `https://t.me/${name}?start=${code}` };
    },
    set(home, { at, daily, tz, mode }) {
      const bad = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
      if (!read().homes[home]?.chat) bad('Connect Telegram first.');
      if (typeof at !== 'number' || !(at > now()) || at > now() + 7 * DAY) bad('Pick a time in the next week.');
      let zone = String(tz).slice(0, 60);
      try { new Intl.DateTimeFormat('en-GB', { timeZone: zone }); } catch { zone = 'UTC'; }
      edit(home, { at, daily: daily === true, tz: zone, mode: Object.hasOwn(MODES, mode ?? '') ? mode : 'home', warned: false });
      return state(home);
    },
    cancel(home) { edit(home, { at: null, daily: false, warned: false }); return state(home); },
  };
}
