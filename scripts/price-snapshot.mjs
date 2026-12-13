// Daily price snapshot for AR-and-above Pokémon cards (free sources only).
// Reads data/price-sets.json, writes data/prices/<lang>/<setId>.json and data/prices/fx.json.
// Run: node scripts/price-snapshot.mjs   (GitHub Actions runs it once a day)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { groupFor, productIndex, todaysPrices, numKey } from './tcgcsv.mjs';

// TCGdex rarity names that count as "AR and above" (same list as HIGH_RARITY in app.js)
const HIGH = ['Illustration rare', 'Special illustration rare', 'Ultra Rare', 'Hyper rare', 'Mega Hyper Rare', 'Black White Rare',
  'Character Rare', 'Character Super Rare', 'Shiny Ultra Rare', 'Secret Rare', 'Futuristic Rare', 'Mega Attack Rare', 'RGB Rare'];
const API = 'https://api.tcgdex.net/v2';
const today = new Date().toISOString().slice(0, 10);

async function getJSON(url, tries = 3) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (r.status === 404) return null; if (!r.ok) throw new Error(r.status + ' ' + url); return await r.json(); }
    catch (e) { if (i + 1 >= tries) throw e; await new Promise(r => setTimeout(r, 1000 * (i + 1))); }
  }
}
const readJSON = async (p, fallback) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fallback; } };
const r2 = n => n ? Math.round(n * 100) / 100 : 0;

// TCGplayer market price (USD) from whichever printing the card has; Cardmarket trend (EUR)
function pricesOf(d) {
  const tp = d.pricing?.tcgplayer || {};
  const v = tp.holofoil || tp.normal || tp['reverse-holofoil'] || Object.values(tp).find(x => x && typeof x === 'object') || {};
  const cm = d.pricing?.cardmarket || {};
  return { t: r2(v.marketPrice || v.midPrice), m: r2(cm.trend || cm.avg || cm['trend-holo'] || cm['avg-holo']) };
}

async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } })); }

const { sets } = await readJSON('data/price-sets.json', { sets: [] });
const langs = [...new Set(sets.map(s => s[0]))];

// 1) every AR-and-above card id per language: one request per rarity
const high = {};
for (const lang of langs) {
  high[lang] = new Map();
  for (const r of HIGH) {
    const d = await getJSON(`${API}/${lang}/rarities/${encodeURIComponent(r)}`).catch(() => null);
    (d?.cards || []).forEach(c => high[lang].set(c.id, { r, name: c.name, n: c.localId }));
  }
}

// 2) today's exchange rates (ECB via Frankfurter): 1 USD and 1 EUR in SGD
const fxFile = 'data/prices/fx.json', fx = await readJSON(fxFile, {});
const ex = await getJSON('https://api.frankfurter.dev/v1/latest?base=EUR&symbols=SGD,USD');
fx[today] = { usd: +(ex.rates.SGD / ex.rates.USD).toFixed(4), eur: ex.rates.SGD };
await mkdir('data/prices', { recursive: true });
await writeFile(fxFile, JSON.stringify(fx));

// 3) per set: fetch each high-end card's prices and add today's point
let total = 0;
for (const [lang, id] of sets) {
  let ids = [...high[lang].keys()].filter(k => k.startsWith(id + '-'));
  if (!ids.length) {
    // no rarity labels for this set yet: every card numbered above the official count (e.g. 205/187) is a secret rare, AR or higher
    const st = await getJSON(`${API}/${lang}/sets/${encodeURIComponent(id)}`).catch(() => null);
    const official = st?.cardCount?.official || 0;
    (st?.cards || []).filter(c => official && parseInt(c.localId, 10) > official)
      .forEach(c => high[lang].set(c.id, { r: 'Secret (numbered above the set)', name: c.name, n: c.localId }));
    ids = [...high[lang].keys()].filter(k => k.startsWith(id + '-'));
  }
  if (!ids.length) { console.log(`${lang}/${id}: no AR-and-above cards found`); continue; }
  const file = `data/prices/${lang}/${id}.json`;
  const doc = await readJSON(file, { set: id, lang, cards: {} });
  // TCGplayer market prices for the whole set in two requests (tcgcsv); also covers Japanese cards TCGdex has no TCGplayer price for
  let pid = new Map(), tp = new Map();
  try {
    const enName = lang === 'en' ? (await getJSON(`${API}/en/sets/${encodeURIComponent(id)}`).catch(() => null))?.name : null;
    const g = await groupFor(lang, id, enName);
    if (g) { doc.tcgGroup = g.groupId; [pid, tp] = await Promise.all([productIndex(g), todaysPrices(g)]); }
  } catch (e) { console.log(`${lang}/${id}: TCGplayer list unavailable (${e.message})`); }
  await pool(ids, 8, async cid => {
    const d = await getJSON(`${API}/${lang}/cards/${encodeURIComponent(cid)}`).catch(() => null); if (!d) return;
    const meta = high[lang].get(cid), p = pricesOf(d);
    const c = doc.cards[cid] || (doc.cards[cid] = { n: meta.n, name: meta.name, r: meta.r, h: [] });
    c.r = meta.r; c.name = meta.name;
    const prod = pid.get(numKey(meta.n));
    if (prod) { c.p = prod; if (tp.get(prod)) p.t = tp.get(prod); }
    if (!p.t && !p.m) return;
    c.h = c.h.filter(x => x[0] !== today); c.h.push([today, p.t, p.m]); total++;
  });
  doc.updated = today;
  await mkdir(`data/prices/${lang}`, { recursive: true });
  await writeFile(file, JSON.stringify(doc));
  console.log(`${lang}/${id}: ${ids.length} cards`);
}
await writeFile('data/prices/index.json', JSON.stringify({ updated: today, sets: sets.map(([l, i]) => l + '/' + i) }));
console.log(`Done: ${total} prices saved for ${today}`);
