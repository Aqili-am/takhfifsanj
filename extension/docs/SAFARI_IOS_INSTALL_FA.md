# نسخهٔ Safari برای iPhone و iPad

پوشهٔ `extension/build/safari` یک Safari Web Extension آمادهٔ بسته‌بندی دارد؛ فایل‌های JS/HTML/CSS همان نسخهٔ اصلی‌اند و manifest فقط به سایت‌های فروشگاهی شناخته‌شده محدود شده است.

## نصب روی دستگاه Apple

این ZIP به‌تنهایی اپ iPhone یا فایل IPA قابل نصب نیست. Safari در iOS افزونه را داخل یک اپ iOS نصب می‌کند. برای بسته‌بندی وبی، حساب Apple Developer Program و یک رکورد اپ در App Store Connect لازم است؛ Xcode یا Mac لازم نیست.

1. `Takhfifsanj_15.4.5_Safari_iOS.zip` را از حالت فشرده خارج کنید.
2. در App Store Connect یک اپ iOS بسازید و شناسهٔ bundle یکتای خودتان را انتخاب کنید.
3. در بخش **Users and Access → Xcode Cloud → Safari Web Extension Packager**، محتویات ZIP را بارگذاری کنید.
4. بعد از پایان بسته‌بندی، build را با TestFlight نصب کنید یا برای بررسی App Store بفرستید.
5. روی iPhone در **Settings → Apps → Safari → Extensions** افزونه را فعال کنید و دسترسی سایت‌های لازم را بدهید.
6. در Safari صفحهٔ محصول دیجی‌کالا را باز کنید و از دکمهٔ Extensions، تخفیف‌سنج را فعال کنید.

محدودیت‌ها:

- Safari روی iPhone ممکن است برای اجرای اسکریپت روی سایت‌ها تأیید دسترسی جدا بخواهد.
- بسته‌بندی، امضا، بازبینی Apple و نصب TestFlight در این محیط قابل انجام نیست؛ بستهٔ وب‌افزونه تولید شده ولی روی دستگاه واقعی Safari آزمایش نشده است.
- دسترسی صفحه به سایت‌های شناخته‌شدهٔ موجود در manifest محدود شده است؛ درخواست‌های API ترب و دیجی‌کالا همچنان به مجوز شبکه نیاز دارند.