// Plain code decides. The AI only reports what it sees in a frame; it never decides that you may leave.
export const ITEMS = {
  stove: { label: 'Stove', ask: 'Show me the stove knobs.', panic: 'The stove is on!', ok: 'off', words: ['stove', 'cooker', 'hob', 'gas', 'oven', 'burner'] },
  iron: { label: 'Iron', ask: 'Show me the iron and its plug.', panic: 'The iron is still plugged in!', ok: 'unplugged', words: ['iron', 'plug'] },
  window: { label: 'Window', ask: 'Show me the window.', panic: 'The window is open!', ok: 'shut', words: ['window'] },
  door: { label: 'Door', ask: 'Show me the door.', panic: 'The door is open!', ok: 'shut', words: ['door'] },
};
export const ITEM_KEYS = Object.keys(ITEMS);
export const STATES = ['safe', 'unsafe', 'unsure'];
export const SAFE_NEEDED = 2; // one clear frame can be a fluke, so "safe" needs two in a row

export function newTrip(id, now) {
  const items = {};
  for (const k of ITEM_KEYS) items[k] = { status: 'unseen', streak: 0, note: '', photo: null, seenAt: null, wasUnsafe: false };
  return { id, startedAt: now, finishedAt: null, cleared: false, frames: 0, items };
}

// Applies one frame's sightings. Returns what Matt should react to.
export function applySightings(trip, sightings, { now, photo }) {
  const events = [];
  for (const s of sightings) {
    const it = trip.items[s.item];
    if (!it || !STATES.includes(s.state)) continue;
    const before = it.status;
    it.note = String(s.note ?? '').slice(0, 160);
    if (s.state === 'unsafe') {
      Object.assign(it, { status: 'unsafe', streak: 0, photo, seenAt: now, wasUnsafe: true });
      if (before !== 'unsafe') events.push({ type: 'panic', item: s.item, note: it.note });
    } else if (s.state === 'safe') {
      it.streak += 1;
      if (it.streak >= SAFE_NEEDED) {
        Object.assign(it, { status: 'ok', photo, seenAt: now });
        if (before !== 'ok') events.push({ type: before === 'unsafe' ? 'fixed' : 'ok', item: s.item });
      } else if (before === 'unseen') it.status = 'checking';
    } else {
      it.streak = 0;
      // An unclear look never clears a problem and never undoes a clear one.
      if (before === 'unseen' || before === 'checking') {
        it.status = 'unsure';
        events.push({ type: 'closer', item: s.item });
      }
    }
  }
  return events;
}

export function verdict(trip) {
  const of = (...st) => ITEM_KEYS.filter((k) => st.includes(trip.items[k].status));
  const unsafe = of('unsafe');
  const unclear = of('unsure', 'checking');
  const skipped = of('unseen');
  return { go: !unsafe.length && !unclear.length && !skipped.length, unsafe, unclear, skipped };
}

export function finishTrip(trip, now) {
  const v = verdict(trip);
  trip.finishedAt = now;
  trip.cleared = v.go;
  return v;
}

export function findItem(question) {
  const words = String(question).toLowerCase().match(/[a-z]+/g) ?? [];
  return ITEM_KEYS.find((k) => ITEMS[k].words.some((w) => words.includes(w) || words.includes(w + 's'))) ?? null;
}

// Answers from the saved record only. No AI here, so it cannot invent a memory.
export function answer(trip, question) {
  const item = findItem(question);
  if (!item) return { kind: 'unknown', item: null };
  if (!trip) return { kind: 'notrip', item };
  const it = trip.items[item];
  const kind = { ok: 'yes', unsafe: 'no', unseen: 'notseen' }[it.status] ?? 'unclear';
  return { kind, item, seenAt: it.seenAt, photo: it.photo, note: it.note };
}
