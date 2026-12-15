// Daily price snapshot for the high-end cards of every game (free sources only).
//   Pokémon: AR and above. English: every Scarlet & Violet and Mega Evolution set, plus any set listed in data/price-sets.json.
//            Japanese: the sets listed in data/price-sets.json.
//   Lorcana: Epic, Enchanted and Iconic cards of every main set.
//   One Piece: Secret Rares, Treasure Rares and every parallel (alternate art, manga, SP) of every booster set.
// Writes data/prices/<en|ja|lc|op>/<setId>.json and data/prices/fx.json. The app reads them to draw each card's price chart.
// Run: node scripts/price-snapshot.mjs   (GitHub Actions runs it once a day)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { CAT, groupFor, productIndex, todaysPrices, shopIndex, numKey } from './tcgcsv.mjs';

// TCGdex rarity names that count as "AR and above" (same list as HIGH_RARITY in app.js)
const HIGH = ['Illustration rare', 'Special illustration rare', 'Ultra Rare', 'Hyper rare', 'Mega Hyper Rare', 'Black White Rare',
  'Character Rare', 'Character Super Rare', 'Shiny Ultra Rare', 'Secret Rare', 'Futuristic Rare', 'Mega Attack Rare', 'RGB Rare'];
const LC_HIGH = /^(epic|enchanted|iconic)$/i;                                   // keep in step with isHighEnd in app.js
// One Piece: optcgapi gives some special versions (Manga, SP, Gold, TR...) the same image id as the normal card.
// Keep them all: in each group the shortest name keeps the id, the others get id + '_' + a slug of their name.
// Keep this rule identical in app.js and scripts/price-snapshot.mjs so prices line up.
const opIds = list => {
  const g = new Map();
  (list || []).forEach(c => { const k = c.card_image_id || c.card_set_id; if (!k) return; if (!g.has(k)) g.set(k, []); g.get(k).push(c); });
  const out = [], used = new Set();
  g.forEach((arr, k) => {
    arr.sort((a, b) => (a.card_name || '').length - (b.card_name || '').length || (a.card_name || '').localeCompare(b.card_name || ''));
    arr.forEach((c, i) => { const id = i ? k + '_' + (c.card_name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) : k;
      if (used.has(id)) return; used.add(id); out.push(Object.assign({}, c, { _id: id, _dup: i > 0 })); });
  });
  return out;
};
// the special version a card name describes ('' when it names none)
const opTag = nm => /\(manga\)/i.test(nm) ? 'Manga' : /super-alt art/i.test(nm) ? 'Super alt art' : /\(gold\)/i.test(nm) ? 'Gold' : /\(spr?\)/i.test(nm) ? 'SP' : /\(tr\)/i.test(nm) ? 'TR' : /\(pirate foil\)/i.test(nm) ? 'Pirate foil' : /\(pandaman art\)/i.test(nm) ? 'Pandaman' : '';
const opHigh = c => ['SEC', 'TR'].includes(c.rarity) || /_p\d/i.test(c.card_image_id || '') || c._dup || !!opTag(c.card_name || '');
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
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } })); }

// TCGplayer market price (USD) from whichever printing the card has; Cardmarket trend (EUR)
function pricesOf(d) {
  const tp = d.pricing?.tcgplayer || {};
  const v = tp.holofoil || tp.normal || tp['reverse-holofoil'] || Object.values(tp).find(x => x && typeof x === 'object') || {};
  const cm = d.pricing?.cardmarket || {};
  return { t: r2(v.marketPrice || v.midPrice), m: r2(cm.trend || cm.avg || cm['trend-holo'] || cm['avg-holo']) };
}

