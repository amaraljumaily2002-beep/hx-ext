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
  const ORDER_RE = /\b(?:BXO-?\d{9,15}|BGH\d{9,16})\b/gi;
  const OPEN_TICKET = ['جديد', 'جاري المعالجة'];
  const URGENT_CATEGORY_ID = 16;
  const FOLLOWUP_OVERRIDE = {
    'مركز كردستان': 'مركز كردستان - المتابعة',
    'مركز بغداد': 'قسم المتابعة',
  };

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
  const searchOrder = async (t) => { const j = await api('/order/list?skip=0&take=5&search=' + encodeURIComponent(t)); return j.data && j.data[0]; };
  const getTickets = async (id) => { const j = await api('/tickets/order/' + id); return j.data || []; };
  const getDetails = async (id) => { const j = await api('/order/' + id); return j.data && j.data[0]; };
  const getDepartments = async () => { const j = await api('/department?skip=0&take=100'); return j.data || []; };

  async function createTicket(p) {
    const form = new FormData();
    form.append('title', p.title);
    form.append('department_id', String(p.departmentId));
    form.append('description', p.description);
    form.append('order_id', String(p.orderId));
    form.append('is_private', '1');
    form.append('ticket_category_id', String(URGENT_CATEGORY_ID));
    return api('/tickets', { method: 'POST', body: form });
  }

  async function addComment(ticketId, text, isPrivate) {
    const form = new FormData();
    form.append('comment', text);
    form.append('ticket_id', String(ticketId));
    form.append('is_private', isPrivate ? '1' : '0');
    form.append('is_driver_private', '0');
    form.append('is_send_to_jenni', '0');
    return api('/comments', { method: 'POST', body: form });
  }

  async function transferTicket(ticketId, departmentId, note) {
    return api('/tickets/transfer/' + ticketId, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: Number(ticketId),
        department_id: Number(departmentId),
        reminder_time: null,
        comment: note || '',
      }),
    });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  function showCard(ids, msgText) {
    const old = document.getElementById('hx-card'); if (old) old.remove();
    const card = el(
      '<div id="hx-card" dir="rtl" style="position:fixed;top:70px;left:20px;width:380px;max-height:88vh;overflow:auto;z-index:2147483647;background:#fff;color:#111;border:1px solid #bbb;border-radius:10px;box-shadow:0 4px 24px rgba(0,0,0,.4);padding:12px;font:14px Arial,sans-serif;text-align:right">' +
      '<div style="display:flex;justify-content:space-between;align-items:center"><b>🔍 ' + esc(ids[0]) + '</b><span id="hx-x" style="cursor:pointer;font-size:18px">✖</span></div>' +
      '<div id="hx-body" style="margin-top:8px">جارٍ البحث...</div></div>'
    );
    document.body.appendChild(card);
    card.querySelector('#hx-x').onclick = function () { card.remove(); };
    run(card.querySelector('#hx-body'), ids, msgText);
  }

  function renderComments(t) {
    const list = (t.comments || []).slice(-10);
    if (!list.length) return '<div style="color:#777;margin:4px 0">لا توجد تعليقات</div>';
    return list.map(function (c) {
      const priv = (c.is_private || c.is_driver_private) ? '🔒 ' : '';
      return '<div style="border-bottom:1px solid #eee;padding:4px 0;font-size:13px">' +
        '<div style="color:#666;font-size:12px">' + priv + esc(c.created_by || '') + ' • ' + esc(c.created_at || '') + '</div>' +
        '<div style="white-space:pre-wrap">' + esc(c.comment || '') + '</div></div>';
    }).join('');
  }

  async function run(body, ids, msgText) {
    try {
      let order = null;
      for (const id of ids) { order = await searchOrder(id); if (order) break; }
      if (!order) { body.textContent = '⚠️ لم أجد الطلب في النظام'; return; }

      const status = (order.last_status_type || '').trim();
      const results = await Promise.all([
        getTickets(order.id),
        getDetails(order.id).catch(function () { return null; }),
        getDepartments().catch(function () { return []; }),
      ]);
      const tickets = results[0];
      const details = results[1];
      const depts = results[2];

      const center = ((details && details.center_name) || '').trim();
      const target = FOLLOWUP_OVERRIDE[center] || center;
      const centerDeptMatch = depts.filter(function (d) { return (d.name || '').trim() === target; });
      const centerDeptId = centerDeptMatch.length === 1 ? centerDeptMatch[0].id : null;

      const failNote = details && (details.failed_note || details.last_status_note);
      const failExtra = details && details.failed_at ? ' (' + details.failed_at + ')' : '';
      const openTickets = tickets.filter(function (t) {
        return OPEN_TICKET.indexOf((t.ticket_status || '').trim()) !== -1;
      });
      const open = openTickets.find(function (t) { return t.ticket_category_id === URGENT_CATEGORY_ID; }) || openTickets[0];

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

      if (openTickets.length) {
        openTickets.forEach(function (t) {
          const curId = t.current_department_id;
          const curName = (t.current_department_name || '').trim();
          // إن كان القسم الحالي "العميل" أو غير موجود في الأقسام نقترح قسم مركز الطلب
          const curInList = depts.some(function (d) { return d.id === curId; });
          const isClientDept = curName === 'العميل' || curName === '' || !curInList;
          const preSel = (isClientDept && centerDeptId) ? centerDeptId : curId;

          const deptOptions = '<option value="">-- اختر القسم --</option>' + depts.map(function (d) {
            return '<option value="' + esc(d.id) + '"' + (d.id === preSel ? ' selected' : '') + '>' + esc((d.name || '').trim()) + '</option>';
          }).join('');

          const box = el(
            '<div style="margin-top:10px;border:1px solid #ddd;border-radius:8px;padding:8px;background:#fafafa">' +
            '<b>🎫 #' + esc(t.id) + '</b> — ' + esc(t.ticket_status) + ' • ' + esc(t.ticket_category_name || '') +
            '<div style="color:#555;font-size:12px">القسم الحالي: <span class="hx-cur">' + esc(curName || 'غير معروف') + '</span></div>' +
            '<div style="margin:4px 0;font-weight:bold">' + esc(t.title || '') + '</div>' +
            '<div class="hx-cm" style="max-height:170px;overflow:auto;background:#fff;border:1px solid #eee;padding:4px;margin-bottom:6px">' + renderComments(t) + '</div>' +
            '<textarea class="hx-ct" rows="2" placeholder="اكتب تعليقًا على هذه التذكرة..." style="width:100%;padding:4px;box-sizing:border-box"></textarea>' +
            '<div style="margin:4px 0"><label style="margin-left:12px"><input type="radio" name="hx-pv-' + esc(t.id) + '" value="1" checked> 🔒 خاص</label>' +
            '<label><input type="radio" name="hx-pv-' + esc(t.id) + '" value="0"> 🌐 عام</label></div>' +
            '<button class="hx-cs" style="background:#0a7;color:#fff;border:0;padding:6px 12px;border-radius:6px;cursor:pointer">إرسال التعليق</button> ' +
            '<span class="hx-cr"></span>' +
            '<hr style="margin:10px 0">' +
            '<b>🔁 تحويل التذكرة</b>' +
            '<select class="hx-td" style="width:100%;margin:4px 0;padding:4px">' + deptOptions + '</select>' +
            '<input class="hx-tn" placeholder="ملاحظة التحويل (اختياري)" style="width:100%;margin:2px 0;padding:4px;box-sizing:border-box">' +
            '<button class="hx-ts" style="background:#17a;color:#fff;border:0;padding:6px 12px;border-radius:6px;cursor:pointer">🔁 تحويل التذكرة</button> ' +
            '<span class="hx-tr"></span></div>'
          );
          body.appendChild(box);
          if (X && (t.ticket_status || '').trim() === 'جاري المعالجة') {
            const nb = X.btn('↩ إرجاع إلى جديد', '#e8590c', async function () {
              await X.setTicketNew(t.id);
              t.ticket_status = 'جديد';
              nb.replaceWith(X.h('span', { style: 'color:#2b8a3e;font-size:13px' }, '✅ أُرجعت إلى جديد'));
            });
            box.insertBefore(nb, box.querySelector('hr'));
          }
          const cm = box.querySelector('.hx-cm');
          cm.scrollTop = cm.scrollHeight;

          box.querySelector('.hx-cs').onclick = async function () {
            const ta = box.querySelector('.hx-ct');
            const out = box.querySelector('.hx-cr');
            const txt = ta.value.trim();
            if (!txt) { out.textContent = '⚠️ اكتب نصًا'; return; }
            const isPriv = box.querySelector('input[type=radio]:checked').value === '1';
            out.textContent = 'جارٍ الإرسال...';
            try {
              await addComment(t.id, txt, isPriv);
              out.textContent = '✅ تم الإرسال';
              t.comments = (t.comments || []).concat([{ comment: txt, is_private: isPriv, created_by: 'أنت', created_at: new Date().toLocaleString() }]);
              cm.innerHTML = renderComments(t);
              cm.scrollTop = cm.scrollHeight;
              ta.value = '';
            } catch (e) { out.textContent = '❌ ' + e.message; }
          };

          box.querySelector('.hx-ts').onclick = async function () {
            const sel = box.querySelector('.hx-td');
            const out = box.querySelector('.hx-tr');
            if (!sel.value) { out.textContent = '⚠️ اختر القسم'; return; }
            if (Number(sel.value) === Number(t.current_department_id)) { out.textContent = '⚠️ التذكرة في هذا القسم أصلًا'; return; }
            out.textContent = 'جارٍ التحويل...';
            try {
              await transferTicket(t.id, sel.value, box.querySelector('.hx-tn').value.trim());
              t.current_department_id = Number(sel.value);
              t.current_department_name = sel.options[sel.selectedIndex].text;
              box.querySelector('.hx-cur').textContent = t.current_department_name;
              out.textContent = '✅ تم التحويل';
            } catch (e) { out.textContent = '❌ ' + e.message; }
          };
        });
        body.insertAdjacentHTML('beforeend', '<div style="margin-top:8px;color:#a60">توجد تذكرة مفتوحة، لا حاجة لفتح تذكرة جديدة.</div>');
        return;
      }

      const preId = centerDeptId;
      body.insertAdjacentHTML('beforeend',
        '<hr style="margin:10px 0"><b>🎫 فتح تذكرة توصيل عاجل</b>' +
        '<div style="margin:4px 0;color:#555">المركز الحالي: ' + esc(center || 'غير معروف (اختر القسم يدويًا)') + '</div>' +
        '<select id="hx-dept" style="width:100%;margin:4px 0;padding:4px">' +
        '<option value="">-- اختر القسم --</option>' +
        depts.map(function (d) {
          return '<option value="' + esc(d.id) + '"' + (d.id === preId ? ' selected' : '') + '>' + esc((d.name || '').trim()) + '</option>';
        }).join('') + '</select>' +
        '<input id="hx-title" value="مستعجل" style="width:100%;margin:4px 0;padding:4px;box-sizing:border-box">' +
        '<textarea id="hx-desc" rows="3" style="width:100%;padding:4px;box-sizing:border-box">' + esc(msgText.slice(0, 300)) + '</textarea>' +
        '<button id="hx-send" style="margin-top:6px;background:#0a7;color:#fff;border:0;padding:8px 14px;border-radius:6px;cursor:pointer">فتح التذكرة</button>' +
        '<div id="hx-res" style="margin-top:6px"></div>'
      );

      body.querySelector('#hx-send').onclick = async function () {
        const res = body.querySelector('#hx-res');
        const dept = body.querySelector('#hx-dept').value;
        if (!dept) { res.textContent = '⚠️ اختر القسم أولًا'; return; }
        res.textContent = 'جارٍ الإنشاء...';
        try {
          await createTicket({
            orderId: order.id,
            title: body.querySelector('#hx-title').value,
            description: body.querySelector('#hx-desc').value,
            departmentId: dept,
          });
          res.textContent = '✅ تم فتح التذكرة';
          body.querySelector('#hx-send').disabled = true;
        } catch (e) { res.textContent = '❌ ' + e.message; }
      };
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
