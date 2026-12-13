// TCGplayer prices via tcgcsv.com (free daily mirror of TCGplayer's catalogue and prices, with a daily archive).
// Shared by price-snapshot.mjs (today's prices) and price-backfill.mjs (past days).
export const TCGCSV = 'https://tcgcsv.com';
// tcgcsv asks clients to say who they are
export const UA = { headers: { 'User-Agent': 'tcg-hub-price-snapshot (github.com/ongkw28/tcg-hub)' } };
const CAT = { en: 3, ja: 85 };   // TCGplayer categories: Pokemon, Pokemon Japan

async function get(url, tries = 3) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, UA); if (r.status === 404) return null; if (!r.ok) throw new Error(r.status + ' ' + url); return await r.json(); }
    catch (e) { if (i + 1 >= tries) throw e; await new Promise(r => setTimeout(r, 1000 * (i + 1))); }
  }
}

const groupsOf = {};
// TCGplayer group for one of our sets. Japanese sets match on set code (SV2a); English sets on the set's name from TCGdex.
export async function groupFor(lang, id, enName) {
  const cat = CAT[lang]; if (!cat) return null;
  const gs = groupsOf[cat] || (groupsOf[cat] = (await get(`${TCGCSV}/tcgplayer/${cat}/groups`))?.results || []);
  const low = s => (s || '').toLowerCase();
  let g = lang === 'ja' ? gs.find(x => low(x.abbreviation) === low(id)) : null;
  if (!g && enName) g = gs.find(x => low(x.name) === low(enName)) || gs.find(x => low(x.name).endsWith(': ' + low(enName))) || gs.find(x => low(x.name).includes(low(enName)));
  return g ? { cat, groupId: g.groupId } : null;
}

// card number as both sides write it: "201/165" and "201" -> "201", "007" -> "7", "GRA" -> "GRA"
export const numKey = n => { const s = String(n).split('/')[0].trim(); return /^\d+$/.test(s) ? String(+s) : s.toUpperCase(); };

// number -> TCGplayer productId for one group (single cards only; a plain printing wins over a variant)
export async function productIndex({ cat, groupId }) {
  const res = (await get(`${TCGCSV}/tcgplayer/${cat}/${groupId}/products`))?.results || [];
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
