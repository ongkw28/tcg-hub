/* TCG Hub — Shop: find cheap copies of the cards you're missing, collect them in a cart, then hand the list to the marketplace.
   Prices: data/shop/<en|ja|lc|op>/<setId>.json, written nightly by scripts/price-snapshot.mjs (TCGplayer via tcgcsv).
   The app never takes payment: checkout happens on TCGplayer (Mass Entry fills its cart) or, for Japanese Lorcana / One Piece prints,
   on Japanese shops from a copyable list. Every missing card is listed, Lorcana cold foils included; the slider caps the price. */
(() => {
'use strict';
const H = () => window.TCGHub;
const W = ms => new Promise(r => setTimeout(r, ms));
const shopFiles = {};
const shopFile = s => { const p = s.game === 'pk' ? `data/shop/${s.lang || 'en'}/${s.id}.json` : `data/shop/${s.game}/${s.id}.json`;
  return shopFiles[p] || (shopFiles[p] = fetch(p, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null)); };
const GAME_OF = { pk: 'Pokémon', lc: 'Lorcana', op: 'One Piece' };
const view = { tab: 'list', game: '', set: '', print: '', sort: 'num', more: 0 };
const PAGE = 150;

// where a card can be bought: TCGplayer sells English Pokémon, Japanese Pokémon, English Lorcana and English One Piece.
// Japanese Lorcana / One Piece prints aren't on TCGplayer, so they go on a list for Japanese shops.
const route = s => (s.game !== 'pk' && s.lang === 'ja') ? 'jp' : 'tcg';
// price slider: S$0.50 to S$100, and its last stop means no limit
const STOPS = [0.5, 1, 2, 3, 5, 7.5, 10, 15, 20, 30, 50, 75, 100, Infinity];
const cap = () => { const v = H().S.settings.shopCap; return v === 'any' ? Infinity : +v > 0 ? +v : 5; };
const capLabel = v => v === Infinity ? 'at any price' : `up to <b>${H().sgd(v)}</b> each`;
const stopOf = v => { const i = STOPS.findIndex(x => x >= v); return i < 0 ? STOPS.length - 1 : i; };
const cart = () => (H().S.cart = H().S.cart || {});

// every missing lower-end card in the sets you've started, with today's cheapest TCGplayer listing
async function gather() {
  const h = H(), sets = h.collected();
  await Promise.all(sets.map(s => h.loadCards(s).catch(() => {})));
  const [fx, files] = await Promise.all([h.fxRates(), Promise.all(sets.map(shopFile))]);
  const rows = [];
  sets.forEach((s, i) => {
    const f = files[i];
    for (const c of h.allCards(s)) {   // every printing, Lorcana cold foils included even when the binder hides them
      if (h.qty(s, c)) continue;
      const x = f && f.c && f.c[c.id];
      // TCGplayer's lowest listing is often a played or damaged copy, so totals use the market price (what near-mint copies sell for)
      const usd = x ? (x[3] || x[2]) : 0;
      rows.push({ s, c, foil: c.v === 'foil', hi: c.v !== 'foil' && h.isHighEnd(s, c), key: h.ck(s, c), pid: x && x[0], tname: x && x[1], line: f && f.line, code: f && f.set, usd, sgd: usd * fx.now.usd, low: x ? x[2] * fx.now.usd : 0, route: route(s) });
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
  lastRows = rows;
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

// Missing cards: choose a game, then a set, then add cards from that set's missing list
const LANG = { en: 'English', ja: 'Japanese' };
const byNum = (a, b) => String(a.c.n).localeCompare(String(b.c.n), undefined, { numeric: true }) || (a.foil - b.foil);
const sum = list => list.reduce((a, r) => a + r.sgd, 0);
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
// what kind of card a row is: regular, the set's top rarities (AR and above, Lorcana Epic/Enchanted/Iconic) or a Lorcana cold foil
const kindOf = (r, k) => !k || (k === 'foil' ? r.foil : k === 'hi' ? r.hi : !r.foil && !r.hi);
const HI_LBL = { pk: 'AR & above', lc: 'Epic & above', op: 'SEC & parallels' };
// the cards one set's list shows for the slider, kind and search
function matches(r) {
  const q = (H().ui.q || '').toLowerCase();
  return r.usd > 0 && r.sgd <= cap() && kindOf(r, view.print)
    && (!q || `${r.c.n} ${r.c.name} ${r.c.r} ${r.foil ? 'cold foil' : ''}`.toLowerCase().includes(q));
}
const fan = list => `<span class="shfan" aria-hidden="true">${list.filter(r => r.c.img).sort((a, b) => b.sgd - a.sgd).slice(0, 3)
  .map(r => `<img src="${H().esc(r.c.img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`).join('')}</span>`;

function listView(rows, cartTotal, nCart) {
  const h = H();
  if (view.set && !rows.some(r => h.sk(r.s) === view.set)) view.set = '';
  if (view.game && !rows.some(r => r.s.game === view.game)) view.game = '';
  const body = view.set ? cardsLevel(rows.filter(r => h.sk(r.s) === view.set)) : view.game ? setsLevel(rows.filter(r => r.s.game === view.game)) : gamesLevel(rows);
  return body + (nCart ? `<button class="shfab pri" data-shop-tab="cart">View cart · ${plural(nCart, 'card')} · ${h.sgd(cartTotal)}</button>` : '');
}

function gamesLevel(rows) {
  const h = H(), games = [...new Set(rows.map(r => r.s.game))];
  if (!games.length) return `<div class="empty">You're not missing anything in the sets you've started.</div>`;
  return `<p class="hint shlead">Choose a game to shop for the cards you're still missing.</p><div class="srows">${games.map(g => {
    const list = rows.filter(r => r.s.game === g), sets = new Set(list.map(r => h.sk(r.s))).size;
    return `<button class="srow2 shgame" data-shop-game="${g}"><span class="sart g-${g}">${fan(list)}</span>
      <span class="sbody"><span class="sname">${GAME_OF[g]}</span>
        <span class="smeta">${plural(list.length, 'missing card')} in ${plural(sets, 'set')}</span>
        <span class="smeta">About ${h.sgd(sum(list))} for all of them</span></span><span class="shchev">›</span></button>`; }).join('')}</div>`;
}

function setsLevel(rows) {
  const h = H(), esc = h.esc, sets = [];
  rows.forEach(r => { const k = h.sk(r.s); let x = sets.find(y => y.k === k); if (!x) sets.push(x = { k, s: r.s, list: [] }); x.list.push(r); });
  return `<button class="backlink" data-shop-back="games">← All games</button><h2 class="shh">${GAME_OF[view.game]}</h2>
    <p class="hint shlead">Sets you're still missing cards from. Choose one to see its cards.</p>
    <div class="srows">${sets.map(({ k, s, list }) => { const inC = list.filter(r => cart()[r.key]).length;
      return `<button class="srow2" data-shop-set="${esc(k)}"><span class="sart g-${s.game}">${h.setIcon(s.game, s)}</span>
        <span class="sbody"><span class="sname">${esc(s.en || s.name)}</span>${s.en ? `<span class="sen" lang="ja">${esc(s.name)}</span>` : ''}
          <span class="smeta">${LANG[s.lang || 'en']} · ${plural(list.length, 'missing card')} · about ${h.sgd(sum(list))}</span>
          ${inC ? `<span class="smeta shin">${inC} in your cart</span>` : ''}</span><span class="shchev">›</span></button>`; }).join('')}</div>`;
}

function cardsLevel(rows) {
  const h = H(), esc = h.esc, max = cap(), s = rows[0].s;
  const list = rows.filter(matches).sort(view.sort === 'price' ? (a, b) => a.sgd - b.sgd || byNum(a, b) : byNum);
  const shown = list.slice(0, PAGE + view.more), notAdded = list.filter(r => !cart()[r.key]);
  const noPrice = rows.filter(r => !(r.usd > 0)).length, foils = rows.some(r => r.foil);
  const chip = (attr, k, l, on) => `<button class="kchip" ${attr}="${k}" aria-pressed="${on}">${l}</button>`;
  return `<button class="backlink" data-shop-back="sets">← ${GAME_OF[s.game]} sets</button>
    <div class="shsethead">${h.setIcon(s.game, s)}<div><h2 class="shh">${esc(s.en || s.name)}</h2><span class="hint">${LANG[s.lang || 'en']} · ${plural(rows.length, 'missing card')}: ${[[rows.filter(r => kindOf(r, 'reg')).length, 'regular'], [rows.filter(r => r.hi).length, HI_LBL[s.game]], [rows.filter(r => r.foil).length, 'cold foil']].filter(x => x[0]).map(([n, l]) => `${n} ${l}`).join(', ')}</span></div></div>
    <div class="shcap"><label for="shCap">Cards <span id="shCapV">${capLabel(max)}</span></label>
      <input id="shCap" type="range" min="0" max="${STOPS.length - 1}" step="1" value="${stopOf(max)}" aria-label="Most you'd pay per card"></div>
    <div class="row shfil">${[['', 'All'], ['reg', 'Regular'], ['hi', HI_LBL[s.game]], ...(foils ? [['foil', 'Cold foils']] : [])]
        .map(([k, l]) => [k, l, rows.filter(r => kindOf(r, k)).length]).filter(([k, , n]) => !k || n)
        .map(([k, l, n]) => chip('data-shop-print', k, `${l} <span class="shn">${n}</span>`, view.print === k)).join('')}
      <span class="shsort">${chip('data-shop-sort', 'num', 'By number', view.sort !== 'price')}${chip('data-shop-sort', 'price', 'Cheapest first', view.sort === 'price')}</span></div>
    <div class="row"><input id="q" type="search" placeholder="Search this set" value="${esc(h.ui.q || '')}" aria-label="Search this set"></div>
    <p class="hint">${plural(list.length, 'card')}${max === Infinity ? '' : ` at ${h.sgd(max)} or less`} · about ${h.sgd(sum(list))} at TCGplayer market prices.${noPrice ? ` ${plural(noPrice, 'card')} with no TCGplayer price yet ${noPrice === 1 ? 'is' : 'are'} left out.` : ''}</p>
    ${notAdded.length > 1 ? `<div class="row"><button data-shop-addall>Add all ${notAdded.length} to cart</button></div>` : ''}
    ${shown.length ? `<div class="shlist">${shown.map(rowHtml).join('')}</div>` : `<div class="empty">Nothing here${max === Infinity ? '' : ` at ${h.sgd(max)} or less. Move the slider up to see pricier cards`}.</div>`}
    ${list.length > shown.length ? `<div class="row" style="justify-content:center;margin-top:12px"><button data-shop-more>Show ${Math.min(PAGE, list.length - shown.length)} more</button></div>` : ''}`;
}

function rowHtml(r) {
  const h = H(), esc = h.esc, inC = !!cart()[r.key];
  return `<div class="shrow" data-key="${esc(r.key)}" data-sk="${esc(h.sk(r.s))}" data-card="${esc(r.c.id)}">
    <button class="shopen" data-shop-open aria-label="Details for ${esc(r.c.name)}">${r.c.img ? `<img src="${esc(r.c.img)}" alt="" loading="lazy" decoding="async">` : '<span class="shimg"></span>'}</button>
    <div class="shtxt" data-shop-open><b>${esc(r.c.name)}</b><small>${r.foil ? '<span class="shfoil">Cold foil</span> ' : ''}#${esc(r.c.n)}${r.c.r ? ' · ' + esc(r.c.r) : ''}</small>
      ${r.route === 'jp' ? '<small class="shnote">Price is for the English print. Japanese copies come from Japanese shops.</small>' : ''}</div>
    <div class="shpr"><b>${h.sgd(r.sgd)}</b>${r.low && r.sgd - r.low > .05 ? `<small>from ${h.sgd(r.low)}</small>` : ''}</div>
    <button class="${inC ? '' : 'pri'} shadd" data-shop-toggle="${esc(r.key)}" aria-pressed="${inC}">${inC ? 'In cart ✓' : 'Add'}</button>
  </div>`;
}

// Mass Entry: one link per TCGplayer product line; long lists split so the link stays a sane length
function massEntryLinks(rows) {
  // TCGplayer can't take the printing in the link: cold foils get their own link, and you tick only "Cold Foil" in its Item Options box
  const by = {};
  rows.filter(r => r.route === 'tcg' && r.tname && r.code).forEach(r => { const k = r.line + (r.foil ? '|f' : r.s.game === 'lc' ? '|r' : '');
    (by[k] = by[k] || []).push(`1 ${r.tname} [${r.code}]`); });
  // TCGplayer refuses links over about 8,000 characters (tested: 7,400 works, 14,800 is "request too long"), so a long list
  // is split into as few links as fit under 7,000, and the parts are numbered
  const out = [];
  for (const [k, lines] of Object.entries(by)) { const [line, kind] = k.split('|');
    const head = `https://www.tcgplayer.com/massentry?productline=${encodeURIComponent(line)}&c=`, parts = [[]];
    let len = head.length;
    for (const l of lines.map(encodeURIComponent)) {
      if (parts[parts.length - 1].length && len + l.length + 2 > 7000) { parts.push([]); len = head.length; }
      parts[parts.length - 1].push(l); len += l.length + 2;
    }
    parts.forEach((p, i) => out.push({ line, kind, n: p.length, part: parts.length > 1 ? `part ${i + 1} of ${parts.length}` : '', url: head + p.join('||') }));
  }
  return out;
}
const TICK = { f: 'tick only <b>Cold Foil</b>', r: 'untick <b>Cold Foil</b>' };
const LINE_LBL = { 'Pokemon': 'English Pokémon', 'Pokemon Japan': 'Japanese Pokémon', 'Lorcana TCG': 'Lorcana', 'One Piece Card Game': 'One Piece' };

function cartView(rows, total) {
  const h = H(), esc = h.esc;
  if (!rows.length) return `<div class="empty">Your cart is empty. Add cards from <button class="linkbtn" data-shop-tab="list">Missing cards</button>.</div>`;
  const tcg = rows.filter(r => r.route === 'tcg'), jp = rows.filter(r => r.route === 'jp');
  const sub = list => h.sgd(list.reduce((a, r) => a + r.sgd, 0));
  const links = massEntryLinks(tcg);
  const item = r => `<div class="shrow sm" data-key="${esc(r.key)}" data-sk="${esc(h.sk(r.s))}" data-card="${esc(r.c.id)}"><button class="shopen" data-shop-open aria-label="Details for ${esc(r.c.name)}">${r.c.img ? `<img src="${esc(r.c.img)}" alt="" loading="lazy" decoding="async">` : '<span class="shimg"></span>'}</button>
      <div class="shtxt" data-shop-open><b>${esc(r.c.name)}</b><small>${r.foil ? '<span class="shfoil">Cold foil</span> ' : ''}${esc(r.s.name)} · ${esc(r.c.n)}</small></div><div class="shpr"><b>${h.sgd(r.sgd)}</b></div>
      <button class="shx" data-shop-toggle="${esc(r.key)}" aria-label="Remove ${esc(r.c.name)}">✕</button></div>`;
  return `<p class="hint">${rows.length} card${rows.length === 1 ? '' : 's'} · about <b>${h.sgd(total)}</b> for the cards, before shipping. Prices are today's TCGplayer market prices; the cheapest listings TCGplayer picks can be lower.</p>
    ${tcg.length ? `<section class="shgrp"><h3>TCGplayer <small>${tcg.length} cards · ${sub(tcg)}</small></h3>
      <ol class="shsteps">
        <li>Tap each button below in turn. There's one per kind of card, because TCGplayer can only order one printing at a time, and very long lists are split into numbered parts. Each opens TCGplayer with those cards ready; tap <b>Add to Cart</b> there, and they all go into the same TCGplayer cart.</li>
        <li>In TCGplayer's cart, tap <b>Optimize</b> so it uses the fewest sellers. Each seller charges its own shipping to Singapore (about US$20 each in our test), so fewer sellers saves a lot.</li>
        <li>To pay less on shipping, check out to a parcel forwarder's US address (<a href="https://www.myus.com/welcome/tcgplayer/" target="_blank" rel="noopener noreferrer">MyUS</a>, TCGplayer's partner, or <a href="https://www.buyandship.com.sg/" target="_blank" rel="noopener noreferrer">Buy&amp;Ship</a>), which combines every seller's parcel into one shipment to your home.</li>
        <li>Pay on TCGplayer. When the cards arrive, tick them off in your binder.</li>
      </ol>
      <p class="hint">If TCGplayer says cards "could not be found based on your selected preferences", no seller of them ships to Singapore right now. Set TCGplayer's <b>Shipping to</b> (top of its page) to <b>United States</b> and use your forwarder's address; far more sellers ship within the US.</p>
      <div class="shlinkrows">${links.map(l => `<div class="shlinkrow"><a class="btn pri" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">Open ${LINE_LBL[l.line] || l.line}${l.kind === 'f' ? ' cold foils' : l.kind === 'r' ? ' regular' : ''} in TCGplayer · ${plural(l.n, 'card')}${l.part ? ` · ${l.part}` : ''} ↗</a>${TICK[l.kind] ? `<small>In the Item Options box under Printing, ${TICK[l.kind]}, then Add to Cart.</small>` : ''}</div>`).join('')}</div>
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

// cart badge and the floating "View cart" button, from the rows of the last render
let lastRows = [];
function counters() {
  const h = H(), c = cart(), inC = lastRows.filter(r => c[r.key]), n = inC.length;
  const tab = document.querySelector('[data-shop-tab="cart"][role=tab]');
  if (tab) tab.innerHTML = `Cart${n ? ` <span class="shbadge">${n}</span>` : ''}`;
  let fab = document.querySelector('.shfab');
  if (!n) { fab && fab.remove(); return; }
  if (!fab) { fab = document.createElement('button'); fab.className = 'shfab pri'; fab.dataset.shopTab = 'cart'; document.getElementById('shopRoot')?.append(fab); }
  fab.textContent = `View cart · ${plural(n, 'card')} · ${h.sgd(sum(inC))}`;
}

async function onClick(e) {
  const h = H(); if (!h || h.ui.page !== 'shop') return;
  const o = e.target.closest('[data-shop-open]');
  if (o) { const row = o.closest('.shrow'); return h.openCard(row.dataset.sk, row.dataset.card); }
  const t = e.target.closest('[data-shop-tab],[data-shop-game],[data-shop-set],[data-shop-back],[data-shop-sort],[data-shop-print],[data-shop-toggle],[data-shop-addall],[data-shop-more],[data-shop-clear],[data-shop-copy]');
  if (!t) return;
  if (t.dataset.shopTab) { if (view.tab === t.dataset.shopTab) return; view.tab = t.dataset.shopTab; scrollTo(0, 0); return h.swap(render, 'fade'); }
  if (t.dataset.shopPrint !== undefined) { view.print = t.dataset.shopPrint; view.more = 0; return h.swap(render, 'soft'); }
  const go = dir => { h.ui.q = ''; view.more = 0; scrollTo(0, 0); return h.swap(render, dir); };
  if (t.dataset.shopGame !== undefined) { view.game = t.dataset.shopGame; view.set = ''; return go('fwd'); }
  if (t.dataset.shopSet) { view.set = t.dataset.shopSet; view.print = ''; return go('fwd'); }
  if (t.dataset.shopBack) { if (t.dataset.shopBack === 'games') view.game = ''; view.set = ''; return go('back'); }
  if (t.dataset.shopSort) { view.sort = t.dataset.shopSort; view.more = 0; return h.swap(render, 'soft'); }
  if (t.hasAttribute('data-shop-more')) { view.more += PAGE; return render(); }
  if (t.dataset.shopToggle) {
    const k = t.dataset.shopToggle, c = cart();
    if (c[k]) delete c[k]; else c[k] = 1;
    h.save();
    if (view.tab === 'cart') { const row = t.closest('.shrow'); if (row) { row.classList.add('gone'); await W(220); } return render(); }
    // in the list: flip just this button and the cart counters, so the list doesn't redraw under your finger
    const on = !!c[k]; t.classList.toggle('pri', !on); t.setAttribute('aria-pressed', on); t.textContent = on ? 'In cart ✓' : 'Add';
    if (on) t.animate([{ transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    return counters();
  }
  if (t.hasAttribute('data-shop-addall')) {
    const { rows } = await gather(), c = cart(); let n = 0;
    rows.filter(r => h.sk(r.s) === view.set && matches(r)).forEach(r => { if (!c[r.key]) { c[r.key] = 1; n++; } });
    h.save(); h.toast(`Added ${n} card${n === 1 ? '' : 's'} to your cart`); return render();
  }
  if (t.hasAttribute('data-shop-clear')) { if (!confirm('Empty your cart?')) return; h.S.cart = {}; h.save(); return render(); }
  if (t.dataset.shopCopy) {
    const { rows } = await gather(), c = cart();
    const pick = rows.filter(r => c[r.key] && (t.dataset.shopCopy === 'all' || r.route === t.dataset.shopCopy));
    const txt = pick.map(r => `1 ${r.c.n} ${r.c.name}${r.foil ? ' (Cold foil)' : ''} (${r.s.name}${r.s.lang === 'ja' ? ', Japanese' : ''})`).join('\n');
    try { await navigator.clipboard.writeText(txt); h.toast(`Copied ${pick.length} card${pick.length === 1 ? '' : 's'}`); }
    catch (err) { prompt('Copy your list:', txt); }
  }
}
let capT;
function onInput(e) {
  const h = H(); if (!h || h.ui.page !== 'shop' || e.target.id !== 'shCap') return;
  const v = STOPS[+e.target.value]; h.$('shCapV').innerHTML = capLabel(v);
  clearTimeout(capT); capT = setTimeout(() => { h.S.settings.shopCap = v === Infinity ? 'any' : v; h.save(); view.more = 0; render(); }, 200);
}

function init() {
  const v = document.getElementById('view'); if (!v || !window.TCGHub) return setTimeout(init, 50);
  v.addEventListener('click', onClick);
  v.addEventListener('input', onInput);
  if (H().ui.page === 'shop') render();
}
// for the card popup opened from the Shop: its cart button, and keeping the list in step when it's pressed
function cartInfo(key) { const r = lastRows.find(x => x.key === key); return r && r.usd > 0 ? { sgd: H().sgd(r.sgd), inCart: !!cart()[key] } : null; }
function toggleCart(key) {
  const c = cart(); if (c[key]) delete c[key]; else c[key] = 1; H().save();
  const b = document.querySelector(`#view .shrow[data-key="${CSS.escape(key)}"] .shadd`);
  if (b) { const on = !!c[key]; b.classList.toggle('pri', !on); b.setAttribute('aria-pressed', on); b.textContent = on ? 'In cart ✓' : 'Add'; }
  if (view.tab === 'cart') H().ui._shopDirty = true;   // the cart list redraws when the popup closes
  counters();
}
window.tcgShop = { render, cartInfo, toggleCart };
init();
})();
