// Builds data/op-jp-images.json: Japanese One Piece card pictures from OP.TCG (optcg.app), used with their permission.
// Keyed by card number: { "OP18-031": [["", url], ["alt", url], ["manga", url]], ... } in the order OP.TCG lists them.
import { writeFileSync } from 'node:fs';
const UA = { 'User-Agent': 'tcg-hub (github.com/ongkw28/tcg-hub)' };
const get = async u => { for (let i = 0; i < 3; i++) { const r = await fetch(u, { headers: UA }).catch(() => null); if (r && r.ok) return r.text(); await new Promise(s => setTimeout(s, 1500)); } return ''; };
const index = await get('https://optcg.app/jp/series/');
const pages = [...new Set([...index.matchAll(/href="(\/jp\/series\/[^"]+\/)"/g)].map(m => m[1]))];
const out = {}, seen = new Set();
for (const p of pages) {
  const h = await get('https://optcg.app' + p);
  for (const tile of h.split('<a class="tile"').slice(1)) {          // one card per tile; skip tiles without a card number (DON cards)
    const x = (tile.match(/data-x="([^"]*)"/) || [])[1] || '', url = (tile.match(/<img src="(https:\/\/cdn\.optcg\.app\/cards\/jpn\/[^"]+)"/) || [])[1];
    const num = (tile.match(/<span class="t-sub">([A-Z0-9]+-\d+)/) || [])[1];
    if (!url || !num || seen.has(url)) continue; seen.add(url);
    (out[num] = out[num] || []).push([x, url]);
  }
  await new Promise(s => setTimeout(s, 250));
}
if (Object.keys(out).length < 1000) { console.error('Too few cards found, keeping the old file'); process.exit(1); }
writeFileSync(new URL('../data/op-jp-images.json', import.meta.url), JSON.stringify(out));
console.log(pages.length, 'pages,', Object.keys(out).length, 'card numbers,', seen.size, 'pictures');
