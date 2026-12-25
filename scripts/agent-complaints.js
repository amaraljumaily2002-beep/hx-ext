// @description زر رفع مخالفة وكيل إلى Google Sheet
// @match https://admin.hi-express.co/*
// @run-at document-idle
(function () {
  'use strict';

  const BTN_ID = 'hx-agent-btn';
  const MODAL_ID = 'hx-agent-modal';
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const STATUS_TEXTS = ['فشل التوصيل'];

  // ===== الإعدادات (نفس رابط وسر المخالفات) =====
  const DEFAULT_WEBHOOK = 'https://script.google.com/macros/s/AKfycbxW0NRzT8pVf3tmNH4yxzPEhUopSogaxVdTXwCt313wkU41zs57kUdkvcZPaLxWjXc0VQ/exec';
  const DEFAULT_SECRET  = 'hx-2026-secret';
  function getConfig() {
    return { url: GM_getValue('webhook', '') || DEFAULT_WEBHOOK, secret: GM_getValue('secret', '') || DEFAULT_SECRET };
  }
  function setupConfig() {
    const url = prompt('الصق رابط الشيت (Webhook):', GM_getValue('webhook', ''));
    if (url === null) return false;
    const secret = prompt('اكتب الكلمة السرية:', GM_getValue('secret', ''));
    if (secret === null) return false;
    GM_setValue('webhook', url.trim());
    GM_setValue('secret', secret.trim());
    return true;
  }

  // ===== قراءة البيانات من الصفحة =====
  function leafEls() {
    return [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,div,a,button')]
      .filter(e => e.children.length === 0 && e.offsetParent !== null);
  }
  function getOrderEl() {
    const re = /^[A-Za-z]{2,4}-?\d{9,}(-[A-Za-z]{1,3})?$/;
    let best = null, size = 0;
    leafEls().forEach(e => {
      const t = clean(e.textContent);
      if (!re.test(t)) return;
      const fs = parseFloat(getComputedStyle(e).fontSize) || 0;
      if (fs > size) { size = fs; best = e; }
    });
    return best;
  }
  function getOrder() {
    const el = getOrderEl();
    return el ? clean(el.textContent).toUpperCase() : '';
  }
  function getEmployee() {
    const el = document.querySelector('header h6');
    return clean(el ? el.textContent : '').split(' ').slice(0, 2).join(' ');
  }
  function getStatusEl(orderEl) {
    const root = (orderEl && (orderEl.closest('.MuiPaper-root') || orderEl.parentElement.parentElement.parentElement)) || document.body;
    return leafEls().find(e => root.contains(e) && STATUS_TEXTS.includes(clean(e.textContent)));
  }

  // ===== النافذة =====
  function field(label, id, tag, ro, val, ph) {
    const base = 'width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #cbd5e1;border-radius:6px;font:inherit;font-size:14px;direction:rtl;';
    const el = tag === 'textarea'
      ? '<textarea id="' + id + '" rows="4" placeholder="' + (ph || '') + '" style="' + base + 'resize:vertical;"></textarea>'
      : '<input id="' + id + '" ' + (ro ? 'readonly' : '') + ' value="' + (val || '') + '" placeholder="' + (ph || '') + '" style="' + base + (ro ? 'background:#f1f5f9;color:#475569;' : '') + '">';
    return '<label style="display:block;margin-bottom:12px;font-size:13px;color:#334155;font-weight:500;">' + label + el + '</label>';
  }

  function openModal() {
    if (document.getElementById(MODAL_ID)) return;
    const order = getOrder();
    const employee = getEmployee();
    if (!order) return alert('لم أجد رقم الطلب في هذه الصفحة');

    const ov = document.createElement('div');
    ov.id = MODAL_ID;
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.5);z-index:2147483000;display:flex;align-items:center;justify-content:center;direction:rtl;font-family:Rubik,Tahoma,sans-serif;';
    ov.innerHTML =
      '<div style="background:#fff;border-radius:12px;width:440px;max-width:92vw;max-height:92vh;overflow:auto;box-shadow:0 10px 40px #0004;">' +
        '<div style="background:#0d9488;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0;font-size:16px;font-weight:600;">📝 رفع مخالفة وكيل</div>' +
        '<div style="padding:18px;">' +
          field('رقم الطلب', 'hxa-order', 'input', true, order) +
          field('اسم الموظف', 'hxa-emp', 'input', true, employee) +
          field('المركز', 'hxa-center', 'input', false, '', 'اسم المركز') +
          field('نوع المشكلة', 'hxa-kind', 'input', false, '', 'مثال: تأخير، عدم متابعة التذكرة') +
          field('تفاصيل المشكلة', 'hxa-details', 'textarea', false, '', 'اكتب التفاصيل هنا') +
          field('الإجراء (اختياري)', 'hxa-action', 'input', false, '', 'مثال: تم التوصيل') +
          '<div id="hxa-msg" style="min-height:20px;font-size:13px;margin-bottom:8px;"></div>' +
          '<div style="display:flex;gap:10px;">' +
            '<button id="hxa-send" type="button" style="flex:1;background:#0d9488;color:#fff;border:0;border-radius:6px;padding:10px;font:inherit;font-size:15px;cursor:pointer;">رفع</button>' +
            '<button id="hxa-cancel" type="button" style="background:#e2e8f0;color:#334155;border:0;border-radius:6px;padding:10px 18px;font:inherit;font-size:15px;cursor:pointer;">إلغاء</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    const $ = id => ov.querySelector('#' + id);
    const msg = (t, c) => { $('hxa-msg').textContent = t; $('hxa-msg').style.color = c; };
    const close = () => ov.remove();
    $('hxa-cancel').onclick = close;
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') close(); e.stopPropagation(); });
    ov.addEventListener('keyup', e => e.stopPropagation());
    ov.addEventListener('keypress', e => e.stopPropagation());
    setTimeout(() => $('hxa-center').focus(), 50);

    $('hxa-send').onclick = () => {
      const center = $('hxa-center').value.trim();
      const kind = $('hxa-kind').value.trim();
      const details = $('hxa-details').value.trim();
      const action = $('hxa-action').value.trim();
      if (!kind || !details) return msg('اكتب نوع المشكلة والتفاصيل', '#dc2626');

      let cfg = getConfig();
      if (!cfg.url || !cfg.secret) {
        if (!setupConfig()) return;
        cfg = getConfig();
        if (!cfg.url || !cfg.secret) return;
      }

      $('hxa-send').disabled = true;
      msg('... جاري الرفع', '#475569');
      GM_xmlhttpRequest({
        method: 'POST',
        url: cfg.url,
        data: JSON.stringify({ secret: cfg.secret, type: 'agent', order, employee, center, kind, details, action }),
        headers: { 'Content-Type': 'text/plain' },
        onload: r => {
          const res = (r.responseText || '').trim();
          if (res === 'ok') { msg('✅ تم الرفع', '#16a34a'); setTimeout(close, 900); }
          else {
            $('hxa-send').disabled = false;
            msg(res === 'denied' ? '❌ كلمة السر خطأ' : '❌ ' + res.slice(0, 40), '#dc2626');
          }
        },
        onerror: () => { $('hxa-send').disabled = false; msg('❌ فشل الاتصال', '#dc2626'); }
      });
    };
  }

  // ===== الزر ضمن أزرار الأعلى (بجانب "تغيير الحالة") =====
  function getToolbarBtn() {
    return [...document.querySelectorAll('button')].find(e => clean(e.textContent) === 'تغيير الحالة' && !e.closest('[role="dialog"]'));
  }
  function inject() {
    const existing = document.getElementById(BTN_ID);
    const onOrder = location.pathname.startsWith('/orders/');
    const orderEl = onOrder ? getOrderEl() : null;
    if (!orderEl) { if (existing) existing.remove(); return; }

    const tool = getToolbarBtn();
    if (existing && (tool ? existing.nextElementSibling === tool : existing.previousElementSibling === orderEl)) return;
    if (existing) existing.remove();

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = '📝 رفع مخالفة وكيل';
    btn.style.cssText = 'background:transparent;color:#0d9488;border:1px solid #0d9488;border-radius:4px;padding:5px 12px;font:inherit;font-size:13px;font-weight:600;line-height:1.75;white-space:nowrap;cursor:pointer;margin:0 4px;vertical-align:middle;';
    btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openModal(); });
    if (tool) tool.insertAdjacentElement('beforebegin', btn);
    else orderEl.insertAdjacentElement('afterend', btn);
  }

  new MutationObserver(inject).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(inject, 1000);
  inject();
})();
