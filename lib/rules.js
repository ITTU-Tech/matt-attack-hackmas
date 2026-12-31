// Plain code decides. The AI only reports what it sees in a frame; it never decides that you may leave.
export const ITEMS = {
  stove: { label: 'Stove', ask: 'Show me the stove knobs.', panic: 'The stove is on!', ok: 'off', words: ['stove', 'cooker', 'hob', 'gas', 'oven', 'burner'] },
  iron: { label: 'Iron', ask: 'Show me the iron and its plug.', panic: 'The iron is still plugged in!', ok: 'unplugged', words: ['iron', 'plug'] },
  window: { label: 'Window', ask: 'Show me the window.', panic: 'The window is open!', ok: 'shut', words: ['window'] },
  door: { label: 'Door', ask: 'Show me the door.', panic: 'The door is open!', ok: 'shut', words: ['door'] },
  ac: { label: 'AC', ask: 'Show me the AC.', panic: 'The AC is still on!', ok: 'off', words: ['ac', 'aircon', 'conditioner', 'conditioning'] },
  light: { label: 'Lights', ask: 'Show me the lamps.', panic: 'The lights are still on!', ok: 'off', fix: 'Turn the lights off, then tap the button.', done: 'I turned the lights off', words: ['light', 'lamp'] },
  things: { label: 'Things', ask: 'Show me the bed, the desk and the floor.', panic: 'You forgot something!', ok: 'packed', fix: 'Pack it, then tap the button.', words: ['thing', 'stuff', 'belongings', 'anything', 'something', 'pack', 'packed'] },
};
// What a guest leaves behind. The words find it in a question later.
export const KINDS = {
  shoes: ['shoe', 'sneaker', 'sandal', 'boot'], bag: ['bag', 'backpack', 'purse'], clothes: ['clothes', 'jacket', 'shirt', 'coat', 'hat', 'sock'],
  passport: ['passport'], papers: ['paper', 'document', 'ticket', 'book'], wallet: ['wallet', 'card', 'money'], phone: ['phone'], laptop: ['laptop', 'tablet', 'computer'],
  charger: ['charger', 'cable', 'adapter'], keys: ['key'], glasses: ['glasses', 'sunglasses'], toiletries: ['toothbrush', 'toiletries', 'makeup'], other: [],
};
export const MODES = { home: ['stove', 'iron', 'window', 'door'], hotel: ['ac', 'light', 'things'] };
export const STATES = ['safe', 'unsafe', 'unsure'];
export const SAFE_NEEDED = 2; // one clear frame can be a fluke, so "safe" needs two in a row

export function newTrip(id, now, mode = 'home') {
  const items = {};
  for (const k of MODES[mode]) items[k] = { status: 'unseen', streak: 0, note: '', photo: null, seenAt: null, wasUnsafe: false };
  if (items.things) items.things.found = {};
  return { id, mode, startedAt: now, finishedAt: null, cleared: false, frames: 0, items };
}

// Applies one frame's sightings. Returns what Matt should react to.
export function applySightings(trip, sightings, { now, photo }) {
  const events = [];
  for (const s of sightings) {
    const it = trip.items[s.item];
    if (!it || !STATES.includes(s.state)) continue;
    const before = it.status;
    it.note = String(s.note ?? '').slice(0, 160);
    if (s.item === 'things' && s.state === 'unsafe') {
      const fresh = [...new Set(s.things)].filter((k) => KINDS[k] && !it.found[k]);
      it.streak = 0;
      if (!fresh.length) continue; // already reported, or you said it is packed
      for (const k of fresh) it.found[k] = { seenAt: now, photo, packedAt: null };
      Object.assign(it, { status: 'unsafe', photo, seenAt: now, wasUnsafe: true });
      events.push({ type: 'panic', item: 'things', kinds: fresh, note: it.note });
    } else if (s.state === 'unsafe') {
      Object.assign(it, { status: 'unsafe', streak: 0, photo, seenAt: now, wasUnsafe: true, told: false });
      if (before !== 'unsafe') events.push({ type: 'panic', item: s.item, note: it.note });
    } else if (s.state === 'safe') {
      it.streak += 1;
      if (ITEMS[s.item].fix && before === 'unsafe') continue; // one dark lamp or empty bed proves nothing about the rest: you tap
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

// You say a lamp is off or a thing is packed. Matt records that as your word, not as something he saw.
export function markDone(trip, key, now) {
  const { light, things } = trip.items;
  if (key === 'light' && light?.status === 'unsafe') {
    Object.assign(light, { status: 'ok', told: true, seenAt: now });
    return true;
  }
  const found = things?.found && Object.hasOwn(things.found, key) ? things.found[key] : null;
  if (!found || found.packedAt) return false;
  found.packedAt = now;
  if (Object.values(things.found).every((f) => f.packedAt)) Object.assign(things, { status: 'ok', told: true });
  return true;
}

export function verdict(trip) {
  const of = (...st) => Object.keys(trip.items).filter((k) => st.includes(trip.items[k].status));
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

const has = (list, words) => list.some((w) => words.includes(w) || words.includes(w + 's'));
export function findItem(question) {
  const words = String(question).toLowerCase().match(/[a-z]+/g) ?? [];
  const kind = Object.keys(KINDS).find((k) => has(KINDS[k], words)) ?? null;
  const item = Object.keys(ITEMS).find((k) => has(ITEMS[k].words, words)) ?? null;
  if (kind && (!item || item === 'things')) return { item: 'things', kind };
  return { item, kind: null };
}

// Answers from the saved record only. No AI here, so it cannot invent a memory.
export function answer(trip, { item, kind }) {
  if (!item) return { kind: 'unknown', item: null };
  if (!trip) return { kind: 'notrip', item };
  const it = trip.items[item];
  if (!it) return { kind: 'notseen', item };
  if (item === 'things') {
    const left = Object.keys(it.found).filter((k) => !it.found[k].packedAt);
    if (kind) {
      const f = it.found[kind];
      if (!f) return { kind: it.status === 'unseen' ? 'notseen' : 'nothere', item, thing: kind };
      return { kind: f.packedAt ? 'packed' : 'left', item, thing: kind, things: [kind], seenAt: f.packedAt ?? f.seenAt, photo: f.photo };
    }
    if (left.length) return { kind: 'left', item, things: left, seenAt: it.seenAt, photo: it.photo };
  }
  if (it.told) return { kind: 'told', item, seenAt: it.seenAt, photo: null };
  const said = { ok: 'yes', unsafe: 'no', unseen: 'notseen' }[it.status] ?? 'unclear';
  return { kind: said, item, seenAt: it.seenAt, photo: it.photo, note: it.note };
}
