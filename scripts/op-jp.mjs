// Japanese One Piece sets and cards from OP.TCG (optcg.app), used with their permission.
// Writes data/op-jp/sets.json (the set list) and data/op-jp/<set id>.json (each set's cards),
// plus data/op-jp-images.json (Japanese picture by card number, kept for older app versions).
// Run by the nightly GitHub job; if OP.TCG can't be read, the old files are kept.
import { writeFileSync, mkdirSync } from 'node:fs';

const UA = { 'User-Agent': 'tcg-hub (github.com/ongkw28/tcg-hub)' };
const get = async u => { for (let i = 0; i < 3; i++) { const r = await fetch(u, { headers: UA }).catch(() => null); if (r && r.ok) return r.text(); await new Promise(s => setTimeout(s, 1500)); } return ''; };
const unhtml = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// set ids: the same ids the English list uses where the set exists there, so ticks and prices carry over
const ID_OF = code => {
  const m = /^(OP|EB|PRB|ST)(\d+)$/.exec(code || ''); if (!m) return '';
  if (m[1] === 'OP' && (m[2] === '14' || m[2] === '15')) return `OP${m[2]}-EB04`;  // English ids for these two
  return `${m[1]}-${m[2]}`;
};
const GROUP = { 'One Piece': 'Booster packs', 'Extra Booster': 'Extra boosters', 'Premium Booster': 'Premium boosters', 'Starter Deck': 'Starter decks' };

// the version a tile shows, as the app's rarity chips name it
const variant = (x, r) => {
  if (!x) return r;
  if (/manga/.test(x)) return 'Manga';
  if (/gold|silver/.test(x)) return 'Gold';
  if (/\bsp\b/.test(x)) return 'SP';
  if (/\btr\b/.test(x)) return 'TR';
  if (/foil/.test(x)) return 'Pirate foil';
  if (/reprint/.test(x)) return r;
  if (/flagship|serial|signed|ban/.test(x)) return 'Promo';
  return 'Alt art';
};

const index = await get('https://optcg.app/jp/series/');
const sets = [];
let group = '';
for (const m of index.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>|<a class="scard" href="(\/jp\/series\/([^"]+)\/)">[\s\S]*?<span class="s-name"[^>]*>([\s\S]*?)<\/span><\/span><span class="s-meta"><span class="m-n">([^<]*)<\/span>(?:<span class="m-d">([^<]*)<\/span>)?/g)) {
  if (m[1]) { group = unhtml(m[1]); continue; }
  const code = [...m[4].matchAll(/<b>([^<]*)<\/b>/g)].map(b => b[1]).join('');
  let name = unhtml(m[4]); if (code && name.startsWith(code)) name = name.slice(code.length).trim();
  const id = ID_OF(code) || 'jp-' + m[3];
  const release = m[6] && !/none/i.test(m[6]) ? new Date(m[6] + ' UTC').toISOString().slice(0, 10) : '';
  sets.push({ id, code: code ? code.replace(/^([A-Z]+)(\d+)$/, '$1-$2') : '', name, group: GROUP[group] || group, page: m[2], release, kind: group === 'Starter Deck' ? 'deck' : 'set' });
}
if (sets.length < 50) { console.error('Too few sets found, keeping the old files'); process.exit(1); }

mkdirSync(new URL('../data/op-jp/', import.meta.url), { recursive: true });
const pics = {}, picSeen = new Set();
let cardsTotal = 0;
for (const s of sets) {
  const h = await get('https://optcg.app' + s.page);
  const cards = [], seen = new Set(), ids = new Set(), count = {};
  for (const tile of h.split('<a class="tile"').slice(1)) {
    const href = (tile.match(/href="([^"]+)"/) || [])[1] || '';
    const img = (tile.match(/<img src="(https:\/\/cdn\.optcg\.app\/cards\/[^"]+)"/) || [])[1];
    const sub = (tile.match(/<span class="t-sub">([^<]*)<\/span>/) || [])[1] || '';
    const isDon = /^DON/.test(sub) || /\/don-card-/.test(href);
    // the number from the tile, else from the card's page address (a few tiles leave it out); DON!! cards are numbered by their page
    const num = (sub.match(/^([A-Z0-9]+-\d+)/) || [])[1] || (href.match(/\/jp\/cards\/([a-z0-9]+-\d+)-/) || [])[1]?.toUpperCase() || (isDon ? 'DON' : '');
    if (!img || !num || seen.has(href || img)) continue;          // the page repeats some tiles
    seen.add(href || img);
    const x = (tile.match(/data-x="([^"]*)"/) || [])[1] || '', r = (tile.match(/data-r="([^"]*)"/) || [])[1] || '';
    const name = unhtml((tile.match(/<span class="t-name"[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    // card ids follow the English list's style: the number, then _p1, _p2... for alternate arts and _r1... for reprints
    const kind = isDon ? 'don-' + (href.split('/').filter(Boolean).pop() || '').replace(/^don-card-/, '') : !x ? 'base' : /reprint/.test(x) ? 'r' : x === 'alt' ? 'p' : slug(x);
    const k = num + '|' + kind; count[k] = (count[k] || 0) + 1; const i = count[k];
    let id = isDon ? kind : kind === 'base' ? (i === 1 ? num : `${num}_${i}`) : kind === 'r' ? `${num}_r${i}` : kind === 'p' ? `${num}_p${i}` : `${num}_${kind}${i > 1 ? i : ''}`;
    while (ids.has(id)) id += '_';
    ids.add(id);
    const rv = isDon ? 'DON!!' : variant(x, r);
    const tag = isDon ? (/gold/.test(kind) ? ' (Gold)' : '') : kind === 'base' || rv === r ? '' : ` (${rv === 'Alt art' ? 'Alternate Art' : rv})`;
    cards.push([id, num, name + tag, rv, img, r]);
    if (!picSeen.has(img)) { picSeen.add(img); (pics[num] = pics[num] || []).push([x, img]); }
  }
  s.total = cards.length; cardsTotal += cards.length;
  if (cards.length) writeFileSync(new URL(`../data/op-jp/${s.id}.json`, import.meta.url), JSON.stringify(cards));
  await new Promise(r => setTimeout(r, 250));
}
writeFileSync(new URL('../data/op-jp/sets.json', import.meta.url), JSON.stringify(sets.filter(s => s.total).map(({ page, ...s }) => s)));
writeFileSync(new URL('../data/op-jp-images.json', import.meta.url), JSON.stringify(pics));
console.log(sets.length, 'sets,', cardsTotal, 'cards');
