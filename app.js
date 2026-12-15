/* TCG Hub — Pokémon · Lorcana · One Piece collection tracker
   Data: api.tcgdex.net (Pokémon EN + JP), api.lorcast.com (Lorcana), optcgapi.com (One Piece)
   Your collection lives on this device (localStorage + IndexedDB). Use More → Export to back it up. */
(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => (typeof u === 'string' && (u.startsWith('https://') || /^cards\/[\w.-]+$/.test(u))) ? u : '';
const money = v => '$' + (v || 0).toFixed(2);
// cards with letter codes go after the numbered ones: the R/G/B secret cards in that order, then basic energies in type order
const TAIL = ['R', 'G', 'B', 'GRA', 'FIR', 'WAT', 'LIG', 'PSY', 'FIG', 'DAR', 'MET', 'FAI'];
const numKey = n => { const m = String(n).match(/\d+/); if (m) return +m[0]; const i = TAIL.indexOf(String(n)); return i < 0 ? 99999 : 100000 + i; };
const byNum = (a, b) => numKey(a.n) - numKey(b.n) || String(a.n).localeCompare(String(b.n));
// One Piece numbers look like OP18-001: the set's own cards first by number, each followed by its special versions, then cards from other sets
const opCmp = set => { const own = String(set.id).split('-').slice(0, 2).join('').replace(/^([A-Z]+\d+).*$/i, '$1').toUpperCase();
  const k = c => { const [p, num] = String(c.n).toUpperCase().split('-'); const base = String(c.id) === String(c.n);
    return [p === own ? 0 : 1, p === own ? '' : p, parseInt(num, 10) || 0, base ? 0 : 1 + Math.max(0, (typeof OP_RAR !== 'undefined' ? OP_RAR.indexOf(c.r) : 0)), String(c.id)]; };
  return (a, b) => { const x = k(a), y = k(b); for (let i = 0; i < x.length; i++) { if (x[i] < y[i]) return -1; if (x[i] > y[i]) return 1; } return 0; }; };
const cardOrder = set => set && set.game === 'op' ? (set.lang === 'ja' ? (a, b) => (a.o ?? 1e9) - (b.o ?? 1e9) || opCmp(set)(a, b) : opCmp(set)) : byNum;   // Japanese One Piece: OP.TCG's own order
const toast = msg => { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2200); };
const W = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + new URL(url).host);
      return await r.json();
    } catch (e) { if (i >= tries - 1) throw e; await W(800 * (i + 1)); }
  }
}

/* ---------- tiny IndexedDB key/value store ---------- */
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

/* ---------- English names for Japanese Pokémon sets ----------
   Official English names where one exists, otherwise the common English translation (Bulbapedia).
   Looked up by Japanese set name first (TCGdex reuses some ids), then by set id. */
const JPEN_NAME = {
  // Original / Neo / VS / web / e
  '拡張パック': 'Expansion Pack', 'ポケモンジャングル': 'Pokémon Jungle', '化石の秘密': 'Mystery of the Fossils', 'ロケット団': 'Rocket Gang',
  'リーダーズスタジアム': "Leaders' Stadium", '闇からの挑戦': 'Challenge from the Darkness',
  '金、銀、新世界へ...': 'Gold, Silver, to a New World...', '遺跡をこえて...': 'Crossing the Ruins...', 'めざめる伝説': 'Awakening Legends',
  '闇、そして光へ...': 'Darkness, and to Light...', 'ポケモンカード★VS': 'Pokémon Card ★VS', 'ポケモンカード★web': 'Pokémon Card ★web',
  '基本拡張パック': 'Base Expansion Pack', '地図にない町': 'The Town on No Map', '海からの風': 'Wind from the Sea', '裂けた大地': 'Split Earth', '神秘なる山': 'Mysterious Mountains',
  // ADV / PCG
  '砂漠のきせき': 'Miracle of the Desert', '天空の覇者': 'Rulers of the Heavens', '強化拡張パックex1マグマVSアクア ふたつの野望': 'Magma VS Aqua: Two Ambitions',
  'とかれた封印': 'Undone Seal', '伝説の飛翔': 'Flight of Legends', '蒼空の激突': 'Clash of the Blue Sky', 'ロケット団の逆襲': 'Rocket Gang Strikes Back',
  '金の空、銀の海': 'Golden Sky, Silvery Ocean', 'まぼろしの森': 'Mirage Forest', 'ホロンの研究塔': 'Holon Research Tower', 'ホロンの幻影': 'Holon Phantom',
  'きせきの結晶': 'Miracle Crystal', 'さいはての攻防': 'Offense and Defense of the Furthest Ends', 'ワールドチャンピオンズパック': 'World Champions Pack',
  // LEGEND
  'ソウルシルバーコレクション': 'SoulSilver Collection', 'ハートゴールドコレクション': 'HeartGold Collection', 'よみがえる伝説': 'Reviving Legends',
  '強化パック ロストリンク': 'Lost Link', '頂上大激突': 'Clash at the Summit',
  // Black & White
  'ブラックコレクション': 'Black Collection', 'ホワイトコレクション': 'White Collection', 'レッドコレクション': 'Red Collection', 'ヘイルブリザード': 'Hail Blizzard',
  'サイコドライブ': 'Psycho Drive', 'ダークラッシュ': 'Dark Rush', 'ドラゴンセレクション': 'Dragon Selection', 'リューノブレード': 'Dragon Blade',
  'リューズブラスト': 'Dragon Blast', 'フリーズボルト': 'Freeze Bolt', 'コールドフレア': 'Cold Flare', 'プラズマゲイル': 'Plasma Gale',
  'ライデンナックル': 'Thunder Knuckle', 'ラセンフォース': 'Spiral Force', 'シャイニーコレクション': 'Shiny Collection', 'メガロキャノン': 'Megalo Cannon',
  'EXバトルブースト': 'EX Battle Boost',
  // XY
  'コレクションX': 'Collection X', 'コレクションY': 'Collection Y', 'ワイルドブレイズ': 'Wild Blaze', 'ファントムゲート': 'Phantom Gate', 'ライジングフィスト': 'Rising Fist',
  'タイダルストーム': 'Tidal Storm', 'ガイアボルケーノ': 'Gaia Volcano', 'マグマ団VSアクア団 ダブルクライシス': 'Double Crisis', 'エメラルドブレイク': 'Emerald Break',
  'バンデットリング': 'Bandit Ring', '伝説キラコレクション': 'Legendary Shine Collection', '青い衝撃': 'Blue Shock', '赤い閃光': 'Red Flash',
  '破天の怒り': 'Rage of the Broken Heavens', 'ポケキュンコレクション': 'PokéKyun Collection', 'めざめる超王': 'Awakening Psychic King',
  'プレミアムチャンピオンパック EX×M×BREAK': 'Premium Champion Pack', '冷酷の反逆者': 'Cruel Traitor', '爆熱の闘士': 'Fever-Burst Fighter',
  'ポケットモンスターカードゲーム 拡張パック 20th Anniversary': '20th Anniversary',
  // Sun & Moon
  'ピカチュウと新しい仲間たち': "Pikachu's New Friends", 'コレクションサン': 'Collection Sun', 'コレクションムーン': 'Collection Moon',
  'サン＆ムーン': 'Sun & Moon Strengthening Expansion', 'キミを待つ島々': 'Islands Await You', 'アローラの月光': 'Alolan Moonlight',
  '新たなる試練の向こう': 'Facing a New Trial', '闘う虹を見たか': 'To Have Seen the Battle Rainbow', '光を喰らう闇': 'Darkness that Consumes Light',
  'ひかる伝説': 'Shining Legends', '覚醒の勇者': 'Awakened Heroes', '超次元の暴獣': 'Ultradimensional Beasts', 'GXバトルブースト': 'GX Battle Boost',
  'ウルトラサン': 'Ultra Sun', 'ウルトラムーン': 'Ultra Moon', 'ウルトラフォース': 'Ultra Force', '禁断の光': 'Forbidden Light', 'ドラゴンストーム': 'Dragon Storm',
  'チャンピオンロード': 'Champion Road', '裂空のカリスマ': 'Sky-Splitting Charisma', 'フェアリーライズ': 'Fairy Rise', '迅雷スパーク': 'Thunderclap Spark',
  '超爆インパクト': 'Super-Burst Impact', 'ダークオーダー': 'Dark Order', 'GXウルトラシャイニー': 'GX Ultra Shiny', 'タッグボルト': 'Tag Bolt',
  'ナイトユニゾン': 'Night Unison', 'フルメタルウォール': 'Full Metal Wall', 'ダブルブレイズ': 'Double Blaze', 'ジージーエンド': 'GG End',
  '名探偵ピカチュウ': 'Detective Pikachu', 'スカイレジェンド': 'Sky Legends', 'ミラクルツイン': 'Miracle Twin', 'リミックスバウト': 'Remix Bout',
  'ドリームリーグ': 'Dream League', 'オルタージェネシス': 'Alter Genesis', 'TAG TEAM GX タッグオールスターズ': 'Tag All Stars',
  // Sword & Shield
  'ソード': 'Sword', 'シールド': 'Shield', 'VMAXライジング': 'VMAX Rising', '反逆クラッシュ': 'Rebellion Crash', 'ムゲンゾーン': 'Infinity Zone',
  '伝説の鼓動': 'Legendary Heartbeat', '仰天のボルテッカー': 'Amazing Volt Tackle', 'シャイニースターV': 'Shiny Star V', '一撃マスター': 'Single Strike Master',
  '連撃マスター': 'Rapid Strike Master', '双璧のファイター': 'Peerless Fighters', '白銀のランス': 'Silver Lance', '漆黒のガイスト': 'Jet-Black Spirit',
  'イーブイヒーローズ': 'Eevee Heroes', '摩天パーフェクト': 'Skyscraping Perfection', '蒼空ストリーム': 'Blue Sky Stream', 'フュージョンアーツ': 'Fusion Arts',
  '25th アニバーサリーコレクション': '25th Anniversary Collection', 'VMAXクライマックス': 'VMAX Climax', 'スターバース': 'Star Birth',
  'バトルリージョン': 'Battle Region', 'タイムゲイザー': 'Time Gazer', 'スペースジャグラー': 'Space Juggler', 'ダークファンタズマ': 'Dark Phantasma',
  'Pokémon GO': 'Pokémon GO', 'ロストアビス': 'Lost Abyss', '白熱のアルカナ': 'Incandescent Arcana', 'パラダイムトリガー': 'Paradigm Trigger',
  'VSTARユニバース': 'VSTAR Universe', '爆炎ウォーカー': 'Explosive Walker',
  // Scarlet & Violet
  'スカーレットex': 'Scarlet ex', 'バイオレットex': 'Violet ex', 'トリプレットビート': 'Triplet Beat', 'スノーハザード': 'Snow Hazard', 'クレイバースト': 'Clay Burst',
  'ポケモンカード151': 'Pokémon Card 151', '黒炎の支配者': 'Ruler of the Black Flame', 'レイジングサーフ': 'Raging Surf', '古代の咆哮': 'Ancient Roar',
  '未来の一閃': 'Future Flash', 'シャイニートレジャーex': 'Shiny Treasure ex', 'ワイルドフォース': 'Wild Force', 'サイバージャッジ': 'Cyber Judge',
  'クリムゾンヘイズ': 'Crimson Haze', '変幻の仮面': 'Mask of Change', 'ナイトワンダラー': 'Night Wanderer', 'ステラミラクル': 'Stellar Miracle',
  '楽園ドラゴーナ': 'Paradise Dragona', '超電ブレイカー': 'Super Electric Breaker', 'テラスタルフェスex': 'Terastal Festival ex',
  'バトルパートナーズ': 'Battle Partners', '熱風のアリーナ': 'Heat Wave Arena', 'ロケット団の栄光': 'Glory of Team Rocket',
  'ブラックボルト': 'Black Bolt', 'ホワイトフレア': 'White Flare', 'スカーレット&バイオレット プロモカード': 'Scarlet & Violet Promos',
  'デッキビルドBOX ステラミラクル': 'Deck Build Box Stellar Miracle', 'スターターセット テラスタイプ：ステラ ニンフィアex': 'Starter Set Stellar Tera Type Sylveon ex',
  'スターターセット テラスタイプ：ステラ ソウブレイズex': 'Starter Set Stellar Tera Type Ceruledge ex',
  'ポケモンワールドチャンピオンシップス2023横浜 記念デッキ「ピカチュウ」': 'World Championships 2023 Yokohama Deck: Pikachu',
  // Mega
  'メガブレイブ': 'Mega Brave', 'メガシンフォニア': 'Mega Symphonia', 'インフェルノX': 'Inferno X', 'MEGAドリームex': 'MEGA Dream ex',
  'ムニキスゼロ': 'Nihil Zero', 'ニンジャスピナー': 'Ninja Spinner', 'アビスアイ': 'Abyss Eye', 'ストームエメラルダ': 'Storm Emeralda',
  '30th CELEBRATION': '30th Celebration', 'スタートデッキ100 バトルコレクション': 'Start Deck 100 Battle Collection', 'メガ プロモカード': 'Mega Promos',
  '30th CELEBRATION プレミアムデッキセット エーフィ・ブラッキー': '30th Celebration Premium Deck Set: Espeon & Umbreon',
  'スターターセットMEGA メガゲンガーex': 'MEGA Starter Set Mega Gengar ex', 'スターターセットMEGA メガディアンシーex': 'MEGA Starter Set Mega Diancie ex'
};
// by set id, where TCGdex's Japanese name is wrong or ambiguous
const JPEN_ID = { ADV1: 'Expansion Pack (ADV)', CP5: 'Mythical & Legendary Dream Shine Collection', CP6: '20th Anniversary' };
// main expansions vs smaller products (starter decks, promos, special boxes)
function setKind(gk, s) {
  const id = String(s.id), nm = (s.name || '') + ' ' + (s.en || ''), n = s.total || s.all || 0;
  if (gk === 'pk') {
    if (/celebration/i.test(nm) && !/deck|デッキ|セット|classic collection|promo|プロモ/i.test(nm)) return 'main';   // 25th & 30th Celebration count as main sets
    if (/promo|プロモ|starter|スタート|スターター|deck|デッキ|box|ボックス|セット|energy|trainer kit|collection|コレクション|futsal|mcdonald|celebration/i.test(nm) && !/^(sv|s|sm|xy|bw)\d+a?$/i.test(id)) return 'other';
    if (/^(me|sv|swsh|sm|xy|bw|dp|pl|hgss|ex|base|gym|neo|ecard)\d+(\.5)?$/i.test(id) && n >= 50) return 'main';
    if (/^(M|SV|S|SM|XY|BW)\d+[a-zA-Z]?$/.test(id) && n >= 40) return 'main';
    if (/^(PMCG|neo|E|ADV|PCG|L)\d/i.test(id) && n >= 40) return 'main';
    return 'other';
  }
  if (gk === 'op') return /^(Booster packs|Extra boosters|Premium boosters)$/.test(s.group || '') || (!s.jp && !/Starter/i.test(s.group || '')) ? 'main' : 'other';
  return /Main/i.test(s.group || '') ? 'main' : 'other';
}
const jpEnglish = s => { const id = String(s.id).toUpperCase(); if (/^CS/.test(id)) return ''; return JPEN_ID[id] || JPEN_NAME[s.name] || ''; };

