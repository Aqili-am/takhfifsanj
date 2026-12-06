# سورس تخفیف‌سنج ۱۵.۴.۵

این پروژه سورس افزونهٔ مستقل و userscript تخفیف‌سنج است. برای نصب یا اجرای افزونه نیازی به سرور، پل محلی، Node.js یا کلید API نیست؛ Node.js فقط برای ساخت بسته‌ها از سورس لازم است.

## ساخت و آزمون

- `npm run build` فایل userscript و خروجی‌های Chrome/Firefox را می‌سازد.
- `npm test` تست‌های خودکار mock را اجرا می‌کند.
- گزارش رفع ایمالز در نسخهٔ ۱۵.۴.۶ در `docs/REPORT_15_4_6_FA.md` و راهنمای نصب در `docs/INSTALL_FA.md` است.
- `npm run test:live-emalls` یک درخواست خواندنی واقعی به ایمالز می‌فرستد؛ این تست از `npm test` جداست و آزمون مرورگر واقعی محسوب نمی‌شود.

## اعتبار

ایده و موتور اولیه: GHAFEL_com — https://t.me/GHAFEL_com  
سازنده و توسعه‌دهندهٔ نسخهٔ فعلی: RealMahdi_a — https://t.me/RealMahdi_a


[دانلود نسخهٔ ۱۵.۴.۶](https://github.com/Aqili-am/takhfifsanj/releases/tag/v15.4.6) · [راهنمای نصب](docs/INSTALL_FA.md) · [گزارش تغییرات](docs/REPORT_15_4_6_FA.md)

سازنده و توسعه‌دهندهٔ نسخهٔ فعلی: RealMahdi_a  
ایده و موتور اولیه: GHAFEL_com

طبق گزارش نسخه، ۶۸ آزمون mock پاس شده‌اند. آزمون HTTP زنده ایمالز با Node در گزارش ثبت شده؛ اجرای افزونه در مرورگر واقعی تست نشده است.
