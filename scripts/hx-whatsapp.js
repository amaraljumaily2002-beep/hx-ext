// @description واتساب: عميل واتساب بالتدقيق، وتوجيه للعميل/السائق من صفحة الطلب
// @match https://admin.hi-express.co/*
// @match https://web.whatsapp.com/*
// @run-at document-idle
/* HX_OK */
(function () {
  'use strict';
  console.log('[HX-WA] build 13');

  if (location.host === 'web.whatsapp.com') { hxWhatsApp(); return; }

  const W = unsafeWindow;
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const log = (...a) => console.log('[HX-WA]', ...a);
  const waNorm = s => clean(s).normalize('NFC');
  const ck = s => waNorm(s).toLowerCase();

  // استثناءات اختيارية (اسم العميل -> اسم الكروب). يمكن تركها فارغة
  const WA_EXCEPTIONS = {};
  const WA_JOB_KEY = 'hx_wa_job', WA_ALIVE_KEY = 'hx_wa_alive', WA_MAP_KEY = 'hx_wa_map';
  const waMap = () => Object.assign({}, WA_EXCEPTIONS, GM_getValue(WA_MAP_KEY, {}));

  // ---------- التقاط التوكن ومعرّفات الطلبات ----------
  let AUTH = null;
  const idMap = {};

  function scan(o, depth) {
    depth = depth || 0;
    if (!o || typeof o !== 'object' || depth > 8) return;
    if (Array.isArray(o)) { o.forEach(x => scan(x, depth + 1)); return; }
    if (o.order_identifier) {
      if (o.id && String(o.id).length >= 5) idMap[o.order_identifier] = o.id;
      if (o.order_id) idMap[o.order_identifier] = o.order_id;
    }
    for (const k in o) scan(o[k], depth + 1);
  }

  const XP = W.XMLHttpRequest.prototype;
  const _open = XP.open, _setH = XP.setRequestHeader;
  XP.open = function (m, u) {
    this._hxUrl = String(u || '');
    this.addEventListener('load', () => {
      try {
        if (/api\.hi-express\.co/.test(this._hxUrl) && this.responseType !== 'blob' && this.responseType !== 'arraybuffer') {
          scan(this.responseType === 'json' ? this.response : JSON.parse(this.responseText));
        }
      } catch (e) {}
    });
    return _open.apply(this, arguments);
  };
  XP.setRequestHeader = function (k, v) {
    if (/^authorization$/i.test(k) && v) AUTH = v;
    return _setH.apply(this, arguments);
  };

  const _fetch = W.fetch;
  W.fetch = function (input, init) {
    try {
      const h = (init && init.headers) || (input && input.headers);
      if (h) {
        const a = typeof h.get === 'function' ? h.get('Authorization') : (h.Authorization || h.authorization);
        if (a) AUTH = a;
      }
    } catch (e) {}
    const p = _fetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (/api\.hi-express\.co/.test(url)) p.then(r => r.clone().json().then(scan).catch(() => {})).catch(() => {});
    } catch (e) {}
    return p;
  };

  function findToken() {
    if (AUTH) return AUTH;
    try {
      for (const store of [W.localStorage, W.sessionStorage]) {
        for (let i = 0; i < store.length; i++) {
          const v = store.getItem(store.key(i)) || '';
          const m = v.match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
          if (m) return 'Bearer ' + m[0];
          if (/token/i.test(store.key(i)) && v.length > 20 && v.length < 3000) return 'Bearer ' + v.replace(/^"|"$/g, '');
        }
      }
    } catch (e) {}
    return null;
  }

  // ---------- قراءة الواجهة ----------
  function getValue(root, label) {
    for (const el of root.querySelectorAll('p, span, div, td, th, label')) {
      if (el.children.length === 0 && clean(el.textContent).replace(/[:：]$/, '') === label) {
        let sib = el.nextElementSibling;
        if (!sib && el.parentElement) sib = el.parentElement.nextElementSibling;
        if (sib) return clean(sib.textContent);
      }
    }
    return '';
  }
  const currentBtn = d => [...d.querySelectorAll('button')].find(b => /^[A-Z0-9]{3}\d{10,}$/.test(clean(b.textContent)));
  const getBgh = d => { const b = currentBtn(d); return b ? clean(b.textContent) : ''; };
  const getReason = d => getValue(d, 'السبب') || getValue(d, 'الحالة المبلغ عنها');

  function fiberOrderId(dialog) {
    const btn = currentBtn(dialog);
    if (!btn) return null;
    const key = Object.keys(btn).find(k => k.startsWith('__reactFiber$'));
    let f = key && btn[key], d = 0;
    while (f && d < 40) {
      const p = f.memoizedProps || {};
      for (const k in p) {
        const v = p[k];
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          if (v.order_id) return String(v.order_id);
          if (v.order && v.order.id) return String(v.order.id);
        }
      }
      if (p.orderId) return String(p.orderId);
      if (p.order_id) return String(p.order_id);
      f = f.return; d++;
    }
    return null;
  }

  function currentImgSrc(dialog) {
    const imgs = [...dialog.querySelectorAll('img')];
    const i = imgs.find(x => /amazonaws\.com/.test(x.src)) || imgs.sort((a, b) => b.naturalWidth - a.naturalWidth)[0];
    return i ? i.src : '';
  }

  // ---------- جلب الطلب والصورة ----------
  function gmGetJson(url, token) {
    return new Promise((resolve, reject) => {
      const headers = { Accept: 'application/json' };
      if (token) headers.Authorization = token;
      GM_xmlhttpRequest({
        method: 'GET', url, headers, withCredentials: true,
        onload: r => {
          if (r.status !== 200) return reject(new Error('HTTP' + r.status));
          try { resolve(JSON.parse(r.responseText)); } catch (e) { reject(new Error('JSON')); }
        },
        onerror: () => reject(new Error('NET'))
      });
    });
  }
  async function fetchOrder(id) {
    const j = await gmGetJson('https://api.hi-express.co/api/v2/order/' + id, findToken());
    return j && j.data && j.data[0];
  }

  async function getOrder(dialog, bgh) {
    const id = idMap[bgh] || fiberOrderId(dialog);
    if (!id) throw new Error('NOID');
    let o = await fetchOrder(id);
    if (!o) throw new Error('NODATA');
    if (o.order_identifier !== bgh) {
      const id2 = fiberOrderId(dialog);
      o = id2 && String(id2) !== String(id) ? await fetchOrder(id2) : null;
      if (!o || o.order_identifier !== bgh) throw new Error('MISMATCH');
    }
    return o;
  }

  const fmtMoney = n => Number(n || 0).toLocaleString('en-US') + ' د.ع';
  function formatOrder(o) {
    const L = [];
    if (o.order_identifier)  L.push(o.order_identifier);
    if (o.client_identifier) L.push(o.client_identifier);
    L.push('');
    L.push('الزبــــــــــون :');
    if (o.customer_name)   L.push(o.customer_name);
    if (o.customer_phone1) L.push(o.customer_phone1);
    if (o.customer_phone2) L.push(o.customer_phone2);
    L.push('');
    L.push('معلومات التوصيل');
    if (o.center_name) L.push('المركز: ' + o.center_name);
    const area = [o.governance_name, o.city_name].filter(Boolean).join(' / ');
    if (area) L.push('العنوان: ' + area);
    if (o.delivery_address) L.push(o.delivery_address);
    L.push('');
    L.push('قيمة الطلب: ' + fmtMoney(o.order_value));
    return L.join('\n');
  }

  function imageDataUrl(src) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url: src, responseType: 'blob',
        onload: r => {
          if (r.status !== 200) return reject(new Error('HTTP ' + r.status));
          const u = URL.createObjectURL(r.response);
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.naturalWidth; c.height = img.naturalHeight;
            c.getContext('2d').drawImage(img, 0, 0);
            const d = c.toDataURL('image/png');
            URL.revokeObjectURL(u);
            resolve(d);
          };
          img.onerror = () => reject(new Error('img load'));
          img.src = u;
        },
        onerror: reject
      });
    });
  }

  // ---------- واجهة ----------
  function toast(msg, ok = true) {
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:30px;left:50%;transform:translateX(-50%);z-index:999999;' +
      'padding:10px 20px;border-radius:8px;color:#fff;font:14px sans-serif;max-width:90%;text-align:center;white-space:pre-line;' +
      'background:' + (ok ? '#25a37b' : '#d9534f');
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  function errMsg(e) {
    const m = (e && e.message) || String(e);
    if (m === 'NOID') return 'لم أجد معرّف الطلب';
    if (m === 'NODATA') return 'فشل جلب بيانات الطلب';
    if (m === 'MISMATCH') return 'البيانات لا تطابق الطلب الظاهر، أعد الضغط';
    if (/^HTTP/.test(m)) return 'رفض الخادم (' + m + ')';
    return 'خطأ: ' + m;
  }

  function forgetClient(dialog) {
    const client = waNorm(getValue(dialog, 'العميل'));
    if (!client) return toast('لم أجد اسم العميل', false);
    const m = GM_getValue(WA_MAP_KEY, {});
    delete m[ck(client)];
    GM_setValue(WA_MAP_KEY, m);
    toast('تم نسيان كروب "' + client + '". سيُسأل عنه في المرة القادمة');
  }

  let sending = false;
  async function sendToWhatsApp(dialog) {
    if (sending) return toast('جاري التجهيز...', false);
    sending = true;
    try {
      const bgh = getBgh(dialog);
      if (!bgh) return toast('لم أجد رقم الطلب', false);
      const client = waNorm(getValue(dialog, 'العميل'));
      if (!client) return toast('لم أجد اسم العميل في المراجعة', false);
      const reason = getReason(dialog);
      const src = currentImgSrc(dialog);

      const o = await getOrder(dialog, bgh);
      if (getBgh(dialog) !== bgh) throw new Error('تغيّر الطلب الظاهر، أعد الضغط');
      const text = formatOrder(o) + (reason ? '\n\n' + reason : '');

      let img = null;
      if (src) { try { img = await imageDataUrl(src); } catch (e) { log('الصورة:', e.message); } }

      const group = waMap()[ck(client)] || '';
      GM_setValue(WA_JOB_KEY, { id: Date.now() + '-' + bgh, client, group, text, img, bgh, ts: Date.now() });
      if (window.HX_focusWhatsApp) HX_focusWhatsApp(true);

      const alive = Date.now() - GM_getValue(WA_ALIVE_KEY, 0) < 6000;
      if (alive) toast('أُرسل إلى تبويب واتساب ← ' + (group || client));
      else toast('لا يوجد تبويب واتساب نشط.\nحدّث (F5) تبويب واتساب المفتوح وسيُنفَّذ تلقائيًا', false);
    } catch (e) { log(e); toast(errMsg(e), false); }
    finally { sending = false; }
  }

  // ===== صفحة الطلب: زر توجيه بجانب "العميل" و"السائق" (بدون صورة) =====
  const PAGE_CODE = /^[A-Z]{2,3}\d{9,}(-[A-Z]{1,3})?$/;
  const IN_TABLE = '[role="dialog"], [role="grid"], [role="table"], [role="row"], [role="columnheader"], table, nav';
  function pageCode() {
    let best = '', size = 0;
    document.querySelectorAll('h1, h2, h3, h4, h5, h6, p, span, div, a, button').forEach(e => {
      if (e.children.length || e.closest(IN_TABLE)) return;
      const t = clean(e.textContent);
      if (!PAGE_CODE.test(t)) return;
      const f = parseFloat(getComputedStyle(e).fontSize) || 1;
      if (f > size) { best = t; size = f; }     // أكبر خط = عنوان صفحة الطلب
    });
    return best;
  }

  async function orderByCode(code) {
    const j = await gmGetJson('https://api.hi-express.co/api/v2/order/list?skip=0&take=5&search=' + encodeURIComponent(code), findToken());
    const hit = ((j && j.data) || []).find(x => x.order_identifier === code);
    if (!hit) throw new Error('NOID');
    const o = await fetchOrder(hit.id);
    if (!o || o.order_identifier !== code) throw new Error('MISMATCH');
    return o;
  }

  const ROLES = {
    client: { label: 'العميل', text: '📨 توجيه للعميل', name: o => o.client_name, key: n => ck(n) },
    driver: { label: 'السائق', text: '📨 توجيه للسائق', name: o => o.driver_name || o.last_driver_name, key: n => 'driver:' + ck(n) }
  };

  async function sendFromOrder(role) {
    if (sending) return toast('جاري التجهيز...', false);
    sending = true;
    try {
      const code = pageCode();
      if (!code) return toast('لم أجد رقم الطلب', false);
      const o = await orderByCode(code);
      if (pageCode() !== code) throw new Error('تغيّر الطلب الظاهر، أعد الضغط');
      const R = ROLES[role], name = waNorm(R.name(o));
      if (!name) return toast('لا يوجد ' + R.label + ' لهذا الطلب', false);
      const text = formatOrder(o);
      try { GM_setClipboard(text); } catch (e) { log('النسخ:', e.message); }
      const key = R.key(name), group = waMap()[key] || '';
      GM_setValue(WA_JOB_KEY, { id: Date.now() + '-' + code, client: name, key, group, text, img: null, bgh: code, ts: Date.now() });
      if (window.HX_focusWhatsApp) HX_focusWhatsApp(true);
      const alive = Date.now() - GM_getValue(WA_ALIVE_KEY, 0) < 6000;
      if (alive) toast('نُسخ وأُرسل إلى تبويب واتساب ← ' + (group || name));
      else toast('نُسخت المعلومات، لكن لا يوجد تبويب واتساب نشط.\nحدّث (F5) تبويب واتساب وسيُنفَّذ تلقائيًا', false);
    } catch (e) { log(e); toast(errMsg(e), false); }
    finally { sending = false; }
  }

  function forgetRole(role) {
    const code = pageCode();
    if (!code) return;
    orderByCode(code).then(o => {
      const name = waNorm(ROLES[role].name(o));
      const m = GM_getValue(WA_MAP_KEY, {});
      delete m[ROLES[role].key(name)];
      GM_setValue(WA_MAP_KEY, m);
      toast('تم نسيان كروب "' + name + '"');
    }).catch(e => toast(errMsg(e), false));
  }

  function goButton(role) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = ROLES[role].text;
    b.title = 'كليك يمين: نسيان الكروب المحفوظ';
    b.setAttribute('data-hx-go', role);
    b.style.cssText = 'margin-inline-start:8px;padding:5px 10px;border:0;border-radius:6px;cursor:pointer;color:#fff;font:12px Tahoma,sans-serif;background:#e8590c';
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); sendFromOrder(role); });
    b.addEventListener('contextmenu', e => { e.preventDefault(); forgetRole(role); });
    return b;
  }

  const bare = s => waNorm(s || '').replace(/[ـ:：]/g, '').replace(/\s+/g, ' ').trim();
  const nameCache = {};     // رقم الطلب -> الطلب (لمعرفة اسمي العميل والسائق)

  // العنصر الذي يعرض الاسم وبقربه رقم هاتف
  function nameElement(name) {
    const want = bare(name);
    if (!want) return null;
    return [...document.querySelectorAll('a, p, span, div, h5, h6')].find(e => {
      if (e.children.length || e.closest(IN_TABLE) || bare(e.textContent) !== want) return false;
      for (let p = e.parentElement, i = 0; p && i < 3; p = p.parentElement, i++)
        if (/07\d{8,9}/.test(p.textContent)) return true;
      return false;
    });
  }

  function injectTicketPage() {
    const code = pageCode();
    document.querySelectorAll('button[data-hx-go]').forEach(b => { if (b.dataset.hxCode !== code) b.remove(); });
    if (!code) return;
    const o = nameCache[code];
    if (o === undefined) {
      nameCache[code] = null;
      orderByCode(code).then(r => { nameCache[code] = r; inject(); })
        .catch(e => { log(e); nameCache[code] = false; inject(); });
      return;
    }
    if (o === null) return;       // الجلب جارٍ
    const fallback = { client: 'العميل', driver: 'تفاصيل الشحنة والسائق' };
    Object.keys(ROLES).forEach(role => {
      if (document.querySelector('button[data-hx-go="' + role + '"]')) return;
      const b = goButton(role);
      b.dataset.hxCode = code;
      const el = o && nameElement(ROLES[role].name(o));
      if (el) { el.insertAdjacentElement('afterend', b); return; }
      const label = [...document.querySelectorAll('p, span, div, label, h5, h6')].find(e =>
        !e.closest(IN_TABLE) &&
        bare([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join(' ')) === fallback[role]);
      if (label) label.appendChild(b);
    });
  }

  function injectOrderPage() {
    if (/^\/status-audit/.test(location.pathname)) {       // صفحة الجدول: لا أزرار
      document.querySelectorAll('button[data-hx-go]').forEach(b => b.remove());
      return;
    }
    // صفحة التذكرة: كل زر يم اسم صاحبه
    if (/^\/tickets\/\d+/.test(location.pathname)) { injectTicketPage(); return; }
    if (!pageCode()) return;
    Object.keys(ROLES).forEach(role => {
      if (document.querySelector('button[data-hx-go="' + role + '"]')) return;
      const label = [...document.querySelectorAll('p, span, div, label, h6')].find(e =>
        !e.children.length && !e.closest(IN_TABLE) &&
        clean(e.textContent).replace(/[:：]$/, '') === ROLES[role].label);
      if (label) label.appendChild(goButton(role));
    });
  }

  // نفس الشريط المشترك مع بقية السكربتات
  function getBar(dialog) {
    let bar = dialog.querySelector('[data-hx-bar]');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.setAttribute('data-hx-bar', '1');
    bar.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;gap:8px;padding:4px 16px;direction:rtl;';
    const content = dialog.querySelector('.MuiDialogContent-root, [class*="DialogContent"]');
    if (content) content.prepend(bar);
    else if (dialog.firstElementChild) dialog.firstElementChild.appendChild(bar);
    else return null;
    return bar;
  }

  function inject() {
    if (!document.body) return;
    injectOrderPage();
    document.querySelectorAll('[role="dialog"]').forEach(dialog => {
      if (!dialog.textContent.includes('مراجعة الحالة')) return;
      const bar = getBar(dialog);
      if (!bar || bar.querySelector('button[data-hx-wa]')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = '💬 عميل واتساب';
      b.title = 'كليك يمين: نسيان كروب هذا العميل';
      b.setAttribute('data-hx-wa', '1');
      b.style.cssText = 'margin:4px 0;padding:8px 14px;border:0;border-radius:6px;cursor:pointer;' +
        'color:#fff;font-size:14px;background:#1ea952;order:5';
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); sendToWhatsApp(dialog); });
      b.addEventListener('contextmenu', e => { e.preventDefault(); forgetClient(dialog); });
      bar.appendChild(b);
    });
  }

  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(inject, 200); })
    .observe(document.documentElement, { childList: true, subtree: true });

  // =====================================================================
  function hxWhatsApp() {
    const KEY = 'hx_wa_job', ALIVE = 'hx_wa_alive', MAP_KEY = 'hx_wa_map';
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const norm = s => (s || '').replace(/\s+/g, ' ').trim().normalize('NFC');
    const visible = el => !!(el && el.getClientRects().length);
    let busy = false, lastId = null;

    setTimeout(() => toast('HX-WA build 13 ✓', true, 2500), 1500);
    setInterval(() => GM_setValue(ALIVE, Date.now()), 2000);
    GM_setValue(ALIVE, Date.now());

    function toast(msg, ok = true, ms = 6000) {
      if (!document.body) return;
      const t = document.createElement('div');
      t.setAttribute('data-hx-toast', '1');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;top:80px;left:50%;transform:translateX(-50%);z-index:999999;' +
        'padding:10px 20px;border-radius:8px;color:#fff;font:14px sans-serif;max-width:90%;text-align:center;white-space:pre-line;' +
        'background:' + (ok ? '#1ea952' : '#d9534f');
      document.body.appendChild(t);
      setTimeout(() => t.remove(), ms);
    }

    async function waitFor(fn, ms) {
      const end = Date.now() + (ms || 15000);
      while (Date.now() < end) { const r = fn(); if (r) return r; await sleep(150); }
      return null;
    }

    function searchBox() {
      const sels = [
        '#side [contenteditable="true"]', '#side input',
        'input[aria-label*="بحث"]', 'input[aria-label*="Search"]',
        'input[placeholder*="البحث"]', 'input[placeholder*="Search"]',
        '[contenteditable="true"][aria-label*="بحث"]', '[contenteditable="true"][aria-label*="البحث"]',
        '[contenteditable="true"][aria-label*="Search"]', '[contenteditable="true"][data-tab="3"]',
        '[role="textbox"][aria-label*="بحث"]', '[role="textbox"][aria-label*="البحث"]', '[role="textbox"][aria-label*="Search"]'
      ];
      for (const s of sels) {
        const el = [...document.querySelectorAll(s)].find(e => visible(e) && !e.closest('footer') && !e.closest('#main'));
        if (el) return el;
      }
      const all = [...document.querySelectorAll('input[type="text"], input:not([type]), [contenteditable="true"]')]
        .filter(e => visible(e) && !e.closest('footer') && !e.closest('#main'));
      all.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      return all.find(e => e.getBoundingClientRect().top < 250) || null;
    }

    function composer() {
      const direct = document.querySelector('#main footer div[contenteditable="true"]') ||
                     document.querySelector('footer div[contenteditable="true"]') ||
                     document.querySelector('[data-testid="conversation-compose-box-input"]');
      if (direct && visible(direct)) return direct;
      // احتياط: أي خانة كتابة ظاهرة أسفل الصفحة خارج القائمة الجانبية
      const list = [...document.querySelectorAll('[contenteditable="true"]')]
        .filter(e => visible(e) && !e.closest('#side') && e.getBoundingClientRect().top > window.innerHeight * 0.55);
      return list[list.length - 1] || null;
    }

    // مفتاح مطابقة مرن: يتجاهل المسافات والرموز وحالة الأحرف
    const keyOf = x => (x || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

    // هل اسم المجموعة ظاهر في ترويسة المحادثة المفتوحة (أعلى الصفحة وخارج القائمة الجانبية)؟
    function chatOpenWith(name) {
      const k = keyOf(name);
      if (!k) return false;
      return [...document.querySelectorAll('span, div, h1, h2')].some(e => {
        if (e.closest('#side') || e.closest('[data-hx-toast]')) return false;
        const r = e.getBoundingClientRect();
        if (!r.width || r.top < 0 || r.top > 150) return false;
        const t = keyOf(e.getAttribute('title') || e.textContent);
        return t.includes(k) && t.length <= k.length + 6;
      });
    }

    function click(el) {
      ['mousedown', 'mouseup', 'click'].forEach(t =>
        el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true })));
    }

    function setSearch(el, text) {
      click(el);
      el.focus();
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
        setter.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        document.execCommand('selectAll');
        document.execCommand('delete');
        if (text) document.execCommand('insertText', false, text);
      }
    }

    function pasteInto(el, o) {
      el.focus();
      const dt = new DataTransfer();
      if (o.text) dt.setData('text/plain', o.text);
      if (o.file) dt.items.add(o.file);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }

    function dataUrlToFile(url, name) {
      const parts = url.split(',');
      const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/png';
      const bin = atob(parts[1]), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new File([arr], name, { type: mime });
    }

    // ===== مطابقة مرنة للأسماء (عربي/إنجليزي، تتجاهل الرموز والتشكيل) =====
    const arNorm = s => (s || '').normalize('NFC').toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
    const tokens = s => arNorm(s).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2);
    const coverage = (title, toks) => {
      if (!toks.length) return 0;
      const t = arNorm(title);
      return toks.filter(w => t.includes(w)).length / toks.length;
    };

    const JUNK = new Set(['الكل', 'غير مقروء', 'المفضلة', 'المجموعات', 'all', 'unread', 'favorites', 'groups', 'مكالمة صوتية']);
    const CHAT_HDR = new Set(['الدردشات', 'دردشات', 'chats', 'المجموعات', 'groups', 'جهات الاتصال', 'contacts']);
    const MSG_HDR = new Set(['رسائل', 'الرسائل', 'messages']);
    const ROW_SEL = '[role="listitem"], [role="row"], [role="gridcell"], [data-testid="cell-frame-container"]';

    // نصوص حالة البحث في واتساب ليست أسماء محادثات
    const STATUS_TEXT = /^(جار[\u064B-\u065F]?\s*البحث|جاري\s+البحث|لم يتم العثور|لا توجد نتائج|searching|looking for|no (chats|results))/i;

    // نتائج القائمة الجانبية: عنصر واحد لكل صف (العنوان فقط)، مع معرفة القسم: دردشة أو رسالة
    function resultItems() {
      const root = document.querySelector('#side') || document.body;
      // عناوين الأقسام ("الدردشات" / "رسائل") أيًّا كان نوع عنصرها
      const hdrs = [];
      root.querySelectorAll('*').forEach(e => {
        if (e.children.length) return;
        const k = norm(e.textContent).toLowerCase();
        if (MSG_HDR.has(k)) hdrs.push({ e, s: 'msg' });
        else if (CHAT_HDR.has(k)) hdrs.push({ e, s: 'chat' });
      });
      const sectionOf = el => {
        let s = 'chat';
        for (const h of hdrs) {
          if (h.e === el || (h.e.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) s = h.s;
          else break;
        }
        return s;
      };
      const out = [], rows = new Set();
      root.querySelectorAll('span[title], span[dir="auto"]').forEach(sp => {
        if (!visible(sp) || sp.closest('#main') || sp.closest('footer')) return;
        let el = sp;
        while (el.parentElement && el.parentElement.tagName === 'SPAN') el = el.parentElement;
        const t = norm(el.getAttribute('title') || el.textContent);
        const k = t.toLowerCase();
        if (!t || t.length > 120 || JUNK.has(k) || STATUS_TEXT.test(t) || MSG_HDR.has(k) || CHAT_HDR.has(k)) return;
        const row = el.closest(ROW_SEL) || el;
        if (rows.has(row)) return;          // أول نص في الصف هو اسم المحادثة
        rows.add(row);
        out.push({ title: t, el, row, section: sectionOf(el) });
      });
      return out;
    }

    // يبحث وينتظر استقرار النتائج (بدل الانتظار الثابت الطويل)
    async function searchAndSettle(sb, q) {
      setSearch(sb, q);
      const t0 = Date.now();
      let last = null, since = t0;
      while (Date.now() - t0 < 4500) {
        await sleep(120);
        const items = resultItems();
        const sig = items.map(x => x.section + x.title).join('|');
        if (sig !== last) { last = sig; since = Date.now(); }
        const stable = Date.now() - since, elapsed = Date.now() - t0;
        const hasChat = items.some(x => x.section === 'chat');
        if (hasChat && stable >= 450 && elapsed >= 600) break;
        if (!hasChat && stable >= 1500 && elapsed >= 1500) break;
      }
      return resultItems();
    }

    async function getSearchBox() {
      const sb = await waitFor(searchBox, 60000);
      if (!sb) {
        console.log('[HX-WA] لم أجد مربع البحث. جرّب Inspect عليه وأرسل الـ HTML');
        throw new Error('لم أجد مربع البحث (هل سجّلت الدخول لواتساب؟)');
      }
      return sb;
    }

    async function openItem(it, name) {
      click(it.row || it.el);
      if (await waitFor(() => chatOpenWith(name), 6000)) return true;
      // لا نلصق أي شيء إذا لم نتأكد من المحادثة
      throw new Error('لم أتأكد من فتح "' + name + '"، لذلك لم ألصق شيئًا. افتحها يدويًا');
    }

    // فتح كروب محفوظ مسبقًا: نبحث بكلماته (بدون الرموز) ثم نطابق الاسم بلا حساسية للرموز
    async function openChat(name) {
      if (chatOpenWith(name)) return true;
      const sb = await getSearchBox();
      const q = name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const chats = (await searchAndSettle(sb, q)).filter(x => x.section === 'chat');
      const hit = chats.find(x => keyOf(x.title) === keyOf(name)) || (chats.length === 1 ? chats[0] : null);
      if (!hit) throw new Error('لم أجد مجموعة باسم "' + name + '"');
      return openItem(hit, name);
    }

    function choose(items, client) {
      return new Promise(resolve => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:999999;' +
          'background:#fff;color:#111;border:2px solid #1ea952;border-radius:10px;padding:12px 14px;' +
          'font:14px sans-serif;max-width:420px;max-height:75vh;overflow-y:auto;direction:rtl;box-shadow:0 6px 20px rgba(0,0,0,.35)';
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:bold;margin-bottom:8px';
        h.textContent = 'اختر الكروب لـ: ' + client;
        box.appendChild(h);
        const done = v => { box.remove(); resolve(v); };
        items.forEach(it => {
          const b = document.createElement('button');
          b.textContent = it.title;
          b.style.cssText = 'display:block;width:100%;margin:4px 0;padding:7px 10px;border:1px solid #ccc;' +
            'border-radius:6px;background:#f5f5f5;cursor:pointer;text-align:right;font-size:14px';
          b.onclick = () => done(it);
          box.appendChild(b);
        });
        const x = document.createElement('button');
        x.textContent = 'إلغاء';
        x.style.cssText = 'margin-top:6px;padding:5px 12px;border:0;border-radius:6px;background:#eee;cursor:pointer';
        x.onclick = () => done(null);
        box.appendChild(x);
        document.body.appendChild(box);
      });
    }

    function askQuery(client) {
      return new Promise(resolve => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:999999;' +
          'background:#fff;color:#111;border:2px solid #1ea952;border-radius:10px;padding:12px 14px;' +
          'font:14px sans-serif;width:380px;direction:rtl;box-shadow:0 6px 20px rgba(0,0,0,.35)';
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:bold;margin-bottom:8px;white-space:pre-line';
        h.textContent = 'لم أجد كروبًا يطابق: ' + client + '\nاكتب كلمة للبحث عنه:';
        const inp = document.createElement('input');
        inp.value = client;
        inp.style.cssText = 'width:100%;padding:7px;border:1px solid #ccc;border-radius:6px;font-size:14px;box-sizing:border-box;direction:rtl';
        const row = document.createElement('div');
        row.style.cssText = 'margin-top:8px;display:flex;gap:8px';
        const done = v => { box.remove(); resolve(v); };
        const ok = document.createElement('button');
        ok.textContent = 'بحث';
        ok.style.cssText = 'padding:6px 16px;border:0;border-radius:6px;background:#1ea952;color:#fff;cursor:pointer';
        ok.onclick = () => done(inp.value.trim());
        const no = document.createElement('button');
        no.textContent = 'إلغاء';
        no.style.cssText = 'padding:6px 14px;border:0;border-radius:6px;background:#eee;cursor:pointer';
        no.onclick = () => done(null);
        inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(inp.value.trim()); });
        row.appendChild(ok); row.appendChild(no);
        box.appendChild(h); box.appendChild(inp); box.appendChild(row);
        document.body.appendChild(box);
        inp.focus(); inp.select();
      });
    }

    // صيغ البحث: الاسم كاملاً، ثم أجزاؤه، ثم الكلمات العربية فقط، ثم اللاتينية فقط
    function buildQueries(client) {
      const out = [client];
      const add = s => { s = (s || '').trim(); if (s.length >= 3 && !out.includes(s)) out.push(s); };
      client.split(/[\/|\\\-–,]+/).forEach(add);
      add((client.match(/[\u0600-\u06FF]+/g) || []).join(' '));
      add((client.match(/[A-Za-z0-9]+/g) || []).join(' '));
      return out.slice(0, 5);
    }

    // يجمع نتائج كل صيغ البحث: تطابق كامل وحيد → مباشرة، وإلا تُعرض كل الكروبات (الأقرب أولاً)
    async function resolveGroup(job) {
      const sb = await getSearchBox();
      const toks = tokens(job.client);
      const found = new Map();
      const collect = async q => {
        (await searchAndSettle(sb, q)).filter(x => x.section === 'chat')
          .forEach(x => { if (!found.has(keyOf(x.title))) found.set(keyOf(x.title), x); });
      };
      const exact = () => [...found.values()].filter(x => coverage(x.title, toks) === 1);
      for (const q of buildQueries(job.client)) {
        await collect(q);
        if (exact().length) break;
      }
      // لم نجد شيئًا: نسأل المستخدم عن كلمة بحث أخرى
      if (!found.size) {
        const term = await askQuery(job.client);
        if (!term) throw new Error('لم يُحدَّد كروب');
        await collect(term);
        if (!found.size) throw new Error('لا توجد نتائج للبحث عن "' + term + '"');
      }
      const full = exact();
      if (full.length === 1) return full[0];
      const list = [...found.values()].sort((a, b) => coverage(b.title, toks) - coverage(a.title, toks));
      const picked = await choose(list, job.client);
      if (!picked) throw new Error('لم يُحدَّد كروب');
      return picked;
    }

    async function run(job) {
      toast('جاري تجهيز: ' + (job.group && !/البحث|search/i.test(job.group) ? job.group : job.client));
      let group;
      const mapKey = job.key || job.client.toLowerCase();
      // اسم محفوظ بالخطأ من نص "جار البحث": يُمسح ويُعاد الاختيار
      const saved = job.group && !STATUS_TEXT.test(job.group) ? job.group : '';
      if (job.group && !saved) {
        const m = GM_getValue(MAP_KEY, {});
        delete m[mapKey];
        GM_setValue(MAP_KEY, m);
      }
      if (saved) {
        group = saved;
        await openChat(group);
      } else {
        const pick = await resolveGroup(job);
        group = pick.title;
        // النتيجة المختارة قد تكون من بحث سابق ولم تعد ظاهرة: نبحث عنها باسمها
        if (pick.row && pick.row.isConnected) await openItem(pick, group);
        else await openChat(group);
        const m = GM_getValue(MAP_KEY, {});
        m[mapKey] = group;   // يُحفظ فقط بعد التأكد من فتح الكروب
        GM_setValue(MAP_KEY, m);
      }
      const c = await waitFor(composer, 10000);
      if (!c) throw new Error('لم أجد خانة الكتابة');

      if (job.img) {
        pasteInto(c, { file: dataUrlToFile(job.img, 'status-' + Date.now() + '.png') });
        const cap = await waitFor(() =>
          [...document.querySelectorAll('div[contenteditable="true"]')]
            .find(e => !e.closest('#side') && !e.closest('footer') && e.offsetParent), 10000);
        if (!cap) throw new Error('لم تظهر نافذة الصورة');
        pasteInto(cap, { text: job.text });
        await sleep(200);
        if (!cap.textContent.trim()) { cap.focus(); document.execCommand('insertText', false, job.text); }
        cap.focus();
      } else {
        pasteInto(c, { text: job.text });
        await sleep(200);
        if (!c.textContent.trim()) { c.focus(); document.execCommand('insertText', false, job.text); }
        c.focus();
      }
      toast('✅ ' + job.bgh + ' جاهز. اضغط Enter للإرسال');
    }


    async function handle(job) {
      if (!job || busy || job.id === lastId) return;
      if (Date.now() - job.ts > 90000) return;
      busy = true; lastId = job.id;
      try { await run(job); GM_deleteValue(KEY); }
      catch (e) { toast('تعذر: ' + e.message, false, 10000); }
      finally { busy = false; }
    }

    GM_addValueChangeListener(KEY, (n, o, v, remote) => { if (remote) handle(v); });
    handle(GM_getValue(KEY, null));
  }
})();
