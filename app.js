/* TCG Hub — Pokémon · Lorcana · One Piece collection tracker
   Data: api.tcgdex.net (Pokémon), api.lorcast.com (Lorcana), optcgapi.com (One Piece)
   Your collection lives on this device (localStorage + IndexedDB). Use More → Export to back it up. */
(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => (typeof u === 'string' && u.startsWith('https://')) ? u : '';
const money = v => '$' + (v || 0).toFixed(2);
const numKey = n => { const m = String(n).match(/\d+/); return m ? +m[0] : 99999; };
const toast = msg => { const t = $('toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 2200); };

async function getJSON(url, headers, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: headers || {} });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + new URL(url).host);
      return await r.json();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise(res => setTimeout(res, 800 * (i + 1)));
    }
  }
}

/* ---------- tiny IndexedDB key/value store for card lists ---------- */
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('tcghub', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('kv', mode); const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  return { get: k => tx('readonly', s => s.get(k)), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
})();

/* ---------- game adapters ---------- */
const GAMES = {
  pk: {
    name: 'Pokémon', color: 'var(--pk)',
    // Data from TCGdex (api.tcgdex.net): fast, free, includes TCGplayer USD prices.
    async sets(lang) {
      const j = await getJSON(`https://api.tcgdex.net/v2/${lang}/sets`);
      return j.filter(s => !/^(A\d|B\d|P-A|P-B)/i.test(s.id))   // skip TCG Pocket (digital) sets
        .reverse()
        .map(s => ({ id: s.id, name: s.name, code: s.id.toUpperCase(), total: s.cardCount && s.cardCount.official, all: s.cardCount && s.cardCount.total, logo: s.logo ? s.logo + '.png' : '' }));
    },
    async cards(id, set) {
      const lang = set && set.lang || 'en';
      const s = await getJSON(`https://api.tcgdex.net/v2/${lang}/sets/${encodeURIComponent(id)}`);
      // brand-new sets may lack TCGdex images: fall back to the pokemontcg.io image CDN (me06 -> me6, sv03.5 -> sv3pt5)
      const alt = String(id).replace(/^([a-z]+)0(\d)/i, '$1$2').replace('.5', 'pt5');
      return (s.cards || []).map(c => {
        const n = parseInt(c.localId, 10), fb = (isNaN(n) || lang !== 'en') ? '' : `https://images.pokemontcg.io/${alt}/${n}`;
        return { id: c.id, n: c.localId, name: c.name, r: '', img: c.image ? c.image + '/low.webp' : (fb && fb + '.png'), imgL: c.image ? c.image + '/high.webp' : (fb && fb + '_hires.png'), price: 0 };
      });
    },
    // fills in rarity + price card by card (runs in the background, then cached)
    async enrich(c, set) {
      const lang = set && set.lang || 'en';
      const d = await getJSON(`https://api.tcgdex.net/v2/${lang}/cards/${encodeURIComponent(c.id)}`, null, 2);
      c.r = d.rarity || '';
      const tp = d.pricing && d.pricing.tcgplayer || {};
      const v = tp.normal || tp.holofoil || tp['reverse-holofoil'] || tp['1st-edition-holofoil'] || Object.values(tp).find(x => x && typeof x === 'object') || {};
      c.price = v.marketPrice || v.midPrice || 0;
      if (!c.price && d.pricing && d.pricing.cardmarket) {   // Japanese cards: Cardmarket EUR, converted at ~1.08 USD
        const cm = d.pricing.cardmarket; c.price = +(((cm.trend || cm.avg || cm['trend-holo'] || cm['avg-holo'] || 0)) * 1.08).toFixed(2);
      }
    }
  },
  lc: {
    name: 'Lorcana', color: 'var(--lc)',
    async sets() {
      const j = await getJSON('https://api.lorcast.com/v0/sets');
      return (j.results || j).map(s => ({ id: s.id, name: s.name, code: s.code, release: s.released_at || '' })).sort((a, b) => (b.release || '').localeCompare(a.release || ''));
    },
    async cards(id) {
      const j = await getJSON(`https://api.lorcast.com/v0/sets/${encodeURIComponent(id)}/cards`);
      return (j.results || j).map(c => {
        const iu = c.image_uris && c.image_uris.digital || {};
        const pr = c.prices || {};
        return { id: c.id, n: c.collector_number, name: c.name + (c.version ? ' – ' + c.version : ''), r: c.rarity ? c.rarity.replace(/_/g, ' ') : '', img: iu.small || iu.normal, imgL: iu.large || iu.normal, price: +(pr.usd || pr.usd_foil || 0) };
      });
    }
  },
  op: {
    name: 'One Piece', color: 'var(--op)',
    async sets() {
      const [sets, decks] = await Promise.all([
        getJSON('https://optcgapi.com/api/allSets/'),
        getJSON('https://optcgapi.com/api/allDecks/').catch(() => [])
      ]);
      const a = (sets || []).map(s => ({ id: s.set_id || s.id, name: s.set_name || s.name, code: s.set_id || s.id, kind: 'set' }));
      const b = (decks || []).map(s => ({ id: s.structure_deck_id || s.deck_id || s.st_id || s.id, name: s.structure_deck_name || s.deck_name || s.name, code: s.structure_deck_id || s.deck_id || s.st_id || s.id, kind: 'deck' })).filter(s => s.id);
      const desc = (x, y) => String(y.code).localeCompare(String(x.code), undefined, { numeric: true });
      return a.filter(s => s.id).sort(desc).concat(b.sort(desc));
    },
    async cards(id, set) {
      const url = set && set.kind === 'deck' ? `https://optcgapi.com/api/decks/${encodeURIComponent(id)}/` : `https://optcgapi.com/api/sets/${encodeURIComponent(id)}/`;
      const j = await getJSON(url);
      const seen = new Set();
      return (Array.isArray(j) ? j : (j.results || [])).map(c => {
        const cid = c.card_image_id || c.card_set_id || c.id;
        return { id: cid, n: c.card_set_id || cid, name: (c.card_name || c.name || '') + (/_p\d/i.test(cid) ? ' (Parallel)' : ''), r: c.rarity || '', img: c.card_image || c.image, imgL: c.card_image || c.image, price: +(c.market_price || c.inventory_price || 0) };
      }).filter(c => c.id && !seen.has(c.id) && seen.add(c.id));
    }
  }
};

