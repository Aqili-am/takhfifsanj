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
