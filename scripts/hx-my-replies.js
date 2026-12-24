// @description زر "ردودي" تحت مربع التعليق (صفحة التذكرة وصفحة الطلب): أقسام وردود قابلة للإضافة والتعديل
// @match https://admin.hi-express.co/*
// @run-at document-idle
(function () {
  'use strict';
  const KEY = 'hx_my_replies';
  const DEFAULTS = [
    { n: 'تغيير معلومات', r: ['يرجى تغيير رقم هاتف الزبون', 'يرجى تغيير عنوان التوصيل', 'يرجى تعديل مبلغ الطلب'] },
    { n: 'تبليغ بالاستعجال', r: ['يرجى الاستعجال بتوصيل الطلب', 'الزبون ينتظر الطلب اليوم، يرجى الإسراع'] },
    { n: 'إرجاع الطلب', r: ['يرجى إرجاع الطلب', 'الزبون رفض الاستلام، يرجى إرجاع الطلب'] }
  ];
  const BLUE = '#1976d2';

  const load = () => {
    const d = GM_getValue(KEY, null);
    return Array.isArray(d) ? d : JSON.parse(JSON.stringify(DEFAULTS));
  };
  const save = d => GM_setValue(KEY, d);

  function el(tag, style, text, onClick) {
    const e = document.createElement(tag);
    if (style) e.style.cssText = style;
    if (text != null) e.textContent = text;
    if (tag === 'button') e.type = 'button';
    if (onClick) e.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); onClick(e); });
    return e;
  }
  const BTN = 'cursor:pointer;border-radius:6px;padding:5px 12px;font:13px inherit;font-family:inherit;line-height:1.6;';
  const PLAIN = BTN + 'border:1px solid ' + BLUE + '66;background:transparent;color:' + BLUE + ';';
  const SOLID = BTN + 'border:1px solid ' + BLUE + ';background:' + BLUE + ';color:#fff;';
  const DANGER = BTN + 'border:1px solid #d32f2f66;background:transparent;color:#d32f2f;';
  const ROW = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';

  // ضغطتان للحذف حتى لا يحذف بالخطأ
  function delButton(label, fn) {
    let armed = false;
    return el('button', DANGER, label, b => {
      if (armed) return fn();
      armed = true; b.textContent = 'تأكيد الحذف؟';
      setTimeout(() => { armed = false; b.textContent = label; }, 3000);
    });
  }

  // كتابة النص بمربع التعليق (بدون إرسال)
  function insert(field, text) {
    if (!field.isConnected) return;
    const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const sep = field.tagName === 'TEXTAREA' ? '\n' : ' ';
    const old = field.value.replace(/\s+$/, '');
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, old ? old + sep + text : text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
  }

  function createBox(field) {
    const box = el('div', 'width:100%;flex-basis:100%;box-sizing:border-box;margin:6px 0;direction:rtl;text-align:right;font-size:13px;');
    box.setAttribute('data-hx-replies', '1');
    const st = { open: false, manage: false, cat: 0, form: null };
    // منع اختصارات الموقع (مثل Ctrl+Enter) أثناء الكتابة داخل ردودي
    ['keydown', 'keyup', 'keypress'].forEach(t => box.addEventListener(t, e => e.stopPropagation()));

    // نموذج إضافة/تعديل داخل اللوحة
    function formView() {
      const f = st.form;
      const wrap = el('div', 'margin-top:8px;');
      const inp = el(f.multi ? 'textarea' : 'input', 'width:100%;box-sizing:border-box;padding:8px;border:1px solid ' + BLUE + ';border-radius:6px;background:transparent;color:inherit;font-family:inherit;font-size:13px;direction:rtl;');
      if (f.multi) inp.rows = 3;
      inp.placeholder = f.label;
      inp.value = f.value;
      inp.addEventListener('input', () => { f.value = inp.value; });
      const row = el('div', ROW + 'margin-top:6px;');
      row.append(
        el('button', SOLID, 'حفظ', () => {
          const v = inp.value.trim();
          if (!v) return inp.focus();
          st.form = null; f.done(v); draw();
        }),
        el('button', PLAIN, 'إلغاء', () => { st.form = null; draw(); }));
      wrap.append(inp, row);
      setTimeout(() => inp.focus(), 0);
      return wrap;
    }
    const ask = (label, value, multi, done) => { st.form = { label, value, multi, done }; draw(); };

    // كل تغيير يقرأ أحدث نسخة محفوظة ثم يعدلها
    function change(fn) { const d = load(); fn(d); save(d); }
    const findCat = (d, name) => d.find(c => c.n === name);

    function draw() {
      box.textContent = '';
      box.appendChild(el('button', st.open ? SOLID : PLAIN, (st.open ? '▲ ' : '▼ ') + 'ردودي', () => {
        st.open = !st.open; st.form = null; st.manage = false; draw();
      }));
      if (!st.open) return;

      const data = load();
      if (st.cat >= data.length) st.cat = Math.max(0, data.length - 1);
      const cur = data[st.cat];
      const panel = el('div', 'margin-top:6px;padding:10px;border:1px solid ' + BLUE + '44;border-radius:8px;max-height:300px;overflow-y:auto;');

      const tabs = el('div', ROW);
      data.forEach((c, i) => tabs.appendChild(el('button', i === st.cat ? SOLID : PLAIN, c.n, () => { st.cat = i; st.form = null; draw(); })));
      tabs.appendChild(el('button', BTN + 'border:0;background:transparent;color:inherit;margin-inline-start:auto;text-decoration:underline;',
        st.manage ? 'إنهاء التعديل' : '✎ تعديل', () => { st.manage = !st.manage; st.form = null; draw(); }));
      panel.appendChild(tabs);

      if (cur) {
        const list = el('div', 'display:flex;flex-direction:column;gap:5px;margin-top:8px;');
        cur.r.forEach((text, i) => {
          const row = el('div', ROW + 'flex-wrap:nowrap;align-items:stretch;');
          row.appendChild(el('button', BTN + 'flex:1;min-width:0;text-align:right;white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid rgba(128,128,128,.3);background:rgba(128,128,128,.07);color:inherit;', text, () => insert(field, text)));
          if (st.manage) row.append(
            el('button', PLAIN, 'تعديل', () => ask('نص الرد', text, true, v => change(d => {
              const c = findCat(d, cur.n), j = c ? c.r.indexOf(text) : -1;
              if (j >= 0) c.r[j] = v;
            }))),
            delButton('حذف', () => { change(d => {
              const c = findCat(d, cur.n), j = c ? c.r.indexOf(text) : -1;
              if (j >= 0) c.r.splice(j, 1);
            }); draw(); }));
          list.appendChild(row);
        });
        if (!cur.r.length) list.appendChild(el('div', 'opacity:.7;', 'لا توجد ردود بهذا القسم، أضف أول رد.'));
        panel.appendChild(list);
      } else {
        panel.appendChild(el('div', 'opacity:.7;margin-top:8px;', 'لا توجد أقسام، أضف أول قسم.'));
      }

      if (st.form) panel.appendChild(formView());
      else {
        const actions = el('div', ROW + 'margin-top:8px;');
        if (cur) actions.appendChild(el('button', PLAIN, '+ رد جديد', () => ask('اكتب الرد الجديد', '', true, v => change(d => {
          const c = findCat(d, cur.n); if (c) c.r.push(v);
        }))));
        actions.appendChild(el('button', PLAIN, '+ قسم جديد', () => ask('اسم القسم الجديد', '', false, v => change(d => {
          if (!findCat(d, v)) d.push({ n: v, r: [] });
          st.cat = d.findIndex(c => c.n === v);
        }))));
        if (st.manage && cur) actions.append(
          el('button', PLAIN, 'تغيير اسم القسم', () => ask('اسم القسم', cur.n, false, v => change(d => {
            const c = findCat(d, cur.n); if (c && !findCat(d, v)) c.n = v;
          }))),
          delButton('حذف القسم', () => { change(d => {
            const j = d.findIndex(c => c.n === cur.n); if (j >= 0) d.splice(j, 1);
          }); draw(); }));
        panel.appendChild(actions);
      }
      box.appendChild(panel);
    }

    // تغيير من تبويب ثاني: أعد الرسم إن لم يكن هناك نص قيد الكتابة
    box._hxRefresh = () => { if (!st.form) draw(); };
    draw();
    return box;
  }

  // مكان الزر: بعد الجزء الذي يحوي مربع التعليق وقبل أزرار الإرسال
  const isRow = e => {
    const s = getComputedStyle(e);
    if (/grid/.test(s.display)) return true;
    return /flex/.test(s.display) && !/column/.test(s.flexDirection) && !/^wrap/.test(s.flexWrap);
  };
  function anchorFor(field) {
    let common = field.parentElement;
    while (common && common !== document.body &&
      ![...common.querySelectorAll('button')].some(b => /تعليق (داخلي|عام)/.test(b.textContent))) common = common.parentElement;
    if (!common || common === document.body) return null;
    let node = field;
    while (node.parentElement !== common) node = node.parentElement;
    // لا نضع الزر داخل صف أفقي حتى لا يزاحم العناصر
    while (node.parentElement !== document.body && isRow(node.parentElement)) node = node.parentElement;
    return node;
  }

  const boxes = new WeakMap();
  function inject() {
    const fields = /^\/(tickets|orders)\/\d+/.test(location.pathname)
      ? [...document.querySelectorAll('textarea, input')].filter(f =>
        /^\s*اكتب تعليقك هنا/.test(f.placeholder || '') && f.getAttribute('aria-hidden') !== 'true' && !f.closest('[data-hx-replies]'))
      : [];
    fields.forEach(f => {
      const old = boxes.get(f);
      if (old && old.isConnected) return;
      const node = anchorFor(f);
      if (!node) return;
      const box = createBox(f);
      node.after(box);
      boxes.set(f, box);
    });
    // احذف الصناديق التي اختفى مربع تعليقها
    document.querySelectorAll('[data-hx-replies]').forEach(b => {
      if (!fields.some(f => boxes.get(f) === b)) b.remove();
    });
  }

  GM_addValueChangeListener(KEY, (k, o, n, remote) => {
    if (remote) document.querySelectorAll('[data-hx-replies]').forEach(b => b._hxRefresh && b._hxRefresh());
  });

  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(inject, 200); })
    .observe(document.documentElement, { childList: true, subtree: true });
  inject();
})();
