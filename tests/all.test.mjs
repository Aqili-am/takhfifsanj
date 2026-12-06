import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const here = path.dirname(new URL(import.meta.url).pathname);
const bundle = fs.readFileSync(path.join(here, '../dist/ghafel13.test.js'), 'utf8');
const old = fs.readFileSync(path.join(here, 'old_engine_exports.js'), 'utf8');
const J = f => JSON.parse(fs.readFileSync(path.join(here, f), 'utf8'));

function makeEnv(html = '<html><body></body></html>', url = 'https://www.digikala.com/product/dkp-23083919/x/?variant_id=91941577', gm = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  // jsdom has no innerText: block-aware polyfill
  const BLOCK = /^(DIV|P|SECTION|LI|H[1-6]|BUTTON|A|UL|ARTICLE|HEADER|FOOTER)$/;
  const it = el => { let s = ''; for (const n of el.childNodes) { if (n.nodeType === 3) s += n.textContent; else if (n.nodeType === 1) { if (['SCRIPT', 'STYLE'].includes(n.tagName)) continue; const t = it(n); s += BLOCK.test(n.tagName) ? '\n' + t + '\n' : t; } } return s.replace(/\n+/g, '\n').trim(); };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return it(this); } });
  const store = {}; w.GM_getValue = (k, d) => (k in store ? store[k] : d); w.GM_setValue = (k, v) => { store[k] = v; };
  w.__store = store; Object.assign(w, gm);
  w.eval(old);
  const api = w.eval(bundle);
  return { dom, w, api, old: w.__old };
}

test('store migration: enables Basalam and Emalls flags persisted as off by pre-15.4.1 builds', () => {
  const {api,w}=makeEnv();
  w.GM_setValue(api.Store.KEY,JSON.stringify({v:1,settings:{sources:{torob:true,basalam:false,emalls:false}},products:{}}));
  const db=api.Store.load();
  assert.equal(db.v,2);assert.equal(db.settings.sources.basalam,true);assert.equal(db.settings.sources.emalls,true);
  const saved=JSON.parse(w.GM_getValue(api.Store.KEY));assert.equal(saved.v,2);assert.equal(saved.settings.sources.emalls,true);
});

test('Jalali -> Gregorian matches jdatetime for 1395..1415 (every day)', () => {
  const { api } = makeEnv(); const fx = J('fx_jalali.json'); let n = 0;
  for (const [j, g] of Object.entries(fx)) { const t = api.U.jalaliToTime(j); assert.equal(api.U.isoDay(t), g, j); n++; }
  assert.ok(n > 7000);
});

test('differential: normalize / price parsers / title cleaner identical to 8.7', () => {
  const { api, old } = makeEnv();
  const samples = ['هدفون بلوتوثی موزیک آپولو مدل YRB/22', 'گوشی موبایل سامسونگ Galaxy A07 ظرفیت 64 گیگابایت | دیجی‌کالا', 'خرید شیر ۱ لیتری با قیمت روز', '۲٬۲۰۰٬۰۰۰ تومان', '15,000,000 ریال و 2,200,000 تومان', 'قیمت ۱۲۳۴۵ ت', 'كتاب يك', 'مدل TWSDX C22 اپولو - ۲۵۰ گرم - ترب'];
  for (const s of samples) {
    assert.equal(api.U.normalize(s), old.norm(s)); assert.deepEqual(api.U.pricesWithCurrency(s), old.cur(s)); assert.deepEqual(api.U.numbersIn(s), old.nums(s));
    assert.equal(api.Extract.cleanTitle(s), old.clean(s));
  }
  for (const d of ['digikala.com', 'ترب', 'www.emalls.ir', 'foo.com', 'Technolife', 'باسلام']) assert.equal(api.Extract.matchKnownSite(d), old.known(d));
});

test('differential: baseline match rule identical to 8.7 on a grid of pairs', () => {
  const { api, old } = makeEnv();
  const names = ['هدفون بلوتوثی موزیک آپولو مدل YRB/22', 'هدفون بلوتوث موزیک آپولو مدل TWSDX C22', 'گوشی سامسونگ Galaxy A07 64GB', 'Samsung Galaxy A07 64 GB گوشی موبایل', 'شیر کم چرب ۱ لیتری', 'شیر پرچرب ۲ لیتری', 'ماگ سرامیکی', 'هدفون آپولو YRB22 مشکی'];
  for (const a of names) for (const b of names) assert.equal(api.Match.baseline(a, b), old.base(a, b), a + ' | ' + b);
});

test('match: screenshot false-positive (YRB/22 vs TWSDX C22) is rejected; same model accepted', () => {
  const { api } = makeEnv(); const src = 'هدفون بلوتوثی موزیک آپولو مدل YRB/22';
  const bad = api.Match.evaluate(src, 'هدفون بلوتوث موزیک آپولو مدل TWSDX C22');
  assert.equal(bad.ok, false); assert.ok(bad.flags.includes('model-mismatch'));
  const good = api.Match.evaluate(src, 'هدفون بلوتوثی آپولو مدل YRB22 مشکی');
  assert.equal(good.ok, true); assert.notEqual(good.level, 'low'); assert.ok(good.score >= 0.65);
});

test('match: spec mismatch (capacity) rejected, model w/o code flagged', () => {
  const { api } = makeEnv();
  assert.equal(api.Match.evaluate('گوشی سامسونگ Galaxy A07 ظرفیت 64 گیگابایت', 'گوشی سامسونگ Galaxy A07 ظرفیت 128 گیگابایت').ok, false);
  assert.equal(api.Match.evaluate('گوشی سامسونگ Galaxy A07 ظرفیت 64 گیگابایت', 'گوشی موبایل سامسونگ Galaxy A07 ظرفیت 64 گیگابایت').ok, true);
  const nc = api.Match.evaluate('شیر کم چرب میهن یک لیتری', 'شیر کم چرب میهن یک لیتری'); assert.ok(nc.flags.includes('no-model-code')); assert.ok(nc.score <= 0.85);
});