// one set's price file: add today's point to each card
async function saveSet(dir, id, cat, g, cards) {
  const file = `data/prices/${dir}/${id}.json`;
  const doc = await readJSON(file, { set: id, cards: {} });
  doc.cat = cat; if (g) doc.tcgGroup = g.groupId;
  let n = 0;
  for (const c of cards) {
    const e = doc.cards[c.id] || (doc.cards[c.id] = { h: [] });
    Object.assign(e, { n: c.n, name: c.name, r: c.r }); if (c.p) e.p = c.p;
    if (!c.t && !c.m) continue;
    e.h = e.h.filter(x => x[0] !== today); e.h.push([today, c.t || 0, c.m || 0]); n++;
  }
  doc.updated = today;
  await mkdir(`data/prices/${dir}`, { recursive: true });
  await writeFile(file, JSON.stringify(doc));
  console.log(`${dir}/${id}: ${cards.length} cards, ${n} prices${g ? ' · ' + g.name : ' · no TCGplayer group'}`);
  return { key: `${dir}/${id}`, n };
}
// Shopping list: today's cheapest TCGplayer listing for every card of a set (the app's Shop tab filters these to cards you're missing).
// data/shop/<dir>/<setId>.json = { line, set, c: { cardId: [productId, TCGplayer name, lowest USD, market USD, 'f' for a Lorcana cold foil] } }
const LINE = { [CAT.en]: 'Pokemon', [CAT.ja]: 'Pokemon Japan', [CAT.lc]: 'Lorcana TCG', [CAT.op]: 'One Piece Card Game' };
let shopped = 0;
async function saveShop(dir, id, g, pairs) {   // pairs: [appCardId, productId, foil?]
  if (!g) return;
  const idx = await shopIndex(g).catch(() => new Map()), c = {};
  for (const [cid, pid, foil] of pairs) {
    const x = pid && idx.get(pid), v = x && (foil ? x.foil : x.reg);
    if (v) c[cid] = foil ? [pid, x.name, v.low, v.mkt, 'f'] : [pid, x.name, v.low, v.mkt];
  }
  if (!Object.keys(c).length) return;
  await mkdir(`data/shop/${dir}`, { recursive: true });
  await writeFile(`data/shop/${dir}/${id}.json`, JSON.stringify({ updated: today, line: LINE[g.cat], set: g.abbr, c }));
  shopped += Object.keys(c).length;
}
const tcgList = async (cat, code, name, byName) => {
  try { const g = await groupFor(cat, code, name); if (!g) return { g: null, pid: new Map(), tp: new Map() };
    const [pid, tp] = await Promise.all([productIndex(g, byName), todaysPrices(g)]); return { g, pid, tp }; }
  catch (e) { console.log(`${code || name}: TCGplayer list unavailable (${e.message})`); return { g: null, pid: new Map(), tp: new Map() }; }
};

// exchange rates (ECB via Frankfurter): 1 USD and 1 EUR in SGD
const fxFile = 'data/prices/fx.json', fx = await readJSON(fxFile, {});
const ex = await getJSON('https://api.frankfurter.dev/v1/latest?base=EUR&symbols=SGD,USD');
fx[today] = { usd: +(ex.rates.SGD / ex.rates.USD).toFixed(4), eur: ex.rates.SGD };
await mkdir('data/prices', { recursive: true });
await writeFile(fxFile, JSON.stringify(fx));
const done = [];
let total = 0;

/* ---------- Pokémon ---------- */
const listed = (await readJSON('data/price-sets.json', { sets: [] })).sets;
const SKIP = /^(sve|svp|mee|mep|mfb)$/;   // energy, promo and starter sets
const autoEn = [];
for (const s of ['sv', 'me']) (await getJSON(`${API}/en/series/${s}`).catch(() => null))?.sets?.forEach(x => SKIP.test(x.id) || autoEn.push(['en', x.id]));
const pkSets = [...new Map([...listed, ...autoEn].map(x => [x.join('/'), x])).values()];
const high = {};
for (const lang of new Set(pkSets.map(s => s[0]))) {
  high[lang] = new Map();
  for (const r of HIGH) (await getJSON(`${API}/${lang}/rarities/${encodeURIComponent(r)}`).catch(() => null))?.cards?.forEach(c => high[lang].set(c.id, { r, name: c.name, n: c.localId }));
}
for (const [lang, id] of pkSets) {
  const st = await getJSON(`${API}/${lang}/sets/${encodeURIComponent(id)}`).catch(() => null);
  let ids = [...high[lang].keys()].filter(k => k.startsWith(id + '-'));
  if (!ids.length) {
    // no rarity labels for this set yet: every card numbered above the official count (e.g. 205/187) is a secret rare, AR or higher
    const official = st?.cardCount?.official || 0;
    (st?.cards || []).filter(c => official && parseInt(c.localId, 10) > official)
      .forEach(c => high[lang].set(c.id, { r: 'Secret (numbered above the set)', name: c.name, n: c.localId }));
    ids = [...high[lang].keys()].filter(k => k.startsWith(id + '-'));
  }
  // TCGplayer market prices for the whole set in two requests (tcgcsv); also covers Japanese cards TCGdex has no TCGplayer price for
  const { g, pid, tp } = await tcgList(CAT[lang], id, lang === 'en' ? st?.name : null);
  await saveShop(lang, id, g, (st?.cards || []).map(c => [c.id, pid.get(numKey(c.localId))]));
  if (!ids.length) { console.log(`${lang}/${id}: no AR-and-above cards found`); continue; }
  const cards = [];
  await pool(ids, 8, async cid => {
    const d = await getJSON(`${API}/${lang}/cards/${encodeURIComponent(cid)}`).catch(() => null); if (!d) return;
    const meta = high[lang].get(cid), p = pricesOf(d), prod = pid.get(numKey(meta.n));
    cards.push({ id: cid, n: meta.n, name: meta.name, r: meta.r, p: prod, t: (prod && tp.get(prod)) || p.t, m: p.m });
  });
  const r = await saveSet(lang, id, CAT[lang], g, cards); done.push(r.key); total += r.n;
}

