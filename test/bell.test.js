import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../lib/store.js';
import { createBell } from '../lib/bell.js';
import { newTrip, applySightings, finishTrip } from '../lib/rules.js';

const MIN = 60_000, HOUR = 60 * MIN;
function setup(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'bell-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const x = { now: Date.UTC(2026, 11, 31, 0, 0), sent: [], inbox: [], fail: null };
  const call = async (method, body) => {
    if (x.fail) throw Object.assign(new Error('nope'), { status: x.fail });
    if (method === 'getMe') return { username: 'MattBot' };
    if (method === 'getUpdates') return x.inbox.filter((u) => u.update_id >= (body.offset ?? 0));
    x.sent.push({ method, ...body });
    return {};
  };
  const store = createStore(root);
  const make = () => createBell({ root, store, call, now: () => x.now, url: 'https://matt.example' });
  Object.assign(x, { store, bell: make(), make, home: randomUUID(), text: () => x.sent.map((s) => s.text ?? s.caption) });
  x.write = (text, chat = 7) => x.inbox.push({ update_id: x.inbox.length + 1, message: { chat: { id: chat, type: 'private' }, text } });
  x.pair = async (chat = 7, home = x.home) => { const { url } = await x.bell.pair(home); x.write(`/start ${new URL(url).searchParams.get('start')}`, chat); await x.bell.tick(); x.sent.length = 0; };
  x.go = async (min) => { x.now += min * MIN; await x.bell.tick(); return x.text().splice(0); };
  x.clear = () => (x.sent.length = 0);
  return x;
}
test('he messages you before you leave, and again if you left without a check', async (t) => {
  const x = setup(t); await x.pair();
  x.bell.set(x.home, { at: x.now + HOUR, daily: false, tz: 'Asia/Jakarta' });
  await x.go(30); assert.equal(x.sent.length, 0);
  await x.go(16); assert.match(x.text()[0], /You leave at 08:00 and you haven't shown me anything.*stove/s);
  await x.go(5); assert.equal(x.sent.length, 1, 'once only');
  x.clear(); await x.go(20); assert.match(x.text()[0], /^MATT ATTACK!.*08:00/s);
  await x.go(5); assert.equal(x.sent.length, 1);
  assert.equal(x.bell.state(x.home).at, null);
});
test('a finished check keeps him quiet, an unfinished one is named', async (t) => {
  const x = setup(t); await x.pair();
  x.bell.set(x.home, { at: x.now + HOUR, daily: false, tz: 'UTC' });
  const trip = newTrip(randomUUID(), x.now);
  for (const i of [1, 2]) applySightings(trip, [{ item: 'stove', state: 'safe' }], { now: x.now + i, photo: null });
  trip.frames = 2; await x.store.save(x.home, trip);
  await x.go(50); assert.match(x.text()[0], /Not checked: the iron, the window and the door\./);
  x.clear(); finishTrip(trip, x.now, true); await x.store.save(x.home, trip);
  await x.go(30); assert.equal(x.sent.length, 0);
});
test('every day moves to tomorrow, and an old alarm is not sent late', async (t) => {
  const x = setup(t); await x.pair();
  const at = x.now + HOUR;
  x.bell.set(x.home, { at, daily: true, tz: 'Asia/Jakarta' });
  await x.go(50); x.clear(); await x.go(30);
  assert.equal(x.bell.state(x.home).at, at + 24 * HOUR);
  x.clear(); await x.go(24 * 60 * 3); assert.equal(x.sent.length, 0);
  assert.ok(x.bell.state(x.home).at > x.now);
});
test('summer time keeps the clock time', async (t) => {
  const x = setup(t); await x.pair();
  x.now = Date.UTC(2027, 2, 27, 6, 0); const at = Date.UTC(2027, 2, 27, 7, 0); // 08:00 in Berlin, clocks change the next night
  x.bell.set(x.home, { at, daily: true, tz: 'Europe/Berlin' });
  await x.go(50); await x.go(30);
  assert.equal(x.bell.state(x.home).at, Date.UTC(2027, 2, 28, 6, 0));
});
test('a failed message is tried again, a blocked chat is forgotten', async (t) => {
  const x = setup(t); await x.pair();
  x.bell.set(x.home, { at: x.now + 10 * MIN, daily: false, tz: 'UTC' });
  x.fail = 500; await x.go(1); x.fail = null; await x.go(1); assert.equal(x.sent.length, 1);
  x.fail = 403; await x.go(25); assert.equal(x.bell.state(x.home).linked, false);
});
test('you can ask him in the chat, and only about your own home', async (t) => {
  const x = setup(t); await x.pair();
  const other = randomUUID(); await x.pair(8, other);
  const trip = newTrip(randomUUID(), x.now); trip.frames = 2;
  for (const i of [1, 2]) applySightings(trip, [{ item: 'stove', state: 'safe' }], { now: x.now + i, photo: 'stove-2.jpg' });
  await x.store.save(x.home, trip); await x.store.savePhoto(x.home, trip.id, 'stove-2.jpg', Buffer.from('jpeg'));
  x.write('did i turn off the stove?'); await x.bell.tick();
  assert.equal(x.sent[0].method, 'sendPhoto'); assert.match(x.sent[0].caption, /^The stove was off/); assert.equal(x.sent[0].photo.toString(), 'jpeg');
  x.clear(); x.write('did i turn off the stove?', 8); await x.bell.tick(); assert.match(x.text()[0], /haven't shown me/);
  x.clear(); x.write('hello', 99); await x.bell.tick(); assert.match(x.text()[0], /don't know you/);
  x.clear(); x.write('/stop'); await x.bell.tick(); assert.equal(x.bell.state(x.home).linked, false);
});
test('a wrong or old code does not connect, and nothing is answered twice after a restart', async (t) => {
  const x = setup(t); await x.bell.pair(x.home); x.write('/start deadbeefdeadbeef'); await x.bell.tick();
  assert.equal(x.bell.state(x.home).linked, false);
  const { url } = await x.bell.pair(x.home); x.now += 2 * HOUR; x.write(`/start ${new URL(url).searchParams.get('start')}`); await x.bell.tick();
  assert.equal(x.bell.state(x.home).linked, false);
  x.clear(); await x.make().tick(); assert.equal(x.sent.length, 0);
});
test('bad times are refused and forgetting removes the alarm', async (t) => {
  const x = setup(t); await x.pair();
  for (const at of [NaN, x.now - 1, x.now + 8 * 24 * HOUR, '5', null]) assert.throws(() => x.bell.set(x.home, { at, tz: 'UTC' }));
  assert.throws(() => x.bell.set(randomUUID(), { at: x.now + HOUR, tz: 'UTC' }), /Connect/);
  x.bell.set(x.home, { at: x.now + HOUR, tz: 'nope' }); x.bell.forget(x.home);
  assert.deepEqual(x.bell.state(x.home), { linked: false, at: null, daily: false });
});