/* ---------- state ---------- */
const LS = 'tcghub-v2';
let S = { tracked: [], own: {}, want: {}, settings: { ptcgKey: '' } };
try { const l = localStorage.getItem(LS); if (l) S = Object.assign(S, JSON.parse(l)); } catch (e) {}
const save = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { toast('Storage full — export a backup'); } };
const ui = { page: 'games', game: 'all', set: null, filter: 'all', q: '', rarity: '', sort: 'num', quick: false, browseGame: 'pk', browseQ: '' };
const cardsCache = {};      // setKey -> cards[]
const setsCache = {};       // game -> api set list
const sk = s => s.game + ':' + (s.lang === 'ja' ? 'ja:' : '') + s.id;
const LANG = () => S.settings.lang || 'en';
const ck = (s, c) => sk(s) + ':' + c.id;
const qty = (s, c) => S.own[ck(s, c)] || 0;

async function loadCards(set, force) {
  const k = sk(set);
  if (!force && cardsCache[k]) return cardsCache[k];
  if (!force) { const c = await idb.get('cards:' + k).catch(() => null); if (c) { cardsCache[k] = c; if (GAMES[set.game].enrich && c.length && !c.some(x => x.r)) enrichSet(set, c); return c; } }
  const cards = await GAMES[set.game].cards(set.id, set);
  cards.sort((a, b) => numKey(a.n) - numKey(b.n) || String(a.n).localeCompare(String(b.n)));
  cardsCache[k] = cards; set.count = cards.length; set.updated = Date.now();
  await idb.set('cards:' + k, cards).catch(() => {}); save();
  if (GAMES[set.game].enrich) enrichSet(set, cards);
  return cards;
}

const enriching = {};
async function enrichSet(set, cards) {
  const k = sk(set); if (enriching[k]) return; enriching[k] = 1;
  const todo = cards.slice(); let done = 0, last = Date.now();
  const work = async () => { while (todo.length) { const c = todo.shift(); try { await GAMES[set.game].enrich(c, set); } catch (e) {} done++;
    if (Date.now() - last > 1500) { last = Date.now(); const p = $('enrich'); if (p) p.textContent = `Loading rarities & prices… ${done}/${cards.length}`; } } };
  await Promise.all(Array.from({ length: 8 }, work));
  await idb.set('cards:' + k, cards).catch(() => {});
  delete enriching[k];
  if (ui.page === 'set' && ui.set === k) renderSet(); else if (ui.page === 'home') renderHome();
}

