/* ===== Net (content-script build): page CSP can block cross-origin fetch, so requests are relayed to the background,
   which fetches using its host_permissions (not subject to the page's CSP). Same allow-list enforced on both ends. ===== */
const Net = (() => {
  const ALLOWED = ['api.torob.com', 'torob.com', 'api.digikala.com', 'www.digikala.com', 'services.basalam.com', 'emalls.ir'];
  const allowed = url => { try { const u = new URL(url); return u.protocol === 'https:' && ALLOWED.includes(u.hostname); } catch { return false; } };
  async function request(url, opts = {}) {
    if (!allowed(url)) throw new Error('دامنهٔ مجاز نیست: ' + (() => { try { return new URL(url).hostname; } catch { return url; } })());
    const t0 = Date.now();
    const r = await Ext.runtime.sendMessage({ type: 'ghafel:net', url, opts: { accept: opts.accept, referer: opts.referer, timeout: opts.timeout, method: opts.method, data: opts.data, headers: opts.headers, contentType: opts.contentType } });
    if (!r) throw new Error('پاسخی از background دریافت نشد (افزونه را بازخوانی/ری‌استارت کنید)');
    const u = new URL(url);
    if (r.error) { Log.warn('net', `${r.status || 'ERR'} ${u.hostname}${u.pathname} (${Date.now() - t0}ms) ${r.error}`); const e = new Error(r.error); e.status = r.status; if (r.retryAfterMs) e.retryAfterMs = r.retryAfterMs; throw e; }
    Log.info('net', `${r.status} ${u.hostname}${u.pathname} (${Date.now() - t0}ms)`);
    return r.text || '';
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