test('match: Persian digits, Arabic letter variants, count and product condition contradictions', () => {
  const { api } = makeEnv();
  assert.equal(api.U.normalize('گوشی SAMSUNG A۰۷ ظرفیت ۶۴GB').includes('samsung'), true);
  assert.equal(api.Match.evaluate('سامسونگ Galaxy A07 ظرفیت ۶۴ گیگابایت', 'سامسونگ Galaxy A07 ظرفیت 128GB').ok, false);
  assert.equal(api.Match.evaluate('هدفون بسته ۲ عددی', 'هدفون بسته ۴ عددی').ok, false);
  assert.equal(api.Match.evaluate('گوشی Samsung A07 کارکرده', 'گوشی Samsung A07 نو').ok, false);
  assert.equal(api.Match.evaluate('Apple iPhone 15 Not Active 128 GB', 'Apple iPhone 15 Active 128 GB').ok, false);
  assert.equal(api.Match.evaluate('Samsung A07 نو', 'Samsung A07 Stock').ok, false);
});
test('match: exact long compound drill model stays exact when only an unconflicting detail is omitted',()=>{
  const {api}=makeEnv();
  const src='دریل چکشی براشلس 10 میلی متری 20 ولت ویوارکس مدل VR2010V-IBL';
  const offer='دریل شارژی براشلس چکشی 20 ولت ویوارکس مدل VR2010V-IBL';
  const r=api.Match.evaluate(src,offer);
  assert.deepEqual(Array.from(api.Match.modelCodes(src)),['vr2010vibl']);
  assert.equal(r.ok,true);assert.equal(r.level,'high');assert.ok(!r.flags.includes('low-coverage'));assert.equal(api.Match.exact(r),true);
  const wrongVariant=api.Match.evaluate(src,'دریل شارژی براشلس چکشی 20 ولت ویوارکس مدل VR2010V-IBX');
  assert.equal(wrongVariant.ok,false);assert.ok(wrongVariant.flags.includes('model-mismatch'));
  const wrongChuck=api.Match.evaluate(src,'دریل چکشی براشلس 12 میلی متری 20 ولت ویوارکس مدل VR2010V-IBL');
  assert.equal(wrongChuck.ok,false);assert.ok(wrongChuck.flags.includes('spec-mismatch'));
});
test('inspectMarket: works without history, excludes weak matches and deduplicates sellers',()=>{
  const {api}=makeEnv();
  const r=api.Analysis.inspectMarket(100,[
    {seller:'فروشگاه الف',sellerKey:'merchant:a',price:90,matchLevel:'high',flags:[],sourceId:'torob'},
    {seller:'فروشگاه الف',sellerKey:'merchant:a',price:88,matchLevel:'high',flags:[],sourceId:'emalls'},
    {seller:'فروشگاه ب',sellerKey:'merchant:b',price:110,matchLevel:'high',flags:[],sourceId:'basalam'},
    {seller:'فروشگاه ج',sellerKey:'merchant:c',price:1,matchLevel:'high',flags:['low-coverage'],sourceId:'torob'}
  ]);
  assert.equal(r.mode,'current-results');assert.equal(r.count,2);assert.equal(r.min,88);assert.equal(r.median,99);assert.equal(r.verdict,'above-median');assert.match(r.note,/همین جست‌وجو/);
});

test('local tools: duplicate seller offers merge across differing source product IDs and alias prefixes', () => {
  const {api}=makeEnv();
  const merged=api.LocalTools.mergeOffers([
    {productId:'torob-id-1',seller:'فروشگاه اسباب بازی بازی توی',sellerKey:'merchant:alias-a',sellerUrl:'https://shop.example/1',price:100,sourceId:'torob',ts:10,matchLevel:'high',matchConfidence:.9},
    {productId:'basalam-id-2',seller:'بازی توی',sellerKey:'merchant:alias-b',sellerUrl:'https://shop.example/2',price:100,sourceId:'basalam',ts:20,matchLevel:'high',matchConfidence:.8}
  ]);
  assert.equal(merged.length,1); assert.deepEqual(Array.from(merged[0].sources),['torob','basalam']);
  assert.equal(merged[0].sourceRecords.length,2); assert.deepEqual(Array.from(merged[0].sourceRecords,x=>x.sourceId),['torob','basalam']);
  assert.equal(merged[0].sourceRecords[1].sellerUrl,'https://shop.example/2');
  assert.equal(api.LocalTools.mergeOffers([merged[0],{seller:'بازی توی',price:101,sourceId:'emalls',matchLevel:'high'}]).length,2);
});

test('export: PNG blobs are downloaded byte-for-byte, without UTF-8 text prefix', () => {
  const {api,w}=makeEnv(); const image=new w.Blob([new Uint8Array([0x89,0x50,0x4e,0x47])],{type:'image/png'});
  assert.equal(api.Exporter.downloadBlob(image,'image/png'),image);
  const text=api.Exporter.downloadBlob('گزارش','text/plain'); assert.equal(text.type,'text/plain;charset=utf-8');
});

test('local tools: product notes stay isolated by product key and survive JSON export/import', () => {
  const {api}=makeEnv(); api.Store.load();
  api.Store.touchProduct('shop:one',{title:'کالای یک'}); api.Store.touchProduct('shop:two',{title:'کالای دو'});
  api.LocalTools.saveNote('shop:one','بررسی گارانتی');
  assert.equal(api.LocalTools.note('shop:one'),'بررسی گارانتی'); assert.equal(api.LocalTools.note('shop:two'),'');
  const backup=api.LocalTools.exportNotes(); api.Store.reset(); assert.equal(api.LocalTools.importNotes(backup),1);
  assert.equal(api.LocalTools.note('shop:one'),'بررسی گارانتی'); assert.equal(api.LocalTools.note('shop:two'),'');
});

test('local tools: basket totals apply shipping once per order and keep unknown shipping unknown', () => {
  const {api}=makeEnv(); const key1='one',key2='two';
  const db=api.Store.get(); db.cart={items:[
    {key:key1,title:'کالا ۱',qty:2,offers:[{seller:'نمونه',sellerKey:'sample',price:100,matchLevel:'high',sourceId:'torob',flags:[]}]},
    {key:key2,title:'کالا ۲',qty:1,offers:[{seller:'نمونه',sellerKey:'sample',price:50,matchLevel:'high',sourceId:'torob',flags:[]}]}
  ],shipping:{}};
  let r=api.LocalTools.basketSummary(db.cart); assert.equal(r.completeStores[0].goods,250); assert.equal(r.completeStores[0].shipping,null); assert.equal(r.completeStores[0].total,null);
  db.cart.shipping.sample={cost:'20',freeAbove:''}; r=api.LocalTools.basketSummary(db.cart); assert.equal(r.completeStores[0].total,270);
  db.cart.items[1].offers=[]; r=api.LocalTools.basketSummary(db.cart); assert.equal(r.completeStores.length,0); assert.equal(r.allItemsHaveOffer,false);
});

test('local tools: report includes receive time and omits cookies and query string', () => {
  const {api}=makeEnv(); const text=api.LocalTools.reportText({product:{title:'Product'},offers:[{seller:'Shop',price:50,sourceId:'torob',ts:1,matchLevel:'high',flags:[],sellerUrl:'https://shop.example/item'}],sources:{torob:{status:'ok'}}});
  assert.match(text,/Shop: 50/); assert.doesNotMatch(text,/cookie|variant_id|\?secret/); assert.match(text,/دریافت/);
});

