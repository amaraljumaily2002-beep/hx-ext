// @description على واتساب ويب: فحص حالة الطلب والتذاكر والتعليق والتحويل
// @match https://admin.hi-express.co/*
// @match https://web.whatsapp.com/*
// @run-at document-idle
// @world ISOLATED
(function () {
  'use strict';

  const HOST = location.hostname;

  // =============== جزء 1: على موقع Hi-Express: حفظ التوكن ===============
  if (HOST === 'admin.hi-express.co') {
    const COOKIE_NAME = 'hi-express-t0k3N';
    function readCookie(name) {
      const m = document.cookie.split('; ').find(c => c.startsWith(name + '='));
      if (!m) return null;
      return decodeURIComponent(m.slice(name.length + 1)).replace(/^"|"$/g, '').replace(/^Bearer\s+/i, '').trim();
    }
    function sync() {
      const t = readCookie(COOKIE_NAME);
      if (t && t.startsWith('eyJ')) {
        GM_setValue('hx_token', t);
        console.log('[HX-ORDER] تم حفظ التوكن، الطول:', t.length);
      }
    }
    sync();
    setInterval(sync, 20000);
    return;
  }

  // =============== جزء 2: على واتساب ويب ===============
  const API = 'https://api.hi-express.co/api/v2';
  // حرفان أو ثلاثة ثم أرقام (BGH, BXO-, NJF, KRP, KRG...) أو # ثم رقم
  const ORDER_RE = /(?<![A-Z0-9_])[A-Z]{2,3}-?\d{6,16}(?![A-Z0-9])|#\s?\d{4,16}(?!\d)/gi;
  const OPEN_TICKET = ['جديد', 'جاري المعالجة'];
  function api(path, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      const token = GM_getValue('hx_token', '');
      if (!token) return reject(new Error('لا يوجد توكن محفوظ. افتح تبويب admin.hi-express.co (حدّثه بـ F5) وانتظر 20 ثانية ثم أعد المحاولة'));
      const headers = Object.assign({ Authorization: 'Bearer ' + token, Accept: 'application/json' }, opts.headers || {});
      GM_xmlhttpRequest({
        method: opts.method || 'GET',
        url: API + path,
        data: opts.body,
        headers: headers,
        onload: function (r) {
          if (r.status === 401 || r.status === 403) return reject(new Error('انتهت الجلسة: حدّث تبويب admin.hi-express.co ثم أعد المحاولة'));
          if (r.status >= 400) return reject(new Error('خطأ من النظام: ' + r.status + ' ' + String(r.responseText || '').slice(0, 150)));
          try { resolve(JSON.parse(r.responseText)); } catch (e) { reject(new Error('رد غير مفهوم من النظام')); }
        },
        onerror: function () { reject(new Error('فشل الاتصال بالنظام')); },
      });
    });
  }
  // نُرجع الطلبات المطابقة تماماً فقط، حتى لا يظهر طلب شخص آخر
  async function findOrders(code) {
    const c = code.replace(/^#\s?/, '').toUpperCase();
    const j = await api('/order/list?skip=0&take=10&search=' + encodeURIComponent(c));
    return (j.data || []).filter(function (o) {
      return [o.id, o.order_identifier, o.client_identifier, o.airwaybill_number].some(function (v) {
        return v != null && String(v).toUpperCase() === c;
      });
    });
  }
  const getTickets = async (id) => { const j = await api('/tickets/order/' + id); return j.data || []; };
  const getDetails = async (id) => { const j = await api('/order/' + id); return j.data && j.data[0]; };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  function showCard(ids, msgText) {
    const old = document.getElementById('hx-card'); if (old) old.remove();
    const card = el(
      '<div id="hx-card" dir="rtl" style="position:fixed;top:70px;left:20px;width:420px;max-height:88vh;overflow:auto;z-index:2147483647;background:#fff;color:#111;border:1px solid #bbb;border-radius:10px;box-shadow:0 4px 24px rgba(0,0,0,.4);padding:12px;font:14px Arial,sans-serif;text-align:right">' +
      '<div style="display:flex;justify-content:space-between;align-items:center"><b>🔍 ' + esc(ids[0]) + '</b><span id="hx-x" style="cursor:pointer;font-size:18px">✖</span></div>' +
      '<div id="hx-body" style="margin-top:8px">جارٍ البحث...</div></div>'
    );
    document.body.appendChild(card);
    card.querySelector('#hx-x').onclick = function () { card.remove(); };
    run(card.querySelector('#hx-body'), ids, msgText);
  }

  async function run(body, ids, msgText, chosen) {
    try {
      let order = chosen || null;
      if (!order) {
        let found = [];
        for (const id of ids) { found = await findOrders(id); if (found.length) break; }
        if (!found.length) { body.textContent = '⚠️ لم أجد طلباً مطابقاً لهذا الرقم'; return; }
        if (found.length > 1) {
          body.textContent = '⚠️ أكثر من طلب بنفس الرقم، اختر الصحيح:';
          found.forEach(function (o) {
            const b = el('<button type="button" style="display:block;width:100%;margin:5px 0;padding:8px;text-align:right;border:1px solid #adb5bd;border-radius:8px;background:#f8f9fa;color:#111;cursor:pointer">' +
              esc(o.order_identifier) + ' • ' + esc(o.client_name) + '<br>' + esc(o.customer_name) + ' • ' + esc(o.last_status_type) + '</button>');
            b.onclick = function () { body.textContent = 'جارٍ التحميل...'; run(body, ids, msgText, o); };
            body.appendChild(b);
          });
          return;
        }
        order = found[0];
      }
      body.textContent = '';

      const status = (order.last_status_type || '').trim();
      const results = await Promise.all([
        getTickets(order.id),
        getDetails(order.id).catch(function () { return null; }),
      ]);
      const tickets = results[0];
      const details = results[1];

      const failNote = details && (details.failed_note || details.last_status_note);
      const failExtra = details && details.failed_at ? ' (' + details.failed_at + ')' : '';
      const openTickets = tickets.filter(function (t) {
        return OPEN_TICKET.indexOf((t.ticket_status || '').trim()) !== -1;
      });
      const open = openTickets[0];

      let reply = '📦 ' + order.client_identifier + '\nالحالة: ' + status + '\nآخر تحديث: ' + order.last_status_date;
      if (failNote) reply += '\nسبب الفشل: ' + failNote;
      if (open) reply += '\n🎫 توجد تذكرة #' + open.id + ' (' + open.ticket_status + ')';

      body.innerHTML =
        '<pre style="white-space:pre-wrap;margin:0 0 8px;font:14px Arial">' + esc(reply) + '</pre>' +
        (failNote ? '' : (/فشل|فاشل/.test(status) ? '<div style="color:#a60;margin-bottom:6px">لا يوجد سبب مسجّل في تفاصيل الطلب' + esc(failExtra) + '</div>' : '')) +
        '<button id="hx-copy" style="padding:6px 10px;border:1px solid #888;border-radius:6px;background:#eee;cursor:pointer">📋 نسخ الرد</button>';
      body.querySelector('#hx-copy').onclick = function () {
        navigator.clipboard.writeText(reply);
        this.textContent = '✅ تم النسخ';
      };

      const X = window.HXAPI;      // المكتبة المشتركة (00-hxapi.js)
      if (X) {
        const copyBtn = body.querySelector('#hx-copy');
        const drv = X.driverName(order, details);
        if (drv) body.querySelector('pre').insertAdjacentElement('afterend', X.h('div', { style: 'margin:0 0 8px' }, '🚚 السائق: ', X.h('b', {}, drv)));
        copyBtn.insertAdjacentElement('afterend', X.btn('🧪 JSON', '#868e96', async function () {
          await navigator.clipboard.writeText(JSON.stringify({ order: order, details: details, tickets: tickets }, null, 1));
          X.toast('نُسخ JSON الطلب للتشخيص');
        }));
        copyBtn.insertAdjacentElement('afterend', X.processedButton(async function () { return order; }, function () {
          X.toast('✅ تمت المعالجة');
        }));
      }

      if (X) body.appendChild(X.h('div', { style: 'margin-top:10px;border-top:2px solid #e9ecef;padding-top:8px' },
        X.ticketsPanel(order, { defaults: { title: 'مستعجل', description: msgText.slice(0, 300) } })));
    } catch (e) {
      body.textContent = '❌ ' + e.message;
    }
  }

  function scan() {
    document.querySelectorAll('div.copyable-text').forEach(function (node) {
      if (node.getAttribute('data-hx-done')) return;
      const text = node.innerText || '';
      const m = text.match(ORDER_RE);
      if (!m) return;
      node.setAttribute('data-hx-done', '1');
      const ids = Array.from(new Set(m.map(function (s) { return s.toUpperCase(); })));
      const btn = document.createElement('div');
      btn.dir = 'rtl';
      btn.textContent = '🔍 فحص حالة الطلب';
      btn.style.cssText = 'display:inline-block;margin:6px 0 2px;padding:4px 10px;background:#0a7;color:#fff;border-radius:6px;font:12px Arial,sans-serif;cursor:pointer;user-select:none';
      btn.onclick = function (e) { e.stopPropagation(); e.preventDefault(); showCard(ids, text); };
      node.appendChild(btn);
    });
  }

  let timer = null;
  new MutationObserver(function () { clearTimeout(timer); timer = setTimeout(scan, 300); }).observe(document.body, { childList: true, subtree: true });
  scan();
  console.log('[HX-ORDER] جاهز');
})();
