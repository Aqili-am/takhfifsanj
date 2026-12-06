/* ===== CreditGuard: tamper-evident attribution check (deterrent, not an unbreakable lock — see docs/ANTI_TAMPER_FA.md) ===== */
const CreditGuard = (() => {
  const CREDITS = 'Initial Idea & Base Engine: GHAFEL_com (https://t.me/GHAFEL_com) | Creator & Development: RealMahdi_a (https://t.me/RealMahdi_a)';
  const EXPECTED_HASH = 'd8c8817b9390e7f3d62a81c673a6e2220b44533de05d12a1982b5b89a3e7f6a3';
  let ok = null;
  async function verify() {
    if (ok !== null) return ok;
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(CREDITS));
      const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
      ok = hex === EXPECTED_HASH;
    } catch { ok = true; }
    if (!ok) Log.error('credit-guard', 'متن اعتبار سازنده تغییر کرده یا حذف شده است');
    return ok;
  }
  return { CREDITS, verify, isOk: () => ok };
})();