test('Digikala price-chart parser on the REAL API fixture: rial->toman, Jalali dates, gaps kept', () => {
  const { api } = makeEnv(); const c = api.Sources.dk.parseChart(J('fx_price_chart.json'));
  assert.equal(c.variants.length, 2); const v = c.variants[0];
  assert.equal(v.points[0].price, 34500000); assert.equal(v.points[0].rrp, 34500000);
  assert.equal(api.U.isoDay(v.points[0].t), '2026-09-29'); assert.equal(v.points[0].day, '1405/07/07');
  assert.equal(v.points[0].source, 'digikala:price-chart'); assert.equal(c.range.days, 4);
  assert.equal(c.variants[1].points.every(p => p.marketable === false), true);
  assert.equal(api.Sources.dk.parseChart({ data: {} }), null);
  const pick = api.Sources.dk.pickVariant(c, 'مشکی'); assert.equal(pick.variant.title, 'مشکی'); assert.equal(pick.exact, true);
});

test('Digikala product parser on the REAL API fixture: exact variant, rrp only when discounted', () => {
  const { api } = makeEnv(); const fx = J('fx_product.json');
  const id = String(fx.data.product.variants[0].id);
  const d = api.Sources.dk.parseProduct(fx, id);
  assert.equal(d.exact, true); assert.equal(d.chosen.price, 42503600); assert.equal(d.chosen.rrp, null); assert.ok(d.lowest30dOfficial > 0);
  assert.equal(api.Sources.dk.parseProduct(fx, '1').exact, false);
});

const BUYBOX = `<html><head><title>هدفون بلوتوثی موزیک آپولو مدل YRB/22 | دیجی‌کالا</title></head><body>
<h1>هدفون بلوتوثی موزیک آپولو مدل YRB/22</h1>
<div id="buy"><div>فروشنده</div><div><del>۱۵,۰۰۰,۰۰۰</del><span>۸۵٪</span></div><div><span>۲,۲۰۰,۰۰۰</span> <span>تومان</span></div><button>افزودن به سبد خرید</button></div>
<div><div>رنگ: مشکی</div></div></body></html>`;

test('extract (8.7 port) on Digikala-like buy box: price from buy bar, struck price = claimed old', () => {
  const { api, w } = makeEnv(BUYBOX);
  const p = api.Extract.product(w.document);
  assert.equal(p.price, 2200000); assert.equal(p.priceSource, 'نوار خرید'); assert.equal(p.oldPrice, 15000000);
  assert.equal(p.id, '23083919'); assert.equal(p.variantId, '91941577'); assert.equal(p.color, 'مشکی');
  assert.ok(p.title.includes('YRB/22')); assert.equal(api.Extract.looksLikeProductPage(), true);
});

test('extract: JSON-LD unit reconciliation (rial vs toman) like 8.7', () => {
  const { api } = makeEnv();
  const R = (a, b) => JSON.stringify(api.Extract.reconcileJsonLd(a, b));
  assert.equal(R({ raw: 22000000, cur: 'IRR' }, 2200000), JSON.stringify({ price: 2200000, note: '' }));
  assert.equal(R({ raw: 22000000, cur: '' }, 2200000), JSON.stringify({ price: 2200000, note: ' (واحد JSON-LD اصلاح شد)' }));
  assert.equal(api.Extract.reconcileJsonLd({ raw: 9999999, cur: 'IRR' }, 2200000), null);
});

// ---- analysis: SYNTHETIC series, used only in tests ----
const mk = (api, prices, opt = {}) => prices.map((p, i) => api.Model.point({ t: Date.UTC(2026, 8, 1, 12) + i * 86400000, price: p, rrp: opt.rrp?.[i] ?? null, seller: opt.seller || 'A', marketable: p != null, source: 'test' })).filter(x => x.price != null);
const flat = (n, v) => Array(n).fill(v);
const inspectAtEnd = (api, pts, ctx = {}) => api.Analysis.inspect(pts, { now: pts.length ? pts[pts.length - 1].t : Date.now(), ...ctx });

test('inspector: insufficient data is never turned into a verdict', () => {
  const { api } = makeEnv();
  assert.equal(inspectAtEnd(api, mk(api, flat(8, 100)), { currentPrice: 70 }).verdict, 'insufficient');
  assert.equal(api.Analysis.inspect([]).verdict, 'insufficient');
  const r = inspectAtEnd(api, mk(api, flat(25, 100)), { currentPrice: 100 }); assert.equal(r.verdict, 'insufficient'); assert.equal(r.detail, 'no-drop');
});
test('inspector: genuine drop is confirmed', () => {
  const { api } = makeEnv(); const r = inspectAtEnd(api, mk(api, [...flat(28, 1000), ...flat(2, 800)]), { currentPrice: 800, claimedOld: 1000 });
  assert.equal(r.verdict, 'confirmed'); assert.ok(Math.abs(r.numbers.realDropPct - 20) < 0.01);
});
test('inspector: price raised before campaign -> rise-signal (with explanation, not accusation)', () => {
  const { api } = makeEnv(); const s = [...flat(20, 1000), ...flat(6, 1500), ...flat(4, 900)];
  const r = inspectAtEnd(api, mk(api, s), { currentPrice: 900, claimedOld: 1500 });
  assert.equal(r.verdict, 'rise-signal'); assert.ok(r.signals.some(x => x.code === 'pre-rise')); assert.ok(r.reasons[0].includes('اثبات تخلف نیست'));
});
test('inspector: inflated claimed discount vs real baseline -> rise-signal', () => {
  const { api } = makeEnv(); const r = inspectAtEnd(api, mk(api, flat(30, 1000)), { currentPrice: 950, claimedOld: 2000 });
  assert.equal(r.verdict, 'rise-signal'); assert.ok(r.signals.some(x => x.code === 'claim-gap'));
});
test('inspector: stale history cannot certify a current discount', () => {
  const { api } = makeEnv(); const pts = mk(api, [...flat(28, 1000), ...flat(2, 800)]);
  const r = api.Analysis.inspect(pts, { currentPrice: 800, now: pts.at(-1).t + 8 * 86400000 });
  assert.equal(r.verdict, 'insufficient'); assert.equal(r.detail, 'stale'); assert.equal(r.confidence, 'low');
});
test('inspector: ambiguous multi-variant history cannot be compared without user confirmation', () => {
  const { api } = makeEnv(); const pts = mk(api, [...flat(28, 1000), ...flat(2, 800)]);
  const r = inspectAtEnd(api, pts, { currentPrice: 800, variantCount: 3, variantVerified: false });
  assert.equal(r.verdict, 'insufficient'); assert.equal(r.detail, 'variant-ambiguous');
  const confirmed = inspectAtEnd(api, pts, { currentPrice: 800, variantCount: 3, variantVerified: true });
  assert.equal(confirmed.verdict, 'confirmed');
});
test('inspector: a reference price below current price is not treated as an advertised discount', () => {
  const { api } = makeEnv(); const r = inspectAtEnd(api, mk(api, flat(30, 1000)), { currentPrice: 950, claimedOld: 900 });
  assert.equal(r.numbers.claimedOld, null); assert.equal(r.numbers.claimedPct, null);
});
test('stats: gaps are not interpolated; non-marketable excluded; heldLow ignores one-day dip', () => {
  const { api } = makeEnv(); const pts = mk(api, [100, 100, 50, 100, 100]); pts.splice(1, 1);
  const st = api.Analysis.stats(pts); assert.equal(st.count, 4); assert.equal(st.missingDays, 1); assert.equal(st.min, 50); assert.equal(st.heldLow, 100);
});
test('advisor: only trusted offers count; suspicious ones are ignored', () => {
  const { api } = makeEnv(); const O = (price, level) => api.Model.offer({ sourceId: 'torob', seller: 'S' + price, price, matchLevel: level, matchConfidence: .9 });
  const a = api.Analysis.advise({ current: 1000, offers: [O(500, 'low'), O(900, 'high')], hostKey: 'digikala.com' });
  assert.ok(a.points[0].text.includes('S900')); assert.ok(!a.points.some(p => p.text.includes('S500')));
  assert.equal(api.Analysis.advise({ current: null }).headline, 'قیمت فعلی پیدا نشد');
});