/* ---------- game adapters ---------- */
// Collectr (used with permission): their API blocks other websites, so new sets are bundled as a snapshot
let cxSets = null;
const getCX = async () => cxSets || (cxSets = await fetch('data/collectr-jp.json').then(r => r.json()).then(j => j.sets).catch(() => []));
const cxImg = (pid, w) => `https://public.getcollectr.com/public-assets/products/product_${pid}.jpg?optimizer=image&format=webp&width=${w}&quality=80`;
const CX_LOGO = { M7: 24956, M6a: 24721, M6: 24791, M5: 24711, M4: 24653, M3: 24600, M2a: 24499, M2: 24459, M1S: 24400, M1L: 24399, SV11W: 24350, SV11B: 24349, SV10: 24310, SV9a: 24260 };
const GAMES = {
  pk: {
    name: 'Pokémon', color: 'var(--pk)', langs: ['en', 'ja'],
    // all sets grouped by series, newest first
    async sets(lang) {
      const series = (await getJSON(`https://api.tcgdex.net/v2/${lang}/series`)).filter(s => s.id !== 'tcgp');
      const details = await Promise.all(series.map(s => getJSON(`https://api.tcgdex.net/v2/${lang}/series/${encodeURIComponent(s.id)}`).catch(() => null)));
      const out = [];
      details.forEach((d, i) => {
        if (!d) return;
        const group = lang === 'ja' ? (({ SV: 'Scarlet & Violet', S: 'Sword & Shield', SM: 'Sun & Moon', M: 'Mega Evolution', XY: 'XY', XYb: 'XY BREAK', BW: 'Black & White' })[d.id] || d.name) : d.name;
        (d.sets || []).filter(s => !(lang === 'ja' && /^CS/i.test(s.id))).forEach((s, j) => out.push({ id: s.id, name: s.name, en: lang === 'ja' ? jpEnglish(s) : '', code: s.id.toUpperCase(),
          total: s.cardCount && (s.cardCount.official || s.cardCount.total), all: s.cardCount && s.cardCount.total,
          icon: s.symbol ? s.symbol + '.png' : '', logo: s.logo ? s.logo + '.png' : '', group, glogo: d.logo ? d.logo + '.png' : '', order: i * 1000 + j,
          thumbs: lang === 'ja' && s.cardCount ? [...new Set([s.cardCount.total, s.cardCount.official + 1, s.cardCount.official, 1].filter(n => n > 0))]
            .map(n => `https://assets.tcgdex.net/ja/${d.id}/${s.id}/${String(n).padStart(3, '0')}/low.webp`)
              .concat(s.cardCount.total ? [`https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${s.id}/${s.id}_${s.cardCount.total}_R_JP_LG.png`, `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${s.id}/${s.id}_1_R_JP_LG.png`] : []) : null }));
      });
      if (lang === 'ja') {   // add sets TCGdex hasn't listed yet, from the Collectr snapshot
        const cx = await getCX(); const mi = series.findIndex(x => x.id === 'M');
        cx.forEach(c => { if (!out.some(o => o.id === c.id)) out.push({ id: c.id, name: c.name, en: c.en, code: c.id, total: c.total, all: c.all, icon: '', logo: '', group: c.group, order: (mi < 0 ? 0 : mi) * 1000 + 999, cx: 1,
          thumbs: [cxImg(c.cards[c.cards.length - 1][4], 400)] }); });
      }
      if (lang === 'ja') {   // JP: newest era first, then set number high → low (SV11W, SV10, SV9a…)
        const ERA = ['M', 'SV', 'S', 'SM', 'XYb', 'XY', 'BW', 'L', 'PCG', 'ADV', 'e', 'web', 'VS', 'neo', 'PMCG'];
        const rank = s => { const i = ERA.indexOf(series[Math.floor(s.order / 1000)].id); return i < 0 ? 99 : i; };
        const promo = s => /-P$|^SVP|^SP$/i.test(s.id) ? 1 : 0;
        return out.sort((a, b) => rank(a) - rank(b) || promo(a) - promo(b) || String(b.id).localeCompare(String(a.id), undefined, { numeric: true, sensitivity: 'base' }));
      }
      return out.sort((a, b) => b.order - a.order);
    },
    async cards(id, set) {
      const lang = set && set.lang || 'en';
      const cx = lang === 'ja' && (await getCX()).find(c => c.id === id);
      if (cx) return cx.cards.map(([n, name, r, price, pid]) => ({ id: id + '-' + n, n: String(n).padStart(3, '0'), name, r, price, img: cxImg(pid, 400), imgL: cxImg(pid, 1200) }));
      const s = await getJSON(`https://api.tcgdex.net/v2/${lang}/sets/${encodeURIComponent(id)}`);
      const alt = String(id).replace(/^([a-z]+)0(\d)/i, '$1$2').replace('.5', 'pt5');
      return (s.cards || []).map(c => {
        const n = parseInt(c.localId, 10);
        // Japanese cards with no TCGdex picture: fall back to Limitless TCG's card image
        const jn = !isNaN(n) ? n : ENERGY_CODE[c.localId];
        const jfb = lang === 'ja' && jn ? `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${id}/${id}_${jn}_R_JP_LG.png` : '';
        if (!c.image && jfb) return { id: c.id, n: c.localId, name: c.name, r: '', img: jfb, imgL: jfb, price: 0 };
        const fb = (isNaN(n) || lang !== 'en') ? '' : `https://images.pokemontcg.io/${alt}/${n}`;
        return { id: c.id, n: c.localId, name: c.name, r: '', img: c.image ? c.image + '/low.webp' : (fb && fb + '.png'), imgL: c.image ? c.image + '/high.webp' : (fb && fb + '_hires.png'), price: 0 };
      });
    },
    async enrich(c, set) {
      if (set && set.cx) return;
      const lang = set && set.lang || 'en';
      const d = await getJSON(`https://api.tcgdex.net/v2/${lang}/cards/${encodeURIComponent(c.id)}`, 2);
      c.r = d.rarity || '';
      const tp = d.pricing && d.pricing.tcgplayer || {};
      const v = tp.normal || tp.holofoil || tp['reverse-holofoil'] || tp['1st-edition-holofoil'] || Object.values(tp).find(x => x && typeof x === 'object') || {};
      c.price = v.marketPrice || v.midPrice || 0;
      if (!c.price && d.pricing && d.pricing.cardmarket) { const cm = d.pricing.cardmarket; c.price = +(((cm.trend || cm.avg || cm['trend-holo'] || cm['avg-holo'] || 0)) * 1.08).toFixed(2); }
    }
  },
  lc: {
    name: 'Lorcana', color: 'var(--lc)', langs: ['en', 'ja'],
    async sets() {
      const j = await getJSON('https://api.lorcast.com/v0/sets');
      return (j.results || j).map(s => ({ id: s.id, name: s.name, code: s.code, release: s.released_at || '',
        group: /^\d+$/.test(s.code) ? 'Main sets' : /^P\d/i.test(s.code) ? 'Promos' : 'Special & other' }))
        .sort((a, b) => (b.release || '').localeCompare(a.release || ''));
    },
    async cards(id) {
      const j = await getJSON(`https://api.lorcast.com/v0/sets/${encodeURIComponent(id)}/cards`);
      return (j.results || j).map(c => {
        const iu = c.image_uris && c.image_uris.digital || {}, pr = c.prices || {};
        const base = { n: c.collector_number, name: c.name + (c.version ? ' – ' + c.version : ''), r: c.rarity ? c.rarity.replace(/_/g, ' ') : '', img: iu.normal || iu.small, imgL: iu.large || iu.normal };   // normal (488px) stays sharp on 2x/3x screens; small is only 146px
        const foilOnly = /enchanted|iconic|epic/i.test(c.rarity || '');   // these come only as foils
        const out = [];
        if (!foilOnly) out.push(Object.assign({ id: c.id, v: 'normal', price: +(pr.usd || 0) }, base));
        out.push(Object.assign({ id: foilOnly ? c.id : c.id + '_foil', v: foilOnly ? 'foilonly' : 'foil', price: +(pr.usd_foil || pr.usd || 0) }, base));
        return out;
      }).flat();
    }
  },
  op: {
    name: 'One Piece', color: 'var(--op)', langs: ['en', 'ja'],
    async sets(lang) {
      // Japanese: OP.TCG's Japanese set list (used with permission), built nightly by scripts/op-jp.mjs
      if (lang === 'ja') { const j = await getJSON('data/op-jp/sets.json').catch(() => null); if (j && j.length) return j.map(s => Object.assign({ jp: 1 }, s)); }
      const [sets, decks] = await Promise.all([getJSON('https://optcgapi.com/api/allSets/'), getJSON('https://optcgapi.com/api/allDecks/').catch(() => [])]);
      const grp = c => /^OP/i.test(c) ? 'Booster packs' : /^EB/i.test(c) ? 'Extra boosters' : /^PRB/i.test(c) ? 'Premium boosters' : 'Other';
      const a = (sets || []).map(s => ({ id: s.set_id, name: s.set_name, code: String(s.set_id).replace(/^OP(\d+)-EB\d+$/i, 'OP-$1'), kind: 'set', group: grp(s.set_id) })).filter(s => s.id);
      const b = (decks || []).map(s => ({ id: s.structure_deck_id, name: s.structure_deck_name, code: s.structure_deck_id, kind: 'deck', group: 'Starter decks' })).filter(s => s.id);
      const desc = (x, y) => String(y.code).localeCompare(String(x.code), undefined, { numeric: true });
      const order = { 'Booster packs': 0, 'Extra boosters': 1, 'Premium boosters': 2, 'Starter decks': 3, 'Other': 4 };
      return a.concat(b).sort((x, y) => order[x.group] - order[y.group] || desc(x, y));
    },
    async cards(id, set) {
      if (set && set.lang === 'ja' && (set.jp || /^(OP|EB|PRB|ST)/.test(String(id)) || /^jp-/.test(String(id)))) {
        const j = await getJSON(`data/op-jp/${encodeURIComponent(id)}.json`).catch(() => null);
        // ids, rarities and English prices are matched nightly by scripts/op-jp.mjs, so the set opens without waiting on the English database
        if (j && j.length) return j.map(([cid, n, name, r, img, br, usd], o) => ({ id: cid, n, name, r, br, o, ov: 11, img, imgL: img, price: usd || 0 }));
      }
      const url = set && set.kind === 'deck' ? `https://optcgapi.com/api/decks/${encodeURIComponent(id)}/` : `https://optcgapi.com/api/sets/${encodeURIComponent(id)}/`;
      const j = await getJSON(url);
      const jpPics = set && set.lang === 'ja' ? await opJpImages() : null, used = new Set();
      return opIds(Array.isArray(j) ? j : (j.results || [])).map(c => {
        const cid = c._id, par = /_p\d/i.test(c.card_image_id || ''), nm = c.card_name || '', tag = opTag(nm);
        const r = c.rarity === 'TR' ? 'TR' : tag || (par ? 'Alt art' : c.rarity || '');
        // Japanese prints: OP.TCG's Japanese picture for this card and version (used with their permission), else the English one
        const jp = jpPics ? opJpPick(jpPics[c.card_set_id], cid, r, used) : '';
        return { id: cid, n: c.card_set_id || cid, name: nm + (par && !/\((alternate art|sp|spr|manga|pirate foil|parallel|box topper)\b/i.test(nm) ? ' (Parallel)' : ''), r, br: c.rarity || '', ov: 6, img: jp || c.card_image, imgL: jp || c.card_image, en: jp ? c.card_image : '', price: +(c.market_price || c.inventory_price || 0) };
      });
    }
  }
};
const LANGNOTE = {
  lc: 'Japanese Lorcana cards use the same set numbers as English, so these lists cover your Japanese prints. Your Japanese collection is tracked separately.',
  op: 'Japanese sets, cards and pictures from OP.TCG. Your Japanese collection is tracked separately from your English one.'
};

/* ---------- state ---------- */
const LS = 'tcghub-v2';
let S = { tracked: [], own: {}, want: {}, settings: {} };
try { const l = localStorage.getItem(LS); if (l) S = Object.assign(S, JSON.parse(l)); } catch (e) {}
const save = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { toast('Storage is full. Export a backup, then remove old sets.'); } cloud.push(); };
const ui = { page: 'games', game: 'pk', lang: 'en', set: null, filter: 'all', q: '', rarity: '', sort: 'num', setQ: '' };
const cardsCache = {}, setsCache = {};
const sk = s => s.game + ':' + (s.lang === 'ja' ? 'ja:' : '') + s.id;
const ck = (s, c) => sk(s) + ':' + c.id;
const qty = (s, c) => S.own[ck(s, c)] || 0;
const LBL = { en: 'English', ja: 'Japanese' };
const gameLang = gk => (S.settings.langs && S.settings.langs[gk]) || 'en';

// owned unique cards per set key, computed from S.own without loading card lists
function ownedBySet() { const m = {}; for (const k in S.own) { const i = k.lastIndexOf(':'); const s = k.slice(0, i); m[s] = (m[s] || 0) + 1; } return m; }
// sets that actually have cards in the collection
function collected(game) { const m = ownedBySet(); return S.tracked.filter(s => (!game || s.game === game) && m[sk(s)]); }

// lists saved before the Lorcana grid moved to sharper pictures: swap in the bigger file (same card, same address pattern)
function sharpenCards(set, c) {
  if (set.game === 'lc') c.forEach(x => { if (x.img && x.img.includes('/digital/small/')) x.img = x.img.replace('/digital/small/', '/digital/normal/'); });
  return c;
}
async function loadCards(set, force) {
  const k = sk(set);
  const stale = c => c && c.length && ((set.game === 'op' && c[0].ov !== (set.lang === 'ja' ? 11 : 6)) || (set.game === 'lc' && (c[0].v === undefined || c.some(x => /epic/i.test(x.r) && x.v === 'foil')))
    || (set.game === 'pk' && set.lang === 'ja' && !c.some(x => x.img)));   // saved before the Japanese picture fallback   // saved before cold foils existed
  if (stale(cardsCache[k])) delete cardsCache[k];
  if (!force && cardsCache[k]) return cardsCache[k];
  if (!force) { const c = await idb.get('cards:' + k).catch(() => null); if (c && !stale(c)) { sharpenCards(set, c).sort(cardOrder(set)); cardsCache[k] = c; if (GAMES[set.game].enrich && c.length && !c.some(x => x.r)) enrichSet(set, c); return c; } }
  const cards = await GAMES[set.game].cards(set.id, set);
  cards.sort(cardOrder(set));
  // keep ticks made on an old "cold foil" entry for cards that only come as foils
  let moved = false;
  cards.filter(c => c.v === 'foilonly').forEach(c => { [S.own, S.want].forEach(m => { const old = sk(set) + ':' + c.id + '_foil';
    if (m[old]) { m[sk(set) + ':' + c.id] = Math.max(m[sk(set) + ':' + c.id] || 0, m[old]); delete m[old]; moved = true; } }); });
  if (moved) save();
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
  if (ui.page === 'set' && ui.set === k) renderSet();
}
// Lorcana cold foils are separate entries; show them only when the person turns them on
const foilsOn = () => !!S.settings.lcFoil;
function visible(set) { const c = cardsCache[sk(set)] || []; return set.game === 'lc' && !foilsOn() ? c.filter(x => x.v !== 'foil') : c; }
function statFor(set) {
  const cards = visible(set);
  let o = 0, v = 0, mv = 0, copies = 0;
  for (const c of cards) { const q = qty(set, c); if (q) { o++; v += q * (c.price || 0); copies += q; } else mv += c.price || 0; }
  const t = cards.length || set.count || 0;
  return { o, t, p: t ? Math.round(o / t * 100) : 0, v, mv, copies };
}

/* ---------- home hub ---------- */
const HERO = {
  pk: ['https://assets.tcgdex.net/en/sv/sv03.5/025/high.webp', 'https://assets.tcgdex.net/en/sv/sv03.5/006/high.webp', 'https://assets.tcgdex.net/en/sv/sv03.5/150/high.webp'],
  lc: ['https://cards.lorcast.io/card/digital/normal/crd_682afbbf65fa43ec8d17d382183a81e0.avif?1709690747', 'https://cards.lorcast.io/card/digital/normal/crd_cd96e3f148dd46de80ac08abe51a48e4.avif?1709690747', 'https://cards.lorcast.io/card/digital/normal/crd_78e5de38150f48c5b9813c08cc534dfb.avif?1709690747'],
  op: ['https://optcgapi.com/media/static/Card_Images/OP01-120.jpg', 'https://optcgapi.com/media/static/Card_Images/OP05-119.jpg', 'https://optcgapi.com/media/static/Card_Images/OP01-001.jpg']
};
function heroCard(gk) {
  let best = null;
  collected(gk).forEach(s => (cardsCache[sk(s)] || []).forEach(c => { if (qty(s, c) && safeUrl(c.imgL || c.img) && (!best || (c.price || 0) > (best.price || 0))) best = c; }));
  return best ? best.imgL || best.img : HERO[gk][1];
}
function renderGames() {
  $('title').textContent = 'TCG Hub';
  const m = ownedBySet();
  const fans = { pk: [CHASE.pk[3], CHASE.pk[0], CHASE.pk[5]], lc: [CHASE.lc[1], CHASE.lc[0], CHASE.lc[4]], op: [CHASE.op[2], CHASE.op[0], CHASE.op[6]] };
  const tiles = Object.entries(GAMES).map(([gk, g]) => {
    const sets = collected(gk); let o = 0, v = 0;
    sets.forEach(s => { o += m[sk(s)] || 0; v += statFor(s).v; });
    const en = sets.filter(s => s.lang !== 'ja').length, ja = sets.length - en;
    return `<button class="tcg t-${gk}" data-game="${gk}" aria-label="Open ${g.name}">
      <span class="tfan" aria-hidden="true">${fans[gk].map(u => `<img src="${esc(u)}" alt="" onerror="this.style.visibility='hidden'">`).join('')}</span>
      <span class="tinfo">
        <span class="tname">${g.name}</span>
        <span class="tnums">${o ? `<span><b>${o.toLocaleString()}</b> cards</span><span><b>${sets.length}</b> set${sets.length === 1 ? '' : 's'}</span>${v ? `<span><b>${money(v)}</b> value</span>` : ''}` : '<span>Nothing collected yet</span>'}</span>
        <span class="tlang"><span${en ? ' class="on"' : ''}>English${en ? ' ' + en : ''}</span><span${ja ? ' class="on"' : ''}>Japanese${ja ? ' ' + ja : ''}</span></span>
      </span></button>`;
  }).join('');
  $('view').innerHTML = `<section class="hubhead"><h2>Your collections</h2><p class="hubsum">Pick a game to see its sets and tick off your cards.</p></section>
    <div class="tcgs">${tiles}</div>`;
  S.tracked.filter(s => !cardsCache[sk(s)]).forEach(s => idb.get('cards:' + sk(s)).then(c => { if (c) { sharpenCards(s, c).sort(cardOrder(s)); cardsCache[sk(s)] = c; if (ui.page === 'games') renderGames(); } }).catch(() => {}));
}

/* ---------- game page: all sets as a list ---------- */
// Japanese sets: show a card from the set; try candidates in turn and remember the one that loads
let THUMB = {}; try { THUMB = JSON.parse(localStorage.getItem('tcghub-thumbs2') || '{}'); } catch (e) {}
window.tcgThumbOk = img => { const id = img.dataset.id; if (THUMB[id] !== img.src) { THUMB[id] = img.src; try { localStorage.setItem('tcghub-thumbs2', JSON.stringify(THUMB)); } catch (e) {} } };
const THUMBSRC = {};
window.tcgThumbHtml = id => { const s = THUMBSRC[id]; return s ? thumbIcon(s) : `<span class="sico txt g-pkb">${esc(String(id).slice(0, 5))}</span>`; };
window.tcgThumbNext = img => {
  const list = JSON.parse(img.dataset.c || '[]'), id = img.dataset.id;
  if (list.length) { img.dataset.c = JSON.stringify(list.slice(1)); img.src = list[0]; return; }
  THUMB[id] = ''; try { localStorage.setItem('tcghub-thumbs2', JSON.stringify(THUMB)); } catch (e) {}
  const box = img.parentNode; box.className = 'sico txt g-pkb'; box.textContent = img.dataset.code;
};
// Japanese set logos from Serebii.net (used with Serebii's permission); file names where Serebii's naming differs
const SEREBII_LOGO = { SV9a: 'hotairarena', SV3a: 'ragingsurf', S7D: 'skyscrapingperfect', S6K: 'jetblackpoltergeist', S5a: 'matchlessfighter',
  S4: 'astonishingvolttackle', S3a: 'legendarybeat', S2: 'rebelliousclash', SM10b: 'skylegend', SM8: 'explosiveimpact', SM7: 'charismaofthewreckedsky',
  SM5p: 'ultraforces', 'SM5+': 'ultraforces', SM4S: 'awakeninghero', SM4A: 'ultradimensionalbeast', SM3N: 'light-devouringdarkness',
  SM3H: 'didyouseethefightingrainbow', SM2p: 'beyondanewchallenge', 'sm2+': 'beyondanewchallenge', SM1p: 'sunmoonstrengtheningpack',
  'SM1+': 'sunmoonstrengtheningpack', XY10: 'awakeningpsychicchampion', XY9: 'rageofthetornheavens', CP4: 'premiumchampionpackexmbreak',
  XY7: 'bandedring', CP2: 'legendaryshinycollection', BW6b: 'iceburn', BW6a: 'freezeshock', L3: 'bigsummitclash', SMP2: 'greatdetectivepikachu',
  SM6: 'forbiddenlightjp', 'SM3+': 'shininglegend', S10b: 'pokemongoxpokemoncardgame', SV11W: 'whiteflare-jp', SV11B: 'blackbolt-jp',
  M6a: '30thcelebrationjapan', M7: 'auraseeker', CP5: 'crueltraitor', VS1: 'vs', SM6: 'forbiddenlightjp' };
