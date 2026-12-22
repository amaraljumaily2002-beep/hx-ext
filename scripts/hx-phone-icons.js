// @description أيقونتا واتساب واتصال بجانب رقم الزبون (واتساب عبر دردشة جديدة)
// @match https://admin.hi-express.co/*
// @match https://web.whatsapp.com/*
// @run-at document-idle
/* HX_OK */
(function () {
  'use strict';
  console.log('[HX-PH] build 3');

  const JOB = 'hx_ph_job', ACK = 'hx_ph_ack';

  // =====================================================================
  // جهة واتساب ويب: تستقبل رقمًا وتبحث عنه وتفتح محادثته (بدون إعادة تحميل)
  // =====================================================================
  if (location.host === 'web.whatsapp.com') {
    let lastId = null;
    const visible = el => !!(el && el.getClientRects().length);
    const norm = s => (s || '').replace(/\s+/g, ' ').trim();
    const dig = s => (s || '').replace(/\D/g, '');

    function toast(msg, ok = true, ms = 5000) {
      if (!document.body) return;
      const t = document.createElement('div');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;top:80px;left:50%;transform:translateX(-50%);z-index:999999;' +
        'padding:10px 20px;border-radius:8px;color:#fff;font:14px sans-serif;max-width:90%;text-align:center;white-space:pre-line;' +
        'background:' + (ok ? '#1ea952' : '#d9534f');
      document.body.appendChild(t);
      setTimeout(() => t.remove(), ms);
    }

    // انتظار شرط عبر MutationObserver: لا يتأثر بتباطؤ المؤقتات في التبويبات الخلفية
    function until(fn, ms) {
      return new Promise(resolve => {
        const first = fn();
        if (first) return resolve(first);
        let mo, iv, to;
        const done = v => { mo.disconnect(); clearInterval(iv); clearTimeout(to); resolve(v); };
        mo = new MutationObserver(() => { const r = fn(); if (r) done(r); });
        iv = setInterval(() => { const r = fn(); if (r) done(r); }, 250);
        to = setTimeout(() => done(null), ms);
        mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
      });
    }

    function searchBox() {
      const sels = [
        '#side input[role="textbox"]', '#side input', '#side [contenteditable="true"]',
        'input[aria-label*="البحث"]', 'input[aria-label*="بحث"]', 'input[aria-label*="Search"]',
        'input[placeholder*="البحث"]', 'input[placeholder*="Search"]',
        '[contenteditable="true"][data-tab="3"]'
      ];
      for (const s of sels) {
        const el = [...document.querySelectorAll(s)].find(e => visible(e) && !e.closest('footer') && !e.closest('#main'));
        if (el) return el;
      }
      return null;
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

    const ROW_SEL = '[role="listitem"], [role="row"], [role="gridcell"], [data-testid="cell-frame-container"]';
    const JUNK = new Set(['الكل', 'غير مقروء', 'المفضلة', 'المجموعات', 'all', 'unread', 'favorites', 'groups']);

    // عناصر نتائج البحث (لها صف قابل للنقر)
    function resultItems() {
      const root = document.querySelector('#side') || document.body;
      const out = [], seen = new Set();
      root.querySelectorAll('span[title], span[dir="auto"]').forEach(sp => {
        if (!visible(sp) || sp.closest('#main') || sp.closest('footer')) return;
        let el = sp;
        while (el.parentElement && el.parentElement.tagName === 'SPAN') el = el.parentElement;
        const t = norm(el.getAttribute('title') || el.textContent);
        const row = el.closest(ROW_SEL);
        if (!t || t.length > 120 || !row || seen.has(t) || JUNK.has(t.toLowerCase())) return;
        seen.add(t);
        out.push({ title: t, el, row });
      });
      return out;
    }

    // ===== مسار "دردشة جديدة": يُكتب الرقم في نافذة دردشة جديدة (لا في بحث المحادثات) =====
    const NEWCHAT = ['دردشة جديدة', 'محادثة جديدة', 'new chat'];
    const SECTION_TXT = new Set(['ليس ضمن جهات اتصالك', 'جهات الاتصال على واتساب', 'جهات الاتصال', 'not in your contacts', 'contacts on whatsapp', 'contacts',
      'مجموعة جديدة', 'جهة اتصال جديدة', 'مجتمع جديد', 'new group', 'new contact', 'new community']);
    const CLICKABLE = ROW_SEL + ', [role="button"], [tabindex]';

    function newChatButton() {
      const sels = [
        '[aria-label*="دردشة جديدة"]', '[aria-label*="محادثة جديدة"]', '[aria-label*="New chat"]',
        '[title*="دردشة جديدة"]', '[title*="New chat"]',
        '[data-icon="new-chat-outline"]', '[data-icon="new-chat"]', '[data-icon="chat-new"]'
      ];
      for (const sel of sels) {
        let list = [];
        try { list = [...document.querySelectorAll(sel)]; } catch (e) {}
        const el = list.find(e => visible(e) && !e.closest('#main') && !e.closest('footer'));
        if (el) return el.closest('button, [role="button"]') || el;
      }
      return null;
    }

    // نافذة "دردشة جديدة": نجد عنوانها ثم أقرب حاوية فيها خانة كتابة
    function newChatPanel() {
      const heads = [...document.querySelectorAll('div, span, h1, h2, header')].filter(e =>
        e.children.length === 0 && visible(e) && !e.closest('#main') && NEWCHAT.includes(norm(e.textContent).toLowerCase()));
      for (const h of heads) {
        let p = h;
        for (let i = 0; i < 8 && p.parentElement; i++) {
          p = p.parentElement;
          const inputs = [...p.querySelectorAll('input, [contenteditable="true"]')].filter(e => visible(e) && !e.closest('footer'));
          if (inputs.length) return { root: p, input: inputs[inputs.length - 1], head: h };
        }
      }
      return null;
    }

    const leaves = root => [...root.querySelectorAll('span, div')].filter(e => e.children.length === 0 && visible(e));
    const rowOf = el => el.closest(CLICKABLE) || el;

    // نتيجة تحمل الرقم نفسه (مثل: ‎+964 750 464 7485 تحت "ليس ضمن جهات اتصالك")
    function numberHit(panel, last9) {
      const el = leaves(panel.root).find(e => !e.closest('[contenteditable]') && dig(e.textContent).includes(last9));
      return el ? rowOf(el) : null;
    }

    // الرقم محفوظ باسم: إن كانت هناك نتيجة وحيدة فنفتحها
    function singleResult(panel) {
      const cands = leaves(panel.root).filter(e => {
        if (e === panel.head || e.closest('[contenteditable]') || e.closest('button')) return false;
        const t = norm(e.textContent);
        return t && t.length <= 80 && !SECTION_TXT.has(t.toLowerCase()) && !NEWCHAT.includes(t.toLowerCase()) &&
          !/لا توجد|لم يتم|no results|not found/i.test(t);
      });
      return cands.length === 1 ? rowOf(cands[0]) : null;
    }

    // ينتظر نتيجة تحمل الرقم، أو نتيجة وحيدة مستقرة (رقم محفوظ باسم) بعد ثانية وربع
    async function waitResult(getPanel, last9, ms) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        await new Promise(r => setTimeout(r, 120));
        const p = getPanel();
        const h = numberHit(p, last9);
        if (h) return h;
        if (Date.now() - t0 >= 1200) { const one = singleResult(p); if (one) return one; }
      }
      return null;
    }

    async function openNumber(phone) {
      const last9 = phone.slice(-9);

      let panel = newChatPanel();
      if (!panel) {
        const btn = newChatButton();
        if (btn) click(btn);
        else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', ctrlKey: true, altKey: true, bubbles: true }));
        panel = await until(newChatPanel, 5000);
      }
      if (!panel) return toast('لم أفتح نافذة "دردشة جديدة". افتحها يدويًا ثم أعد المحاولة', false);

      for (const q of [phone.slice(3), '+' + phone]) {       // بدون رمز الدولة، ثم دولي
        setSearch((newChatPanel() || panel).input, q);
        const hit = await waitResult(() => newChatPanel() || panel, last9, q === phone.slice(3) ? 3500 : 2500);
        if (hit) { click(hit); return toast('✅ فُتحت: ' + (norm(hit.textContent).slice(0, 40) || 'المحادثة')); }
      }

      toast('أُدخل الرقم في دردشة جديدة، اضغط على النتيجة', false);
    }

    function handle(job) {
      if (!job || !job.phone || job.id === lastId) return;
      if (Date.now() - job.ts > 15000) return;
      lastId = job.id;
      GM_deleteValue(JOB);
      GM_setValue(ACK, job.id);                 // نخبر لوحة hi-express أننا استلمنا فورًا
      openNumber(job.phone).catch(e => { console.log('[HX-PH]', e); toast('تعذر: ' + e.message, false); });
    }

    GM_addValueChangeListener(JOB, (n, o, v, remote) => { if (remote) handle(v); });
    handle(GM_getValue(JOB, null));
    return;
  }

  // =====================================================================
  // جهة لوحة hi-express: أيقونتان ثابتتان بجانب رقم الزبون
  // =====================================================================
  // 'sip:' أو 'tel:'  (يجب أن يكون MicroSIP هو البرنامج الافتراضي لهذا النوع من الروابط)
  const CALL_SCHEME = 'sip:';

  const toEn = s => (s || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

  function toast(msg, ok = true, ms = 3000) {
    if (!document.body) return;
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:30px;left:50%;transform:translateX(-50%);z-index:999999;' +
      'padding:10px 20px;border-radius:8px;color:#fff;font:14px sans-serif;max-width:90%;text-align:center;white-space:pre-line;' +
      'background:' + (ok ? '#25a37b' : '#d9534f');
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }
  setTimeout(() => toast('HX-PH build 3 ✓', true, 2000), 1500);

  // رقم هاتف عراقي فقط: 0xxxxxxxxx أو +964... أو 00964...
  // (لا نقبل 964 بدون + حتى لا نخلط بينه وبين أرقام الطلبات)
  const PHONE_RE = /^(?:0\d{9,10}|(?:\+|00)964\d{9,10})$/;
  const normPhone = el => toEn(el.textContent).replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');

  function intl(p) {                       // 9647xxxxxxxxx
    let d = p.replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('964')) return d;
    if (d.startsWith('0')) return '964' + d.slice(1);
    return d;
  }
  const local = p => '0' + intl(p).slice(3);   // 07xxxxxxxxx

  function openWhatsApp(p) {
    const phone = intl(p);
    const id = Date.now() + '';
    let acked = false, timer = null, lid = null;

    lid = GM_addValueChangeListener(ACK, (n, o, v) => {
      if (v !== id || acked) return;
      acked = true;
      clearTimeout(timer);
      GM_removeValueChangeListener(lid);
      if (window.HX_focusWhatsApp) HX_focusWhatsApp(false);
      toast('أُرسل الرقم إلى تبويب واتساب');
    });
    GM_setValue(JOB, { id, phone, ts: Date.now() });

    // إن لم يردّ أي تبويب واتساب مفتوح: نسأل قبل فتح تبويب جديد (حتى لا يتعارض مع التبويب القديم)
    timer = setTimeout(() => {
      if (acked) return;
      GM_removeValueChangeListener(lid);
      GM_deleteValue(JOB);
      toast('لا يوجد تبويب واتساب مفعّل.\nحدّث (F5) تبويب واتساب المفتوح ثم أعد المحاولة', false, 5000);
      if (confirm('لا يوجد تبويب واتساب مفعّل.\nهل تريد فتح واتساب ويب في تبويب جديد؟\n(إن كان واتساب مفتوحًا في تبويب آخر فاختر إلغاء وحدّثه بـ F5)')) {
        GM_openInTab('https://web.whatsapp.com/send?phone=' + phone, { active: true });
      }
    }, 1000);
  }

  function callNumber(p) {
    const a = document.createElement('a');
    a.href = CALL_SCHEME + local(p);
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('جاري الاتصال: ' + local(p));
  }

  function mkIcon(emoji, bg, title, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = emoji;
    b.title = title;
    b.style.cssText = 'width:22px;height:22px;border-radius:50%;border:0;cursor:pointer;font-size:12px;' +
      'line-height:22px;padding:0;color:#fff;background:' + bg;
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onClick(); });
    return b;
  }

  function makeIcons(phoneEl) {
    const w = document.createElement('span');
    w.setAttribute('data-hx-ph', '1');
    w.style.cssText = 'display:inline-flex;gap:5px;margin:0 8px;vertical-align:middle;';
    w.appendChild(mkIcon('💬', '#25D366', 'واتساب', () => openWhatsApp(normPhone(phoneEl))));
    w.appendChild(mkIcon('📞', '#1c7ed6', 'اتصال (MicroSIP)', () => callNumber(normPhone(phoneEl))));
    return w;
  }

  function leafPhones(dlg) {
    return [...dlg.querySelectorAll('a, span, p, div, td')].filter(el =>
      el.children.length === 0 && !el.closest('[data-hx-ph]') &&
      el.textContent.length <= 24 && PHONE_RE.test(normPhone(el)));
  }

  function inject() {
    if (!document.body) return;
    document.querySelectorAll('[role="dialog"]').forEach(dlg => {
      if (!dlg.textContent.includes('مراجعة الحالة')) return;
      const phones = leafPhones(dlg);
      // نزيل الأيقونات التي لم يعد رقمها موجودًا (عند التنقل بين الطلبات)
      dlg.querySelectorAll('[data-hx-ph]').forEach(w => {
        const prev = w.previousElementSibling;
        if (!prev || !phones.includes(prev)) w.remove();
      });
      phones.forEach(el => {
        const nx = el.nextElementSibling;
        if (nx && nx.hasAttribute('data-hx-ph')) return;
        el.insertAdjacentElement('afterend', makeIcons(el));
      });
    });
  }

  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(inject, 150); })
    .observe(document.documentElement, { childList: true, subtree: true });
})();
