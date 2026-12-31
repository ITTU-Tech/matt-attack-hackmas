import test from 'node:test';
import assert from 'node:assert/strict';
import { newTrip, applySightings, markDone, skipItem, finishTrip } from '../lib/rules.js';
import { parse, reply, endText, when } from '../lib/say.js';

const T = Date.UTC(2026, 11, 31, 11, 40); // Thursday 18:40 in Jakarta
const tz = 'Asia/Jakarta';
const see = (t, item, state, more = {}) => applySightings(t, [{ item, state, note: 'x', ...more }], { now: T, photo: `${item}-1.jpg` });
const clear = (t, ...items) => { for (const i of items) { see(t, i, 'safe'); see(t, i, 'safe'); } return t; };
const home = () => { const t = clear(newTrip('a', T), 'stove', 'door'); see(t, 'iron', 'unsafe'); return t; };
const hotel = () => { const t = newTrip('h', T, 'hotel'); see(t, 'things', 'unsafe', { things: ['shoes', 'phone'] }); markDone(t, 'phone', T); return t; };
const ask = (trip, q) => reply(parse(q), () => trip, { tz, now: T + 3600_000 }).text;
const topics = (q) => parse(q).topics.map((t) => t.kind ?? t.item).join(' ');

test('answers start with the fact, whichever way you ask', () => {
  for (const q of ['Did I turn off the stove?', 'is the stove on', 'did i leave the stove on??']) assert.match(ask(home(), q), /^The stove was off when you showed me today at 18:40\./, q);
  assert.match(ask(home(), 'did i unplug the iron'), /^The iron was plugged in the last time I saw it, today at 18:40\./);
  assert.match(ask(home(), 'are the windows shut'), /^You never showed me the window\./);
});
test('a shut door is never called locked', () => {
  for (const q of ['did I lock the door?', 'is the front door locked', 'did i lock up', 'did i shut the door']) {
    const a = ask(home(), q);
    assert.match(a, /^The door was shut.*I can't tell if it was locked\./, q);
    assert.doesNotMatch(a, /yes/i);
  }
});
test('the oven and the gas bottle are not answered with the stove', () => {
  assert.match(ask(home(), 'did I turn the oven off?'), /^I only look at the stove knobs, not the oven\./);
  assert.match(ask(home(), 'did i close the gas bottle'), /not the gas bottle\./);
  assert.match(ask(home(), 'is the gas off'), /not the gas valve\. The stove was off/);
  assert.equal(parse('did i unplug my curling iron').topics.length, 0);
});
test('typos, other words and two things in one question', () => {
  for (const [q, want] of [['did i turn off the stvoe', 'stove'], ['stoev off?', 'stove'], ['did i pack my chager', 'charger'], ['where is my pasport', 'passport'], ['did I pack my phone charger?', 'charger'],
    ['my trainers', 'shoes'], ['did i take my slippers', 'shoes'], ['stove and iron?', 'stove iron'], ['did I pack my phone and my charger', 'phone charger'], ['is the air conditioner off', 'ac'],
    ['did i leave my key by the door', 'keys door']]) assert.equal(topics(q), want, q);
  for (const q of ['is there a store at night', 'what about the table', 'the environment', 'who is that', '', 'what about the cat']) assert.equal(topics(q), '', q);
  assert.match(ask(home(), 'stove and iron?'), /^The stove was off.*The iron was plugged in/s);
});
test('big questions get a summary, not a promise', () => {
  for (const q of ['can I leave?', 'should I go back', 'did I leave anything on?', 'can i relax', 'What did I forget?', 'is everything off', 'did i forget something']) {
    const a = ask(home(), q);
    assert.match(a, /today at 18:40/, q);
    assert.match(a, /stove off, door shut/, q);
    assert.match(a, /Not checked: the window\./, q);
    assert.match(a, /Still wrong: the iron is plugged in\./, q);
    assert.doesNotMatch(a, /safe|yes/i, q);
  }
  assert.match(ask(null, 'can i leave'), /You haven't shown me anything yet/);
  assert.match(ask(clear(newTrip('a', T), 'stove', 'iron', 'window', 'door'), 'can i relax'), /Nothing looked wrong.*can't tell if the door was locked/s);
});
test('hotel things', () => {
  assert.match(ask(hotel(), 'did I pack my shoes?'), /^I saw your shoes still out today at 18:40, and you never told me you packed them\./);
  assert.match(ask(hotel(), 'did I pack my phone?'), /^You told me you packed your phone, today at 18:40\./);
  assert.match(ask(hotel(), 'did i pack my passport'), /^I didn't see your passport.*doesn't mean you packed it\./);
  assert.match(ask(hotel(), 'what did I forget'), /your shoes are still out/);
});
test('what you say is told apart from what he saw', () => {
  const t = hotel();
  assert.equal(skipItem(t, 'ac', T), true);
  assert.equal(skipItem(t, 'light', T), true);
  assert.match(ask(t, 'is the ac off'), /^You told me there was no AC\./);
  assert.match(ask(t, 'are the lights off'), /^You told me the lights were off.*didn't see it myself\./);
});
test('the ending says what was seen and what was not', () => {
  const t = home();
  finishTrip(t, T, true);
  assert.equal(t.cleared, false);
  assert.match(endText(t), /^OK, you are leaving anyway\. Still wrong: the iron is plugged in\. Not checked: the window\./);
  const ok = clear(newTrip('a', T), 'stove', 'iron', 'door');
  skipItem(ok, 'window', T); finishTrip(ok, T);
  assert.equal(ok.cleared, true);
  assert.match(endText(ok), /^Phew\. Go\. I saw: stove off, iron unplugged, door shut\. You told me: no window\./);
});
test('days are always in English and in your time zone', () => {
  assert.equal(when(T, tz, T + 60_000), 'today at 18:40');
  assert.equal(when(T, tz, T + 86_400_000), 'yesterday at 18:40');
  assert.equal(when(T, tz, T + 3 * 86_400_000), 'on Thursday at 18:40');
  assert.equal(when(T, tz, T + 9 * 86_400_000), 'on 31 December at 18:40');
  assert.equal(when(T, 'not/a zone', T), 'today at 11:40');
});