const logoSlug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const LOCAL_LOGO = { SV3a: 'logos/SV3a.png' };
const jpLogo = s => { if (LOCAL_LOGO[s.id]) return LOCAL_LOGO[s.id]; const f = SEREBII_LOGO[s.id] || (s.en ? logoSlug(s.en) : ''); return f ? `https://www.serebii.net/card/logo/${f}.png` : ''; };
// Lorcana set logos saved in logos/ (keyed by Lorcast set code): official HD wordmarks from disneylorcana.com (.webp),
// and Collectr's for sets 1-4 with the white backdrop cut out (.png)
const LC_LOGO = { 1: 'png', 2: 'png', 3: 'png', 4: 'png', 5: 'webp', 6: 'webp', 7: 'webp', 8: 'webp', 9: 'webp', 10: 'webp', 11: 'webp', 12: 'webp', 13: 'webp', 14: 'webp' };
const lcLogo = code => LC_LOGO[code] ? `logos/lc-${code}.${LC_LOGO[code]}` : '';
// One Piece set logos saved in logos/ (from Collectr, white background cut out); OP-01 to OP-06 have none, so they keep their code
const OP_LOGO = new Set(['OP-07','OP-08','OP-09','OP-10','OP-11','OP-12','OP-13','OP14-EB04','OP15-EB04','OP-16','OP-17','OP-18','EB-01','EB-02','EB-03','EB-05','PRB-01','PRB-02']);
// Original booster-pack emblems for the One Piece series tiles (Booster packs / Extra boosters / Premium boosters)
function packSVG(fill, fill2, label, extra) {
  const crimp = y => Array.from({ length: 9 }, (_, i) => `${2 + i * 4},${y + (i % 2 ? 2.4 : 0)}`).join(' ');
  const pack = (tx, rot, op, lab) => `<g transform="translate(${tx} 4) rotate(${rot} 18 28)" opacity="${op}">
    <path d="M2 6 L${crimp(3).split(' ').join(' L')} L34 6 L34 50 L${crimp(50).split(' ').reverse().join(' L')} L2 50 Z" fill="url(#pg-${label})" stroke="#0005" stroke-width=".6"/>
    <rect x="2" y="12" width="32" height="2" fill="#fff3"/><rect x="2" y="44" width="32" height="1.4" fill="#0003"/>
    <text x="18" y="33" text-anchor="middle" font-family="Barlow Condensed,system-ui,sans-serif" font-weight="800" font-size="${label.length > 2 ? 9.5 : 12}" fill="#fff" letter-spacing=".3">${lab ? label : ''}</text></g>`;
  return `<svg class="packart" viewBox="6 -2 82 64" aria-hidden="true"><defs><linearGradient id="pg-${label}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${fill}"/><stop offset="1" stop-color="${fill2}"/></linearGradient></defs>
    ${pack(12, -16, .6)}${pack(44, 14, .8)}${pack(28, 0, 1, 1)}${extra || ''}</svg>`;
}
const SERIES_ART = {
  'op:Booster packs': () => packSVG('#e0313f', '#8e0f1c', 'OP'),
  'op:Extra boosters': () => packSVG('#2bb3bf', '#145d73', 'EB', '<path d="M74 8 l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#bff3f6"/>'),
  'op:Premium boosters': () => packSVG('#f3c766', '#9a6a1e', 'PRB', '<path d="M71 6 l2.4 6 6 2.4-6 2.4-2.4 6-2.4-6-6-2.4 6-2.4z" fill="#fff4cf"/><circle cx="20" cy="12" r="1.6" fill="#fff4cf"/>'),
  'op:Starter decks': () => packSVG('#4caf6a', '#1d5e34', 'ST'),
  'op:Best Selection': () => packSVG('#9b6ee0', '#4b2a86', 'BEST'),
  'op:Premium Card Collection': () => packSVG('#c9d2dc', '#66717e', 'PCC'),
  'op:Anniversary Set': () => packSVG('#ff8a5c', '#a3381a', 'ANV'),
  'op:Special Set': () => packSVG('#5aa0e6', '#1f4f8a', 'SET'),
  'op:Promo': () => packSVG('#e8608f', '#8a1d47', 'P'),
  'op:Championship': () => packSVG('#ffd24d', '#b27b00', 'CS'),
  'op:Pack': () => packSVG('#7fd3c8', '#2a7a70', 'PACK'),
  'op:Chinese Promo': () => packSVG('#e84a4a', '#7d1212', 'CN')
};
// One Piece special versions: the database puts them in the card name, not the rarity
const OP_RAR = ['L', 'C', 'UC', 'R', 'SR', 'SEC', 'TR', 'PR', 'Alt art', 'SP', 'Manga', 'Gold', 'Super alt art', 'Pirate foil', 'Pandaman', 'Promo', 'DON!!'];
const OP_SPECIAL = OP_RAR.slice(8, 16);   // special versions (DON!! cards are not high-end)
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
// Japanese One Piece pictures from OP.TCG (optcg.app, used with permission), rebuilt nightly by scripts/op-jp-images.mjs
let opJpCache = null;
const opJpImages = () => opJpCache || (opJpCache = getJSON('data/op-jp-images.json').catch(() => { opJpCache = null; return {}; }));
const OP_JP_X = { Manga: ['manga'], SP: ['alt sp', 'sp'], Gold: ['alt gold', 'gold', 'manga gold', 'alt sp gold'], 'Super alt art': ['alt gold', 'gold'], TR: ['tr', 'alt tr'], 'Pirate foil': ['foil'], Pandaman: ['alt'] };
function opJpPick(list, id, r, used) {
  if (!list || !list.length) return '';
  const take = e => { if (!e || used.has(e[1])) return ''; used.add(e[1]); return e[1]; };
  const p = String(id).match(/_p(\d+)$/), rp = String(id).match(/[_-]r(\d+)$/), base = !/[_]/.test(String(id)) && !rp;
  if (base && r !== 'TR') return take(list.find(e => e[0] === ''));
  if (rp) return take(list.filter(e => /reprint/.test(e[0]))[+rp[1] - 1]);           // Premium Booster reprints
  const want = OP_JP_X[r] || (r === 'TR' ? ['tr', 'alt tr'] : []);
  for (const x of want) { if (x === 'alt' && p) break; const e = list.find(e => e[0] === x && !used.has(e[1])); if (e) return take(e); }
  if (p) return take(list.filter(e => e[0] === 'alt' && !used.has(e[1]))[0]);          // the next alternate art not yet taken
  return '';
}
const opLogo = id => OP_LOGO.has(String(id)) ? `logos/op-${id}.png` : '';
const cxLogo = id => CX_LOGO[id] ? `https://public.getcollectr.com/public-assets/catalog-groups/group_${CX_LOGO[id]}.png?optimizer=image&format=webp&width=600&quality=80` : '';
// last resort for sets nobody has a logo for (vintage sets, decks, promos): a typeset wordmark of the Japanese name
const WORD = {};
window.tcgWordHtml = id => { const n = WORD[id] || id; const short = n.replace(/^(ポケモンカードゲーム|強化拡張パック|拡張パック)\s*/, '');
  return `<span class="slogo tlogo" title="${esc(n)}"><b>${esc(short.length > 14 ? short.slice(0, 13) + '…' : short)}</b></span>`; };
// Japanese set logos: Scrydex's 734px transparent wordmark first, then Serebii (smaller), then Collectr (white tile), then the name in text
const scrydexId = id => { const l = String(id).toLowerCase(); return /^s\d/.test(l) ? 'swsh' + l.slice(1) : l; };
const scrydexLogo = id => `https://images.scrydex.com/pokemon/${encodeURIComponent(scrydexId(id))}_ja-logo/large`;
window.tcgLogoErr = img => { const id = img.dataset.k, next = JSON.parse(img.dataset.next || '[]');
  const u = next.shift();
  if (u) { img.dataset.next = JSON.stringify(next); img.parentNode.classList.toggle('wbg', u === cxLogo(id)); img.src = u; return; }
  img.parentNode.outerHTML = window.tcgWordHtml(id); };
// Scrydex answers an unknown set with a tall card-back picture instead of an error: treat that as missing
window.tcgLogoOk = img => { if (img.naturalHeight > img.naturalWidth * 0.9 && /scrydex/.test(img.src)) window.tcgLogoErr(img); };
const JSYM = {};
window.tcgSymHtml = id => { const s = JSYM[id]; return `<span class="sico jsym"><img src="https://s3.limitlesstcg.com/sets/jp/${esc(id)}.png" alt="" loading="lazy" decoding="async" onerror="this.parentNode.outerHTML=window.tcgThumbHtml(this.dataset.k)" data-k="${esc(id)}"></span>`; };
function setIcon(gk, s) {
  if (gk === 'pk' && (s.lang === 'ja' || s.thumbs)) {
    WORD[s.id] = s.name; const chain = [scrydexLogo(s.id), jpLogo(s), cxLogo(s.id)].filter(Boolean), u = chain.shift();
    return `<span class="slogo"><img src="${esc(u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-k="${esc(s.id)}" data-next="${esc(JSON.stringify(chain))}" onload="window.tcgLogoOk(this)" onerror="window.tcgLogoErr(this)"></span>`;
  }
  // Japanese Pokémon sets: the set symbol from Limitless TCG, else a card thumbnail, else the code
  if (gk === 'pk' && (s.lang === 'ja' || s.thumbs)) {
    if (s.thumbs) THUMBSRC[s.id] = s;
    return `<span class="sico jsym"><img src="https://s3.limitlesstcg.com/sets/jp/${esc(s.id)}.png" alt="" loading="lazy" decoding="async" onerror="this.parentNode.outerHTML=window.tcgThumbHtml(this.dataset.k)" data-k="${esc(s.id)}"></span>`;
  }
  if (s.thumbs && s.thumbs.length) { THUMBSRC[s.id] = s; return thumbIcon(s); }
  if (gk === 'op' && opLogo(s.id)) return `<span class="slogo"><img src="${esc(opLogo(s.id))}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.outerHTML='<span class=&quot;sico txt g-opb&quot;>${esc(String(s.code || '').slice(0, 5))}</span>'"></span>`;
  if (gk === 'lc' && lcLogo(s.code)) return `<span class="slogo"><img src="${esc(lcLogo(s.code))}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.outerHTML='<span class=&quot;sico txt g-lcb&quot;>${esc(String(s.code))}</span>'"></span>`;
  return otherIcon(gk, s);
}
function thumbIcon(s) {
  const gk = 'pk';
  {
    const known = THUMB[s.id];
    if (known === '') return `<span class="sico txt g-${gk}b">${esc(String(s.code || '?').slice(0, 5))}</span>`;
    const list = known ? [known] : s.thumbs;
    return `<span class="sico thumb"><img src="${esc(list[0])}" alt="" loading="lazy" decoding="async" data-id="${esc(s.id)}" data-code="${esc(String(s.code || '').slice(0, 5))}" data-c="${esc(JSON.stringify(list.slice(1)))}" onload="tcgThumbOk(this)" onerror="tcgThumbNext(this)"></span>`;
  }
}
function otherIcon(gk, s) {
  if (safeUrl(s.logo)) return `<span class="slogo"><img src="${esc(s.logo)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.outerHTML='<span class=&quot;sico txt g-${gk}b&quot;>${esc(String(s.code || '').slice(0, 5))}</span>'"></span>`;
  if (safeUrl(s.icon)) return `<span class="sico"><img src="${esc(s.icon)}" alt="" onerror="this.parentNode.innerHTML='${esc(String(s.code || '').slice(0, 5))}'"></span>`;
  const initials = String(s.name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).map(w => /^\d/.test(w) ? w : w[0]).join('').slice(0, 4).toUpperCase();
  return `<span class="sico txt g-${gk}b">${esc(String(s.code || (gk === 'op' ? initials : '?')).replace(/^set_.*/, '?').slice(0, 5))}</span>`;
}
// Original night-scene banner (no characters): moonlit sky, hills, tower, mist and floating ghost-lights
function sceneSVG() {
  // original haunted-forest night: big blood moon, pink-violet sky, twisted trees, mist and a few generic ghost wisps
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tree = (x, y, ang, len, w, depth, out) => {
    if (depth === 0 || len < 4) return;
    const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
    const cx = (x + x2) / 2 + (rnd() - .5) * len * .5, cy = (y + y2) / 2 + (rnd() - .5) * len * .5;
    out.push(`<path d="M${x.toFixed(1)} ${y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke-width="${w.toFixed(2)}"/>`);
    const n = depth > 5 ? 2 : 2 + (rnd() < .5 ? 1 : 0);
    for (let k = 0; k < n; k++) tree(x2, y2, ang + (rnd() - .5) * 1.3 + (k - (n - 1) / 2) * .5, len * (.62 + rnd() * .2), w * .64, depth - 1, out);
  };
  const forest = (x, y, ang, len, w, d, col, op) => { const o = []; tree(x, y, ang, len, w, d, o); return `<g stroke="${col}" fill="none" stroke-linecap="round" opacity="${op}">${o.join('')}</g>`; };
  const ghost = (x, y, s, c, d) => `<g transform="translate(${x} ${y}) scale(${s})"><g class="wisp" style="animation-delay:${d}s"><path d="M0 -26 C16 -26 22 -10 22 6 L22 26 L15 20 L8 27 L0 20 L-8 27 L-15 20 L-22 26 L-22 6 C-22 -10 -16 -26 0 -26Z" fill="${c}" opacity=".88"/><ellipse cx="-8" cy="-4" rx="4" ry="6" fill="#ffe27a"/><ellipse cx="8" cy="-4" rx="4" ry="6" fill="#ffe27a"/><ellipse cx="-7" cy="-3" rx="1.6" ry="3" fill="#1a0f2e"/><ellipse cx="9" cy="-3" rx="1.6" ry="3" fill="#1a0f2e"/></g></g>`;
  const stars = Array.from({ length: 40 }, () => `<circle cx="${(rnd() * 1200).toFixed(0)}" cy="${(rnd() * 120).toFixed(0)}" r="${(rnd() * 1.2 + .3).toFixed(1)}" fill="#fff" opacity="${(rnd() * .5 + .2).toFixed(2)}"/>`).join('');
  const craters = Array.from({ length: 14 }, () => `<circle cx="${(700 + (rnd() - .5) * 220).toFixed(0)}" cy="${(120 + (rnd() - .5) * 220).toFixed(0)}" r="${(rnd() * 18 + 5).toFixed(0)}" fill="#b8653a" opacity="${(rnd() * .08 + .04).toFixed(2)}" filter="url(#soft)"/>`).join('');
  return `<svg class="scene" viewBox="0 0 1200 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1b2448"/><stop offset=".35" stop-color="#5b2f6e"/><stop offset=".55" stop-color="#c75b86"/><stop offset=".75" stop-color="#6a3c78"/><stop offset="1" stop-color="#1d3d5a"/></linearGradient>
    <radialGradient id="glow" cx="700" cy="125" r="330" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffc58a" stop-opacity=".95"/><stop offset=".35" stop-color="#f08a7e" stop-opacity=".55"/><stop offset="1" stop-color="#c75b86" stop-opacity="0"/></radialGradient>
    <radialGradient id="moon" cx=".42" cy=".38" r=".7"><stop offset="0" stop-color="#ffe2b8"/><stop offset=".6" stop-color="#f6ad7a"/><stop offset="1" stop-color="#e07c5a"/></radialGradient>
    <clipPath id="mc"><circle cx="700" cy="125" r="150"/></clipPath>
    <filter id="blur"><feGaussianBlur stdDeviation="10"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="1.2"/></filter>
  </defs>
  <rect width="1200" height="260" fill="url(#sky)"/>${stars}
  <rect width="1200" height="260" fill="url(#glow)"/>
  <circle cx="700" cy="125" r="150" fill="url(#moon)" opacity=".92"/><g clip-path="url(#mc)">${craters}</g>
  <g filter="url(#blur)" opacity=".55"><ellipse cx="300" cy="230" rx="320" ry="40" fill="#8a6aa8"/><ellipse cx="900" cy="235" rx="360" ry="45" fill="#7aa0b8"/></g>
  <g filter="url(#soft)">${forest(560, 270, -1.75, 70, 9, 7, '#3a2350', .55)}${forest(880, 270, -1.35, 70, 9, 7, '#2c3554', .55)}</g>
  ${forest(250, 275, -1.45, 110, 30, 9, '#120c22', 1)}${forest(150, 275, -1.15, 80, 16, 7, '#0d0a1a', 1)}
  ${forest(1050, 275, -1.8, 115, 30, 9, '#0b1626', 1)}${forest(1160, 275, -2.0, 70, 14, 7, '#0a1220', 1)}
  <g filter="url(#blur)" opacity=".5"><ellipse cx="600" cy="262" rx="700" ry="30" fill="#b48ab8"/></g>
  ${ghost(420, 70, .9, '#8f7ab8', 0)}${ghost(965, 95, 1.15, '#7a5aa8', 2)}${ghost(770, 210, .55, '#9a86c4', 4)}
</svg>`;
}
const FLAG = {
  en: '<svg class="fl" viewBox="0 0 60 30" aria-hidden="true"><clipPath id="fc"><path d="M0 0h60v30H0z"/></clipPath><g clip-path="url(#fc)"><path d="M0 0h60v30H0z" fill="#012169"/><path d="M0 0l60 30M60 0 0 30" stroke="#fff" stroke-width="6"/><path d="M0 0l60 30M60 0 0 30" stroke="#C8102E" stroke-width="3"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></g></svg>',
  ja: '<svg class="fl" viewBox="0 0 60 40" aria-hidden="true"><path d="M0 0h60v40H0z" fill="#fff"/><circle cx="30" cy="20" r="12" fill="#BC002D"/></svg>'
};
const HOME_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/></svg>';
async function renderGame() {
  const gk = ui.game, g = GAMES[gk], lang = ui.lang = gameLang(gk), key = gk + ':' + lang;
  $('title').textContent = 'TCG Hub';
  // Pokémon banner: a panorama of full-art illustrations from the chase cards
  const art = true;   // every game gets the rotating chase-card banner
  const head = `<div class="ghead g-${gk}${art ? ' banner' : ''}">${art ? '<div class="bamb" id="bamb"><i></i><i></i></div><div class="barc" id="barc"></div>' : ''}<h2>${g.name}</h2>
    <button class="langtag" data-p-go="settings" title="Change in Settings"><span class="lflag">${FLAG[lang]}</span><span class="ltxt"><small>Collecting</small>${lang === 'ja' ? '日本語 Japanese' : 'English'}</span></button></div>
    <div class="row" style="margin:12px 0"><input id="sq" type="search" placeholder="Search ${LBL[lang]} ${g.name} sets${lang === 'ja' && gk === 'pk' ? ' (English or Japanese name)' : ''}" value="${esc(ui.setQ)}" aria-label="Search sets"></div>`;
  let sets = setsCache[key];
  if (!sets) {
    $('view').innerHTML = head + '<p class="hint">Loading sets…</p>'; if (art) startBanner(gk, lang);
    try { sets = setsCache[key] = await g.sets(lang); idb.set('sets2:' + key, sets).catch(() => {}); }
    catch (e) { sets = await idb.get('sets2:' + key).catch(() => null); if (sets) setsCache[key] = sets; else { if (ui.page === 'game') $('view').innerHTML = head + `<div class="empty">Couldn't reach the ${g.name} card database (${esc(e.message)}). Check your connection and try again.</div>`; return; } }
  }
  if (ui.page !== 'game' || ui.game !== gk || ui.lang !== lang) return;
  const m = ownedBySet(), q = ui.setQ.toLowerCase();
  const tr = {}; S.tracked.forEach(s => tr[sk(s)] = s);
  const kindF = ui.kind || 'main';
  const list = sets.filter(s => (q || kindF === 'all' || (kindF === 'mine' ? m[sk({ game: gk, id: s.id, lang })] : setKind(gk, s) === kindF)) && (!q || (s.name + ' ' + (s.en || '') + ' ' + s.code).toLowerCase().includes(q)));
  // pkmn-style: a grid of series tiles, then the sets of one series as rows
  const groups = []; list.forEach(s => { let gr = groups.find(x => x.name === (s.group || 'Sets')); if (!gr) groups.push(gr = { name: s.group || 'Sets', sets: [] }); gr.sets.push(s); });
  if (ui.series && !groups.some(x => x.name === ui.series)) ui.series = null;
  const tilesMode = !q && !ui.series && groups.length > 1;
  const row = s => {
    const k = sk({ game: gk, id: s.id, lang }), o = m[k] || 0, t = (tr[k] && tr[k].count) || s.total || 0, p = t ? Math.min(100, Math.round(o / t * 100)) : 0;
    const art = s.thumbs && s.thumbs[0] ? `<i class="sbg" style="background-image:url('${esc(s.thumbs[0])}')"></i>` : '';
    return `<button class="srow2" data-set="${esc(s.id)}"><span class="sart g-${gk}">${art}${setIcon(gk, s)}</span>
      <span class="sbody"><span class="sname">${esc(s.en || s.name)}</span>${s.en ? `<span class="sen" lang="ja">${esc(s.name)}</span>` : ''}
        <span class="smeta">${t ? t + ' cards' : ''}${s.release ? (t ? ', ' : '') + esc(String(s.release).slice(0, 10)) : ''}</span>
        ${o ? `<span class="sprog2"><span class="mbar"><i style="width:${p}%"></i></span><b>${o}/${t || '?'}</b></span>` : ''}</span>
      <span class="scode">${esc(s.code || s.id)}</span></button>`;
  };
  let html;
  if (tilesMode) {
    html = `<div class="stiles${groups.length <= 4 ? ' few' : ''}" style="--n:${groups.length}">${groups.map(gr => { const top = gr.sets[0], owned = gr.sets.filter(s => m[sk({ game: gk, id: s.id, lang })]).length;
      return `<button class="stile" data-series="${esc(gr.name)}"><span class="stlogo">${SERIES_ART[gk + ':' + gr.name] ? SERIES_ART[gk + ':' + gr.name]() : top.glogo ? `<img src="${esc(top.glogo)}" alt="" loading="lazy" decoding="async" onerror="this.outerHTML=''">` : setIcon(gk, top)}</span>
        <span class="stname">${esc(gr.name)}</span><span class="stmeta">${gr.sets.length} set${gr.sets.length === 1 ? '' : 's'}${owned ? `, ${owned} started` : ''}</span></button>`; }).join('')}</div>`;
  } else {
    const shown = ui.series ? groups.filter(x => x.name === ui.series) : groups;
    html = (ui.series ? `<button class="backlink" data-series="">← All series</button><h3 class="serhead">${esc(ui.series)}</h3>` : '')
      + shown.map(gr => (ui.series ? '' : `<h3 class="ghdr">${esc(gr.name)}</h3>`) + `<div class="srows">${gr.sets.map(row).join('')}</div>`).join('');
  }
  const kinds = [['main', 'Main sets'], ['other', 'Starter decks, promos & more'], ['mine', 'My sets'], ['all', 'Everything']];
  const chips = `<div class="kinds" role="tablist" aria-label="Which sets">${kinds.map(([k, n]) => `<button role="tab" data-kind="${k}" aria-selected="${kindF === k}">${n}</button>`).join('')}</div>`;
  $('view').innerHTML = head + chips + (lang === 'ja' && LANGNOTE[gk] ? `<p class="hint">${LANGNOTE[gk]}</p>` : '')
    + (list.length ? html : '<div class="empty">No sets match.</div>');
  if (art) startBanner(gk, lang);
}

