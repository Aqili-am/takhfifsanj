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