test('store: local history dedup, cap, never mixed with store history', () => {
  const { api } = makeEnv(); api.Store.load(); const p = api.Store.touchProduct('k'); const t0 = Date.now();
  assert.equal(api.Store.recordLocal(p, 100, 'x', t0), true); assert.equal(api.Store.recordLocal(p, 100, 'x', t0 + 1000), false);
  assert.equal(api.Store.recordLocal(p, 90, 'x', t0 + 2000), true); assert.equal(p.local.length, 2); assert.equal(api.Store.recordLocal(p, 0, 'x'), false);
  api.Store.save(); assert.ok(JSON.parse(globalThis.__x = JSON.stringify(1)) === 1);
});

test('export/import CSV roundtrip; store rows are never imported as local', () => {
  const { api } = makeEnv(); api.Store.load(); api.Store.touchProduct('k', { title: 'T' });
  const csv = 'product_key,title,date_iso,price_toman,kind,source\nk,T,2026-09-01,100,store,digikala:price-chart\nk,T,2026-09-02T10:00:00.000Z,90,local,manual';
  const rows = api.Exporter.parseCsv(csv); assert.equal(rows.length, 1); assert.equal(api.Exporter.importLocal('k', rows), 1); assert.equal(api.Exporter.importLocal('k', rows), 0);
  assert.throws(() => api.Exporter.parseCsv('a,b\n1,2'));
});

// ---- network layer ----
test('Net: refuses non-allow-listed domains', async () => {
  const { api } = makeEnv({}.x, undefined, { GM_xmlhttpRequest: () => { throw new Error('must not be called'); } });
  await assert.rejects(api.Net.request('https://evil.example.com/x'), /دامنهٔ مجاز نیست/);
});
test('Net JSON parser: handles BOM, anti-XSSI and JSONP; diagnoses HTML without exposing the body',()=>{
  const {api}=makeEnv();
  assert.equal(api.Net.parseJsonResponse('\uFEFF {"ok":1}').ok,1);
  assert.equal(api.Net.parseJsonResponse(")]}'\n{\"ok\":2}").ok,2);
  assert.equal(api.Net.parseJsonResponse('site.search({"ok":3});').ok,3);
  assert.throws(()=>api.Net.parseJsonResponse('<!doctype html><title>blocked</title>'),/HTML.*ضدربات/);
  assert.throws(()=>api.Net.parseJsonResponse('<html>PRIVATE</html>'),e=>!e.message.includes('PRIVATE'));
});

// ---- integration with MOCKED network (shapes taken from the 8.7 code and the real Digikala fixtures) ----
function mockGM(routes) {
  return (o) => { const hit = routes.find(r => o.url.includes(r.m)); setTimeout(() => hit ? o.onload({ status: hit.status || 200, responseText: JSON.stringify(hit.body) }) : o.onload({ status: 404, responseText: '' }), 0); };
}
const TOROB_SEARCH = { search_id: 'sid1', results: [
  { name1: 'هدفون بلوتوث موزیک آپولو مدل TWSDX C22', name2: '', price: 2590000, random_key: 'bad', is_adv: false },
  { name1: 'هدفون بلوتوثی موزیک آپولو مدل YRB22', name2: 'مشکی', price: 2100000, random_key: 'good', is_adv: false }] };
const TOROB_SELLERS = { results: [
  { shop_name: 'دیجی‌کالا', domain: 'digikala.com', price: 2200000, page_url: 'https://torob.com/r/1' },
  { shop_name: 'ایمالز', domain: 'emalls.ir', price: 2050000, page_url: 'https://torob.com/r/2' },
  { shop_name: 'ایمالز', domain: 'emalls.ir', price: 2150000, page_url: 'https://torob.com/r/3' },
  { shop_name: 'shop.example.ir', price: 1990000, page_url: 'https://torob.com/r/4' },
  { shop_name: 'موجودی‌تمام', price: 1500000, availability: false, page_url: 'https://torob.com/r/5' },
  { shop_name: 'اقساط‌دار', price: 1800000, availability: true, installment: { providers:[{short_title:'۴ قسط ۴۵۰ هزار'}] }, page_url: 'https://torob.com/r/6' }] };

test('E2E (mock net): Torob picks the right base product, dedups sellers, DOES NOT use the wrong model', async () => {
  const routes = [{ m: 'base-product/search', body: TOROB_SEARCH }, { m: 'base-product/sellers', body: TOROB_SELLERS }, { m: '/price-chart/', body: J('fx_price_chart.json') }, { m: '/product/v1/products/', body: J('fx_product.json') }];
  const { api, w } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: mockGM(routes) });
  api.Store.load(); await api.App.refreshProduct(); await api.App.runCompare();
  const s = api.App.state; assert.equal(s.sources.torob.status, 'ok'); assert.equal(s.offers.length + s.possibleOffers.length, 4);
  const offers=s.offers.concat(s.possibleOffers); assert.ok(!offers.some(o => o.price === 2590000)); const em = offers.find(o => o.sellerKey === 'emalls.ir'); assert.equal(em.price, 2050000); assert.ok(em.flags.includes('dedup:2'));
  assert.ok(!offers.some(o=>o.seller==='موجودی‌تمام')); assert.equal(offers.find(o=>o.seller==='اقساط‌دار').price,1800000); assert.equal(offers.find(o=>o.seller==='اقساط‌دار').hasInstallments,true);
  assert.equal(em.shippingCost, null); assert.ok(em.ts > 0 && em.dataSource.startsWith('torob:'));
  assert.ok(api.Sources.registry.emalls.implemented && api.Sources.registry.basalam.implemented);
});

