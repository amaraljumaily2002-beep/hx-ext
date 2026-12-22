// @description Ctrl+V داخل مراجعة الحالة يرفع لقطة الشاشة كصورة للحالة
// @match https://admin.hi-express.co/*
// @run-at document-idle
/* HX_OK */
(function () {
  'use strict';
  if (window.__hxPasteImg) return;
  window.__hxPasteImg = true;
  console.log('[HX-IMG] build 1');

  // ===== إعدادات =====
  const AUTO_UPLOAD = true;                 // الضغط على "رفع الصورة الجديدة" تلقائيًا
  const MAX_BYTES = 3.8 * 1024 * 1024;      // الحد في الموقع 4 ميغابايت، نصغّر الصورة إن زادت

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();

  async function waitFor(fn, ms) {
    const end = Date.now() + (ms || 5000);
    while (Date.now() < end) { const r = fn(); if (r) return r; await sleep(120); }
    return null;
  }

  function toast(msg, ok = true, ms = 4500) {
    if (!document.body) return;
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:30px;left:50%;transform:translateX(-50%);z-index:999999;' +
      'padding:10px 20px;border-radius:8px;color:#fff;font:14px sans-serif;max-width:90%;text-align:center;white-space:pre-line;' +
      'background:' + (ok ? '#25a37b' : '#d9534f');
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  const reviewDialog = () =>
    [...document.querySelectorAll('[role="dialog"]')]
      .filter(d => !d.closest('[aria-hidden="true"]'))
      .find(d => d.textContent.includes('مراجعة الحالة'));

  const findBtn = (dlg, part) =>
    [...dlg.querySelectorAll('button, [role="button"], a')].find(b => clean(b.textContent).includes(part));
  const fileInput = dlg => dlg.querySelector('input[type="file"]');
  const amazonSrc = dlg => {
    const i = [...dlg.querySelectorAll('img')].find(x => /amazonaws\.com/.test(x.src));
    return i ? i.src : '';
  };
  const noImageText = dlg => dlg.textContent.includes('لا توجد صورة');

  // تصغير الصورة إن تجاوزت الحد المسموح
  async function shrinkIfNeeded(file) {
    if (file.size <= MAX_BYTES) return file;
    const bmp = await createImageBitmap(file);
    let scale = 1;
    for (let i = 0; i < 4; i++) {
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      if (blob && blob.size <= MAX_BYTES) return new File([blob], 'status-' + Date.now() + '.jpg', { type: 'image/jpeg' });
      scale *= 0.75;
    }
    throw new Error('الصورة كبيرة جدًا حتى بعد التصغير');
  }

  let busy = false;
  async function uploadImage(dlg, file) {
    if (busy) return toast('جاري الرفع...', false);
    busy = true;
    try {
      const hadImage = !noImageText(dlg) && !!amazonSrc(dlg);
      if (hadImage && !confirm('هذه الحالة لها صورة بالفعل.\nهل تريد استبدالها بالصورة الملصوقة؟')) return;

      const noImgBefore = noImageText(dlg);
      const srcBefore = amazonSrc(dlg);

      // 1) افتح منطقة الرفع إن لم تكن ظاهرة
      let input = fileInput(dlg);
      if (!input) {
        const rb = findBtn(dlg, 'استبدال صورة');
        if (!rb) throw new Error('لم أجد زر "استبدال صورة الحالة"');
        rb.click();
        input = await waitFor(() => fileInput(dlg), 4000);
        if (!input) throw new Error('لم تظهر منطقة رفع الصورة');
      }

      // 2) ضع الصورة في حقل الملف
      const f = await shrinkIfNeeded(file);
      let out = f;
      if (!/\.(png|jpe?g|webp)$/i.test(f.name)) {
        const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
        out = new File([f], 'status-' + Date.now() + '.' + ext, { type: f.type || 'image/png' });
      }
      const dt = new DataTransfer();
      dt.items.add(out);
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));

      if (!AUTO_UPLOAD) return toast('أُضيفت الصورة. اضغط "رفع الصورة الجديدة"');

      // 3) اضغط "رفع الصورة الجديدة" عندما يتفعّل
      const up = await waitFor(() => {
        const b = findBtn(dlg, 'رفع الصورة');
        return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
      }, 8000);
      if (!up) return toast('أُضيفت الصورة لكن زر الرفع لم يتفعّل.\nاضغطه يدويًا', false, 7000);
      up.click();

      // 4) تأكد من النتيجة
      const ok = await waitFor(() => noImgBefore ? !noImageText(dlg) : amazonSrc(dlg) !== srcBefore, 12000);
      if (ok) toast('✅ تم رفع الصورة');
      else toast('⚠️ ضغطتُ رفع الصورة، تأكد أنها ظهرت', false, 7000);
    } catch (e) {
      console.log('[HX-IMG]', e);
      toast('تعذر: ' + (e.message || e), false, 7000);
    } finally {
      busy = false;
    }
  }

  // ===== الاختصار: Ctrl+V داخل نافذة مراجعة الحالة =====
  document.addEventListener('paste', e => {
    const dlg = reviewDialog();
    if (!dlg) return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    let file = null;
    for (const it of items) {
      if (it.kind === 'file' && it.type.startsWith('image/')) { file = it.getAsFile(); break; }
    }
    if (!file) return;               // لصق نص عادي: لا نتدخل
    e.preventDefault();
    e.stopImmediatePropagation();
    uploadImage(dlg, file);
  }, true);

  // ===== زر احتياطي في الشريط: يقرأ الصورة من الحافظة =====
  async function fromClipboardButton(dlg) {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find(t => t.startsWith('image/'));
        if (type) {
          const blob = await it.getType(type);
          const ext = (type.split('/')[1] || 'png').replace('jpeg', 'jpg');
          return uploadImage(dlg, new File([blob], 'status-' + Date.now() + '.' + ext, { type }));
        }
      }
      toast('لا توجد صورة في الحافظة. التقط لقطة شاشة أولًا', false);
    } catch (err) {
      toast('تعذر قراءة الحافظة. اسمح بالإذن أو استخدم Ctrl+V', false, 6000);
    }
  }

  function getBar(dlg) {
    let bar = dlg.querySelector('[data-hx-bar]');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.setAttribute('data-hx-bar', '1');
    bar.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;gap:8px;padding:4px 16px;direction:rtl;';
    const content = dlg.querySelector('.MuiDialogContent-root, [class*="DialogContent"]');
    if (content) content.prepend(bar);
    else if (dlg.firstElementChild) dlg.firstElementChild.appendChild(bar);
    else return null;
    return bar;
  }

  function inject() {
    const dlg = reviewDialog();
    if (!dlg) return;
    const bar = getBar(dlg);
    if (!bar || bar.querySelector('button[data-hx-pimg]')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('data-hx-pimg', '1');
    b.textContent = '📋 لصق صورة';
    b.title = 'يرفع لقطة الشاشة المنسوخة كصورة للحالة (أو اضغط Ctrl+V)';
    b.style.cssText = 'margin:4px 0;padding:8px 14px;border:0;border-radius:6px;cursor:pointer;' +
      'color:#fff;font-size:14px;background:#0c8599;order:6';
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fromClipboardButton(dlg); });
    bar.appendChild(b);
  }

  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(inject, 200); })
    .observe(document.documentElement, { childList: true, subtree: true });
})();
