// Separate opt-in live smoke test. Run `npm run build` first, then `npm run test:live-emalls`.
// It makes two anonymous, read-only GET requests and does not use a proxy, API key, or cookie jar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const api=vm.runInThisContext(fs.readFileSync(new URL('../dist/ghafel13.test.js',import.meta.url),'utf8'));
const emalls=api.Sources.emalls;
const query='VR2010V-IBL';
const searchUrl='https://emalls.ir'+emalls.path(query);
const searchResponse=await fetch(searchUrl,{headers:{Accept:'text/html,application/xhtml+xml'},signal:AbortSignal.timeout(20000)});
assert.equal(searchResponse.status,200,`Emalls search returned HTTP ${searchResponse.status}`);
const searchHtml=await searchResponse.text();
const products=emalls.parseSearchHtml(searchHtml,searchUrl);
const candidate=products.find(p=>/VR2010V-IBL/i.test(p.title));
assert.ok(candidate,'No public Emalls product with model VR2010V-IBL was parsed');

const detailResponse=await fetch(candidate.link,{headers:{Accept:'text/html,application/xhtml+xml'},signal:AbortSignal.timeout(20000)});
assert.equal(detailResponse.status,200,`Emalls product page returned HTTP ${detailResponse.status}`);
const offers=emalls.parseSellerHtml(await detailResponse.text(),candidate.id);
assert.ok(offers.length>0,'No available seller rows were parsed from the Emalls product page');
console.log(JSON.stringify({query,httpSearch:searchResponse.status,products:products.length,match:candidate.title,displayPriceToman:candidate.price,httpProduct:detailResponse.status,offers:offers.length}));