function statFor(set) {
  const cards = cardsCache[sk(set)] || [];
  let o = 0, v = 0, mv = 0, copies = 0;
  for (const c of cards) { const q = qty(set, c); if (q) { o++; v += q * (c.price || 0); copies += q; } else mv += c.price || 0; }
  const t = cards.length || set.count || 0;
  return { o, t, p: t ? Math.round(o / t * 100) : 0, v, mv, copies };
}

/* ---------- rendering ---------- */
function gameChips(active, key) {
  const list = (key === 'browseGame' ? [] : [['all', 'All games']]).concat(Object.entries(GAMES).map(([k, g]) => [k, g.name]));
  $('games').innerHTML = list.map(([k, n]) => `<button data-chip="${key}" data-v="${k}" aria-pressed="${active === k}">${n}</button>`).join('');
}

function langBtn() { const b = $('lang'); b.textContent = LANG() === 'ja' ? '🇯🇵 Japanese' : '🇬🇧 English'; }
$('lang').addEventListener('click', () => { S.settings.lang = LANG() === 'ja' ? 'en' : 'ja'; save(); if (ui.page === 'set') ui.page = 'home'; toast(LANG() === 'ja' ? 'Showing Japanese sets' : 'Showing English sets'); render(); });

function render() {
  langBtn();
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.p === ui.page || ((ui.page === 'set' || ui.page === 'home') && b.dataset.p === 'games')));
  const p = ui.page;
  if (p === 'browse') gameChips(ui.browseGame, 'browseGame');
  else if (p === 'settings' || p === 'set' || p === 'games') $('games').innerHTML = '';
  else gameChips(ui.game, 'game');
  document.body.classList.toggle('hubmode', p === 'games');
  ({ games: renderGames, home: renderHome, set: renderSet, missing: () => renderList('missing'), want: () => renderList('want'), browse: renderBrowse, settings: renderSettings })[p]();
}

const HERO = {
  pk: { en: ['https://assets.tcgdex.net/en/sv/sv03.5/025/high.webp', 'https://assets.tcgdex.net/en/sv/sv03.5/006/high.webp', 'https://assets.tcgdex.net/en/sv/sv03.5/150/high.webp'],
        ja: ['https://assets.tcgdex.net/ja/SV/SV2a/025/high.webp', 'https://assets.tcgdex.net/ja/SV/SV2a/006/high.webp', 'https://assets.tcgdex.net/ja/SV/SV2a/150/high.webp'] },
  lc: { en: ['https://cards.lorcast.io/card/digital/normal/crd_682afbbf65fa43ec8d17d382183a81e0.avif?1709690747', 'https://cards.lorcast.io/card/digital/normal/crd_cd96e3f148dd46de80ac08abe51a48e4.avif?1709690747', 'https://cards.lorcast.io/card/digital/normal/crd_78e5de38150f48c5b9813c08cc534dfb.avif?1709690747'] },
  op: { en: ['https://optcgapi.com/media/static/Card_Images/OP01-120.jpg', 'https://optcgapi.com/media/static/Card_Images/OP05-119.jpg', 'https://optcgapi.com/media/static/Card_Images/OP01-001.jpg'] }
};
const TAG = { pk: 'Gotta catch ’em all', lc: 'Every glimmer, every chapter', op: 'Chart your course to every card' };

function heroCards(gk) {
  // your three most valuable owned cards, else featured cards
  const mine = [];
  trackedFor(gk).forEach(s => (cardsCache[sk(s)] || []).forEach(c => { if (qty(s, c) && safeUrl(c.imgL || c.img)) mine.push(c); }));
  mine.sort((a, b) => (b.price || 0) - (a.price || 0));
  if (mine.length >= 3) return { mine: true, urls: mine.slice(0, 3).map(c => c.imgL || c.img) };
  const h = HERO[gk]; return { mine: false, urls: (h[LANG()] || h.en) };
}

