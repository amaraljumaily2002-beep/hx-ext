// @description في مراجعة الحالة: كل تذاكر الطلب مع التعليق والتحويل وفتح تذكرة جديدة وتمت المعالجة
// @match https://admin.hi-express.co/*
// @run-at document-idle
// @world ISOLATED
(function () {
  'use strict';
  const BOX_ID = 'hx-aud-tk';
  const CODE_RE = /^[A-Z]{3}\d{10,}$/;
  let seq = 0;
  const X = () => window.HXAPI;

  const reviewDialog = () => [...document.querySelectorAll('[role="dialog"]')]
    .find(d => !d.closest('[aria-hidden="true"]') && d.textContent.includes('مراجعة الحالة'));

  function getCode(dlg) {
    for (const e of dlg.querySelectorAll('button, a')) {
      const t = (e.textContent || '').replace(/\s+/g, '').toUpperCase();
      if (CODE_RE.test(t)) return t;
    }
    return '';
  }

  function ensureBox(dlg) {
    let box = dlg.querySelector('#' + BOX_ID);
    if (box) return box;
    box = X().h('div', { id: BOX_ID, style: 'margin:6px 16px;max-height:40vh;overflow:auto;flex-shrink:0;padding:8px 10px;border:1px solid #dee2e6;border-radius:8px;background:#f8f9fa;direction:rtl;font:13px Tahoma,sans-serif;color:#222;text-align:right' });
    const bar = dlg.querySelector('[data-hx-bar]');
    if (bar) bar.insertAdjacentElement('afterend', box);
    else {
      const c = dlg.querySelector('.MuiDialogContent-root, [class*="DialogContent"]') || dlg.firstElementChild;
      if (!c) return null;
      c.prepend(box);
    }
    return box;
  }

  async function load(dlg, force) {
    const x = X();
    if (!x) return;
    const box = ensureBox(dlg);
    if (!box) return;
    const code = getCode(dlg);
    if (!code) { if (box.style.display !== 'none') box.style.display = 'none'; return; }
    if (box.style.display === 'none') box.style.display = '';
    if (!force && box.dataset.code === code) return;          // نفس الطلب: لا نعيد الجلب
    box.dataset.code = code;
    const my = ++seq;
    box.textContent = '🎫 جارٍ فحص التذاكر...';
    try {
      const order = await x.searchOrder(code);
      if (my !== seq) return;
      if (!order) throw new Error('لم أجد الطلب في النظام');
      box.textContent = '';
      box.appendChild(x.ticketsPanel(order, { extra: [x.processedButton(async () => order, () => load(dlg, true))] }));
    } catch (e) {
      if (my !== seq) return;
      box.textContent = '🎫 تعذر فحص التذاكر: ' + x.errText(e) + ' ';
      box.appendChild(x.btn('إعادة المحاولة', '#1971c2', async () => load(dlg, true)));
    }
  }

  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { const dlg = reviewDialog(); if (dlg) load(dlg, false); }, 250);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
