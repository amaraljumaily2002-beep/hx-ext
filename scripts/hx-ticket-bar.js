// @description صفحة التذكرة: زر "تمت المعالجة" أعلى تفاصيل الطلب
// @match https://admin.hi-express.co/*
// @run-at document-idle
// @world ISOLATED
(function () {
  'use strict';
  const BAR_ID = 'hx-ticket-bar';
  const CODE_RE = /^[A-Z]{2,3}\d{9,}(-[A-Z]{1,3})?$/;

  // رقم الطلب الظاهر بصفحة التذكرة
  function pageCode() {
    for (const e of document.querySelectorAll('h1, h2, h3, h4, h5, h6, p, span, div, a, button')) {
      if (e.children.length || e.closest('[role="dialog"], [role="grid"], table')) continue;
      const t = (e.textContent || '').trim();
      if (CODE_RE.test(t)) return t;
    }
    return '';
  }

  function sync() {
    const X = window.HXAPI;
    const code = /^\/tickets\/\d+/.test(location.pathname) ? pageCode() : '';
    let bar = document.getElementById(BAR_ID);
    if (bar && bar.dataset.code !== code) { bar.remove(); bar = null; }
    if (!code || bar || !X) return;
    const getOrder = async () => {
      const o = await X.searchOrder(code);
      if (!o || o.order_identifier !== code || pageCode() !== code) throw new Error('لم أتأكد من الطلب، حدّث الصفحة وأعد المحاولة');
      return o;
    };
    bar = X.h('span', { id: BAR_ID }, X.processedButton(getOrder));
    bar.dataset.code = code;
    // أعلى بطاقة "تفاصيل الطلب" من جهة اليسار (يم أيقونة العين)
    const title = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, p, span, div')]
      .find(e => !e.children.length && (e.textContent || '').trim() === 'تفاصيل الطلب');
    if (title) {
      const row = title.parentElement;
      if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
      bar.style.cssText = 'position:absolute;left:56px;top:6px;z-index:5';
      row.appendChild(bar);
    } else {
      bar.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:1200';
      document.body.appendChild(bar);
    }
  }

  let timer = null;
  new MutationObserver(() => {
    if (!timer) timer = setTimeout(() => { timer = null; sync(); }, 300);
  }).observe(document.documentElement, { childList: true, subtree: true });
  sync();
})();
