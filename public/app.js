const $ = (id) => document.getElementById(id);
// Two pictures per face: the second one has the other half of his fairy lights on.
for (const el of document.querySelectorAll('[data-face]')) {
  const pic = (m, more = '') => Object.assign(new Image(), { src: `matt-${m}${more && '-2'}.webp`, className: `${m} ${more}`, alt: '' });
  el.append(...(el.dataset.face ? [el.dataset.face] : ['calm', 'worried', 'panic']).flatMap((m) => [pic(m), pic(m, 'blink')]));
}
for (const el of document.querySelectorAll('[data-bulbs]')) el.append(...Array.from({ length: 40 }, () => document.createElement('i')));

const WORD = { unseen: 'not seen', checking: 'looking', unsure: 'show again', unsafe: 'fix it', ok: 'fine', none: 'none here' };
let ITEMS = {};
let mode = 'home';
const TEXT = {
  home: { lead: "Show Matt your stove, iron, window and door before you leave. Matt panics, so you don't have to.", start: 'Check my home', hint: 'Did I turn off the stove?' },
  hotel: { lead: "Show Matt your room before you check out. Matt spots the shoes, the charger and the lights you forgot.", start: 'Check my room', hint: 'Did I pack my shoes?' },
};
const THING = { other: 'stuff' };
const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);
const nameOf = (k) => (k === 'things' ? 'bed, desk and floor' : ITEMS[k].label === 'AC' ? 'AC' : ITEMS[k].label.toLowerCase());
const fixed = (s) => s === 'ok' || s === 'none';
const shout = (kinds) => kinds.map((k) => `Your ${THING[k] ?? k}!`).join(' ');
const stillOut = (trip) => Object.entries(trip.items.things?.found ?? {}).filter(([, f]) => !f.packedAt).map(([k]) => k);
let run = null; // the walk in progress

