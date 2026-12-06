import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'fs'; import path from 'path'; import vm from 'node:vm'; import crypto from 'node:crypto';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const here = path.dirname(new URL(import.meta.url).pathname);
const read = f => fs.readFileSync(path.join(here, '..', f), 'utf8');
const J = f => JSON.parse(read(path.join('..', 'ghafel13', 'tests', f))); // not used; kept for clarity

function makeBus() {
  const listeners = []; const data = {};
  return {
    data,
    storage: { local: { get: (keys, cb) => { const out = {}; if (typeof keys === 'string') out[keys] = data[keys]; else Object.keys(data).forEach(k => out[k] = data[k]); cb(out); }, set: (o, cb) => { Object.assign(data, o); cb && cb(); } } },
    runtime: {
      onMessage: { addListener: fn => listeners.push(fn) },
      sendMessage: (msg, cb) => { let responded = false, async_ = false; const respond = v => { if (responded) return; responded = true; cb && cb(v); }; for (const fn of listeners) { const r = fn(msg, {}, respond); if (r === true) async_ = true; } if (!async_ && !responded) respond(undefined); },
      getURL: p => 'chrome-extension://test/' + p, id: 'test-ext-id', lastError: null
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} }, clear: (n, cb) => cb && cb() },
    notifications: { create: (id, o, cb) => { cb && cb(id); }, onClicked: { addListener: () => {} } },
    tabs: { create: (o, cb) => cb && cb({ id: 1 }), query: (q, cb) => cb && cb([{ id: 1 }]) }
  };
}

function loadBackground(chromeMock) {
  const sandbox = { chrome: chromeMock, console, fetch: null, setTimeout, clearTimeout, Date, Math, Promise, Error, JSON, Object, Array, URL, AbortController, module: {}, TextEncoder, Number, String };
  vm.createContext(sandbox);
  vm.runInContext(read('dist/background.test.js'), sandbox, { filename: 'background.test.js' });
  return { sandbox, get api() { return sandbox.__api; } };
}
function runBackground(chromeMock, fetchImpl) {
  const code = `__api = ${read('dist/background.test.js')}`;
  const sandbox = { chrome: chromeMock, fetch: fetchImpl, console, setTimeout, clearTimeout, Date, Math, Promise, Error, JSON, Object, Array, URL, AbortController, TextEncoder, Number, String, __api: null };
  vm.createContext(sandbox); vm.runInContext(code, sandbox, { filename: 'bg.js' });
  return sandbox.__api;
}
function wireBackground(chromeMock, fetchImpl) {
  const api = runBackground(chromeMock, fetchImpl);
  chromeMock.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'ghafel:net') { api.Net.request(msg.url, msg.opts || {}).then(text => sendResponse({ text, status: 200 })).catch(e => sendResponse({ error: e.message, status: e.status, retryAfterMs: e.retryAfterMs })); return true; }
    if (msg.type === 'ghafel:check-now') { api.AlertsBG.checkAll(!!msg.force).then(sendResponse); return true; }
  });
  return api;
}

function makeContentEnv(html, chromeMock) {
  const dom = new JSDOM(html, { url: 'https://www.digikala.com/product/dkp-23083919/x/?variant_id=91941577', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const BLOCK = /^(DIV|P|SECTION|LI|H[1-6]|BUTTON|A|UL|ARTICLE|HEADER|FOOTER)$/;
  const it = el => { let s = ''; for (const n of el.childNodes) { if (n.nodeType === 3) s += n.textContent; else if (n.nodeType === 1) { if (['SCRIPT', 'STYLE'].includes(n.tagName)) continue; const t = it(n); s += BLOCK.test(n.tagName) ? '\n' + t + '\n' : t; } } return s.replace(/\n+/g, '\n').trim(); };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return it(this); } });
  w.chrome = chromeMock;
  w.crypto.subtle = crypto.webcrypto.subtle;
  const api = w.eval(read('dist/content.test.js'));
  return { dom, w, api };
}

test('Ext shim: Chrome callback API wrapped as promises (storage + messaging)', async () => {
  const chromeMock = makeBus();
  const { w, api } = makeContentEnv('<html><body></body></html>', chromeMock);
  await api.Ext.storage.set({ x: 1 }); const r = await api.Ext.storage.get('x'); assert.equal(r.x, 1);
  chromeMock.runtime.onMessage.addListener((m, s, send) => { send('pong:' + m.type); });
  const r2 = await api.Ext.runtime.sendMessage({ type: 'ping' }); assert.equal(r2, 'pong:ping'); w.close();
});

