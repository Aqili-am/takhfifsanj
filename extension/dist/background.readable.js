/* تخفیف‌سنج — Chrome/Firefox extension build.
   Initial Idea & Base Engine: GHAFEL_com (https://t.me/GHAFEL_com)
   Creator & Development: RealMahdi_a (https://t.me/RealMahdi_a)
   License: see LICENSE_FA.md — free to use; redistributing a modified copy that removes or changes this
   attribution is not permitted. */
(function(){
'use strict';

// ---- ext-src/00-shim.js ----
/* ===== Shim: one promise-based API for Chrome (callback MV3) and Firefox (native promise MV3) ===== */
const Ext = (() => {
  const hasBrowser = typeof browser !== 'undefined' && browser.runtime && browser.runtime.id;
  const api = hasBrowser ? browser : (typeof chrome !== 'undefined' ? chrome : null);
  if (!api) throw new Error('Ext: no WebExtension API found');
  const wrap = (obj, method) => (...a) => hasBrowser ? obj[method](...a) : new Promise((res, rej) => { try { obj[method](...a, r => chrome.runtime.lastError ? rej(new Error(chrome.runtime.lastError.message)) : res(r)); } catch (e) { rej(e); } });
  const storage = {
    get: k => wrap(api.storage.local, 'get')(k),
    set: o => wrap(api.storage.local, 'set')(o),
    remove: k => wrap(api.storage.local, 'remove')(k)
  };
  const runtime = {
    sendMessage: msg => wrap(api.runtime, 'sendMessage')(msg),
    onMessage: api.runtime.onMessage,
    getURL: p => api.runtime.getURL(p),
    id: api.runtime.id
  };
  const alarms = api.alarms ? { create: (name, info) => api.alarms.create(name, info), onAlarm: api.alarms.onAlarm, clear: name => wrap(api.alarms, 'clear')(name) } : null;
  const notifications = api.notifications ? { create: (id, opts) => wrap(api.notifications, 'create')(id, opts), onClicked: api.notifications.onClicked } : null;
  const tabs = api.tabs ? { create: opts => wrap(api.tabs, 'create')(opts), query: q => wrap(api.tabs, 'query')(q), sendMessage: (id, msg) => wrap(api.tabs, 'sendMessage')(id, msg) } : null;
  const action = api.action || api.browserAction || null;
  return { isFirefox: hasBrowser, storage, runtime, alarms, notifications, tabs, action, raw: api };
})();


// ---- src/01-util.js ----
/* ===== U: utilities (digits, normalisation, price parsing, Jalali dates) ===== */
const U = (() => {
  const FA = '۰۱۲۳۴۵۶۷۸۹', AR = '٠١٢٣٤٥٦٧٨٩';
  const STOP = new Set(['با','و','در','از','برای','خرید','قیمت','مدل','اصل','جدید','تومان','ریال','the','and','for','new']);

  const digits = s => String(s ?? '').replace(/[۰-۹]/g, c => FA.indexOf(c)).replace(/[٠-٩]/g, c => AR.indexOf(c));
  // Same normalisation as the verified 8.7 engine.
  const normalize = s => digits(s).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u0652\u0640\u200c\u200e\u200f]/g, ' ').replace(/[^a-zA-Z0-9آ-ی]+/g, ' ').toLowerCase().trim();
  const compact = s => normalize(s).replace(/\s+/g, '');
  const tokens = s => normalize(s).split(' ').filter(t => t.length > 1 && !STOP.has(t));

  const toFa = s => String(s).replace(/\d/g, d => FA[d]);
  const fmt = n => (n == null || !isFinite(n)) ? '—' : Math.round(n).toLocaleString('fa-IR');
  const fmtPct = n => (n == null || !isFinite(n)) ? '—' : toFa((Math.abs(n) < 10 ? n.toFixed(1) : Math.round(n)).toString()) + '٪';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const DAY = 86400000;

  // Numbers followed by a currency word (toman / rial). Rial is converted to toman.
  function pricesWithCurrency(text) {
    const t = digits(text).replace(/[\u200c\u200e\u200f\u00a0]/g, '').replace(/[٬،]/g, ',');
    const re = /(\d{1,3}(?:,\d{3})+|\d{5,})\s*(تومان|تومن|ریال|ت)(?![آ-ی])/g, out = []; let m;
    while ((m = re.exec(t))) {
      const v = Number(m[1].replace(/\D/g, ''));
      if (v >= 1000) out.push(m[2] === 'ریال' ? Math.round(v / 10) : v);
    }
    return out;
  }
  // Bare numbers formatted like prices.
  function numbersIn(text) {
    const t = digits(text).replace(/[\u200c\u200e\u200f\u00a0]/g, '').replace(/[٬،]/g, ',');
    const re = /(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d{5,})(?![\d,])/g, out = []; let m;
    while ((m = re.exec(t))) out.push(Number(m[1].replace(/\D/g, '')));
    return out;
  }

  // ---- Jalali -> Gregorian (jalaali-js algorithm; verified against jdatetime in tests) ----
  const div = (a, b) => ~~(a / b), mod = (a, b) => a - ~~(a / b) * b;
  const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  function jalCal(jy) {
    const bl = BREAKS.length, gy = jy + 621; let leapJ = -14, jp = BREAKS[0], jm, jump = 0, n, i;
    if (jy < jp || jy >= BREAKS[bl - 1]) throw new Error('bad jalali year ' + jy);
    for (i = 1; i < bl; i++) { jm = BREAKS[i]; jump = jm - jp; if (jy < jm) break; leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4); jp = jm; }
    n = jy - jp; leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ++;
    const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    return { gy, march: 20 + leapJ - leapG };
  }
  const g2d = (gy, gm, gd) => { const d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408; return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752; };
  const j2d = (jy, jm, jd) => { const r = jalCal(jy); return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1; };
  function d2g(jdn) {
    let j = 4 * jdn + 139361631; j += div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    const i = div(mod(j, 1461), 4) * 5 + 308, gd = div(mod(i, 153), 5) + 1, gm = mod(div(i, 153), 12) + 1;
    return { gy: div(j, 1461) - 100100 + div(8 - gm, 6), gm, gd };
  }
  // "1405/07/07" -> UTC ms (12:00 UTC of that Gregorian day) or null
  function jalaliToTime(str) {
    const m = digits(str).match(/^\s*(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\s*$/); if (!m) return null;
    const jy = +m[1], jm = +m[2], jd = +m[3]; if (jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;
    try { const g = d2g(j2d(jy, jm, jd)); return Date.UTC(g.gy, g.gm - 1, g.gd, 12); } catch { return null; }
  }
  const isoDay = t => new Date(t).toISOString().slice(0, 10);
  const faDate = t => { try { return new Date(t).toLocaleDateString('fa-IR', { month: 'short', day: 'numeric' }); } catch { return isoDay(t); } };

  return { DAY, STOP, digits, normalize, compact, tokens, toFa, fmt, fmtPct, esc, sleep, median, pricesWithCurrency, numbersIn, jalaliToTime, isoDay, faDate };
})();


// ---- src/02-log.js ----
/* ===== Log: ring buffer so every error is visible in the Diagnostics tab ===== */
const Log = (() => {
  const buf = []; const MAX = 200; const subs = new Set();
  function add(level, scope, msg, extra) {
    const e = { t: Date.now(), level, scope, msg: String(msg), extra };
    buf.push(e); if (buf.length > MAX) buf.shift();
    try {
      const write = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      write('[GHAFEL13]', scope, msg, extra ?? '');
    } catch {}
    subs.forEach(f => { try { f(e); } catch {} });
  }
  return { info: (s, m, x) => add('info', s, m, x), warn: (s, m, x) => add('warn', s, m, x), error: (s, m, x) => add('error', s, m, x), all: () => buf.slice(), on: f => subs.add(f) };
})();


// ---- src/05-model.js ----
/* ===== Model: the standard data records shared by every module ===== */
const Model = (() => {
  const now = () => Date.now();
  const safeHttpUrl = value => {
    try {
      const raw = String(value || '').trim();
      if (!raw) return '';
      const url = new URL(raw, 'https://torob.com/');
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
    } catch { return ''; }
  };
  // A product as seen on the current page.
  function product(o) {
    return {
      id: o.id || '',                 // Product ID (store-specific, e.g. Digikala dkp number)
      key: o.key || '',               // host:id
      host: o.host || '',
      title: o.title || '',           // Product title
      brand: o.brand || '',
      url: o.url || '',               // Source URL
      price: o.price ?? null,         // Current price (toman)
      currency: 'IRT',                // Currency: always toman internally
      priceSource: o.priceSource || '',
      priceTs: o.priceTs || now(),
      oldPrice: o.oldPrice ?? null,   // struck-through / pre-discount price shown by the store
      variantId: o.variantId || '', variantTitle: o.variantTitle || o.color || '',
      seller: o.seller || '', warranty: o.warranty || '',
      nameCandidates: o.nameCandidates || []
    };
  }
  // One seller price from any source.
  function offer(o) {
    return {
      sourceId: o.sourceId,               // data source module
      productId: o.productId || '',
      seller: o.seller || '',             // Seller name
      sellerKey: o.sellerKey || '',       // known-store host key when recognised
      sellerUrl: safeHttpUrl(o.sellerUrl), // External seller links must be ordinary HTTP(S) URLs.
      price: o.price,                     // Seller price (toman)
      currency: 'IRT',
      shippingCost: o.shippingCost ?? null, // null = unknown (never guessed)
      ts: o.ts || now(),                  // Timestamp
      priceRecordedAt: o.priceRecordedAt || null,
      priceTimeLabel: o.priceTimeLabel || '',
      availability: o.availability !== false,
      hasInstallments: !!o.hasInstallments,
      dataSource: o.dataSource || o.sourceId, // Data source (endpoint family)
      matchConfidence: o.matchConfidence ?? null, // Match confidence 0..1
      matchLevel: o.matchLevel || '',     // high | medium | low
      matchTitle: o.matchTitle || '',
      flags: o.flags || []
    };
  }
  // One historical price point supplied by a store.
  function point(o) {
    return { t: o.t, day: o.day || '', price: o.price, rrp: o.rrp ?? null, seller: o.seller || '', warranty: o.warranty || '',
      marketable: o.marketable !== false, source: o.source, kind: o.kind || 'selling_price', currency: 'IRT' };
  }
  return { product, offer, point };
})();


// ---- ext-src/11-net-bg.js ----
/* ===== Net (background): direct fetch, exempt from any page's CSP; still enforces the same host allow-list. ===== */
const Net = (() => {
  const ALLOWED = ['api.torob.com', 'torob.com', 'api.digikala.com', 'www.digikala.com', 'services.basalam.com', 'emalls.ir'];
  const allowed = url => { try { const u = new URL(url); return u.protocol === 'https:' && ALLOWED.includes(u.hostname); } catch { return false; } };
  const cache=new Map(), inflight=new Map(), blockedUntil=new Map(); let active=0, queue=[];
  async function slot(){ if(active<2){active++;return;} await new Promise(resolve=>queue.push(resolve)); active++; }
  function release(){active--;queue.shift()?.();}
  async function request(url, { accept = 'application/json', referer, timeout = 15000, method = 'GET', data, headers = {}, contentType } = {}) {
    if (!allowed(url)) { const e = new Error('دامنهٔ مجاز نیست'); throw e; }
    const u=new URL(url), key=method==='GET'?u.href:''; const now=Date.now();
    if(key&&cache.has(key)&&cache.get(key).until>now)return cache.get(key).text;
    if(key&&inflight.has(key))return inflight.get(key);
    const pause=blockedUntil.get(u.hostname)||0; if(pause>now) await new Promise(r=>setTimeout(r,Math.min(pause-now,120000)));
    const work=(async()=>{ await slot(); const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeout);
    try {
      const requestHeaders = { Accept: accept, 'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8', ...(referer ? { Referer: referer } : {}), ...(contentType ? { 'Content-Type': contentType } : {}), ...headers };
      const body = data == null ? undefined : (typeof data === 'string' ? data : (data instanceof URLSearchParams ? data.toString() : JSON.stringify(data)));
      const init = { method, ...(body != null ? { body } : {}), credentials: 'omit', headers: requestHeaders, signal: ctl.signal };
      if (referer) { init.referrer = referer; init.referrerPolicy = 'strict-origin-when-cross-origin'; }
      const r = await fetch(url, init);
      if (!r.ok) {
        const e = new Error('HTTP ' + r.status); e.status = r.status;
        const ra = r.headers?.get?.('Retry-After'); if (ra) { const n = Number(ra); e.retryAfterMs = Number.isFinite(n) ? Math.min(600000, Math.max(1000, n * 1000)) : (Date.parse(ra) ? Math.max(1000, Date.parse(ra) - Date.now()) : undefined); }
        if(e.status===429||e.status===503) blockedUntil.set(u.hostname,Date.now()+(e.retryAfterMs||30000));
        throw e;
      }
      const text=await r.text(); if(key)cache.set(key,{text,until:Date.now()+45000}); return text;
    } finally { clearTimeout(tm); release(); } })();
    if(key) inflight.set(key,work);
    try{return await work;}finally{if(key)inflight.delete(key);}
  }
  function parseJsonResponse(input) {
    let t=String(input??'').replace(/^\uFEFF/,'').trim();
    if(!t)throw new Error('پاسخ خالی است؛ منبع ممکن است درخواست را نپذیرفته باشد');
    t=t.replace(/^\)\]\}',?\s*/,'');
    try{return JSON.parse(t);}catch{}
    const m=/^[\w.$]+\s*\(([\s\S]*)\)\s*;?$/.exec(t);if(m){try{return JSON.parse(m[1]);}catch{}}
    if(/^<!doctype\s+html|^<html\b/i.test(t))throw new Error('پاسخ HTML به‌جای JSON دریافت شد؛ احتمالاً صفحهٔ ضدربات/خطای سایت است');
    if(/^\s*</.test(t))throw new Error('پاسخ متنی/HTML به‌جای JSON دریافت شد؛ ساختار endpoint تغییر کرده یا دسترسی محدود شده است');
    throw new Error('پاسخ JSON معتبر نیست (محتوای پاسخ برای حفظ حریم خصوصی ثبت نمی‌شود)');
  }
  async function json(url, opts) { return parseJsonResponse(await request(url, opts)); }
  return { request, json, parseJsonResponse, allowed, ALLOWED };
})();