async function api(method, path, body) {
  let r;
  try { r = await fetch('/api/' + path, { method, body, signal: AbortSignal.timeout(12_000) }); } catch { throw new Error("Matt can't be reached. Check your connection."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'Something broke. Try again.'), { status: r.status });
  return data;
}
const mood = (m) => (document.body.dataset.mood = m);
let voice;
function say(text, aloud = true, after = 0) {
  $('says').textContent = text;
  if (!aloud || !window.speechSynthesis) return;
  clearTimeout(voice);
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  Object.assign(u, { lang: 'en-US', pitch: 0.8, rate: 1.1 });
  voice = setTimeout(() => speechSynthesis.speak(u), after);
}
// The alarm: "Jingle Bells" (1857), played badly by two buzzers. Browsers allow sound only after a tap, so the first tap opens it.
let sound = null;
const openSound = () => { try { sound ??= new AudioContext(); sound.resume(); } catch { /* no sound here: he still shouts and shakes */ } };
let playing = [];
const hush = () => { for (const o of playing.splice(0)) o.stop(); };
const TUNE = [[659, 1], [659, 1], [659, 2], [659, 1], [659, 1], [659, 2], [659, 1], [784, 1], [523, 1], [587, 1], [659, 3]];
const TUNE_MS = 1500;
// The same tune played well, on small bells: only when everything is on the nice list.
function bells() {
  if (sound?.state !== 'running') return 0;
  hush();
  const beat = 0.17;
  let t = sound.currentTime + 0.05;
  for (const [hz, b] of TUNE) {
    for (const [part, loud] of [[2, 0.22], [5.4, 0.05]]) {
      const o = sound.createOscillator();
      const g = sound.createGain();
      o.frequency.value = hz * part;
      g.gain.setValueAtTime(loud, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      o.connect(g).connect(sound.destination);
      o.start(t);
      o.stop(t + 0.7);
      playing.push(o);
    }
    t += b * beat;
  }
  return 2700;
}
function jingle() {
  if (sound?.state !== 'running') return 0;
  hush();
  const beat = TUNE_MS / 1000 / TUNE.reduce((n, [, b]) => n + b, 0);
  const out = sound.createGain();
  const press = sound.createDynamicsCompressor();
  out.gain.value = 0.55;
  out.connect(press).connect(sound.destination);
  for (const [type, tune] of [['square', 1], ['sawtooth', 2.03]]) {
    const o = sound.createOscillator();
    const g = sound.createGain();
    o.type = type;
    let t = sound.currentTime + 0.02;
    g.gain.setValueAtTime(0, t);
    for (const [hz, b] of TUNE) {
      o.frequency.setValueAtTime(hz * tune, t);
      g.gain.setValueAtTime(type === 'square' ? 1 : 0.5, t);
      g.gain.setValueAtTime(0, t + b * beat - 0.02);
      t += b * beat;
    }
    o.connect(g).connect(out);
    o.start();
    o.stop(t);
    playing.push(o);
  }
  return TUNE_MS;
}
function show(name) { document.body.dataset.screen = name; }
function drawItems(trip) {
  const now = nextKey(trip);
  $('items').replaceChildren(...Object.keys(trip.items).map((k) => {
    const i = ITEMS[k];
    const li = document.createElement('li');
    const s = trip.items[k].status;
    li.className = s;
    li.dataset.item = k;
    if (k === now) li.setAttribute('aria-current', 'step');
    li.append(i.label, Object.assign(document.createElement('small'), { textContent: s === 'ok' ? i.ok : WORD[s] }));
    return li;
  }));
  const tap = (key, text, how) => Object.assign(document.createElement('button'), { textContent: text, onclick: () => done(key, how) });
  $('todo').replaceChildren(
    ...(trip.items.light?.status === 'unsafe' ? [tap('light', ITEMS.light.done)] : []),
    ...stillOut(trip).map((k) => tap(k, `I packed my ${THING[k] ?? k}`)),
    // After the first "I'm leaving", everything still open gets a way out.
    ...(run?.asked ? Object.keys(trip.items).filter((k) => ITEMS[k].none && ['unseen', 'unsure', 'checking'].includes(trip.items[k].status)).map((k) => tap(k, ITEMS[k].none, 'skip')) : []),
    ...(run?.asked && !Object.values(trip.items).every((i) => fixed(i.status)) ? [Object.assign(document.createElement('button'), { textContent: 'Leave anyway', className: 'plain', onclick: () => leave(true) })] : []),
  );
}
function restMood(trip) {
  const st = Object.values(trip.items).map((i) => i.status);
  mood(st.includes('unsafe') ? 'worried' : st.every(fixed) ? 'calm' : 'worried');
}
let alarmTimer;
function alarm(what) {
  jingle();
  clearTimeout(alarmTimer);
  $('what').textContent = what;
  $('alarm').classList.add('on');
  mood('panic');
  navigator.vibrate?.([200, 80, 200]);
  alarmTimer = setTimeout(() => { $('alarm').classList.remove('on'); if (run) restMood(run.trip); }, what.length > 30 ? 2200 : 1400);
}
function nextKey(trip) {
  const open = (...st) => Object.keys(trip.items).find((k) => st.includes(trip.items[k].status));
  return open('checking') ?? open('unsure') ?? open('unseen') ?? open('unsafe');
}
function next(trip) {
  const k = nextKey(trip);
  if (!k) return 'That is everything on my list. Tap "I\'m leaving".';
  return (trip.items[k].status === 'unsafe' && ITEMS[k].fix) || (trip.items[k].status === 'unsure' && trip.items[k].need) || ITEMS[k].ask;
}
// The corners around the picture show that he is looking, and what came of it.
let glance;
function view(state) {
  clearTimeout(glance);
  $('view').className = state;
  if (state === 'good' || state === 'bad') glance = setTimeout(() => view(''), 900);
}
function react(res) {
  view(res.events.some((e) => e.type === 'panic') ? 'bad' : res.events.some((e) => e.type === 'ok' || e.type === 'fixed') ? 'good' : '');
  run.trip = res.trip;
  drawItems(res.trip);
  const pick = (t) => res.events.find((e) => e.type === t);
  let e;
  const bad = res.events.filter((e) => e.type === 'panic').map((e) => (e.kinds ? shout(e.kinds) : ITEMS[e.item].panic));
  if (bad.length) { alarm(bad.join(' ')); return say(`Wait! ${bad.join(' ')}`, true, sound ? TUNE_MS : 0); }
  restMood(res.trip);
  if ((e = pick('fixed'))) return say(`Phew. ${ITEMS[e.item].label} fixed. ${next(res.trip)}`);
  if ((e = pick('ok'))) return say(`${ITEMS[e.item].label}: ${ITEMS[e.item].ok}. ${next(res.trip)}`);
  if ((e = pick('closer'))) return say(`I can't tell yet. ${e.need || `Show me the ${nameOf(e.item)} closer.`}`);
}

// Your word that a lamp is off or a thing is packed. Waits for the look in progress, which was taken before the tap.
async function done(key, how = 'done') {
  const me = run;
  if (!me || me.leaving) return;
  me.leaving = true;
  for (const b of $('todo').children) b.disabled = true;
  try {
    await me.pending?.catch(() => {});
    if (run !== me) return;
    const { trip } = await api('POST', `trips/${me.trip.id}/${how}/${key}`);
    if (run !== me) return;
    me.trip = trip;
    restMood(trip);
    say(`${how === 'skip' ? 'If you say so.' : 'Phew.'} ${next(trip)}`);
  } catch (e) { say(e.message, false); } finally { me.leaving = false; if (run === me) drawItems(me.trip); }
}

// Blurred or dark frames are not worth an AI call.
const small = Object.assign(document.createElement('canvas'), { width: 160, height: 120 });
function quality(src) {
  const c = small.getContext('2d', { willReadFrequently: true });
  c.drawImage(src, 0, 0, 160, 120);
  const d = c.getImageData(0, 0, 160, 120).data;
  const g = new Float32Array(160 * 120);
  let light = 0;
  for (let i = 0; i < g.length; i++) light += g[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
  let n = 0, sum = 0, sq = 0;
  for (let y = 1; y < 119; y++) for (let x = 1; x < 159; x++) {
    const i = y * 160 + x;
    const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - 160] - g[i + 160];
    n++; sum += l; sq += l * l;
  }
  return { light: light / g.length, sharp: sq / n - (sum / n) ** 2 };
}
const big = document.createElement('canvas');
function jpeg(v) {
  const k = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
  big.width = Math.round(v.videoWidth * k);
  big.height = Math.round(v.videoHeight * k);
  big.getContext('2d').drawImage(v, 0, 0, big.width, big.height);
  return new Promise((r) => big.toBlob(r, 'image/jpeg', 0.8));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function look(me) {
  const v = $('cam');
  if (!v.videoWidth) return;
  const q = quality(v);
  if (q.light < 22 || q.sharp < 12) {
    if (++me.poor === 3) say(q.light < 22 ? "It's too dark. Turn on a light." : 'Hold still. It is blurry.');
    return;
  }
  me.poor = 0;
  if (!['good', 'bad'].includes($('view').className)) view('looking');
  const photo = await jpeg(v);
  try {
    const res = await api('POST', `trips/${me.trip.id}/frame`, photo);
    if (run === me) react(res);
  } catch (e) {
    if (run !== me) return;
    view('');
    say(e.message, false);
    if (e.status === 429) me.full = true;
    await wait(1500);
  }
}
// One thing at a time: no new look starts while Matt decides whether you may leave.
async function step(me) {
  while (me.leaving && run === me) await wait(100);
  if (run !== me) return;
  me.pending = look(me);
  await me.pending;
}

async function begin(openSource, sample = false) {
  openSound();
  $('reply').textContent = '';
  $('homeError').textContent = '';
  $('start').disabled = $('sample').disabled = true;
  const v = $('cam');
  const me = { poor: 0, sample };
  try {
    me.close = await openSource(v, me);
    me.trip = (await api('POST', `trips?mode=${mode}`)).trip;
  } catch (e) {
    me.close?.();
    $('homeError').textContent = e.name === 'NotAllowedError' ? 'Matt needs the camera. Allow it in your browser, then try again.'
      : e.name === 'NotFoundError' ? 'No camera found. You can use a video instead.' : e.message;
    return;
  } finally { $('start').disabled = $('sample').disabled = false; }
  run = me;
  drawItems(me.trip);
  $('isSample').hidden = !sample;
  show('walk');
  mood('worried');
  say(`Before you go! ${next(me.trip)}`);
  navigator.wakeLock?.request('screen').then((l) => (me.lock = l), () => {});
  if (me.file) {
    for (let t = 0.3; t < v.duration && run === me && !me.full; t += 1) {
      await new Promise((r) => { v.onseeked = r; v.currentTime = t; });
      await step(me);
    }
    if (run === me) leave();
  } else while (run === me && !me.full) { await step(me); await wait(500); }
}
async function camera(v) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('The camera only works on a secure (https) page.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } });
  v.srcObject = stream;
  await v.play();
  return () => { stream.getTracks().forEach((t) => t.stop()); v.srcObject = null; };
}
const fromFile = (file) => async (v, me) => {
  const url = URL.createObjectURL(file);
  me.file = true;
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('This browser cannot open that video. Try an MP4.')); v.src = url; });
  return () => { v.onerror = null; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); };
};
function end() {
  const me = run;
  run = null;
  clearTimeout(alarmTimer);
  hush();
  $('alarm').classList.remove('on');
  me?.close?.();
  me?.lock?.release?.();
  show('home');
  refresh();
}
async function leave(anyway = false) {
  const me = run;
  if (!me || me.leaving) return;
  me.leaving = true;
  $('leave').disabled = true;
  for (const b of $('todo').children) b.disabled = true;
  if (me.pending) say('One second. I am still looking at the last picture.', false);
  try {
    await me.pending?.catch(() => {});
    const { trip, verdict: v, text } = await api('POST', `trips/${me.trip.id}/finish${anyway ? '?anyway' : ''}`);
    if (run !== me) return;
    me.trip = trip;
    if (text) {
      end();
      mood(trip.cleared ? 'calm' : 'worried');
      $('homeError').after($('reply'));
      const bye = trip.cleared ? 'Phew. Go. I will remember for you.' : 'OK. Go. I will worry for both of us.';
      $('reply').textContent = bye;
      drawLast(trip);
      $('reply').scrollIntoView({ block: 'start' });
      return say(bye, true, trip.cleared ? bells() : 0);
    }
    me.asked = true;
    drawItems(trip);
    const wrong = v.unsafe.map((k) => (k === 'things' ? shout(stillOut(trip)) : ITEMS[k].panic)).join(' ');
    const need = v.unclear.map((k) => trip.items[k].need).filter(Boolean);
    const open = [
      v.unclear.length && `I need a better look at the ${list(v.unclear.map(nameOf))}. ${need.join(' ')}`.trim(),
      v.skipped.length && `You haven't shown me the ${list(v.skipped.map(nameOf))}.`,
    ].filter(Boolean).join(' ');
    // The red alarm is only for something he saw go wrong, and it always says what.
    if (wrong) alarm(wrong); else restMood(trip);
    say(`${wrong ? `Not yet! ${wrong}` : 'Wait.'} ${open}${me.sample && !wrong ? ' This sample never shows it, so pick a button.' : ''}`.trim(), true, wrong && sound ? TUNE_MS : 0);
  } catch (e) { say(e.message, false); } finally { me.leaving = false; $('leave').disabled = false; if (run === me) for (const b of $('todo').children) b.disabled = false; }
}
// The proof: one row per thing, with the photo he took. What you told him is marked as your word.
const BAD = { stove: 'on', iron: 'plugged in', window: 'open', door: 'open', ac: 'on', light: 'on' };
function drawLast(trip) {
  $('ask').hidden = !trip || !trip.frames;
  if ($('ask').hidden) return;
  const at = new Date(trip.finishedAt ?? trip.startedAt);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  const day = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  $('lastWhen').textContent = `${day} at ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${trip.finishedAt ? '' : ', not finished'}`;
  const rows = Object.entries(trip.items).flatMap(([k, i]) => {
    const label = ITEMS[k].label;
    const found = Object.entries(i.found ?? {}).map(([kind, f]) => ({ state: f.packedAt ? 'said' : 'unsafe', name: `Your ${THING[kind] ?? kind}`, text: f.packedAt ? 'you said packed' : 'still out', photo: f.photo }));
    if (found.length) return found;
    if (i.status === 'none') return { state: 'none', name: label, text: 'you said none here' };
    if (i.status === 'ok') return { state: i.told ? 'said' : 'ok', name: label, text: i.told ? `you said ${ITEMS[k].ok}` : k === 'things' ? 'nothing left behind' : ITEMS[k].ok, photo: i.photo };
    if (i.status === 'unsafe') return { state: 'unsafe', name: label, text: `still ${BAD[k]}`, photo: i.photo };
    return { state: 'unseen', name: label, text: i.status === 'unseen' ? 'not checked' : 'never seen clearly' };
  });
  const row = (r) => {
    const li = Object.assign(document.createElement('li'), { className: r.state });
    const name = Object.assign(document.createElement('b'), { textContent: r.name });
    const text = Object.assign(document.createElement('span'), { textContent: r.text });
    li.append(name, text);
    if (r.photo) {
      const src = `/api/trips/${trip.id}/photo/${r.photo}`;
      const a = Object.assign(document.createElement('a'), { href: src, target: '_blank' });
      a.append(Object.assign(new Image(), { src, loading: 'lazy', alt: `Photo of ${r.name.toLowerCase()}, open it large` }));
      li.append(a);
    }
    return li;
  };
  // The things are nice or naughty, never the person.
  const group = (cls, title, states) => {
    const mine = rows.filter((r) => states.includes(r.state));
    if (!mine.length) return [];
    const ul = document.createElement('ul');
    ul.append(...mine.map(row));
    return [Object.assign(document.createElement('h3'), { className: cls, textContent: title }), ul];
  };
  $('last').replaceChildren(...group('naughty', 'Naughty', ['unsafe']), ...group('missed', 'Not checked', ['unseen']), ...group('nice', 'Nice', ['ok', 'said', 'none']));
  $('lastTitle').textContent = rows.every((r) => ['ok', 'said', 'none'].includes(r.state)) ? 'All on the nice list' : 'Your last check';
}
async function refresh() {
  try { drawLast((await api('GET', 'latest')).trip); } catch { /* the start button will show the problem */ }
}
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function setMode(m) {
  mode = TEXT[m] ? m : 'home';
  document.querySelector(`#modes [value=${mode}]`).checked = true;
  $('lead').textContent = TEXT[mode].lead;
  $('start').textContent = TEXT[mode].start;
  $('q').placeholder = TEXT[mode].hint;
  try { localStorage.setItem('mode', mode); } catch { /* private window */ }
}
$('modes').onchange = (e) => setMode(e.target.value);
try { setMode(localStorage.getItem('mode')); } catch { setMode('home'); }
$('start').onclick = () => begin(camera);
// The sample clip loads while people read the first screen. If that fails, the tap tries again.
let clip = null;
const loadClip = () => clip ??= fetch('sample-room.mp4', { signal: AbortSignal.timeout(60_000) })
  .then((r) => { if (!r.ok) throw new Error(); return r.blob(); })
  .catch(() => { clip = null; throw new Error("The sample room didn't load. Try again."); });
