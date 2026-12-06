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
