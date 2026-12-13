// TCGplayer prices via tcgcsv.com (free daily mirror of TCGplayer's catalogue and prices, with a daily archive).
// Shared by price-snapshot.mjs (today's prices) and price-backfill.mjs (past days).
export const TCGCSV = 'https://tcgcsv.com';
// tcgcsv asks clients to say who they are
export const UA = { headers: { 'User-Agent': 'tcg-hub-price-snapshot (github.com/ongkw28/tcg-hub)' } };
// TCGplayer categories
export const CAT = { en: 3, ja: 85, lc: 71, op: 68 };   // Pokemon, Pokemon Japan, Lorcana, One Piece

async function get(url, tries = 3) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, UA); if (r.status === 404) return null; if (!r.ok) throw new Error(r.status + ' ' + url); return await r.json(); }
    catch (e) { if (i + 1 >= tries) throw e; await new Promise(r => setTimeout(r, 1000 * (i + 1))); }
  }
}
export const tcgcsv = path => get(`${TCGCSV}/tcgplayer/${path}`);

const groupsOf = {};
// TCGplayer group for one of our sets: first by set code (SV2a, OP15-EB04, Lorcana "14"; dashes ignored), then by set name
export async function groupFor(cat, code, name) {
  const gs = groupsOf[cat] || (groupsOf[cat] = (await get(`${TCGCSV}/tcgplayer/${cat}/groups`))?.results || []);
  const low = s => (s || '').toLowerCase(), bare = s => low(s).replace(/[-\s]/g, '');
  let g = code ? gs.find(x => bare(x.abbreviation) === bare(code)) : null;
  if (!g && name) g = gs.find(x => low(x.name) === low(name)) || gs.find(x => low(x.name).endsWith(': ' + low(name))) || gs.find(x => low(x.name).endsWith(': ' + low(name) + ' base set')) || gs.find(x => low(x.name).includes(low(name)));
  return g ? { cat, groupId: g.groupId, name: g.name } : null;
}

// card number as both sides write it: "201/165" and "201" -> "201", "007" -> "7", "GRA" -> "GRA"
export const numKey = n => { const s = String(n).split('/')[0].trim(); return /^\d+$/.test(s) ? String(+s) : s.toUpperCase(); };

// number -> TCGplayer productId for one group (single cards only; a plain printing wins over a variant)
export async function productIndex({ cat, groupId }, byName) {
  const res = (await get(`${TCGCSV}/tcgplayer/${cat}/${groupId}/products`))?.results || [];
  if (byName) return new Map(res.map(p => [p.name.toLowerCase(), p.productId]));   // One Piece: optcgapi uses TCGplayer's exact product names
  const map = new Map();
  for (const p of res) {
    const num = (p.extendedData || []).find(e => e.name === 'Number')?.value; if (!num) continue;
    const k = numKey(num), had = map.get(k);
    if (!had || (/\(/.test(had.name) && !/\(/.test(p.name))) map.set(k, { id: p.productId, name: p.name });
  }
  return new Map([...map].map(([k, v]) => [k, v.id]));
}

// productId -> market price (USD) from a group's price list; holofoil first, never reverse holo
export function priceIndex(results) {
  const rank = t => /reverse/i.test(t) ? 9 : /^holofoil$/i.test(t) ? 0 : /^normal$/i.test(t) ? 1 : 2;
  const best = new Map();
  for (const x of results || []) {
    const v = x.marketPrice || x.midPrice; if (!v) continue;
    const b = best.get(x.productId);
    if (!b || rank(x.subTypeName) < b.rank) best.set(x.productId, { rank: rank(x.subTypeName), v });
  }
  return new Map([...best].map(([k, b]) => [k, Math.round(b.v * 100) / 100]));
}

export const todaysPrices = async g => priceIndex((await get(`${TCGCSV}/tcgplayer/${g.cat}/${g.groupId}/prices`))?.results);
