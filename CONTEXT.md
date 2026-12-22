# Al-Jumaily — سياق المشروع (اقرأه أولاً)

إضافة Chrome/Edge شخصية تجمع أدوات موقع Hi-Express (لوحة الإدارة) وواتساب ويب.
كانت سابقاً سكربتات Tampermonkey، والآن وحدات JavaScript داخل إضافة واحدة تتزامن عبر GitHub.

- المستودع (عام): https://github.com/amaraljumaily2002-beep/hx-ext
- المجلد المحلي على كل جهاز: `C:\my-ext` (يُحمَّل في المتصفح بـ Load unpacked)
- فهرس الوحدات الحالي (يُولَّد تلقائياً): `INDEX.md` — افتح منه فقط الوحدات المتعلقة بالطلب.
- المستخدم عراقي، يكتب بالعربية، الواجهة عربية RTL (Material UI على admin.hi-express.co).

## كيف يعمل التسليم
1. المستخدم ينسخ ملف الوحدة إلى `C:\my-ext\scripts\` (ملف واحد كامل يستبدل القديم).
2. `sync.ps1` (مهمة خلفية) يرفعه إلى GitHub تلقائياً، و`build.ps1` يعيد توليد `manifest.json` و`INDEX.md` و`build.txt`.
3. الإضافة تكتشف تغيّر `build.txt` وتعيد تحميل نفسها خلال دقيقة؛ المستخدم يحدّث الصفحة بـ F5.
**لذلك: أعطِ دائماً ملف الوحدة كاملاً جاهزاً للنسخ، لا مقاطع. لا تعدّل core/ أو build.ps1 إلا بطلب صريح وبعد التنبيه.**

## هيكل المشروع
- `scripts/*.js` وحدات الأدوات (كل ملف وحدة مستقلة داخل IIFE).
- `core/bridge.js` (عالم معزول: يتصل بـ chrome.*) و`core/shim.js` (يحاكي GM_*، يعمل في MAIN وISOLATED).
- `background.js` ينفّذ GM_xmlhttpRequest/GM_openInTab ويعيد تحميل الإضافة عند تغيّر build.txt.
- `build.ps1` يقرأ رؤوس الوحدات ويولّد المانيفست. `sync.ps1`/`pull.ps1`/`install.ps1` للمزامنة.

## رأس كل وحدة (أسطر تعليق في أول الملف)
```
// @description وصف قصير بالعربية (يظهر في INDEX.md)
// @match https://admin.hi-express.co/*      (يتكرر؛ بدونه يعمل على الموقعين)
// @match https://web.whatsapp.com/*
// @run-at document-start | document-end | document-idle   (الافتراضي idle)
// @world MAIN | ISOLATED                    (الافتراضي MAIN)
// @disabled                                 (لإيقاف الوحدة)
```
- استخدم `document-idle` ما لم تكن تحتاج اعتراض XHR/fetch مبكراً.
- `ISOLATED` للوحدات التي تستخدم innerHTML على واتساب (Trusted Types) ولا تحتاج متغيرات الصفحة. بقية الوحدات `MAIN`.

## واجهة Tampermonkey المتاحة داخل الوحدات (طبقة التوافق)
`GM_getValue/GM_setValue/GM_deleteValue/GM_addValueChangeListener(key,(k,old,new,remote)=>…)`،
`GM_xmlhttpRequest({method,url,headers,data,responseType,withCredentials,timeout,onload,onerror,ontimeout})`،
`GM_openInTab(url,{active,insert,setParent})`، `GM_setClipboard`، `unsafeWindow`(=window)، `HX.on()`(=true)، `GM_registerMenuCommand`(لا يفعل شيئاً).
قيود: التخزين مشترك بين تبويبي الأدمن وواتساب (chrome.storage.local) • FormData في GM_xmlhttpRequest يدعم النصوص فقط •
الطلبات إلى localhost والشبكات الداخلية محظورة • لا eval (واتساب يمنعه) • أخطاء الوحدات تظهر في شريط أحمر أسفل الصفحة.

## اصطلاحات الواجهة المشتركة
- شريط أزرار مراجعة الحالة: `[data-hx-bar]` داخل `.MuiDialogContent-root` (flex، RTL)، ترتيب الأزرار بخاصية `order`:
  1 توجيه للعميل • 2 نص فقط • 3 صورة فقط • 4 حالة مرفوضة • 5 عميل واتساب • 6 لصق صورة. كل وحدة تنشئ الشريط إن لم يوجد.
- نافذة المراجعة تُعرف بالنص "مراجعة الحالة" داخل `[role="dialog"]`.
- رسائل toast صغيرة أسفل الصفحة، ألوان الأزرار: #2f9e44 أخضر، #6741d9 بنفسجي، #0d9488 تركوازي.
- الوحدات تعتمد على MutationObserver + مؤقت قصير (150–300ms) لإعادة الحقن.

## معلومات API الداخلي (api.hi-express.co/api/v2) كما تستخدمها الوحدات
- التوكن: ترويسة `Authorization: Bearer …` تُلتقط من طلبات الصفحة، أو كوكي `hi-express-t0k3N`، ويُخزَّن `hx_token` لواتساب.
- `GET /order/{id}`، `GET /order/list?search=`، `GET /tickets/order/{id}`، `GET /department`،
  `POST /tickets` (FormData)، `POST /comments`، `PUT /tickets/transfer/{id}`.
- رقم الطلب يظهر بصيغ مثل `KRP2841797683696`، `BXO-…`، `BGH…`.

## قواعد عمل مع المستخدم
- أجب بالعربية، قصيراً ومباشراً، وبخطوات مرقّمة عند الشرح. المستخدم غير مبرمج: أعطه أوامر جاهزة وانتظر نتيجة كل أمر.
- ملفات `.ps1` يجب أن تكون **ASCII فقط** (بدون عربي حتى في النصوص): Windows PowerShell 5.1 يقرؤها بترميز ANSI فيكسر النص العربي الكود.
- أوامر PowerShell تُنفَّذ **واحداً واحداً** (لصق عدة أوامر معاً يدمجها).
- لا تضع أسراراً جديدة في المستودع (عام). الـ Webhook والسر الحاليان مكتوبان عمداً في reject-logger وagent-complaints بموافقة المستخدم.
- لا تغيّر سلوك وحدات لم يُطلب تعديلها. أبقِ التعليقات والرسائل الظاهرة بالعربية.
- اختبر منطقك قبل التسليم قدر الإمكان (jsdom لمحاكاة DOM)، وقل بصراحة ما لم تستطع اختباره على المواقع الحقيقية.
- عند الفشل اطلب: نص الخطأ الأحمر من الشريط الأحمر أو Console (F12)، أو لقطة لـ Inspect للعنصر المعني.