function renderGames() {
  $('title').textContent = 'TCG Hub';
  let O = 0, T = 0, V = 0;
  const panels = Object.entries(GAMES).map(([gk, g]) => {
    const sets = trackedFor(gk); let o = 0, t = 0, v = 0, mv = 0;
    sets.forEach(s => { const x = statFor(s); o += x.o; t += x.t; v += x.v; mv += x.mv; });
    O += o; T += t; V += v;
    const p = t ? Math.round(o / t * 100) : 0, hc = heroCards(gk);
    return `<button class="game g-${gk}" data-game="${gk}">
      <span class="fan">${hc.urls.map((u, i) => `<img src="${esc(u)}" alt="" class="f${i}" loading="${i ? 'lazy' : 'eager'}" onerror="this.style.visibility='hidden'">`).join('')}</span>
      <span class="gtxt">
        <span class="gname">${g.name}</span>
        <span class="gtag">${hc.mine ? 'Your top cards' : TAG[gk]}</span>
        ${sets.length ? `<span class="gbar"><i style="width:${p}%"></i></span>
        <span class="gstats"><b>${p}%</b> complete · ${o}/${t} cards · ${sets.length} set${sets.length === 1 ? '' : 's'}</span>
        <span class="gstats">${t - o} missing${mv ? ' · ' + money(mv) + ' to finish' : ''}${v ? ' · worth ' + money(v) : ''}</span>`
        : `<span class="gstats">No ${LANG() === 'ja' ? 'Japanese ' : ''}sets tracked yet</span>`}
        <span class="gcta">${sets.length ? 'Open collection' : 'Start tracking'} →</span>
      </span></button>`;
  }).join('');
  $('view').innerHTML = `<section class="hubhead">
      <p class="eyebrow">${LANG() === 'ja' ? 'Japanese collection' : 'English collection'}</p>
      <h2>Choose your game</h2>
      ${T ? `<p class="hubsum"><b>${O.toLocaleString()}</b> cards collected · <b>${T - O}</b> to go · worth <b>${money(V)}</b></p>` : `<p class="hubsum">Pick a game to start tracking your collection.</p>`}
    </section>
    <div class="games">${panels}</div>`;
  // load cached card lists so stats/top cards fill in
  S.tracked.filter(s => !cardsCache[sk(s)]).forEach(s => idb.get('cards:' + sk(s)).then(c => { if (c) { cardsCache[sk(s)] = c; if (ui.page === 'games') renderGames(); } }).catch(() => {}));
}

function trackedFor(game) { return S.tracked.filter(s => (game === 'all' || s.game === game) && (s.lang || 'en') === LANG()); }

function renderHome() {
  $('title').textContent = (ui.game === 'all' ? 'All games' : GAMES[ui.game].name) + (LANG() === 'ja' ? ' (JP)' : '');
  const sets = trackedFor(ui.game);
  let o = 0, t = 0, v = 0, mv = 0, cp = 0;
  sets.forEach(s => { const x = statFor(s); o += x.o; t += x.t; v += x.v; mv += x.mv; cp += x.copies; });
  let h = `<div class="row" style="margin-bottom:12px"><button data-go="games">← Home</button></div><div class="stats">
    <div class="stat"><b>${t ? Math.round(o / t * 100) : 0}%</b><span>complete · ${sets.length} sets</span></div>
    <div class="stat"><b>${o}<span style="font-size:14px"> / ${t}</span></b><span>unique cards owned</span></div>
    <div class="stat"><b>${t - o}</b><span>missing</span></div>
    <div class="stat"><b>${money(v)}</b><span>collection value · ${cp} copies</span></div>
    <div class="stat"><b>${money(mv)}</b><span>cost to finish (market)</span></div></div>`;
  if (!sets.length) h += `<div class="empty"><h3>No sets tracked yet</h3><p>Tap <b>Add sets</b> below to pick sets from Pokémon, Lorcana or One Piece. Card lists, images and prices load automatically.</p><button class="pri" data-go="browse">Add sets</button></div>`;
  else h += `<div class="sets">${sets.map(s => { const x = statFor(s), g = GAMES[s.game]; return `<button class="set" style="--g:${g.color}" data-open="${esc(sk(s))}">
      ${safeUrl(s.logo) ? `<img src="${esc(s.logo)}" alt="" loading="lazy">` : ''}
      <span class="t"><small>${g.name} · ${esc(s.code || '')}</small><h3>${esc(s.name)}</h3><span class="bar"><i style="width:${x.p}%"></i></span>
      <small>${x.o}/${x.t} · ${x.p}% · ${x.t - x.o} missing${x.v ? ' · ' + money(x.v) : ''}</small></span></button>`; }).join('')}</div>`;
  $('view').innerHTML = h;
  // warm card lists from IndexedDB so stats appear
  sets.filter(s => !cardsCache[sk(s)]).forEach(s => idb.get('cards:' + sk(s)).then(c => { if (c) { cardsCache[sk(s)] = c; if (ui.page === 'home') renderHome(); } }).catch(() => {}));
}

