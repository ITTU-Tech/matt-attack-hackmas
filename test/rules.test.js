import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_KEYS, newTrip, applySightings, verdict, answer, findItem } from '../lib/rules.js';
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
  see(t, 'iron', 'unsafe'); see(t, 'iron', 'safe', 2); see(t, 'iron', 'unsure', 3); see(t, 'iron', 'safe', 4);
  assert.equal(t.items.iron.status, 'unsafe');
  assert.equal(see(t, 'iron', 'safe', 5)[0].type, 'fixed');
});
test('skipped items block leaving', () => {
  const t = newTrip('a', 0);
  for (const k of ITEM_KEYS.filter((k) => k !== 'window')) clear(t, k);
  assert.deepEqual(verdict(t), { go: false, unsafe: [], unclear: [], skipped: ['window'] });
  clear(t, 'window');
  assert.equal(verdict(t).go, true);
});
test('answers come from the record', () => {
  const t = newTrip('a', 0);
  clear(t, 'stove'); see(t, 'iron', 'unsafe', 9);
  assert.equal(answer(t, 'Did I turn off the stove?').kind, 'yes');
  assert.equal(answer(t, 'did i unplug the IRON').kind, 'no');
  assert.equal(answer(t, 'are the windows shut').kind, 'notseen');
  assert.equal(answer(t, 'what about the cat').kind, 'unknown');
  assert.equal(answer(null, 'stove').kind, 'notrip');
  assert.equal(findItem('the environment'), null);
});
test('AI replies are cleaned: unknown items dropped, worse state wins', () => {
  assert.deepEqual(clean({ sightings: [{ item: 'cat', state: 'safe' }, { item: 'door', state: 'safe', note: 'a' }, { item: 'door', state: 'unsafe', note: 'b' }, { item: 'iron', state: 'great' }] }),
    [{ item: 'door', state: 'unsafe', note: 'b' }]);
  assert.deepEqual(clean(null), []);
});
