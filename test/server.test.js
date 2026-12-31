import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { createStore } from '../lib/store.js';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(200)]);
async function start(vision, opts = {}) {
  const app = createApp({ vision, store: createStore(await mkdtemp(path.join(os.tmpdir(), 'matt-'))), ...opts });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.address().port}`;
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const r = await fetch(base + p, { method, body, headers: { cookie, ...headers } });
    cookie ||= (r.headers.get('set-cookie') ?? '').split(';')[0];
    return { status: r.status, type: r.headers.get('content-type'), json: r.headers.get('content-type')?.includes('json') ? await r.json() : (await r.arrayBuffer(), null) };
  };
  return { app, base, call };
}
const see = (item, state) => [{ item, state, note: 'n' }];

test('a walk: panic, fix, skipped item, then go, then ask with photo', async (t) => {
  const script = [see('iron', 'unsafe'), see('iron', 'safe'), see('iron', 'safe'), ...['stove', 'door'].flatMap((k) => [see(k, 'safe'), see(k, 'safe')]), see('window', 'safe'), see('window', 'safe')];
  const { app, call } = await start(async () => script.shift());
  t.after(() => app.close());
  const id = (await call('POST', '/api/trips')).json.trip.id;
  const frame = () => call('POST', `/api/trips/${id}/frame`, JPEG);
  assert.equal((await frame()).json.events[0].type, 'panic');
  await frame();
  assert.equal((await frame()).json.events[0].type, 'fixed');
  for (let i = 0; i < 4; i++) await frame();
  assert.deepEqual((await call('POST', `/api/trips/${id}/finish`)).json.verdict.skipped, ['window']);
  await frame(); await frame();
  assert.equal((await call('POST', `/api/trips/${id}/finish`)).json.verdict.go, true);
  assert.equal((await frame()).status, 409);
  const a = (await call('GET', '/api/ask?q=' + encodeURIComponent('did I unplug the iron?'))).json;
  assert.match(a.text, /^The iron was unplugged when you showed me today at/);
  assert.equal((await call('GET', `/api/trips/${id}/photo/${a.photos[0].photo}`)).type, 'image/jpeg');
  // another visitor cannot see this home
  assert.equal((await call('GET', `/api/trips/${id}/photo/${a.photos[0].photo}`, undefined, { cookie: 'home=00000000-0000-4000-8000-000000000000' })).status, 404);
  assert.equal((await call('DELETE', '/api/home')).status, 200);
  assert.equal((await call('GET', '/api/latest')).json.trip, null);
});
test('a failed look changes nothing and says so', async (t) => {
  const { app, call } = await start(async () => { throw new Error('down'); });
  t.after(() => app.close());
  const id = (await call('POST', '/api/trips')).json.trip.id;
  assert.equal((await call('POST', `/api/trips/${id}/frame`, JPEG)).status, 502);
  const v = (await call('POST', `/api/trips/${id}/finish`)).json.verdict;
  assert.equal(v.go, false);
  assert.equal(v.skipped.length, 4);
});
test('bad input, limits, other sites and path tricks are refused', async (t) => {
  const { app, call } = await start(async () => [], { maxDaily: 1 });
  t.after(() => app.close());
  const id = (await call('POST', '/api/trips')).json.trip.id;
  const f = `/api/trips/${id}/frame`;
  assert.equal((await call('POST', f, 'hello')).status, 415);
  assert.equal((await call('POST', f, JPEG, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await call('POST', f, JPEG)).status, 200);
  assert.equal((await call('POST', f, JPEG)).status, 429);
  assert.equal((await call('GET', '/..%2fpackage.json')).status, 404);
  assert.equal((await call('GET', `/api/trips/${id}/photo/trip.json`)).status, 404);
  assert.equal((await call('POST', '/api/trips/nope/frame', JPEG)).status, 404);
});
test('two frames at once: the second waits its turn', async (t) => {
  let open;
  const gate = new Promise((r) => (open = r));
  const { app, call } = await start(async () => { await gate; return []; });
  t.after(() => app.close());
  const id = (await call('POST', '/api/trips')).json.trip.id;
  const first = call('POST', `/api/trips/${id}/frame`, JPEG);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await call('POST', `/api/trips/${id}/frame`, JPEG)).status, 409);
  open();
  assert.equal((await first).status, 200);
});
test('hotel: panic, tap, go, and the home check is still remembered', async (t) => {
  const things = [{ item: 'things', state: 'unsafe', note: 'n', things: ['shoes'] }];
  const script = [see('stove', 'safe'), see('stove', 'safe'), [...things, ...see('light', 'unsafe')], see('ac', 'safe'), see('ac', 'safe')];
  const modes = [];
  const { app, call } = await start(async (_, mode) => { modes.push(mode); return script.shift(); });
  t.after(() => app.close());
  const home = (await call('POST', '/api/trips')).json.trip.id;
  for (let i = 0; i < 2; i++) await call('POST', `/api/trips/${home}/frame`, JPEG);
  assert.equal((await call('POST', '/api/trips?mode=castle')).status, 400);
  const id = (await call('POST', '/api/trips?mode=hotel')).json.trip.id;
  for (let i = 0; i < 3; i++) await call('POST', `/api/trips/${id}/frame`, JPEG);
  assert.deepEqual(modes, ['home', 'home', 'hotel', 'hotel', 'hotel']);
  assert.deepEqual((await call('POST', `/api/trips/${id}/finish`)).json.verdict.unsafe, ['light', 'things']);
  assert.equal((await call('POST', `/api/trips/${id}/done/dragon`)).status, 404);
  for (const k of ['light', 'shoes']) assert.equal((await call('POST', `/api/trips/${id}/done/${k}`)).status, 200);
  assert.equal((await call('POST', `/api/trips/${id}/finish`)).json.verdict.go, true);
  const a = (await call('GET', '/api/ask?q=my+shoes')).json;
  assert.match(a.text, /^You told me you packed your shoes/);
  assert.equal((await call('GET', `/api/trips/${id}/photo/${a.photos[0].photo}`)).status, 200);
  assert.equal((await call('GET', '/api/ask?q=stove')).json.text.startsWith('The stove was off'), true);
});

test('the daily limit survives a restart and starts again the next day', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'matt-'));
  assert.equal(createStore(root).spend('2027-01-01', 2), true);
  assert.equal(createStore(root).spend('2027-01-01', 2), true);
  assert.equal(createStore(root).spend('2027-01-01', 2), false);
  assert.equal(createStore(root).spend('2027-01-02', 2), true);
});

test('one address cannot use up the day for everyone, even without cookies', async (t) => {
  const { app, base, call } = await start(async () => [], { maxLooksEach: 2, maxTripsEach: 3, maxTrips: 5 });
  t.after(() => app.close());
  const from = (ip) => ({ 'fly-client-ip': ip });
  const fresh = (headers) => fetch(`${base}/api/trips`, { method: 'POST', headers }).then((r) => r.status);
  const id = (await call('POST', '/api/trips', undefined, from('1.1.1.1'))).json.trip.id;
  const look = (headers) => call('POST', `/api/trips/${id}/frame`, JPEG, headers);
  assert.equal((await look(from('1.1.1.1'))).status, 200);
  assert.equal((await look(from('1.1.1.1'))).status, 200);
  assert.equal((await look(from('1.1.1.1'))).status, 429);
  assert.equal((await look({ ...from('1.1.1.1'), 'x-forwarded-for': '9.9.9.9' })).status, 429); // a made-up address does not help
  assert.equal((await look(from('2.2.2.2'))).status, 200);
  assert.equal(await fresh(from('1.1.1.1')), 201);
  assert.equal(await fresh(from('1.1.1.1')), 201);
  assert.equal(await fresh(from('1.1.1.1')), 429);
  assert.equal(await fresh({ 'x-forwarded-for': '5.5.5.5, 1.1.1.1' }), 429);
  assert.equal(await fresh(from('2a01:4f8:1:2::1')), 201);
  assert.equal(await fresh({}), 201);
  assert.equal(await fresh({}), 429); // the shared cap
});

test('one IPv6 connection counts once, and the count starts again the next day', async (t) => {
  let at = Date.parse('2027-01-01T10:00:00Z');
  const { app, call } = await start(async () => [], { maxTripsEach: 1, now: () => at });
  t.after(() => app.close());
  const make = (ip) => call('POST', '/api/trips', undefined, { 'fly-client-ip': ip }).then((r) => r.status);
  assert.equal(await make('2a01:4f8:1:2::1'), 201);
  assert.equal(await make('2a01:4f8:1:2:9:9:9:9'), 429);
  assert.equal(await make('2a01:4f8:1:3::1'), 201);
  at += 24 * 3600_000;
  assert.equal(await make('2a01:4f8:1:2::1'), 201);
});

test('a broken address is refused, not an error', async (t) => {
  const { app, call } = await start(async () => []);
  t.after(() => app.close());
  assert.equal((await call('GET', '/%')).status, 400);
});

test('you can say there is no such thing here, and leave anyway', async (t) => {
  const { app, call } = await start(async () => see('stove', 'unsafe'));
  t.after(() => app.close());
  const id = (await call('POST', '/api/trips')).json.trip.id;
  await call('POST', `/api/trips/${id}/frame`, JPEG);
  assert.equal((await call('POST', `/api/trips/${id}/skip/iron`)).json.trip.items.iron.status, 'none');
  for (const k of ['stove', 'door', 'cat', 'toString']) assert.equal((await call('POST', `/api/trips/${id}/skip/${k}`)).status, 404, k);
  assert.equal((await call('POST', `/api/trips/${id}/finish`)).json.text, undefined);
  const end = (await call('POST', `/api/trips/${id}/finish?anyway`)).json;
  assert.equal(end.trip.cleared, false);
  assert.match(end.text, /Still wrong: the stove is on\. Not checked: the window and the door\. You told me: no iron\./);
  assert.equal((await call('POST', `/api/trips/${id}/finish?anyway`)).status, 409);
});
test('messages: off without a connector, and the clock cannot be rung from outside', async (t) => {
  const plain = await start(async () => []);
  t.after(() => plain.app.close());
  assert.deepEqual((await plain.call('GET', '/api/bell')).json, { on: false });
  assert.equal((await plain.call('POST', '/api/bell/pair')).status, 404);
  let ticks = 0;
  const bell = { tick: async () => { ticks++; }, state: () => ({ linked: false, at: null, daily: false }), set: () => { throw Object.assign(new Error('Pick a time in the next week.'), { status: 400 }); }, forget() {} };
  const { app, call } = await start(async () => [], { bell });
  t.after(() => app.close());
  assert.equal((await call('POST', '/api/tick', undefined, { 'fly-client-ip': '1.2.3.4' })).status, 404);
  assert.equal((await call('POST', '/api/tick')).status, 200);
  assert.equal(ticks, 1);
  for (const b of ['', 'x', '[]', 'null', '{}']) assert.equal((await call('POST', '/api/bell/set', b)).status, 400, b);
});
test('the Telegram connector gets plain requests, photos as files, and errors keep their number', async () => {
  const { telegram } = await import('../lib/telegram.js');
  const sent = [];
  let answer = { ok: true, result: { id: 1 } };
  const call = telegram('http://gateway/x/', async (url, o) => { sent.push([url, o]); return Response.json(answer, { status: answer.ok ? 200 : 403 }); });
  assert.deepEqual(await call('sendMessage', { chat_id: 7, text: 'hi' }), { id: 1 });
  assert.equal(sent[0][0], 'http://gateway/x/sendMessage');
  await call('sendPhoto', { chat_id: 7, caption: 'c', photo: Buffer.from('abc') });
  assert.equal(sent[1][1].body.get('caption'), 'c');
  assert.equal(await sent[1][1].body.get('photo').text(), 'abc');
  answer = { ok: false, description: 'blocked' };
  await assert.rejects(call('sendMessage', {}), { status: 403 });
});