test('E2E (mock net): Torob failure is isolated; history still loads; price source reported', async () => {
  const routes = [{ m: 'base-product/search', status: 500, body: {} }, { m: '/price-chart/', body: J('fx_price_chart.json') }, { m: '/product/v1/products/', body: J('fx_product.json') }];
  const { api } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: mockGM(routes) });
  api.Store.load(); await api.App.refreshProduct(); await api.App.runCompare(); await new Promise(r => setTimeout(r, 50));
  const s = api.App.state; assert.equal(s.sources.torob.status, 'error'); assert.match(s.sources.torob.error, /HTTP 500/);
  assert.ok(s.chart && s.chart.variants.length === 2); assert.equal(s.product.price, 2200000);
  assert.ok(api.Log.all().some(e => e.level === 'error' && e.scope === 'torob'));
});

test('UI: exactly ONE panel host, mount is idempotent, every tab renders, legacy panels are reported', async () => {
  const routes = [{ m: 'base-product/search', body: TOROB_SEARCH }, { m: 'base-product/sellers', body: TOROB_SELLERS }, { m: '/price-chart/', body: J('fx_price_chart.json') }, { m: '/product/v1/products/', body: J('fx_product.json') }];
  const { api, w } = makeEnv(BUYBOX + '<div id="ghpro12-host"></div>', undefined, { GM_xmlhttpRequest: mockGM(routes) });
  api.Store.load(); api.UI.mount(); api.UI.mount(); api.UI.mount();
  assert.equal(w.document.querySelectorAll('#ghafel-pro-host').length, 1);
  await api.App.refreshProduct(); await api.App.runCompare(); await new Promise(r => setTimeout(r, 50));
  const root = w.document.getElementById('ghafel-pro-host').shadowRoot;
  const cr = root.querySelectorAll('.primary-links a,.foot-credits a'); assert.equal(cr.length, 4); assert.ok([...cr].some(a=>a.href==='https://daramet.com/realmahdi')&&[...cr].some(a=>a.href==='https://t.me/RealMahdi_a')&&[...cr].some(a=>a.href==='https://t.me/GHAFEL_com')); assert.ok([...cr].every(a => a.rel.includes('noopener'))); const creditText=[...root.querySelectorAll('.foot')].map(x=>x.textContent).join(' '); assert.ok(creditText.includes('GHAFEL_com') && creditText.includes('RealMahdi_a') && creditText.includes('۶٬۴۰۰') && creditText.includes('ایده') && creditText.includes('سازنده و توسعه‌دهنده')); assert.ok(!creditText.includes('سازندهٔ اصلی')); assert.ok(root.querySelector('#pill').textContent.includes('تخفیف‌سنج'));
  assert.ok(root.querySelector('#price').textContent.includes('نوار خرید'));
  for (const t of ['compare', 'history', 'watch','tools','settings']) { api.App.state.tab = t; api.UI.render(); assert.ok(root.querySelector('#body').innerHTML.length > 20, t); assert.ok(root.querySelectorAll('#tabs .tab').length<=5); }
  api.App.state.tab = 'tools'; api.App.state.toolsView='log'; api.UI.render(); assert.ok(root.querySelector('.banner').textContent.includes('ghpro12-host'));
  api.App.state.tab = 'compare'; api.UI.render(); assert.ok(root.querySelectorAll('.offer').length === api.App.state.offers.length);
  assert.ok(![...root.querySelectorAll('.offer')].some(e => e.textContent.includes('TWSDX')) && !root.innerHTML.includes('2,590,000') && !root.innerHTML.includes('۲٬۵۹۰٬۰۰۰'));
  assert.ok(root.innerHTML.includes('نتایج ردشده'));
});

test('alerts: fires once per drop under target, not above, not repeatedly', () => {
  const { api } = makeEnv(); api.Store.load(); const p = api.Store.touchProduct('a', { watch: true, target: 1000, title: 'x', url: 'https://x' });
  assert.equal(api.Alerts.evaluate(p, 1200), false); assert.equal(api.Alerts.evaluate(p, 950), true); assert.equal(api.Alerts.evaluate(p, 950), false); assert.equal(api.Alerts.evaluate(p, 900), true);
});

test('Net: GM failure on Digikala falls back to page fetch; HTTP errors do not fall back; Torob has no fallback', async () => {
  let gmCalls = 0, fetchCalls = 0;
  const { api } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: o => { gmCalls++; setTimeout(() => o.onerror({ error: '' }), 0); }, fetch: async () => { fetchCalls++; return { ok: true, status: 200, text: async () => JSON.stringify(J('fx_price_chart.json')) }; } });
  const c = await api.Sources.dk.chart('23083919'); assert.equal(c.variants.length, 2); assert.equal(gmCalls, 1); assert.equal(fetchCalls, 1);
  await assert.rejects(api.Net.request('https://api.torob.com/x'), /خطای شبکه/); assert.equal(fetchCalls, 1);
});
test('local history: weak price source or empty title is not recorded', async () => {
  const { api, w } = makeEnv('<html><body><div><span>8,350,264</span></div></body></html>', 'https://www.digikala.com/product/dkp-1/x/', { GM_xmlhttpRequest: o => setTimeout(() => o.onerror({}), 0), fetch: async () => { throw new Error('x'); } });
  api.Store.load(); await api.App.refreshProduct(); assert.equal(Object.values(api.Store.get().products).every(p => p.local.length === 0), true);
});

test('UI: pill is draggable (drag moves + saves, tap opens); wide toggle; show-all for long lists; chrome never shrinks', async () => {
  const many = { results: Array.from({ length: 9 }, (_, i) => ({ shop_name: 'shop' + i + '.ir', price: 2000000 + i * 1000, page_url: 'https://torob.com/r/' + i })) };
  const exactSearch={search_id:'sid',results:[{name1:'هدفون بلوتوثی موزیک آپولو مدل YRB/22',name2:'',price:2100000,random_key:'exact',is_adv:false}]};
  const routes = [{ m: 'base-product/search', body: exactSearch }, { m: 'base-product/sellers', body: many }, { m: '/price-chart/', body: J('fx_price_chart.json') }, { m: '/product/v1/products/', body: J('fx_product.json') }];
  const { api, w } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: mockGM(routes) });
  api.Store.load(); api.UI.mount(); await api.App.refreshProduct(); await api.App.runCompare(); await new Promise(r => setTimeout(r, 50));
  const host = w.document.getElementById('ghafel-pro-host'), root = host.shadowRoot, pill = root.querySelector('#pill');
  host.getBoundingClientRect = () => { const l = parseFloat(host.style.left) || 0, t = parseFloat(host.style.top) || 0; return { left: l, top: t, width: 150, height: 40, right: l + 150, bottom: t + 40 }; };
  await new Promise(r => setTimeout(r, 40)); host.style.left = '0px'; host.style.top = '0px';
  const ev = (t, x, y) => pill.dispatchEvent(new w.MouseEvent(t, { clientX: x, clientY: y, bubbles: true }));
  ev('pointerdown', 10, 10); ev('pointermove', 200, 150); ev('pointerup', 200, 150);
  assert.equal(host.style.left, '190px'); assert.ok(!root.querySelector('#panel').classList.contains('open')); assert.equal(api.Store.get().settings.pos.left !== undefined, true);
  ev('pointerdown', 5, 5); ev('pointerup', 5, 5); assert.ok(root.querySelector('#panel').classList.contains('open'));
  api.App.state.tab = 'compare'; api.UI.render(); assert.equal(root.querySelectorAll('.offer').length, 5);
  root.querySelector('[data-act="toggleAll"]').click(); assert.equal(root.querySelectorAll('.offer').length, 9);
  const adv = root.innerHTML.indexOf('مشاور خرید'), first = root.innerHTML.indexOf('class="card offer'); assert.ok(adv > 0 && adv < first);
  root.querySelector('#wide').click(); assert.ok(root.querySelector('#panel').classList.contains('wide'));
  const css = root.querySelector('style').textContent; assert.match(css, /header,\.hero,\.tabs,\.foot\{flex-shrink:0\}/); assert.match(css, /\.body\{min-height:0/);
});

