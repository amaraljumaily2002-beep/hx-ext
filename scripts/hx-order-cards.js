// @description صفحة الطلب: معلومات الأعلى بشكل بطاقات، وتلوين التذاكر حسب الحالة (شكل فقط)
// @match https://admin.hi-express.co/*
// @run-at document-idle
(function () {
  'use strict';
  // لا ينقل ولا يحذف أي عنصر من الموقع: يضيف علامات data-hx-* ويلوّنها بـ CSS فقط
  const LABELS = { 'الزبون': 'customer', 'العميل': 'client', 'العنوان': 'address', 'قيمة الطلب': 'value', 'السائق': 'driver', 'موقع الاستلام': 'pickup' };
  const CARD_COLORS = { customer: '#1976d2', client: '#7b1fa2', address: '#00838f', value: '#2e7d32', driver: '#ef6c00', pickup: '#607d8b' };
  const STATUS = { 'جديد': 'new', 'جاري المعالجة': 'work', 'قيد المعالجة': 'work', 'قيد المراجعة': 'work', 'تم الانجاز': 'done' };
  const TICKET_COLORS = { new: ['#1971c2', '25,113,194'], work: ['#e8590c', '232,89,12'], done: ['#2b8a3e', '43,138,62'] };
  const HEADING = 'التذاكر الخاصة';
  const STATE_COLORS = { bad: ['#d32f2f', '211,47,47'], late: ['#00897b', '0,137,123'], ok: ['#2e7d32', '46,125,50'], move: ['#1565c0', '21,101,192'] };
  const STATES = [
    ['late', /تاجيل|مؤجل/],
    ['bad', /فشل|راجع|مرتجع|ارجاع|رفض|مرفوض|ملغي|الغاء/],
    ['ok', /تم (ال)?(توصيل|تسليم)|^واصل|^مسلم/],
    ['move', /^(قيد|ارسال|استلام|اضافة|جاهز|مستلم)/]
  ];
  const CODE = /^[A-Z]{2,3}\d{9,}(-[A-Z]{1,3})?$/;

  const norm = s => (s || '').replace(/ـ/g, '').replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ').trim();
  // نص العنصر نفسه فقط (بدون الأزرار المضافة داخله)
  const own = e => norm([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join(' ')).replace(/\s*[:：]$/, '');
  const ids = e => e.textContent.match(/#\s?\d{4,}/g) || [];

  // البطاقات العلوية: إطار هادئ، شريط جانبي ملون، عنوان واضح، وكتابة أكبر قليلاً
  let css = '[data-hx-card]{box-sizing:border-box;border:1px solid rgba(128,128,128,.25)!important;border-radius:12px!important;padding:10px 16px 12px 12px!important}' +
    '[data-hx-card]>*{zoom:1.1}' +
    '[data-hx-label]{display:block!important;font-weight:700!important;opacity:1!important;margin:0 0 6px!important;padding-bottom:5px!important;border-bottom:1px solid rgba(128,128,128,.2)}' +
    '[data-hx-card] p,[data-hx-card] span,[data-hx-card] a,[data-hx-card] h5,[data-hx-card] h6{line-height:1.7!important;font-weight:600}' +
    '[data-hx-muted="light"]{color:#34424f!important;opacity:1!important}' +
    '[data-hx-muted="dark"]{color:#d5dbe3!important;opacity:1!important}' +
    // أعمدة متساوية ومرتبة
    '[data-hx-strip]{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px!important;align-items:stretch!important}' +
    '[data-hx-strip]>*{width:auto!important;max-width:none!important;min-width:0;margin:0!important}' +
    // عنوان البطاقة بارتفاع ثابت حتى تتساوى الخطوط، وزر التوجيه بالطرف المقابل
    '[data-hx-label]{display:flex!important;align-items:center;justify-content:space-between;min-height:34px}';
  // آخر حالة للطلب: شارة رسمية (خلفية فاتحة وإطار ونقطة بلون الحالة) وشريط رفيع للبطاقة الرئيسية
  for (const k in STATE_COLORS) {
    const [c, rgb] = STATE_COLORS[k], t = '[data-hx-state="' + k + '"]';
    css += t + '{display:inline-flex!important;align-items:center;justify-content:center;flex-shrink:0;height:auto!important;margin-inline:8px!important;padding:4px 16px!important;border-radius:6px!important;background:' + c + '!important;border:0!important;box-shadow:none!important;color:#fff!important;font-size:14.5px!important;font-weight:700!important;line-height:1.7!important;white-space:nowrap}' +
      t + ' *{color:#fff!important;background:transparent!important;font-size:14.5px!important;font-weight:700!important;padding:0!important}' +
      '[data-hx-head="' + k + '"]{box-shadow:inset -4px 0 0 ' + c + '!important}';
  }
  for (const k in CARD_COLORS) {
    const c = CARD_COLORS[k];
    css += '[data-hx-card="' + k + '"]{box-shadow:inset -4px 0 0 ' + c + ',0 2px 8px rgba(0,0,0,.07)!important}' +
      '[data-hx-label="' + k + '"]{color:' + c + '!important}';
  }
  // بطاقة تذكرة: خلفية هادئة وشريط جانبي بلون الحالة، ومسافات متساوية
  css += '[data-hx-ticket]{box-sizing:border-box!important;width:calc(100% - 16px)!important;margin:8px!important;border-radius:12px!important;border:1px solid rgba(128,128,128,.22)!important;transition:box-shadow .15s,background-color .15s}' +
    '[data-hx-chip]{border:0!important;border-radius:20px!important;color:#fff!important;font-weight:700!important;padding-inline:8px!important}' +
    '[data-hx-chip] *{color:#fff!important}';
  for (const k in TICKET_COLORS) {
    const [c, rgb] = TICKET_COLORS[k], t = '[data-hx-ticket="' + k + '"]';
    css += t + '{background-color:rgba(' + rgb + ',.04)!important;box-shadow:inset -4px 0 0 ' + c + ',0 1px 3px rgba(0,0,0,.07)!important}' +
      t + ':hover{background-color:rgba(' + rgb + ',.09)!important}' +
      t + '[data-hx-selected]{background-color:rgba(' + rgb + ',.12)!important;border-color:' + c + '!important;box-shadow:inset -4px 0 0 ' + c + ',0 3px 10px rgba(' + rgb + ',.25)!important}' +
      '[data-hx-chip="' + k + '"]{background:' + c + '!important}';
  }
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // يضبط العلامة على العناصر المطلوبة ويزيلها من غيرها
  function mark(attr, wanted) {
    document.querySelectorAll('[' + attr + ']').forEach(e => { if (!wanted.has(e)) e.removeAttribute(attr); });
    wanted.forEach((v, e) => { if (e.getAttribute(attr) !== v) e.setAttribute(attr, v); });
  }

  const rgbOf = c => (c.match(/[\d.]+/g) || []).map(Number);
  // النص الرمادي الباهت داخل البطاقات يصبح أغمق (أو أفتح بالوضع الليلي)
  function muteds(cards, out) {
    const bg = rgbOf(getComputedStyle(document.body).backgroundColor);
    const night = bg.length >= 3 && bg[3] !== 0 && (bg[0] + bg[1] + bg[2]) / 3 < 100;
    cards.forEach((k, card) => card.querySelectorAll('p, span, h5, h6, div').forEach(e => {
      if (e.closest('button, a, [data-hx-label]') || !own(e)) return;
      if (e.hasAttribute('data-hx-muted')) return out.set(e, e.getAttribute('data-hx-muted'));
      const [r, g, b] = rgbOf(getComputedStyle(e).color);
      const gray = b !== undefined && Math.max(r, g, b) - Math.min(r, g, b) < 60 && (r + g + b) / 3 > 90 && (r + g + b) / 3 < 200;
      if (gray) out.set(e, night ? 'dark' : 'light');
    }));
  }

  // شارة الحالة بجانب رقم الطلب في أعلى الصفحة
  function orderState(every, states, heads) {
    const codes = every.filter(e => !e.closest('table, nav') && CODE.test(own(e)));
    if (!codes.length) return;
    const size = e => parseFloat(getComputedStyle(e).fontSize) || 0;
    const title = codes.sort((a, b) => size(b) - size(a))[0];
    let box = title.parentElement;
    for (let i = 0; box && box !== document.body && i < 4; i++, box = box.parentElement) {
      for (const e of box.querySelectorAll('span, div, p')) {
        const text = own(e);
        if (!text || text.length > 40 || text.includes('محاولات') || e.closest('button, a, [role="button"]')) continue;
        const state = STATES.find(x => x[1].test(text));
        if (!state) continue;
        let chip = e.closest('.MuiChip-root') || e;
        while (chip.parentElement !== box && norm(chip.parentElement.textContent) === norm(e.textContent)) chip = chip.parentElement;
        states.set(chip, state[0]);
        let head = chip.parentElement;
        while (head && head !== document.body && !head.textContent.includes('تغيير الحالة')) head = head.parentElement;
        if (head && head !== document.body && !head.textContent.includes(HEADING) && !head.textContent.includes('تفاصيل الطلب')) heads.set(head, state[0]);
        return;
      }
    }
  }

  function inject() {
    const cards = new Map(), strips = new Map(), tickets = new Map(), selected = new Map(), chips = new Map(), labels = new Map(), muted = new Map(), states = new Map(), heads = new Map();
    if (/^\/orders\/\d+/.test(location.pathname)) {
      // قائمة التذاكر عناصرها قابلة للضغط (button/nav) لذلك نستثنيها من البطاقات فقط
      const every = [...document.body.querySelectorAll('*')].filter(e => !e.closest('[role="dialog"]'));
      const all = every.filter(e => !e.closest('table, nav, button'));

      orderState(every, states, heads);

      // ===== بطاقات الأعلى =====
      const found = {};
      all.forEach(e => { const k = LABELS[own(e)]; if (k && !found[k]) found[k] = e; });
      const keys = Object.keys(found);
      if (keys.length >= 3) {
        let strip = found[keys[0]].parentElement;
        while (strip && !keys.every(k => strip.contains(found[k]))) strip = strip.parentElement;
        if (strip && strip !== document.body && !strip.textContent.includes(HEADING)) {
          const cols = keys.map(k => { let n = found[k]; while (n.parentElement !== strip) n = n.parentElement; return [n, k]; });
          // كل معلومة يجب أن تكون بعمود مستقل
          if (new Set(cols.map(c => c[0])).size === cols.length) {
            cols.forEach(([n, k]) => { cards.set(n, k); labels.set(found[k], k); });
            muteds(cards, muted);
            strips.set(strip, /MuiGrid/.test(strip.className) ? 'grid' : 'gap');
          }
        }
      }

      // ===== قائمة التذاكر =====
      let panel = every.find(e => own(e).startsWith(HEADING));
      while (panel && panel !== document.body && !ids(panel).length) panel = panel.parentElement;
      if (panel && panel !== document.body && !panel.querySelector('textarea')) {
        every.forEach(e => {
          const status = panel.contains(e) && STATUS[own(e)];
          if (!status) return;
          let n = e;
          while (n.parentElement !== panel && !(ids(n).length && n.textContent.includes('منذ')) && ids(n.parentElement).length <= 1 && !n.parentElement.textContent.includes(HEADING)) n = n.parentElement;
          if (ids(n).length !== 1) return;
          tickets.set(n, status);
          let chip = e;   // الإطار الخارجي لشارة الحالة
          while (chip.parentElement !== n && norm(chip.parentElement.textContent) === norm(e.textContent)) chip = chip.parentElement;
          chips.set(chip, status);
        });
        // التذكرة المفتوحة = التي يظهر رقمها خارج القائمة
        const open = new Set(every.filter(e => !panel.contains(e) && /#\s?\d{4,}/.test(own(e))).flatMap(e => own(e).match(/#\s?\d{4,}/g)).map(s => s.replace(/\s/, '')));
        tickets.forEach((v, n) => { if (open.has(ids(n)[0].replace(/\s/, ''))) selected.set(n, '1'); });
      }
    }
    mark('data-hx-card', cards);
    mark('data-hx-strip', strips);
    mark('data-hx-ticket', tickets);
    mark('data-hx-selected', selected);
    mark('data-hx-chip', chips);
    mark('data-hx-label', labels);
    mark('data-hx-muted', muted);
    mark('data-hx-state', states);
    mark('data-hx-head', heads);
  }

  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; inject(); }, 40);
  })
    .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  inject();
})();