/* ---------- binder view: the set laid out page by page ---------- */
const VIEW = () => S.settings.view || 'list';
const bookPage = {};
const spreadSize = () => window.matchMedia('(min-width: 900px)').matches ? 2 : 1;
// pocket layouts like a real binder page: [across, down]
const POCKETS = { 4: [2, 2], 9: [3, 3], 12: [4, 3], 16: [4, 4] };   // 12-pocket: 3 rows of 4
const pockets = () => POCKETS[S.settings.pockets] ? +S.settings.pockets : 12;
const PERP = () => pockets(), COLSP = () => POCKETS[pockets()][0], ROWSP = () => POCKETS[pockets()][1];
function binderView(set, cards) {
  const PER = PERP(), COLS = COLSP();
  const gaps = S.settings.gaps !== false, q = ui.q.toLowerCase(), k = sk(set);
  const slots = gaps ? cards : cards.filter(c => qty(set, c));
  const pages = [];
  for (let i = 0; i < slots.length; i += PER) pages.push(slots.slice(i, i + PER));
  const per = spreadSize();
  if (q) { const hit = slots.findIndex(c => (c.n + ' ' + c.name).toLowerCase().includes(q)); if (hit >= 0) bookPage[k] = Math.floor(hit / PER / per) * per; }
  let start = Math.min(bookPage[k] || 0, Math.max(0, pages.length - 1));
  start = Math.floor(start / per) * per; bookPage[k] = start;
  const ctrl = `<div class="bopts"><div class="ptabs" role="tablist">${Object.keys(POCKETS).sort((a, b) => [9, 12, 4, 16].indexOf(+a) - [9, 12, 4, 16].indexOf(+b)).map(p => `<button role="tab" data-pockets="${p}" aria-selected="${+p === PER}">${p}-Pocket</button>`).join('')}</div>
    <label class="tgl"><input type="checkbox" id="gapsT"${gaps ? ' checked' : ''}><span></span>Keep a pocket for missing cards</label></div>`;
  if (!pages.length) return ctrl + '<div class="empty">No cards in your binder yet. Turn on “Keep a pocket for missing cards” to see where each card will go.</div>';
  const shown = pages.slice(start, start + per), last = start + shown.length; bookTotal = pages.length;
  const slot = c => { const qn = qty(set, c), hit = q && (c.n + ' ' + c.name).toLowerCase().includes(q);
    return `<div class="c bslot${qn ? ' own' : ''}${hit ? ' hit' : ''}" data-card="${esc(c.id)}" data-sk="${esc(sk(set))}">
      <button class="im" data-toggle aria-label="${qn ? 'Owned' : 'Not owned'}: ${esc(c.name)}">${safeUrl(c.img || imgFallback(set, c)) ? `<img src="${esc(c.img || imgFallback(set, c))}" alt="" loading="lazy" decoding="async"${cardSrcset(c, '(max-width: 600px) 27vw, 130px')} data-fb="${esc(c.img ? imgFallback(set, c) : '')}" data-nm="${esc(c.name)}" onerror="window.cardImgErr(this)">` : `<span class="noimg">${esc(c.name)}</span>`}
      ${qn ? '' : `<span class="slotlbl"><small>Slot</small>#${esc(c.n)}</span>`}</button>${qn > 1 ? `<span class="q">×${qn}</span>` : ''}
      <button class="more" data-info aria-label="Details for ${esc(c.name)}">⋯</button></div>`; };
  const page = pg => `<section class="bpage2">${pg.map(slot).join('')}${Array.from({ length: PER - pg.length }, () => '<div class="bslot empty2" aria-hidden="true"></div>').join('')}</section>`;
  return ctrl + `<div class="bwrap"><button class="bside" data-flip="-1"${start === 0 ? ' disabled' : ''} aria-label="Previous page">‹</button>
    <div class="book2${per > 1 ? ' two' : ''}" id="book" style="--cols:${COLS};--rows:${ROWSP()}">${shown.map(page).join(per > 1 ? SPINE : '')}${per > 1 ? '' : SPINE}</div>
    <button class="bside" data-flip="1"${last >= pages.length ? ' disabled' : ''} aria-label="Next page">›</button></div>
    <p class="bpos2">${shown.length > 1 ? `Pages ${start + 1}–${last}` : `Page ${start + 1}`} of ${pages.length}</p>`;
}
// size the pockets as large as the screen allows.
// Wide screens (two-page spread): the whole spread fits under the header and the page doesn't scroll.
// Phones and portrait iPads (one page): the page scrolls, and the binder is sized so one full page fits on screen.
function fitBook() {
  const b = $('book');
  document.body.classList.toggle('bmode', !!b);
  if (!b) { document.body.classList.remove('bscroll'); return; }
  const rows = ROWSP(), cols = COLSP(), per = b.classList.contains('two') ? 2 : 1, wrap = b.parentNode;
  // measure everything that isn't a pocket (cover, spine, arrows, gaps) at a known pocket size, then give the rest to the pockets
  b.style.setProperty('--cw', '40px');
  const stacked = getComputedStyle(wrap).display === 'grid';   // phones: arrows sit under the binder, not beside it
  const gapW = parseFloat(getComputedStyle(wrap).columnGap) || 0, kids = [...wrap.children];
  const fixedW = (stacked ? b.offsetWidth : kids.reduce((w, k) => w + k.offsetWidth, 0) + gapW * (kids.length - 1)) - cols * per * 40;
  const fixedH = wrap.offsetHeight - rows * 40 * 88 / 63;
  const wCard = (wrap.clientWidth - fixedW) / (cols * per);
  const label = 30, wide = per > 1;
  document.body.classList.toggle('bscroll', !wide);
  const top = wide ? b.getBoundingClientRect().top + scrollY : 12;
  const bar = document.documentElement.dataset.device === 'phone' ? ($('side')?.offsetHeight || 0) : 0;   // phone tab bar covers the bottom
  const hCard = (innerHeight - bar - top - label - 12 - fixedH) / rows * 63 / 88;
  b.style.setProperty('--cw', Math.floor(Math.max(36, Math.min(wCard, hCard))) + 'px');
  if (wide) scrollTo(0, 0);
  else if (ui._fitScroll) {   // just switched to the binder, changed pockets or turned a page: bring the binder into view
    const o = document.querySelector('.bopts'); if (o) scrollTo({ top: Math.max(0, o.getBoundingClientRect().top + scrollY - 8), behavior: 'instant' });
  }
  ui._fitScroll = false;
}
// rotating an iPad (or resizing a window) can switch between one page and a two-page spread
let fitT;
addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => {
  const b = $('book'); if (!b) return;
  if (b.classList.contains('two') !== (spreadSize() > 1)) renderSet(); else fitBook();
}, 120); });
let bookFlip = 0;
let bookTotal = 0;
const SPINE = '<div class="bspine" aria-hidden="true"><i class="plate"></i><b></b><b></b><b></b></div>';
function flipBook(dir) {
  const set = S.tracked.find(s => sk(s) === ui.set); if (!set) return;
  const k = sk(set), per = spreadSize();
  const next = (bookPage[k] || 0) + dir * per;
  if (next < 0 || next >= bookTotal) return;
  // page-turn: lift a copy of the page being turned and swing it over the spine while the new spread appears beneath
  const book = $('book'), pages = book ? [...book.querySelectorAll('.bpage2')] : [];
  const src = dir > 0 ? pages[pages.length - 1] : pages[0];
  let leaf = null;
  if (src && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const br = book.getBoundingClientRect(), r = src.getBoundingClientRect();
    leaf = document.createElement('div'); leaf.className = 'leaf ' + (dir > 0 ? 'ln' : 'lp') + (per === 1 ? ' single' : '');
    leaf.style.cssText = `left:${r.left - br.left}px;top:${r.top - br.top}px;width:${r.width}px;height:${r.height}px`;
    const front = src.cloneNode(true); front.classList.add('face', 'front'); front.removeAttribute('id');
    const back = document.createElement('div'); back.className = 'bpage2 face back';
    leaf.append(front, back);
    const under = dir > 0 ? pages[0] : pages[pages.length - 1]; leaf._under = under && per > 1 ? under.innerHTML : null;
  }
  bookPage[k] = next; ui._fitScroll = true;
  renderSet().then(() => {
    const nb = $('book'); if (!leaf || !nb) return;
    const np = [...nb.querySelectorAll('.bpage2')], land = dir > 0 ? np[0] : np[np.length - 1];
    // the side the leaf lands on keeps showing the old page until the leaf covers it
    if (land && per > 1) { const fresh = land.innerHTML; leaf.querySelector('.back').innerHTML = fresh; if (leaf._under != null) { land.innerHTML = leaf._under; setTimeout(() => { land.innerHTML = fresh; }, 360); } }
    nb.appendChild(leaf);
    leaf.addEventListener('animationend', () => leaf.remove(), { once: true });
  });
}
// arrow keys and swipes turn the pages
addEventListener('keydown', e => {
  if (ui.page !== 'set' || VIEW() !== 'binder' || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) || $('sheet').classList.contains('on')) return;
  if (e.key === 'ArrowRight') flipBook(1); if (e.key === 'ArrowLeft') flipBook(-1);
});
let touchX = null, touchY = null;
addEventListener('touchstart', e => { if (e.target.closest && e.target.closest('#book')) { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; } else touchX = null; }, { passive: true });
addEventListener('touchend', e => {
  if (touchX === null) return; const dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY; touchX = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) flipBook(dx < 0 ? 1 : -1);
}, { passive: true });

/* ---------- set page: full card list to tick off ---------- */
// when a card picture fails: try a second source, then show the card's name instead of a broken image
// TCGdex names basic energies GRA, FIR…; Limitless files them under the one-letter type code
const ENERGY_CODE = { GRA: 'G', FIR: 'R', WAT: 'W', LIG: 'L', PSY: 'P', FIG: 'F', DAR: 'D', MET: 'M', FAI: 'Y' };
// pictures no image site has, saved in cards/ (keyed by card id)
const LOCAL_CARD = { 'M6a-B': 'cards/M6a-B.jpg', 'M6a-G': 'cards/M6a-G.jpg', 'M6a-R': 'cards/M6a-R.jpg' };
function imgFallback(set, c) {
  if (LOCAL_CARD[c.id]) return LOCAL_CARD[c.id] === c.img ? '' : LOCAL_CARD[c.id];
  if (set.game === 'op') return safeUrl(c.en) && c.en !== c.img ? c.en : '';   // Japanese picture missing: show the English one
  if (set.game === 'pk' && set.lang === 'ja' && ENERGY_CODE[c.n]) { const u = `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${set.id}/${set.id}_${ENERGY_CODE[c.n]}_R_JP_LG.png`; return u === c.img ? '' : u; }
  const n = parseInt(c.n, 10); if (set.game !== 'pk' || isNaN(n)) return '';
  if (set.lang === 'ja') { const u = `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${set.id}/${set.id}_${n}_R_JP_LG.png`; return u === c.img ? '' : u; }
  const alt = String(set.id).replace(/^([a-z]+)0(\d)/i, '$1$2').replace('.5', 'pt5'); return `https://images.pokemontcg.io/${alt}/${n}.png`;
}
// TCGdex pictures come in 245px (low) and 600px (high): let the browser fetch the big one only where a card is drawn large enough to need it
const cardSrcset = (c, sizes) => c.img && c.imgL && /\/low\.webp$/.test(c.img) && /\/high\.webp$/.test(c.imgL) && safeUrl(c.imgL)
  ? ` srcset="${esc(c.img)} 245w, ${esc(c.imgL)} 600w" sizes="${sizes}"` : '';
window.cardImgErr = im => { const fb = im.dataset.fb; if (fb && im.src !== fb) { im.dataset.fb = ''; im.removeAttribute('srcset'); im.src = fb; return; }
  const sp = document.createElement('span'); sp.className = 'noimg'; sp.textContent = im.dataset.nm || 'No picture yet'; im.replaceWith(sp); };
function cardTile(set, c, showSet) {
  const q = qty(set, c), w = S.want[ck(set, c)];
  return `<div class="c${q ? ' own' : ''}" style="--g:${GAMES[set.game].color}" data-card="${esc(c.id)}" data-sk="${esc(sk(set))}">
    <button class="im" data-toggle aria-label="${q ? 'Owned' : 'Not owned'}: ${esc(c.name)}"><span class="pnum">${esc(c.n)}</span>${safeUrl(c.img || imgFallback(set, c)) ? `<img src="${esc(c.img || imgFallback(set, c))}" alt="" loading="lazy" decoding="async"${cardSrcset(c, '(max-width: 600px) 31vw, (max-width: 1100px) 22vw, 190px')} data-fb="${esc(c.img ? imgFallback(set, c) : '')}" data-nm="${esc(c.name)}" onerror="window.cardImgErr(this)">` : `<span class="noimg">${esc(c.name)}</span>`}</button>
    <span class="tick" aria-hidden="true">✓</span>${q > 1 ? `<span class="q">×${q}</span>` : ''}${w ? '<span class="w" title="On wishlist">★</span>' : ''}
    <button class="more" data-info aria-label="Details for ${esc(c.name)}">⋯</button>
    <button class="meta" data-info aria-label="Details for ${esc(c.name)}"><span class="nm">${esc(c.name)}</span>${c.v === 'foil' || c.v === 'foilonly' ? '<span class="foil">Cold foil</span>' : ''}<span class="sub"><span>${esc(c.n)}</span><span>${c.price ? money(c.price) : ''}</span></span>
    </button></div>`;
}
async function renderSet() {
  const set = S.tracked.find(s => sk(s) === ui.set);
  if (!set) { ui.page = 'game'; return render(); }
  const g = GAMES[set.game];
  $('title').textContent = 'TCG Hub';
  const back = `<button data-go="game">${LBL[set.lang || 'en']} ${g.name} sets</button>`;
  if (!cardsCache[sk(set)]) $('view').innerHTML = `<div class="row">${back}</div><p class="hint">Loading cards…</p>`;
  let cards;
  try { cards = await loadCards(set); }
  catch (e) { $('view').innerHTML = `<div class="row">${back}</div><div class="empty" style="margin-top:12px">Couldn't load this set: ${esc(e.message)}.<br>Check your connection and try again.</div>`; return; }
  if (ui.page !== 'set' || ui.set !== sk(set)) return;
  cards = visible(set);
  const x = statFor(set), q = ui.q.toLowerCase();
  const rarities = [...new Set(cards.map(c => c.r).filter(Boolean))];
  if (set.game === 'op') rarities.sort((a, b) => (OP_RAR.indexOf(a) + 1 || 99) - (OP_RAR.indexOf(b) + 1 || 99));
  let list = cards.filter(c => {
    const o = qty(set, c) > 0, w = S.want[ck(set, c)];
    if (ui.filter === 'owned' && !o) return false; if (ui.filter === 'missing' && o) return false; if (ui.filter === 'want' && !w) return false;
    if (ui.rarity && c.r !== ui.rarity) return false;
    return !q || (c.n + ' ' + c.name + ' ' + c.r).toLowerCase().includes(q);
  });
  const byR = rarities.map(r => { const a = cards.filter(c => c.r === r); return `<span data-r="${esc(r)}">${esc(r)} <b>${a.filter(c => qty(set, c)).length}/${a.length}</b></span>`; }).join('');
  const rOrder = []; cards.forEach(c => { if (c.r && !rOrder.includes(c.r)) rOrder.push(c.r); });
  if (ui.sort === 'price') list = list.slice().sort((a, b) => (b.price || 0) - (a.price || 0));
  if (ui.sort === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
  if (ui.sort === 'rarity') list = list.slice().sort((a, b) => rOrder.indexOf(b.r) - rOrder.indexOf(a.r));
  const scrollY = window.scrollY;
  const top = cards.reduce((m, c) => (c.price || 0) > ((m && m.price) || 0) ? c : m, null);
  const full = cards.reduce((a, c) => a + (c.price || 0), 0);
  const V = VIEW() === 'list' ? 'grid' : VIEW();
  const pill = (k, n, cur, attr) => `<button class="pill" ${attr}="${k}" aria-pressed="${cur === k}">${n}</button>`;
  const stat = (k, v, cls) => `<div><span>${k}</span><b${cls ? ` class="${cls}"` : ''}>${v}</b></div>`;
  const table = () => `<div class="ctable"><div class="ctr cth"><span></span><span>#</span><span>Name</span><span>Rarity</span><span>Price</span><span>Owned</span></div>${list.map(c => { const qn = qty(set, c);
    return `<div class="ctr c${qn ? ' own' : ''}" data-card="${esc(c.id)}" data-sk="${esc(sk(set))}"><button class="im" data-toggle aria-label="${qn ? 'Owned' : 'Not owned'}: ${esc(c.name)}">${safeUrl(c.img || imgFallback(set, c)) ? `<img src="${esc(c.img || imgFallback(set, c))}" alt="" loading="lazy" decoding="async">` : ''}</button>
      <span class="tn">${esc(c.n)}</span><button class="meta tname" data-info>${esc(c.name)}${c.v === 'foil' || c.v === 'foilonly' ? ' <span class="foil">Cold foil</span>' : ''}</button><span class="tr">${esc(c.r || '')}</span><span class="tp">${c.price ? money(c.price) : ''}</span>
      <button class="tq" data-toggle aria-label="Toggle owned">${qn ? '✓' + (qn > 1 ? ' ×' + qn : '') : '+'}</button></div>`; }).join('')}</div>`;
  const rchips = rarities.map(r => { const a = cards.filter(c => c.r === r); return `<button class="rchip" data-r="${esc(r)}" aria-pressed="${ui.rarity === r}">${esc(r)} <b>${a.filter(c => qty(set, c)).length}/${a.length}</b></button>`; }).join('');
  $('view').innerHTML = `<div style="--g:${g.color}">
    <div class="pbar"><button class="backlink" data-go="game">← ${esc(set.group || g.name)}</button>
      <div class="pmenu"><button class="iconbtn" id="pmore" aria-label="More options" aria-expanded="false">⋯</button>
        <div class="pdrop" id="pdrop" hidden><button id="offline">Save pictures offline</button><button id="refresh">Refresh prices</button><button id="markAll">Mark every card collected</button><button id="clearAll" class="danger">Unmark every card</button></div></div></div>
    <div class="phead">${setIcon(set.game, set)}
      <div class="ptitle"><h2>${esc(set.en || set.name)}</h2>${set.en ? `<span class="sen" lang="ja">${esc(set.name)}</span>` : ''}
        <div class="pprog"><div class="bar"><i style="width:${x.p}%"></i></div><span class="pline"><b>${x.o}</b>/${x.t} · <b class="pct">${x.p}%</b></span></div></div></div>
    <div class="pstats">${stat('Full set value', money(full), 'gp')}${stat('Your cards are worth', money(x.v), 'gp')}${top && top.price ? stat('Most valuable', esc(top.name) + ` <small class="gp">${money(top.price)}</small>`) : ''}</div>
    ${enriching[sk(set)] ? '<p class="hint" id="enrich">Loading rarities & prices…</p>' : ''}
    <div class="ptools"><input id="q" type="search" placeholder="Search name or number" value="${esc(ui.q)}" aria-label="Search">
      ${`<select id="sort" aria-label="Sort">${[['num', 'Sort: Number'], ['name', 'Sort: Name'], ['rarity', 'Sort: Rarity'], ['price', 'Sort: Price']].map(([k, n]) => `<option value="${k}"${ui.sort === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <div class="seg3">${[['all', 'All'], ['missing', 'Missing'], ['owned', 'Owned'], ['want', 'Wishlist']].map(([k, n]) => pill(k, n, ui.filter, 'data-filt')).join('')}</div>`}
      <div class="vsw" role="tablist">${[['grid', 'Grid'], ['table', 'Table'], ['binder', 'Binder']].map(([k, n]) => `<button role="tab" data-view="${k}" aria-selected="${V === k}">${n}</button>`).join('')}</div></div>
    ${rchips ? `<div class="rchips">${rchips}</div>` : ''}
    ${set.game === 'lc' ? `<label class="fopt"><input type="checkbox" id="lcfoil"${foilsOn() ? ' checked' : ''}> Track cold foils as separate cards</label>` : ''}
    ${V === 'binder' ? (list.length ? binderView(set, list) : '<div class="empty">No cards match.</div>') : !list.length ? '<div class="empty">No cards match.</div>' : V === 'table' ? table() : `<div class="grid big">${list.map(c => cardTile(set, c)).join('')}</div>`}</div>`;
  window.scrollTo(0, scrollY); fitBook();
}

function updateSetStats(set) {
  const x = statFor(set), el = document.querySelector('.phead'); if (!el) return;
  el.querySelector('.pline').innerHTML = `<b>${x.o}</b>/${x.t} · <b class="pct">${x.p}%</b>`; el.querySelector('.bar i').style.width = x.p + '%';
  const ps = document.querySelectorAll('.pstats b'); if (ps[1]) ps[1].textContent = money(x.v);
  const cards = visible(set);
  document.querySelectorAll('.rchip').forEach(sp => { const r = sp.dataset.r; const a = cards.filter(c => c.r === r); sp.querySelector('b').textContent = a.filter(c => qty(set, c)).length + '/' + a.length; });
  document.querySelectorAll('.ctr.c').forEach(r => { const c = cards.find(z => String(z.id) === r.dataset.card); if (!c) return; const qn = qty(set, c); r.querySelector('.tq').textContent = qn ? '✓' + (qn > 1 ? ' ×' + qn : '') : '+'; });
}

/* ---------- missing / wishlist across everything ---------- */
async function renderList(kind) {
  $('title').textContent = kind === 'missing' ? 'Missing cards' : 'Wishlist';
  const sets = kind === 'missing' ? collected() : S.tracked.filter(s => Object.keys(S.want).some(k => k.startsWith(sk(s) + ':')));
  if (!sets.length) { $('view').innerHTML = `<div class="empty">${kind === 'missing' ? 'Tick off cards in a set and everything you still need for it lands here.' : 'Use the ⋯ button on any card to add it to your wishlist.'}<br><br><button class="pri" data-go="games">Open your binders</button></div>`; return; }
  $('view').innerHTML = '<p class="hint">Loading…</p>';
  for (const s of sets) { try { await loadCards(s); } catch (e) {} }
  if (ui.page !== kind) return;
  const q = ui.q.toLowerCase(); let total = 0, cost = 0, h = '';
  for (const s of sets) {
    const cards = visible(s).filter(c => (kind === 'missing' ? !qty(s, c) : S.want[ck(s, c)]) && (!q || (c.n + ' ' + c.name + ' ' + c.r + ' ' + s.name).toLowerCase().includes(q)));
    if (!cards.length) continue;
    total += cards.length; const sc = cards.reduce((a, c) => a + (c.price || 0), 0); cost += sc;
    h += `<div class="sec">${setIcon(s.game, s)}<h3>${esc(s.name)}</h3><span class="hint">${LBL[s.lang || 'en']} ${GAMES[s.game].name}, ${cards.length} cards, ${money(sc)}</span></div>
      <div class="grid">${cards.map(c => cardTile(s, c)).join('')}</div>`;
  }
  $('view').innerHTML = `<div class="row"><input id="q" type="search" placeholder="Search e.g. Charizard, OP05-119, Elsa" value="${esc(ui.q)}" aria-label="Search"></div>
    <p class="hint">${total} card${total === 1 ? '' : 's'}, about ${money(cost)} at market prices</p>${h || `<div class="empty">${kind === 'missing' ? 'Every set you started is complete.' : 'Nothing on your wishlist yet.'}</div>`}`;
}

function renderSettings() {
  $('title').textContent = 'More';
  const dark = S.settings.theme !== 'light';
  const langRows = Object.entries(GAMES).map(([gk, g]) => { const l = gameLang(gk);
    return `<div class="lrow2"><b>${g.name}</b><div class="lang${l === 'ja' ? ' ja' : ''}" role="radiogroup" aria-label="${g.name} card language">${['en', 'ja'].map(x => `<button role="radio" data-setlang="${gk}:${x}" aria-selected="${l === x}" aria-checked="${l === x}">${FLAG[x]}${LBL[x]}</button>`).join('')}</div></div>`; }).join('');
  $('view').innerHTML = `<h2>What you collect</h2><p class="hint">Choose English or Japanese for each game. Its sets and cards follow your choice.</p><div class="lrows">${langRows}</div><div style="height:24px"></div><h2>Appearance</h2><div class="seg2" role="radiogroup" aria-label="Appearance">
      <button role="radio" data-theme-set="light" aria-checked="${!dark}">Light</button><button role="radio" data-theme-set="dark" aria-checked="${dark}">Dark</button></div><div style="height:24px"></div>` + cloud.panel() + `
    <h2>Backup</h2><p class="hint">Export a backup file of your collection now and then. Without an account, this is also how you move your cards to another device.</p>
    <div class="row"><button class="pri" id="exp">Export backup</button><button id="imp">Import backup</button></div>
    <h2 style="margin-top:24px">Offline use</h2><p class="hint">Sets you've opened work offline. To have card pictures offline too (e.g. at a tradeshow), tap this on Wi-Fi first.</p>
    <div class="row"><button id="offAll">Save all my sets offline</button></div><p class="prog" id="prog"></p>
    <h2 style="margin-top:24px">Prices</h2><p class="hint">TCGplayer market prices (USD). Japanese Pokémon: Cardmarket (€) converted to approx. USD.</p>
    <div class="row"><button id="refAll">Refresh all prices</button></div>
    <p class="hint" style="margin-top:28px">Card data from TCGdex, Lorcast and OPTCG API. Japanese Pokémon set logos courtesy of Serebii.net; set symbols and extra Japanese card images from Limitless TCG. Not affiliated with The Pokémon Company, Disney, Ravensburger or Bandai.</p>`;
}

/* ---------- card detail sheet ---------- */
/* ---------- prices for AR-and-above cards: live TCGplayer + Cardmarket, chart from our daily snapshots (data/prices) ---------- */
// TCGdex rarity names (and Collectr codes) that count as "AR and above"; keep in step with scripts/price-snapshot.mjs
const HIGH_RARITY = ['Illustration rare', 'Special illustration rare', 'Ultra Rare', 'Hyper rare', 'Mega Hyper Rare', 'Black White Rare',
  'Character Rare', 'Character Super Rare', 'Shiny Ultra Rare', 'Secret Rare', 'Futuristic Rare', 'Mega Attack Rare', 'RGB Rare',
  'AR', 'SAR', 'SR', 'UR', 'HR', 'MUR', 'BWR', 'CHR', 'CSR', 'SSR', 'IR', 'SIR'];
function isHighEnd(set, c) {
  if (set.kind === 'deck') return false;
  if (set.game === 'lc') return /^(epic|enchanted|iconic)$/i.test(c.r || '');                       // Lorcana's alt-art tiers
  if (set.game === 'op') return ['SEC', 'TR'].includes(c.r) || OP_SPECIAL.includes(c.r) || /_p\d/i.test(String(c.id));        // One Piece: secret, treasure and every parallel
  if (HIGH_RARITY.includes(c.r)) return true;
  const n = parseInt(c.n, 10), official = +set.total || 0;
  return set.lang === 'ja' && official > 0 && n > official;   // numbered above the set (e.g. 205/187): a secret rare
}
const sgd = v => 'S$' + (v || 0).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const priceFiles = {};
const getPriceFile = path => priceFiles[path] || (priceFiles[path] = fetch(path, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null));
async function fxRates() {
  const fx = await getPriceFile('data/prices/fx.json');
  const days = fx ? Object.keys(fx).sort() : [];
  if (days.length) return { byDay: fx, now: fx[days[days.length - 1]] };
  const live = await fetch('https://api.frankfurter.dev/v1/latest?base=EUR&symbols=SGD,USD').then(r => r.json()).catch(() => null);
  return { byDay: {}, now: live ? { usd: live.rates.SGD / live.rates.USD, eur: live.rates.SGD } : { usd: 1.3, eur: 1.4 } };
}
// links that open the card on other price sites
function priceLinks(set, c, live, snapP) {
  if (set.game !== 'pk') return priceLinksLO(set, c, snapP);
  const ja = set.lang === 'ja', num = c.n + (set.total ? '/' + String(set.total).padStart(String(c.n).length, '0') : '');
  const en = set.en || set.name, q = encodeURIComponent;
  const ebayQ = ja ? `${num} ${set.id} japanese` : `${c.name} ${num}`;
  const tcgId = (live && live.tcgplayer && (Object.values(live.tcgplayer).find(v => v && v.productId) || {}).productId) || snapP;
  const L = [
    ['PriceCharting', `https://www.pricecharting.com/search-products?q=${q(`${ja ? 'japanese ' : ''}${en} ${parseInt(c.n, 10) || c.n}`)}&type=prices`],
    ['eBay sold', `https://www.ebay.com/sch/i.html?_nkw=${q(ebayQ)}&LH_Sold=1&LH_Complete=1`],
    ['eBay PSA 10', `https://www.ebay.com/sch/i.html?_nkw=${q(ebayQ + ' PSA 10')}&LH_Sold=1&LH_Complete=1`],
    ['TCGplayer', tcgId ? `https://www.tcgplayer.com/product/${tcgId}` : `https://www.tcgplayer.com/search/all/product?q=${q(ja ? num : `${c.name} ${num}`)}`],
    ['Cardmarket', `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${q(ja ? en : c.name)}`],
    ['Card Ladder', 'https://app.cardladder.com/'],
  ];
  if (ja) L.push(['SNKRDUNK', `https://snkrdunk.com/search?keywords=${q(`${c.name} ${num}`)}`], ['Yuyu-tei', `https://yuyu-tei.jp/sell/poc/s/search?search_word=${q(c.name)}`]);
  return L;
}
// Lorcana and One Piece: one card list covers both languages, so Japanese prints link to Japanese shops too
function priceLinksLO(set, c, snapP) {
  const lc = set.game === 'lc', ja = set.lang === 'ja', q = encodeURIComponent;
  const base = String(c.name).replace(/ \(Parallel\)$/, ''), num = lc ? c.n : c.n;
  const kind = (base.match(/\((Manga|SP|Alternate Art)\)/i) || [])[1] || (/_p/i.test(c.id) ? 'alt art' : '');
  const ebayQ = lc ? `${base.replace(' – ', ' ')} ${num} ${set.name} lorcana${c.r ? ' ' + c.r : ''}` : `${num} ${base.replace(/ \(.*?\)/g, '')}${kind ? ' ' + kind.toLowerCase() : ''}${ja ? ' japanese' : ''}`;
  const L = [
    ['TCGplayer', snapP ? `https://www.tcgplayer.com/product/${snapP}` : `https://www.tcgplayer.com/search/${lc ? 'lorcana-tcg' : 'one-piece-card-game'}/product?q=${q(lc ? base : num)}`],
    ['eBay sold', `https://www.ebay.com/sch/i.html?_nkw=${q(ebayQ)}&LH_Sold=1&LH_Complete=1`],
    ['eBay PSA 10', `https://www.ebay.com/sch/i.html?_nkw=${q(ebayQ + ' PSA 10')}&LH_Sold=1&LH_Complete=1`],
    ['PriceCharting', `https://www.pricecharting.com/search-products?q=${q(`${lc ? 'lorcana ' + base : 'one piece ' + num}`)}&type=prices`],
    ['Cardmarket', `https://www.cardmarket.com/en/${lc ? 'Lorcana' : 'OnePiece'}/Products/Search?searchString=${q(lc ? base.split(' – ')[0] : num)}`],
  ];
  if (ja) L.push(['SNKRDUNK', `https://snkrdunk.com/search?keywords=${q(lc ? base : num)}`]);
  if (ja && !lc) L.push(['Yuyu-tei', `https://yuyu-tei.jp/sell/opc/s/search?search_word=${q(num)}`]);
  return L;
}
const RANGES = [['7D', 7], ['1M', 30], ['3M', 91], ['6M', 182], ['1Y', 365], ['All', 1e5]];
async function loadPrices(set, c) {
  const box = $('pxp'); if (!box) return;
  box.hidden = false; box.innerHTML = '<p class="hint">Loading prices…</p>';
  const [live, file, fx] = await Promise.all([
    set.cx || set.game !== 'pk' ? null : getJSON(`https://api.tcgdex.net/v2/${set.lang || 'en'}/cards/${encodeURIComponent(c.id)}`, 2).then(d => d && d.pricing).catch(() => null),
    getPriceFile(set.game === 'pk' ? `data/prices/${set.lang || 'en'}/${set.id}.json` : `data/prices/${set.game}/${set.id}.json`), fxRates()]);
  if ($('pxp') !== box) return;   // sheet moved on to another card
  const tp = live && live.tcgplayer || {}, cm = live && live.cardmarket || {};
  const tv = tp.holofoil || tp.normal || tp['reverse-holofoil'] || Object.values(tp).find(x => x && typeof x === 'object') || {};
  const U = v => v ? v * fx.now.usd : 0, E = v => v ? v * fx.now.eur : 0;
  // history: one point per day in SGD at that day's rate. TCGplayer market is the main line; Cardmarket trend only for cards TCGplayer never lists,
  // so the chart never jumps between two marketplaces
  const snap = (file && file.cards && file.cards[c.id]) || {}, raw = snap.h || [];
  const useT = raw.some(x => x[1] > 0);
  const hist = raw.map(([d, t, m]) => { const r = fx.byDay[d] || fx.now; return [d, useT ? t * r.usd : m * r.eur]; }).filter(x => x[1] > 0);
  const lastT = useT ? [...raw].reverse().find(x => x[1] > 0)[1] : 0;   // latest TCGplayer price in USD from the daily snapshot
  if (!tv.marketPrice && lastT) tv.marketPrice = lastT;                 // Japanese cards: TCGdex rarely has TCGplayer, the snapshot does
  const nowV = useT ? U(tv.marketPrice) : E(cm.trend) || (hist.length ? hist[hist.length - 1][1] : 0) || (set.cx && c.price ? U(c.price) : 0);
  const enPrint = set.game !== 'pk' && set.lang === 'ja';   // TCGplayer only sells English Lorcana / One Piece
  const src = useT ? 'TCGplayer market' + (enPrint ? ' (English print)' : '') : E(cm.trend) ? 'Cardmarket trend' : hist.length ? 'Last snapshot' : set.cx ? 'Collectr snapshot' : '';
  const today = new Date().toISOString().slice(0, 10);
  if (nowV && (!hist.length || hist[hist.length - 1][0] !== today)) hist.push([today, nowV]);
  else if (nowV && hist.length) hist[hist.length - 1][1] = nowV;   // today's point matches the headline
  // keep the popup's own "Market price" line in step with the freshest TCGplayer price (saved card lists can be days old)
  if (useT && tv.marketPrice && Math.abs(tv.marketPrice - (c.price || 0)) > 0.005) {
    c.price = tv.marketPrice;
    const q = qty(set, c);
    document.querySelectorAll('#dmain .facts dt').forEach(dt => { const dd = dt.nextElementSibling;
      if (dt.textContent === 'Market price') dd.textContent = money(c.price); if (dt.textContent === 'Your value' && q) dd.textContent = money(q * c.price); });
  }
  const row = (k, v, orig) => v ? `<div class="pxr"><span>${k}</span><b>${sgd(v)}</b><small>${orig}</small></div>` : '';
  const sources = [
    tv.marketPrice || tv.lowPrice ? `<div class="pxs"><h4>TCGplayer <small>US marketplace · USD${enPrint ? ' · English print' : ''}</small></h4>${row('Market', U(tv.marketPrice), '$' + (tv.marketPrice || 0).toFixed(2))}${row('Low', U(tv.lowPrice), '$' + (tv.lowPrice || 0).toFixed(2))}${row('Mid', U(tv.midPrice), '$' + (tv.midPrice || 0).toFixed(2))}</div>` : '',
    cm.trend || cm.avg ? `<div class="pxs"><h4>Cardmarket <small>EU marketplace · EUR</small></h4>${row('Trend', E(cm.trend), '€' + (cm.trend || 0).toFixed(2))}${row('30-day average', E(cm.avg30), '€' + (cm.avg30 || 0).toFixed(2))}${row('7-day average', E(cm.avg7), '€' + (cm.avg7 || 0).toFixed(2))}${row('Lowest listing', E(cm.low), '€' + (cm.low || 0).toFixed(2))}</div>` : '',
  ].join('');
  box.innerHTML = `<div class="pxhead"><div><span class="pxlbl">Market value</span><b class="pxnow" id="pxNow">${nowV ? sgd(nowV) : 'No price yet'}</b>
      <span class="pxchg" id="pxChg"></span></div><span class="pxsrc">${src}${src ? ' · ' : ''}in SGD</span></div>
    <div class="pxchart" id="pxChart"></div>
    <div class="pxrange" role="tablist">${RANGES.map(([k]) => `<button role="tab" data-rng="${k}" aria-selected="${k === '1M'}">${k}</button>`).join('')}</div>
    ${sources ? `<div class="pxsrcs">${sources}</div>` : '<p class="hint">No marketplace prices listed for this card yet.</p>'}
    ${enPrint ? '<p class="hint">TCGplayer only lists the English print. Japanese prints often sell for a different price, so check SNKRDUNK' + (set.game === 'op' ? ' or Yuyu-tei' : '') + ' below.</p>' : ''}
    <h4 class="pxh">Check other sites</h4>
    <div class="pxlinks">${priceLinks(set, c, live, snap.p).map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${n} ↗</a>`).join('')}</div>`;
  const drawRange = key => {
    const days = RANGES.find(r => r[0] === key)[1], from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    box.querySelectorAll('[data-rng]').forEach(b => b.setAttribute('aria-selected', b.dataset.rng === key));
    priceChart($('pxChart'), hist.filter(p => p[0] >= from), hist[0] && hist[0][0]);
  };
  box.onclick = e => { const b = e.target.closest('[data-rng]'); if (b) drawRange(b.dataset.rng); };
  drawRange('1M');
}
// Collectr-style line chart: green when up over the range, red when down; drag or hover to read a day
function priceChart(el, pts, firstDay) {
  const chg = $('pxChg'), now = $('pxNow');
  if (pts.length < 2) {
    el.innerHTML = `<div class="pxempty">Price history started ${firstDay ? new Date(firstDay).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' }) : 'today'}.<br>A new point is added every day, so the chart fills in over the coming weeks.</div>`;
    if (chg) chg.textContent = ''; return;
  }
  const W = 600, H = 180, vals = pts.map(p => p[1]), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * .12 || hi * .05 || 1;
  const y = v => H - 8 - (v - (lo - pad)) / ((hi + pad) - (lo - pad)) * (H - 16), x = i => i / (pts.length - 1) * W;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const first = vals[0], last = vals[vals.length - 1], d = last - first, up = d >= 0, col = up ? 'var(--gp)' : '#ff6b6b';
  const setChg = (v, base) => { const dd = v - base; chg.textContent = `${dd >= 0 ? '+' : '−'}${sgd(Math.abs(dd))} (${base ? (dd / base * 100).toFixed(1) : '0.0'}%)`; chg.className = 'pxchg ' + (dd >= 0 ? 'up' : 'down'); };
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Price chart">
      <defs><linearGradient id="pxg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
      <path d="${line}L${W},${H}L0,${H}Z" fill="url(#pxg)"/><path d="${line}" fill="none" stroke="${col}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
    <i class="pxdot" style="background:${col}"></i><span class="pxtip"></span>
    <div class="pxaxis"><span>${new Date(pts[0][0]).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</span><span>${new Date(pts[pts.length - 1][0]).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</span></div>`;
  now.textContent = sgd(last); setChg(last, first);
  const dot = el.querySelector('.pxdot'), tip = el.querySelector('.pxtip');
  const at = i => { const px = x(i) / W * 100, py = y(pts[i][1]) / H * 100; dot.style.cssText += `;left:${px}%;top:${py}%;opacity:1`; tip.style.left = Math.min(85, Math.max(15, px)) + '%'; tip.style.opacity = 1;
    tip.textContent = new Date(pts[i][0]).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' }); now.textContent = sgd(pts[i][1]); setChg(pts[i][1], first); };
  const move = e => { const r = el.getBoundingClientRect(), cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left; at(Math.round(Math.min(1, Math.max(0, cx / r.width)) * (pts.length - 1))); };
  const reset = () => { dot.style.opacity = 0; tip.style.opacity = 0; now.textContent = sgd(last); setChg(last, first); };
  el.onpointermove = move; el.onpointerdown = move; el.onpointerleave = reset; el.onpointerup = e => { if (e.pointerType !== 'mouse') reset(); };
}
// the card's picture on the page underneath (a grid tile, or a row in the Shop), for the popup's fly-in and fly-back
const cardImgOnPage = (skey, cid) => { const k = CSS.escape(skey), c = CSS.escape(String(cid));
  return document.querySelector(`#view .c[data-sk="${k}"][data-card="${c}"] .im img, #view .shrow[data-sk="${k}"][data-card="${c}"] img`); };
function openCard(skey, cid) {
  const set = S.tracked.find(s => sk(s) === skey); const c = (cardsCache[skey] || []).find(x => String(x.id) === String(cid));
  if (!set || !c) return;
  let src = c.img || c.imgL || imgFallback(set, c);   // start with the picture already on screen; swap in the large one once it loads
  // opened from the Shop: a button for the shopping cart, with today's price
  const shopBtn = () => { const i = ui.page === 'shop' && window.tcgShop && window.tcgShop.cartInfo(ck(set, c)); if (!i) return '';
    return `<button data-cart class="${i.inCart ? '' : 'pri'} shcartbtn" style="width:100%;margin-top:8px">${i.inCart ? 'In your cart ✓ · Remove' : `Add to cart · ${i.sgd}`}</button>`; };
  const draw = () => {
    const q = qty(set, c), w = S.want[ck(set, c)];
    const all = cardsCache[skey] || [], total = all.filter(x => x.v !== 'foil').length;
    const facts = [['Set', set.name + (set.en ? ` (${set.en})` : '')], ['Number', c.n + (total ? ' / ' + total : '')], ['Rarity', c.r || 'Not listed'],
      ['Version', c.v === 'foil' || c.v === 'foilonly' ? 'Cold foil' : (set.game === 'lc' ? 'Regular' : '')], ['Market price', c.price ? money(c.price) : 'No price yet'],
      ['Your value', q && c.price ? money(q * c.price) : '']].filter(f => f[1]);
    $('dmain').innerHTML = `<div class="detail">${safeUrl(src) ? `<img src="${esc(src)}" alt="${esc(c.name)}" data-fb="${esc(imgFallback(set, c))}" data-nm="${esc(c.name)}" onerror="window.cardImgErr(this)">` : '<div class="noimg">No picture yet</div>'}
      <div><h2 style="margin:0 0 10px">${esc(c.name)}</h2>
      <dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <button data-col class="${q ? '' : 'pri'}" style="width:100%;margin-top:12px">${q ? 'In your collection. Remove it' : 'Add to your collection'}</button>
      <label>Copies owned</label><div class="qty"><button data-d="-1" aria-label="Remove one">−</button><b>${q}</b><button data-d="1" aria-label="Add one" class="pri">+</button></div>
      <button data-wish style="width:100%">${w ? 'Remove from wishlist' : 'Add to wishlist'}</button>${shopBtn()}
      <button data-close style="width:100%;margin-top:8px">Done</button></div></div>`;
  };
  const from = cardImgOnPage(skey, cid);
  const show = () => {
    $('sheetIn').innerHTML = '<div id="dmain"></div><section id="pxp" class="pxp" hidden></section>';
    const priced = isHighEnd(set, c);
    $('sheetIn').classList.toggle('tall', priced);   // full height from the start, so it doesn't grow (and re-centre) when the prices arrive
    draw(); $('sheet').classList.remove('off', 'vt'); $('sheet').classList.add('on');
    if (priced) loadPrices(set, c);
  };
  if (c.imgL && c.imgL !== src && safeUrl(c.imgL)) { const big = new Image(); big.onload = () => { src = c.imgL; const el = $('sheetIn').querySelector('.detail>img'); if (el && $('sheet')._card && $('sheet')._card[1] === String(cid)) el.src = src; }; big.src = c.imgL; }
  if (from && !calm() && from.complete && from.naturalWidth) heroOpen(from, show); else show();
  $('sheet')._card = [skey, String(cid)]; $('sheet')._dirty = false;
  $('sheetIn').onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-cart')) { window.tcgShop.toggleCart(ck(set, c)); if (ui._shopDirty) { $('sheet')._dirty = true; ui._shopDirty = false; } draw();
      const nb = $('sheetIn').querySelector('[data-cart]'); if (nb) nb.animate([{ transform: 'scale(.94)' }, { transform: 'scale(1)' }], { duration: 280, easing: 'cubic-bezier(.34,1.56,.64,1)' }); return; }
    if (!t.hasAttribute('data-close') && !t.dataset.rng) $('sheet')._dirty = true;   // the grid underneath needs redrawing on close
    if (t.hasAttribute('data-col')) { const k = ck(set, c); if (S.own[k]) delete S.own[k]; else S.own[k] = 1; save(); draw(); return; }
    if (t.dataset.d) { const k = ck(set, c), n = Math.max(0, (S.own[k] || 0) + +t.dataset.d); if (n) S.own[k] = n; else delete S.own[k]; save(); draw(); }
    else if (t.hasAttribute('data-wish')) { const k = ck(set, c); if (S.want[k]) delete S.want[k]; else S.want[k] = 1; save(); draw(); }
    else if (t.hasAttribute('data-close')) closeSheet();
  };
}
// after the popup changed a card: in a plain set grid just redraw that tile (no flash of 176 pictures reloading);
// anywhere else (binder, filtered lists, Missing, Wishlist) the page is redrawn, waiting briefly for its pictures
async function refreshAfterSheet(skey, cid) {
  const set = S.tracked.find(s => sk(s) === skey), c = set && (cardsCache[skey] || []).find(x => String(x.id) === String(cid));
  const tile = document.querySelector(`#view .grid .c[data-sk="${CSS.escape(skey)}"][data-card="${CSS.escape(String(cid))}"]`);
  const keeps = ui.filter === 'all' || (ui.filter === 'missing' && !S.own[ck(set, c)]) || (ui.filter === 'owned' && S.own[ck(set, c)]);
  if (ui.page === 'set' && tile && c && keeps && VIEW() !== 'binder' && VIEW() !== 'table') {
    const t = document.createElement('div'); t.innerHTML = cardTile(set, c); const fresh = t.firstElementChild;
    const old = tile.querySelector('.im img'), im = fresh.querySelector('.im img');
    if (old && im) im.replaceWith(old);   // keep the already-decoded picture
    tile.replaceWith(fresh); updateSetStats(set); return;
  }
  await Promise.race([render(), W(250)]);
  await Promise.race([Promise.all([...document.querySelectorAll('#view img')].slice(0, 40).map(i => i.decode ? i.decode().catch(() => {}) : 0)), W(200)]);
}
// Opening a card: the grid picture itself lifts out of its slot and flies to its place in the popup while the page behind
// blurs and the panel fades in, all on the live page (no snapshots, so nothing swaps or flashes when it lands)
function heroOpen(from, show) {
  const a = from.getBoundingClientRect(), home = from.parentNode, next = from.nextSibling;
  show();
  const sh = $('sheet'), inn = $('sheetIn'), to = inn.querySelector('.detail>img');
  if (!to) return;
  inn.style.animation = 'none'; const b = to.getBoundingClientRect(); inn.style.animation = '';   // where the picture ends up, ignoring the panel's own entrance
  if (!b.width) return;
  to.style.visibility = 'hidden';
  const fly = from; fly.classList.add('flyimg');
  Object.assign(fly.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
  document.body.append(fly);
  const k = a.width / b.width;
  const anim = fly.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${k})`, borderRadius: (9 / k) + 'px' }, { transform: 'none', borderRadius: '12px' }],
    { duration: 460, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' });
  let done = false;
  const land = () => { if (done) return; done = true; anim.cancel(); fly.classList.remove('flyimg'); fly.removeAttribute('style'); home.insertBefore(fly, next && next.parentNode === home ? next : null); to.style.visibility = ''; ui._hero = null; };
  ui._hero = land; anim.finished.then(land, land); setTimeout(land, 800);
}
function closeSheet() {
  const sh = $('sheet'); if (!sh.classList.contains('on') || sh.classList.contains('off')) return;
  if (ui._hero) ui._hero();   // tapped away while it was still opening: land the picture first, then close
  const [skey, cid] = sh._card || [], img = $('sheetIn').querySelector('.detail>img');
  const tileImg = () => skey && cardImgOnPage(skey, cid);
  const finish = () => { sh.classList.remove('on', 'off', 'vt'); if (sh._dirty) refreshAfterSheet(skey, cid); };
  if (calm()) { finish(); return; }
  // Closing animates the real page, not view-transition snapshots, so nothing gets swapped (or "refreshes") at the end:
  // the blur and dim fade off the live page, the panel fades away, and a copy of the picture flies back into its grid slot
  const tile = tileImg(), a = img && img.getBoundingClientRect(), b = tile && tile.getBoundingClientRect();
  const onScreen = b && b.width && b.bottom > 0 && b.top < innerHeight;
  sh.classList.remove('vt'); sh.classList.add('off');
  if (a && a.width && onScreen) {
    const hole = document.createElement('div'); hole.style.cssText = `width:${a.width}px;height:${a.height}px;margin:${getComputedStyle(img).margin}`;
    img.replaceWith(hole);   // keep the picture's space in the fading panel so nothing beside it shifts
    const fly = img; fly.removeAttribute('onerror'); fly.classList.add('flyimg');
    Object.assign(fly.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
    document.body.append(fly); tile.style.visibility = 'hidden';
    const dx = b.left - a.left, dy = b.top - a.top, k = b.width / a.width;
    const anim = fly.animate([{ transform: 'none', borderRadius: '12px' }, { transform: `translate(${dx}px,${dy}px) scale(${k})`, borderRadius: (9 / k) + 'px' }],
      { duration: 420, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' });
    let done = false;
    const end = () => { if (done) return; done = true; const t = tileImg(); if (t) t.style.visibility = ''; tile.style.visibility = ''; fly.remove(); };
    setTimeout(finish, 320);
    anim.finished.then(end, end); setTimeout(end, 700);
    return;
  }
  setTimeout(finish, 320);
}
$('sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && $('sheet').classList.contains('on')) closeSheet(); });

/* ---------- offline image caching ---------- */
async function cacheImages(sets) {
  if (!('caches' in window)) return toast('Offline saving not supported here');
  const cache = await caches.open('tcghub-img-v1'); let urls = [];
  for (const s of sets) { try { const cs = await loadCards(s); cs.forEach(c => { if (safeUrl(c.img)) urls.push(c.img); }); if (safeUrl(s.icon)) urls.push(s.icon); } catch (e) {} }
  urls = [...new Set(urls)]; const total = urls.length; let done = 0; const prog = $('prog');
  const worker = async () => { while (urls.length) { const u = urls.pop(); try { if (!(await cache.match(u))) { const r = await fetch(u, { mode: 'no-cors' }); await cache.put(u, r); } } catch (e) {} done++; if (prog) prog.textContent = `Saved ${done}/${total} images…`; } };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (prog) prog.textContent = `${total} images saved for offline use.`;
  toast('Saved for offline');
}

/* ---------- accounts and sync (Firebase) ---------- */
const cloud = (() => {
  const cfg = window.FIREBASE_CONFIG, fb = window.firebase;
  const on = !!(cfg && fb);
  let loaded = false, auth = null, db = null, user = null, ref = null, unsub = null, timer = null, status = '', applying = false, ready = !on;
  const pack = () => ({ tracked: S.tracked, own: S.own, want: S.want, cart: S.cart || {}, updated: Date.now() });
  function merge(r) {   // first sign-in on a device: combine what's here with what's in the account
    const own = Object.assign({}, r.own || {});
    for (const k in S.own) own[k] = Math.max(own[k] || 0, S.own[k]);
    const want = Object.assign({}, r.want || {}, S.want);
    const tr = (r.tracked || []).slice(), seen = new Set(tr.map(sk));
    S.tracked.forEach(t => { if (!seen.has(sk(t))) tr.push(t); });
    return { own, want, tracked: tr };
  }
  // What the account held when this device last loaded or saved. Saves send only the cards that changed since then,
  // so two devices editing different cards can't overwrite each other, and a removal is saved as a removal.
  let base = { own: {}, want: {}, cart: {}, tracked: [] };
  const snapBase = () => { base = JSON.parse(JSON.stringify({ own: S.own, want: S.want, cart: S.cart || {}, tracked: S.tracked })); };
  function changes() {
    const out = [], FP = fb.firestore.FieldPath, DEL = fb.firestore.FieldValue.delete();
    for (const f of ['own', 'want', 'cart']) {
      const now = S[f] || {}, was = base[f] || {};
      for (const k of new Set([...Object.keys(now), ...Object.keys(was)]))
        if (JSON.stringify(now[k]) !== JSON.stringify(was[k])) out.push(new FP(f, k), now[k] === undefined ? DEL : now[k]);
    }
    if (JSON.stringify(S.tracked) !== JSON.stringify(base.tracked)) out.push('tracked', S.tracked);
    return out;
  }
  function apply(d) { applying = true; S.own = d.own || {}; S.want = d.want || {}; S.tracked = d.tracked || []; if (d.cart) S.cart = d.cart; snapBase(); try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} applying = false; render(); }
  function setStatus(t) { status = t; const el = $('syncStatus'); if (el) el.textContent = t; }
  if (on) {
    fb.initializeApp(cfg); auth = fb.auth(); db = fb.firestore();
    try { db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch (e) {}
    auth.onAuthStateChanged(async u => {
      const first = !ready; ready = true;
      if (unsub) { unsub(); unsub = null; } loaded = false;
      user = u; ref = u ? db.collection('collections').doc(u.uid) : null;
      if (first || (u && ui.page === 'login')) { if (u && ui.page === 'login') ui.page = 'games'; render(); }
      if (!u) { setStatus(''); if (ui.page === 'settings') renderSettings(); return; }
      setStatus('Syncing…');
      try {
        const snap = await ref.get();
        // The account is the source of truth. Cards on this device are only added when they were made away from this account
        // (e.g. without signing in), and only if you say so; merging every time brought back cards removed on another device.
        const r = snap.exists ? snap.data() : {};
        const extra = S.settings.syncUid === u.uid ? 0 : Object.keys(S.own).filter(k => S.own[k] > ((r.own || {})[k] || 0)).length;
        let d = r;
        if (!snap.exists) d = merge({});
        else if (extra && confirm(`This device has ${extra} card${extra > 1 ? 's' : ''} that aren't in your account.\n\nOK: add them to your account.\nCancel: use your account exactly as it is.`)) d = merge(r);
        S.settings.syncUid = u.uid;
        apply(d); loaded = true;
        if (d !== r) { await ref.set(pack()); snapBase(); }
        unsub = ref.onSnapshot(sn => { if (!sn.exists || sn.metadata.hasPendingWrites) return; const d = sn.data(); if (d.updated && d.updated !== lastPushed) apply(d); setStatus('Synced'); });
        setStatus('Synced');
      } catch (e) { setStatus("Couldn't sync: " + e.message); }
      if (ui.page === 'settings') renderSettings();
    });
  }
  let lastPushed = 0;
  return {
    signedIn() { return !!user; },
    who() { return user ? (user.displayName || user.email || '') : ''; },
    needsLogin() { return on && ready && !user && !S.settings.guest; },
    guest() { return on && ready && !user && !!S.settings.guest; },
    waiting() { return on && !ready; },
    loginScreen() {
      return `<section class="welcome">
        <div class="arc" id="arc" aria-hidden="true"></div>
        <div class="wbody">
          <img src="icon.svg" alt="" class="wlogo">
          <h2>TCG Hub</h2>
          <p class="wtag">Every card you own, every card you're chasing. Pokémon, Lorcana and One Piece in one place.</p>
          <button class="wbtn g" id="gSign">Continue with Google</button>
          <div class="or"><span>or</span></div>
          <button class="wbtn" id="showEmail" aria-expanded="false">Sign in with email</button>
          <form id="emailForm" class="authf" hidden><input id="em" type="email" autocomplete="email" placeholder="Email" required>
            <input id="pw" type="password" autocomplete="current-password" placeholder="Password (6+ characters)" minlength="6" required>
            <button type="submit" class="wbtn g">Sign in</button>
            <div class="row lrow"><button type="button" class="wbtn" id="signUp">Create account</button><button type="button" class="wbtn" id="reset">Forgot password</button></div></form>
          <p class="wmsg" id="authMsg"></p>
          <button class="wskip" id="guest">Continue without an account</button>
          <p class="wsmall">Without an account, your cards stay on this device only. You can sign in later under More.</p>
        </div></section>`;
    },
    push() { if (!ref || applying || !loaded) return; clearTimeout(timer); setStatus('Saving…');
      timer = setTimeout(() => { const ch = changes(); if (!ch.length) { setStatus('Synced'); return; } lastPushed = Date.now(); snapBase();
        ref.update('updated', lastPushed, ...ch).then(() => setStatus('Synced')).catch(e => setStatus("Couldn't sync: " + e.message)); }, 800); },
    panel() {
      if (!on) return `<h2>Account</h2><p class="hint">Accounts and syncing aren't switched on for this app yet.</p>`;
      if (user) return `<h2>Account</h2><p class="hint">Signed in as <b>${esc(user.email || user.displayName || 'you')}</b>. Your collection syncs to every device where you sign in. <span id="syncStatus">${esc(status)}</span></p>
        <div class="row"><button id="signOut">Sign out</button></div><div style="height:24px"></div>`;
      return `<h2>Account</h2><p class="hint">Sign in to keep your collection in sync across your phone, iPad and computer. If this device has cards your account doesn't, you'll be asked whether to add them.</p>
        <div class="row"><button class="pri" id="gSign">Continue with Google</button></div>
        <form id="emailForm" class="authf"><input id="em" type="email" autocomplete="email" placeholder="Email" required><input id="pw" type="password" autocomplete="current-password" placeholder="Password (6+ characters)" minlength="6" required>
        <div class="row"><button type="submit" name="in">Sign in</button><button type="button" id="signUp">Create account</button><button type="button" id="reset">Forgot password</button></div></form>
        <p class="hint" id="authMsg"></p><div style="height:16px"></div>`;
    },
    async act(id) {
      const msg = t => { const m = $('authMsg'); if (m) m.textContent = t; };
      const em = $('em') && $('em').value.trim(), pw = $('pw') && $('pw').value;
      try {
        if (id === 'gSign') await auth.signInWithPopup(new fb.auth.GoogleAuthProvider()).catch(e => e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment' ? auth.signInWithRedirect(new fb.auth.GoogleAuthProvider()) : Promise.reject(e));
        if (id === 'signIn') await auth.signInWithEmailAndPassword(em, pw);
        if (id === 'signUp') { if (!em || !pw || pw.length < 6) return msg('Enter an email and a password of at least 6 characters.'); await auth.createUserWithEmailAndPassword(em, pw); }
        if (id === 'reset') { if (!em) return msg('Type your email first, then tap Forgot password.'); await auth.sendPasswordResetEmail(em); msg('Password reset email sent to ' + em + '.'); }
        if (id === 'signOut') { S.settings.guest = false; S.settings.syncUid = null; save(); await auth.signOut(); ui.page = 'login'; render(); toast('Signed out. Your cards stay on this device.'); }
      } catch (e) { msg(({ 'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.', 'auth/user-not-found': 'No account with that email. Tap Create account.', 'auth/email-already-in-use': 'That email already has an account. Tap Sign in.', 'auth/weak-password': 'Use a password of at least 6 characters.', 'auth/invalid-email': 'That email address looks wrong.' })[e.code] || e.message); }
    }
  };
})();

