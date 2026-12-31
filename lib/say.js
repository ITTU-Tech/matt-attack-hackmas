// Every sentence Matt answers with. Plain code and the saved record only: no AI here, so he cannot invent a memory.
import { ITEMS, KINDS, verdict } from './rules.js';

const NAMES = { papers: 'papers', other: 'stuff' };
export const nameOf = (k) => (ITEMS[k].label === 'AC' ? 'AC' : ITEMS[k].label.toLowerCase());
const the = (k) => (k === 'things' ? 'the bed, desk and floor' : `the ${nameOf(k)}`);
const your = (kind) => `your ${NAMES[kind] ?? kind}`;
const were = (word) => (/(s|stuff)$/.test(word) && word !== 'glass' ? 'were' : 'was');
export const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] ?? '');
const stillOut = (it) => Object.keys(it.found ?? {}).filter((k) => !it.found[k].packedAt);

export function when(ms, tz, now = Date.now()) {
  let zone = tz;
  try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); } catch { zone = 'UTC'; }
  const f = (at, o) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...o }).format(at);
  const day = (at) => Date.parse(`${new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)}T00:00:00Z`) / 86_400_000;
  const ago = day(now) - day(ms);
  const date = ago === 0 ? 'today' : ago === 1 ? 'yesterday' : ago > 0 && ago < 7 ? `on ${f(ms, { weekday: 'long' })}` : `on ${f(ms, { day: 'numeric', month: 'long' })}`;
  return `${date} at ${f(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
}

// --- Understanding the question ---
const FIX = [ // longer names first: a phone charger is a charger, and a curling iron is not the iron Matt checks
  [/\b(phone|laptop|tablet|computer|camera|watch)('s)? (charger|cable|adapter)/g, 'charger'], [/\b(curling|hair|soldering|waffle|flat) iron/g, 'other'],
  [/\bair[- ]?con(ditioner|ditioning)?\b/g, 'ac'], [/\ba\/c\b/g, 'ac'], [/\b(credit|bank|key|room) card/g, 'wallet'], [/\block(ed)? up\b/g, 'lock the door'], [/\bflip[- ]flops?/g, 'sandals'],
];
const REAL = new Set(['table', 'tables', 'store', 'stone', 'shove', 'shows', 'closes', 'cooked', 'burned', 'widow', 'scandal', 'likes', 'cards', 'books', 'paper', 'prone', 'carbon', 'clothe', 'ticked', 'later', 'lamb', 'closed', 'close']);
const VOCAB = [...Object.entries(ITEMS).map(([item, i]) => [i.words, { item, kind: null }]), ...Object.entries(KINDS).map(([kind, w]) => [w, { item: 'things', kind }])]
  .flatMap(([words, topic]) => words.map((w) => [w, topic]));
// One slip of the finger: a letter missing, extra, wrong, or two swapped. The first letter must be right.
function slip(a, b) {
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const topicOf = (word) => (VOCAB.find(([w]) => word === w || word === `${w}s`)
  ?? (word.length > 3 && !REAL.has(word) ? VOCAB.find(([w]) => w.length > 4 && (slip(word, w) || slip(word, `${w}s`))) : null))?.[1] ?? null;
const BIG = /\b(can|should|may|could) i (leave|go|relax|sleep|rest|stop)\b|\b(go|turn|head) (back|around)\b|\b(any|every|some)thing\b|\bwhat (did|have) i\b|\ball (off|good|ok|okay|done|fine|clear)\b|\bam i (good|ok|okay|done|ready)\b|\bdid i forget\b|\bworr(y|ied)\b/;

export function parse(question) {
  let q = String(question ?? '').toLowerCase().slice(0, 300);
  for (const [from, to] of FIX) q = q.replace(from, to);
  const words = q.match(/[a-z]+/g) ?? [];
  const topics = [];
  for (const w of words) {
    const t = topicOf(w);
    if (t && !topics.some((o) => o.item === t.item && o.kind === t.kind)) topics.push(t);
  }
  const clear = topics.filter((t) => !(t.item === 'things' && !t.kind) || topics.length === 1);
  const not = /\boven\b/.test(q) ? 'oven' : /\bgas (bottle|tank|cylinder)\b/.test(q) ? 'gas bottle' : /\b(gas|valve)\b/.test(q) ? 'gas valve' : null;
  return { topics: clear, not, big: !clear.length && BIG.test(q) };
}

// --- What the record says ---
function facts(trip) {
  const saw = [], told = [], wrong = [];
  for (const [k, it] of Object.entries(trip.items)) {
    if (it.status === 'none') told.push(`no ${nameOf(k)}`);
    else if (it.status === 'ok') (it.told ? told : saw).push(k === 'things' ? (it.told ? 'your things are packed' : 'nothing of yours left behind') : `${nameOf(k)} ${ITEMS[k].ok}`);
    else if (it.status === 'unsafe') wrong.push(k === 'things' ? `${list(stillOut(it).map(your))} ${stillOut(it).length > 1 || were(NAMES[stillOut(it)[0]] ?? stillOut(it)[0]) === 'were' ? 'are' : 'is'} still out` : `the ${nameOf(k)} ${k === 'light' ? 'are' : 'is'} ${ITEMS[k].bad}`);
  }
  const v = verdict(trip);
  return { saw, told, wrong, open: [...v.unclear, ...v.skipped].map(the) };
}
const lines = ({ saw, told, wrong, open }) => [
  wrong.length && `Still wrong: ${list(wrong)}.`, open.length && `Not checked: ${list(open)}.`,
  saw.length && `I saw: ${saw.join(', ')}.`, told.length && `You told me: ${told.join(', ')}.`,
].filter(Boolean).join(' ');

export const openText = (trip) => { const f = facts(trip); return lines({ ...f, saw: [], told: [] }); };
export function endText(trip) {
  const f = facts(trip);
  return `${trip.cleared ? 'Phew. Go.' : 'OK, you are leaving anyway.'} ${lines(f)}${trip.cleared ? ' I will remember.' : ''}`;
}

function fact(trip, { item, kind }, not, at) {
  const label = kind ? your(kind) : the(item);
  const aside = item === 'stove' && not ? `I only look at the stove knobs, not the ${not}. ` : '';
  if (!trip) return `${aside}You haven't shown me ${label} yet.`;
  const it = trip.items[item];
  const seen = at(it.seenAt);
  const f = kind && it.found?.[kind];
  if (f?.packedAt) return `You told me you packed ${label}, ${at(f.packedAt)}.`;
  if (f) return `I saw ${label} still out ${at(f.seenAt)}, and you never told me you packed ${were(label) === 'were' ? 'them' : 'it'}.`;
  if (kind && it.status !== 'unseen') return `I didn't see ${label} in what you showed me. That doesn't mean you packed ${were(label) === 'were' ? 'them' : 'it'}.`;
  if (item === 'things' && it.status === 'unsafe') return `I saw ${list(stillOut(it).map(your))} still out ${seen}, and you never told me you packed ${stillOut(it).length > 1 ? 'them' : 'it'}.`;
  if (it.status === 'none') return `You told me there was no ${nameOf(item)}.`;
  if (it.told) return `You told me ${item === 'things' ? 'everything was packed' : `${label} were off`}, ${seen}. I didn't see it myself.`;
  const lock = item === 'door' ? " I can't tell if it was locked." : '';
  if (it.status === 'ok') return item === 'things' ? `I saw nothing of yours left behind ${seen}, in the places you showed me.` : `${aside}${cap(label)} ${were(label)} ${ITEMS[item].ok} when you showed me ${seen}.${lock}`;
  if (it.status === 'unsafe') return `${aside}${cap(label)} ${were(label)} ${ITEMS[item].bad} the last time I saw ${were(label) === 'were' ? 'them' : 'it'}, ${seen}.`;
  return aside + (it.status === 'unseen' ? `You never showed me ${label}.` : `I never got a clear look at ${label}.`);
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// load(item) gives the newest check that looked at this item, or the newest check of all without one.
export function reply({ topics, not, big }, load, { tz, now = Date.now() } = {}) {
  const at = (ms) => when(ms, tz, now);
  if (big) {
    const trip = load();
    if (!trip?.frames && !Object.values(trip?.items ?? {}).some((i) => i.status !== 'unseen')) return { text: "You haven't shown me anything yet, so I can't say.", worried: true, photos: [] };
    const f = facts(trip);
    const bad = f.wrong.length || f.open.length;
    return { text: `Your last check was ${at(trip.finishedAt ?? trip.startedAt)}. ${lines(f)} ${bad ? 'If you can still go back and look, do.' : `Nothing looked wrong in what you showed me.${trip.items.door?.status === 'ok' ? " I can't tell if the door was locked." : ''}`}`, worried: !!bad, photos: [] };
  }
  if (!topics.length) return { text: 'I only know what I check: stove, iron, window and door at home, and AC, lights and your things in a hotel.', worried: true, photos: [] };
  const out = topics.slice(0, 4).map((t) => ({ t, trip: load(t.item) }));
  const photos = out.map(({ t, trip }) => {
    const it = trip?.items[t.item];
    const photo = t.kind ? it?.found?.[t.kind]?.photo : it?.status !== 'none' && !it?.told ? it?.photo : null;
    return photo ? { trip: trip.id, photo, alt: `Your photo of ${t.kind ? your(t.kind) : the(t.item)}` } : null;
  }).filter((p, i, a) => p && a.findIndex((o) => o?.trip === p.trip && o.photo === p.photo) === i);
  return {
    text: out.map(({ t, trip }) => fact(trip, t, not, at)).join(' '),
    worried: out.some(({ t, trip }) => { const it = trip?.items[t.item]; return t.kind ? !it?.found?.[t.kind]?.packedAt : !['ok', 'none'].includes(it?.status); }),
    photos,
  };
}