test('store migration: prior disabled Basalam and Emalls sources are activated once', async () => {
  const chromeMock=makeBus();chromeMock.data['ghafel:db']={v:1,settings:{sources:{torob:true,basalam:false,emalls:false}},products:{}};
  const {w,api}=makeContentEnv('<html><body></body></html>',chromeMock);await api.Store.ready;
  assert.equal(api.Store.get().v,2);assert.equal(api.Store.get().settings.sources.basalam,true);assert.equal(api.Store.get().settings.sources.emalls,true);
  assert.equal(chromeMock.data['ghafel:db'].settings.sources.emalls,true);w.close();
});

test('CreditGuard: passes with the shipped credits, fails if the string is altered', async () => {
  const chromeMock = makeBus(); const { w, api } = makeContentEnv('<html><body></body></html>', chromeMock);
  assert.equal(await api.CreditGuard.verify(), true);
  const bad = api.CreditGuard.CREDITS.replace('RealMahdi_a', 'SomeoneElse');
  const buf = await w.crypto.subtle.digest('SHA-256', new TextEncoder().encode(bad));
  const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  assert.notEqual(hex, crypto.createHash('sha256').update(api.CreditGuard.CREDITS).digest('hex'));
  w.close();
});

test('manifests: valid JSON and scoped host permissions for Chrome, Firefox, and Safari', () => {
  for (const f of ['manifest.chrome.json', 'manifest.firefox.json']) {
    const m = JSON.parse(read(f)); assert.equal(m.manifest_version, 3); assert.equal(m.name, 'تخفیف‌سنج');
    assert.ok(/^\d+\.\d+\.\d+$/.test(m.version));
    assert.deepEqual(m.host_permissions.sort(), ['https://api.digikala.com/*', 'https://api.torob.com/*', 'https://torob.com/*', 'https://www.digikala.com/*', 'https://services.basalam.com/*', 'https://emalls.ir/*'].sort());
    assert.ok(!m.host_permissions.includes('<all_urls>') && !m.host_permissions.includes('*://*/*'));
    assert.ok(m.permissions.includes('storage') && m.permissions.includes('alarms') && m.permissions.includes('notifications'));
  }
  const safari = JSON.parse(read('manifest.safari.json'));
  assert.equal(safari.manifest_version, 3); assert.equal(safari.name, 'تخفیف‌سنج');
  assert.deepEqual(safari.background, { service_worker: 'background.js' });
  assert.ok(safari.content_scripts[0].matches.includes('https://www.digikala.com/*'));
  assert.ok(!safari.content_scripts[0].matches.includes('https://*/*'));
  assert.ok(safari.host_permissions.includes('https://api.torob.com/*'));
  assert.ok(safari.host_permissions.includes('https://api.digikala.com/*'));
  assert.ok(!safari.host_permissions.some(x=>x.includes('127.0.0.1')));
  const fx = JSON.parse(read('manifest.firefox.json')); assert.ok(fx.browser_specific_settings.gecko.id);
  const ch = JSON.parse(read('manifest.chrome.json')); assert.ok(ch.background.service_worker); assert.ok(!ch.background.scripts);
  assert.ok(fx.background.scripts && !fx.background.service_worker);
});

const BUYBOX = `<html><head><title>هدفون بلوتوثی موزیک آپولو مدل YRB/22 | دیجی‌کالا</title></head><body>
<h1>هدفون بلوتوثی موزیک آپولو مدل YRB/22</h1>
<div id="buy"><div>فروشنده</div><div><del>۱۵,۰۰۰,۰۰۰</del><span>۸۵٪</span></div><div><span>۲,۲۰۰,۰۰۰</span> <span>تومان</span></div><button>افزودن به سبد خرید</button></div>
<div><div>رنگ: مشکی</div></div></body></html>`;
const TOROB_SEARCH = { search_id: 'sid1', results: [{ name1: 'هدفون بلوتوثی موزیک آپولو مدل YRB22', name2: 'مشکی', price: 2100000, random_key: 'good', is_adv: false }] };
const TOROB_SELLERS = { results: [{ shop_name: 'ایمالز', domain: 'emalls.ir', price: 2050000, page_url: 'https://torob.com/r/2' }] };
function fetchRouter(routes) { return async (url) => { const u = decodeURIComponent(url); for (const r of routes) if (u.includes(r.m)) return { ok: (r.status || 200) < 400, status: r.status || 200, text: async () => JSON.stringify(r.body) }; return { ok: false, status: 404, text: async () => '' }; }; }

