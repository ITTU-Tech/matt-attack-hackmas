// Runs a real video through the same AI prompt and rules as the app and prints what Matt would do.
// node tools/video-check.js "walk.mp4" [frames per second, default 0.5] [home|hotel]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newTrip, applySightings, verdict } from '../lib/rules.js';
import { cliVision, claudeVision, MODEL } from '../lib/vision.js';

const [file, fps = '0.5', mode = 'home'] = process.argv.slice(2);
const dir = mkdtempSync(path.join(os.tmpdir(), 'matt-video-'));
const ff = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `fps=${Number(fps)},scale=960:960:force_original_aspect_ratio=decrease`, '-q:v', '3', path.join(dir, '%04d.jpg')], { encoding: 'utf8' });
if (ff.status !== 0) { console.error(ff.stderr || ff.error); process.exit(1); }
const frames = readdirSync(dir).sort();
const vision = process.env.MATT_VISION === 'claude' ? claudeVision() : cliVision();
console.log(`${frames.length} frames, model ${MODEL}, frames in ${dir}`);

const seen = new Array(frames.length);
let nextFrame = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (nextFrame < frames.length) {
    const i = nextFrame++;
    const t = Date.now();
    try { seen[i] = { s: await vision(readFileSync(path.join(dir, frames[i])), mode), ms: Date.now() - t }; } catch (e) { seen[i] = { s: [], ms: Date.now() - t, error: e.message }; }
  }
}));
const trip = newTrip('video', 0, mode);
seen.forEach(({ s, ms, error }, i) => {
  const ev = applySightings(trip, s, { now: i, photo: frames[i] });
  const at = (i / Number(fps)).toFixed(0).padStart(3);
  console.log(`${at}s ${frames[i]} ${error ? 'FAILED ' + error : s.map((x) => `${x.item}=${x.state}${x.things ? ' ' + x.things : ''} (${x.note})`).join('; ') || '-'}  [${ms} ms]${ev.map((e) => `  >> ${e.type.toUpperCase()} ${e.kinds ?? e.item}`).join('')}`);
});
console.log('At the door:', JSON.stringify(verdict(trip)));
console.log('Failed frames:', seen.filter((x) => x.error).length, 'of', frames.length);
writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ file, seen, trip }, null, 1));