/* ---------- welcome screen: top chase cards turning slowly along an arc ---------- */
// Chase catalogue: Pokémon full arts (English and Japanese), Lorcana Iconic and Enchanted, One Piece manga rares.
const CHASE = {
  pk: ["en/sv/sv08.5/161", "en/swsh/swsh7/215", "en/sv/sv03.5/199", "en/sv/sv08/238", "en/sv/sv04.5/234", "en/sv/sv06/214", "en/sv/sv08.5/156", "en/sv/sv08.5/155", "en/swsh/swsh7/218", "en/swsh/swsh8/271", "en/sv/sv03.5/205", "en/sv/sv07/170", "en/sv/sv03/223", "en/sv/sv02/269", "en/sv/sv08.5/167", "en/swsh/swsh11/186", "en/swsh/swsh10/186", "en/sv/sv05/205", "en/sv/sv09/184", "en/swsh/swsh12/196", "en/sv/sv03.5/200", "en/sv/sv03.5/202", "en/sv/sv04.5/232", "en/sv/sv06/211"].map(p => `https://assets.tcgdex.net/${p}/high.webp`),
  pkja: ["ja/SV/SV2a/201", "ja/SV/SV2a/205", "ja/SV/SV2a/206", "ja/SV/SV8a/217", "ja/SV/SV8a/212", "ja/S/S12a/262", "ja/S/S12a/261", "ja/SV/SV4a/349", "ja/SV/SV9/120", "ja/SV/SV7a/090", "ja/SV/SV10/120", "ja/SV/SV6a/087", "ja/SV/SV5a/090", "ja/SV/SV8/134", "ja/SV/SV2a/200", "ja/SV/SV8a/218", "ja/SV/SV4a/348"].map(p => `https://assets.tcgdex.net/${p}/high.webp`),
  lc: ["crd_4d10d4cd91454ff389318fd9a19a879f.avif?1755541640", "crd_0b928f0cd5d2473482e07a609205c26b.avif?1777688111", "crd_77b92f4bb7d2460ea85b9d547cb8e72f.avif?1755541635", "crd_6d3607ca39714e16869a708fb3484460.avif?1790278680", "crd_69d9b22e10244e2fb65ffbdb5f99da83.avif?1755541566", "crd_063394f93893493ab04808e6d7247926.avif?1783191012", "crd_5b53a4c5b3854ab0ba71dd388aaa0d9f.avif?1761766937", "crd_4811e7317e3149db966bab69151147cc.avif?1777688117", "crd_dadb6d9a8ac54b6c8caad9225f07afa8.avif?1783191005", "crd_b73d08030c9646ab8a227158b8e453d4.avif?1770260310", "crd_40a3f6d8de604ff085fa5629597780a3.avif?1770260304", "crd_4656262d1cbc478aab92978dc7729663.avif?1761766942", "crd_53e52ad2780c40559d8ee63fe8e47192.avif?1790278658", "crd_cbc18e77d7ec4d50bf19650a9a559686.avif?1709690747"].map(f => 'https://cards.lorcast.io/card/digital/large/' + f),
  op: ["OP09-118_p2", "EB02-061_p2", "OP05-119_r2", "OP05-119_p2", "OP09-119_p2", "OP06-118_r1", "OP01-016_p8", "OP06-119_p3", "OP06-118_p2", "OP09-093_p2", "OP09-004_p2", "EB01-006_p2", "OP07-051_p2", "OP01-120_p2"].map(id => `https://optcgapi.com/media/static/Card_Images/${id}.jpg`)
};
const CHASE_OP_OK = true;
const arcRAF = {}, arcPos = {};
function startArc() {
  const el = $('arc'); if (!el) return;
  // pattern: Pokémon, Lorcana, One Piece, repeat; Pokémon alternates English and Japanese
  const list = [], rounds = 16;
  for (let i = 0; i < rounds; i++) {
    list.push(i % 2 ? CHASE.pkja[(i >> 1) % CHASE.pkja.length] : CHASE.pk[(i >> 1) % CHASE.pk.length], CHASE.lc[i % CHASE.lc.length]);
    if (CHASE_OP_OK) list.push(CHASE.op[i % CHASE.op.length]);
  }
  runArc(el, list, { key: 'login', step: 5.6, speed: 0.22, R: w => Math.max(760, w * 1.25), span: 62 });
}
// a rotating fan of cards along a wide arc; hovering or touching holds it still
function runArc(el, list, o) {
  el.innerHTML = list.map(u => `<img src="${u}" alt="" decoding="async" onerror="this.style.visibility='hidden'">`).join('');
  const imgs = [...el.children], n = imgs.length, step = o.step;
  let pos = (arcPos[o.key] || 0) % n, last = 0, R = 900, paused = false, resume = null;
  const measure = () => { R = o.R(el.clientWidth); };
  const place = () => {
    imgs.forEach((im, i) => {
      let k = ((i - pos) % n + n) % n; if (k > n / 2) k -= n;
      const a = k * step;
      if (Math.abs(a) > o.span) { if (im.style.opacity !== '0') im.style.opacity = 0; return; }
      const rad = a * Math.PI / 180, x = Math.sin(rad) * R, y = R - Math.cos(rad) * R;
      im.style.opacity = 1;
      im.style.zIndex = 500 + Math.round(k * 10);   // each card sits on the one to its left, like a fanned hand
      im.style.transform = `translate(calc(-50% + ${x.toFixed(2)}px), ${y.toFixed(2)}px) rotate(${a.toFixed(3)}deg)`;
    });
  };
  measure(); place(); if (o.onCenter) { o._c = Math.round(pos) % n; o.onCenter(list[o._c]); }
  cancelAnimationFrame(arcRAF[o.key]);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const hold = () => { paused = true; clearTimeout(resume); };
  const release = (delay) => { clearTimeout(resume); resume = setTimeout(() => { paused = false; }, delay); };
  const zone = o.zone || el;
  zone.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hold(); });
  zone.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') release(150); });
  zone.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { hold(); release(4000); } });
  ['pointerup', 'pointercancel'].forEach(t => zone.addEventListener(t, e => { if (e.pointerType !== 'mouse') release(1500); }));
  const tick = now => {
    if (!document.body.contains(el)) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    if (!paused) { pos = (pos + dt * o.speed) % n; arcPos[o.key] = pos; place(); if (o.onCenter) { const c = Math.round(pos) % n; if (c !== o._c) { o._c = c; o.onCenter(list[c]); } } }
    arcRAF[o.key] = requestAnimationFrame(tick);
  };
  arcRAF[o.key] = requestAnimationFrame(tick);
  addEventListener('resize', () => { measure(); place(); });
}
// Pokémon banner: Art Rares and above, pulled live from TCGdex (cached for offline), shuffled for variety
const BANNER_RAR = ['Illustration rare', 'Special illustration rare', 'Hyper rare', 'Mega Hyper Rare', 'Character Rare', 'Character Super Rare'];
const bannerCards = {};
async function bannerFetch(gk, lang) {
  if (gk === 'pk') {
    const got = await Promise.all(BANNER_RAR.map(r => getJSON(`https://api.tcgdex.net/v2/${lang}/cards?rarity=${encodeURIComponent(r)}`).catch(() => [])));
    return [...new Set(got.flat().filter(c => c.image).map(c => c.image + '/high.webp'))];
  }
  if (gk === 'lc') {   // Enchanted and Iconic only, in large size
    const got = await Promise.all(['rarity:enchanted', 'rarity:iconic'].map(q => getJSON('https://api.lorcast.com/v0/cards/search?q=' + encodeURIComponent(q)).catch(() => ({ results: [] }))));
    return got.flatMap(j => j.results || []).map(c => { const d = c.image_uris && c.image_uris.digital || {}; return d.large || d.normal; }).filter(Boolean);
  }
  // One Piece: parallel / manga-style alternate arts of Leaders, SRs and Secret Rares
  const all = await getJSON('https://optcgapi.com/api/allSetCards/');
  return (all || []).filter(c => /_p\d/i.test(c.card_image_id || '') && /^(SR|SEC|L)$/.test(c.rarity || '') && c.card_image).map(c => c.card_image);
}
async function bannerList(gk, lang) {
  const key = gk + ':' + (gk === 'pk' ? lang : 'en');
  if (bannerCards[key]) return bannerCards[key];
  let pool = await idb.get('banner:' + key).catch(() => null);
  if (!pool || !pool.t || Date.now() - pool.t > 7 * 864e5) {
    try { const urls = await bannerFetch(gk, lang); if (urls.length > 20) { pool = { t: Date.now(), urls }; idb.set('banner:' + key, pool).catch(() => {}); } } catch (e) {}
  }
  const urls = (pool && pool.urls) || (gk === 'pk' ? (lang === 'ja' ? CHASE.pkja : CHASE.pk) : CHASE[gk]);
  const a = urls.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return bannerCards[key] = a.slice(0, 70);
}
async function startBanner(gk, lang) {
  const el = $('barc'); if (!el) return;
  const list = await bannerList(gk, lang); if (!document.body.contains(el)) return;
  runArc(el, list, { key: 'banner', step: 3.4, speed: 0.12, R: w => Math.max(1100, w * 1.6), span: 34, zone: el.closest('.ghead'), onCenter: u => {
    // ambient backdrop: a soft, blurred glow taken from the card in the middle, cross-faded as the fan turns
    const amb = $('bamb'); if (!amb) return; const [a, b] = amb.children; const on = a.classList.contains('on') ? a : b, off = on === a ? b : a;
    const im = new Image(); im.onload = () => { off.style.backgroundImage = `url("${u}")`; off.classList.add('on'); on.classList.remove('on'); }; im.src = u; } });
}