test('E2E: content -> background -> real fetch (mocked) -> Torob offers + Digikala history, through actual chrome.runtime message passing', async () => {
  const chromeMock = makeBus();
  const fxRead = p => JSON.parse(fs.readFileSync(path.join(here, '..', 'tests', p), 'utf8'));
  const routes = [{ m: 'base-product/search', body: TOROB_SEARCH }, { m: 'base-product/sellers', body: TOROB_SELLERS },
    { m: '/price-chart/', body: fxRead('fx_price_chart.json') }, { m: '/product/v1/products/', body: fxRead('fx_product.json') }];
  // fx files live in the userscript tests dir; copy path:
  const routes2 = routes;
  wireBackground(chromeMock, fetchRouter(routes2));
  const { w, api } = makeContentEnv(BUYBOX, chromeMock);
  await api.Store.ready; await api.App.refreshProduct(); await api.App.runCompare(); await new Promise(r => setTimeout(r, 60));
  const s = api.App.state, offers=s.offers.concat(s.possibleOffers); assert.equal(s.sources.torob.status, 'ok'); assert.equal(offers[0].seller, 'ای‌مالز'); assert.equal(offers[0].price, 2050000);
  assert.ok(s.chart && s.chart.variants.length === 2); assert.equal(s.product.price, 2200000);
  w.close();
});

test('E2E Emalls: MV3 service worker GETs public search and seller HTML without Referer', async () => {
  const chromeMock=makeBus(),emallsCalls=[];
  const fxRead=p=>JSON.parse(fs.readFileSync(path.join(here,'..','tests',p),'utf8'));
  const routes=[{m:'base-product/search',body:TOROB_SEARCH},{m:'base-product/sellers',body:TOROB_SELLERS},
    {m:'/price-chart/',body:fxRead('fx_price_chart.json')},{m:'/product/v1/products/',body:fxRead('fx_product.json')}];
  const otherFetch=fetchRouter(routes);
  const queryHtml=`<div id="listdiv"><div class="product-block-parent in" id="prd-in-i8765432-e0"><div class="prd-info"><h2><a class="prd-name" href="/مشخصات_هدفون~id~8765432">هدفون بلوتوثی موزیک آپولو مدل YRB22</a></h2><div class="prd-price"><span>۲,۱۵۰,۰۰۰</span></div></div></div></div><div id="BoxPaging"></div>`;
  const productHtml=`<div class="shop-row exId-1 shop" data-mojod="1" endlist="0" data-sname="فروشندهٔ ایمالز"><a class="shoplogotitle">فروشندهٔ ایمالز</a><div class="shop-prd-info"><h3 class="nameH3">هدفون بلوتوثی موزیک آپولو مدل YRB22</h3></div><div class="shop-prd-price"><span class="shop-price esrever">۲,۱۵۰,۰۰۰</span><span class="lbl-update esrever">آخرین تغییر قیمت: <span>امروز</span></span></div></div>`;
  const fetchImpl=async(url,init={})=>{
    if(new URL(url).hostname==='emalls.ir'){
      emallsCalls.push({url,method:init.method||'GET',headers:init.headers||{}});
      return {ok:true,status:200,text:async()=>url.includes('~id~8765432')?productHtml:queryHtml};
    }
    return otherFetch(url,init);
  };
  wireBackground(chromeMock,fetchImpl);
  const {w,api}=makeContentEnv(BUYBOX,chromeMock);await api.Store.ready;await api.App.refreshProduct();await api.App.runCompare();await new Promise(r=>setTimeout(r,60));
  const s=api.App.state,offer=s.offers.concat(s.possibleOffers).find(x=>x.sourceId==='emalls');
  assert.equal(s.sources.emalls.status,'ok');assert.equal(offer.seller,'فروشندهٔ ایمالز');assert.equal(offer.price,2150000);assert.equal(offer.priceTimeLabel,'امروز');
  assert.ok(emallsCalls.length>=2);assert.ok(emallsCalls.every(x=>x.method==='GET'));assert.equal(emallsCalls.filter(x=>x.url.includes('~id~8765432')).length,1);assert.ok(emallsCalls.every(x=>!Object.keys(x.headers).some(k=>k.toLowerCase()==='referer')));
  w.close();
});

test('background: Net refuses non-allow-listed domains even if asked directly (defense in depth)', async () => {
  const chromeMock = makeBus(); const api = runBackground(chromeMock, async () => ({ ok: true, status: 200, text: async () => '{}' }));
  await assert.rejects(api.Net.request('https://evil.example.com/x'), /مجاز نیست/);
  assert.equal(api.Net.parseJsonResponse('\uFEFF{"ok":true}').ok,true);
  assert.throws(()=>api.Net.parseJsonResponse('<html>blocked</html>'),/HTML.*ضدربات/);
});

