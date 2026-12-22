# Al-Jumaily — إضافة Chrome/Edge موحّدة

كل أدوات Hi-Express في إضافة واحدة، تتزامن عبر GitHub.

## الهيكل
- `scripts/*.js`  وحدات الأدوات (كل ملف وحدة). رأس الملف يحدد المواقع ووقت التشغيل:
  ```
  // @match https://admin.hi-express.co/*   (يتكرر)
  // @run-at document-start | document-end | document-idle
  // @world MAIN | ISOLATED                   (الافتراضي MAIN)
  // @disabled                                (لإيقاف الوحدة)
  ```
- `core/bridge.js` + `core/shim.js`  طبقة توافق تحاكي GM_* (التخزين، الطلبات، فتح التبويبات).
- `background.js`  الطلبات عبر الإضافة + إعادة التحميل الذاتي عند تغيّر `build.txt`.
- `build.ps1`  يولّد `manifest.json` و`build.txt` تلقائياً.
- `sync.ps1` / `pull.ps1` / `install.ps1`  المزامنة التلقائية مع GitHub.

## إضافة وحدة جديدة
ضع ملف `.js` في `scripts/` مع الرأس المناسب. خلال ثوانٍ يُرفع إلى GitHub،
وتسحبه باقي الأجهزة وتعيد الإضافة تحميل نفسها. حدّث الصفحات المفتوحة بـ F5.

## ملاحظات
- لإيقاف وحدة: أضف `// @disabled` في أول ملفها.
- `GM_xmlhttpRequest` يمنع العناوين المحلية (localhost والشبكات الخاصة) لأسباب أمنية.
- FormData في `GM_xmlhttpRequest` يدعم القيم النصية فقط (الملفات غير مدعومة).
