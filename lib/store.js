import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

const SAFE_ID = /^[a-f0-9-]{36}$/;
const PHOTO = /^(stove|iron|window|door|ac|light|things)-\d+\.jpg$/;

// One folder per home, one per trip. On a Sprite this disk survives sleep.
export function createStore(root) {
  const dir = (home, trip) => {
    if (!SAFE_ID.test(home) || (trip !== undefined && !SAFE_ID.test(trip))) throw new Error('bad id');
    return path.join(root, home, ...(trip ? [trip] : []));
  };
  const load = async (home, id) => {
    try { return JSON.parse(await readFile(path.join(dir(home, id), 'trip.json'), 'utf8')); } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  };
  return {
    async save(home, trip) {
      const d = dir(home, trip.id);
      await mkdir(d, { recursive: true });
      const tmp = path.join(d, 'trip.json.tmp');
      await writeFile(tmp, JSON.stringify(trip));
      await rename(tmp, path.join(d, 'trip.json'));
    },
    load,
    // The newest check, or the newest one that looked at this item.
    async latest(home, item) {
      let names;
      try { names = await readdir(dir(home)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      const trips = (await Promise.all(names.filter((n) => SAFE_ID.test(n)).map((n) => load(home, n)))).filter(Boolean);
      return trips.filter((t) => !item || (t.frames && t.items[item])).sort((a, b) => b.startedAt - a.startedAt)[0] ?? null;
    },
    async savePhoto(home, trip, name, jpeg) {
      await mkdir(dir(home, trip), { recursive: true });
      await writeFile(path.join(dir(home, trip), name), jpeg);
    },
    async photo(home, trip, name) {
      if (!PHOTO.test(name)) return null;
      try { return await readFile(path.join(dir(home, trip), name)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    // Every look costs money, so the day's count is on disk and survives restarts. Synchronous: two looks can't share a number.
    spend(day, max) {
      const file = path.join(root, 'daily.json');
      let seen = { day, used: 0 };
      try { seen = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const used = seen.day === day ? seen.used : 0;
      if (used >= max) return false;
      mkdirSync(root, { recursive: true });
      // Write aside, then swap: a stop halfway never leaves a broken counter.
      writeFileSync(`${file}.tmp`, JSON.stringify({ day, used: used + 1 }));
      renameSync(`${file}.tmp`, file);
      return true;
    },
    async forget(home) { await rm(dir(home), { recursive: true, force: true }); },
  };
}
