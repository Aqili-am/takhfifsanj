// ==UserScript==
// @name         تخفیف‌سنج
// @namespace    ghafel-com-pro
// @version      15.4.6
// @description  مقایسهٔ قیمت ترب، باسلام و ایمالز، تاریخچهٔ دیجی‌کالا و ابزار خرید محلی — یک پنل واحد
// @author       RealMahdi_a (Creator & Development)
// @contributor  GHAFEL_com (Initial Idea & Base Engine)
// @homepageURL  https://aqilistudio.ir/
// @supportURL   https://t.me/RealMahdi_a
// @match        https://digikala.com/*
// @match        https://www.digikala.com/*
// @match        https://torob.com/*
// @match        https://www.torob.com/*
// @match        https://emalls.ir/*
// @match        https://www.emalls.ir/*
// @match        https://technolife.com/*
// @match        https://www.technolife.com/*
// @match        https://basalam.com/*
// @match        https://www.basalam.com/*
// @match        https://banimode.com/*
// @match        https://www.banimode.com/*
// @match        https://okala.com/*
// @match        https://www.okala.com/*
// @match        https://mobile140.com/*
// @match        https://www.mobile140.com/*
// @match        https://digistyle.com/*
// @match        https://www.digistyle.com/*
// @match        https://snappshop.ir/*
// @match        https://www.snappshop.ir/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @connect      api.torob.com
// @connect      torob.com
// @connect      api.digikala.com
// @connect      www.digikala.com
// @connect      services.basalam.com
// @connect      emalls.ir
// @noframes
// @run-at       document-idle
// ==/UserScript==
/* تخفیف‌سنج 15.4.6 — Initial Idea & Base Engine: GHAFEL_com (https://t.me/GHAFEL_com) · Creator & Development: RealMahdi_a (https://t.me/RealMahdi_a) · Website: https://aqilistudio.ir/
   Built from readable modules in /src. The 8.7 engine logic is preserved in src/06-extract.js (extraction),
   src/07-match.js (baseline rule) and src/08-sources.js (Torob flow). */
(function () {
'use strict';

// ---- 01-util.js ----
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


// ---- 02-log.js ----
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


// ---- 03-store.js ----
/* ===== Store: persistent data (GM storage with localStorage fallback), single JSON document ===== */
const Store = (() => {
  const KEY = 'ghafel13:db';
  const DEFAULT = () => ({
    v: 2,
    settings: {
      theme: 'system', productPageOnly: true,
      sources: { torob: true, basalam: true, emalls: true },
      okalaLat: '', okalaLon: '',
      alerts: { enabled: true, intervalMin: 60 },
      pos: null, open: false, tab: 'compare', table: false, wide: false, size: null, snap: true
    },
    products: {}, // key -> product record, see Store.touchProduct
    cart: { items: [], shipping: {} }
  });
  const hasGM = () => typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  let db = null;

  function rawGet() {
    try { if (hasGM()) return GM_getValue(KEY, null); } catch (e) { Log.warn('store', 'GM_getValue failed: ' + e.message); }
    try { return localStorage.getItem(KEY); } catch { return null; }
  }
  function rawSet(s) {
    try { if (hasGM()) { GM_setValue(KEY, s); return; } } catch (e) { Log.warn('store', 'GM_setValue failed: ' + e.message); }
    try { localStorage.setItem(KEY, s); } catch (e) { Log.error('store', 'save failed: ' + e.message); }
  }
  function merge(base, src) {
    for (const k of Object.keys(src || {})) {
      if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) merge(base[k], src[k]);
      else base[k] = src[k];
    }
    return base;
  }
  function load() {
    const base = DEFAULT();
    try {
      const s = rawGet();
      if (s) {
        const stored=typeof s === 'string' ? JSON.parse(s) : s;
        db=merge(base,stored);
        // 15.4.0 persisted these future sources as disabled. Promote them on
        // upgrade once; later user choices remain untouched at schema v2+.
        if(Number(stored?.v||1)<2) { db.settings.sources.basalam=true; db.settings.sources.emalls=true; db.v=2; rawSet(JSON.stringify(db)); }
      } else db = base;
    }
    catch (e) { Log.error('store', 'corrupt db, starting fresh: ' + e.message); db = base; }
    return db;
  }
  const get = () => db || load();
  const save = () => rawSet(JSON.stringify(get()));

  function touchProduct(key, init) {
    const d = get();
    const p = d.products[key] ||= { key, host: '', pid: '', title: '', url: '', variantTitle: '', local: [], note: '', watch: false, target: null, lastPrice: null, lastTs: 0, notifiedAt: 0, lastSource: '' };
    if (init) Object.assign(p, init);
    return p;
  }
  // Local (extension-recorded) history. Never mixed with store-provided history.
  const MAX_LOCAL = 1500, MIN_GAP = 6 * 3600e3;
  function recordLocal(p, price, source, ts = Date.now(), variantId = '') {
    if (!(price > 0)) return false;
    const last = p.local[p.local.length - 1];
    p.lastPrice = price; p.lastTs = ts; p.lastSource = source;
    if (last && last.p === price && String(last.variantId || '') === String(variantId || '') && ts - last.t < MIN_GAP) return false;
    p.local.push({ t: ts, p: price, src: source, variantId: String(variantId || '') });
    if (p.local.length > MAX_LOCAL) p.local.splice(0, p.local.length - MAX_LOCAL);
    return true;
  }
  function reset() { db = DEFAULT(); save(); }
  return { load, get, save, touchProduct, recordLocal, reset, DEFAULT, KEY };
})();


// ---- 04-net.js ----
/* ===== Net: the ONLY place that does network I/O (via GM_xmlhttpRequest), with an allow-list ===== */
const Net = (() => {
  const ALLOWED = ['api.torob.com', 'torob.com', 'api.digikala.com', 'www.digikala.com', 'services.basalam.com', 'emalls.ir'];
  const allowed = url => { try { const u = new URL(url); return u.protocol === 'https:' && ALLOWED.includes(u.hostname); } catch { return false; } };
  const cache=new Map(), inflight=new Map();

  function gmRequest(url, { accept = 'application/json', referer, headers = {}, timeout = 15000, anonymous = true, method = 'GET', data } = {}) {
    return new Promise((resolve, reject) => {
      if (!allowed(url)) return reject(new Error('دامنهٔ مجاز نیست: ' + (() => { try { return new URL(url).hostname; } catch { return url; } })()));
      const gm = typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : (typeof GM !== 'undefined' && GM.xmlHttpRequest);
      if (!gm) return reject(new Error('GM_xmlhttpRequest در دسترس نیست (مجوز @grant را بررسی کنید)'));
      const t0 = Date.now();
      gm({
        method, url, timeout, anonymous, ...(data != null ? { data: typeof data === 'string' ? data : JSON.stringify(data) } : {}),
        headers: { Accept: accept, 'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8', ...(referer ? { Referer: referer } : {}), ...headers },
        onload: r => {
          const ms = Date.now() - t0, u = new URL(url);
          Log.info('net', `${r.status} ${u.hostname}${u.pathname} (${ms}ms)`);
          if (r.status === 200) resolve(r.responseText || '');
          else {
            const e = new Error('HTTP ' + r.status); e.status = r.status;
            const m = /retry-after:\s*([^\r\n]+)/i.exec(r.responseHeaders || ''); if (m) { const n=Number(m[1].trim()); e.retryAfterMs = Number.isFinite(n) ? Math.min(600000,Math.max(1000,n*1000)) : (Date.parse(m[1]) ? Math.max(1000,Date.parse(m[1])-Date.now()) : undefined); }
            reject(e);
          }
        },
        onerror: e => { const d = e ? JSON.stringify({ error: e.error, status: e.status, finalUrl: e.finalUrl }) : ''; Log.warn('net', 'onerror ' + new URL(url).hostname + ' ' + d); reject(new Error('خطای شبکه' + (e && e.error ? ` (${e.error})` : ' (GM_xmlhttpRequest بدون جزئیات؛ مجوز @connect یا کوکی/VPN را بررسی کنید)'))); },
        ontimeout: () => reject(new Error('timeout'))
      });
    });
  }
  // Page-context fetch: only useful when the page itself is on the target's site (CORS allows www.digikala.com -> api.digikala.com).
  async function pageFetch(url, { accept = 'application/json', timeout = 15000 } = {}) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null; const tm = ctl && setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(url, { credentials: 'omit', headers: { Accept: accept }, signal: ctl && ctl.signal });
      if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      return await r.text();
    } finally { if (tm) clearTimeout(tm); }
  }
  async function requestRaw(url, opts = {}) {
    if (!allowed(url)) throw new Error('دامنهٔ مجاز نیست');
    try { return await gmRequest(url, opts); }
    catch (e) {
      if (!opts.pageFetchFallback || e.status) throw e;
      Log.warn('net', 'GM ناموفق بود، تلاش با fetch صفحه: ' + e.message);
      try { const t = await pageFetch(url, opts); Log.info('net', 'fetch صفحه موفق بود'); return t; }
      catch (e2) { throw new Error(e.message + ' | fetch صفحه: ' + e2.message); }
    }
  }
  async function request(url, opts = {}) {
    const key=(opts.method||'GET')==='GET'?url:''; const now=Date.now();
    if(key&&cache.get(key)?.until>now)return cache.get(key).text;
    if(key&&inflight.has(key))return inflight.get(key);
    const p=requestRaw(url,opts).then(text=>{if(key)cache.set(key,{text,until:Date.now()+45000});return text;});
    if(key)inflight.set(key,p);
    try{return await p;}finally{if(key)inflight.delete(key);}
  }
  async function json(url, opts) {
    const txt = await request(url, opts);
    return parseJsonResponse(txt);
  }
  function parseJsonResponse(input) {
    let txt=String(input??'').replace(/^\uFEFF/,'').trim();
    if(!txt)throw new Error('پاسخ خالی است؛ منبع ممکن است درخواست را نپذیرفته باشد');
    // A few public web endpoints prepend an anti-XSSI guard or wrap JSON in JSONP.
    txt=txt.replace(/^\)\]\}',?\s*/,'');
    try{return JSON.parse(txt);}catch{}
    const jsonp=/^[\w.$]+\s*\(([\s\S]*)\)\s*;?$/.exec(txt);
    if(jsonp){try{return JSON.parse(jsonp[1]);}catch{}}
    if(/^<!doctype\s+html|^<html\b/i.test(txt))throw new Error('پاسخ HTML به‌جای JSON دریافت شد؛ احتمالاً صفحهٔ ضدربات/خطای سایت است');
    if(/^\s*</.test(txt))throw new Error('پاسخ متنی/HTML به‌جای JSON دریافت شد؛ ساختار endpoint تغییر کرده یا دسترسی محدود شده است');
    throw new Error('پاسخ JSON معتبر نیست (محتوای پاسخ برای حفظ حریم خصوصی ثبت نمی‌شود)');
  }
  return { request, json, parseJsonResponse, allowed, ALLOWED };
})();


// ---- 05-model.js ----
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