/* ---------- light / dark mode ---------- */
function applyTheme() {
  const dark = S.settings.theme !== 'light';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#14171d' : '#eef0f3';
}

applyTheme();

/* ---------- device: phone, tablet (iPad) or desktop ---------- */
// Each device has its own section in index.html (html[data-device=…]), so a layout change for one never affects the others.
function deviceOf() {
  const w = innerWidth, touch = matchMedia('(pointer: coarse)').matches;
  if (w < 600 || (touch && Math.min(w, innerHeight) < 500)) return 'phone';   // any iPhone, portrait or landscape
  if (w < 1200 || (touch && w < 1400)) return 'tablet';                       // iPads in both orientations, narrow windows
  return 'desktop';
}
const applyDevice = () => { const d = deviceOf(); if (document.documentElement.dataset.device !== d) document.documentElement.dataset.device = d; };
applyDevice(); addEventListener('resize', applyDevice);

/* ---------- routing ---------- */
function render() {
  document.body.classList.remove('bmode');
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.p === ui.page || ((ui.page === 'game' || ui.page === 'set') && b.dataset.p === 'games')));
  document.body.classList.toggle('hubmode', ui.page === 'games');
  const ob = $('hdrOut'); if (ob) { ob.hidden = !cloud.signedIn(); const ls = ob.querySelector('span'); if (ls) ls.textContent = cloud.who() ? 'Log out (' + cloud.who() + ')' : 'Log out'; }
  const ib = $('hdrIn'); if (ib) ib.hidden = cloud.signedIn() || !cloud.guest();   // guest mode: say plainly that nothing is synced
  const gate = cloud.needsLogin() || cloud.waiting();
  document.body.classList.toggle('loginmode', gate);
  if (gate) { $('view').innerHTML = cloud.waiting() ? '<p class="hint" style="text-align:center;margin-top:30vh">Loading…</p>' : cloud.loginScreen(); startArc(); return; }
  if (ui.page === 'login') ui.page = 'games';
  return ({ games: renderGames, game: renderGame, set: renderSet, missing: () => renderList('missing'), want: () => renderList('want'), shop: () => window.tcgShop ? window.tcgShop.render() : null, settings: renderSettings })[ui.page]();
}