// Japanese sets too new for TCGdex come from Collectr's list (data/collectr-jp.json), which carries TCGplayer product ids
for (const x of (await readJSON('data/collectr-jp.json', { sets: [] })).sets) {
  if (!x.cxGroup || done.includes(`ja/${x.id}`)) continue;
  const g = await groupFor(CAT.ja, x.id, null).catch(() => null) || { cat: CAT.ja, groupId: x.cxGroup, abbr: x.id };
  await saveShop('ja', x.id, g, (x.cards || []).map(([n, , , , pid]) => [`${x.id}-${n}`, pid]));
}

/* ---------- Lorcana: Lorcast lists each card's TCGplayer product id ---------- */
const lcSets = ((await getJSON('https://api.lorcast.com/v0/sets').catch(() => null))?.results || []).filter(s => /^\d+$/.test(s.code));
for (const s of lcSets) {
  const list = (await getJSON(`https://api.lorcast.com/v0/sets/${s.id}/cards`).catch(() => null)) || [];
  const all = list.results || list, hi = all.filter(c => LC_HIGH.test(c.rarity || ''));
  const { g, tp } = await tcgList(CAT.lc, s.code, s.name);
  // every card; regular cards also come as a cold foil (the app's "<id>_foil"), Epic/Enchanted/Iconic only as foils
  await saveShop('lc', s.id, g, all.flatMap(c => LC_HIGH.test(c.rarity || '') ? [[c.id, c.tcgplayer_id]] : [[c.id, c.tcgplayer_id], [c.id + '_foil', c.tcgplayer_id, true]]));
  if (!hi.length) continue;
  const cards = hi.map(c => ({ id: c.id, n: c.collector_number, name: c.name + (c.version ? ' – ' + c.version : ''), r: c.rarity.replace(/_/g, ' '),
    p: c.tcgplayer_id || undefined, t: (c.tcgplayer_id && tp.get(c.tcgplayer_id)) || r2(+(c.prices?.usd_foil || c.prices?.usd || 0)) }));
  const r = await saveSet('lc', s.id, CAT.lc, g, cards); done.push(r.key); total += r.n;
}

/* ---------- One Piece: optcgapi names match TCGplayer's product names ---------- */
const opSets = (await getJSON('https://optcgapi.com/api/allSets/').catch(() => null)) || [];
for (const s of opSets) {
  const list = opIds((await getJSON(`https://optcgapi.com/api/sets/${encodeURIComponent(s.set_id)}/`).catch(() => null)) || []);
  const hi = list.filter(opHigh);
  const { g, pid, tp } = await tcgList(CAT.op, s.set_id, s.set_name, true);
  await saveShop('op', s.set_id, g, list.map(c => [c._id, pid.get((c.card_name || '').toLowerCase())]));
  if (!hi.length) continue;
  const cards = hi.map(c => { const prod = pid.get((c.card_name || '').toLowerCase());
    return { id: c._id, n: c.card_set_id, name: c.card_name, r: c.rarity, p: prod, t: (prod && tp.get(prod)) || r2(+(c.market_price || 0)) }; });
  const r = await saveSet('op', s.set_id, CAT.op, g, cards); done.push(r.key); total += r.n;
}

await writeFile('data/prices/index.json', JSON.stringify({ updated: today, sets: done }));
console.log(`Done: ${total} prices saved for ${today} across ${done.length} sets; ${shopped} shop prices`);
