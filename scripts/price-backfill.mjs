// One-off: fill past days of TCGplayer prices into data/prices from tcgcsv.com's daily archive.
// Covers every game in data/prices (Pokémon, Lorcana, One Piece).
// Run after price-snapshot.mjs (it needs each card's product id, saved as "p" by the snapshot):
//   node scripts/price-backfill.mjs 2026-11-01 2026-12-12
// Needs a tar that reads .7z (macOS's built-in bsdtar does). Days already in a card's history are left alone.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TCGCSV, UA, priceIndex } from './tcgcsv.mjs';

const [from, to] = process.argv.slice(2);
if (!/^\d{4}-\d\d-\d\d$/.test(from || '') || !/^\d{4}-\d\d-\d\d$/.test(to || '')) { console.log('usage: node scripts/price-backfill.mjs YYYY-MM-DD YYYY-MM-DD'); process.exit(1); }
const days = []; for (let d = new Date(from + 'T00:00:00Z'); d <= new Date(to + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
const readJSON = async (p, f) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return f; } };

// every price file the daily snapshot wrote, and which TCGplayer category and group each one needs
const { readdir } = await import('node:fs/promises');
const docs = [];
for (const dir of ['en', 'ja', 'lc', 'op']) for (const f of await readdir(`data/prices/${dir}`).catch(() => [])) {
  const file = `data/prices/${dir}/${f}`, doc = await readJSON(file, null);
  if (doc?.tcgGroup) docs.push({ file, doc, cat: doc.cat || (dir === 'ja' ? 85 : 3) });
}
const cats = [...new Set(docs.map(d => d.cat))];

// exchange rates for every day (ECB publishes on weekdays: weekends take the last rate before them)
const fx = await readJSON('data/prices/fx.json', {});
const fxFrom = new Date(Date.parse(from) - 7 * 864e5).toISOString().slice(0, 10);   // a week earlier, so a weekend start still has a rate
const series = await (await fetch(`https://api.frankfurter.dev/v1/${fxFrom}..${to}?base=EUR&symbols=SGD,USD`)).json();
let last = null;
for (const d of Object.keys(series.rates || {}).sort()) if (d < from) { const r = series.rates[d]; last = { usd: +(r.SGD / r.USD).toFixed(4), eur: r.SGD }; }
for (const d of days) { const r = series.rates?.[d]; if (r) last = { usd: +(r.SGD / r.USD).toFixed(4), eur: r.SGD }; if (last && !fx[d]) fx[d] = last; }
await writeFile('data/prices/fx.json', JSON.stringify(Object.fromEntries(Object.entries(fx).sort())));

const work = join(tmpdir(), 'tcghub-backfill'); await mkdir(work, { recursive: true });
let added = 0;
for (const day of days) {
  const arc = join(work, day + '.7z'), out = join(work, day);
  const r = await fetch(`${TCGCSV}/archive/tcgplayer/prices-${day}.ppmd.7z`, UA);
  if (!r.ok) { console.log(`${day}: no archive (${r.status})`); continue; }
  await writeFile(arc, Buffer.from(await r.arrayBuffer()));
  await mkdir(out, { recursive: true });
  try { execFileSync('tar', ['-xf', arc, '-C', out, ...cats.map(c => `${day}/${c}`)], { stdio: 'pipe' }); }
  catch (e) { console.log(`${day}: could not unpack (${String(e.stderr || e.message).trim().slice(0, 120)})`); }
  let n = 0;
  for (const { doc, cat } of docs) {
    const prices = priceIndex((await readJSON(join(out, day, String(cat), String(doc.tcgGroup), 'prices'), {})).results);
    for (const c of Object.values(doc.cards)) {
      const v = c.p && prices.get(c.p);
      if (!v || c.h.some(x => x[0] === day)) continue;
      c.h.push([day, v, 0]); n++;
    }
  }
  added += n; console.log(`${day}: ${n} prices`);
  await rm(out, { recursive: true, force: true }); await rm(arc, { force: true });
}
for (const { file, doc } of docs) { for (const c of Object.values(doc.cards)) c.h.sort((a, b) => a[0] < b[0] ? -1 : 1); await writeFile(file, JSON.stringify(doc)); }
console.log(`Done: ${added} past prices added`);