function cardTile(set, c, showSet) {
  const q = qty(set, c), w = S.want[ck(set, c)];
  return `<div class="c${q ? ' own' : ''}" style="--g:${GAMES[set.game].color}" data-card="${esc(c.id)}" data-sk="${esc(sk(set))}">
    <button class="im" aria-label="${esc(c.name)}">${safeUrl(c.img) ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : esc(c.name)}</button>
    ${q ? `<span class="q">${q}</span>` : ''}${w ? '<span class="w">⭐</span>' : ''}
    <div class="meta"><span class="nm">${esc(c.name)}</span><span class="sub"><span>#${esc(c.n)}</span><span>${c.price ? money(c.price) : ''}</span></span>
    ${showSet ? `<span class="sub"><span>${esc(set.name)}</span></span>` : ''}</div></div>`;
}

async function renderSet() {
  const set = S.tracked.find(s => sk(s) === ui.set);
  if (!set) { ui.page = 'home'; return render(); }
  $('title').textContent = set.name;
  const g = GAMES[set.game];
  $('view').innerHTML = `<div class="row"><button data-go="home">← Back</button></div><p class="hint">Loading cards…</p>`;
  let cards;
  try { cards = await loadCards(set); }
  catch (e) { $('view').innerHTML = `<div class="row"><button data-go="home">← Back</button></div><div class="empty" style="margin-top:12px">Couldn't load this set: ${esc(e.message)}.<br>Check your connection and try again.</div>`; return; }
  if (ui.page !== 'set') return;
  const x = statFor(set), q = ui.q.toLowerCase();
  const rarities = [...new Set(cards.map(c => c.r).filter(Boolean))];
  let list = cards.filter(c => {
    const o = qty(set, c) > 0, w = S.want[ck(set, c)];
    if (ui.filter === 'owned' && !o) return false;
    if (ui.filter === 'missing' && o) return false;
    if (ui.filter === 'want' && !w) return false;
    if (ui.rarity && c.r !== ui.rarity) return false;
    return !q || (c.n + ' ' + c.name + ' ' + c.r).toLowerCase().includes(q);
  });
  if (ui.sort === 'price') list = list.slice().sort((a, b) => (b.price || 0) - (a.price || 0));
  if (ui.sort === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
  const byR = rarities.map(r => { const a = cards.filter(c => c.r === r); return `${esc(r)} ${a.filter(c => qty(set, c)).length}/${a.length}`; }).join(' · ');
  $('view').innerHTML = `<div style="--g:${g.color}">
    <div class="row" style="justify-content:space-between"><button data-go="home">← Back</button>
      <span class="row"><button id="offline">Save offline</button><button id="refresh">Refresh prices</button></span></div>
    <p class="hint" style="margin:12px 0 6px">${g.name} · ${esc(set.code || '')} · <b style="color:var(--ink)">${x.o}/${x.t}</b> owned (${x.p}%) · ${x.t - x.o} missing · value ${money(x.v)} · to finish ${money(x.mv)}</p>
    <div class="bar" style="height:12px"><i style="width:${x.p}%"></i></div>
    ${byR ? `<p class="hint">${byR}</p>` : ''}${enriching[sk(set)] ? '<p class="hint" id="enrich">Loading rarities & prices…</p>' : ''}
    <div class="row" style="margin-top:10px">
      <input id="q" type="search" placeholder="Search name or number" value="${esc(ui.q)}" aria-label="Search">
      <select id="flt" aria-label="Filter">${[['all', 'All'], ['missing', 'Missing'], ['owned', 'Owned'], ['want', 'Wishlist']].map(([k, n]) => `<option value="${k}"${ui.filter === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <select id="rar" aria-label="Rarity"><option value="">All rarities</option>${rarities.map(r => `<option${ui.rarity === r ? ' selected' : ''}>${esc(r)}</option>`).join('')}</select>
      <select id="sort" aria-label="Sort">${[['num', 'By number'], ['price', 'By price'], ['name', 'By name']].map(([k, n]) => `<option value="${k}"${ui.sort === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <button id="quick" aria-pressed="${ui.quick}" style="${ui.quick ? 'background:var(--ok);color:#000;border-color:var(--ok)' : ''}">${ui.quick ? 'Quick add: ON' : 'Quick add'}</button>
    </div>
    <p class="hint">${ui.quick ? 'Tap a card to add one copy. Turn off Quick add to see details.' : 'Tap a card for details, quantity and wishlist.'} Showing ${list.length}.</p>
    ${list.length ? `<div class="grid">${list.map(c => cardTile(set, c)).join('')}</div>` : '<div class="empty">No cards match.</div>'}
    <p style="margin-top:24px"><button id="untrack" style="color:var(--op)">Stop tracking this set</button></p></div>`;
}

async function renderList(kind) {
  $('title').textContent = kind === 'missing' ? 'Missing cards' : 'Wishlist';
  const sets = trackedFor(ui.game);
  if (!sets.length) { $('view').innerHTML = `<div class="empty">Track some sets first.<br><br><button class="pri" data-go="browse">Add sets</button></div>`; return; }
  $('view').innerHTML = '<p class="hint">Loading…</p>';
  for (const s of sets) { try { await loadCards(s); } catch (e) {} }
  if (ui.page !== kind) return;
  const q = ui.q.toLowerCase();
  let total = 0, cost = 0, h = '';
  for (const s of sets) {
    const cards = (cardsCache[sk(s)] || []).filter(c => (kind === 'missing' ? !qty(s, c) : S.want[ck(s, c)]) && (!q || (c.n + ' ' + c.name + ' ' + c.r).toLowerCase().includes(q)));
    if (!cards.length) continue;
    total += cards.length; cards.forEach(c => cost += c.price || 0);
    h += `<div class="sec"><h3>${esc(s.name)} <span class="hint">${GAMES[s.game].name}</span></h3><span class="hint">${cards.length} · ${money(cards.reduce((a, c) => a + (c.price || 0), 0))}</span></div>
      <div class="grid">${cards.map(c => cardTile(s, c)).join('')}</div>`;
  }
  $('view').innerHTML = `<div class="row"><input id="q" type="search" placeholder="Search e.g. Charizard, OP05-119, Elsa" value="${esc(ui.q)}" aria-label="Search"></div>
    <p class="hint">${total} card${total === 1 ? '' : 's'} · about ${money(cost)} at market</p>
    ${h || `<div class="empty">${kind === 'missing' ? 'Nothing missing here 🎉' : 'Open a card and tap “Add to wishlist”.'}</div>`}`;
}

async function renderBrowse() {
  $('title').textContent = 'Add sets';
  const gk = ui.browseGame, g = GAMES[gk], lang = LANG(), ck2 = gk + ':' + lang;
  $('view').innerHTML = `<div class="row"><input id="bq" type="search" placeholder="Search ${g.name} sets" value="${esc(ui.browseQ)}" aria-label="Search sets"></div><p class="hint">Loading ${g.name} sets…</p>`;
  let sets = setsCache[ck2];
  if (!sets) {
    try { sets = setsCache[ck2] = await g.sets(lang); idb.set('sets:' + ck2, sets).catch(() => {}); }
    catch (e) { sets = await idb.get('sets:' + ck2).catch(() => null); if (sets) setsCache[ck2] = sets; else { $('view').querySelector('.hint').textContent = 'Couldn\'t reach the ' + g.name + ' card database (' + e.message + '). Check your connection.'; return; } }
  }
  if (ui.page !== 'browse' || ui.browseGame !== gk || LANG() !== lang) return;
  const q = ui.browseQ.toLowerCase();
  const list = sets.filter(s => !q || (s.name + ' ' + s.code + ' ' + (s.series || '')).toLowerCase().includes(q));
  const tracked = new Set(S.tracked.map(sk));
  $('view').querySelector('.hint').outerHTML = `<p class="hint">${list.length} ${lang === 'ja' ? 'Japanese' : 'English'} sets. Tap to start tracking.${lang === 'ja' && gk !== 'pk' ? ' Japanese ' + g.name + ' cards use the same card numbers as English, so these lists cover your Japanese prints too (Japan-only sets appear once released in English).' : ''}${lang === 'ja' && gk === 'pk' ? ' Prices are Cardmarket (€) converted to approx. USD.' : ''}</p><div class="sets" style="--g:${g.color}">${list.map(s => {
    const on = tracked.has(sk({ game: gk, id: s.id, lang }));
    return `<button class="set" data-track="${esc(s.id)}" ${on ? 'style="opacity:.6"' : ''}>${safeUrl(s.logo) ? `<img src="${esc(s.logo)}" alt="" loading="lazy">` : ''}
      <span class="t"><small>${esc(s.code || '')}${s.series ? ' · ' + esc(s.series) : ''}${s.release ? ' · ' + esc(String(s.release).slice(0, 10)) : ''}${s.kind === 'deck' ? ' · Starter deck' : ''}</small><h3>${esc(s.name)}</h3>
      <small>${on ? '✓ Tracking' : (s.total ? s.total + ' cards (' + s.all + ' with secrets)' : '+ Track this set')}</small></span></button>`; }).join('')}</div>`;
}

function renderSettings() {
  $('title').textContent = 'More';
  $('view').innerHTML = `
    <h2>Backup</h2><p class="hint">Your collection is stored on this device only. Export a backup now and then, and import it to move to a new phone or computer.</p>
    <div class="row"><button class="pri" id="exp">Export backup</button><button id="imp">Import backup</button></div>
    <h2 style="margin-top:24px">Offline use</h2><p class="hint">Sets you've opened work offline. To have card pictures offline too (e.g. at a tradeshow), tap <b>Save all offline</b> on Wi-Fi first.</p>
    <div class="row"><button id="offAll">Save all tracked sets offline</button></div><p class="prog" id="prog"></p>
    <h2 style="margin-top:24px">Prices</h2><p class="hint">Prices are TCGplayer market prices (USD) from each database, refreshed when you tap Refresh in a set.</p>
    <div class="row"><button id="refAll">Refresh all prices</button></div>
    <p class="hint" style="margin-top:28px">Card data: TCGdex · Lorcast · OPTCG API. Not affiliated with The Pokémon Company, Disney/Ravensburger or Bandai.</p>`;
}

/* ---------- card detail sheet ---------- */
function openCard(skey, cid) {
  const set = S.tracked.find(s => sk(s) === skey); const c = (cardsCache[skey] || []).find(x => String(x.id) === String(cid));
  if (!set || !c) return;
  const draw = () => {
    const q = qty(set, c), w = S.want[ck(set, c)];
    $('sheetIn').innerHTML = `<div class="detail">${safeUrl(c.imgL || c.img) ? `<img src="${esc(c.imgL || c.img)}" alt="">` : '<div></div>'}
      <div><small class="hint">${GAMES[set.game].name} · ${esc(set.name)} · #${esc(c.n)}</small><h2 style="margin:4px 0">${esc(c.name)}</h2>
      <p class="hint" style="margin:0">${esc(c.r)}${c.price ? ' · Market ' + money(c.price) : ''}</p>
      <div class="qty"><button data-d="-1" aria-label="Remove one">−</button><b>${q}</b><button data-d="1" aria-label="Add one" class="pri">+</button></div>
      <button data-wish style="width:100%">${w ? '★ On wishlist — remove' : '☆ Add to wishlist'}</button>
      <button data-close style="width:100%;margin-top:8px">Done</button></div></div>`;
  };
  draw(); $('sheet').classList.add('on');
  $('sheetIn').onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.d) { const k = ck(set, c), n = Math.max(0, (S.own[k] || 0) + +t.dataset.d); if (n) S.own[k] = n; else delete S.own[k]; save(); draw(); }
    else if (t.hasAttribute('data-wish')) { const k = ck(set, c); if (S.want[k]) delete S.want[k]; else S.want[k] = 1; save(); draw(); }
    else if (t.hasAttribute('data-close')) closeSheet();
  };
}
function closeSheet() { $('sheet').classList.remove('on'); render(); }
$('sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

/* ---------- offline image caching ---------- */
async function cacheImages(sets) {
  if (!('caches' in window)) return toast('Offline saving not supported here');
  const cache = await caches.open('tcghub-img-v1');
  let urls = [];
  for (const s of sets) { try { const cs = await loadCards(s); cs.forEach(c => { if (safeUrl(c.img)) urls.push(c.img); }); if (safeUrl(s.logo)) urls.push(s.logo); } catch (e) {} }
  urls = [...new Set(urls)];
  let done = 0; const prog = $('prog');
  const worker = async () => { while (urls.length) { const u = urls.pop(); try { if (!(await cache.match(u))) { const r = await fetch(u, { mode: 'no-cors' }); await cache.put(u, r); } } catch (e) {} done++; if (prog) prog.textContent = `Saved ${done} images…`; } };
  const total = urls.length;
  await Promise.all(Array.from({ length: 6 }, worker));
  if (prog) prog.textContent = `Done — ${total} images available offline.`;
  toast('Saved for offline');
}

/* ---------- events ---------- */
$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; ui.page = b.dataset.p; ui.q = ''; render(); scrollTo(0, 0); });
$('games').addEventListener('click', e => { const b = e.target.closest('[data-chip]'); if (!b) return; ui[b.dataset.chip] = b.dataset.v; render(); });

$('view').addEventListener('click', async e => {
  const t = e.target;
  const gm = t.closest('[data-game]');
  if (gm) { ui.game = gm.dataset.game; ui.browseGame = gm.dataset.game;
    ui.page = trackedFor(ui.game).length ? 'home' : 'browse'; render(); scrollTo(0, 0); return; }
  const go = t.closest('[data-go]'); if (go) { ui.page = go.dataset.go; render(); return; }
  const op = t.closest('[data-open]'); if (op) { ui.set = op.dataset.open; ui.page = 'set'; ui.q = ''; ui.filter = 'all'; ui.rarity = ''; render(); scrollTo(0, 0); return; }
  const tr = t.closest('[data-track]');
  if (tr) {
    const gk = ui.browseGame, lang = LANG(), s = setsCache[gk + ':' + lang].find(x => String(x.id) === tr.dataset.track);
    const key = sk({ game: gk, id: s.id, lang });
    if (S.tracked.some(x => sk(x) === key)) { ui.set = key; ui.page = 'set'; render(); return; }
    S.tracked.push(Object.assign({ game: gk, lang }, s)); save(); toast('Tracking ' + s.name); renderBrowse(); return;
  }
  const tile = t.closest('.c');
  if (tile) {
    const skey = tile.dataset.sk, set = S.tracked.find(s => sk(s) === skey);
    if (ui.page === 'set' && ui.quick) { const c = cardsCache[skey].find(x => String(x.id) === tile.dataset.card); const k = ck(set, c); S.own[k] = (S.own[k] || 0) + 1; save(); toast('+1 ' + c.name); renderSet(); }
    else openCard(skey, tile.dataset.card);
    return;
  }
  const set = S.tracked.find(s => sk(s) === ui.set);
  if (t.id === 'quick') { ui.quick = !ui.quick; renderSet(); }
  if (t.id === 'refresh' && set) { t.disabled = true; t.textContent = 'Refreshing…'; try { await loadCards(set, true); toast('Prices updated'); } catch (err) { toast('Refresh failed — offline?'); } renderSet(); }
  if (t.id === 'offline' && set) { t.disabled = true; t.textContent = 'Saving…'; await cacheImages([set]); t.textContent = 'Saved ✓'; }
  if (t.id === 'untrack' && set) { if (t.dataset.sure) { S.tracked = S.tracked.filter(x => x !== set); save(); idb.del('cards:' + sk(set)).catch(() => {}); ui.page = 'home'; render(); } else { t.dataset.sure = 1; t.textContent = 'Tap again to remove (your owned counts are kept)'; } }
  if (t.id === 'exp') exportData();
  if (t.id === 'imp') $('file').click();
  if (t.id === 'offAll') { t.disabled = true; await cacheImages(S.tracked); t.disabled = false; }
  if (t.id === 'refAll') { t.disabled = true; let ok = 0; for (const s of S.tracked) { try { await loadCards(s, true); ok++; } catch (err) {} $('prog').textContent = `Refreshed ${ok}/${S.tracked.length}`; } t.disabled = false; toast('Prices refreshed'); }
  });

let qT;
$('view').addEventListener('input', e => {
  if (e.target.id === 'q' || e.target.id === 'bq') {
    const id = e.target.id; ui[id === 'q' ? 'q' : 'browseQ'] = e.target.value;
    clearTimeout(qT); qT = setTimeout(async () => { await render(); const el = $(id); if (el) { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); } }, 250);
  }
});
$('view').addEventListener('change', e => {
  const m = { flt: 'filter', rar: 'rarity', sort: 'sort' }[e.target.id];
  if (m) { ui[m] = e.target.value; renderSet(); }
});

/* ---------- backup ---------- */
function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'tcghub', v: 2, date: new Date().toISOString(), tracked: S.tracked, own: S.own, want: S.want })], { type: 'application/json' });
  const name = 'tcg-collection-' + new Date().toISOString().slice(0, 10) + '.json';
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: 'TCG collection backup' }).catch(() => {}); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
$('file').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const d = JSON.parse(await f.text()); if (!Array.isArray(d.tracked)) throw 0; S.tracked = d.tracked; S.own = d.own || {}; S.want = d.want || {}; save(); toast('Backup restored'); ui.page = 'home'; render(); }
  catch (err) { toast("That file isn't a TCG Hub backup"); }
  e.target.value = '';
});

/* ---------- online indicator + service worker ---------- */
const net = () => { const n = $('net'); n.textContent = navigator.onLine ? 'Online' : 'Offline'; n.classList.toggle('off', !navigator.onLine); };
addEventListener('online', net); addEventListener('offline', net); net();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

render();
})();