// ---- v14 ----
const routeBy = (fn) => (o) => { const r = fn(decodeURIComponent(o.url)); setTimeout(() => r ? o.onload({ status: r.status || 200, responseText: JSON.stringify(r.body) }) : o.onload({ status: 404, responseText: '' }), 0); };
const CAND = (name2, price, key) => ({ name1: 'هدفون بلوتوثی موزیک آپولو مدل YRB22', name2, price, random_key: key, is_adv: false });

test('torob: query ladder falls back to short brand+model query and reports what was tried', async () => {
  const urls = [];
  const gm = routeBy(u => { urls.push(u); if (u.includes('base-product/search')) return { body: { search_id: 's', results: /query=[^&]*yrb22/.test(u) ? [CAND('مشکی', 2100000, 'k1')] : [] } }; if (u.includes('/sellers/')) return { body: TOROB_SELLERS }; return null; });
  const { api, w } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: gm });
  api.Store.load(); await api.App.refreshProduct(); await api.App.runCompare();
  const t = api.App.state.sources.torob; assert.equal(t.status, 'ok'); assert.equal(t.tried.length, 1); assert.match(t.query, /yrb22/); assert.equal(api.App.state.offers.length + api.App.state.possibleOffers.length, 4); w.close();
});

test('torob: candidate switch replaces only Torob offers; manual query overrides the ladder', async () => {
  const searches = [];
  const gm = routeBy(u => { if (u.includes('base-product/search')) { searches.push(u); return { body: { search_id: 's', results: [CAND('مشکی', 2100000, 'k1'), CAND('سفید', 2300000, 'k2')] } }; }
    if (u.includes('prk=k1')) return { body: { results: [{ shop_name: 'A', price: 2000000, page_url: 'https://torob.com/r/a' }] } };
    if (u.includes('prk=k2')) return { body: { results: [{ shop_name: 'B', price: 2250000, page_url: 'https://torob.com/r/b' }] } }; return null; });
  const { api, w } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: gm });
  api.Store.load(); await api.App.refreshProduct(); await api.App.runCompare();
  let st = api.App.state; const visible=()=>st.offers.concat(st.possibleOffers); assert.equal(st.sources.torob.candidates.length, 2); assert.equal(st.sources.torob.chosenKey, 'k1'); assert.equal(visible()[0].seller, 'A');
  await api.App.pickCandidate('k2'); assert.equal(visible().length, 1); assert.equal(visible()[0].seller, 'B'); assert.equal(st.sources.torob.chosenKey, 'k2');
  searches.length = 0; await api.App.runCompare({ query: 'yrb22 apolo' }); assert.equal(searches.length, 1); assert.match(searches[0], /query=yrb22 apolo/); assert.deepEqual([...st.sources.torob.tried], ['yrb22 apolo']); w.close();
});

test('UI v14: tab memory, table view, resize + reset, edge snap, shortcut, manual-search box', async () => {
  const gm = routeBy(u => u.includes('base-product/search') ? { body: { search_id: 's', results: [{name1:'هدفون بلوتوثی موزیک آپولو مدل YRB/22',name2:'',price:2100000,random_key:'k1',is_adv:false}] } } : u.includes('/sellers/') ? { body: TOROB_SELLERS } : null);
  const { api, w } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: gm });
  api.Store.load(); api.Store.get().settings.tab = 'watch'; api.UI.mount();
  const host = w.document.getElementById('ghafel-pro-host'), root = host.shadowRoot;
  host.getBoundingClientRect = () => { const l = parseFloat(host.style.left) || 0, t = parseFloat(host.style.top) || 0; return { left: l, top: t, width: 150, height: 40, right: l + 150, bottom: t + 40 }; };
  assert.equal(api.App.state.tab, 'watch'); assert.ok(root.querySelector('.tab.on').textContent.includes('پیگیری'));
  root.querySelector('[data-tab="compare"]').click(); assert.equal(api.Store.get().settings.tab, 'compare'); assert.ok(root.querySelector('#q'));
  await api.App.refreshProduct(); await api.App.runCompare(); await new Promise(r => setTimeout(r, 30));
  root.querySelector('[data-act="toggleTable"]').click(); assert.equal(api.Store.get().settings.table, true); assert.equal(root.querySelectorAll('table.tb tr').length, api.App.state.offers.length); assert.equal(root.querySelectorAll('.offer').length, 0);
  const ev = (el, t, x, y) => el.dispatchEvent(new w.MouseEvent(t, { clientX: x, clientY: y, bubbles: true }));
  await new Promise(r => setTimeout(r, 40)); host.style.left = '0px'; host.style.top = '0px';
  const pill = root.querySelector('#pill'); ev(pill, 'pointerdown', 10, 10); ev(pill, 'pointermove', 20, 300); ev(pill, 'pointerup', 20, 300);
  assert.equal(host.style.left, '8px'); assert.equal(host.style.top, '290px');
  host.style.left = '0px'; host.style.top = '0px'; ev(pill, 'pointerdown', 10, 10); ev(pill, 'pointermove', 1000, 300); ev(pill, 'pointerup', 1000, 300); assert.equal(host.style.left, '866px');
  const rs = root.querySelector('#rs'); ev(rs, 'pointerdown', 0, 0); ev(rs, 'pointermove', 500, 600); ev(rs, 'pointerup', 500, 600);
  assert.deepEqual(JSON.parse(JSON.stringify(api.Store.get().settings.size)), { w: 500, h: 600 }); assert.equal(root.querySelector('#panel').style.width, '500px');
  rs.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true })); assert.equal(api.Store.get().settings.size, null);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyG', bubbles: true }));
  api.Main.init(); w.document.dispatchEvent(new w.KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyG', bubbles: true }));
  assert.ok(root.querySelector('#panel').classList.contains('open'));
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyG', bubbles: true })); assert.ok(!root.querySelector('#panel').classList.contains('open')); w.close();
});

