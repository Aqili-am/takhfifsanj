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
