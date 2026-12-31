import test from 'node:test';
import assert from 'node:assert/strict';
import { MODES, newTrip, applySightings, markDone, verdict, needOf } from '../lib/rules.js';
import { clean } from '../lib/vision.js';

const see = (t, item, state, n = 1) => applySightings(t, [{ item, state, note: 'x' }], { now: n, photo: `${item}-${n}.jpg` });
const clear = (t, item) => { see(t, item, 'safe', 1); return see(t, item, 'safe', 2); };

test('one safe frame is not enough, two in a row are', () => {
  const t = newTrip('a', 0);
  assert.deepEqual(see(t, 'stove', 'safe'), []);
  assert.equal(t.items.stove.status, 'checking');
  assert.equal(see(t, 'stove', 'safe', 2)[0].type, 'ok');
});
test('one unsafe frame panics once, even after the item was cleared', () => {
  const t = newTrip('a', 0);
  clear(t, 'iron');
  assert.equal(see(t, 'iron', 'unsafe', 3)[0].type, 'panic');
  assert.deepEqual(see(t, 'iron', 'unsafe', 4), []);
  assert.equal(verdict(t).go, false);
});
test('an unclear look never clears a problem', () => {
  const t = newTrip('a', 0);
  see(t, 'iron', 'unsafe'); see(t, 'iron', 'safe', 2); see(t, 'iron', 'unsure', 3); see(t, 'iron', 'unsure', 3); see(t, 'iron', 'safe', 4);
  assert.equal(t.items.iron.status, 'unsafe');
  assert.equal(see(t, 'iron', 'safe', 5)[0].type, 'fixed');
});
test('skipped items block leaving', () => {
  const t = newTrip('a', 0);
  for (const k of MODES.home.filter((k) => k !== 'window')) clear(t, k);
  assert.deepEqual(verdict(t), { go: false, unsafe: [], unclear: [], skipped: ['window'] });
  clear(t, 'window');
  assert.equal(verdict(t).go, true);
});
test('AI replies are cleaned: unknown items dropped, worse state wins', () => {
  assert.deepEqual(clean({ sightings: [{ item: 'cat', state: 'safe' }, { item: 'door', state: 'safe', note: 'a' }, { item: 'door', state: 'unsafe', note: 'b' }, { item: 'iron', state: 'great' }] }),
    [{ item: 'door', state: 'unsafe', note: 'b' }]);
  assert.deepEqual(clean(null), []);
});

const left = (t, things, n = 1) => applySightings(t, [{ item: 'things', state: 'unsafe', note: 'x', things }], { now: n, photo: `things-${n}.jpg` });
test('hotel: each forgotten thing panics once and only your tap clears it', () => {
  const t = newTrip('h', 0, 'hotel');
  assert.deepEqual(left(t, ['shoes'])[0].kinds, ['shoes']);
  assert.deepEqual(left(t, ['shoes', 'passport'], 2)[0].kinds, ['passport']);
  assert.deepEqual(left(t, ['shoes'], 3), []);
  clear(t, 'things');
  assert.equal(t.items.things.status, 'unsafe');
  assert.equal(markDone(t, 'shoes', 5), true);
  assert.equal(markDone(t, 'shoes', 6), false);
  assert.deepEqual(verdict(t).unsafe, ['things']);
  markDone(t, 'passport', 7);
  assert.equal(t.items.things.status, 'ok');
  assert.equal(left(t, ['charger'], 8)[0].type, 'panic');
  for (const k of ['cat', 'toString', '__proto__', '']) assert.equal(markDone(t, k, 9), false);
});
test('hotel: a dark lamp does not clear a lit one, and a second lit lamp panics again', () => {
  const t = newTrip('h', 0, 'hotel');
  see(t, 'light', 'unsafe'); clear(t, 'light');
  assert.equal(t.items.light.status, 'unsafe');
  markDone(t, 'light', 3);
  assert.equal(see(t, 'light', 'unsafe', 4)[0].type, 'panic');
});
test('hotel: the AC clears by looking, and only hotel items count', () => {
  const t = newTrip('h', 0, 'hotel');
  see(t, 'ac', 'unsafe'); see(t, 'ac', 'safe', 2);
  assert.equal(see(t, 'ac', 'safe', 3)[0].type, 'fixed');
  assert.deepEqual(see(t, 'stove', 'unsafe'), []);
  assert.deepEqual(verdict(t).skipped, ['light', 'things']);
});
test('hotel AI replies are cleaned: unknown things dropped, lists joined', () => {
  assert.deepEqual(clean({ sightings: [{ item: 'things', state: 'unsafe', note: 'a', things: ['shoes', 'dragon'] }, { item: 'things', state: 'unsafe', note: 'b', things: ['bag'] }, { item: 'stove', state: 'safe' }] }, 'hotel'),
    [{ item: 'things', state: 'unsafe', note: 'a', things: ['shoes', 'bag'] }]);
  assert.deepEqual(clean({ sightings: [{ item: 'things', state: 'unsafe', note: '' }] }, 'hotel')[0].things, ['other']);
});
test('one blurred look between two clear ones does not start the count again', () => {
  const t = newTrip('h', 0, 'hotel');
  see(t, 'ac', 'unsafe'); see(t, 'ac', 'safe', 2); see(t, 'ac', 'unsure', 3);
  assert.equal(t.items.ac.status, 'unsafe');
  assert.equal(see(t, 'ac', 'safe', 4)[0].type, 'fixed');
});
test('he says which part he needs, and only that', () => {
  const t = newTrip('a', 0);
  const unsure = (need, now) => applySightings(t, [{ item: 'stove', state: 'unsure', need }], { now, photo: null });
  assert.equal(unsure('Show me the right knob too', 1)[0].need, 'Show me the right knob too.');
  assert.deepEqual(unsure('Show me the left knob', 900), []);
  assert.equal(unsure('Show me the left knob', 9000)[0].need, 'Show me the left knob.');
  for (const bad of ['You can leave now', 'Show me that it is safe', 'Show me <b>x</b>', 'Show me http://x.y/z', '', null, 'Show me ' + 'a'.repeat(200)]) assert.equal(needOf(bad), '');
});