// ---- regressions from real-world field log ----
test('match: different brand, same category, no model code is REJECTED even with >50% token overlap (real 429/mismatch log)', () => {
  const { api } = makeEnv();
  const r = api.Match.evaluate('مغز تخمه آفتابگردان خام ممتاز هوشمند کالا - 520 گرم', 'مغز تخمه آفتابگردان خام ممتاز زعفرینو');
  assert.equal(r.ok, false); assert.ok(r.flags.includes('no-model-code')); assert.ok(r.flags.includes('low-coverage'));
});
test('match: identical no-code product text still accepted (regression guard)', () => {
  const { api } = makeEnv(); const r = api.Match.evaluate('شیر کم چرب میهن یک لیتری', 'شیر کم چرب میهن یک لیتری');
  assert.equal(r.ok, true); assert.ok(r.score >= 0.75);
});

test('App: overlapping refreshProduct() calls do not fire duplicate Digikala product requests (fixes the 429 storm)', async () => {
  let calls = 0;
  const routes = (url) => { if (url.includes('/product/v1/products/')) { calls++; return { body: J('fx_product.json'), delay: 40 }; } if (url.includes('base-product/search')) return { body: { results: [] } }; return null; };
  const gm = (o) => { const r = routes(o.url); setTimeout(() => r ? o.onload({ status: 200, responseText: JSON.stringify(r.body) }) : o.onload({ status: 404, responseText: '' }), r?.delay || 0); };
  const { api } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: gm });
  api.Store.load();
  await Promise.all([api.App.refreshProduct(), api.App.refreshProduct(), api.App.refreshProduct()]);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(calls, 1);
});

test('App: a 429 on price-chart sets a cooldown; automatic retry is skipped until it expires; Retry-After header is honored', async () => {
  let chartCalls = 0;
  const gm = (o) => {
    if (o.url.includes('/price-chart/')) { chartCalls++; setTimeout(() => o.onload({ status: 429, responseText: '', responseHeaders: 'Retry-After: 5\\r\\n' }), 0); return; }
    if (o.url.includes('/product/v1/products/')) return setTimeout(() => o.onload({ status: 200, responseText: JSON.stringify(J('fx_product.json')) }), 0);
    setTimeout(() => o.onload({ status: 404, responseText: '' }), 0);
  };
  const { api } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: gm });
  api.Store.load(); await api.App.refreshProduct(); await new Promise(r => setTimeout(r, 30));
  assert.equal(chartCalls, 1); assert.ok(api.App.state.historyCooldownUntil - Date.now() > 4000);
  await api.App.refreshProduct(); await new Promise(r => setTimeout(r, 20)); assert.equal(chartCalls, 1); // still in cooldown, no retry
  await api.App.loadHistory(); assert.equal(chartCalls, 1); // manual retry also respects cooldown
  api.App.state.historyCooldownUntil = Date.now() - 1; await api.App.loadHistory(); await new Promise(r => setTimeout(r, 20)); assert.equal(chartCalls, 2); // cooldown expired: retries
});

test('UI: history tab disables "دریافت دوباره" and shows a countdown while in cooldown', async () => {
  const { api, w } = makeEnv(BUYBOX, undefined, { GM_xmlhttpRequest: o => setTimeout(() => o.onload({ status: 404, responseText: '' }), 0) }); api.Store.load(); api.UI.mount();
  await api.App.refreshProduct(); api.App.state.tab = 'history'; api.App.state.historyView='history'; api.App.state.historyCooldownUntil = Date.now() + 12000; api.UI.render();
  const root = w.document.getElementById('ghafel-pro-host').shadowRoot;
  const btn = root.querySelector('[data-act="reloadHistory"]'); assert.ok(btn.hasAttribute('disabled')); assert.match(btn.textContent, /منتظر بمانید/);
});

test('torob: long product headings search by model/core title and still reject a different model', () => {
  const { api } = makeEnv();
  const title = 'پرزگیر برقی لباس میجیا مدل MQXJQ01KL، دارای 1 عدد رول، سر متحرک، ابعاد 6×6×14 سانتی‌متر، وزن 210 گرم، 90 دقیقه فعالیت با یک بار شارژ';
  const prod = { title, altTitles: [] };
  assert.equal(api.Extract.coreTitle(title), 'پرزگیر برقی لباس میجیا مدل MQXJQ01KL');
  const queries = api.Sources.torob.queries(prod);
  assert.equal(queries[0], 'mqxjq01kl');
  assert.ok(!queries.includes(title));
  const good = api.Sources.torob.evalCand(prod, { name1: 'پرزگیر برقی لباس میجیا مدل MQXJQ01KL', name2: '' });
  const bad = api.Sources.torob.evalCand(prod, { name1: 'پرزگیر برقی لباس میجیا مدل MQXJQ00KL', name2: '' });
  assert.equal(good.ok, true); assert.equal(bad.ok, false); assert.ok(bad.flags.includes('model-mismatch'));
});

test('history: exact variant title wins over an earlier partial color match', () => {
  const { api } = makeEnv();
  const chart = { variants: [{ id: '0', title: 'سفید', points: [] }, { id: '1', title: 'سفید صدفی', points: [] }] };
  const picked = api.Sources.dk.pickVariant(chart, ['سفید صدفی', 'سفید']);
  assert.equal(picked.variant.title, 'سفید صدفی'); assert.equal(picked.exact, true);
});

test('matching: extra or multi-variant specs stay possible, never exact', () => {
  const { api } = makeEnv();
  const source = 'گوشی سامسونگ Galaxy A07 128GB RAM 4GB';
  const clear = api.Match.evaluate(source, 'گوشی سامسونگ Galaxy A07 128GB RAM 4GB');
  const ambiguous = api.Match.evaluate(source, 'گوشی سامسونگ Galaxy A07 ظرفیت 64GB و 128GB RAM 4GB و 6GB');
  const underSpecified = api.Match.evaluate('گوشی Apple iPhone 15 128GB', 'گوشی Apple iPhone 15 128GB RAM 6GB');
  assert.equal(api.Match.exact(clear), true);
  assert.equal(ambiguous.ok, true); assert.equal(ambiguous.level, 'medium'); assert.ok(ambiguous.flags.includes('ambiguous-spec')); assert.equal(api.Match.exact(ambiguous), false);
  assert.equal(underSpecified.ok, true); assert.equal(underSpecified.level, 'medium'); assert.equal(api.Match.exact(underSpecified), false);
});

