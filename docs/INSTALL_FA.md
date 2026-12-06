# نصب تخفیف‌سنج ۱۵.۴.۵

## Chrome، Edge و Brave

1. `Takhfifsanj_15.4.6_Chrome.zip` را استخراج کنید.
2. `chrome://extensions` را باز و **Developer mode** را روشن کنید.
3. **Load unpacked** را بزنید و پوشه‌ای را انتخاب کنید که `manifest.json` در آن است.

این روش نصب محلی/توسعه است؛ بسته در Chrome Web Store منتشر نشده است.

## Firefox

1. `Takhfifsanj_15.4.6_Firefox.zip` را استخراج کنید.
2. در `about:debugging#/runtime/this-firefox`، گزینهٔ **Load Temporary Add-on…** را بزنید و `manifest.json` را انتخاب کنید.

این نصب موقت است و با بستن Firefox حذف می‌شود. نصب دائمی در Firefox Stable نیازمند امضای AMO است؛ این بسته امضای موزیلا ندارد.

## Tampermonkey

فایل `Takhfifsanj_15.4.6.user.js` را در یک اسکریپت جدید وارد و ذخیره کنید. هنگام نخستین استفاده، مجوز درخواست بین‌دامنه‌ای را برای دامنه‌های منابع تأیید کنید. Userscript از مسیر شبکهٔ Tampermonkey استفاده می‌کند و background افزونه در آن اجرا نمی‌شود.
