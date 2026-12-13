/* TCG Hub — Shop: find cheap copies of the cards you're missing, collect them in a cart, then hand the list to the marketplace.
   Prices: data/shop/<en|ja|lc|op>/<setId>.json, written nightly by scripts/price-snapshot.mjs (TCGplayer via tcgcsv).
   The app never takes payment: checkout happens on TCGplayer (Mass Entry fills its cart) or, for Japanese Lorcana / One Piece prints,
   on Japanese shops from a copyable list. Only lower-end cards (not AR-and-above) are listed. */
(() => {
'use strict';
const H = () => window.TCGHub;
const W = ms => new Promise(r => setTimeout(r, ms));
const shopFiles = {};
const shopFile = s => { const p = s.game === 'pk' ? `data/shop/${s.lang || 'en'}/${s.id}.json` : `data/shop/${s.game}/${s.id}.json`;
  return shopFiles[p] || (shopFiles[p] = fetch(p, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null)); };
const GAME_OF = { pk: 'Pokémon', lc: 'Lorcana', op: 'One Piece' };
const view = { tab: 'list', game: '', more: 0 };
const PAGE = 150;

// where a card can be bought: TCGplayer sells English Pokémon, Japanese Pokémon, English Lorcana and English One Piece.
// Japanese Lorcana / One Piece prints aren't on TCGplayer, so they go on a list for Japanese shops.
const route = s => (s.game !== 'pk' && s.lang === 'ja') ? 'jp' : 'tcg';
const cap = () => { const v = +(H().S.settings.shopCap); return v > 0 ? v : 5; };
const cart = () => (H().S.cart = H().S.cart || {});

// every missing lower-end card in the sets you've started, with today's cheapest TCGplayer listing
async function gather() {
  const h = H(), sets = h.collected();
  await Promise.all(sets.map(s => h.loadCards(s).catch(() => {})));
  const [fx, files] = await Promise.all([h.fxRates(), Promise.all(sets.map(shopFile))]);
  const rows = [];
  sets.forEach((s, i) => {
    const f = files[i];
    for (const c of h.visible(s)) {
      if (c.v === 'foil' || h.qty(s, c) || h.isHighEnd(s, c)) continue;
      const x = f && f.c && f.c[c.id];
      // TCGplayer's lowest listing is often a played or damaged copy, so totals use the market price (what near-mint copies sell for)
      const usd = x ? (x[3] || x[2]) : 0;
      rows.push({ s, c, key: h.ck(s, c), pid: x && x[0], tname: x && x[1], line: f && f.line, code: f && f.set, usd, sgd: usd * fx.now.usd, low: x ? x[2] * fx.now.usd : 0, route: route(s) });
    }
  });
  return { rows, fx };
}

async function render() {
  const h = H(), $ = h.$;
  $('title').textContent = 'Shop';
  const sets = h.collected();
  if (!sets.length) { $('view').innerHTML = `<div class="empty">Tick off some cards in a set first. The cards you're still missing, and what they cost, show up here.<br><br><button class="pri" data-go="games">Open your binders</button></div>`; return; }
  if (!$('shopRoot')) $('view').innerHTML = '<p class="hint">Finding prices…</p>';
  const { rows } = await gather();
  if (h.ui.page !== 'shop') return;
  const inCart = cart(), c$ = rows.filter(r => inCart[r.key]);
  const cartTotal = c$.reduce((a, r) => a + r.sgd, 0);
  $('view').innerHTML = `<div id="shopRoot">
    <div class="shtabs seg2" role="tablist">
      <button role="tab" data-shop-tab="list" aria-selected="${view.tab === 'list'}">Missing cards</button>
      <button role="tab" data-shop-tab="cart" aria-selected="${view.tab === 'cart'}">Cart${c$.length ? ` <span class="shbadge">${c$.length}</span>` : ''}</button>
    </div>
    ${view.tab === 'cart' ? cartView(c$, cartTotal) : listView(rows, cartTotal, c$.length)}
  </div>`;
}

function listView(rows, cartTotal, nCart) {
  const h = H(), esc = h.esc, q = (h.ui.q || '').toLowerCase(), max = cap();
  const priced = rows.filter(r => r.usd > 0);
  const list = priced.filter(r => r.sgd <= max && (!view.game || r.s.game === view.game)
      && (!q || `${r.c.n} ${r.c.name} ${r.c.r} ${r.s.name}`.toLowerCase().includes(q)))
    .sort((a, b) => a.sgd - b.sgd || a.s.name.localeCompare(b.s.name));
  const shown = list.slice(0, PAGE + view.more);
  const notAdded = list.filter(r => !cart()[r.key]);
  const total = list.reduce((a, r) => a + r.sgd, 0), noPrice = rows.length - priced.length;
  const games = [...new Set(rows.map(r => r.s.game))];
  return `<div class="shcap"><label for="shCap">Cards up to <b id="shCapV">${h.sgd(max)}</b> each</label>
      <input id="shCap" type="range" min="0.5" max="20" step="0.5" value="${max}" aria-label="Most you'd pay per card"></div>
    <div class="row shfil">${games.length > 1 ? ['', ...games].map(g => `<button class="kchip" data-shop-game="${g}" aria-pressed="${view.game === g}">${g ? GAME_OF[g] : 'All games'}</button>`).join('') : ''}</div>
    <div class="row"><input id="q" type="search" placeholder="Search e.g. Pikachu, OP05-001, Stitch" value="${esc(h.ui.q || '')}" aria-label="Search"></div>
    <p class="hint">${list.length} missing card${list.length === 1 ? '' : 's'} at ${h.sgd(max)} or less · about ${h.sgd(total)} for all of them before shipping.
      Market prices; only cards below AR level are listed.${noPrice ? ` ${noPrice} missing card${noPrice === 1 ? ' has' : 's have'} no TCGplayer price yet.` : ''}</p>
    ${notAdded.length ? `<div class="row"><button class="pri" data-shop-addall>Add all ${notAdded.length} to cart</button></div>` : ''}
    ${shown.length ? `<div class="shlist">${shown.map(rowHtml).join('')}</div>` : `<div class="empty">Nothing missing at ${h.sgd(max)} or less. Move the slider up to see pricier cards.</div>`}
    ${list.length > shown.length ? `<div class="row" style="justify-content:center;margin-top:12px"><button data-shop-more>Show ${Math.min(PAGE, list.length - shown.length)} more</button></div>` : ''}
    ${nCart ? `<button class="shfab pri" data-shop-tab="cart">View cart · ${nCart} card${nCart === 1 ? '' : 's'} · ${h.sgd(cartTotal)}</button>` : ''}`;
}

function rowHtml(r) {
  const h = H(), esc = h.esc, inC = !!cart()[r.key];
  return `<div class="shrow" data-key="${esc(r.key)}">
    ${r.c.img ? `<img src="${esc(r.c.img)}" alt="" loading="lazy" decoding="async">` : '<span class="shimg"></span>'}
    <div class="shtxt"><b>${esc(r.c.name)}</b><small>${esc(r.s.name)} · ${esc(r.c.n)}${r.c.r ? ' · ' + esc(r.c.r) : ''}${r.s.lang === 'ja' ? ' · Japanese' : ''}</small>
      ${r.route === 'jp' ? '<small class="shnote">Price is for the English print. Japanese copies come from Japanese shops.</small>' : ''}</div>
    <div class="shpr"><b>${h.sgd(r.sgd)}</b>${r.low && r.sgd - r.low > .05 ? `<small>from ${h.sgd(r.low)}</small>` : ''}</div>
    <button class="${inC ? '' : 'pri'} shadd" data-shop-toggle="${esc(r.key)}" aria-pressed="${inC}">${inC ? 'In cart ✓' : 'Add'}</button>
  </div>`;
}

// Mass Entry: one link per TCGplayer product line; long lists split so the link stays a sane length
function massEntryLinks(rows) {
  const by = {};
  rows.filter(r => r.route === 'tcg' && r.tname && r.code).forEach(r => (by[r.line] = by[r.line] || []).push(`1 ${r.tname} [${r.code}]`));
  const out = [];
  for (const [line, lines] of Object.entries(by)) for (let i = 0; i < lines.length; i += 60) {
    out.push({ line, n: Math.min(60, lines.length - i), url: `https://www.tcgplayer.com/massentry?productline=${encodeURIComponent(line)}&c=${lines.slice(i, i + 60).map(encodeURIComponent).join('||')}` });
  }
  return out;
}
const LINE_LBL = { 'Pokemon': 'English Pokémon', 'Pokemon Japan': 'Japanese Pokémon', 'Lorcana TCG': 'Lorcana', 'One Piece Card Game': 'One Piece' };

function cartView(rows, total) {
  const h = H(), esc = h.esc;
  if (!rows.length) return `<div class="empty">Your cart is empty. Add cards from <button class="linkbtn" data-shop-tab="list">Missing cards</button>.</div>`;
  const tcg = rows.filter(r => r.route === 'tcg'), jp = rows.filter(r => r.route === 'jp');
  const sub = list => h.sgd(list.reduce((a, r) => a + r.sgd, 0));
  const links = massEntryLinks(tcg);
  const item = r => `<div class="shrow sm" data-key="${esc(r.key)}">${r.c.img ? `<img src="${esc(r.c.img)}" alt="" loading="lazy" decoding="async">` : '<span class="shimg"></span>'}
      <div class="shtxt"><b>${esc(r.c.name)}</b><small>${esc(r.s.name)} · ${esc(r.c.n)}</small></div><div class="shpr"><b>${h.sgd(r.sgd)}</b></div>
      <button class="shx" data-shop-toggle="${esc(r.key)}" aria-label="Remove ${esc(r.c.name)}">✕</button></div>`;
  return `<p class="hint">${rows.length} card${rows.length === 1 ? '' : 's'} · about <b>${h.sgd(total)}</b> for the cards, before shipping. Prices are today's TCGplayer market prices; the cheapest listings TCGplayer picks can be lower.</p>
    ${tcg.length ? `<section class="shgrp"><h3>TCGplayer <small>${tcg.length} cards · ${sub(tcg)}</small></h3>
      <ol class="shsteps">
        <li>Tap a button below. TCGplayer opens with these cards ready; tap <b>Add to Cart</b> there.</li>
        <li>In TCGplayer's cart, tap <b>Optimize</b> so it uses the fewest sellers. Each seller charges its own shipping to Singapore (about US$20 each in our test), so fewer sellers saves a lot.</li>
        <li>To pay less on shipping, check out to a parcel forwarder's US address (<a href="https://www.myus.com/welcome/tcgplayer/" target="_blank" rel="noopener noreferrer">MyUS</a>, TCGplayer's partner, or <a href="https://www.buyandship.com.sg/" target="_blank" rel="noopener noreferrer">Buy&amp;Ship</a>), which combines every seller's parcel into one shipment to your home.</li>
        <li>Pay on TCGplayer. When the cards arrive, tick them off in your binder.</li>
      </ol>
      <p class="hint">If TCGplayer says cards "could not be found based on your selected preferences", no seller of them ships to Singapore right now. Set TCGplayer's <b>Shipping to</b> (top of its page) to <b>United States</b> and use your forwarder's address; far more sellers ship within the US.</p>
      <div class="row">${links.map(l => `<a class="btn pri" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">Open ${LINE_LBL[l.line] || l.line} in TCGplayer (${l.n}) ↗</a>`).join('')}</div>
      <div class="shitems">${tcg.map(item).join('')}</div></section>` : ''}
    ${jp.length ? `<section class="shgrp"><h3>Japanese shops <small>${jp.length} cards · about ${sub(jp)} (English-print prices as a guide)</small></h3>
      <ol class="shsteps">
        <li>Japanese Lorcana and One Piece cards aren't on TCGplayer. Japanese shops like Yuyu-tei and Card Rush mostly ship only inside Japan, so order through a proxy service such as <a href="https://buyee.jp/" target="_blank" rel="noopener noreferrer">Buyee</a>, which buys and ships to Singapore for you.</li>
        <li>Copy the list, or open each card's search below.</li>
      </ol>
      <div class="row"><button class="pri" data-shop-copy="jp">Copy list</button></div>
      <div class="shitems">${jp.map(r => item(r).replace('</div><div class="shpr">', `<span class="shlinks">${jpLinks(r)}</span></div><div class="shpr">`)).join('')}</div></section>` : ''}
    <div class="row" style="margin-top:18px"><button data-shop-copy="all">Copy whole list</button><button data-shop-clear>Empty cart</button></div>`;
}
function jpLinks(r) {
  const q = encodeURIComponent, n = r.c.n;
  const L = r.s.game === 'op' ? [['Yuyu-tei', `https://yuyu-tei.jp/sell/opc/s/search?search_word=${q(n)}`], ['SNKRDUNK', `https://snkrdunk.com/search?keywords=${q(n)}`]]
    : [['SNKRDUNK', `https://snkrdunk.com/search?keywords=${q(r.c.name.split(' – ')[0])}`]];
  return L.map(([k, u]) => `<a href="${H().esc(u)}" target="_blank" rel="noopener noreferrer">${k} ↗</a>`).join(' ');
}

async function onClick(e) {
  const h = H(); if (!h || h.ui.page !== 'shop') return;
  const t = e.target.closest('[data-shop-tab],[data-shop-game],[data-shop-toggle],[data-shop-addall],[data-shop-more],[data-shop-clear],[data-shop-copy]');
  if (!t) return;
  if (t.dataset.shopTab) { view.tab = t.dataset.shopTab; scrollTo(0, 0); return h.swap(render, 'soft'); }
  if (t.dataset.shopGame !== undefined) { view.game = t.dataset.shopGame; view.more = 0; return h.swap(render, 'soft'); }
  if (t.hasAttribute('data-shop-more')) { view.more += PAGE; return render(); }
  if (t.dataset.shopToggle) {
    const k = t.dataset.shopToggle, c = cart();
    if (c[k]) delete c[k]; else c[k] = 1;
    h.save();
    if (view.tab === 'cart') { const row = t.closest('.shrow'); if (row) { row.classList.add('gone'); await W(220); } }
    return render();
  }
  if (t.hasAttribute('data-shop-addall')) {
    const { rows } = await gather(), max = cap(), q = (h.ui.q || '').toLowerCase(), c = cart(); let n = 0;
    rows.filter(r => r.usd > 0 && r.sgd <= max && (!view.game || r.s.game === view.game) && (!q || `${r.c.n} ${r.c.name} ${r.c.r} ${r.s.name}`.toLowerCase().includes(q)))
      .forEach(r => { if (!c[r.key]) { c[r.key] = 1; n++; } });
    h.save(); h.toast(`Added ${n} card${n === 1 ? '' : 's'} to your cart`); return render();
  }
  if (t.hasAttribute('data-shop-clear')) { if (!confirm('Empty your cart?')) return; h.S.cart = {}; h.save(); return render(); }
  if (t.dataset.shopCopy) {
    const { rows } = await gather(), c = cart();
    const pick = rows.filter(r => c[r.key] && (t.dataset.shopCopy === 'all' || r.route === t.dataset.shopCopy));
    const txt = pick.map(r => `1 ${r.c.n} ${r.c.name} (${r.s.name}${r.s.lang === 'ja' ? ', Japanese' : ''})`).join('\n');
    try { await navigator.clipboard.writeText(txt); h.toast(`Copied ${pick.length} card${pick.length === 1 ? '' : 's'}`); }
    catch (err) { prompt('Copy your list:', txt); }
  }
}
let capT;
function onInput(e) {
  const h = H(); if (!h || h.ui.page !== 'shop' || e.target.id !== 'shCap') return;
  const v = +e.target.value; h.$('shCapV').textContent = h.sgd(v);
  clearTimeout(capT); capT = setTimeout(() => { h.S.settings.shopCap = v; h.save(); view.more = 0; render(); }, 200);
}

function init() {
  const v = document.getElementById('view'); if (!v || !window.TCGHub) return setTimeout(init, 50);
  v.addEventListener('click', onClick);
  v.addEventListener('input', onInput);
  if (H().ui.page === 'shop') render();
}
window.tcgShop = { render };
init();
})();
