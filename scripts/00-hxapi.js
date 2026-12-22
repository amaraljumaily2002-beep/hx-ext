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
  function askReason(title) {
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
      document.body.appendChild(ov);
      setTimeout(() => ta.focus(), 50);
    });
  }

  // زر "تمت المعالجة": يسأل عن السبب ثم ينفّذ
  function processedButton(getOrder, onDone) {
    return btn('✅ تمت المعالجة', '#2f9e44', async () => {
      if (!PROCESSED) throw new Error('NOACTION');
      const o = await getOrder();
      if (!o) throw new Error('لم أجد الطلب');
      const reason = await askReason('تمت المعالجة — سبب المعالجة');
      if (!reason) return;
      await markProcessed(o.id, reason);
      toast('✅ تمت المعالجة');
      if (onDone) onDone();
    });
  }

  // آخر 10 تعليقات لتذكرة
  function commentsBox(t) {
    const list = (t.comments || []).slice(-10);
    const box = h('div', { style: 'max-height:170px;overflow:auto;background:#fff;border:1px solid #eee;padding:4px;margin:4px 0' });
    if (!list.length) box.appendChild(h('div', { style: 'color:#777' }, 'لا توجد تعليقات'));
    list.forEach(c => box.appendChild(h('div', { style: 'border-bottom:1px solid #eee;padding:4px 0;font-size:13px' },
      h('div', { style: 'color:#666;font-size:12px' }, ((c.is_private || c.is_driver_private) ? '🔒 ' : '') + norm(c.created_by) + ' • ' + norm(c.created_at)),
      h('div', { style: 'white-space:pre-wrap' }, String(c.comment || '')))));
    setTimeout(() => { box.scrollTop = box.scrollHeight; }, 0);
    return box;
  }

  window.HXAPI = { API, OPEN, norm, token, call, searchOrder, getOrder, getTickets, setTicketNew, markProcessed,
    hasProcessed: () => !!PROCESSED, driverName, h, toast, errText, btn, askReason, processedButton, commentsBox };
  console.log('[HX] HXAPI جاهزة');
})();
