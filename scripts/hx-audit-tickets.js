// @description في مراجعة الحالة: هل توجد تذاكر مفتوحة؟ مع المحتوى وآخر 10 تعليقات، وإرجاع التذكرة إلى جديد، وتمت المعالجة
// @match https://admin.hi-express.co/*
// @run-at document-idle
// @world ISOLATED
(function () {
  'use strict';
  const BOX_ID = 'hx-aud-tk';
  const CODE_RE = /^[A-Z]{3}\d{10,}$/;
  const cache = new Map();           // رمز الطلب -> {t, order, tickets}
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
    box = X().h('div', { id: BOX_ID, style: 'margin:6px 16px;padding:8px 10px;border:1px solid #dee2e6;border-radius:8px;background:#f8f9fa;direction:rtl;font:13px Tahoma,sans-serif;color:#222;text-align:right' });
    const bar = dlg.querySelector('[data-hx-bar]');
    if (bar) bar.insertAdjacentElement('afterend', box);
    else {
      const c = dlg.querySelector('.MuiDialogContent-root, [class*="DialogContent"]') || dlg.firstElementChild;
      if (!c) return null;
      c.prepend(box);
    }
    return box;
  }

  function ticketBox(t, onChanged) {
    const x = X(), st = x.norm(t.ticket_status);
    const kids = [
      x.h('div', { style: 'font-weight:bold' }, '#' + t.id + ' — ' + st + ' • ' + x.norm(t.ticket_category_name)),
      x.h('div', { style: 'color:#555;font-size:12px' }, 'القسم الحالي: ' + (x.norm(t.current_department_name) || 'غير معروف')),
      x.h('div', { style: 'margin:3px 0;font-weight:bold' }, x.norm(t.title))
    ];
    if (t.description) kids.push(x.h('div', { style: 'white-space:pre-wrap;background:#fff;border:1px solid #eee;padding:4px;margin:3px 0;font-size:13px' }, String(t.description)));
    kids.push(x.commentsBox(t));
    if (st === 'جاري المعالجة') {
      kids.push(x.btn('↩ إرجاع إلى جديد', '#e8590c', async () => {
        await x.setTicketNew(t.id);
        x.toast('✅ أُرجعت التذكرة #' + t.id + ' إلى جديد');
        onChanged();
      }));
    }
    return x.h.apply(null, ['div', { style: 'margin-top:8px;border:1px solid #ddd;border-radius:8px;padding:8px;background:#fff' }].concat(kids));
  }

  function draw(box) {
    const x = X(), d = box.__data;
    box.textContent = '';
    if (d.loading) { box.appendChild(x.h('span', { style: 'color:#666' }, '🎫 جارٍ فحص التذاكر...')); return; }
    if (d.error) {
      box.appendChild(x.h('span', { style: 'color:#c92a2a' }, '🎫 تعذر فحص التذاكر: ' + d.error + ' '));
      box.appendChild(x.btn('إعادة المحاولة', '#1971c2', async () => { box.__reload(true); }));
      return;
    }
    const open = d.tickets.filter(t => x.OPEN.includes(x.norm(t.ticket_status)));
    const closed = d.tickets.length - open.length;
    const expanded = box.dataset.expanded === '1';
    const head = x.h('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' },
      x.h('b', { style: 'color:' + (open.length ? '#d9480f' : '#2b8a3e') }, open.length ? ('🎫 توجد ' + open.length + ' تذكرة مفتوحة') : '🎫 لا توجد تذاكر مفتوحة على هذا الطلب'),
      closed ? x.h('span', { style: 'color:#868e96' }, '(+' + closed + ' مغلقة)') : null,
      open.length ? x.btn(expanded ? '🔼 إخفاء' : '👁 عرض المحتوى', '#1971c2', async () => { box.dataset.expanded = expanded ? '' : '1'; draw(box); }) : null,
      x.processedButton(async () => d.order, () => box.__reload(true)));
    box.appendChild(head);
    if (expanded) open.forEach(t => box.appendChild(ticketBox(t, () => box.__reload(true))));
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
    const sameCode = box.dataset.code === code;
    box.dataset.code = code;
    if (!sameCode) box.dataset.expanded = '';
    box.__reload = f => load(dlg, f);
    const my = ++seq;
    box.__data = { loading: true }; draw(box);
    try {
      let order, tickets;
      const c = cache.get(code);
      if (!force && c && Date.now() - c.t < 15000) { order = c.order; tickets = c.tickets; }
      else {
        order = await x.searchOrder(code);
        if (!order) throw new Error('لم أجد الطلب في النظام');
        tickets = await x.getTickets(order.id);
        cache.set(code, { t: Date.now(), order, tickets });
      }
      if (my !== seq) return;
      box.__data = { order, tickets }; draw(box);
    } catch (e) {
      if (my !== seq) return;
      box.__data = { error: x.errText(e) }; draw(box);
    }
  }

  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { const dlg = reviewDialog(); if (dlg) load(dlg, false); }, 250);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