$('sample').onclick = async () => {
  setMode('hotel');
  const label = $('sample').textContent;
  $('sample').textContent = 'Opening the room...';
  await begin(async (v, me) => {
    const room = await loadClip();
    $('sample').textContent = label;
    return fromFile(room)(v, me);
  }, true);
  $('sample').textContent = label;
};
$('file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) begin(fromFile(f)); };
$('stop').onclick = () => { window.speechSynthesis?.cancel(); end(); mood('calm'); };
$('leave').onclick = () => leave();
$('askForm').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (!q) return $('q').focus();
  try {
    $('askForm').after($('reply'));
    const a = await api('GET', `ask?${new URLSearchParams({ q, tz })}`);
    $('reply').replaceChildren(a.text, ...a.photos.map((p) => Object.assign(new Image(), { src: `/api/trips/${p.trip}/photo/${p.photo}`, alt: p.alt })));
    $('reply').scrollIntoView({ block: 'nearest' });
    mood(a.worried ? 'worried' : 'calm');
  } catch (err) { $('reply').textContent = err.message; }
};
$('forget').onclick = async () => {
  if (!confirm('Delete every check and photo Matt has saved? This cannot be undone.')) return;
  try { await api('DELETE', 'home'); $('reply').textContent = 'Deleted. I remember nothing.'; mood('calm'); refresh(); refreshBell(); } catch (e) { $('reply').textContent = e.message; }
};
// "Tell me when you leave": the alarm that makes Matt act on his own.
function drawBell(b) {
  $('bell').hidden = !b.on;
  $('bellOff').hidden = !!b.linked;
  $('bellForm').hidden = !b.linked;
  $('unset').hidden = !b.at;
  if (b.linked) $('open').hidden = !($('pair').hidden = false);
  if (!b.linked) return ($('bellSays').textContent = '');
  const d = b.at && new Date(b.at);
  const time = d && `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (time) { $('at').value = time; $('daily').checked = b.daily; }
  $('bellSays').textContent = time ? `${b.daily ? 'Every day' : d.toDateString() === new Date().toDateString() ? 'Today' : 'Tomorrow'} at ${time}. If your check isn't done by then, I will message you.` : 'Connected. When do you leave?';
}
const refreshBell = async () => { try { drawBell(await api('GET', 'bell')); } catch { /* the rest of the page works without it */ } };
$('pair').onclick = async () => {
  $('pair').disabled = true;
  try {
    const { url } = await api('POST', 'bell/pair');
    $('open').href = url;
    $('open').hidden = false;
    $('pair').hidden = true;
    for (let i = 0; i < 100; i++) {
      await wait(2500);
      if (document.hidden) continue;
      const b = await api('GET', 'bell?wait').catch(() => null);
      if (b?.linked) return drawBell(b);
    }
    $('open').hidden = true;
    $('pair').hidden = false;
  } catch (e) { $('bellSays').textContent = e.message; } finally { $('pair').disabled = false; }
};
$('bellForm').onsubmit = async (e) => {
  e.preventDefault();
  const [h, m] = $('at').value.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  if (d <= new Date()) d.setDate(d.getDate() + 1);
  try { drawBell(await api('POST', 'bell/set', JSON.stringify({ at: d.getTime(), daily: $('daily').checked, tz, mode }))); } catch (err) { $('bellSays').textContent = err.message; }
};
$('unset').onclick = async () => { try { drawBell(await api('POST', 'bell/off')); } catch (err) { $('bellSays').textContent = err.message; } };

try { ITEMS = (await api('GET', 'items')).items; refresh(); refreshBell(); } catch (e) { $('homeError').textContent = e.message; }
// Matt's own pictures come first, so the clip waits for them.
if (document.readyState !== 'complete') await new Promise((done) => addEventListener('load', done, { once: true }));
if (!navigator.connection?.saveData) loadClip().catch(() => {});
