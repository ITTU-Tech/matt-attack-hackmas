// Plain code decides. The AI only reports what it sees in a frame; it never decides that you may leave.
export const ITEMS = {
  stove: { label: 'Stove', ask: 'Show me the stove knobs.', panic: 'The stove is on!', ok: 'off', bad: 'on', none: 'No stove here', words: ['stove', 'cooker', 'hob', 'gas', 'oven', 'burner'] },
  iron: { label: 'Iron', ask: 'Show me the iron and its plug.', panic: 'The iron is still plugged in!', ok: 'unplugged', bad: 'plugged in', none: 'No iron here', words: ['iron'] },
  window: { label: 'Window', ask: 'Show me the window.', panic: 'The window is open!', ok: 'shut', bad: 'open', none: 'No window here', words: ['window'] },
  door: { label: 'Door', ask: 'Show me the door.', panic: 'The door is open!', ok: 'shut', bad: 'open', words: ['door'] },
  ac: { label: 'AC', ask: 'Show me the AC.', panic: 'The AC is still on!', ok: 'off', bad: 'on', none: 'No AC here', words: ['ac', 'aircon'] },
  light: { label: 'Lights', ask: 'Show me the lamps.', panic: 'The lights are still on!', ok: 'off', bad: 'on', none: 'All lights are off', fix: 'Turn the lights off, then tap the button.', done: 'I turned the lights off', words: ['light', 'lamp'] },
  things: { label: 'Things', ask: 'Show me the bed, the desk and the floor.', panic: 'You forgot something!', ok: 'packed', none: 'All my things are packed', fix: 'Pack it, then tap the button.', words: ['thing', 'stuff', 'belongings', 'pack', 'packed'] },
};
// What a guest leaves behind. The words find it in a question later.
export const KINDS = {
  shoes: ['shoe', 'sneaker', 'trainer', 'slipper', 'sandal', 'boot', 'heel'], bag: ['bag', 'backpack', 'purse'], clothes: ['clothes', 'jacket', 'shirt', 'coat', 'hat', 'sock', 'dress', 'trousers', 'pants', 'jeans', 'underwear', 'sweater'],
  passport: ['passport'], papers: ['paper', 'document', 'ticket', 'book'], wallet: ['wallet', 'card', 'money'], phone: ['phone'], laptop: ['laptop', 'tablet', 'computer'],
  charger: ['charger', 'cable', 'adapter'], keys: ['key'], glasses: ['glasses', 'sunglasses'], toiletries: ['toothbrush', 'toiletries', 'makeup'], other: [],
};
export const MODES = { home: ['stove', 'iron', 'window', 'door'], hotel: ['ac', 'light', 'things'] };
export const STATES = ['safe', 'unsafe', 'unsure'];
export const SAFE_NEEDED = 2; // one clear frame can be a fluke, so "safe" needs two, with at most one unclear look between them

export function newTrip(id, now, mode = 'home') {
  const items = {};
  for (const k of MODES[mode]) items[k] = { status: 'unseen', streak: 0, blur: false, note: '', photo: null, seenAt: null, wasUnsafe: false };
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
      it.blur = false;
      if (ITEMS[s.item].fix && before === 'unsafe') continue; // one dark lamp or empty bed proves nothing about the rest: you tap
      if (it.streak >= SAFE_NEEDED) {
        Object.assign(it, { status: 'ok', photo, seenAt: now });
        if (before !== 'ok') events.push({ type: before === 'unsafe' ? 'fixed' : 'ok', item: s.item });
      } else if (['unseen', 'unsure', 'none'].includes(before)) it.status = 'checking';
    } else {
      // An unclear look never clears a problem and never undoes a clear one. The second one in a row starts the count again.
      if (it.blur) it.streak = 0;
      it.blur = true;
      const need = needOf(s.need);
      const more = before === 'unsure' && need && need !== it.need && now - it.askedAt > 5000;
      if (before === 'unseen' || before === 'checking' || more) {
        Object.assign(it, { status: 'unsure', need, askedAt: now });
        events.push({ type: 'closer', item: s.item, need });
      }
    }
  }
  return events;
}

// The AI may say what to show next ("Show me the right knob too."). It is only a direction for the camera, so anything else is dropped.
export function needOf(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, ' ').replace(/\.?$/, '.');
  return /^(show me|move|point|turn the camera|step|hold|come closer|tilt|get closer) ?[a-z0-9 ,'-]{0,80}\.$/i.test(t) && !/\b(safe|leave|go|fine|ok|okay|sure)\b/i.test(t) ? t : '';
}

// You say there is no such thing here, or that it is done. It is your word: Matt never saw it.
export function skipItem(trip, key, now) {
  const it = Object.hasOwn(trip.items, key) ? trip.items[key] : null;
  if (!it || !ITEMS[key].none || !['unseen', 'unsure', 'checking'].includes(it.status)) return false;
  Object.assign(it, key === 'light' || key === 'things' ? { status: 'ok', told: true, seenAt: now } : { status: 'none', seenAt: now });
  return true;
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

// You may always leave. Without everything checked, the record says so.
export function finishTrip(trip, now, anyway = false) {
  const v = verdict(trip);
  if (!v.go && !anyway) return v;
  trip.finishedAt = now;
  trip.cleared = v.go;
  return v;
}