// ---- ext-src/10-store-bg.js ----
/* ===== Store (background): minimal — the background does a fresh read-modify-write each alarm tick, no in-memory cache needed ===== */
const StoreBG = (() => {
  const KEY = 'ghafel:db';
  const DEFAULT = () => ({ v: 1, settings: { alerts: { enabled: true, intervalMin: 60 } }, products: {} });
  async function get() { try { const r = await Ext.storage.get(KEY); return (r && r[KEY]) || DEFAULT(); } catch (e) { Log.error('store-bg', e.message); return DEFAULT(); } }
  async function set(db) { try { await Ext.storage.set({ [KEY]: db }); } catch (e) { Log.error('store-bg', e.message); } }
  return { get, set };
})();


// ---- src/08-sources.js ----
/* ===== Sources: independent modules. A failing source never disables the others. ===== */
const Sources = (() => {
  const TOROB_REF = 'https://torob.com/';
  const DK_REF = 'https://www.digikala.com/';
  // Public product/history requests do not need a logged-in user's cookies or account state.
  const DK_OPTS = { referer: DK_REF, headers: { 'x-web-client': 'desktop', 'x-web-client-id': 'web' }, anonymous: true, pageFetchFallback: true };

  // ---------- Torob: seller prices (engine 8.7 flow, unchanged endpoints) ----------
  const torob = {
    id: 'torob', label: 'ترب', kind: 'offers', implemented: true, hosts: ['api.torob.com'],
    note: 'جست‌وجوی چندمرحله‌ای ← انتخاب محصول مطابق (قابل‌تغییر دستی) ← فهرست فروشندگان',
    titles: prod => [...new Set([Extract.coreTitle(prod.title), prod.title, ...(prod.altTitles || [])].filter(Boolean))],
    // Search high-signal terms first. Long page headings commonly append dimensions,
    // package contents and marketing copy, which makes exact marketplace search worse.
    queries(prod, override) {
      if (override) return [override.trim()];
      const t = torob.titles(prod), codes = [...new Set(t.flatMap(Match.modelCodes))];
      const modelCodes = codes.filter(c => !/^\d+(?:gb|tb|mah|ml|mm|cm|kg|gr|w|v)$/i.test(c));
      const en = (prod.altTitles || []).find(x => /^[\x00-\x7F\s]+$/.test(x));
      const core = Extract.coreTitle(prod.title) || prod.title || '';
      const codeQuery = modelCodes.slice().sort((a, b) => b.length - a.length)[0] || codes.slice().sort((a,b)=>b.length-a.length)[0] || '';
      const prefix = U.tokens(core).filter(x => !codes.includes(x)).slice(0, 4).join(' ');
      const focused = [prod.brand, prefix, modelCodes.join(' ')].filter(Boolean).join(' ');
      const brandTitle = [prod.brand, Extract.coreTitle(prod.title)].filter(Boolean).join(' ');
      const shortEnglish = en ? Extract.coreTitle(en) : '';
      const candidates = codes.length
        ? [codeQuery, focused, core, shortEnglish]
        : [brandTitle, core, shortEnglish, U.tokens(core).slice(0, 5).join(' ')];
      return [...new Set(candidates.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 4);
    },
    async search(q) {
      const e = encodeURIComponent(q);
      const r = await Net.json(`https://api.torob.com/v4/base-product/search/?page=0&sort=popularity&size=24&query=${e}&q=${e}&source=next_desktop`, { referer: TOROB_REF, timeout: 15000 });
      return { results: Array.isArray(r.results) ? r.results : [], searchId: r.search_id || r.searchId || '' };
    },
    // Evaluate against every known title of the product (page title + Digikala official titles) and keep the best verdict.
    evalCand(prod, r) {
      const ct = r.name1 + ' ' + (r.name2 || ''); let best = null;
      // Check hard contradictions before baseline token coverage: a long page title
      // can have low overall overlap even when its model/specs prove a candidate wrong.
      const codes = Match.modelCodes(prod.title || '');
      const missing = codes.filter(code => !Match.hasModelCode(ct, code));
      if (missing.length) return { ok: false, score: 0, level: 'low', reasons: ['کد مدل مبدا (' + missing.join('، ') + ') در نتیجه نیست'], flags: ['model-mismatch'] };
      const fromSpecs = Match.specs(prod.title || ''), candSpecs = Match.specs(ct);
      for (const unit of Object.keys(fromSpecs)) {
        if (candSpecs[unit] && ![...fromSpecs[unit]].some(value => candSpecs[unit].has(value)))
          return { ok: false, score: 0, level: 'low', reasons: ['مشخصه ' + unit + ' متفاوت است'], flags: ['spec-mismatch'] };
      }
      for (const t of torob.titles(prod)) { const ev = Match.evaluate(t, ct); if (!best || (ev.ok && !best.ok) || (ev.ok === best.ok && ev.score > best.score)) best = ev; }
      return best || Match.evaluate(prod.title || '', ct);
    },
    async sellers(prod, base, ev, searchId) {
      const baseTitle = base.name1 + ' ' + (base.name2 || '');
      const params = new URLSearchParams({ source: 'next_mobile', discover_method: 'direct', prk: base.random_key, list_type: 'products_info' });
      if (searchId) params.set('search_id', searchId);
      const res = await Net.json('https://api.torob.com/v4/base-product/sellers/?' + params, { referer: TOROB_REF, timeout: 15000 });
      const list = res?.results || res?.products_info?.result || [], ts = Date.now();
      const raw = list.map(s => {
        const shop = String(s.shop_name || s.domain || s.shop_text || '').replace(/^www\./, '');
        const key = Extract.matchKnownSite(s.domain || shop) || Extract.matchKnownSite(shop);
        const recorded=Date.parse(s.price_updated_at||'');
        const availability = s.availability !== false && s.is_available !== false;
        return Model.offer({ sourceId: 'torob', productId: prod.id, seller: key ? (Extract.KNOWN[key][0] || key) : shop, sellerKey: key || '', sellerUrl: String(s.page_url || ''), price: Number(s.price ?? s.price_value),
          ts, priceRecordedAt:Number.isFinite(recorded)?recorded:null, availability, hasInstallments:!!(s.installment && (s.installment.providers||[]).length), dataSource: 'torob:base-product/sellers', matchConfidence: ev.score, matchLevel: ev.level, matchTitle: baseTitle, flags: ev.flags });
      }).filter(o => o.seller && o.availability !== false && o.price > 0);
      const byS = new Map(), dup = {};
      for (const o of raw) { const k = o.sellerKey || o.seller; dup[k] = (dup[k] || 0) + 1; const cur = byS.get(k); if (!cur || o.price < cur.price) byS.set(k, o); }
      const offers = [...byS.values()].map(o => { const k = o.sellerKey || o.seller; if (dup[k] > 1) o.flags = [...o.flags, 'dedup:' + dup[k]]; return o; });
      Log.info('torob', `${raw.length} فروشنده → ${offers.length} پس از حذف تکراری`);
      return offers;
    },
    async fetch(prod, { query, pickKey } = {}) {
      const tried = []; let found = null; const nearMiss = []; let rejected = 0;
      const qs = torob.queries(prod, query);
      for (let i = 0; i < qs.length && !found; i++) {
        let res; try { res = await torob.search(qs[i]); } catch (e) { if (i === 0) throw e; Log.warn('torob', 'جست‌وجوی مرحلهٔ ' + (i + 1) + ' ناموفق: ' + e.message); break; }
        tried.push(qs[i]); Log.info('torob', `«${qs[i]}» → ${res.results.length} نتیجه`);
        const valid = res.results.filter(r => r && r.name1 && !r.is_adv && Number(r.price) > 0 && r.random_key);
        const evaluated = valid.map(r => ({ r, ev: torob.evalCand(prod, r) })), ok = evaluated.filter(x => x.ev.ok);
        rejected += evaluated.length - ok.length;
        for (const x of evaluated.filter(x => !x.ev.ok && x.ev.flags.includes('model-mismatch')).slice(0, 3)) nearMiss.push({ title: x.r.name1 + ' ' + (x.r.name2 || ''), reason: x.ev.reasons[0] });
        if (ok.length) { const rank = { high: 0, medium: 1, low: 2 }; ok.sort((a, b) => rank[a.ev.level] - rank[b.ev.level] || Number(a.r.price) - Number(b.r.price)); found = { ok, searchId: res.searchId, q: qs[i] }; }
      }
      if (!found) return { status: 'no-match', offers: [], note: 'محصول مطابقی در ترب با اطمینان کافی پیدا نشد (' + tried.length + ' جست‌وجو)', nearMiss: nearMiss.slice(0, 3), rejected, tried, candidates: [], query: tried[0] || '' };
      const pick = (pickKey && found.ok.find(x => x.r.random_key === pickKey)) || found.ok[0], base = pick.r;
      const baseTitle = base.name1 + ' ' + (base.name2 || '');
      Log.info('torob', `محصول انتخاب‌شده: ${baseTitle} [${pick.ev.level} ${pick.ev.score}]`);
      const offers = await torob.sellers(prod, base, pick.ev, found.searchId);
      const candidates = found.ok.slice(0, 6).map(x => ({ key: x.r.random_key, title: x.r.name1 + ' ' + (x.r.name2 || ''), price: Number(x.r.price), level: x.ev.level }));
      return { status: offers.length ? 'ok' : 'empty', offers, note: baseTitle, nearMiss: nearMiss.slice(0, 3), rejected, tried, candidates, chosenKey: base.random_key, query: found.q };
    }
  };

  // Basalam public catalog search. This implementation is JavaScript written for the
  // extension; only the endpoint contract observed in the site's public web app is used.
  const basalam = {
    id:'basalam', label:'باسلام', kind:'offers', implemented:true, hosts:['services.basalam.com'],
    note:'جست‌وجوی فقط‌خواندنی از endpoint عمومی سایت؛ بدون کلید/حساب، با امکان تغییر ساختار از طرف باسلام',
    cache:new Map(),
    async search(query) {
      const key=String(query||'').trim(), old=basalam.cache.get(key);
      if(old&&old.until>Date.now())return old.value;
      const params=new URLSearchParams({q:key,sort:'rank',from:'0',size:'24'});
      const value=await Net.json('https://services.basalam.com/web/v1/search/product/search?'+params,{referer:'https://basalam.com/',timeout:18000});
      basalam.cache.set(key,{value,until:Date.now()+60000}); return value;
    },
    async fetch(prod,{query}={}) {
      const tried=[],nearMiss=[],found=new Map();let rejected=0,anyResponse=false;
      for(const q of torob.queries(prod,query).slice(0,4)) {
        tried.push(q); const body=await basalam.search(q);anyResponse=true;
        for(const p of Array.isArray(body?.products)?body.products:[]) {
          if(!p||!p.name||!(Number(p.price)>0)||p.IsAvailable===false||p.IsSaleable===false)continue;
          const ev=Match.evaluate(prod.title||'',p.name);
          if(!ev.ok){rejected++;if(nearMiss.length<3)nearMiss.push({title:p.name,reason:ev.reasons?.[0]||'تطبیق نشد'});continue;}
          const k=String(p.id||p.name)+':'+Number(p.price),old=found.get(k);
          if(!old||ev.score>old.ev.score)found.set(k,{p,ev});
        }
        if([...found.values()].some(x=>Match.exact(x.ev)))break;
      }
      const rows=[...found.values()].sort((a,b)=>(Match.exact(b.ev)?1:0)-(Match.exact(a.ev)?1:0)||b.ev.score-a.ev.score||Number(a.p.price)-Number(b.p.price)).slice(0,12),ts=Date.now();
      const offers=rows.map(({p,ev})=>{
        const v=p.vendor||{},seller=String(v.name||v.username||'غرفهٔ باسلام'),variantUnconfirmed=!!p.has_variation;
        return Model.offer({sourceId:'basalam',productId:String(p.id||''),seller,sellerKey:U.compact(seller)?'merchant:'+U.compact(seller):'',
          sellerUrl:p.id?'https://basalam.com/p/'+encodeURIComponent(p.id):'',price:Math.round(Number(p.price)/10),ts,priceRecordedAt:null,
          availability:p.IsAvailable!==false&&p.IsSaleable!==false,hasInstallments:Array.isArray(p.salampay_installments)&&p.salampay_installments.length>0,
          dataSource:'basalam:web-search/product/search',matchConfidence:ev.score,matchLevel:variantUnconfirmed&&ev.level==='high'?'medium':ev.level,
          matchTitle:p.name,flags:[...(ev.flags||[]),...(variantUnconfirmed?['variant-unconfirmed']:[])]});
      }).filter(o=>o.price>0&&o.availability!==false);
      Log.info('basalam',`«${tried.join(' ← ')}» → ${offers.length} پیشنهاد`);
      return {status:offers.length?'ok':(anyResponse?'no-match':'error'),offers,note:offers.length?'قیمت به تومان تبدیل شده؛ زمان دریافت از زمان ثبت قیمت جداست':'پیشنهاد مطابق پیدا نشد',nearMiss,rejected,tried,query:tried[0]||''};
    }
  };

  // Emalls public read-only search and seller list. No login or private credential is sent.
  const emalls = {
    id:'emalls',label:'ایمالز',kind:'offers',implemented:true,hosts:['emalls.ir'],
    note:'خواندن صفحهٔ عمومی نتایج و صفحهٔ فروشندگان؛ بدون حساب یا کلید خصوصی',
    cache:new Map(),
    path(query){return '/'+encodeURIComponent('لیست-قیمت').replace(/%7E/gi,'~')+'~skey~'+encodeURIComponent(String(query||'').trim()).replace(/%7E/gi,'~');},
    decodeHtml(s){return String(s??'').replace(/&#x([\da-f]{1,6});?/gi,(_,n)=>{const cp=parseInt(n,16);return cp<=0x10ffff?String.fromCodePoint(cp):'';}).replace(/&#(\d{1,7});?/g,(_,n)=>{const cp=Number(n);return cp<=0x10ffff?String.fromCodePoint(cp):'';}).replace(/&(?:amp|quot|apos|lt|gt|nbsp);/gi,x=>({'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>','&nbsp;':' '})[x.toLowerCase()]||x);},
    text(html){return emalls.decodeHtml(String(html||'').replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,' ').replace(/<[^>]*>/g,' ')).replace(/[\s\u200c]+/g,' ').trim();},
    attr(tag,name){const esc=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),m=new RegExp(`(?:^|\\s)${esc}\\s*=\\s*(["'])([\\s\\S]*?)\\1`,'i').exec(tag||'');return m?emalls.decodeHtml(m[2]):'';},
    elements(html,className){const re=/<([a-z][\w:-]*)\b[^>]*\bclass\s*=\s*(["'])([^"']*)\2[^>]*>/gi,starts=[];let m;while((m=re.exec(html||''))){if((' '+m[3]+' ').includes(' '+className+' '))starts.push({start:m.index,openEnd:re.lastIndex,tag:m[0]});}return starts.map((x,i)=>({tag:x.tag,html:(html||'').slice(x.start,starts[i+1]?.start??(html||'').length)}));},
    parseSearchHtml(html,current){
      if(!/<div\b[^>]*\bid=["']listdiv["']/i.test(html))throw new Error('صفحهٔ نتایج ایمالز ساختار شناخته‌شده ندارد');
      const list=/<div\b[^>]*\bid=["']listdiv["'][^>]*>([\s\S]*?)(?=<div\b[^>]*\bid=["'](?:BoxPaging|boxPaging)["']|<\/main\b|$)/i.exec(html)?.[1]||html;
      const rows=[];
      for(const block of emalls.elements(list,'product-block-parent')){
        const m=/\bid=["']prd-(?:in|ex)-i(\d+)-e\d+["']/i.exec(block.tag),id=Number(m?.[1])||0;
        const titleTag=/<a\b[^>]*\bclass=["'][^"']*\bprd-name\b[^"']*["'][^>]*>([\s\S]*?)<\/a\s*>/i.exec(block.html);
        const title=emalls.text(titleTag?.[1]||'');
        if(!title||!id)continue; // External ad cards may hide names in an opaque page script; do not guess them.
        const href=titleTag?emalls.attr(titleTag[0].slice(0,titleTag[0].indexOf('>')+1),'href'):'';
        const priceHtml=/<div\b[^>]*class=["'][^"']*\bprd-price\b[^"']*["'][^>]*>[\s\S]*?<span\b[^>]*>([\s\S]*?)<\/span>/i.exec(block.html)?.[1]||'';
        const price=emalls.parsePrice(emalls.text(priceHtml));
        const count=/(?:مشاهده\s*فروشندگان|فروشندگان)\s*\(\s*([\d,٬،۰-۹٠-٩]+)\s*\)/.exec(emalls.text(block.html));
        const update=/<(?:span|div)\b[^>]*class=["'][^"']*\blbl-update\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div)\s*>/i.exec(block.html)?.[1]||'';
        rows.push({id,title,price:String(price||''),offcount:count?emalls.parsePrice(count[1]):0,lupdate:emalls.text(update),link:href?new URL(href,'https://emalls.ir').href:current,used:false,isTak:false});
      }
      return rows;
    },
    parseSellerHtml(html,id){
      const rows=[];
      for(const block of emalls.elements(html,'shop-row')){
        const available=emalls.attr(block.tag,'data-mojod'),ended=emalls.attr(block.tag,'endlist'),used=emalls.attr(block.tag,'isused');
        if((available&&available!=='1')||ended==='1'||used==='true')continue;
        const shopTag=/<a\b[^>]*\bclass=["'][^"']*\bshoplogotitle\b[^"']*["'][^>]*>([\s\S]*?)<\/a\s*>/i.exec(block.html);
        const seller=emalls.text(shopTag?.[1]||emalls.attr(block.tag,'data-sname'));
        const priceTag=/<span\b[^>]*\bclass=["'][^"']*\bshop-price\b[^"']*["'][^>]*>([\s\S]*?)<\/span\s*>/i.exec(block.html);
        // The visible shop-price is in Toman; data-price may be Rial.
        const price=emalls.parsePrice(emalls.text(priceTag?.[1]||''));
        if(!seller||!price)continue;
        const linkTag=/<span\b[^>]*\bclass=["'][^"']*\bshop-button\b[^"']*["'][^>]*>/i.exec(block.html),reversed=linkTag?emalls.attr(linkTag[0],'data-esrever'):'';
        const timeTag=/آخرین\s+تغییر\s+قیمت:\s*<span\b[^>]*>([\s\S]*?)<\/span\s*>/i.exec(block.html);
        const installment=/\bclass=["'][^"']*\baghsati\b/i.test(block.html);
        rows.push({seller,price,sellerUrl:emalls.reverseUrl(reversed),priceTimeLabel:emalls.text(timeTag?.[1]||''),hasInstallments:installment});
      }
      return rows;
    },
    async search(query){
      const current='https://emalls.ir'+emalls.path(query),cached=emalls.cache.get(current);
      if(cached&&cached.until>Date.now())return cached.value;
      const html=await Net.request(current,{method:'GET',accept:'text/html,application/xhtml+xml',timeout:18000});
      const value={lstsearchresualt:emalls.parseSearchHtml(html,current)};
      const result={value,current};emalls.cache.set(current,{value:result,until:Date.now()+90000});return result;
    },
    parsePrice(v){const n=U.digits(String(v??'')).replace(/\D/g,'');return n?Number(n):0;},
    reverseUrl(v){const s=String(v||'');if(!s||s==='#')return '';try{const u=new URL([...s].reverse().join(''));return /^https?:$/.test(u.protocol)?u.href:'';}catch{return ''; }},
    async sellerOffers(id,title,ev,productUrl){
      const fallback='https://emalls.ir/'+encodeURIComponent('مشخصات').replace(/%7E/gi,'~')+'~id~'+encodeURIComponent(String(id));
      const url=productUrl&&/^https:\/\/emalls\.ir\//.test(productUrl)?productUrl:fallback;
      const html=await Net.request(url,{method:'GET',accept:'text/html,application/xhtml+xml',timeout:18000});
      if(!/class=["'][^"']*\bshop-row\b/i.test(html))return [];
      const received=Date.now();
      return emalls.parseSellerHtml(html,id).sort((a,b)=>a.price-b.price).slice(0,15).map(r=>Model.offer({sourceId:'emalls',productId:String(id),seller:r.seller,sellerKey:U.compact(r.seller)?'merchant:'+U.compact(r.seller):'',
        sellerUrl:r.sellerUrl||url,price:r.price,ts:received,priceRecordedAt:null,priceTimeLabel:r.priceTimeLabel,
        availability:true,hasInstallments:r.hasInstallments,dataSource:'emalls:product-page',matchConfidence:ev.score,matchLevel:ev.level,matchTitle:title,flags:ev.flags||[]}));
    },
    async fetch(prod,{query}={}){
      const tried=[],nearMiss=[],matched=new Map();let rejected=0,anyResponse=false;
      for(const q of torob.queries(prod,query).slice(0,4)){
        tried.push(q);const result=await emalls.search(q);anyResponse=true;
        const searchRows=result.value?.lstsearchresualt||result.value?.lstSearchResult||result.value?.results||result.value?.data?.lstsearchresualt||[];
        for(const row of searchRows){
          if(!row||row.used===true){rejected++;continue;}const title=String(row.title||'');if(!title)continue;
          const ev=Match.evaluate(prod.title||'',title);
          if(!ev.ok){rejected++;if(nearMiss.length<3)nearMiss.push({title,reason:ev.reasons?.[0]||'تطبیق نشد'});continue;}
          const id=Number(row.id)||0,price=emalls.parsePrice(row.price);
          if(id>0){const old=matched.get(id);if(!old||ev.score>old.ev.score)matched.set(id,{row,ev,title,id});}
          else if(row.isTak&&price>0)matched.set('single:'+title,{row,ev,title,id:0,price});
        }
        if([...matched.values()].some(x=>Match.exact(x.ev)))break;
      }
      const candidates=[...matched.values()].sort((a,b)=>(Match.exact(b.ev)?1:0)-(Match.exact(a.ev)?1:0)||b.ev.score-a.ev.score||emalls.parsePrice(a.row.price)-emalls.parsePrice(b.row.price));
      if(!candidates.length)return {status:anyResponse?'no-match':'error',offers:[],note:'کالای مطابق در نتایج ایمالز پیدا نشد',nearMiss,rejected,tried,query:tried[0]||''};
      const offers=[]; let selectedTitle='';
      // Some hits are stale and have no active seller rows; try several independently
      // matched candidates so a single empty listing does not blank this source.
      for(const chosen of candidates.slice(0,5)) {
        if(!selectedTitle)selectedTitle=chosen.title;
        let rows=[];
        if(chosen.id>0)rows=await emalls.sellerOffers(chosen.id,chosen.title,chosen.ev,chosen.row.link);
        else if(chosen.row.isTak&&chosen.price>0){const seller=String(chosen.row.buyTitle||'فروشگاه مستقل');rows=[Model.offer({sourceId:'emalls',seller,sellerKey:U.compact(seller)?'merchant:'+U.compact(seller):'',sellerUrl:emalls.reverseUrl(chosen.row.buyLink),price:chosen.price,ts:Date.now(),priceTimeLabel:String(chosen.row.lupdate||''),availability:true,dataSource:'emalls:single-shop-result',matchConfidence:chosen.ev.score,matchLevel:chosen.ev.level,matchTitle:chosen.title,flags:chosen.ev.flags||[]})];}
        offers.push(...rows); if(offers.length>=15)break;
      }
      return {status:offers.length?'ok':'empty',offers,note:offers.length?`${selectedTitle} · ${offers.length} فروشندهٔ دارای قیمت`:'نتایج جست‌وجو پیدا شد اما برای پنج مورد برتر فروشندهٔ فعال برنگشت',nearMiss,rejected,tried,query:tried[0]||''};
    }
  };

  // ---------- Digikala official data ----------
  const dk = {
    // Live product record: exact variant price / pre-discount price / seller / warranty / Digikala's own 30-day low
    parseProduct(json, variantId) {
      const p = json?.data?.product; if (!p) return null;
      const vs = Array.isArray(p.variants) ? p.variants : [];
      const toT = r => (r == null ? null : Math.round(Number(r) / 10));
      const mk = v => { const pr = v.price || {}; return { variantId: String(v.id), title: (v.themes || []).map(t => t.value && t.value.title).filter(Boolean).join(' / '), price: toT(pr.selling_price), rrp: pr.discount_percent ? toT(pr.rrp_price) : null, discountPct: pr.discount_percent || 0, seller: v.seller?.title || '', warranty: v.warranty?.title_fa || '' }; };
      const all = vs.map(mk).filter(x => x.price > 0).sort((a, b) => a.price - b.price);
      const chosen = (variantId && all.find(x => x.variantId === String(variantId))) || null;
      return { title: p.title_fa || '', titleEn: p.title_en || '', brand: p.brand?.title_fa || '', variants: all, chosen, exact: !!chosen, lowest30dOfficial: toT(p.properties?.min_price_in_last_month) };
    },
    async product(pid, variantId) {
      const json = await Net.json(`https://api.digikala.com/product/v1/products/${pid}/`, DK_OPTS);
      return dk.parseProduct(json, variantId);
    },
    // Price chart: rial -> toman, Jalali day -> UTC time. Missing days stay missing (no interpolation).
    parseChart(json) {
      const d = json?.data; if (!d || !Array.isArray(d.price_chart)) return null;
      const variants = d.price_chart.map((c, i) => {
        const pts = (c.history || []).map(h => {
          const t = U.jalaliToTime(h.day); if (t == null) return null;
          const sp = Number(h.selling_price);
          return Model.point({ t, day: h.day, price: sp > 0 ? Math.round(sp / 10) : null, rrp: Number(h.rrp_price) > 0 ? Math.round(Number(h.rrp_price) / 10) : null,
            seller: h.seller || '', warranty: h.product_warranty || '', marketable: !!h.is_marketable && sp > 0, source: 'digikala:price-chart' });
        }).filter(Boolean).sort((a, b) => a.t - b.t);
        return { id: String(c.id ?? i), title: c.title || '', points: pts };
      });
      const all = variants.flatMap(v => v.points), ts = all.map(p => p.t);
      return { today: d.today || '', selectionTitle: d.chart_selection_title || '', variants, range: ts.length ? { from: Math.min(...ts), to: Math.max(...ts), days: Math.round((Math.max(...ts) - Math.min(...ts)) / U.DAY) + 1 } : null };
    },
    async chart(pid) {
      const json = await Net.json(`https://api.digikala.com/v1/product/${pid}/price-chart/`, DK_OPTS);
      const c = dk.parseChart(json); if (!c) throw new Error('ساختار پاسخ نمودار قیمت شناخته نشد');
      return c;
    },
    // pick the chart variant that matches the colour selected on the page
    pickVariant(chart, color) {
      if (!chart || !chart.variants.length) return null;
      const colors = (Array.isArray(color) ? color : [color]).map(U.compact).filter(Boolean);
      for (const c of colors) {
        const m = chart.variants.find(v => U.compact(v.title) === c);
        if (m) return { variant: m, exact: true };
      }
      for (const c of colors) {
        const m = chart.variants.find(v => {
          const title = U.compact(v.title);
          return title.length >= 2 && (c.includes(title) || title.includes(c));
        });
        if (m) return { variant: m, exact: false };
      }
      const live = chart.variants.filter(v => v.points.some(p => p.marketable));
      const best = (live.length ? live : chart.variants).slice().sort((a, b) => b.points.length - a.points.length)[0];
      return { variant: best, exact: chart.variants.length === 1 };
    }
  };

  const registry = { torob, basalam, emalls };
  return { registry, torob, basalam, emalls, dk };
})();


// ---- ext-src/12-alerts-bg.js ----
/* ===== Alerts (background): runs via chrome.alarms — independent of any open tab (fixes the Tampermonkey limitation). ===== */
const AlertsBG = (() => {
  const ALARM = 'ghafel-price-check';
  async function currentPriceFor(p) {
    if (!/digikala\.com$/.test(p.host) || !p.pid) return null;
    const d = await Sources.dk.product(p.pid, p.variantId);
    return d && d.chosen ? { price: d.chosen.price, src: 'digikala-api:variant' } : null;
  }
  function notify(p, price) {
    if (!Ext.notifications || typeof Ext.notifications.create !== 'function') {
      Log.warn('alerts-bg', 'اعلان سیستمی در این مرورگر در دسترس نیست؛ قیمت در واچ‌لیست ثبت شد.');
      return false;
    }
    const id = 'ghafel:' + p.key;
    Ext.notifications.create(id, { type: 'basic', iconUrl: Ext.runtime.getURL('icons/icon128.png'), title: 'GHAFEL PRO — هشدار قیمت', message: `${(p.title || p.key).slice(0, 80)}\nقیمت فعلی ${price.toLocaleString('fa-IR')} تومان (هدف ${Number(p.target).toLocaleString('fa-IR')})`, priority: 2 }).catch(e => Log.error('alerts-bg', e.message));
    notifyUrls[id] = p.url;
    return true;
  }
  const notifyUrls = {};
  if (Ext.notifications && Ext.notifications.onClicked) Ext.notifications.onClicked.addListener(id => { if (notifyUrls[id] && Ext.tabs) Ext.tabs.create({ url: notifyUrls[id] }); });
  function evaluate(p, price) {
    if (!p.watch || !(p.target > 0) || !(price > 0) || price > p.target) return false;
    const day = 24 * 3600e3;
    if (!p.notifiedAt || price < (p.notifiedPrice || Infinity) || Date.now() - p.notifiedAt > day) {
      if (!notify(p, price)) return false;
      p.notifiedAt = Date.now(); p.notifiedPrice = price; return true;
    }
    return false;
  }
  async function checkAll(force = false) {
    const db = await StoreBG.get(); const a = db.settings.alerts || { enabled: true, intervalMin: 60 };
    if (!a.enabled && !force) return { checked: 0, fired: 0 };
    let checked = 0, fired = 0;
    for (const p of Object.values(db.products).filter(x => x.watch)) {
      try { const r = await currentPriceFor(p); if (r) { checked++; recordLocal(p, r.price, r.src, Date.now(), p.variantId); if (evaluate(p, r.price)) fired++; } else if (p.lastPrice && evaluate(p, p.lastPrice)) fired++; }
      catch (e) { Log.warn('alerts-bg', `${p.key}: ${e.message}`); }
      await new Promise(r => setTimeout(r, 1200 + Math.random() * 800));
    }
    await StoreBG.set(db); Log.info('alerts-bg', `بررسی ${checked} محصول، ${fired} هشدار`); return { checked, fired };
  }
  function recordLocal(p, price, src, ts = Date.now(), variantId = '') {
    const last = p.local[p.local.length - 1]; p.lastPrice = price; p.lastTs = ts; p.lastSource = src;
    if (last && last.p === price && String(last.variantId || '') === String(variantId || '') && ts - last.t < 6 * 3600e3) return; p.local.push({ t: ts, p: price, src, variantId: String(variantId || '') }); if (p.local.length > 1500) p.local.splice(0, p.local.length - 1500);
  }
  function start() {
    if (!Ext.alarms || typeof Ext.alarms.create !== 'function' || !Ext.alarms.onAlarm) {
      Log.warn('alerts-bg', 'بررسی خودکار پس‌زمینه در این مرورگر در دسترس نیست؛ بررسی دستی همچنان فعال است.');
      return false;
    }
    Ext.alarms.create(ALARM, { periodInMinutes: 60, delayInMinutes: 1 });
    Ext.alarms.onAlarm.addListener(al => { if (al.name === ALARM) checkAll(false).catch(e => Log.error('alerts-bg', e.message)); });
    return true;
  }
  return { start, checkAll, ALARM };
})();


// ---- ext-src/99-background.js ----
/* ===== Background entry: relays content-script network requests, runs alarm-based price checks. ===== */
Ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;
  if (msg.type === 'ghafel:net') {
    Net.request(msg.url, msg.opts || {}).then(text => sendResponse({ text, status: 200 })).catch(e => sendResponse({ error: e.message, status: e.status, retryAfterMs: e.retryAfterMs }));
    return true; // keep the message channel open for the async response (Chrome requirement)
  }
  if (msg.type === 'ghafel:check-now') { AlertsBG.checkAll(!!msg.force).then(sendResponse); return true; }
});
AlertsBG.start();
Log.info('background', 'GHAFEL PRO background آماده شد');

})();