// ---- 06-extract.js ----
/* ===== Extract: product name + current price. Faithful port of the verified 8.7 engine (deobfuscated). ===== */
const Extract = (() => {
  const KNOWN = {
    'digikala.com': ['دیجی‌کالا', 'دیجیکالا', 'دیجی کالا'], 'torob.com': ['ترب'], 'emalls.ir': ['ای‌مالز', 'ایمالز', 'امالز'],
    'technolife.com': ['تکنولایف', 'تکنو لایف'], 'basalam.com': ['باسلام'], 'banimode.com': ['بانی‌مد', 'بانی مد'],
    'okala.com': ['اکالا'], 'mobile140.com': ['موبایل ۱۴۰', 'موبایل140'], 'digistyle.com': ['دیجی‌استایل', 'دیجی استایل']
  };
  const BRAND_KEYS = Object.keys(KNOWN).flatMap(k => [U.compact(k.split('.')[0]), ...KNOWN[k].map(U.compact)]).filter(k => k.length >= 4);
  const isStoreName = s => { const c = U.compact(s); return !!c && BRAND_KEYS.some(b => c === b || c.includes(b)); };
  const matchKnownSite = d => {
    const c = U.compact(d); if (!c) return null;
    for (const k of Object.keys(KNOWN)) {
      for (const a of [U.compact(k.split('.')[0]), ...KNOWN[k].map(U.compact)]) {
        if (!a) continue; if (c === a) return k; if (a.length >= 5 && c.includes(a)) return k;
      }
    }
    return null;
  };
  const hasUnit = s => { const t = U.digits(s); return /\d/.test(t) && /گرم|کیلو|میلی|لیتر|عدد|بسته|سانتی|متر|سی.?سی|\b(ml|kg|g|l|gr|cm|mm)\b/i.test(t); };
  const NAME_JUNK = [/^\s*قیمت\s*و\s*خرید\s+/, /^\s*خرید\s+/, /\s*(با|در)\s*قیمت\s*(روز|مناسب|ارزان|عمده)?.*$/, /\s*خرید\s*(آنلاین|اینترنتی|قسطی|اقساطی).*$/, /\s*(ارسال\s*رایگان|تخفیف|گارانتی|اصل|اورجینال).*$/];
  function cleanTitle(raw) {
    const parts = String(raw || '').split(/\s*[|—–]\s*|\s+-\s+/).map(s => s.trim()).filter(Boolean);
    let t = parts.filter((p, i) => i === 0 || (!isStoreName(p) && hasUnit(p))).join(' - ').replace(/\d[\d٬,،\s]*\s*(تومان|تومن|ت)\b.*$/u, '').replace(/\s+/g, ' ').trim();
    for (const r of NAME_JUNK) t = t.replace(r, '').trim();
    return t.slice(0, 120);
  }
  // Product headings often append dimensions, weight, package contents and marketing copy.
  // Keep the first descriptive clause for search/display, but preserve model codes even if
  // the seller placed them after a comma.
  function coreTitle(raw) {
    const full = cleanTitle(raw);
    if (!full) return '';
    const first = full.split(/[,،؛;|—–]/)[0].trim();
    let core = first.length >= 3 ? first : full;
    try {
      for (const code of Match.modelCodes(full)) {
        if (!U.compact(core).includes(U.compact(code))) core += ' ' + code;
      }
    } catch {}
    return core.replace(/\s+/g, ' ').trim().slice(0, 120);
  }
  function titleFromUrl() {
    try {
      const last = decodeURIComponent(location.pathname).split('/').filter(Boolean).pop() || '';
      const t = last.replace(/^\d+[-_]?/, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
      return /[آ-ی]/.test(t) && t.split(' ').length >= 3 ? t : '';
    } catch { return ''; }
  }

  // ---- strike-through detection ----
  const STRIKE_CLASS = /line-through|strikethrough|(^|[\s_:-])(old|del|strike|discount)(?=$|[\s_:-])/i;
  const isStruck = el => {
    if (STRIKE_CLASS.test(el.className && el.className.toString ? el.className.toString() : '')) return true;
    try { if ((getComputedStyle(el).textDecorationLine || '').includes('line-through')) return true; } catch {}
    return !!el.closest('del, s, strike');
  };
  const struckNumbers = root => { const s = new Set(); root.querySelectorAll('*').forEach(e => { if (isStruck(e)) U.numbersIn(e.textContent).forEach(v => s.add(v)); }); return s; };
  const visibleOnPage = n => { const t = U.digits(document.body.innerText || '').replace(/(\d)[,٬،](?=\d)/g, '$1'); return new RegExp('(?<!\\d)' + n + '(?!\\d)').test(t); };

  // ---- JSON-LD ----
  function jsonLd(root) {
    let found = null;
    root.querySelectorAll('script[type="application/ld+json"]').forEach(sc => {
      if (found) return; let data; try { data = JSON.parse(sc.textContent); } catch { return; }
      (function walk(o) {
        if (!o || typeof o !== 'object' || found) return;
        if (Array.isArray(o)) { o.forEach(walk); return; }
        const ty = o['@type'];
        if (ty === 'Product' || (Array.isArray(ty) && ty.includes('Product'))) {
          let raw = 0, cur = '';
          for (const of of [].concat(o.offers || [])) {
            const x = of && of.offers ? [].concat(of.offers)[0] : of;
            const v = Number(String(x?.price ?? x?.lowPrice ?? '').replace(/[^\d.]/g, ''));
            if (v > 0) { raw = v; cur = String(x.priceCurrency || '').toUpperCase(); break; }
          }
          found = { name: o.name || '', raw: raw || null, cur }; return;
        }
        Object.values(o).forEach(walk);
      })(data);
    });
    return found;
  }
  function reconcileJsonLd(ld, visible) {
    if (!ld || !ld.raw) return null;
    const asToman = ld.cur === 'IRR' ? Math.round(ld.raw / 10) : Math.round(ld.raw), asRaw = Math.round(ld.raw), asDiv = Math.round(ld.raw / 10);
    if (!visible) {
      if (!visibleOnPage(asToman)) {
        if (visibleOnPage(asRaw)) return { price: asRaw, note: ' (واحد JSON-LD اصلاح شد)' };
        if (visibleOnPage(asDiv)) return { price: asDiv, note: ' (واحد JSON-LD اصلاح شد)' };
      }
      return { price: asToman, note: '' };
    }
    const near = v => Math.abs(v - visible) / visible < 0.02;
    if (near(asToman)) return { price: asToman, note: '' };
    if (near(asRaw)) return { price: asRaw, note: ' (واحد JSON-LD اصلاح شد)' };
    if (near(asDiv)) return { price: asDiv, note: ' (واحد JSON-LD اصلاح شد)' };
    return null;
  }

  // ---- DOM price heuristics (same order & thresholds as 8.7) ----
  const SELLER_BLOCK = "[data-testid*='seller'], [class*='seller'], [class*='related'], [class*='similar']";
  function buyBarPrice() {
    const btns = [...document.querySelectorAll('button, a, div, span')].filter(e => {
      if (e.children.length > 4) return false; const t = (e.innerText || '').trim(); return t.length > 0 && t.length < 30 && /افزودن به سبد/.test(t);
    });
    for (const b of btns) {
      let p = b.parentElement;
      for (let i = 0; i < 6 && p; i++, p = p.parentElement) {
        const txt = p.innerText || ''; if (txt.length > 500) break;
        const struck = struckNumbers(p), cand = U.numbersIn(txt).filter(v => v >= 10000 && !struck.has(v));
        if (cand.length) return Math.min(...cand);
      }
    }
    return null;
  }
  // The struck-through "old price" inside the buy box (claimed pre-discount price)
  function claimedOldPrice(current) {
    const btns = [...document.querySelectorAll('button, a, div, span')].filter(e => e.children.length <= 4 && /افزودن به سبد/.test((e.innerText || '').trim()) && (e.innerText || '').trim().length < 30);
    for (const b of btns) {
      let p = b.parentElement;
      for (let i = 0; i < 6 && p; i++, p = p.parentElement) {
        const txt = p.innerText || ''; if (txt.length > 500) break;
        const s = [...struckNumbers(p)].filter(v => v >= 10000 && (!current || v > current));
        if (s.length) return Math.max(...s);
      }
    }
    return null;
  }
  function testIdPrice() {
    for (const el of document.querySelectorAll('[data-testid="price-final"], [data-testid="price-current"], [data-testid="price"]')) {
      if (el.closest("[data-testid*='seller'], [class*='seller']")) continue;
      const a = U.pricesWithCurrency((el.innerText || el.textContent || '') + ' تومان'); if (a.length) return Math.min(...a);
      const n = Number(U.digits(el.textContent).replace(/\D/g, '')); if (n >= 10000) return n;
    }
    return null;
  }
  function classPrice() {
    const els = [...document.querySelectorAll("[class*='price'], [data-testid*='price'], [id*='price']")].filter(e => {
      if (e.closest(SELLER_BLOCK) || isStruck(e)) return false;
      return /^\d{1,3}(?:[,٬،]\d{3})+$|^\d{5,}$/.test(U.digits(e.textContent).replace(/\s|تومان|ت$/g, '').trim());
    });
    const arr = els.map(e => ({ top: e.getBoundingClientRect().top + window.scrollY, value: Number(U.digits(e.textContent).replace(/\D/g, '')) })).filter(x => x.value >= 10000);
    arr.sort((a, b) => a.top - b.top); return arr.length ? arr[0].value : null;
  }
  function unstruckPrice() {
    const els = [...document.querySelectorAll('p, span, div, strong, b')].filter(e => {
      if (e.children.length !== 0) return false; const t = U.digits(e.textContent).trim();
      if (!/^\d{1,3}(?:[,٬]\d{3})+$/.test(t) || isStruck(e) || e.closest(SELLER_BLOCK)) return false;
      const n = Number(t.replace(/\D/g, '')); return n >= 100000 && n <= 100000000;
    });
    const arr = els.map(e => ({ value: Number(U.digits(e.textContent).replace(/\D/g, '')), score: /font-semibold|font-bold|text-h4|text-xl|text-primary/.test(e.className.toString()) ? 2 : 0 }));
    arr.sort((a, b) => b.score - a.score); return arr.length ? arr[0].value : null;
  }
  function nearBuyButton() {
    const els = [...document.querySelectorAll('button, a, div')].filter(e => { const t = (e.innerText || '').trim(); return t.length > 0 && t.length < 40 && /افزودن به سبد|خرید/.test(t); });
    for (const b of els) {
      let p = b;
      for (let i = 0; i < 8 && p; i++) {
        const t = p.innerText || '';
        if (t.length < 400) { const a = U.pricesWithCurrency(t.split('\n').filter(l => !/ارزان|گران|تخفیف|پیشنهاد|قسط|ماه|سود|بخرید|اعتبار/.test(l)).join('\n')); if (a.length) return Math.min(...a); }
        p = p.parentElement;
      }
    }
    return null;
  }

  function selectedColor() {
    const m = U.digits(document.body.innerText || '').match(/رنگ\s*[:：]\s*([^\n\r]{1,30})/); return m ? m[1].trim() : '';
  }
  function digikalaIds() {
    const m = location.pathname.match(/dkp-(\d+)/i); const v = new URLSearchParams(location.search).get('variant_id');
    return m ? { pid: m[1], variantId: v || '' } : null;
  }

  // Main entry: returns Model.product-compatible plain data.
  function product(root = document) {
    const ld = jsonLd(root) || {};
    const meta = sel => root.querySelector(sel)?.getAttribute('content') || '';
    const h1 = root.querySelector('h1')?.textContent?.trim() || '';
    const cands = [h1, ld.name, meta('meta[property="og:title"]'), root.title, titleFromUrl()].map(cleanTitle).filter(c => c && !isStoreName(c) && !/^فروشگاه\s*اینترنتی/.test(c));
    let name = cands[0] || '';
    if (U.tokens(name).length < 3) { const alt = cands.find(c => U.tokens(c).length >= 3); if (alt) name = alt; }
    const nn = U.normalize(name);
    for (const c of cands) { const cn = U.normalize(c); if (nn && cn.length > nn.length && cn.includes(nn) && c.length <= 120) { name = c; break; } }

    let price = null, src = '';
    const visible = buyBarPrice(), rec = reconcileJsonLd(ld, visible);
    if (rec) { price = rec.price; src = 'JSON-LD' + rec.note; }
    if (!price && visible) { price = visible; src = 'نوار خرید'; }
    if (!price) { const v = Number(meta('meta[property="product:price:amount"]').replace(/[^\d]/g, '')); if (v > 0) { price = v; src = 'متای صفحه'; } }
    if (!price) { const v = testIdPrice(); if (v) { price = v; src = 'data-testid'; } }
    if (!price) { const v = classPrice(); if (v) { price = v; src = 'کلاس قیمت'; } }
    if (!price) { const v = unstruckPrice(); if (v) { price = v; src = 'قیمت بدون خط‌خوردگی'; } }
    if (!price) { const v = nearBuyButton(); if (v) { price = v; src = 'نزدیک دکمهٔ خرید'; } }
    const dk = digikalaIds();
    const out = { title: name, price, priceSource: src, oldPrice: price ? claimedOldPrice(price) : null, nameCandidates: cands, color: selectedColor(),
      host: location.hostname.replace(/^www\./, ''), url: location.href, id: dk ? dk.pid : '', variantId: dk ? dk.variantId : '' };
    Log.info('extract', `name="${name}" price=${price || '—'} src=${src || '—'} old=${out.oldPrice || '—'}`);
    return out;
  }
  function looksLikeProductPage() {
    if (/dkp-\d+/i.test(location.pathname)) return true;
    if (document.querySelector('meta[property="og:type"][content*="product"]')) return true;
    if (jsonLd(document)) return true;
    return !!([...document.querySelectorAll('button')].some(b => /افزودن به سبد/.test(b.textContent || '')) && document.querySelector('h1'));
  }
  return { KNOWN, isStoreName, matchKnownSite, cleanTitle, coreTitle, jsonLd, reconcileJsonLd, product, looksLikeProductPage, digikalaIds, selectedColor, buyBarPrice, claimedOldPrice };
})();


// ---- 07-match.js ----
/* ===== Match: product matching with confidence. `baseline` is the exact 8.7 rule; `evaluate` adds model/spec checks. ===== */
const Match = (() => {
  // 8.7 rule (kept byte-for-byte in behaviour, verified by differential test).
  function baseline(src, cand) {
    const st = U.tokens(src); if (!st.length) return false;
    const cn = U.normalize(cand), set = new Set(cn.split(' ')), cc = cn.replace(/\s+/g, '');
    const hit = st.filter(t => set.has(t) || (t.length >= 4 && cc.includes(t))).length;
    if (hit / st.length < 0.5) return false;
    return st.filter(t => /\d/.test(t) && /[a-z]/.test(t)).every(t => cc.includes(t));
  }
  // Model codes: Latin letters + digits ("YRB/22" -> yrb22, "A07" -> a07, "64GB" -> 64gb).
  function modelCodes(raw) {
    const t = U.digits(raw).replace(/[ـ]/g, '');
    const out = new Set(), compoundSpans = [];
    // Keep hyphenated/slashed model identifiers intact (VR2010V-IBL ->
    // vr2010vibl). Splitting these into a short prefix made a fully named
    // variant look like a low-coverage/partial match.
    const compound = /[A-Za-z]+[A-Za-z0-9]*\d+[A-Za-z0-9]*[\/\-_.][A-Za-z]{2,}/g; let cm;
    while ((cm = compound.exec(t))) {
      const code=cm[0].toLowerCase().replace(/[^a-z0-9]/g,'');
      if(code.length>=5&&/[a-z]/.test(code)&&/\d/.test(code)){out.add(code);compoundSpans.push([cm.index,cm.index+cm[0].length]);}
    }
    const re = /[A-Za-z]+[A-Za-z0-9]*?[\s\/\-_.]?\d+[A-Za-z0-9]*|\d+[\s]?[A-Za-z]+[A-Za-z0-9]*/g; let m;
    while ((m = re.exec(t))) {
      if(compoundSpans.some(([a,b])=>m.index<b&&m.index+m[0].length>a))continue;
      const c = m[0].toLowerCase().replace(/[^a-z0-9]/g, ''); if (c.length >= 3 && /[a-z]/.test(c) && /\d/.test(c)) out.add(c);
    }
    return [...out];
  }
  function hasModelCode(raw, code) {
    const tokens=U.normalize(raw).split(' ').filter(Boolean).map(x=>x.replace(/[^a-z0-9]/g,''));
    if(tokens.includes(String(code).toLowerCase()))return true;
    for(let i=0;i<tokens.length-1;i++)if(tokens[i]+tokens[i+1]===String(code).toLowerCase())return true;
    return false;
  }
  const UNITS = [['gb', /گیگابایت|گیگ|gb/], ['tb', /ترابایت|tb/], ['ml', /میلی ?لیتر|ml/], ['l', /لیتر/], ['kg', /کیلوگرم|کیلو|kg/], ['g', /گرم|gr|(?<![a-z])g(?![a-z])/], ['mah', /mah|میلی ?آمپر/], ['w', /وات|(?<![a-z])w(?![a-z])/], ['inch', /اینچ|inch/], ['cm', /سانتی ?متر|cm/], ['mm', /میلی ?متر|mm/], ['count', /عدد|تایی|تکه|عددی|pack|set|pcs|عدد(?:ی)?/]];
  function specs(raw) {
    const t = U.normalize(raw).replace(/(\d)\s+(?=[a-zآ-ی])/g, '$1'), out = {};
    for (const [u, re] of UNITS) {
      const rx = new RegExp('(\\d+)(?:' + re.source + ')', 'g'); let m;
      while ((m = rx.exec(t))) (out[u] ||= new Set()).add(Number(m[1]));
    }
    return out;
  }
  function evaluate(src, cand) {
    const reasons = [], flags = [];
    const base = baseline(src, cand);
    const st = U.tokens(src), cn = U.normalize(cand), set = new Set(cn.split(' ')), cc = cn.replace(/\s+/g, '');
    const cov = st.length ? st.filter(t => set.has(t) || (t.length >= 4 && cc.includes(t))).length / st.length : 0;
    if (!base) return { ok: false, score: cov * 0.4, level: 'low', reasons: ['عدم تطبیق پایه (نام/توکن‌ها)'], flags: ['base-mismatch'] };

    const codes = modelCodes(src), found = codes.filter(c => hasModelCode(cand,c));
    let model = codes.length ? found.length / codes.length : null;
    if (codes.length && found.length === 0) return { ok: false, score: cov * 0.3, level: 'low', reasons: ['کد مدل مبدا (' + codes.join('، ') + ') در نتیجه نیست'], flags: ['model-mismatch'] };
    if (codes.length && found.length < codes.length) { flags.push('partial-model'); reasons.push('بخشی از کد مدل/ظرفیت تأیید نشد'); }
    // Spec units must agree when both sides state them. Extra values on a
    // marketplace title often mean that one listing covers several variants
    // (for example 64/128 GB and 4/6 GB). Keep it visible as a possible match,
    // but never merge it into the exact list.
    const a = specs(src), b = specs(cand);
    for (const u of Object.keys(a)) if (b[u] && ![...a[u]].some(v => b[u].has(v))) return { ok: false, score: cov * 0.3, level: 'low', reasons: ['مشخصه ' + u + ' متفاوت است'], flags: ['spec-mismatch'] };
    const ambiguousSpecs = Object.keys(b).some(u => {
      if (!a[u]) return true; // source did not establish this important attribute
      return [...b[u]].some(v => !a[u].has(v));
    });
    if (ambiguousSpecs) { flags.push('ambiguous-spec'); reasons.push('عنوان نتیجه مشخصهٔ اضافی/چندواریانتی دارد؛ تطبیق دقیق تأیید نشد'); }
    const statusOf = s => { const w=U.tokens(s); return w.some(x=>['کارکرده','دست','استوک','stock','used','refurbished'].includes(x)) ? 'used' : w.some(x=>['نو','آکبند','پلمپ','new'].includes(x)) ? 'new' : ''; };
    const srcStatus=statusOf(src), candStatus=statusOf(cand);
    if(srcStatus&&candStatus&&srcStatus!==candStatus) return {ok:false,score:cov*.3,level:'low',reasons:['وضعیت نو/کارکرده متفاوت است'],flags:['condition-mismatch']};
    const activationOf=s=>{const w=U.tokens(s),inactive=w.includes('غیرفعال')||w.includes('inactive')||(w.includes('not')&&w.includes('active'))||(w.includes('not')&&w.includes('activated'));return inactive?'inactive':(w.includes('فعال')||w.includes('active')||w.includes('activated'))?'active':'';};
    const srcActivation=activationOf(src),candActivation=activationOf(cand);
    if(srcActivation&&candActivation&&srcActivation!==candActivation)return {ok:false,score:cov*.3,level:'low',reasons:['وضعیت فعال‌سازی متفاوت است'],flags:['condition-mismatch']};
    // Without a model/capacity code (common for groceries, clothing, cosmetics), word-overlap alone is a weak
    // signal — "same category, different brand" can still clear the 50% baseline. Real data (different brands of
    // sunflower seeds scoring 0.56) showed this matters, so no-code matches need a much higher bar to be accepted.
    if (!codes.length) {
      flags.push('no-model-code');
      if (cov < 0.75) return { ok: false, score: cov * 0.4, level: 'low', reasons: ['بدون کد مدل/ظرفیت، پوشش کلمات نام کافی نیست (' + Math.round(cov * 100) + '٪ < ۷۵٪) — احتمال برند یا محصول متفاوت'], flags: ['no-model-code', 'low-coverage'] };
      reasons.push('کد مدل لاتین برای تأیید وجود ندارد؛ فقط بر اساس پوشش کلمات نام (' + Math.round(cov * 100) + '٪) پذیرفته شد');
    }
    let score = codes.length ? 0.35 * cov + 0.65 * model : Math.min(0.85, cov);
    if (ambiguousSpecs) score = Math.min(score, 0.84);
    // A long, exact compound identifier (e.g. VR2010V-IBL) can identify the
    // variant even when a marketplace omits a non-conflicting detail such as
    // chuck size. Keep the usual coverage gate for short/simple codes.
    const exactCompound = codes.some(c=>c.length>=8&&found.includes(c));
    if (codes.length && cov < 0.75 && !exactCompound) { flags.push('low-coverage'); reasons.push('پوشش کلمات نام ' + Math.round(cov * 100) + '٪'); }
    const level = score >= 0.85 ? 'high' : score >= 0.65 ? 'medium' : 'low';
    if (level === 'low') flags.push('suspicious');
    return { ok: true, score: +score.toFixed(2), level, reasons, flags };
  }
  const exact = ev => !!(ev && ev.ok && ev.level === 'high' && !(ev.flags||[]).some(f=>['partial-model','no-model-code','low-coverage','suspicious','ambiguous-spec'].includes(f)));
  return { baseline, modelCodes, hasModelCode, specs, evaluate, exact };
})();


// ---- 08-sources.js ----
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


// ---- 09-analysis.js ----
/* ===== Analysis: history statistics, price inspector, buying advisor. Uses ONLY real data. ===== */
const Analysis = (() => {
  const valid = pts => (Array.isArray(pts) ? pts : [])
    .filter(p => p && p.marketable && Number.isFinite(p.t) && Number.isFinite(p.price) && p.price > 0)
    .sort((a, b) => a.t - b.t);
  const lastN = (pts, days, end) => pts.filter(p => p.t > end - days * U.DAY);
  function stats(pts) {
    const s = valid(pts); if (!s.length) return null;
    const prices = s.map(p => p.price), first = s[0], last = s[s.length - 1];
    const span = Math.round((last.t - first.t) / U.DAY) + 1;
    const minP = s.reduce((a, b) => (b.price < a.price ? b : a)), maxP = s.reduce((a, b) => (b.price > a.price ? b : a));
    // Lowest price that held on two consecutive recorded days (ignores 1-day dips).
    let held = null; for (let i = 1; i < s.length; i++) { const m = Math.max(s[i - 1].price, s[i].price); if (held == null || m < held) held = m; }
    const sellers = new Set(s.map(p => p.seller).filter(Boolean));
    return { count: s.length, span, from: first.t, to: last.t, min: minP.price, minT: minP.t, max: maxP.price, maxT: maxP.t, median: U.median(prices), first: first.price, last: last.price, heldLow: held, sellers: sellers.size, missingDays: Math.max(0, span - s.length) };
  }
  const confidenceOf = st => !st ? 'none' : (st.span >= 60 && st.count >= 45) ? 'high' : (st.span >= 21 && st.count >= 15) ? 'medium' : 'low';

  // A current market snapshot needs no monthly chart. It compares only exact,
  // available offers already returned for this product and never calls that a
  // historical discount. Keep one price per seller so source duplicates do not
  // distort the median.
  function inspectMarket(currentPrice, offers = [], { excludeSeller = '' } = {}) {
    const sellers = new Map();
    const clean = s => U.normalize(String(s || '')).replace(/^(فروشگاه|فروشنده|غرفه)\s*/,'').replace(/^اسباب\s*بازی\s*/,'').replace(/[\s\u200c\-_.،,]+/g,'');
    for (const o of offers || []) {
      if (!o || o.availability === false || !(Number(o.price) > 0) || o.matchLevel !== 'high') continue;
      if ((o.flags || []).some(f => ['partial-model','no-model-code','low-coverage','ambiguous-spec','variant-unconfirmed','suspicious','model-mismatch','spec-mismatch','condition-mismatch'].includes(f))) continue;
      const seller = clean(o.seller || o.sellerKey); if (!seller || (excludeSeller && seller === clean(excludeSeller))) continue;
      const old = sellers.get(seller); if (!old || Number(o.price) < old.price) sellers.set(seller,{sellerName:o.seller||o.sellerKey,price:Number(o.price),sources:[...(o.sources||[o.sourceId||''])]});
      else { const v=sellers.get(seller); v.sources=[...new Set([...v.sources,...(o.sources||[o.sourceId||''])])]; }
    }
    const rows=[...sellers.values()].sort((a,b)=>a.price-b.price), prices=rows.map(x=>x.price), current=Number(currentPrice)>0?Number(currentPrice):null;
    const snapshot={mode:'current-results',count:rows.length,current,min:prices.length?prices[0]:null,median:prices.length?U.median(prices):null,max:prices.length?prices[prices.length-1]:null,rows};
    if (!rows.length) { snapshot.verdict='insufficient'; snapshot.note='هنوز پیشنهاد دقیق و موجودی از مقایسهٔ فعلی نداریم.'; }
    else if (!current) { snapshot.verdict='insufficient'; snapshot.note='قیمت همین صفحه مشخص نیست؛ پیشنهادهای دقیق فعلی برای مقایسه آماده‌اند.'; }
    else if (rows.length < 2) { snapshot.verdict='insufficient'; snapshot.note='فقط یک فروشندهٔ مستقل با تطبیق دقیق پیدا شد؛ برای رتبه‌بندی بازار داده کافی نیست.'; }
    else { snapshot.verdict=current<snapshot.median?'below-median':current>snapshot.median?'above-median':'at-median'; snapshot.vsMedianPct=(current-snapshot.median)/snapshot.median*100; snapshot.note='این رتبه‌بندی فقط قیمت‌های همین جست‌وجو را مقایسه می‌کند و سابقه یا واقعی‌بودن تخفیف را اثبات نمی‌کند.'; }
    return snapshot;
  }

  // Campaign price inspector. It reports changes in recorded prices, not proof of a seller's intent.
  // Verdicts: 'confirmed' | 'rise-signal' | 'insufficient'.
  function inspect(pts, ctx = {}) {
    const s = valid(pts), st = stats(s), res = { verdict: 'insufficient', confidence: confidenceOf(st), reasons: [], signals: [], numbers: {}, stats: st };
    if (!st) { res.reasons.push('هیچ نقطهٔ تاریخی معتبر (قابل‌فروش) وجود ندارد.'); return res; }
    const now = Number.isFinite(ctx.now) ? ctx.now : Date.now();
    const ageMs = Math.max(0, now - st.to);
    const ageDays = Math.floor(ageMs / U.DAY);
    res.numbers = { latest: st.to, ageDays, current: Number.isFinite(ctx.currentPrice) && ctx.currentPrice > 0 ? ctx.currentPrice : st.last };

    // Do not compare today's page price with an old chart: that can make a routine
    // price change look like a current campaign discount.
    const variantCount = Number(ctx.variantCount) || 0;
    if (variantCount > 1 && !ctx.variantVerified) {
      res.detail = 'variant-ambiguous'; res.confidence = 'low';
      res.reasons.push('رنگ/واریانت تاریخچه با اطمینان به محصول صفحه وصل نشده است. در تب تاریخچه واریانت درست را انتخاب و دوباره بررسی کنید.');
      return res;
    }
    const maxAgeDays = Number.isFinite(ctx.maxAgeDays) ? ctx.maxAgeDays : 7;
    if (ageMs > maxAgeDays * U.DAY) {
      res.detail = 'stale'; res.confidence = 'low';
      res.reasons.push(`آخرین قیمت قابل‌فروش حدود ${U.toFa(Math.ceil(ageMs / U.DAY))} روز پیش ثبت شده؛ برای مقایسه با قیمت فعلی، تاریخچهٔ تازه‌تری لازم است.`);
      return res;
    }
    if (st.count < 10 || st.span < 21) { res.reasons.push(`داده برای نتیجه‌گیری کافی نیست: ${U.toFa(st.count)} نقطه در بازهٔ ${U.toFa(st.span)} روز (حداقل ۱۰ نقطه و ۲۱ روز لازم است).`); return res; }
    const end = st.to, cut = end - 14 * U.DAY;
    const prior = s.filter(p => p.t <= cut), recent = s.filter(p => p.t > cut);
    if (prior.length < 5) { res.reasons.push('برای ساخت «قیمت پایه»، دادهٔ کافی قبل از ۱۴ روز اخیر وجود ندارد.'); return res; }
    const baseline = U.median(prior.map(p => p.price));
    const current = Number.isFinite(ctx.currentPrice) && ctx.currentPrice > 0 ? ctx.currentPrice : st.last;
    const lastPt = s[s.length - 1];
    const oldCandidate = Number.isFinite(ctx.claimedOld) && ctx.claimedOld > 0
      ? ctx.claimedOld
      : (lastPt.rrp && lastPt.rrp > lastPt.price ? lastPt.rrp : null);
    const claimedOld = oldCandidate > current ? oldCandidate : null;
    const realDrop = (baseline - current) / baseline;
    const claimedPct = claimedOld ? (claimedOld - current) / claimedOld : null;
    res.numbers = {
      baseline, current, claimedOld,
      realDropPct: realDrop * 100,
      claimedPct: claimedPct == null ? null : claimedPct * 100,
      min: st.min, max: st.max, latest: st.to, ageDays, baselinePoints: prior.length
    };

    const peak = recent.filter(p => p.t < end - 2 * U.DAY).reduce((a, b) => (!a || b.price > a.price ? b : a), null);
    if (peak && peak.price >= baseline * 1.08 && current <= peak.price * 0.95)
      res.signals.push({ code: 'pre-rise', text: `قیمت در ${U.faDate(peak.t)} به ${U.fmt(peak.price)} تومان رسیده (${U.fmtPct((peak.price / baseline - 1) * 100)} بالاتر از قیمت پایه) و سپس پایین آمده.` });
    if (claimedOld && claimedOld >= baseline * 1.08)
      res.signals.push({ code: 'inflated-reference', text: `«قیمت قبل از تخفیف» (${U.fmt(claimedOld)}) از قیمت پایهٔ واقعی (${U.fmt(baseline)}) ${U.fmtPct((claimedOld / baseline - 1) * 100)} بالاتر است.` });
    if (claimedPct != null && claimedPct - realDrop > 0.10)
      res.signals.push({ code: 'claim-gap', text: `تخفیف ادعایی ${U.fmtPct(claimedPct * 100)} است اما نسبت به قیمت پایه فقط ${U.fmtPct(Math.max(0, realDrop) * 100)} کاهش دیده می‌شود.` });

    if (res.signals.length) { res.verdict = 'rise-signal'; res.reasons.push('نشانه‌هایی از افزایش قیمت یا مرجع قیمتی بالاتر پیش از تخفیف دیده می‌شود؛ این به‌تنهایی اثبات تخلف نیست (ممکن است تغییر فروشنده، موجودی یا گارانتی باشد).'); }
    else if (realDrop >= 0.05) { res.verdict = 'confirmed'; res.reasons.push(`قیمت فعلی ${U.fmtPct(realDrop * 100)} پایین‌تر از میانهٔ ${U.toFa(prior.length)} نقطهٔ تاریخیِ پیش از ۱۴ روز اخیر است؛ این فقط کاهش ثبت‌شده را نشان می‌دهد و به‌تنهایی اثبات تخلف یا اعتبار یک کمپین نیست.`); }
    else { res.verdict = 'insufficient'; res.detail = 'no-drop'; res.reasons.push('داده کافی است اما کاهش معناداری (≥۵٪) نسبت به قیمت پایه دیده نمی‌شود؛ تخفیف تأییدشده‌ای وجود ندارد.'); }
    if (st.sellers > 1) res.reasons.push(`برندهٔ «خرید» در این بازه ${U.toFa(st.sellers)} فروشندهٔ مختلف بوده؛ قیمت روزانه ممکن است بین فروشنده‌ها جابه‌جا شده باشد.`);
    if (st.span < 90) res.reasons.push(`بازهٔ واقعی داده ${U.toFa(st.span)} روز است (کمتر از ۹۰ روز).`);
    if (st.missingDays > 0) res.reasons.push(`${U.toFa(st.missingDays)} روز در بازه داده‌ای ثبت نشده است (درون‌یابی نشده).`);
    return res;
  }

  // Buying advisor. Only data that exists; unknown stays unknown.
  function advise({ current, offers = [], hostKey = '', st = null, insp = null }) {
    const points = [], caveats = []; let tone = 'neutral', headline = 'اطلاعات کافی برای توصیهٔ قطعی نیست';
    if (!(current > 0)) return { tone, headline: 'قیمت فعلی پیدا نشد', points, caveats: ['ابتدا قیمت را دستی ثبت کنید.'] };
    const trusted = offers.filter(o => o.matchLevel !== 'low' && o.sellerKey !== hostKey);
    const best = trusted.slice().sort((a, b) => a.price - b.price)[0];
    let cheaper = false;
    if (best) {
      const diff = (current - best.price) / current;
      if (diff >= 0.02) { cheaper = true; points.push({ k: 'good', text: `${best.seller} حدود ${U.fmtPct(diff * 100)} (${U.fmt(current - best.price)} تومان) ارزان‌تر است.` }); }
      else points.push({ k: 'ok', text: 'قیمت این صفحه با ارزان‌ترین فروشندهٔ تطبیق‌یافته برابر یا کمتر است.' });
      if (best.matchLevel === 'medium') caveats.push('اطمینان تطبیق محصول در ترب «متوسط» است؛ مدل را قبل از خرید تأیید کنید.');
    } else caveats.push('فروشندهٔ دیگری با تطبیق قابل‌اتکا پیدا نشد.');
    let histGood = null;
    if (st && st.count >= 10) {
      if (current <= st.min * 1.03) { histGood = true; points.push({ k: 'good', text: `قیمت نزدیک کمترین قیمت ثبت‌شده (${U.fmt(st.min)}) در ${U.toFa(st.span)} روز اخیر است.` }); }
      else if (current >= st.median * 1.1) { histGood = false; points.push({ k: 'warn', text: `قیمت ${U.fmtPct((current / st.median - 1) * 100)} بالاتر از میانهٔ ${U.toFa(st.span)} روز اخیر (${U.fmt(st.median)}) است.` }); }
      else points.push({ k: 'ok', text: `قیمت در محدودهٔ معمول ${U.toFa(st.span)} روز اخیر است (کمینه ${U.fmt(st.min)}، میانه ${U.fmt(st.median)}).` });
    } else caveats.push('سابقهٔ قیمت کافی برای قضاوت دربارهٔ زمان خرید وجود ندارد.');
    if (insp && insp.verdict === 'rise-signal') { points.push({ k: 'warn', text: 'نشانهٔ افزایش قیمت پیش از تخفیف دیده می‌شود؛ تخفیف ادعایی را با احتیاط ببینید.' }); }
    caveats.push('هزینهٔ ارسال و گارانتی در مقایسه لحاظ نشده (داده‌ی قابل‌اتکا موجود نیست).');
    if (cheaper) { tone = 'warn'; headline = 'فروشندهٔ ارزان‌تری وجود دارد'; }
    else if (histGood === true) { tone = 'good'; headline = 'از نظر قیمت، زمان نسبتاً مناسبی است'; }
    else if (histGood === false) { tone = 'warn'; headline = 'قیمت فعلی از حد معمول بالاتر است'; }
    else if (best) { tone = 'good'; headline = 'قیمت این صفحه رقابتی است'; }
    return { tone, headline, points, caveats };
  }
  return { valid, stats, inspect, inspectMarket, advise, confidenceOf };
})();


// ---- 10-app.js ----
/* ===== App: single shared state. Every UI tab and alert reads from here (no module keeps private copies). ===== */
const App = (() => {
  const state = {
    product: null,            // Model.product
    key: '',
    offers: [],               // exact/high-confidence Model.offer[]
    possibleOffers: [],       // weak or incomplete matches, never merged into exact results
    sources: {},              // id -> {status, count, note, error, ts, nearMiss}
    dk: null,                 // parsed Digikala product record
    chart: null, chartError: '', chartLoading: false, variantIdx: 0, variantExact: false, variantManual: false,
    range: 90, tab: 'compare', running: false, sort: 'price', trustedOnly: false, banner: '',
    dkFetching: false, dkTs: 0, historyCooldownUntil: 0, historyCooldownNote: ''
  };
  const subs = new Set(); const emit = () => subs.forEach(f => { try { f(state); } catch (e) { Log.error('ui', e.message); } });
  const on = f => subs.add(f);

  const settings = () => Store.get().settings;
  const keyFor = p => `${p.host}:${p.id || U.compact(location.pathname).slice(0, 60)}`;

  async function refreshProduct() {
    const x = Extract.product(document);
    const prev = state.product;
    const p = Model.product({ ...x, key: '', priceTs: Date.now() });
    p.key = keyFor(p);
    // keep a manual price if extraction failed
    if (!p.price && prev && prev.key === p.key && prev.priceSource === 'دستی') { p.price = prev.price; p.priceSource = 'دستی'; }
    if (state.key && state.key !== p.key) { state.offers = []; state.possibleOffers=[]; state.sources = {}; state.chart = null; state.chartError = ''; state.dk = null; state.dkTs = 0; state.dkFetching = false; state.historyCooldownUntil = 0; state.historyCooldownNote = ''; state.variantIdx = 0; state.variantExact = false; state.variantManual = false; }
    state.product = p; state.key = p.key;
    const rec = Store.touchProduct(p.key, { host: p.host, pid: p.id, title: p.title || '', url: p.url, variantTitle: x.color || '', variantId: p.variantId });
    // Only trustworthy readings enter local history (page still loading / weak heuristics would pollute it).
    const TRUSTED = /JSON-LD|نوار خرید|متای صفحه|data-testid|دستی/;
    if (p.price && p.title && TRUSTED.test(p.priceSource || '')) { if (Store.recordLocal(rec, p.price, 'page:' + p.priceSource, Date.now(), p.variantId)) Log.info('store', 'نقطهٔ محلی ثبت شد'); }
    else if (p.price) Log.info('store', 'قیمت برای تاریخچهٔ محلی ثبت نشد (منبع ضعیف یا نام خالی)');
    Store.save(); emit();
    // Guard against overlapping refreshProduct() calls racing to fetch the SAME in-flight Digikala product:
    // state.dk only becomes truthy once the fetch RESOLVES, so a second call arriving while the first is still
    // in flight must NOT see "!state.dk" as a green light — that was the bug behind the 429 storm.
    if (p.id && p.host.endsWith('digikala.com') && !state.dkFetching && (!state.dk || Date.now() - state.dkTs > 120000)) {
      state.dkFetching = true; state.dkTs = Date.now();
      loadDigikala(p, x.color).finally(() => { state.dkFetching = false; });
    }
    return p;
  }

  async function loadDigikala(p, color) {
    try {
      state.dk = await Sources.dk.product(p.id, p.variantId);
      const d = state.dk;
      if (d) { p.altTitles = [d.title, d.titleEn].filter(Boolean); p.brand=d.brand||p.brand||''; }
      if (d && d.chosen) {
        p.seller = d.chosen.seller; p.warranty = d.chosen.warranty; p.variantTitle = d.chosen.title;
        if (!p.oldPrice && d.chosen.rrp) p.oldPrice = d.chosen.rrp;
        if (!p.price) { p.price = d.chosen.price; p.priceSource = 'API دیجی‌کالا (واریانت دقیق)'; }
        else if (Math.abs(p.price - d.chosen.price) / d.chosen.price > 0.02) { Log.warn('price', `اختلاف قیمت صفحه (${p.price}) و API (${d.chosen.price})`); p.priceNote = 'قیمت صفحه با API دیجی‌کالا اختلاف دارد'; }
      } else if (d && !p.price && d.variants.length) { p.price = d.variants[0].price; p.priceSource = 'API دیجی‌کالا (ارزان‌ترین واریانت؛ واریانت دقیق نامشخص)'; }
      emit();
    } catch (e) { Log.warn('dk-product', e.message); }
    if (!state.chart && Date.now() >= state.historyCooldownUntil) loadHistory(color); // cooldown also guards the automatic retry after loadDigikala
  }

  async function loadHistory(color, { force = false } = {}) {
    const p = state.product; if (!p || !p.id || state.chartLoading) return;
    if (!force && Date.now() < state.historyCooldownUntil) return; // never hammer a rate-limited endpoint, even on manual retry
    state.chartLoading = true; state.chartError = ''; emit();
    try {
      state.chart = await Sources.dk.chart(p.id);
      state.historyCooldownUntil = 0; state.historyCooldownNote = '';
      const preferred = [state.dk?.chosen?.title, p.variantTitle, color, Extract.selectedColor()].filter(Boolean);
      const pick = Sources.dk.pickVariant(state.chart, preferred);
      state.variantIdx = pick ? Math.max(0, state.chart.variants.indexOf(pick.variant)) : 0; state.variantExact = !!(pick && pick.exact);
      state.variantManual = false;
      Log.info('history', `بازهٔ داده: ${state.chart.range ? state.chart.range.days + ' روز' : '—'}, واریانت‌ها: ${state.chart.variants.length}`);
    } catch (e) {
      state.chart = null;
      const retryMs = e.retryAfterMs > 0 ? e.retryAfterMs : (e.status === 429 ? 90000 : 20000);
      state.historyCooldownUntil = Date.now() + retryMs; state.historyCooldownNote = e.status === 429 ? 'rate-limit' : 'error';
      state.chartError = e.status === 429 ? `محدودیت نرخ دیجی‌کالا (HTTP 429)؛ تا ${Math.ceil(retryMs / 1000)} ثانیهٔ دیگر دوباره تلاش نمی‌شود` : e.message;
      const message = e.message + (e.retryAfterMs ? ` (Retry-After: ${Math.round(e.retryAfterMs / 1000)}s)` : '');
      if (e.status === 429) Log.warn('history', message); else Log.error('history', message);
    }
    state.chartLoading = false; emit();
  }

  async function runCompare(opts = {}) {
    if (state.running) return;
    const p = state.product || await refreshProduct();
    if (!p.title) { state.banner = 'نام محصول در این صفحه پیدا نشد.'; emit(); return; }
    state.banner = ''; state.running = true; state.offers = []; state.possibleOffers=[]; state.sources = {};
    const reg = Sources.registry, cfg = settings().sources;
    for (const id of Object.keys(reg)) state.sources[id] = { status: reg[id].implemented ? (cfg[id] ? 'loading' : 'off') : 'unavailable', count: 0, note: reg[id].implemented ? '' : reg[id].note };
    emit();
    await Promise.all(Object.keys(reg).filter(id => reg[id].implemented && cfg[id] !== false).map(async id => {
      try {
        const r = await reg[id].fetch(p, opts);
        const receivedAt=Date.now();
        state.sources[id] = { status: r.status, count: r.offers.length, note: r.note || '', nearMiss: r.nearMiss || [], candidates: r.candidates || [], chosenKey: r.chosenKey || '', query: r.query || '', tried: r.tried || [], ts: receivedAt };
        for(const offer of r.offers||[]) { offer.retrievedAt=receivedAt; offer.priceRecordedAt=offer.priceRecordedAt||null; }
        const isExact=o=>o.matchLevel==='high'&&!(o.flags||[]).some(f=>['partial-model','no-model-code','low-coverage','suspicious','model-mismatch','spec-mismatch','ambiguous-spec','variant-unconfirmed','condition-mismatch'].includes(f));
        state.offers=LocalTools.mergeOffers(state.offers.concat((r.offers||[]).filter(isExact)));
        state.possibleOffers=LocalTools.mergeOffers(state.possibleOffers.concat((r.offers||[]).filter(o=>!isExact(o))));
      } catch (e) { state.sources[id] = { status: 'error', count: 0, error: e.message, ts: Date.now() }; Log.error(id, e.message); }
      emit();
    }));
    state.running = false; emit();
  }

  // Switch the matched Torob product (e.g. another colour/model variant) without re-running other sources.
  async function pickCandidate(key) {
    const p = state.product, st = state.sources.torob; if (!p || !st || state.running) return;
    state.running = true; emit();
    try {
      const r = await Sources.torob.fetch(p, { query: st.query, pickKey: key });
      const isExact=o=>o.matchLevel==='high'&&!(o.flags||[]).some(f=>['partial-model','no-model-code','low-coverage','suspicious','model-mismatch','spec-mismatch','ambiguous-spec','variant-unconfirmed','condition-mismatch'].includes(f));
      state.offers = LocalTools.mergeOffers(state.offers.filter(o => !(o.sources||[o.sourceId]).includes('torob')).concat(r.offers.filter(isExact)));
      state.possibleOffers=LocalTools.mergeOffers(state.possibleOffers.filter(o => !(o.sources||[o.sourceId]).includes('torob')).concat(r.offers.filter(o=>!isExact(o))));
      state.sources.torob = { ...st, status: r.status, count: r.offers.length, note: r.note, candidates: r.candidates, chosenKey: r.chosenKey || key, ts: Date.now(), error: '' };
    } catch (e) { state.sources.torob = { ...st, status: 'error', error: e.message }; Log.error('torob', e.message); }
    state.running = false; emit();
  }
  function setManualPrice(n) {
    const p = state.product; if (!p || !(n > 0)) return;
    p.price = n; p.priceSource = 'دستی'; p.priceTs = Date.now();
    const rec = Store.touchProduct(p.key); Store.recordLocal(rec, n, 'manual', Date.now(), p.variantId); Store.save(); emit();
  }

  const selectedVariant = () => state.chart && state.chart.variants[state.variantIdx] || null;
  function historyPoints() { const v = selectedVariant(); return v ? v.points : []; }
  function localHistoryPoints() {
    const p = state.product || {}, rec = p.key && Store.get().products[p.key];
    const points = rec && Array.isArray(rec.local) ? rec.local : [];
    const chartVariants = state.chart && state.chart.variants || [], selected = selectedVariant();
    const selectedTitle = U.compact(selected && selected.title || '');
    const currentTitle = U.compact(state.dk?.chosen?.title || p.variantTitle || Extract.selectedColor() || '');
    if (selectedTitle && currentTitle && !selectedTitle.includes(currentTitle) && !currentTitle.includes(selectedTitle)) return [];
    // Older local records have no variant id. Use them only when the chart is unambiguous.
    return points.filter(x => x.variantId
      ? String(x.variantId) === String(p.variantId || '')
      : !p.id || chartVariants.length === 1);
  }
  function combinedHistoryPoints() {
    const byDay = new Map();
    for (const x of localHistoryPoints()) {
      const point = { t: x.t, day: U.isoDay(x.t), price: x.p, rrp: null, seller: '', warranty: '', marketable: x.p > 0, source: x.src || 'local', kind: 'local' };
      byDay.set(point.day, point);
    }
    // Official points take precedence on a day with both sources.
    for (const point of Analysis.valid(historyPoints())) byDay.set(U.isoDay(point.t), point);
    return [...byDay.values()].sort((a, b) => a.t - b.t);
  }
  function inspector() {
    const pts = combinedHistoryPoints(); const p = state.product || {};
    const variantCount = state.chart?.variants.length || 0;
    const hostKey = Extract.matchKnownSite(p.host || '') || '';
    const result=Analysis.inspect(pts, {
      currentPrice: p.price, claimedOld: p.oldPrice,
      variantCount,
      variantVerified: variantCount <= 1 || state.variantExact || state.variantManual
    });
    result.market=Analysis.inspectMarket(p.price,state.offers,{excludeSeller:hostKey});
    return result;
  }
  function advice() {
    const p = state.product || {}; const pts = combinedHistoryPoints();
    const hostKey = Extract.matchKnownSite(p.host || '') || '';
    return Analysis.advise({ current: p.price, offers: state.offers, hostKey, st: Analysis.stats(pts), insp: pts.length ? inspector() : null });
  }
  return { state, on, emit, pickCandidate, settings, refreshProduct, loadHistory, runCompare, setManualPrice, selectedVariant, historyPoints, localHistoryPoints, combinedHistoryPoints, inspector, advice };
})();


// ---- 11-alerts.js ----
/* ===== Alerts: price-target checks. Runs only while at least one tab with this script is open (userscript limit). ===== */
const Alerts = (() => {
  const TICK = 5 * 60e3;
  async function currentPriceFor(p) {
    if (/digikala\.com$/.test(p.host) && p.pid) {
      const d = await Sources.dk.product(p.pid, p.variantId);
      if (d && d.chosen) return { price: d.chosen.price, src: 'digikala-api:variant' };
      return null; // exact variant unknown: do not guess
    }
    return null; // other hosts: last price seen while visiting the page
  }
  function notify(p, price) {
    const text = `${p.title || p.key}\nقیمت فعلی ${U.fmt(price)} تومان (هدف ${U.fmt(p.target)})`;
    try { if (typeof GM_notification === 'function') { GM_notification({ title: 'GHAFEL PRO — هشدار قیمت', text, timeout: 15000, onclick: () => window.open(p.url, '_blank') }); return true; } } catch (e) { Log.warn('alerts', e.message); }
    App.state.banner = 'هشدار قیمت: ' + text.replace('\n', ' — '); App.emit(); return false;
  }
  function evaluate(p, price) {
    if (!p.watch || !(p.target > 0) || !(price > 0) || price > p.target) return false;
    const day = 24 * 3600e3;
    if (!p.notifiedAt || price < (p.notifiedPrice || Infinity) || Date.now() - p.notifiedAt > day) { p.notifiedAt = Date.now(); p.notifiedPrice = price; notify(p, price); return true; }
    return false;
  }
  async function checkAll(force = false) {
    const db = Store.get(), a = db.settings.alerts; if (!a.enabled && !force) return { checked: 0, fired: 0 };
    const due = Date.now() - (a.lastRun || 0) >= Math.max(15, a.intervalMin) * 60e3; if (!due && !force) return { checked: 0, fired: 0 };
    a.lastRun = Date.now(); Store.save();
    let checked = 0, fired = 0;
    for (const p of Object.values(db.products).filter(x => x.watch)) {
      try { const r = await currentPriceFor(p); if (r) { checked++; Store.recordLocal(p, r.price, r.src, Date.now(), p.variantId); if (evaluate(p, r.price)) fired++; } else if (p.lastPrice) { if (evaluate(p, p.lastPrice)) fired++; } }
      catch (e) { Log.warn('alerts', `${p.key}: ${e.message}`); }
      await U.sleep(1200 + Math.random() * 800);
    }
    Store.save(); Log.info('alerts', `بررسی ${checked} محصول، ${fired} هشدار`); return { checked, fired };
  }
  let timer = null;
  const start = () => { if (timer) return; timer = setInterval(() => checkAll(false).catch(e => Log.warn('alerts', e.message)), TICK); setTimeout(() => checkAll(false).catch(() => {}), 8000); };
  return { start, checkAll, evaluate };
})();


// ---- 12-export.js ----
/* ===== Export / import (CSV + JSON) ===== */
const Exporter = (() => {
  const q = v => {
    let s = String(v ?? '');
    // Keep spreadsheet programs from evaluating page-supplied text as a formula.
    if (/^[\s\u0000-\u001f]*[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  function csvFor(key, chartPoints) {
    const p = Store.get().products[key]; const rows = [['product_key', 'title', 'date_iso', 'price_toman', 'kind', 'source']];
    for (const x of (chartPoints || [])) rows.push([key, p?.title || '', U.isoDay(x.t), x.price ?? '', 'store', x.source]);
    for (const x of (p?.local || [])) rows.push([key, p?.title || '', new Date(x.t).toISOString(), x.p, 'local', x.src || 'local']);
    return rows.map(r => r.map(q).join(',')).join('\n');
  }
  const jsonAll = extra => JSON.stringify({ app: 'تخفیف‌سنج 15.4.6', exportedAt: new Date().toISOString(), db: Store.get(), ...extra }, null, 2);
  function parseCsv(text) {
    const out = []; const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); if (!lines.length) return out;
    const head = lines[0].toLowerCase().split(',').map(s => s.trim().replace(/"/g, ''));
    const ci = n => head.indexOf(n), di = ci('date_iso') >= 0 ? ci('date_iso') : ci('date'), pi = ci('price_toman'), si = ci('source'), ki = ci('kind');
    if (di < 0 || pi < 0) throw new Error('ستون‌های date/date_iso و price_toman لازم است');
    for (const ln of lines.slice(1)) {
      const c = ln.split(','); const t = Date.parse(c[di]); const price = Number(U.digits(c[pi]).replace(/\D/g, ''));
      if (!isFinite(t) || !(price > 0)) continue; if (ki >= 0 && c[ki] === 'store') continue; // store data is re-fetched, never imported as local
      out.push({ t, p: price, src: 'imported:' + (c[si] || 'csv') });
    }
    return out;
  }
  function importLocal(key, rows) {
    const p = Store.touchProduct(key); const have = new Set(p.local.map(x => x.t + ':' + x.p)); let n = 0;
    for (const r of rows) if (!have.has(r.t + ':' + r.p)) { p.local.push(r); n++; }
    p.local.sort((a, b) => a.t - b.t); Store.save(); return n;
  }
  function downloadBlob(data, mime) {
    if (typeof Blob === 'function' && data instanceof Blob) return data;
    return new Blob(['\uFEFF' + String(data ?? '')], { type: (mime || 'text/csv') + ';charset=utf-8' });
  }
  function download(name, text, mime) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(downloadBlob(text, mime));
    a.download = name; document.documentElement.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  return { csvFor, jsonAll, parseCsv, importLocal, downloadBlob, download };
})();


// ---- 13-ui.js ----
/* ===== UI: ONE Shadow-DOM panel. Reads only from App.state. ===== */
const UI = (() => {
  const HOST_ID = 'ghafel-pro-host';
  const CSS = `
:host{all:initial;direction:rtl;font-family:Vazirmatn,"Noto Sans Arabic",Tahoma,system-ui,"Segoe UI",Arial,sans-serif;font-size:13px;line-height:1.55;position:fixed;z-index:2147483646}
*{box-sizing:border-box;font-family:inherit}
.dark{--bg:#0e1014;--panel:#15181e;--card:#1d222a;--ink:#f3f4f6;--mut:#a7abb4;--acc:#d4aa45;--acc2:#f0c65a;--on-acc:#15171b;--pill-ink:#15171b;--warn:#edbd58;--bad:#ed7777;--good:#78c99a;--good-soft:rgba(120,201,154,.1);--warn-soft:rgba(237,189,88,.11);--line:#343943;--shadow:0 16px 46px rgba(0,0,0,.52);--chart-official:#9a8ef0;--chart-label:#a7abb4;--chart-local:#f0c65a;--chart-min:#78c99a;--scroll-thumb:rgba(167,171,180,.48);--scroll-hover:rgba(240,198,90,.78)}
.light{--bg:#fbf8ef;--panel:#fff;--card:#f7efd8;--ink:#201c10;--mut:#8a7a4e;--acc:#b8860b;--acc2:#8a6d00;--pill-ink:#fff;--warn:#b45309;--bad:#dc2626;--line:#e8dcb5;--shadow:0 12px 40px rgba(120,96,20,.22);--chart-official:#8b5cf6;--chart-label:#a9a6d6;--chart-local:#fbbf24;--chart-min:#34d399;--scroll-thumb:rgba(138,122,78,.42);--scroll-hover:rgba(184,134,11,.72)}
.system{--bg:#fbfbfa;--panel:#fff;--card:#f2f4f3;--ink:#202523;--mut:#68716d;--acc:#337b66;--acc2:#236b56;--pill-ink:#fff;--warn:#a26320;--bad:#b44646;--line:#dce2df;--shadow:0 12px 40px rgba(0,0,0,.2);--chart-official:#7855b4;--chart-label:#68716d;--chart-local:#d28b25;--chart-min:#288862;--scroll-thumb:rgba(104,113,109,.42);--scroll-hover:rgba(51,123,102,.72)}
@media(prefers-color-scheme:dark){.system{--bg:#101311;--panel:#171b19;--card:#222825;--ink:#f1f5f2;--mut:#a7b2ac;--acc:#78b69b;--acc2:#8bc9aa;--pill-ink:#17231d;--warn:#e3b15b;--bad:#ed8585;--line:#38413c;--shadow:0 16px 46px rgba(0,0,0,.52);--chart-official:#ad99e7;--chart-label:#a7b2ac;--chart-local:#e3b15b;--chart-min:#8bc9aa;--scroll-thumb:rgba(167,178,172,.48);--scroll-hover:rgba(139,201,170,.78)}}
.wrap{color:var(--ink)}
#pill{all:unset;cursor:pointer;display:inline-flex;gap:6px;align-items:center;padding:9px 16px;border-radius:999px;background:linear-gradient(135deg,var(--acc),var(--acc2));border:1px solid var(--line);color:var(--pill-ink,var(--on-acc,#fff));font-weight:700;box-shadow:var(--shadow);user-select:none;font-family:inherit;font-size:13px}
#pill:hover{filter:brightness(1.1)}
#panel{position:relative;display:none;width:min(420px,calc(100vw - 20px));max-height:min(84vh,680px);flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:18px;box-shadow:var(--shadow);overflow:hidden}
#panel.open{display:flex}
#panel.wide{width:min(560px,calc(100vw - 20px))}
header,.hero,.tabs,.foot{flex-shrink:0}
.tb{width:100%;border-collapse:collapse;font-size:12px}.tb td{padding:5px 3px;border-bottom:1px solid var(--line);vertical-align:middle}.tb tr.best td{background:rgba(52,211,153,.08)}.dot{width:8px;height:8px;border-radius:50%;display:inline-block;margin-left:4px}.dot.high{background:var(--acc2)}.dot.medium{background:var(--warn)}.dot.low{background:var(--bad)}
input[type=text]{min-width:0}#q{flex:1}
#rs{position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,transparent 50%,var(--mut) 50%);opacity:.55;border-bottom-right-radius:18px;z-index:5}#rs:hover{opacity:1}
.tabs{position:relative;z-index:2;background:var(--panel)}
.body{min-height:0;overscroll-behavior:contain}
#panel.compact .meta{display:none}#panel.compact .price{font-size:16px;margin:0}#panel.compact .name{-webkit-line-clamp:1;font-size:12px}#panel.compact .hero{padding:6px 14px}
#pill{touch-action:none}header{touch-action:none}
header{cursor:move;padding:12px 14px 10px;background:linear-gradient(135deg,rgba(212,175,55,.18),rgba(0,0,0,.25));border-bottom:1px solid var(--line);position:relative}
.brand{font-weight:800;font-size:15px;letter-spacing:.2px}.brand b{color:var(--acc2)}
.credit{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;align-items:center;margin-top:4px}
.credit.primary-links .cr{flex:0 1 auto;min-width:0;min-height:30px;justify-content:center;padding:4px 10px;white-space:nowrap;font-size:10.5px}
.foot-credits{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:7px auto 4px;max-width:350px}
.credit-card{display:flex;min-width:0;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:5px 8px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);text-decoration:none;line-height:1.45}
.credit-card span{font-size:9px;color:var(--mut)}
.credit-card strong{font-size:10.5px;font-weight:700;direction:ltr;unicode-bidi:isolate}
.credit-card:hover{border-color:var(--acc);transform:translateY(-1px)}
.trustline{display:flex;justify-content:center;align-items:center;gap:5px;margin:3px 0;color:var(--mut);font-size:9.5px}
.trustline .trust-dot{width:6px;height:6px;border-radius:50%;background:var(--acc2)}
.cr{all:unset;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:3px 10px;border-radius:10px;font-size:11px;border:1px solid var(--line);color:var(--ink);background:var(--card);font-family:inherit;text-decoration:none}
.cr small{color:var(--mut);font-size:10px}.cr:hover{border-color:var(--acc)}
.cr.site{background:linear-gradient(135deg,#d4af37,#f1c94e);border-color:transparent;color:#1a1400;font-weight:800;box-shadow:0 2px 10px rgba(212,175,55,.3)}
.dark .cr.site{background:linear-gradient(135deg,#f0c65a,#d4aa45);color:#17191d}
.cr.telegram{font-weight:700}
.x{all:unset;cursor:pointer;position:absolute;left:10px;top:10px;width:26px;height:26px;border-radius:8px;text-align:center;line-height:26px;color:var(--mut);font-size:15px}.x:hover{background:var(--card);color:var(--ink)}
.x2{left:40px}.x3{left:70px}
.hero{padding:10px 14px;border-bottom:1px solid var(--line)}
.name{font-weight:700;font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.price{font-size:24px;font-weight:800;color:var(--acc2);margin:2px 0}.price small{font-size:12px;color:var(--mut);font-weight:400}
.meta{font-size:11px;color:var(--mut)}.meta s{opacity:.8}
.tabs{display:flex;gap:2px;padding:6px 8px;overflow-x:auto;border-bottom:1px solid var(--line);scrollbar-width:none}
.tab{all:unset;cursor:pointer;white-space:nowrap;padding:5px 10px;border-radius:9px;color:var(--mut);font-size:12px;font-family:inherit}
.tab.on{background:var(--acc);color:#fff;font-weight:700}
.body{padding:12px 14px;overflow-y:auto;flex:1;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) var(--panel);scrollbar-gutter:stable;overscroll-behavior:contain}
.body::-webkit-scrollbar{width:7px}
.body::-webkit-scrollbar-track{background:var(--panel);border-radius:999px}
.body::-webkit-scrollbar-thumb{background:var(--scroll-thumb);border:2px solid var(--panel);border-radius:999px;min-height:32px}
.body::-webkit-scrollbar-thumb:hover{background:var(--scroll-hover);border-width:1px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:9px}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.btn{all:unset;cursor:pointer;padding:7px 12px;border-radius:10px;background:linear-gradient(135deg,var(--acc2),var(--acc));color:#fff;font-weight:700;font-size:12px;text-align:center;font-family:inherit;box-shadow:0 2px 6px rgba(0,0,0,.12);transition:filter .14s ease,transform .14s ease,box-shadow .14s ease}
.btn:hover:not([disabled]){filter:brightness(1.07);transform:translateY(-1px);box-shadow:0 4px 10px rgba(0,0,0,.18)}.btn:active:not([disabled]){transform:translateY(0);box-shadow:none}
.btn.sec{background:var(--card);color:var(--ink);border:1px solid var(--line)}.btn.bad{background:var(--bad)}.btn[disabled]{opacity:.5;cursor:default}
.btns{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 10px}
.chip{display:inline-block;padding:1px 8px;border-radius:999px;font-size:10.5px;border:1px solid var(--line);color:var(--mut)}
.chip.good{color:var(--acc2);border-color:var(--acc2)}.chip.warn{color:var(--warn);border-color:var(--warn)}.chip.bad{color:var(--bad);border-color:var(--bad)}
.muted{color:var(--mut);font-size:11.5px}.good{color:var(--acc2)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.offer{display:flex;justify-content:space-between;gap:8px;align-items:center}.offer.best{border-color:var(--acc2);box-shadow:0 0 0 1px var(--acc2) inset}
.offer a{color:var(--acc);text-decoration:none;font-size:11px}
.pv{font-weight:800;font-size:15px;white-space:nowrap}
select,input[type=number],input[type=text]{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:5px 8px;font-family:inherit;font-size:12px}
input[type=number]{width:130px}
label.ck{display:flex;gap:6px;align-items:center;margin:5px 0;font-size:12px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.m{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:7px 9px}.m span{display:block;color:var(--mut);font-size:10.5px}.m b{font-size:13px}
.banner{background:rgba(251,191,36,.12);border:1px solid var(--warn);color:var(--warn);border-radius:10px;padding:7px 10px;margin-bottom:9px;font-size:11.5px}
.verdict{border-radius:12px;padding:10px 12px;margin-bottom:9px;font-weight:700;border:1px solid}
.v-confirmed{background:rgba(52,211,153,.1);border-color:var(--acc2);color:var(--acc2)}.v-rise-signal{background:rgba(251,191,36,.1);border-color:var(--warn);color:var(--warn)}.v-insufficient{background:rgba(169,166,214,.08);border-color:var(--line);color:var(--mut)}
ul{margin:4px 0 0;padding:0 16px}li{margin:3px 0}
.log{font-family:ui-monospace,Consolas,monospace;font-size:10.5px;direction:ltr;text-align:left;white-space:pre-wrap;word-break:break-all;color:var(--mut)}.log .e{color:var(--bad)}.log .w{color:var(--warn)}
svg text{font-family:inherit}
.foot{padding:7px 12px 9px;border-top:1px solid var(--line);font-size:9.5px;color:var(--mut);text-align:center;background:linear-gradient(180deg,var(--panel),var(--bg))}
.foot-note{font-size:9px;color:var(--mut)}
:focus-visible{outline:2px solid var(--acc2);outline-offset:2px}
textarea{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;line-height:1.55}
.dark header{background:linear-gradient(135deg,rgba(93,143,118,.15),rgba(18,20,25,.12))}
.dark .tab.on,.dark .btn:not(.sec):not(.bad){background:var(--acc2);color:var(--on-acc)}
.dark .btn.bad{color:#231516}
.dark .good,.dark .chip.good{color:var(--good)}
.dark .chip.good{border-color:var(--good)}
.dark .tb tr.best td{background:var(--good-soft)}
.dark .v-confirmed{background:var(--good-soft);border-color:var(--good);color:var(--good)}
.dark .v-rise-signal{background:var(--warn-soft);border-color:var(--warn);color:var(--warn)}
.dark .v-insufficient{background:rgba(167,171,180,.08);border-color:var(--line);color:var(--mut)}
`;
  let host, root, S;
  const $ = s => root.querySelector(s);

  const LV = { high: ['اطمینان بالا', 'good'], medium: ['اطمینان متوسط', 'warn'], low: ['مشکوک', 'bad'] };
  const STATUS = { ok: ['فعال', 'good'], loading: ['در حال دریافت…', ''], empty: ['بدون نتیجه', 'warn'], 'no-match': ['تطبیقی پیدا نشد', 'warn'], error: ['خطا', 'bad'], unavailable: ['در دسترس نیست', ''], off: ['خاموش', ''] };

  function chart(storePts, localPts, rangeDays) {
    const W = 340, H = 150, pl = 8, pr = 8, pt = 10, pb = 22;
    const all = [...storePts, ...localPts.map(x => ({ t: x.t, price: x.p }))].filter(p => p.price > 0);
    if (all.length < 2) return '<div class="muted" style="padding:14px 0;text-align:center">نقطهٔ کافی برای رسم نمودار وجود ندارد.</div>';
    const end = Math.max(...all.map(p => p.t)), from = end - rangeDays * U.DAY;
    const sp = storePts.filter(p => p.t >= from && p.price > 0), lp = localPts.filter(p => p.t >= from);
    const vals = [...sp.map(p => p.price), ...lp.map(p => p.p)]; if (vals.length < 2) return '<div class="muted" style="padding:14px 0;text-align:center">در این بازه داده‌ای نیست.</div>';
    const mn = Math.min(...vals), mx = Math.max(...vals), pad = (mx - mn) * 0.08 || mx * 0.05;
    const x = t => pl + (t - from) / (end - from || 1) * (W - pl - pr), y = v => pt + (1 - (v - (mn - pad)) / ((mx + pad) - (mn - pad))) * (H - pt - pb);
    // break the line at gaps larger than 2 days (no interpolation across missing data)
    let d = '', prev = null; for (const p of sp) { d += (prev && p.t - prev.t <= 2.5 * U.DAY ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.price).toFixed(1) + ' '; prev = p; }
    const dots = lp.map(p => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.p).toFixed(1)}" r="2.8" fill="var(--chart-local)"/>`).join('');
    const minP = sp.length ? sp.reduce((a, b) => b.price < a.price ? b : a) : null;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="direction:ltr"><path d="${d}" fill="none" stroke="var(--chart-official)" stroke-width="2.2" stroke-linejoin="round"/>${dots}
      ${minP ? `<circle cx="${x(minP.t).toFixed(1)}" cy="${y(minP.price).toFixed(1)}" r="4" fill="var(--chart-min)"/>` : ''}
      <text x="${pl}" y="${H - 6}" font-size="9.5" fill="var(--chart-label)">${U.faDate(from)}</text><text x="${W - pr}" y="${H - 6}" font-size="9.5" fill="var(--chart-label)" text-anchor="end">${U.faDate(end)}</text>
      <text x="${W - pr}" y="${pt + 2}" font-size="9.5" fill="var(--chart-label)" text-anchor="end">${U.fmt(mx)}</text><text x="${W - pr}" y="${H - pb - 3}" font-size="9.5" fill="var(--chart-label)" text-anchor="end">${U.fmt(mn)}</text></svg>`;
  }

  // ----- tabs -----
  function tabCompare() {
    const p = S.product || {}, srcs = S.sources; let h = '';
    h += `<div class="btns"><button class="btn" data-act="compare" ${S.running ? 'disabled' : ''}>${S.running ? 'در حال مقایسه…' : 'شروع مقایسه'}</button><button class="btn sec" data-act="reread">بازخوانی صفحه</button><button class="btn sec" data-act="manual">ثبت دستی قیمت</button></div>`;
    h += `<div class="row" style="margin-bottom:8px;gap:6px"><input type="text" id="q" placeholder="جست‌وجوی دستی در منابع فعال (اختیاری)" value="${U.esc(S.manualQuery || '')}"><button class="btn sec" data-act="manualSearch">جست‌وجو</button></div>`;
    const chips = Object.keys(Sources.registry).map(id => { const r = Sources.registry[id], st = srcs[id] || { status: Store.get().settings.sources[id] && r.implemented ? 'idle' : (r.implemented ? 'off' : 'unavailable') }; const [lbl, cl] = STATUS[st.status] || ['آماده', '']; return `<span class="chip ${cl}" title="${U.esc(st.error || st.note || r.note)}">${U.esc(r.label)}: ${lbl}${st.count ? ' · ' + U.toFa(st.count) : ''}</span>`; }).join(' ');
    h += `<div style="margin-bottom:9px">${chips}</div>`;
    if (srcs.pasavard && srcs.pasavard.count) h += `<div class="muted" style="margin-bottom:8px">شفاف‌سازی: پیوندهای خرید پس‌آورد ارجاعی (affiliate) هستند؛ قیمت آخرین ثبت این منبع است و ممکن است تا زمان خرید تغییر کند.</div>`;
    const tr = srcs.torob; if (tr && tr.candidates && tr.candidates.length > 1) h += `<div class="card"><div class="muted" style="margin-bottom:4px">محصول تطبیق‌یافته در ترب — اگر رنگ/مدل دیگری مدنظر است تغییر دهید</div><select data-sel="cand" style="width:100%">${tr.candidates.map(c => `<option value="${U.esc(c.key)}" ${c.key === tr.chosenKey ? 'selected' : ''}>${U.esc(c.title.slice(0, 60))} · ${U.fmt(c.price)}</option>`).join('')}</select></div>`;
    if (tr && tr.tried && tr.tried.length > 1) h += `<div class="muted" style="margin-bottom:6px">جست‌وجوی چندمرحله‌ای: ${U.toFa(tr.tried.length)} عبارت امتحان شد؛ عبارت موفق: «${U.esc(tr.query)}»</div>`;
    for (const id of Object.keys(srcs)) { const st = srcs[id], label=Sources.registry[id].label; if (st.error) h += `<div class="banner">خطای ${U.esc(label)}: ${U.esc(st.error)} — سایر منابع و موتور اصلی فعال می‌مانند.</div>`; else if(['empty','no-match'].includes(st.status)) h+=`<div class="card muted"><b>${U.esc(label)}: ${st.status==='empty'?'نتیجهٔ بدون فروشندهٔ فعال':'تطبیق پیدا نشد'}</b><div>${U.esc(st.note||'')}</div>${st.tried?.length?`<div>عبارت‌های جست‌وجو: ${st.tried.map(U.esc).join(' ← ')}</div>`:''}</div>`; }
    let offers = S.offers.slice();
    if (S.trustedOnly) offers = offers.filter(o => o.matchLevel !== 'low');
    offers.sort((a, b) => S.sort === 'name' ? a.seller.localeCompare(b.seller, 'fa') : S.sort === 'desc' ? b.price - a.price : a.price - b.price);
    if (S.offers.length) {
      h += `<div class="row" style="margin-bottom:6px"><select data-sel="sort"><option value="price" ${S.sort === 'price' ? 'selected' : ''}>ارزان‌ترین</option><option value="desc" ${S.sort === 'desc' ? 'selected' : ''}>گران‌ترین</option><option value="name" ${S.sort === 'name' ? 'selected' : ''}>نام فروشنده</option></select><label class="ck"><input type="checkbox" data-ck="trusted" ${S.trustedOnly ? 'checked' : ''}>فقط تطبیق قابل‌اتکا</label><button class="btn sec" data-act="toggleTable">${S.table ? 'نمای کارتی' : 'نمای جدول'}</button></div>`;
      const a = App.advice();
      h += `<div class="card"><b class="${a.tone === 'good' ? 'good' : a.tone === 'warn' ? 'warn' : ''}">مشاور خرید: ${U.esc(a.headline)}</b><ul>${a.points.map(x => `<li class="${x.k === 'good' ? 'good' : x.k === 'warn' ? 'warn' : ''}">${U.esc(x.text)}</li>`).join('')}</ul><div class="muted" style="margin-top:6px">${a.caveats.map(U.esc).join('<br>')}</div></div>`;
      const bestPrice = Math.min(...S.offers.filter(o => o.matchLevel !== 'low').map(o => o.price));
      const shown = S.showAll ? offers : offers.slice(0, 5);
      if (S.table) {
        h += '<table class="tb">' + shown.map(o => { const diff = p.price ? (o.price - p.price) / p.price * 100 : null; return `<tr class="${o.price === bestPrice && o.matchLevel !== 'low' ? 'best' : ''}"><td><span class="dot ${o.matchLevel}" title="${(LV[o.matchLevel] || [''])[0]}"></span>${U.esc(o.seller)}</td><td><b>${U.fmt(o.price)}</b></td><td class="${diff != null && diff < -0.5 ? 'good' : diff > 0.5 ? 'bad' : 'muted'}">${diff == null ? '' : (diff < 0 ? '−' : diff > 0 ? '+' : '') + U.fmtPct(Math.abs(diff))}</td><td>${o.sellerUrl ? `<a style="color:var(--acc)" href="${U.esc(o.sellerUrl)}" target="_blank" rel="noopener noreferrer">↗</a>` : ''}</td></tr>`; }).join('') + '</table>';
      }
      else for (const o of shown) {
        const diff = p.price ? (o.price - p.price) / p.price * 100 : null, lv = LV[o.matchLevel] || ['', ''];
        const dd = diff == null ? '' : Math.abs(diff) < 0.5 ? '<span class="muted">هم‌قیمت با این صفحه</span>' : diff < 0 ? `<span class="good">${U.fmtPct(-diff)} ارزان‌تر · صرفه‌جویی ${U.fmt(p.price - o.price)}</span>` : `<span class="bad">${U.fmtPct(diff)} گران‌تر</span>`;
        h += `<div class="card offer ${o.price === bestPrice && o.matchLevel !== 'low' ? 'best' : ''}"><div><b>${U.esc(o.seller)}</b> ${o.price === bestPrice && o.matchLevel !== 'low' ? '<span class="chip good">کمترین قیمت بین نتایج بررسی‌شده</span>' : ''}<br>${dd}<br><span class="chip ${lv[1]}" title="${U.esc((o.flags || []).join(' | '))}">${lv[0]} · ${U.toFa(Math.round((o.matchConfidence || 0) * 100))}٪</span> <span class="chip">ارسال: نامشخص</span> ${o.hasInstallments?'<span class="chip">امکان اقساط وجود دارد؛ قیمت بالا نقدی است</span>':''}<div class="muted">${U.esc((o.sources||[o.sourceId]).map(id=>({torob:'ترب',digikala:'دیجی‌کالا',basalam:'باسلام',emalls:'ایمالز'}[id]||id)).join('، '))} · دریافت: ${new Date(o.retrievedAt||o.ts).toLocaleString('fa-IR')} · ${o.priceRecordedAt ? 'زمان واقعی ثبت قیمت: '+new Date(o.priceRecordedAt).toLocaleString('fa-IR') : (o.priceTimeLabel ? 'برچسب منبع (ثبت قطعی نیست): '+U.esc(o.priceTimeLabel) : 'زمان ثبت قیمت: ارائه نشده')}</div></div><div style="text-align:left"><div class="pv">${U.fmt(o.price)} <small class="muted">تومان</small></div>${o.sellerUrl ? `<a href="${U.esc(o.sellerUrl)}" target="_blank" rel="noopener noreferrer">مشاهده فروشنده ↗</a>` : ''}</div></div>`;
      }
      if (offers.length > 5) h += `<div class="btns"><button class="btn sec" data-act="toggleAll">${S.showAll ? 'نمایش کمتر' : 'نمایش همهٔ ' + U.toFa(offers.length) + ' مورد'}</button></div>`;
    } else if (!S.running && Object.keys(srcs).length) h += '<div class="card muted">هیچ فروشندهٔ دیگری با تطبیق قابل‌اتکا یافت نشد. هیچ قیمت حدسی نمایش داده نمی‌شود.</div>';
    for (const id of Object.keys(srcs)) { const nm = srcs[id].nearMiss; if (nm && nm.length) h += `<div class="card muted"><b>نتایج ردشده (مدل متفاوت):</b><ul>${nm.map(n => `<li>${U.esc(n.title)} — ${U.esc(n.reason)}</li>`).join('')}</ul></div>`; }
    if(S.possibleOffers?.length) h+=`<div class="card"><b class="warn">تطبیق‌های احتمالی — با فهرست دقیق ادغام نشده‌اند</b>${S.possibleOffers.map(o=>`<div class="card"><b>${U.esc(o.seller)}</b> · ${U.fmt(o.price)} تومان<div class="muted">${U.esc(o.matchTitle||'')} · ${U.esc(o.sourceId)} · اطمینان ${U.toFa(Math.round((o.matchConfidence||0)*100))}٪</div></div>`).join('')}</div>`;
    if (S.offers.length) h+=`<div class="btns"><button class="btn sec" data-act="addCart">افزودن به سبد خرید</button></div><div class="muted">«کمترین قیمت» فقط بین پیشنهادهای دریافت‌شده است؛ هزینهٔ ارسال نامشخص است و موجودی/قیمت نهایی را در فروشگاه بررسی کنید.</div>`;
    if (!S.offers.length && !Object.keys(srcs).length) h += '<div class="card muted">برای دریافت قیمت فروشندگان «شروع مقایسه» را بزنید.</div>';
    return h;
  }

  function tabHistoryContent() {
    let h = '';
    if (!S.product || !S.product.id) return '<div class="card muted">تاریخچهٔ رسمی فقط برای صفحات دیجی‌کالا (dkp) در دسترس است. نقاط ثبت‌شدهٔ محلی در واچ‌لیست/خروجی قابل‌مشاهده‌اند.</div>' + localOnly();
    const cooldown = Math.max(0, Math.ceil((S.historyCooldownUntil - Date.now()) / 1000));
    const loc = App.localHistoryPoints();
    const officialValid = Analysis.valid(App.historyPoints());
    const combined = App.combinedHistoryPoints();
    const rangeEnd = combined.length ? Math.max(...combined.map(p => p.t)) : Date.now();
    const stats = Analysis.stats(combined.filter(p => p.t >= rangeEnd - S.range * U.DAY));
    h += `<div class="btns"><button class="btn sec" data-act="reloadHistory" ${S.chartLoading || cooldown > 0 ? 'disabled' : ''}>${S.chartLoading ? 'در حال دریافت…' : cooldown > 0 ? `منتظر بمانید (${U.toFa(cooldown)} ثانیه)` : 'دریافت دوباره'}</button>${[7, 30, 90].map(d => `<button class="btn ${S.range === d ? '' : 'sec'}" data-range="${d}">${U.toFa(d)} روز</button>`).join('')}</div>`;
    if (S.chartError) h += `<div class="banner">${U.esc(S.chartError)}${cooldown > 0 ? ' — برای جلوگیری از محدودیت بیشتر، تا پایان شمارش معکوس دوباره تلاش نمی‌شود، حتی با کلیک دستی.' : ''}</div>`;
    if (cooldown > 0 && !S.chartLoading) scheduleCountdownTick();
    if (S.chart) {
      const c = S.chart, v = App.selectedVariant();
      if (c.variants.length > 1) h += `<div style="margin-bottom:6px"><select data-sel="variant">${c.variants.map((x, i) => `<option value="${i}" ${i === S.variantIdx ? 'selected' : ''}>${U.esc(x.title || 'واریانت ' + (i + 1))}</option>`).join('')}</select> <span class="chip ${S.variantManual ? 'warn' : S.variantExact ? 'good' : 'warn'}">${S.variantManual ? 'انتخاب دستی؛ با رنگ صفحه تطبیق دهید' : S.variantExact ? 'مطابق رنگ صفحه' : 'رنگ دقیق مشخص نشد'}</span></div>`;
      h += `<div class="card">${chart(officialValid, loc, S.range)}<div class="muted">خط بنفش: تاریخچهٔ رسمی · نقطه‌های طلایی: ثبت محلی همین محصول و رنگ · نقطهٔ سبز: کمینه</div></div>`;
      if (stats) h += `<div class="grid2"><div class="m"><span>کمترین قیمت در بازهٔ انتخابی</span><b>${U.fmt(stats.min)}</b></div><div class="m"><span>بیشترین قیمت</span><b>${U.fmt(stats.max)}</b></div><div class="m"><span>میانه</span><b>${U.fmt(stats.median)}</b></div><div class="m"><span>بازهٔ دارای داده</span><b>${U.toFa(stats.span)} روز · ${U.toFa(stats.count)} روز</b></div></div><div class="muted" style="margin-top:6px">نقطه‌های رسمی: ${U.toFa(officialValid.length)} · ثبت‌های محلی: ${U.toFa(loc.length)} · دادهٔ رسمی ممکن است فقط حدود یک ماه را پوشش دهد؛ سابقهٔ محلی از این پس به‌مرور کامل‌تر می‌شود. روزهای خالی درون‌یابی نمی‌شوند.</div>`;
      else h += '<div class="card muted">این واریانت نقطهٔ قابل‌فروش ندارد.</div>';
    } else {
      if (loc.length) h += `<div class="card">${chart([], loc, S.range)}<div class="muted">این‌ها قیمت‌هایی هستند که افزونه برای همین محصول/واریانت ثبت کرده است.</div></div>`;
      if (!S.chartError && !S.chartLoading) h += '<div class="card muted">تاریخچهٔ رسمی هنوز دریافت نشده.</div>';
    }
    if (S.dk && S.dk.lowest30dOfficial) h += `<div class="card"><span class="muted">کمترین قیمت اعلامی دیجی‌کالا در ۳۰ روز اخیر</span><div class="pv">${U.fmt(S.dk.lowest30dOfficial)} تومان</div></div>`;
    return h;
  }
  const localOnly = () => { const p = Store.get().products[S.key], local = App.localHistoryPoints(); if (!p || !local.length) return ''; return `<div class="card"><b>نقاط ثبت‌شدهٔ محلی</b>${chart([], local, 365)}</div>`; };

  function tabInspectorContent() {
    const points = App.combinedHistoryPoints();
    const r = App.inspector(), T = {
      confirmed: 'کاهش قیمت نسبت به سابقه دیده شد',
      'rise-signal': 'نشانهٔ افزایش قیمت یا مرجع بالاتر دیده شد',
      insufficient: r.detail === 'no-drop' ? 'کاهش معناداری نسبت به سابقه دیده نشد' : 'برای نتیجه‌گیری داده کافی نیست'
    };
    const cf = { high: 'بالا', medium: 'متوسط', low: 'پایین', none: 'ندارد' }[r.confidence];
    const m=r.market||Analysis.inspectMarket(S.product?.price,S.offers);
    const mv={ 'below-median':'کمتر از میانهٔ نتایج','above-median':'بیشتر از میانهٔ نتایج','at-median':'برابر میانهٔ نتایج',insufficient:'هنوز دادهٔ کافی نیست' }[m.verdict];
    let h = `<div class="card"><b>بررسی همین جست‌وجو</b><div class="verdict v-${m.verdict==='below-median'?'confirmed':m.verdict==='above-median'?'rise-signal':'insufficient'}">${mv}<div class="muted" style="font-weight:400">${U.esc(m.note)}</div></div>${m.count?`<div class="grid2"><div class="m"><span>فروشندهٔ مستقل دقیق و موجود</span><b>${U.toFa(m.count)}</b></div><div class="m"><span>میانهٔ قیمت‌های فعلی</span><b>${U.fmt(m.median)} تومان</b></div><div class="m"><span>کمترین بین نتایج</span><b>${U.fmt(m.min)} تومان</b></div><div class="m"><span>قیمت همین صفحه</span><b>${m.current?U.fmt(m.current)+' تومان':'—'}</b></div></div>`:''}<div class="muted" style="margin-top:5px">این بررسی از پیشنهادهای همین نوبت استفاده می‌کند و سابقه یا واقعی‌بودن تخفیف را اثبات نمی‌کند.</div></div>`;
    h += `<div class="card"><b>روند تاریخی</b><div class="muted">${points.length?'تحلیل زیر به سابقهٔ قیمتی نیاز دارد.':'برای روند تاریخی هنوز دادهٔ کافی نیست؛ این موضوع مانع بررسی نتایج فعلی بالا نمی‌شود.'}</div></div>`;
    if (!points.length) return h;
    h += `<div class="verdict v-${r.verdict}">${T[r.verdict]}<div class="muted" style="font-weight:400">میزان اطمینان تحلیل: ${cf}</div></div>`;
    if (S.chart && S.chart.variants.length > 1) h += `<div class="card"><label class="muted">واریانت تاریخچه را با رنگ همین صفحه تطبیق دهید</label><div style="margin-top:5px"><select data-sel="variant">${S.chart.variants.map((x, i) => `<option value="${i}" ${i === S.variantIdx ? 'selected' : ''}>${U.esc(x.title || 'واریانت ' + (i + 1))}</option>`).join('')}</select> <span class="chip ${S.variantManual ? 'warn' : S.variantExact ? 'good' : 'warn'}">${S.variantManual ? 'انتخاب دستی' : S.variantExact ? 'تطبیق خودکار' : 'تطبیق نامطمئن'}</span></div></div>`;
    const n = r.numbers;
    if (n && n.baseline) h += `<div class="grid2"><div class="m"><span>قیمت پایه · میانهٔ داده‌های پیش از ۱۴ روز اخیر</span><b>${U.fmt(n.baseline)}</b></div><div class="m"><span>${S.product?.price > 0 ? 'قیمت فعلی صفحه' : 'آخرین قیمت ثبت‌شده'}</span><b>${U.fmt(n.current)}</b></div><div class="m"><span>تغییر نسبت به پایه</span><b>${U.fmtPct(n.realDropPct)}</b></div><div class="m"><span>تخفیف ادعایی</span><b>${n.claimedPct == null ? '—' : U.fmtPct(n.claimedPct)}</b></div><div class="m"><span>کمترین قیمت دوره</span><b>${U.fmt(n.min)}</b></div><div class="m"><span>بیشترین قیمت دوره</span><b>${U.fmt(n.max)}</b></div></div><div class="muted" style="margin-top:6px">آخرین نقطه: ${U.faDate(n.latest)} · ${U.toFa(n.ageDays)} روز پیش · ${U.toFa(n.baselinePoints || 0)} نقطه برای پایه</div>`;
    if (r.signals.length) h += `<div class="card"><b class="warn">نشانه‌ها</b><ul>${r.signals.map(s => `<li>${U.esc(s.text)}</li>`).join('')}</ul></div>`;
    h += `<div class="card muted"><b>روش کار و محدودیت‌ها</b><ul><li>قیمت پایه، میانهٔ قیمت‌های قابل‌فروشِ ثبت‌شده تا ۱۴ روز پیش از آخرین داده است؛ حداقل ۱۰ نقطه در ۲۱ روز و ۵ نقطه برای پایه لازم است.</li><li>بازرس جهش بیش از ۸٪ پیش از دورهٔ اخیر و اختلاف مرجع/تخفیف ادعایی را علامت می‌زند. این‌ها نشانه‌اند، نه اثبات تخلف.</li><li>قیمت فروشنده، موجودی یا گارانتی ممکن است عوض شده باشد؛ دادهٔ قدیمی یا واریانت نامطمئن نتیجهٔ قطعی نمی‌دهد.</li></ul></div>`;
    if (r.reasons.length) h += `<div class="card muted"><ul>${r.reasons.map(x => `<li>${U.esc(x)}</li>`).join('')}</ul></div>`;
    return h;
  }

  function tabWatchContent() {
    const db = Store.get(), cur = S.key && db.products[S.key]; let h = '';
    if (cur) h += `<div class="card"><label class="ck"><input type="checkbox" data-ck="watch" ${cur.watch ? 'checked' : ''}>این محصول را در واچ‌لیست نگه دار</label><div class="row" style="margin-top:6px"><span class="muted">قیمت هدف (تومان)</span><span><input type="number" id="tgt" min="0" value="${cur.target || ''}"> <button class="btn" data-act="setTarget">ثبت</button></span></div></div>`;
    const list = Object.values(db.products).filter(p => p.watch);
    h += list.length ? list.map(p => { const first = p.local[0], ch = first && p.lastPrice ? (p.lastPrice - first.p) / first.p * 100 : null; const hit = p.target > 0 && p.lastPrice <= p.target;
      return `<div class="card"><div class="row"><b style="font-size:12px">${U.esc((p.title || p.key).slice(0, 60))}</b><button class="btn sec" data-rm="${U.esc(p.key)}">حذف</button></div><div class="row"><span class="pv">${U.fmt(p.lastPrice)}</span><span class="${hit ? 'good' : 'muted'}">${p.target ? 'هدف ' + U.fmt(p.target) + (hit ? ' ✓ رسیده' : '') : 'بدون هدف'}</span></div><div class="muted">آخرین ثبت: ${p.lastTs ? new Date(p.lastTs).toLocaleString('fa-IR') : '—'} (${U.esc(p.lastSource || '')})${ch != null ? ' · تغییر از اولین ثبت: ' + U.fmtPct(ch) : ''} · <a style="color:var(--acc)" href="${U.esc(p.url)}" target="_blank" rel="noopener">باز کردن</a></div></div>`; }).join('') : '<div class="card muted">واچ‌لیست خالی است.</div>';
    h += `<div class="btns"><button class="btn sec" data-act="checkNow">بررسی همین حالا</button></div><div class="muted">هشدار فقط وقتی بررسی می‌شود که حداقل یک تب با این افزونه باز باشد (محدودیت Userscript). بررسی خودکار فقط برای محصولات دیجی‌کالا با واریانت مشخص قیمت زنده می‌گیرد؛ برای سایر سایت‌ها آخرین قیمتِ ثبت‌شده هنگام بازدید ملاک است.</div>`;
    return h;
  }

  function tabSettings() {
    const st = Store.get().settings; let h = '';
    h += `<div class="card"><label>پوسته <select data-sel="theme"><option value="system" ${st.theme==='system'?'selected':''}>پیروی از سیستم</option><option value="light" ${st.theme==='light'?'selected':''}>روشن</option><option value="dark" ${st.theme==='dark'?'selected':''}>تیره</option></select></label><label class="ck"><input type="checkbox" data-set="snap" ${st.snap ? 'checked' : ''}>چسبیدن به لبه‌های صفحه هنگام جابه‌جایی</label><label class="ck"><input type="checkbox" data-set="productPageOnly" ${st.productPageOnly ? 'checked' : ''}>نمایش فقط در صفحهٔ محصول</label></div>`;
    h += `<div class="card"><b>منابع قیمت</b><div class="muted">ترب، باسلام و ایمالز با درخواست مستقیمِ فقط‌خواندنی از پس‌زمینهٔ افزونه بررسی می‌شوند؛ دادهٔ باسلام و ایمالز از endpointهای وب‌سایتشان است و ممکن است تغییر کند. زمان دریافت با زمان به‌روزرسانی‌ای که منبع گزارش می‌کند جدا نمایش داده می‌شود.</div><div class="muted" style="margin-top:5px">میانبر پنل: Alt+Shift+G</div></div>`;
    h += `<div class="card"><b>هشدار قیمت</b><label class="ck"><input type="checkbox" data-set="alertsEnabled" ${st.alerts.enabled ? 'checked' : ''}>فعال</label><div class="row"><span class="muted">فاصلهٔ بررسی (دقیقه، حداقل ۱۵)</span><input type="number" id="ival" min="15" value="${st.alerts.intervalMin}" style="width:80px"></div></div>`;
    h += `<div class="card"><b>داده‌ها</b><div class="btns"><button class="btn sec" data-act="expCsv">خروجی CSV</button><button class="btn sec" data-act="expJson">خروجی JSON</button><button class="btn sec" data-act="impCsv">ورود CSV</button><button class="btn bad" data-act="clearProd">پاک‌کردن تاریخچهٔ محلی این محصول</button><button class="btn bad" data-act="clearAll">پاک‌کردن همه</button></div><input type="file" id="file" accept=".csv" style="display:none"></div>`;
    return h;
  }

  function tabLog() {
    const legacy = ['ghpro12-host', 'ghafel-pc-btn', 'ghafel-pc-panel'].filter(id => document.getElementById(id));
    let h = legacy.length ? `<div class="banner">نسخه‌های قدیمی هم‌زمان فعال‌اند (${legacy.join('، ')}). در Tampermonkey آن‌ها را غیرفعال کنید تا فقط یک پنل بماند.</div>` : '';
    h += `<div class="card muted">نسخه ۱۵.۴.۴ · محصول: ${U.esc(S.key)} · منبع قیمت: ${U.esc((S.product || {}).priceSource || '—')}${(S.product || {}).priceNote ? ' · ' + U.esc(S.product.priceNote) : ''}</div>`;
    h += `<div class="card log">${Log.all().slice(-60).reverse().map(e => `<div class="${e.level === 'error' ? 'e' : e.level === 'warn' ? 'w' : ''}">${new Date(e.t).toLocaleTimeString('en-GB')} [${U.esc(e.scope)}] ${U.esc(e.msg)}</div>`).join('') || 'بدون رویداد'}</div>`;
    return h;
  }

  function tabNotes() { const n=S.key?LocalTools.note(S.key):''; return `<div class="card"><b>یادداشت این کالا</b><div class="muted">این یادداشت روی همین مرورگر ذخیره و با شناسهٔ همین محصول نگهداری می‌شود.</div><textarea id="noteText" rows="7" style="width:100%;margin-top:8px;resize:vertical">${U.esc(n)}</textarea><div class="btns"><button class="btn" data-act="saveNote">ذخیره</button><button class="btn sec" data-act="deleteNote">پاک‌کردن یادداشت</button><button class="btn sec" data-act="exportNotes">خروجی یادداشت‌ها</button><button class="btn sec" data-act="importNotes">بازیابی یادداشت‌ها</button></div><input type="file" id="noteFile" accept=".json,application/json" style="display:none"></div>`; }
  const viewNav=(items,active)=>`<nav class="tabs" style="padding:0 0 8px;margin-bottom:8px">${items.map(([k,l])=>`<button class="tab ${active===k?'on':''}" data-view="${k}">${l}</button>`).join('')}</nav>`;
  function tabHistory(){const view=S.historyView||'market';return viewNav([['market','بازرس نتایج فعلی'],['history','تاریخچهٔ قیمت']],view)+(view==='history'?tabHistoryContent():tabInspectorContent());}
  function tabWatch(){const view=S.followView||'watch';return viewNav([['watch','پیگیری قیمت'],['notes','یادداشت کالا']],view)+(view==='notes'?tabNotes():tabWatchContent());}
  function tabTools(){const view=S.toolsView||'basket';return viewNav([['basket','سبد خرید'],['share','اشتراک و گزارش'],['log','عیب‌یابی']],view)+({basket:tabBasket,share:tabShare,log:tabLog}[view]||tabBasket)();}
  async function copyText(text) {
    if (navigator.clipboard?.writeText) { try { await navigator.clipboard.writeText(String(text)); return true; } catch {} }
    const box=document.createElement('textarea'); box.value=String(text); box.setAttribute('readonly',''); box.style.cssText='position:fixed;left:-10000px;top:0;opacity:0';
    document.documentElement.appendChild(box); box.focus(); box.select(); let ok=false;
    try { ok=!!document.execCommand?.('copy'); } finally { box.remove(); }
    if(!ok) throw new Error('کپی خودکار در این مرورگر در دسترس نیست؛ متن را انتخاب و دستی کپی کنید');
    return true;
  }
  function tabShare() { return `<div class="card"><b>اشتراک‌گذاری نتیجه</b><div class="muted">کارت از نتیجهٔ مقایسهٔ فعلی ساخته می‌شود. قیمت‌ها و موجودی را پیش از خرید در فروشگاه بررسی کنید.</div><div class="btns"><button class="btn" data-act="sharePng">ساخت و دانلود کارت PNG</button><button class="btn sec" data-act="copyShare">کپی متن و لینک</button><button class="btn sec" data-act="shareSystem">اشتراک‌گذاری سیستم</button></div></div><div class="card"><b>گزارش خطا</b><label>نوع گزارش <select id="reportType"><option>قیمت اشتباه</option><option>تطبیق اشتباه</option><option>لینک خراب</option><option>ایراد رابط</option></select></label><textarea id="reportText" rows="9" style="width:100%;margin-top:8px;resize:vertical">${U.esc(LocalTools.reportText({product:S.product,offers:S.offers,sources:S.sources,errorType:S.reportType||'قیمت اشتباه'}))}</textarea><div class="btns"><button class="btn sec" data-act="copyReport">کپی گزارش</button><button class="btn sec" data-act="downloadReport">دانلود TXT</button><a class="btn sec" href="https://t.me/RealMahdi_a" target="_blank" rel="noopener noreferrer">صفحهٔ پشتیبانی</a></div><div class="muted">ارسال خودکار انجام نمی‌شود. گزارش فقط پس از بازبینی و اقدام خودتان کپی یا ذخیره می‌شود؛ کوکی و اطلاعات ورود جمع‌آوری نمی‌شوند.</div></div>`; }
  function tabBasket() { const c=Store.get().cart||{items:[],shipping:{}}, s=LocalTools.basketSummary(c); let h=`<div class="btns"><button class="btn" data-act="addCart" ${S.offers.length?'':'disabled'}>افزودن کالای فعلی (${U.toFa(S.offers.length)} پیشنهاد)</button></div>`;
    if(!s.itemCount) return h+'<div class="card muted">سبد خالی است. برای افزودن کالا ابتدا نتیجهٔ واقعی مقایسه را دریافت کنید.</div>';
    h+=c.items.map(i=>`<div class="card"><div class="row"><b>${U.esc(i.title||i.key)}</b><button class="btn sec" data-cart-rm="${U.esc(i.key)}">حذف</button></div><div class="row"><label>تعداد <input type="number" min="1" max="99" value="${i.qty}" data-cart-qty="${U.esc(i.key)}" style="width:75px"></label><span class="muted">${U.toFa(i.offers.filter(o=>o.matchLevel!=='low').length)} پیشنهاد ذخیره‌شده</span></div></div>`).join('');
    h+='<div class="card"><b>هزینهٔ ارسال هر فروشگاه (یک‌بار برای سفارش)</b><div class="muted">هزینه را دستی وارد کنید؛ اگر خالی بماند، جمع نهایی آن فروشگاه نامشخص است. شرط ارسال رایگان را هم می‌توانید ثبت کنید.</div>';
    h+=s.results.map(r=>`<div class="card"><b>${U.esc(r.seller)}</b><div class="row"><label>ارسال <input type="number" min="0" placeholder="نامشخص" value="${U.esc(c.shipping?.[r.key]?.cost??'')}" data-ship="${U.esc(r.key)}" data-ship-field="cost" style="width:95px"></label><label>رایگان از <input type="number" min="0" placeholder="اختیاری" value="${U.esc(c.shipping?.[r.key]?.freeAbove??'')}" data-ship="${U.esc(r.key)}" data-ship-field="freeAbove" style="width:100px"></label></div><div>${r.complete?`جمع قیمت کالاها: <b>${U.fmt(r.goods)}</b> · ${r.shipping==null?'جمع قیمت کالاها؛ ارسال نامشخص':`ارسال ${U.fmt(r.shipping)} · جمع سفارش ${U.fmt(r.total)}`}`:`سبد کامل نیست (${U.toFa(r.coverage)} از ${U.toFa(s.itemCount)} کالا)`}</div><div class="muted">منابع: ${U.esc(r.sources.join('، '))}</div>${r.lines.filter(x=>x.offer?.sellerUrl).map(x=>`<div class="muted">${U.esc(x.title)} · تعداد ${U.toFa(x.qty)} · <a href="${U.esc(x.offer.sellerUrl)}" target="_blank" rel="noopener noreferrer">لینک خرید ↗</a></div>`).join('')}</div>`).join('');
    h+='</div>';
    h+=`<div class="card"><b>خرید چندفروشگاهی</b><div>جمع قیمت کالاها: <b>${s.allItemsHaveOffer?U.fmt(s.splitGoods):'سبد ناقص است'}</b> · هزینهٔ ارسال بین فروشگاه‌ها نامشخص است.</div>${c.items.map(i=>{const o=i.offers.filter(x=>x.price>0&&x.matchLevel==='high').sort((a,b)=>a.price-b.price)[0];return `<div class="muted">${U.esc(i.title)} · ${o?`${U.fmt(o.price)} × ${U.toFa(i.qty)} در ${U.esc(o.seller)} ${o.sellerUrl?`· <a href="${U.esc(o.sellerUrl)}" target="_blank" rel="noopener noreferrer">لینک خرید ↗</a>`:''}`:'برای این کالا پیشنهاد دقیق نیست'}</div>`}).join('')}${s.completeStores.length?`<div class="muted">فروشگاه‌هایی که همهٔ کالاها را دارند: ${s.completeStores.map(x=>`${U.esc(x.seller)} (${x.total==null?'ارسال نامشخص':U.fmt(x.total)})`).join('، ')}</div>`:'<div class="muted">هیچ فروشگاهی همهٔ کالاهای سبد را پوشش نمی‌دهد.</div>'}</div>`; return h; }
  const TABS = [['compare', 'مقایسه'], ['history', 'بررسی قیمت'], ['watch', 'پیگیری'], ['tools', 'ابزارها'], ['settings', 'تنظیمات']];
  let countdownTimer = null;
  function scheduleCountdownTick() { if (countdownTimer) return; countdownTimer = setTimeout(() => { countdownTimer = null; if (S.tab === 'history' && S.historyView==='history') render(); }, 1000); }
  function render() {
    if (!root) return; const st = Store.get().settings, p = S.product || {};
    const pn = $('#panel'); if (!pn) return;
    pn.classList.toggle('wide', !!st.wide);
    if (st.size) { pn.style.width = st.size.w + 'px'; pn.style.height = st.size.h + 'px'; pn.style.maxHeight = 'none'; } else { pn.style.width = pn.style.height = pn.style.maxHeight = ''; }
    $('.wrap').className = 'wrap ' + (['light','dark','system'].includes(st.theme) ? st.theme : 'system');
    $('#name').textContent = Extract.coreTitle(p.title) || p.title || 'نام محصول شناسایی نشد';
    $('#name').setAttribute('title', p.title || '');
    $('#price').innerHTML = p.price ? `${U.fmt(p.price)} <small>تومان · ${U.esc(p.priceSource || '')}</small>` : '<span class="warn" style="font-size:16px">قیمت شناسایی نشد — «ثبت دستی قیمت»</span>';
    const dk = S.dk && S.dk.chosen;
    $('#meta').innerHTML = [p.oldPrice ? `قبل از تخفیف: <s>${U.fmt(p.oldPrice)}</s>` : '', p.seller ? 'فروشنده: ' + U.esc(p.seller) : '', p.warranty ? 'گارانتی: ' + U.esc(p.warranty) : '', dk && S.dk.lowest30dOfficial ? 'کمینهٔ ۳۰روزهٔ اعلامی دیجی‌کالا: ' + U.fmt(S.dk.lowest30dOfficial) : ''].filter(Boolean).join(' · ');
    $('#tabs').innerHTML = TABS.map(([k, l]) => `<button class="tab ${S.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('');
    const body = { compare: tabCompare, history: tabHistory, watch: tabWatch, tools:tabTools, settings: tabSettings }[S.tab]();
    const keep = $('#body').scrollTop;
    const tamper = (typeof CreditGuard !== 'undefined' && CreditGuard.isOk() === false)
      ? '<div class="banner" style="background:rgba(248,113,113,.15);border-color:var(--bad);color:var(--bad)"><b>این نسخه تغییر داده شده و اعتبار سازندگان حذف/تغییر کرده است.</b> نسخهٔ اصلی: <a style="color:inherit" href="https://t.me/RealMahdi_a" target="_blank" rel="noopener noreferrer">t.me/RealMahdi_a</a></div>' : '';
    $('#body').innerHTML = tamper + (S.banner ? `<div class="banner">${U.esc(S.banner)}</div>` : '') + body;
    $('#body').scrollTop = keep;
  }

  function applyPos() {
    const pos = Store.get().settings.pos || { right: 16, bottom: 16 };
    const vw = innerWidth, vh = innerHeight; const r = host.getBoundingClientRect();
    let { left, top } = pos.left != null ? pos : { left: vw - (r.width || 150) - pos.right, top: vh - (r.height || 40) - pos.bottom };
    left = Math.min(Math.max(4, left), Math.max(4, vw - (r.width || 150) - 4)); top = Math.min(Math.max(4, top), Math.max(4, vh - (r.height || 40) - 4));
    host.style.left = left + 'px'; host.style.top = top + 'px'; host.style.right = 'auto'; host.style.bottom = 'auto';
  }
  function setOpen(o) {
    const st = Store.get().settings; st.open = o; Store.save();
    $('#panel').classList.toggle('open', o); $('#pill').style.display = o ? 'none' : 'inline-flex';
    if (o) { App.refreshProduct(); } requestAnimationFrame(applyPos);
  }

  function snapToEdges() {
    if (!Store.get().settings.snap) return; const r = host.getBoundingClientRect(), M = 8, T = 24, vw = innerWidth, vh = innerHeight;
    let l = r.left, t = r.top;
    if (l < T) l = M; else if (vw - r.right < T) l = vw - r.width - M;
    if (t < T) t = M; else if (vh - r.bottom < T) t = vh - r.height - M;
    host.style.left = Math.max(0, l) + 'px'; host.style.top = Math.max(0, t) + 'px';
  }
  function bind() {
    const hdr = $('header'), pill = $('#pill');
    function makeDraggable(el, { ignore, onTap }) {
      let drag = null;
      el.addEventListener('pointerdown', e => { if (ignore && e.target.closest(ignore)) return; const r = host.getBoundingClientRect(); drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false }; try { el.setPointerCapture(e.pointerId); } catch {} });
      el.addEventListener('pointermove', e => {
        if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return; drag.moved = true;
        const r = host.getBoundingClientRect(), w = r.width || 150, h = r.height || 40;
        host.style.left = Math.min(Math.max(0, e.clientX - drag.dx), Math.max(0, innerWidth - w)) + 'px'; host.style.top = Math.min(Math.max(0, e.clientY - drag.dy), Math.max(0, innerHeight - h)) + 'px'; host.style.right = host.style.bottom = 'auto';
      });
      el.addEventListener('pointerup', () => {
        if (!drag) return; const d = drag; drag = null;
        if (d.moved) { snapToEdges(); const r = host.getBoundingClientRect(); Store.get().settings.pos = { left: r.left, top: r.top }; Store.save(); } else if (onTap) onTap();
      });
      el.addEventListener('pointercancel', () => { drag = null; });
    }
    makeDraggable(hdr, { ignore: '.x' }); makeDraggable(pill, { onTap: () => setOpen(true) });
    $('#wide').onclick = () => { const st = Store.get().settings; st.wide = !st.wide; st.size = null; Store.save(); render(); requestAnimationFrame(applyPos); };
    const rs = $('#rs'); let rz = null;
    rs.addEventListener('pointerdown', e => { e.stopPropagation(); const r = $('#panel').getBoundingClientRect(); rz = { l: r.left, t: r.top }; try { rs.setPointerCapture(e.pointerId); } catch {} });
    rs.addEventListener('pointermove', e => { if (!rz) return; const w = Math.min(Math.max(320, e.clientX - rz.l), innerWidth - rz.l - 4), h = Math.min(Math.max(300, e.clientY - rz.t), innerHeight - rz.t - 4); const st = Store.get().settings; st.size = { w: Math.round(w), h: Math.round(h) }; const pn = $('#panel'); pn.style.width = st.size.w + 'px'; pn.style.height = st.size.h + 'px'; pn.style.maxHeight = 'none'; });
    rs.addEventListener('pointerup', () => { if (rz) { rz = null; Store.save(); } });
    rs.addEventListener('dblclick', () => { Store.get().settings.size = null; Store.save(); render(); });
    $('#body').addEventListener('scroll', () => { const t = $('#body').scrollTop, pn = $('#panel'); if (t > 60) pn.classList.add('compact'); else if (t < 8) pn.classList.remove('compact'); });
    $('#min').onclick = () => setOpen(false); $('#close').onclick = () => { Store.get().settings.open = false; Store.save(); host.style.display = 'none'; };
    root.addEventListener('click', async e => {
      const t = e.target.closest('[data-tab],[data-view],[data-act],[data-range],[data-rm],[data-cart-rm]'); if (!t) return; const db = Store.get();
      if (t.dataset.tab) { S.tab = t.dataset.tab; db.settings.tab = S.tab; Store.save(); if (S.tab === 'history' && S.historyView==='history' && !S.chart && !S.chartLoading) App.loadHistory(); return render(); }
      if (t.dataset.view) { const v=t.dataset.view; if(['market','history'].includes(v)){S.historyView=v;db.settings.historyView=v;if(v==='history'&&!S.chart&&!S.chartLoading)App.loadHistory();} else if(['watch','notes'].includes(v)){S.followView=v;db.settings.followView=v;} else if(['basket','share','log'].includes(v)){S.toolsView=v;db.settings.toolsView=v;} Store.save(); return render(); }
      if (t.dataset.range) { S.range = +t.dataset.range; return render(); }
      if (t.dataset.rm) { const p = db.products[t.dataset.rm]; if (p) p.watch = false; Store.save(); return render(); }
      if (t.dataset.cartRm) { LocalTools.removeCart(t.dataset.cartRm); return render(); }
      const a = t.dataset.act;
      if (a === 'compare') App.runCompare();
      else if (a === 'toggleTable') { S.table = !S.table; db.settings.table = S.table; Store.save(); render(); }
      else if (a === 'manualSearch') { S.manualQuery = ($('#q').value || '').trim(); App.runCompare(S.manualQuery ? { query: S.manualQuery } : {}); }
      else if (a === 'toggleAll') { S.showAll = !S.showAll; render(); }
      else if (a === 'reread') App.refreshProduct();
      else if (a === 'manual') { const v = Number(U.digits(prompt('قیمت فعلی محصول (تومان):', '') || '').replace(/\D/g, '')); if (v > 0) App.setManualPrice(v); }
      else if (a === 'reloadHistory') App.loadHistory();
      else if (a === 'setTarget') { const v = Number(U.digits($('#tgt').value).replace(/\D/g, '')); const p = Store.touchProduct(S.key); p.target = v > 0 ? v : null; if (v > 0) p.watch = true; Store.save(); render(); }
      else if (a === 'checkNow') { const r = await Alerts.checkAll(true); S.banner = `بررسی انجام شد: ${U.toFa(r.checked)} محصول، ${U.toFa(r.fired)} هشدار`; render(); }
      else if (a === 'expCsv') Exporter.download(`ghafel-${S.key.replace(/[^\w.-]+/g, '_')}.csv`, Exporter.csvFor(S.key, Analysis.valid(App.historyPoints())));
      else if (a === 'expJson') Exporter.download('ghafel-pro13-export.json', Exporter.jsonAll({ chart: S.chart }), 'application/json');
      else if (a === 'impCsv') $('#file').click();
      else if (a === 'saveNote') { LocalTools.saveNote(S.key, $('#noteText')?.value || ''); S.banner='یادداشت این محصول ذخیره شد.'; render(); }
      else if (a === 'deleteNote') { LocalTools.saveNote(S.key, ''); S.banner='یادداشت این محصول پاک شد.'; render(); }
      else if (a === 'exportNotes') Exporter.download('takhfifsanj-notes.json', LocalTools.exportNotes(), 'application/json');
      else if (a === 'importNotes') $('#noteFile').click();
      else if (a === 'addCart') { const ok=LocalTools.addToCart(S.product,S.offers,1); S.banner=ok?'کالا با پیشنهادهای دریافت‌شده به سبد اضافه شد.':'برای افزودن، ابتدا مقایسهٔ دارای پیشنهاد را اجرا کنید.'; render(); }
      else if (a === 'copyReport') { try { await copyText($('#reportText').value); S.banner='گزارش ویرایش‌شده کپی شد.'; } catch (er) { $('#reportText').focus(); $('#reportText').select(); S.banner=er.message; } render(); }
      else if (a === 'downloadReport') Exporter.download('takhfifsanj-report.txt', $('#reportText').value, 'text/plain');
      else if (a === 'sharePng' || a === 'copyShare' || a === 'shareSystem') { try { const card=await LocalTools.shareCard(S.product,S.offers); if(a==='sharePng') { Exporter.download('takhfifsanj-share.png',card.blob,'image/png'); S.banner='کارت PNG دانلود شد.'; render(); } else if(a==='copyShare') { await copyText(card.text); S.banner='متن و لینک نتیجه کپی شد.'; render(); } else if(navigator.share && typeof File==='function') { try { await navigator.share({title:'تخفیف‌سنج',text:card.text,files:[new File([card.blob],'takhfifsanj.png',{type:'image/png'})]}); S.banner='کارت برای اشتراک‌گذاری آماده شد.'; } catch { await copyText(card.text); S.banner='اشتراک‌گذاری تصویر در دسترس نبود؛ متن و لینک کپی شد.'; } render(); } else { await copyText(card.text); S.banner='اشتراک‌گذاری سیستمی پشتیبانی نمی‌شود؛ متن و لینک کپی شد.'; render(); } } catch(er) { S.banner='ساخت/اشتراک کارت ناموفق: '+er.message; render(); } }
      else if (a === 'clearProd') { if (confirm('تاریخچهٔ محلی این محصول پاک شود؟')) { Store.touchProduct(S.key).local = []; Store.save(); render(); } }
      else if (a === 'clearAll') { if (confirm('همهٔ داده‌ها و تنظیمات افزونه پاک شود؟')) { Store.reset(); render(); } }
    });
    root.addEventListener('input', e => { if (e.target.id === 'q') S.manualQuery = e.target.value; });
    root.addEventListener('keydown', e => { if (e.target.id === 'q' && e.key === 'Enter') { e.preventDefault(); S.manualQuery = e.target.value.trim(); App.runCompare(S.manualQuery ? { query: S.manualQuery } : {}); } });
    root.addEventListener('change', e => {
      const t = e.target, st = Store.get().settings;
      if (t.dataset.sel === 'cand') { App.pickCandidate(t.value); return; }
      else if (t.dataset.sel === 'theme') { st.theme=t.value; Store.save(); }
      else if (t.dataset.sel === 'sort') S.sort = t.value; else if (t.dataset.sel === 'variant') { S.variantIdx = +t.value; S.variantManual = true; }
      else if (t.dataset.ck === 'trusted') S.trustedOnly = t.checked;
      else if (t.dataset.ck === 'watch') { Store.touchProduct(S.key).watch = t.checked; Store.save(); }
      else if (t.dataset.set === 'theme') { st.theme = t.checked ? 'light' : 'dark'; Store.save(); }
      else if (t.dataset.set === 'snap') { st.snap = t.checked; Store.save(); }
      else if (t.dataset.set === 'productPageOnly') { st.productPageOnly = t.checked; Store.save(); }
      else if (t.dataset.set === 'alertsEnabled') { st.alerts.enabled = t.checked; Store.save(); }
      else if (t.dataset.src) { st.sources[t.dataset.src] = t.checked; Store.save(); }
      else if (t.id === 'okalaLat') { st.okalaLat = String(t.value || '').trim(); Store.save(); }
      else if (t.id === 'okalaLon') { st.okalaLon = String(t.value || '').trim(); Store.save(); }
      else if (t.id === 'ival') { st.alerts.intervalMin = Math.max(15, Number(U.digits(t.value)) || 60); Store.save(); }
      else if (t.dataset.cartQty) { LocalTools.setQty(t.dataset.cartQty,t.value); }
      else if (t.dataset.ship) { const c=Store.get().cart ||= {items:[],shipping:{}}; c.shipping[t.dataset.ship] ||= {cost:'',freeAbove:''}; c.shipping[t.dataset.ship][t.dataset.shipField]=t.value; Store.save(); }
      else if (t.id === 'reportType') { S.reportType=t.value; const box=$('#reportText'); if(box) box.value=LocalTools.reportText({product:S.product,offers:S.offers,sources:S.sources,errorType:S.reportType}); }
      else if (t.id === 'file' && t.files[0]) { t.files[0].text().then(tx => { try { const n = Exporter.importLocal(S.key, Exporter.parseCsv(tx)); S.banner = `${U.toFa(n)} نقطه وارد شد (به‌عنوان دادهٔ محلی)`; } catch (er) { S.banner = 'ورود CSV ناموفق: ' + er.message; } render(); }); return; }
      else if (t.id === 'noteFile' && t.files[0]) { t.files[0].text().then(tx=>{try{const n=LocalTools.importNotes(tx);S.banner=`${U.toFa(n)} یادداشت بازیابی شد.`;}catch(er){S.banner='بازیابی یادداشت ناموفق: '+er.message;}render();}); return; }
      render();
    });
  }

  function mount() {
    if (document.getElementById(HOST_ID)) return;           // the single-panel guarantee
    S = App.state; const savedTab=Store.get().settings.tab||'compare'; S.tab=({inspect:'history',notes:'watch',share:'tools',basket:'tools',log:'tools'})[savedTab]||savedTab; S.historyView=savedTab==='inspect'?'market':(Store.get().settings.historyView||'market'); S.followView=savedTab==='notes'?'notes':(Store.get().settings.followView||'watch'); S.toolsView=({share:'share',basket:'basket',log:'log'})[savedTab]||Store.get().settings.toolsView||'basket'; S.table = !!Store.get().settings.table; host = document.createElement('div'); host.id = HOST_ID; document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><div class="wrap system"><button id="pill" title="تخفیف‌سنج — بکشید تا جابه‌جا شود (Alt+Shift+G)">⚡ تخفیف‌سنج</button>
      <section id="panel"><header><div class="brand">تخفیف‌سنج</div><button class="x x3" id="wide" title="عریض/باریک">⇔</button><button class="x x2" id="min" title="جمع‌کردن">–</button><button class="x" id="close" title="بستن">×</button></header>
      <div class="hero"><div class="name" id="name"></div><div class="price" id="price"></div><div class="meta" id="meta"></div></div>
      <nav class="tabs" id="tabs"></nav><div class="body" id="body"></div><div id="rs" title="تغییر اندازه (دابل‌کلیک: بازنشانی)"></div><div class="foot"><div class="credit primary-links"><a class="cr site" href="https://aqilistudio.ir/" target="_blank" rel="noopener noreferrer" title="دریافت آخرین نسخه و آموزش">سایت · نسخه و آموزش ↗</a><a class="cr donate" href="https://daramet.com/realmahdi" target="_blank" rel="noopener noreferrer" title="حمایت از توسعهٔ تخفیف‌سنج">حمایت از تخفیف‌سنج ↗</a></div><div class="foot-credits"><a class="credit-card creator" href="https://t.me/RealMahdi_a" target="_blank" rel="noopener noreferrer" title="سازنده و توسعه‌دهندهٔ نسخهٔ فعلی"><span>سازنده و توسعه‌دهنده</span><strong>@RealMahdi_a ↗</strong></a><a class="credit-card idea" href="https://t.me/GHAFEL_com" target="_blank" rel="noopener noreferrer" title="ایده و موتور اولیه"><span>ایده و موتور اولیه</span><strong>@GHAFEL_com ↗</strong></a></div><div class="trustline"><span class="trust-dot"></span>مورد اعتماد بیش از ۶٬۴۰۰ نفر تا امروز</div><div class="foot-note">زمان دریافت از زمان ثبت قیمت جداست</div></div></section></div>`;
    bind(); App.on(render); render(); requestAnimationFrame(applyPos);
    addEventListener('resize', applyPos);
    if (Store.get().settings.open) setOpen(true);
  }
  const toggle = () => {
    if (!host) return false;
    if (host.style.display === 'none') { host.style.display = ''; setOpen(true); return true; }
    setOpen(!$('#panel').classList.contains('open')); return true;
  };
  const unmount = () => { const h = document.getElementById(HOST_ID); if (h) h.remove(); host = root = null; };
  return { mount, unmount, render, setOpen, toggle, HOST_ID };
})();


// ---- 14-local-tools.js ----
/* ===== Local tools: personal notes, transparent reports, share cards and basket math ===== */
const LocalTools = (() => {
  const db = () => Store.get();
  const exactOffer=o=>o&&o.matchLevel==='high'&&!(o.flags||[]).some(f=>['partial-model','no-model-code','low-coverage','suspicious','model-mismatch','spec-mismatch','ambiguous-spec','variant-unconfirmed','condition-mismatch'].includes(f));
  function note(key) { return String(db().products[key]?.note || ''); }
  function saveNote(key, value) { const p = Store.touchProduct(key); p.note = String(value || '').slice(0, 10000); Store.save(); return p.note; }
  function exportNotes() {
    const notes = Object.values(db().products).filter(p => p.note).map(p => ({ key:p.key, title:p.title, url:p.url, note:p.note }));
    return JSON.stringify({ app:'تخفیف‌سنج', type:'notes', exportedAt:new Date().toISOString(), notes }, null, 2);
  }
  function importNotes(text) {
    const x = JSON.parse(text); if (!x || !Array.isArray(x.notes)) throw new Error('ساختار فایل یادداشت معتبر نیست');
    let count=0;
    for (const n of x.notes) if (n && typeof n.key==='string' && typeof n.note==='string') { const p=Store.touchProduct(n.key,{title:String(n.title||''),url:String(n.url||'')}); p.note=n.note.slice(0,10000); count++; }
    Store.save(); return count;
  }
  function mergeOffers(offers) {
    const out=new Map();
    for (const raw of offers||[]) {
      // These offers have already been matched against the same page product.
      // IDs/titles differ between Torob, Basalam and Emalls, so including them
      // here prevents the very cross-source duplicate we want to collapse.
      // Strip generic shop/category prefixes to reconcile common display-name variants.
      const seller=String(raw.seller||raw.sellerKey||'').trim().toLowerCase()
        .replace(/^merchant:/,'').replace(/^(?:فروشگاه|فروشنده|غرفه|shop|store)\s*/,'')
        .replace(/^اسباب\s*بازی\s*/,'').replace(/[\s\u200c\-_.،,]+/g,'');
      const key=[seller,Number(raw.price)||0].join('|');
      const old=out.get(key);
      const provenance=o=>({sourceId:o.sourceId,productId:o.productId||'',seller:o.seller||'',sellerUrl:o.sellerUrl||'',price:o.price,ts:o.ts,retrievedAt:o.retrievedAt||null,priceRecordedAt:o.priceRecordedAt||null,priceTimeLabel:o.priceTimeLabel||'',dataSource:o.dataSource||o.sourceId,matchTitle:o.matchTitle||'',matchLevel:o.matchLevel||'',matchConfidence:o.matchConfidence??null});
      if (!old) out.set(key,{...raw,sources:[raw.sourceId],sourceRecords:[provenance(raw)]});
      else {
        old.sources=[...new Set([...(old.sources||[old.sourceId]),raw.sourceId])];
        old.sourceRecords=[...(old.sourceRecords||[provenance(old)]),provenance(raw)];
        if ((raw.matchConfidence||0)>(old.matchConfidence||0)) { const sources=old.sources,sourceRecords=old.sourceRecords; Object.assign(old,raw,{sources,sourceRecords}); }
      }
    }
    return [...out.values()];
  }
  function addToCart(product, offers, qty=1) {
      if (!product?.key || !(offers||[]).some(o=>o.price>0 && exactOffer(o))) return false;
    const d=db(); d.cart ||= {items:[],shipping:{}}; const cart=d.cart;
    const item=cart.items.find(x=>x.key===product.key);
    if (item) { item.qty=Math.max(1,Math.min(99,Number(item.qty||1)+Number(qty||1))); item.offers=mergeOffers(offers); item.title=product.title; item.url=product.url; }
    else cart.items.push({key:product.key,title:product.title,url:product.url,qty:Math.max(1,Math.min(99,Number(qty)||1)),offers:mergeOffers(offers).filter(o=>exactOffer(o))});
    Store.save(); return true;
  }
  function removeCart(key) { const c=db().cart ||= {items:[],shipping:{}}; c.items=c.items.filter(x=>x.key!==key); Store.save(); }
  function setQty(key, qty) { const x=(db().cart?.items||[]).find(i=>i.key===key); if(x) x.qty=Math.max(1,Math.min(99,Number(qty)||1)); Store.save(); }
  function sellerKey(o) { return String(o.sellerKey||o.seller||'').trim().toLowerCase(); }
  const sourceLabel=id=>({torob:'ترب',digikala:'دیجی‌کالا',basalam:'باسلام',emalls:'ایمالز'}[id]||id||'—');
  function basketSummary(cart=db().cart) {
    const items=cart?.items||[], sellers=new Map();
    for (const item of items) for (const o of item.offers||[]) if(o.price>0 && exactOffer(o)) { const k=sellerKey(o); if(!k) continue; if(!sellers.has(k)) sellers.set(k,{key:k,name:o.seller,items:new Map(),sources:new Set()}); const s=sellers.get(k); const cur=s.items.get(item.key); if(!cur||o.price<cur.price) s.items.set(item.key,o); for(const v of o.sources||[o.sourceId]) s.sources.add(v); }
    const results=[...sellers.values()].map(s=>{
      const complete=items.every(i=>s.items.has(i.key));
      const goods=items.reduce((sum,i)=>sum+(s.items.get(i.key)?.price||0)*i.qty,0);
      const ship=cart.shipping?.[s.key]||{}; const threshold=Number(ship.freeAbove); const shippingKnown=ship.cost!==''&&ship.cost!=null&&Number.isFinite(Number(ship.cost));
      const shipping=threshold>0&&goods>=threshold?0:(shippingKnown?Number(ship.cost):null);
      return {seller:s.name,key:s.key,complete,goods,shipping,total:shipping==null?null:goods+shipping,sources:[...s.sources].map(sourceLabel),coverage:s.items.size,lines:items.map(i=>({title:i.title,offer:s.items.get(i.key),qty:i.qty}))};
    });
    const full=results.filter(x=>x.complete).sort((a,b)=>(a.total??Infinity)-(b.total??Infinity));
    const splitGoods=items.reduce((sum,i)=>{const best=(i.offers||[]).filter(o=>o.price>0&&exactOffer(o)).sort((a,b)=>a.price-b.price)[0]; return sum+(best?best.price*i.qty:0);},0);
    return {results,completeStores:full,splitGoods,allItemsHaveOffer:items.every(i=>(i.offers||[]).some(o=>o.price>0&&exactOffer(o))),itemCount:items.length};
  }
  function reportText({product,offers,sources,errorType='قیمت اشتباه',details=''}) {
    const safeUrl=location.origin+location.pathname;
    const rows=(offers||[]).filter(exactOffer).slice(0,15).map(o=>`- ${o.seller}: ${o.price} تومان | ${(o.sources||[o.sourceId]).map(sourceLabel).join('، ')} | دریافت ${new Date(o.retrievedAt||o.ts).toISOString()} | ${o.sellerUrl||''}`);
    return [`گزارش اشکال تخفیف‌سنج — ${errorType}`,`زمان گزارش: ${new Date().toISOString()}`,`محصول: ${product?.title||'نامشخص'}`,`صفحه: ${safeUrl}`,`جزئیات: ${details||'—'}`,'پیشنهادهای دریافت‌شده:',...(rows.length?rows:['- هیچ موردی در این نشست ثبت نشده']),`وضعیت منابع: ${Object.entries(sources||{}).map(([k,v])=>`${k}=${v.status||'نامشخص'}`).join('، ')||'—'}`].join('\n');
  }
  async function shareCard(product, offers) {
    const exact=(offers||[]).filter(o=>o.price>0 && exactOffer(o)).sort((a,b)=>a.price-b.price)[0];
    if(!product?.title || !exact) throw new Error('برای ساخت کارت، نتیجهٔ دارای تطبیق قابل‌اتکا لازم است.');
    const c=document.createElement('canvas'); c.width=1080;c.height=720;const x=c.getContext('2d');
    x.fillStyle='#f7f5ef';x.fillRect(0,0,c.width,c.height);x.fillStyle='#183b32';x.fillRect(0,0,c.width,160);
    x.direction='rtl';x.textAlign='right';x.fillStyle='#fff';x.font='bold 54px Tahoma,Arial';x.fillText('تخفیف‌سنج',1010,95);
    x.fillStyle='#252923';x.font='bold 38px Tahoma,Arial';x.fillText(String(product.title).slice(0,42),1010,245);
    x.fillStyle='#54715e';x.font='26px Tahoma,Arial';x.fillText('کمترین قیمت بین نتایج بررسی‌شده',1010,310);
    x.fillStyle='#183b32';x.font='bold 64px Tahoma,Arial';x.fillText(`${U.fmt(exact.price)} تومان`,1010,425);
    x.fillStyle='#414740';x.font='28px Tahoma,Arial';x.fillText(`فروشگاه: ${String(exact.seller).slice(0,42)}`,1010,500);
    x.font='24px Tahoma,Arial';x.fillText(`منبع: ${(exact.sources||[exact.sourceId]).map(sourceLabel).join('، ')}`,1010,550);
    x.fillText(`زمان بررسی: ${new Date(exact.retrievedAt||exact.ts).toLocaleString('fa-IR')}`,1010,600);
    x.fillStyle='#6b716b';x.font='20px Tahoma,Arial';x.fillText('قیمت و موجودی نهایی را در فروشگاه بررسی کنید',1010,665);
    const blob=await new Promise((resolve,reject)=>{if(typeof c.toBlob!=='function')return reject(new Error('مرورگر ساخت PNG از canvas را پشتیبانی نمی‌کند'));c.toBlob(b=>b?resolve(b):reject(new Error('ساخت فایل PNG ناموفق بود')),'image/png');});
    return {blob,offer:exact,text:`${product.title}\nکمترین قیمت بین نتایج بررسی‌شده: ${U.fmt(exact.price)} تومان\nفروشگاه: ${exact.seller}\nمنبع: ${(exact.sources||[exact.sourceId]).map(sourceLabel).join('، ')}\nزمان بررسی: ${new Date(exact.retrievedAt||exact.ts).toLocaleString('fa-IR')}\n${exact.sellerUrl||product.url||''}`};
  }
  return {note,saveNote,exportNotes,importNotes,mergeOffers,addToCart,removeCart,setQty,basketSummary,reportText,shareCard};
})();


// ---- 99-main.js ----
/* ===== Main: bootstrap (single instance, top frame only, SPA-aware) ===== */
const Main = (() => {
  function init() {
    if (window.top !== window.self) return;
    if (window.__GHAFEL_PRO13__) return; window.__GHAFEL_PRO13__ = true;
    Store.load();
    document.addEventListener('keydown', e => { if (e.altKey && e.shiftKey && e.code === 'KeyG') { e.preventDefault(); UI.toggle(); } });
    const isDk = /(^|\.)digikala\.com$/.test(location.hostname);
    if (isDk) Alerts.start();
    let lastHref = '';
    const check = () => {
      const should = !Store.get().settings.productPageOnly || Extract.looksLikeProductPage();
      const mounted = !!document.getElementById(UI.HOST_ID);
      if (should && !mounted) { UI.mount(); App.refreshProduct(); }
      if (!should && mounted) UI.unmount();
      if (location.href !== lastHref) { lastHref = location.href; if (should) { setTimeout(() => App.refreshProduct(), 1500); setTimeout(() => App.refreshProduct(), 5000); } }
    };
    const run = () => { try { check(); } catch (e) { Log.error('main', e.message); } };
    setTimeout(run, 600); setInterval(run, 1500);
    Log.info('main', 'تخفیف‌سنج 15.4.6 آماده شد');
  }
  return { init };
})();


Main.init();
})();
