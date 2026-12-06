import fs from 'fs'; import path from 'path';
const dir = 'src', files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
const body = files.map(f => `\n// ---- ${f} ----\n` + fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const HEADER = `// ==UserScript==
// @name         تخفیف‌سنج
// @namespace    ghafel-com-pro
// @version      15.4.6
// @description  مقایسهٔ قیمت ترب، باسلام و ایمالز، تاریخچهٔ دیجی‌کالا و ابزار خرید محلی — یک پنل واحد
// @author       RealMahdi_a (Creator & Development)
// @contributor  GHAFEL_com (Initial Idea & Base Engine)
// @homepageURL  https://aqilistudio.ir/
// @supportURL   https://t.me/RealMahdi_a
// @match        https://digikala.com/*
// @match        https://www.digikala.com/*
// @match        https://torob.com/*
// @match        https://www.torob.com/*
// @match        https://emalls.ir/*
// @match        https://www.emalls.ir/*
// @match        https://technolife.com/*
// @match        https://www.technolife.com/*
// @match        https://basalam.com/*
// @match        https://www.basalam.com/*
// @match        https://banimode.com/*
// @match        https://www.banimode.com/*
// @match        https://okala.com/*
// @match        https://www.okala.com/*
// @match        https://mobile140.com/*
// @match        https://www.mobile140.com/*
// @match        https://digistyle.com/*
// @match        https://www.digistyle.com/*
// @match        https://snappshop.ir/*
// @match        https://www.snappshop.ir/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @connect      api.torob.com
// @connect      torob.com
// @connect      api.digikala.com
// @connect      www.digikala.com
// @connect      services.basalam.com
// @connect      emalls.ir
// @noframes
// @run-at       document-idle
// ==/UserScript==
/* تخفیف‌سنج 15.4.6 — Initial Idea & Base Engine: GHAFEL_com (https://t.me/GHAFEL_com) · Creator & Development: RealMahdi_a (https://t.me/RealMahdi_a) · Website: https://aqilistudio.ir/
   Built from readable modules in /src. The 8.7 engine logic is preserved in src/06-extract.js (extraction),
   src/07-match.js (baseline rule) and src/08-sources.js (Torob flow). */
`;
const names = 'U,Log,Store,Net,Model,Extract,Match,Sources,Analysis,App,Alerts,Exporter,LocalTools,UI,Main';
fs.writeFileSync('dist/Takhfifsanj_15.user.js', HEADER + `(function () {\n'use strict';\n${body}\n\nMain.init();\n})();\n`);
fs.writeFileSync('dist/ghafel13.test.js', `(function(){\n'use strict';\n${body}\nreturn {${names}};\n})()`);
console.log('built', files.length, 'modules');