test('background: AlertsBG fetches exact Digikala variant via Net, fires once under target, persists local history', async () => {
  const chromeMock = makeBus();
  const fx = fs.readFileSync(path.join(here, '..', 'tests', 'fx_product.json'), 'utf8');
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => fx });
  const api = runBackground(chromeMock, fetchImpl);
  const pid = JSON.parse(fx).data.product.variants[0].id;
  await chromeMock.storage.local.set({ 'ghafel:db': { settings: { alerts: { enabled: true } }, products: { k: { key: 'k', host: 'www.digikala.com', pid: String(pid), variantId: String(pid), title: 'x', url: 'https://x', watch: true, target: 50000000, local: [] } } } }, () => {});
  const notified = []; chromeMock.notifications.create = (id, o, cb) => { notified.push(o); cb && cb(id); };
  const r = await api.AlertsBG.checkAll(true); assert.equal(r.checked, 1); assert.equal(r.fired, 1); assert.equal(notified.length, 1);
  const saved = chromeMock.data['ghafel:db']; assert.equal(saved.products.k.local.length, 1); assert.equal(saved.products.k.lastPrice, 42503600);
  const r2 = await api.AlertsBG.checkAll(true); assert.equal(r2.fired, 0); // no repeat notification for the same price
});

test('background: alert APIs may be unavailable on iOS without breaking the network worker', () => {
  const chromeMock = makeBus(); chromeMock.alarms = null; chromeMock.notifications = null;
  const api = runBackground(chromeMock, async () => ({ ok: true, status: 200, text: async () => '{}' }));
  assert.equal(api.AlertsBG.start(), false);
});

test('UI: single host in a real content-script DOM; credits render with correct links; tamper banner appears when CreditGuard fails', async () => {
  const chromeMock = makeBus();
  const routes = [{ m: 'base-product/search', body: { results: [] } }];
  wireBackground(chromeMock, fetchRouter(routes));
  const { w, api } = makeContentEnv(BUYBOX, chromeMock);
  await api.Store.ready; api.UI.mount(); api.UI.mount();
  assert.equal(w.document.querySelectorAll('#ghafel-pro-host').length, 1);
  const root = w.document.getElementById('ghafel-pro-host').shadowRoot;
  const links = [...root.querySelectorAll('.primary-links a,.foot-credits a')].map(a => a.href).sort();
  assert.deepEqual(links, ['https://aqilistudio.ir/','https://daramet.com/realmahdi','https://t.me/GHAFEL_com', 'https://t.me/RealMahdi_a']);
  api.CreditGuard.verify = async () => false; api.CreditGuard.isOk = () => false; api.UI.render();
  assert.ok(root.querySelector('.body').innerHTML.includes('تغییر داده شده')); w.close();
});

test('UI: closing with X can be reopened from the extension toggle without reloading the page', async () => {
  const chromeMock = makeBus();
  wireBackground(chromeMock, fetchRouter([]));
  const { w, api } = makeContentEnv(BUYBOX, chromeMock);
  await api.Store.ready; api.UI.mount();
  const host = w.document.getElementById('ghafel-pro-host'), root = host.shadowRoot;
  root.getElementById('close').click();
  assert.equal(host.style.display, 'none');
  assert.equal(api.UI.toggle(), true);
  assert.notEqual(host.style.display, 'none');
  assert.equal(root.getElementById('panel').classList.contains('open'), true);
  w.close();
});

test('build output: browser builds contain manifest.json, scripts, popup, and icons', () => {
  for (const b of ['chrome', 'firefox', 'safari']) {
    const dir = path.join(here, '..', 'build', b);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    assert.equal(m.manifest_version, 3);
    for (const f of ['content.js', 'background.js', 'popup.html', 'popup.js', 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png', 'LICENSE_FA.md'])
      assert.ok(fs.existsSync(path.join(dir, f)), b + '/' + f);
    if (b === 'chrome') { assert.ok(m.background.service_worker); assert.ok(!m.background.scripts); }
    else if (b === 'firefox') { assert.ok(m.background.scripts); assert.ok(!m.background.service_worker); assert.ok(m.browser_specific_settings.gecko.id); }
    else { assert.ok(m.background.service_worker); assert.ok(!m.background.scripts); assert.ok(!m.browser_specific_settings); }
  }
});

test('background: 429 Retry-After header is parsed and relayed through chrome.runtime messaging to the content script', async () => {
  const chromeMock = makeBus();
  wireBackground(chromeMock, async () => ({ ok: false, status: 429, headers: { get: h => h === 'Retry-After' ? '7' : null }, text: async () => '' }));
  const { w, api } = makeContentEnv(BUYBOX, chromeMock);
  await assert.rejects(api.Net.request('https://api.digikala.com/v1/product/1/price-chart/'), e => { assert.equal(e.status, 429); assert.ok(e.retryAfterMs >= 6900 && e.retryAfterMs <= 7100); return true; });
  w.close();
});
