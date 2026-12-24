// @description مكتبة مشتركة (API + نوافذ صغيرة) لوحدات التدقيق وفحص الطلب في واتساب
// @match https://admin.hi-express.co/*
// @match https://web.whatsapp.com/*
// @run-at document-idle
// @world ISOLATED
(function () {
  'use strict';
  if (window.HXAPI) return;

  const API = 'https://api.hi-express.co/api/v2';
  const OPEN = ['جديد', 'جاري المعالجة'];
  const STATUS_NEW_ID = 1;                // حالة التذكرة "جديد" (نفس القيمة المستخدمة في ticket.js)

  // ===== "تمت المعالجة" للطلب =====
  // تُملأ بعد تسجيل الطلب الحقيقي بـ Alt+Shift+R. الصيغة:
  //   { method: 'PUT', path: '/order/{id}/xxx', json: { note: '{reason}' } }   أو  form: { ... }
  // العناصر البديلة: {id} رقم الطلب في النظام، {reason} نص السبب.
  const PROCESSED = { method: 'PUT', path: '/order-action/handled/{id}', json: { note: '{reason}' } };

  const norm = s => (s == null ? '' : String(s)).replace(/\s+/g, ' ').trim();

  // ===== التوكن =====
  function token() {
    if (location.hostname === 'admin.hi-express.co') {
      const m = document.cookie.split('; ').find(c => c.startsWith('hi-express-t0k3N='));
      if (m) {
        const t = decodeURIComponent(m.slice('hi-express-t0k3N='.length)).replace(/^"|"$/g, '').replace(/^Bearer\s+/i, '').trim();
        if (t.startsWith('eyJ')) {
          if (GM_getValue('hx_token', '') !== t) GM_setValue('hx_token', t);
          return t;
        }
      }
    }
    return GM_getValue('hx_token', '');
  }

  // ===== الطلبات =====
  function call(path, o) {
    o = o || {};
    return new Promise((resolve, reject) => {
      const t = token();
      if (!t) return reject(new Error('لا يوجد توكن. حدّث صفحة admin.hi-express.co (F5) وانتظر قليلاً ثم أعد المحاولة'));
      const headers = { Authorization: 'Bearer ' + t, Accept: 'application/json' };
      let data;
      if (o.json) { headers['Content-Type'] = 'application/json'; data = JSON.stringify(o.json); }
      else if (o.form) data = o.form;
      GM_xmlhttpRequest({
        method: o.method || 'GET', url: API + path, headers, data, timeout: 20000,
        onload: r => {
          if (r.status === 401 || r.status === 403) return reject(new Error('انتهت الجلسة: حدّث تبويب admin.hi-express.co ثم أعد المحاولة'));
          let j = null;
          try { j = JSON.parse(r.responseText); } catch (e) {}
          if (r.status >= 400) return reject(new Error('خطأ من النظام ' + r.status + ': ' + String((j && j.message) || r.responseText || '').slice(0, 150)));
          if (j && j.status === false) return reject(new Error(String(j.message || 'رفض النظام الطلب')));
          resolve(j || {});
        },
        onerror: () => reject(new Error('فشل الاتصال بالنظام')),
        ontimeout: () => reject(new Error('انتهت مهلة الاتصال'))
      });
    });
  }

  async function searchOrder(code) {
    const j = await call('/order/list?skip=0&take=5&search=' + encodeURIComponent(code));
    const list = j.data || [];
    const c = String(code).toUpperCase();
    return list.find(o => Object.values(o).some(v => typeof v === 'string' && v.toUpperCase() === c)) || list[0] || null;
  }
  const getOrder = async id => { const j = await call('/order/' + id); return j.data && j.data[0]; };
  const getTickets = async id => { const j = await call('/tickets/order/' + id); const d = j.data; return Array.isArray(d) ? d : (d ? [d] : []); };
  const setTicketNew = id => call('/tickets/status/' + id, { method: 'PUT', json: { ticket_status_id: STATUS_NEW_ID } });

  const fill = (v, ctx) => {
    if (typeof v === 'string') {
      const m = v.match(/^\{(\w+)\}$/);
      if (m && ctx[m[1]] !== undefined) return ctx[m[1]];
      return v.replace(/\{(\w+)\}/g, (x, k) => (k in ctx ? ctx[k] : x));
    }
    if (Array.isArray(v)) return v.map(x => fill(x, ctx));
    if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = fill(v[k], ctx); return o; }
    return v;
  };
  async function markProcessed(orderId, reason) {
    if (!PROCESSED) throw new Error('NOACTION');
    const ctx = { id: orderId, reason };
    const path = String(fill(PROCESSED.path, ctx));
    if (PROCESSED.form) {
      const fd = new FormData();
      const f = fill(PROCESSED.form, ctx);
      for (const k in f) fd.append(k, f[k]);
      return call(path, { method: PROCESSED.method, form: fd });
    }
    return call(path, { method: PROCESSED.method, json: fill(PROCESSED.json || {}, ctx) });
  }

  // ===== اسم السائق: بحث مرن في حقول الطلب =====
  const DRV_KEY = /driver|captain|courier|delivery_?(man|boy)/i;
  const DRV_SKIP = /phone|mobile|tel|_id$|^id$|image|avatar|status|center|note|_at$|date|time|rat(e|ing)|count|price|fee|lat|lng|type/i;
  function driverName() {
    for (const o of arguments) {
      if (!o || typeof o !== 'object') continue;
      for (const k of Object.keys(o)) {
        if (!DRV_KEY.test(k) || DRV_SKIP.test(k)) continue;
        const v = o[k];
        if (typeof v === 'string' && norm(v)) return norm(v);
        if (v && typeof v === 'object') {
          const n = v.name || v.full_name || v.driver_name;
          if (typeof n === 'string' && norm(n)) return norm(n);
        }
      }
    }
    return '';
  }

  // ===== واجهات صغيرة =====
  function h(tag, props) {
    const e = document.createElement(tag);
    for (const k in (props || {})) {
      if (k === 'style') e.style.cssText = props[k];
      else if (k.slice(0, 2) === 'on' && typeof props[k] === 'function') e.addEventListener(k.slice(2), props[k]);
      else e.setAttribute(k, props[k]);
    }
    const kids = [].slice.call(arguments, 2);
    const add = c => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) return c.forEach(add);
      e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    };
    kids.forEach(add);
    return e;
  }

  function toast(msg, ok, ms) {
    if (!document.body) return;
    const t = h('div', { style: 'position:fixed;bottom:30px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 20px;border-radius:8px;color:#fff;font:14px sans-serif;max-width:90%;text-align:center;white-space:pre-line;background:' + (ok === false ? '#d9534f' : '#25a37b') }, msg);
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms || 3500);
  }

  function errText(e) {
    const m = (e && e.message) || String(e);
    if (m === 'NOACTION') return 'زر "تمت المعالجة" ينتظر ضبط مسار النظام.\nنفّذها يدوياً مرة واحدة، ثم اضغط Alt+Shift+R وأرسل لي السجل.';
    return m;
  }

  function btn(label, color, fn) {
    const b = h('button', { type: 'button', style: 'padding:5px 10px;margin:2px;border:0;border-radius:6px;cursor:pointer;color:#fff;font:12px Tahoma,sans-serif;background:' + color }, label);
    b.addEventListener('click', async e => {
      e.preventDefault(); e.stopPropagation();
      if (b.disabled) return;
      b.disabled = true; b.style.opacity = '.6';
      try { await fn(b); } catch (er) { toast(errText(er), false, 7000); }
      finally { b.disabled = false; b.style.opacity = ''; }
    });
    return b;
  }

  // مربع كتابة السبب (يوقف اختصارات الموقع أثناء الكتابة)
  function askReason(title, anchor) {
    return new Promise(resolve => {
      const ta = h('textarea', { rows: '4', placeholder: 'اكتب السبب هنا...', style: 'width:100%;box-sizing:border-box;padding:8px;border:1px solid #bbb;border-radius:6px;font:14px Tahoma,sans-serif;direction:rtl;resize:vertical' });
      const msg = h('div', { style: 'color:#c92a2a;font-size:12px;min-height:16px;margin-top:2px' });
      const ok = h('button', { type: 'button', style: 'flex:1;background:#1971c2;color:#fff;border:0;border-radius:6px;padding:9px;font:14px Tahoma,sans-serif;cursor:pointer' }, 'تأكيد');
      const no = h('button', { type: 'button', style: 'background:#e2e8f0;color:#334155;border:0;border-radius:6px;padding:9px 16px;font:14px Tahoma,sans-serif;cursor:pointer' }, 'إلغاء');
      const ov = h('div', { style: 'position:fixed;inset:0;background:rgba(15,23,42,.5);z-index:2147483646;display:flex;align-items:center;justify-content:center;direction:rtl' },
        h('div', { style: 'background:#fff;color:#111;border-radius:12px;width:420px;max-width:92vw;padding:16px;box-shadow:0 10px 40px #0004;font-family:Tahoma,sans-serif' },
          h('div', { style: 'font-size:17px;font-weight:600;color:#1971c2;margin-bottom:10px' }, title), ta, msg,
          h('div', { style: 'display:flex;gap:8px;margin-top:8px' }, ok, no)));
      const close = v => { ov.remove(); resolve(v); };
      ok.onclick = () => { const v = ta.value.trim(); if (!v) { msg.textContent = 'اكتب السبب أولاً'; return; } close(v); };
      no.onclick = () => close(null);
      ['keydown', 'keyup', 'keypress'].forEach(t => ov.addEventListener(t, e => { if (t === 'keydown' && e.key === 'Escape') close(null); e.stopPropagation(); }));
      ov.addEventListener('mousedown', e => { if (e.target === ov) close(null); });
      // داخل نافذة الموقع إن وُجدت، حتى لا تسحب النافذة المؤشر من مربع الكتابة
      // فقط إذا كان الزر نفسه داخل نافذة؛ وإلا على الصفحة (حتى لا يختفي المربع داخل نافذة مخفية)
      ((anchor && anchor.closest('[role="presentation"]')) || document.body).appendChild(ov);
      setTimeout(() => ta.focus(), 50);
    });
  }

  // زر "تمت المعالجة": يسأل عن السبب ثم ينفّذ
  function processedButton(getOrder, onDone) {
    const self = btn('✅ تمت المعالجة', '#2f9e44', async () => {
      if (!PROCESSED) throw new Error('NOACTION');
      const o = await getOrder();
      if (!o) throw new Error('لم أجد الطلب');
      const reason = await askReason('تمت المعالجة — سبب المعالجة', self);
      if (!reason) return;
      await markProcessed(o.id, reason);
      toast('✅ تمت المعالجة');
      if (onDone) onDone();
    });
    return self;
  }

  // ===== لوحة التذاكر المشتركة (التدقيق + فحص الطلب بواتساب) =====
  const URGENT_CAT = 16, ISSUE_CAT = 11;
  const FOLLOWUP = { 'مركز كردستان': 'مركز كردستان - المتابعة', 'مركز بغداد': 'قسم المتابعة' };
  const STYLE = {
    'جديد': ['#1971c2', '#e7f5ff', '🆕'],
    'جاري المعالجة': ['#e8590c', '#fff4e6', '⏳'],
    'قيد المراجعة': ['#e8590c', '#fff4e6', '⏳'],
    'تم الانجاز': ['#2b8a3e', '#ebfbee', '✅']
  };
  const statusStyle = s => STYLE[norm(s).replace(/[أإآ]/g, 'ا')] || ['#495057', '#f1f3f5', '📁'];
  let deptCache = null;
  const getDepartments = async () => deptCache || (deptCache = (await call('/department?skip=0&take=100')).data || []);

  function postComment(ticketId, text, isPrivate, hideDriver) {
    const fd = new FormData();
    fd.append('comment', text);
    fd.append('ticket_id', String(ticketId));
    fd.append('is_private', isPrivate ? '1' : '0');
    fd.append('is_driver_private', hideDriver ? '1' : '0');
    fd.append('is_send_to_jenni', '0');
    return call('/comments', { method: 'POST', form: fd });
  }
  const transferTicket = (ticketId, deptId) => call('/tickets/transfer/' + ticketId, {
    method: 'PUT', json: { id: Number(ticketId), department_id: Number(deptId), reminder_time: null, comment: '' }
  });
  async function createTicket(p) {
    const fd = new FormData();
    fd.append('title', p.title);
    fd.append('department_id', String(p.departmentId));
    fd.append('description', p.description);
    fd.append('order_id', String(p.orderId));
    fd.append('is_private', '1');
    fd.append('ticket_category_id', String(p.categoryId));
    const j = await call('/tickets', { method: 'POST', form: fd });
    return j.data && j.data[0];
  }

  const INPUT = 'width:100%;box-sizing:border-box;margin:3px 0;padding:7px;border:1px solid #ced4da;border-radius:7px;font:13px Tahoma,sans-serif;background:#fff;color:#111;direction:rtl';
  const chip = (text, color, bg) => h('span', { style: 'display:inline-block;padding:2px 9px;border-radius:20px;font-size:12px;font-weight:bold;color:' + color + ';background:' + bg }, text);
  function check(label, on) {
    const i = h('input', { type: 'checkbox' });
    i.checked = on;
    return { input: i, el: h('label', { style: 'margin-left:14px;cursor:pointer;font-size:12px' }, i, ' ' + label) };
  }
  function deptSelect(depts, selected) {
    const s = h('select', { style: INPUT }, h('option', { value: '' }, '-- اختر القسم --'),
      depts.map(d => h('option', { value: d.id }, norm(d.name))));
    s.value = selected ? String(selected) : '';
    return s;
  }

  function commentList(t) {
    const all = t.comments || [], list = all.slice(-10);
    const box = h('div', { style: 'max-height:200px;overflow:auto;margin:4px 0' });
    if (!list.length) box.appendChild(h('div', { style: 'color:#868e96;font-size:12px' }, 'لا توجد تعليقات'));
    list.forEach(c => {
      const priv = !!(c.is_private || c.is_driver_private);
      box.appendChild(h('div', { style: 'margin:4px 0;padding:6px 9px;border-radius:8px;border:1px ' + (priv ? 'dashed #f08c00;background:#fff9db' : 'solid #e9ecef;background:#f8f9fa') },
        h('div', { style: 'color:#868e96;font-size:11px' }, (priv ? '🔒 خاص • ' : '') + norm(c.created_by) + ' • ' + norm(c.created_at)),
        h('div', { style: 'white-space:pre-wrap;font-size:13px' }, String(c.comment || ''))));
    });
    setTimeout(() => { box.scrollTop = box.scrollHeight; }, 0);
    return box;
  }

  function ticketCard(t, ctx) {
    const st = norm(t.ticket_status), [color, bg, icon] = statusStyle(st);
    const isNew = st === 'جديد';
    const ta = h('textarea', { rows: '2', placeholder: 'اكتب تعليقك على هذه التذكرة...', style: INPUT });
    ta.value = ctx.drafts[t.id] || '';
    ta.addEventListener('input', () => { ctx.drafts[t.id] = ta.value; });
    const priv = check('🔒 تعليق خاص', true), hide = check('مخفي عن المندوب', false);
    const dept = deptSelect(ctx.depts, ctx.centerDeptId);

    // ينفّذ الخطوات بالترتيب ويبيّن ما تم إذا توقّف
    async function steps(toCenter, onlyNew) {
      const text = onlyNew ? '' : ta.value.trim();
      if (!onlyNew && !toCenter && !text) throw new Error('اكتب التعليق أولاً');
      if (toCenter && !dept.value) throw new Error('اختر القسم أولاً');
      const done = [];
      try {
        if (text) {
          await postComment(t.id, text, priv.input.checked, hide.input.checked);
          done.push('التعليق'); ctx.drafts[t.id] = ''; ta.value = '';
        }
        if (toCenter && Number(dept.value) !== Number(t.current_department_id)) { await transferTicket(t.id, dept.value); done.push('التحويل'); }
        if ((toCenter || onlyNew) && !isNew) { await setTicketNew(t.id); done.push('الحالة: جديد'); }
      } catch (e) {
        if (done.length) ctx.reload();
        throw new Error(errText(e) + (done.length ? '\nتم قبل التوقف: ' + done.join('، ') : '\nلم يتغير شيء'));
      }
      toast('✅ #' + t.id + ' — ' + (done.join('، ') || 'لا يوجد ما يتغير'));
      ctx.open[t.id] = true;
      ctx.reload();
    }

    const d = h('details', { style: 'margin-top:8px;border:1px solid ' + color + '55;border-right:6px solid ' + color + ';border-radius:10px;background:#fff;overflow:hidden' },
      h('summary', { style: 'cursor:pointer;padding:8px 10px;background:' + bg },
        h('b', {}, 'تذكرة ' + ctx.index + ' من ' + ctx.total + '  •  #' + t.id + '  '),
        chip(icon + ' ' + (st || 'غير معروف'), '#fff', color),
        h('span', { style: 'float:left;color:' + color + ';font-size:12px;font-weight:bold' }, '👁 عرض / إخفاء المحتوى'),
        h('div', { style: 'margin-top:3px;font-weight:bold' }, norm(t.title) || norm(t.ticket_category_name)),
        h('div', { style: 'color:#666;font-size:12px' }, norm(t.ticket_category_name) + ' • القسم: ' + (norm(t.current_department_name) || 'غير معروف') + ' • ' + norm(t.created_at))),
      h('div', { style: 'padding:8px 10px' },
        t.description ? h('div', { style: 'white-space:pre-wrap;background:#f8f9fa;border-radius:8px;padding:7px;font-size:13px' }, String(t.description)) : null,
        h('div', { style: 'margin-top:8px;font-weight:bold;font-size:12px;color:#495057' }, '💬 التعليقات (' + (t.comments || []).length + ')'),
        commentList(t),
        ta, h('div', {}, priv.el, hide.el),
        btn('💬 إرسال التعليق فقط', '#0ca678', () => steps(false, false)),
        isNew ? null : btn('↩ إرجاع إلى جديد', '#e8590c', () => steps(false, true)),
        h('div', { style: 'margin-top:8px;padding-top:6px;border-top:1px dashed #ced4da' },
          h('div', { style: 'font-size:12px;color:#495057' }, 'تحويل للمركز وجعل التذكرة جديد (مع التعليق إن كتبته):'),
          dept, btn('📨 تحويل للمركز + جديد', '#1971c2', () => steps(true, false)))));
    d.open = !!ctx.open[t.id];   // مغلقة دائماً حتى يضغط الموظف
    d.addEventListener('toggle', () => { ctx.open[t.id] = d.open; });
    return d;
  }

  function newTicketForm(ctx, order, defaults, hasOpen) {
    const dept = deptSelect(ctx.depts, ctx.centerDeptId);
    const cat = h('select', { style: INPUT }, h('option', { value: URGENT_CAT }, 'توصيل عاجل'), h('option', { value: ISSUE_CAT }, 'مشكلة طلب'));
    const title = h('input', { type: 'text', placeholder: 'عنوان التذكرة', style: INPUT });
    title.value = defaults.title || '';
    const desc = h('textarea', { rows: '3', placeholder: 'تفاصيل التذكرة...', style: INPUT });
    desc.value = defaults.description || '';
    return h('div', { style: 'margin-top:8px;padding:10px;border:2px dashed #0ca678;border-radius:10px;background:#f3fcf8' },
      hasOpen ? h('div', { style: 'color:#d9480f;font-size:12px;margin-bottom:4px' }, '⚠️ توجد تذكرة مفتوحة على هذا الطلب. افتح تذكرة جديدة فقط إذا كان الموضوع مختلفاً.') : null,
      'القسم', dept, 'النوع', cat, title, desc,
      btn('✔ فتح التذكرة', '#0ca678', async () => {
        if (!dept.value) throw new Error('اختر القسم أولاً');
        if (!title.value.trim() || !desc.value.trim()) throw new Error('اكتب العنوان والتفاصيل');
        const t = await createTicket({ orderId: order.id, departmentId: dept.value, categoryId: cat.value, title: title.value.trim(), description: desc.value.trim() });
        toast('✅ تم فتح التذكرة' + (t && t.id ? ' #' + t.id : ''));
        ctx.showForm = false;
        ctx.reload();
      }));
  }

  // opts: { defaults: {title, description}, extra: [عناصر تظهر في رأس اللوحة] }
  function ticketsPanel(order, opts) {
    opts = opts || {};
    const root = h('div', { style: 'direction:rtl;text-align:right;font:13px Tahoma,sans-serif;color:#212529' });
    const ctx = { open: {}, drafts: {}, showForm: false, expanded: false, depts: [], centerDeptId: null };
    ['keydown', 'keyup', 'keypress'].forEach(n => root.addEventListener(n, e => e.stopPropagation()));
    async function load() {
      if (!root.firstChild) root.appendChild(h('div', { style: 'color:#868e96' }, '🎫 جارٍ فحص التذاكر...'));
      try {
        const [tickets, details, depts] = await Promise.all([
          getTickets(order.id), getOrder(order.id).catch(() => null), getDepartments().catch(() => [])]);
        const center = norm(details && details.center_name);
        const found = depts.filter(d => norm(d.name) === (FOLLOWUP[center] || center));
        ctx.depts = depts;
        ctx.centerDeptId = found.length === 1 ? found[0].id : null;
        draw(tickets, center);
      } catch (e) {
        root.textContent = '';
        root.appendChild(h('div', { style: 'color:#c92a2a' }, '🎫 تعذر فحص التذاكر: ' + errText(e)));
        root.appendChild(btn('إعادة المحاولة', '#1971c2', load));
      }
    }
    function draw(tickets, center) {
      const isOpen = t => OPEN.includes(norm(t.ticket_status));
      const list = tickets.slice().sort((a, b) => (isOpen(b) - isOpen(a)) || (b.id - a.id));
      const counts = {};
      list.forEach(t => { const s = norm(t.ticket_status); counts[s] = (counts[s] || 0) + 1; });
      root.textContent = '';
      // سطر مختصر دائماً: العدد وأحدث تذكرة. التفاصيل لا تظهر إلا بضغط السهم
      const latest = list.slice().sort((a, b) => b.id - a.id)[0];
      const toggle = () => { ctx.expanded = !ctx.expanded; draw(tickets, center); };
      const head = h('div', { style: 'display:flex;align-items:center;gap:8px' },
        h('button', { type: 'button', style: 'flex:1;min-width:0;display:flex;align-items:center;gap:8px;cursor:pointer;border:0;background:none;padding:2px 0;font:13px Tahoma,sans-serif;color:#212529;text-align:right',
          onclick: e => { e.preventDefault(); e.stopPropagation(); toggle(); } },
          h('b', { style: 'font-size:14px;white-space:nowrap' }, (ctx.expanded ? '▼ ' : '◀ ') + (list.length ? '🎫 التذاكر (' + list.length + ')' : '🎫 لا توجد تذاكر')),
          latest ? chip(norm(latest.ticket_status) || 'غير معروف', '#fff', statusStyle(latest.ticket_status)[0]) : null),
        opts.extra || []);
      root.appendChild(head);
      if (latest) {
        const last = (latest.comments || []).slice(-1)[0];
        const note = norm(latest.description) || norm(last && last.comment) || 'لا توجد ملاحظة';
        root.appendChild(h('div', { title: note, style: 'font-size:12px;color:#495057;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' },
          'أحدث تذكرة #' + latest.id + ' • ' + norm(latest.created_at) + ' • ' + note));
      }
      if (!ctx.expanded) return;
      root.appendChild(h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;margin-top:6px' },
        Object.keys(counts).map(s => { const c = statusStyle(s); return chip(c[2] + ' ' + s + ': ' + counts[s], c[0], c[1]); })));
      root.appendChild(h('div', { style: 'color:#868e96;font-size:12px;margin:3px 0' }, 'مركز الطلب: ' + (center || 'غير معروف')));
      root.appendChild(h('div', {},
        btn(ctx.showForm ? '✖ إلغاء التذكرة الجديدة' : '➕ تذكرة جديدة', '#0ca678', async () => { ctx.showForm = !ctx.showForm; draw(tickets, center); }),
        btn('🔄 تحديث', '#868e96', load)));
      if (ctx.showForm) root.appendChild(newTicketForm(ctx, order, opts.defaults || {}, list.some(isOpen)));
      if (!list.length) return;
      if (!list.some(t => t.id === ctx.sel)) ctx.sel = list[0].id;
      // بطاقات التنقل بين التذاكر
      if (list.length > 1) root.appendChild(h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:8px' }, list.map(t => {
        const st = norm(t.ticket_status), c = statusStyle(st), on = t.id === ctx.sel;
        return h('button', {
          type: 'button',
          style: 'flex:1 1 105px;cursor:pointer;padding:8px 6px;border-radius:10px;font:13px Tahoma,sans-serif;color:' + c[0] + ';background:' + c[1] +
            ';border:2px solid ' + (on ? c[0] : c[0] + '40') + (on ? ';box-shadow:0 3px 10px ' + c[0] + '55' : ''),
          onclick: e => { e.preventDefault(); e.stopPropagation(); ctx.sel = t.id; ctx.open[t.id] = true; draw(tickets, center); }
        }, h('div', { style: 'font-weight:bold;margin-bottom:4px' }, 'تذكرة #' + t.id), chip(st || 'غير معروف', '#fff', c[0]));
      })));
      const i = list.findIndex(t => t.id === ctx.sel);
      root.appendChild(ticketCard(list[i], Object.assign(Object.create(ctx), { index: i + 1, total: list.length, reload: load })));
    }
    ctx.reload = load;
    load();
    return root;
  }

  window.HXAPI = { API, OPEN, norm, token, call, searchOrder, getOrder, getTickets, setTicketNew, markProcessed,
    hasProcessed: () => !!PROCESSED, driverName, h, toast, errText, btn, askReason, processedButton, ticketsPanel };
  console.log('[HX] HXAPI جاهزة');
})();