/* ---------- motion: iOS-style screen changes ---------- */
// swap(update, dir): run update() inside a View Transition. dir: 'fwd' (push), 'back' (pop), 'fade' (tab switch), 'soft' (same screen, new content).
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEPTH = { games: 0, game: 1, set: 2 };
const dirTo = page => (DEPTH[page] ?? 0) > (DEPTH[ui.page] ?? 0) ? 'fwd' : (DEPTH[page] ?? 0) < (DEPTH[ui.page] ?? 0) && DEPTH[page] != null && DEPTH[ui.page] != null ? 'back' : 'fade';
function swap(update, dir = 'fade') {
  if (!document.startViewTransition || calm() || document.visibilityState !== 'visible') { update(); return; }
  // same screen, new content (grid/table/binder, language, kind): a quick fade on the live page. Snapshotting a long table
  // or grid for a crossfade costs a dropped frame before anything moves, and nothing here needs to slide
  if (dir === 'soft') { Promise.resolve().then(update).catch(() => {}).finally(() => $('view').animate([{ opacity: .3 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.22,1,.36,1)' })); return; }
  const root = document.documentElement; root.dataset.nav = dir;
  // wait for the new screen, but never freeze the tap for long if it is loading from the network
  const vt = document.startViewTransition(() => Promise.race([Promise.resolve().then(update).catch(() => {}), W(300)]));
  vt.finished.finally(() => { if (root.dataset.nav === dir) delete root.dataset.nav; });
}
const goPage = (page, extra) => { const dir = dirTo(page); swap(() => { if (extra) extra(); ui.page = page; scrollTo(0, 0); return render(); }, dir); };

/* ---------- events ---------- */
$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; closeMenu(); if (b.dataset.p === ui.page && !ui.q) return; swap(() => { ui.page = b.dataset.p; ui.q = ''; scrollTo(0, 0); return render(); }, 'fade'); });

$('hdrOut').addEventListener('click', () => cloud.act('signOut'));
$('hdrIn').addEventListener('click', () => { S.settings.guest = false; save(); render(); });   // back to the sign-in screen; you're asked before this device's cards are added
const closeMenu = () => document.body.classList.remove('menuopen');
$('menuBtn').addEventListener('click', () => document.body.classList.toggle('menuopen'));
$('scrim').addEventListener('click', closeMenu);
const sideCollapsed = () => S.settings.sideCollapsed !== false;   // collapsed unless the person opened it
$('collapse').addEventListener('click', () => { S.settings.sideCollapsed = !sideCollapsed(); save(); document.body.classList.toggle('collapsed', sideCollapsed()); });
document.body.classList.toggle('collapsed', sideCollapsed());
$('view').addEventListener('click', async e => {
  const t = e.target;
  const gm = t.closest('[data-game]'); if (gm) { goPage('game', () => { ui.game = gm.dataset.game; ui.setQ = ''; ui.series = null; }); return; }
  const se = t.closest('[data-series]'); if (se) { const to = se.dataset.series || null; swap(() => { ui.series = to; scrollTo(0, 0); return renderGame(); }, to ? 'fwd' : 'back'); return; }
  const kd = t.closest('[data-kind]'); if (kd) { if (ui.kind === kd.dataset.kind) return; swap(() => { ui.kind = kd.dataset.kind; return renderGame(); }, 'soft'); return; }
  const sl = t.closest('[data-setlang]'); if (sl) { const [gk, l] = sl.dataset.setlang.split(':'); S.settings.langs = Object.assign({}, S.settings.langs, { [gk]: l }); save(); renderSettings(); toast(`${GAMES[gk].name}: ${LBL[l]} cards`); return; }
  const pg = t.closest('[data-p-go]'); if (pg) { goPage(pg.dataset.pGo); return; }
  const th = t.closest('[data-theme-set]'); if (th) { S.settings.theme = th.dataset.themeSet; save(); applyTheme(); renderSettings(); return; }
  const fl = t.closest('[data-flip]'); if (fl) { flipBook(+fl.dataset.flip); return; }
  if (t.id === 'pmore') { const d = $('pdrop'); d.hidden = !d.hidden; t.setAttribute('aria-expanded', !d.hidden); return; }
  const rc = t.closest('.rchip'); if (rc) { ui.rarity = ui.rarity === rc.dataset.r ? '' : rc.dataset.r; renderSet(); return; }
  const pk2 = t.closest('[data-pockets]'); if (pk2) { S.settings.pockets = +pk2.dataset.pockets; save(); ui._fitScroll = true; renderSet(); return; }
  const so = t.closest('[data-sort]'); if (so) { ui.sort = so.dataset.sort; renderSet(); return; }
  const fi = t.closest('[data-filt]'); if (fi) { ui.filter = fi.dataset.filt; renderSet(); return; }
  const vw = t.closest('[data-view]'); if (vw) { if (VIEW() === vw.dataset.view) return; swap(() => { S.settings.view = vw.dataset.view; save(); ui._fitScroll = vw.dataset.view === 'binder'; return renderSet(); }, 'soft'); return; }
  const lg = t.closest('[data-lang]'); if (lg) { if (ui.lang === lg.dataset.lang) return; swap(() => { ui.lang = lg.dataset.lang; ui.setQ = ''; return render(); }, 'soft'); return; }
  const go = t.closest('[data-go]'); if (go) { goPage(go.dataset.go); return; }
  const sr = t.closest('[data-set]');
  if (sr) {
    const gk = ui.game, lang = ui.lang, s = setsCache[gk + ':' + lang].find(x => String(x.id) === sr.dataset.set);
    const key = sk({ game: gk, id: s.id, lang });
    let tr = S.tracked.find(x => sk(x) === key);
    if (!tr) { tr = Object.assign({ game: gk, lang }, s); S.tracked.push(tr); save(); }
    else Object.assign(tr, { en: s.en, icon: s.icon, logo: s.logo, group: s.group, thumbs: s.thumbs });
    goPage('set', () => { ui.set = key; ui.q = ''; ui.filter = 'all'; ui.rarity = ''; }); return;
  }
  const tile = t.closest('.c');
  if (tile) {
    const skey = tile.dataset.sk, set = S.tracked.find(s => sk(s) === skey);
    if (t.closest('[data-info]')) { openCard(skey, tile.dataset.card); return; }
    if (t.closest('[data-toggle]')) {
      const c = cardsCache[skey].find(x => String(x.id) === tile.dataset.card), k = ck(set, c);
      if (S.own[k]) delete S.own[k]; else S.own[k] = 1; save();
      tile.classList.toggle('own', !!S.own[k]); if (S.own[k]) { tile.classList.remove('pop'); void tile.offsetWidth; tile.classList.add('pop'); }
      const qb = tile.querySelector('.q'); if (qb) qb.remove();
      if (ui.page === 'set' && VIEW() === 'binder' && (S.settings.gaps === false || ui.filter !== 'all')) { renderSet(); return; }
      if (ui.page === 'set') { updateSetStats(set); if ((ui.filter === 'missing' && S.own[k]) || (ui.filter === 'owned' && !S.own[k])) { tile.classList.add('gone'); setTimeout(() => { tile.remove(); if (!document.querySelector('#view .grid .c, #view .ctr.c')) renderSet(); }, 260); } }
      else if (ui.page === 'missing' && S.own[k]) {   // no longer missing: fade it out of the list
        toast('Collected: ' + c.name); tile.classList.add('gone');
        setTimeout(() => { const grid = tile.parentNode; tile.remove();
          if (grid && !grid.querySelector('.c')) { const h = grid.previousElementSibling; if (h && h.classList.contains('sec')) h.remove(); grid.remove(); }
          const n = document.querySelectorAll('#view .grid .c').length, hint = document.querySelector('#view > .hint');
          if (hint) hint.textContent = n + ' card' + (n === 1 ? '' : 's') + ' still missing';
          if (!n) renderList('missing'); }, 260);
      }
      else toast(S.own[k] ? 'Collected: ' + c.name : 'Unmarked: ' + c.name);
      return;
    }
  }
  const set = S.tracked.find(s => sk(s) === ui.set);
  if ((t.id === 'markAll' || t.id === 'clearAll') && set) {
    // two taps: the first asks, the second does it
    if (!t.dataset.armed) { t.dataset.armed = '1'; t.dataset.orig = t.textContent; t.textContent = 'Tap again to confirm'; setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = t.dataset.orig; } }, 4000); return; }
    const cs = visible(set); let n = 0;
    cs.forEach(c => { const k = ck(set, c); if (t.id === 'markAll') { if (!S.own[k]) { S.own[k] = 1; n++; } } else if (S.own[k]) { delete S.own[k]; n++; } });
    save(); toast(t.id === 'markAll' ? `Marked ${n} cards collected` : `Unmarked ${n} cards`); renderSet(); return;
  }
  if (t.id === 'refresh' && set) { t.disabled = true; t.textContent = 'Refreshing…'; try { await loadCards(set, true); toast('Prices updated'); } catch (err) { toast('Refresh failed — offline?'); } renderSet(); }
  if (t.id === 'offline' && set) { t.disabled = true; t.textContent = 'Saving…'; await cacheImages([set]); t.textContent = 'Saved ✓'; }
  if (['gSign', 'signUp', 'reset', 'signOut'].includes(t.id)) { cloud.act(t.id); return; }
  if (t.id === 'showEmail') { const f = $('emailForm'); f.hidden = false; t.hidden = true; $('em').focus(); return; }
  if (t.id === 'guest') { swap(() => { S.settings.guest = true; save(); ui.page = 'games'; return render(); }, 'fade'); return; }
  if (t.id === 'exp') exportData();
  if (t.id === 'imp') $('file').click();
  if (t.id === 'offAll') { t.disabled = true; await cacheImages(collected()); t.disabled = false; }
  if (t.id === 'refAll') { t.disabled = true; const sets = collected(); let ok = 0; for (const s of sets) { try { await loadCards(s, true); ok++; } catch (err) {} $('prog').textContent = `Refreshed ${ok}/${sets.length}`; } t.disabled = false; toast('Prices refreshed'); }
});