test('Basalam live-source adapter: rial conversion, stock filtering, variant caution, and no secret', async () => {
  const calls=[];
  const body={products:[
    {id:11,name:'گوشی موبایل سامسونگ Galaxy A07 128GB RAM 4GB',price:635000000,primaryPrice:635000000,IsAvailable:true,IsSaleable:true,stock:2,has_variation:false,salampay_installments:[2],vendor:{name:'فروشگاه نمونه',identifier:'sample-shop'}},
    {id:12,name:'گوشی موبایل سامسونگ Galaxy A07 128GB RAM 4GB',price:600000000,IsAvailable:false,IsSaleable:false,vendor:{name:'ناموجود'}}
  ]};
  const {api}=makeEnv(undefined,undefined,{GM_xmlhttpRequest:o=>{calls.push(o);setTimeout(()=>o.onload({status:200,responseText:JSON.stringify(body)}),0);}});
  const result=await api.Sources.basalam.fetch({title:'گوشی موبایل سامسونگ Galaxy A07 128GB RAM 4GB',brand:'سامسونگ'});
  assert.equal(result.offers.length,1);assert.equal(result.offers[0].price,63500000);assert.equal(result.offers[0].availability,true);
  assert.equal(result.offers[0].hasInstallments,true);assert.equal(result.offers[0].seller,'فروشگاه نمونه');assert.equal(result.offers[0].matchLevel,'high');
  assert.ok(calls[0].url.startsWith('https://services.basalam.com/'));assert.equal(calls[0].anonymous,true);assert.equal(calls[0].headers.Authorization,undefined);
});

test('Emalls live-source adapter: reads public search and seller pages without Referer-dependent POSTs', async () => {
  const calls=[],title='گوشی موبایل سامسونگ Galaxy A07 128GB RAM 4GB',buy='https://click.emalls.ir/click?item=1';
  const searchHtml=`<div id="listdiv"><div class="product-block-parent in" id="prd-in-i7654321-e0"><div class="prd-info"><h2><a class="prd-name" href="/مشخصات_گوشی-سامسونگ~id~7654321">${title}</a></h2><div class="prd-price"><span>۵۶,۴۰۰,۰۰۰</span></div><span class="btn-see">مشاهده فروشندگان (۲)</span></div></div></div><div id="BoxPaging"></div>`;
  const sellerHtml=`<div class="shop-row exId-1 shop" data-mojod="1" endlist="0" data-sname="فروشگاه نمونه"><a class="shoplogotitle long-name">فروشگاه نمونه</a><div class="shop-prd-info"><h3 class="nameH3">${title}</h3></div><div class="shop-prd-price"><span class="shop-price esrever">۵۶,۴۰۰,۰۰۰</span><span class="lbl-update esrever">آخرین تغییر قیمت: <span>۲ روز پیش</span></span><span class="btn shop-button esrever" data-esrever="${[...buy].reverse().join('')}"></span></div></div><div class="shop-row exId-2 shop" data-mojod="0" endlist="0" data-sname="فروشگاه ناموجود"><a class="shoplogotitle">فروشگاه ناموجود</a><span class="shop-price esrever">۱</span></div>`;
  const {api}=makeEnv(undefined,undefined,{GM_xmlhttpRequest:o=>{calls.push(o);setTimeout(()=>o.onload({status:200,responseText:o.url.includes('~id~')?sellerHtml:searchHtml}),0);}});
  const result=await api.Sources.emalls.fetch({title,brand:'سامسونگ'});
  assert.equal(calls.length,2);assert.equal(calls[0].method,'GET');assert.ok(calls[0].url.includes('~skey~'));assert.equal(calls[0].headers.Referer,undefined);assert.equal(calls[1].method,'GET');
  assert.equal(result.offers.length,1);assert.equal(result.offers[0].seller,'فروشگاه نمونه');assert.equal(result.offers[0].price,56400000);
  assert.equal(result.offers[0].priceTimeLabel,'۲ روز پیش');assert.equal(result.offers[0].priceRecordedAt,null);assert.equal(result.offers[0].sellerUrl,buy);
  assert.equal(calls[0].anonymous,true);assert.equal(calls[0].headers.Authorization,undefined);
});

test('Emalls: skips an exact but empty seller page and keeps searching other exact candidates', async () => {
  const title='گوشی سامسونگ Galaxy A07 128GB RAM 4GB',search=`<div id="listdiv"><div class="product-block-parent in" id="prd-in-i101-e0"><a class="prd-name" href="/مشخصات-کالا~id~101">${title}</a><div class="prd-price"><span>۶۰,۰۰۰,۰۰۰</span></div></div><div class="product-block-parent in" id="prd-in-i102-e0"><a class="prd-name" href="/مشخصات-کالا~id~102">${title}</a><div class="prd-price"><span>۶۱,۰۰۰,۰۰۰</span></div></div></div><div id="BoxPaging"></div>`;
  const calls=[];
  const {api}=makeEnv(undefined,undefined,{GM_xmlhttpRequest:o=>{
    calls.push(o);
    const body=o.url.includes('~id~102')?'<div class="shop-row shop" data-mojod="1" endlist="0" data-sname="فروشندهٔ فعال"><a class="shoplogotitle">فروشندهٔ فعال</a><span class="shop-price">۶۱,۰۰۰,۰۰۰</span></div>':o.url.includes('~id~101')?'<div id="shops"></div>':search;
    setTimeout(()=>o.onload({status:200,responseText:body}),0);
  }});
  const result=await api.Sources.emalls.fetch({title});
  assert.equal(calls.filter(x=>x.url.includes('~id~')).length,2);
  assert.equal(result.offers.length,1);assert.equal(result.offers[0].seller,'فروشندهٔ فعال');
});

test('Emalls parser: rejects an unrecognized HTML response without fabricating products', () => {
  const {api}=makeEnv();assert.throws(()=>api.Sources.emalls.parseSearchHtml('<html><title>خطا</title></html>','https://emalls.ir/'),/ساختار شناخته‌شده/);
  assert.equal(api.Sources.emalls.parseSearchHtml('<div id="listdiv"><div class="product-block-parent in" id="prd-in-i0-e0"><a class="prd-name">کالای مبهم</a><div class="prd-price"><span>۱۰۰</span></div></div></div>','https://emalls.ir/').length,0);
});

test('safety: seller URLs allow only HTTP(S)', () => {
  const { api } = makeEnv();
  assert.equal(api.Model.offer({}).sellerUrl, '');
  assert.equal(api.Model.offer({ sellerUrl: 'javascript:alert(1)' }).sellerUrl, '');
  assert.equal(api.Model.offer({ sellerUrl: 'https://shop.example/item' }).sellerUrl, 'https://shop.example/item');
});

test('safety: CSV export neutralizes spreadsheet formula prefixes', () => {
  const { api } = makeEnv(); api.Store.load();
  api.Store.touchProduct('example:1', { title: '=1+1', local: [] });
  const csv = api.Exporter.csvFor('example:1', [{ t: Date.UTC(2026, 10, 1), price: 10, source: 'fixture' }]);
  assert.ok(csv.includes(",'=1+1,"));
});
