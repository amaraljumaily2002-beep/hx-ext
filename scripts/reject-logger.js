// @description زر رفع مخالفة مندوب إلى Google Sheet
// @match https://admin.hi-express.co/*
// @run-at document-idle

(function () {
  'use strict';

  // ===== القيم =====
  const WEBHOOK = 'https://script.google.com/macros/s/AKfycbxW0NRzT8pVf3tmNH4yxzPEhUopSogaxVdTXwCt313wkU41zs57kUdkvcZPaLxWjXc0VQ/exec';
  const SECRET  = 'hx-2026-secret';
  // =================

  const BTN_ID = 'hx-violation-btn';
  const LABEL  = '📋 رفع مخالفة مندوب';
  const KEYS   = ['توجيه للعميل', 'نص فقط', 'صورة فقط', 'حالة مرفوضة', 'عميل واتساب', 'لصق صورة'];
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();

  function topButtons() {
    return [...document.querySelectorAll('button')].filter(b =>
      b.id !== BTN_ID && b.offsetParent !== null && !b.hasAttribute('data-hx-go') &&
      KEYS.some(k => clean(b.textContent).includes(k)));
  }

  function getReviewRoot() {
    const tb = topButtons()[0];
    if (!tb) return null;
    return tb.closest('[role="dialog"]') || document.body;
  }

  // يجد عنصر العنوان (السائق، المركز، الطلب) ويرجع الصف الذي يحويه
  function rowOf(root, label) {
    const els = [...root.querySelectorAll('span, p, div, label')]
      .filter(e => e.children.length === 0 && clean(e.textContent) === label);
    for (const el of els) {
      let cur = el;
      for (let i = 0; i < 3 && cur.parentElement; i++) {
        cur = cur.parentElement;
        const others = [...cur.querySelectorAll('p, button, a, h6, span')]
          .filter(x => x !== el && !x.contains(el) && clean(x.textContent) && clean(x.textContent) !== label);
        if (others.length) return { box: cur, el };
      }
    }
    return null;
  }

  function valueAfterLabel(root, label) {
    const r = rowOf(root, label);
    if (!r) return '';
    const val = [...r.box.querySelectorAll('p, button, a, h6, span')]
      .find(x => x !== r.el && !x.contains(r.el) && clean(x.textContent) && clean(x.textContent) !== label);
    return val ? clean(val.textContent) : '';
  }

  // رقم الطلب: أي رقم، نفضّل الرابط (button/a) لأنه الرقم الحقيقي
  function getOrder(root) {
    const r = rowOf(root, 'الطلب');
    if (!r) return '';
    const link = r.box.querySelector('button, a');
    if (link && clean(link.textContent)) return clean(link.textContent).replace(/^#/, '');
    // احتياط: آخر جزء بعد الشرطة المائلة
    const txt = valueAfterLabel(root, 'الطلب');
    const parts = txt.split('/').map(s => clean(s).replace(/^#/, '')).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : '';
  }

  function collect(root) {
    const driver = valueAfterLabel(root, 'السائق').replace(/\(مؤقت\)/g, '').trim();
    const order = getOrder(root).toUpperCase();
    const center = valueAfterLabel(root, 'المركز');
    const nameEl = document.querySelector('header h6');
    const employee = clean(nameEl ? nameEl.textContent : '').split(' ').slice(0, 2).join(' ');
    return { driver, order, center, employee };
  }

  function flash(btn, text, color) {
    btn.textContent = text;
    btn.style.background = color;
    setTimeout(() => {
      btn.textContent = LABEL;
      btn.style.background = '#0d9488';
      btn.disabled = false;
    }, 2500);
  }

  function onClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget;
    const root = getReviewRoot() || document.body;
    const data = collect(root);

    if (!data.order || !data.driver) {
      console.warn('[HX Logger] بيانات ناقصة:', data);
      flash(btn, !data.driver ? '⚠️ السائق ناقص' : '⚠️ الطلب ناقص', '#d97706');
      return;
    }

    btn.disabled = true;
    btn.textContent = '... جاري الرفع';

    GM_xmlhttpRequest({
      method: 'POST',
      url: WEBHOOK,
      data: JSON.stringify({ secret: SECRET, ...data }),
      headers: { 'Content-Type': 'text/plain' },
      onload: r => {
        const res = (r.responseText || '').trim();
        console.log('[HX Logger]', data, '→', res);
        if (res === 'ok') flash(btn, '✅ تم الرفع', '#16a34a');
        else if (res === 'duplicate') flash(btn, '⚠️ مرفوع مسبقاً', '#d97706');
        else flash(btn, '❌ ' + res.slice(0, 25), '#dc2626');
      },
      onerror: () => flash(btn, '❌ فشل الاتصال', '#dc2626')
    });
  }

  function inject() {
    const anchors = topButtons();
    const existing = document.getElementById(BTN_ID);

    if (!anchors.length) {
      if (existing) existing.remove();
      return;
    }
    const anchor = anchors[0];
    if (existing && existing.parentElement === anchor.parentElement) return;
    if (existing) existing.remove();

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = LABEL;
    btn.style.cssText = [
      'background:#0d9488', 'color:#fff', 'border:0', 'border-radius:4px',
      'padding:6px 14px', 'font:inherit', 'font-size:13px', 'font-weight:500',
      'cursor:pointer', 'margin:0 4px',
      'height:' + (anchor.offsetHeight || 36) + 'px'
    ].join(';');
    btn.addEventListener('click', onClick);

    anchor.parentElement.insertBefore(btn, anchor);
  }

  new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
  setInterval(inject, 800);
  inject();

  console.log('[HX Logger] v2.5 loaded');
})();