let qT;
$('view').addEventListener('input', e => {
  const id = e.target.id; if (id !== 'q' && id !== 'sq') return;
  ui[id === 'q' ? 'q' : 'setQ'] = e.target.value;
  clearTimeout(qT); qT = setTimeout(async () => { await render(); const el = $(id); if (el) { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); } }, 250);
});
$('view').addEventListener('submit', e => { if (e.target.id === 'emailForm') { e.preventDefault(); cloud.act('signIn'); } });
$('view').addEventListener('change', e => {
  if (e.target.id === 'lcfoil') { S.settings.lcFoil = e.target.checked; save(); renderSet(); return; }
  if (e.target.id === 'gapsT') { S.settings.gaps = e.target.checked; save(); renderSet(); return; }
  if (e.target.id === 'gaps') { S.settings.gaps = e.target.value === '1'; save(); renderSet(); return; }
  const m = { flt: 'filter', rar: 'rarity', sort: 'sort' }[e.target.id]; if (m) { ui[m] = e.target.value; renderSet(); } });

/* ---------- backup ---------- */
function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'tcghub', v: 3, date: new Date().toISOString(), tracked: S.tracked, own: S.own, want: S.want })], { type: 'application/json' });
  const name = 'tcg-collection-' + new Date().toISOString().slice(0, 10) + '.json';
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: 'TCG collection backup' }).catch(() => {}); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
$('file').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const d = JSON.parse(await f.text()); if (!Array.isArray(d.tracked)) throw 0; S.tracked = d.tracked; S.own = d.own || {}; S.want = d.want || {}; save(); toast('Backup restored'); ui.page = 'games'; render(); }
  catch (err) { toast("That file isn't a TCG Hub backup"); }
  e.target.value = '';
});

/* ---------- online indicator + service worker ---------- */
// what the Shop tab (shop.js) needs from the app
window.TCGHub = { $, esc, sgd, toast, save, swap, fxRates, collected, loadCards, visible, allCards: set => cardsCache[sk(set)] || [], sk, setIcon, openCard, qty, ck, isHighEnd, ui, get S() { return S; } };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

render();
})();
