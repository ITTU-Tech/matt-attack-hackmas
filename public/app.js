const $ = (id) => document.getElementById(id);
for (const el of document.querySelectorAll('[data-face]')) {
  el.append(...['calm', 'worried', 'panic'].map((m) => Object.assign(new Image(), { src: `matt-${m}.webp`, className: m, alt: '' })));
}

const WORD = { unseen: 'not seen', checking: 'looking', unsure: 'closer', unsafe: 'fix it', ok: 'fine' };
let ITEMS = {};
let run = null; // the walk in progress

async function api(method, path, body) {
  let r;
  try { r = await fetch('/api/' + path, { method, body }); } catch { throw new Error("Matt can't be reached. Check your connection."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'Something broke. Try again.'), { status: r.status });
  return data;
}
const mood = (m) => (document.body.dataset.mood = m);
function say(text, aloud = true) {
  $('says').textContent = text;
  if (!aloud || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  Object.assign(u, { lang: 'en-US', pitch: 0.8, rate: 1.1 });
  speechSynthesis.speak(u);
}
function show(name) { document.body.dataset.screen = name; }
function drawItems(trip) {
  $('items').replaceChildren(...Object.entries(ITEMS).map(([k, i]) => {
    const li = document.createElement('li');
    const s = trip.items[k].status;
    li.className = s;
    li.dataset.item = k;
    li.append(i.label, Object.assign(document.createElement('small'), { textContent: s === 'ok' ? i.ok : WORD[s] }));
    return li;
  }));
}
function restMood(trip) {
  const st = Object.values(trip.items).map((i) => i.status);
  mood(st.includes('unsafe') ? 'worried' : st.every((s) => s === 'ok') ? 'calm' : 'worried');
}
function alarm() {
  $('alarm').classList.add('on');
  mood('panic');
  navigator.vibrate?.([200, 80, 200]);
  setTimeout(() => { $('alarm').classList.remove('on'); if (run) restMood(run.trip); }, 1100);
}
function next(trip) {
  const k = Object.keys(ITEMS).find((k) => trip.items[k].status !== 'ok');
  return k ? ITEMS[k].ask : "That's everything. You can go.";
}
function react(res) {
  run.trip = res.trip;
  drawItems(res.trip);
  const pick = (t) => res.events.find((e) => e.type === t);
  let e;
  if ((e = pick('panic'))) { alarm(); return say(`Wait! ${ITEMS[e.item].panic}`); }
  restMood(res.trip);
  if ((e = pick('fixed'))) return say(`Phew. ${ITEMS[e.item].label} fixed. ${next(res.trip)}`);
  if ((e = pick('ok'))) return say(`${ITEMS[e.item].label}: ${ITEMS[e.item].ok}. ${next(res.trip)}`);
  if ((e = pick('closer'))) return say(`I can't tell. Show me the ${ITEMS[e.item].label.toLowerCase()} closer.`);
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
  const photo = await jpeg(v);
  try {
    const res = await api('POST', `trips/${me.trip.id}/frame`, photo);
    if (run === me) react(res);
  } catch (e) {
    if (run !== me) return;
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

async function begin(openSource) {
  $('homeError').textContent = '';
  $('start').disabled = true;
  const v = $('cam');
  const me = { poor: 0 };
  try {
    me.close = await openSource(v, me);
    me.trip = (await api('POST', 'trips')).trip;
  } catch (e) {
    me.close?.();
    $('homeError').textContent = e.name === 'NotAllowedError' ? 'Matt needs the camera. Allow it in your browser, then try again.'
      : e.name === 'NotFoundError' ? 'No camera found. You can use a video instead.' : e.message;
    return;
  } finally { $('start').disabled = false; }
  run = me;
  drawItems(me.trip);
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
  me?.close?.();
  me?.lock?.release?.();
  show('home');
  refresh();
}
async function leave() {
  const me = run;
  if (!me) return;
  me.leaving = true;
  $('leave').disabled = true;
  try {
    await me.pending?.catch(() => {});
    const { trip, verdict: v } = await api('POST', `trips/${me.trip.id}/finish`);
    if (run !== me) return;
    me.trip = trip;
    drawItems(trip);
    const names = (ks) => ks.map((k) => ITEMS[k].label.toLowerCase()).join(' and the ');
    if (v.go) {
      end();
      mood('calm');
      say('Phew. Go. I will remember for you.');
      $('reply').textContent = 'Phew. Everything you showed me looked fine. Go!';
    } else {
      alarm();
      say(v.unsafe.length ? `Not yet! Fix the ${names(v.unsafe)} and show me again.`
        : v.skipped.length ? `Wait! You skipped the ${names(v.skipped)}.` : `Wait! I need a better look at the ${names(v.unclear)}.`);
    }
  } catch (e) { say(e.message, false); } finally { me.leaving = false; $('leave').disabled = false; }
}
async function refresh() {
  try { const { trip } = await api('GET', 'latest'); $('ask').hidden = !trip || !trip.frames; } catch { /* the start button will show the problem */ }
}
const when = (ms) => new Date(ms).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' });

$('start').onclick = () => begin(camera);
$('file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) begin(fromFile(f)); };
$('stop').onclick = () => { window.speechSynthesis?.cancel(); end(); mood('calm'); };
$('leave').onclick = leave;
$('askForm').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (!q) return $('q').focus();
  try {
    const a = await api('GET', 'ask?q=' + encodeURIComponent(q));
    const i = ITEMS[a.item];
    const name = i?.label.toLowerCase();
    const text = {
      yes: () => `Yes. The ${name} was ${i.ok} when you showed me on ${when(a.seenAt)}.`,
      no: () => `No! ${i.panic} That's the last thing I saw, on ${when(a.seenAt)}.`,
      notseen: () => `You never showed me the ${name}.`,
      unclear: () => `I never got a clear look at the ${name}.`,
      notrip: () => "You haven't shown me your home yet.",
      unknown: () => 'I only watch the stove, iron, window and door.',
    }[a.kind]();
    $('reply').replaceChildren(text);
    if (a.photo) $('reply').append(Object.assign(new Image(), { src: `/api/trips/${a.trip}/photo/${a.photo}`, alt: `Your photo of the ${name}` }));
    mood(a.kind === 'yes' ? 'calm' : 'worried');
  } catch (err) { $('reply').textContent = err.message; }
};
$('forget').onclick = async () => {
  if (!confirm('Delete every check and photo Matt has saved? This cannot be undone.')) return;
  try { await api('DELETE', 'home'); $('reply').textContent = ''; refresh(); } catch (e) { $('reply').textContent = e.message; }
};
try { ITEMS = await api('GET', 'items'); refresh(); } catch (e) { $('homeError').textContent = e.message; }
