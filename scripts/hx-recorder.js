// @description مسجّل مؤقت لطلبات النظام (POST/PUT/PATCH/DELETE): Alt+Shift+R ينسخ آخر الطلبات لإرسالها للمطوّر
// @match https://admin.hi-express.co/*
// @run-at document-idle
// @disabled
(function () {
  'use strict';
  if (window.__hxRecorder) return;
  window.__hxRecorder = true;

  const LOG = [], MAX = 12;
  const ser = b => {
    try {
      if (b == null) return null;
      if (typeof b === 'string') return b.slice(0, 2000);
      if (typeof FormData !== 'undefined' && b instanceof FormData) {
        const o = {}; b.forEach((v, k) => { o[k] = typeof v === 'string' ? v.slice(0, 500) : '[ملف: ' + (v.name || '') + ']'; }); return o;
      }
      if (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) return b.toString();
      return '[' + Object.prototype.toString.call(b) + ']';
    } catch (e) { return '[?]'; }
  };
  const push = r => { LOG.push(r); if (LOG.length > MAX) LOG.shift(); badge(); };
  const watch = r => /api\.hi-express\.co/.test(r.url) && r.method !== 'GET' && r.method !== 'HEAD';

  const XP = XMLHttpRequest.prototype, _open = XP.open, _send = XP.send, _set = XP.setRequestHeader;
  XP.open = function (m, u) { this.__hxr = { method: String(m).toUpperCase(), url: String(u), headers: {} }; return _open.apply(this, arguments); };
  XP.setRequestHeader = function (k, v) {
    if (this.__hxr && !/^authorization$/i.test(k)) this.__hxr.headers[k] = String(v).slice(0, 80);
    return _set.apply(this, arguments);
  };
  XP.send = function (b) {
    const r = this.__hxr;
    if (r && watch(r)) {
      r.body = ser(b);
      this.addEventListener('loadend', () => {
        r.status = this.status;
        try { r.response = String(this.responseText || '').slice(0, 300); } catch (e) {}
        push(r);
      });
    }
    return _send.apply(this, arguments);
  };

  const _fetch = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    const r = { method, url, headers: {}, body: ser(init && init.body) };
    const p = _fetch.apply(this, arguments);
    if (watch(r)) p.then(res => { r.status = res.status; res.clone().text().then(t => { r.response = t.slice(0, 300); push(r); }).catch(() => push(r)); }).catch(() => {});
    return p;
  };

  function copy() {
    const text = JSON.stringify(LOG, null, 1);
    GM_setClipboard(text);
    const t = document.createElement('div');
    t.textContent = LOG.length ? ('📋 نُسخ سجل ' + LOG.length + ' طلب — الصقه في المحادثة') : 'لا توجد طلبات مسجّلة بعد. نفّذ الإجراء يدوياً ثم أعد المحاولة';
    t.style.cssText = 'position:fixed;bottom:60px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 20px;border-radius:8px;color:#fff;font:14px sans-serif;background:' + (LOG.length ? '#1971c2' : '#d9534f');
    document.body.appendChild(t); setTimeout(() => t.remove(), 3500);
  }
  document.addEventListener('keydown', e => { if (e.altKey && e.shiftKey && e.code === 'KeyR') { e.preventDefault(); copy(); } }, true);

  const b = document.createElement('button');
  b.type = 'button';
  b.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:2147483640;width:30px;height:30px;border-radius:50%;border:0;background:#868e96;color:#fff;cursor:pointer;opacity:.55;font-size:13px';
  b.title = 'نسخ سجل آخر طلبات النظام للتشخيص (Alt+Shift+R)';
  b.onclick = copy;
  function badge() { b.textContent = LOG.length ? String(LOG.length) : '🎥'; }
  badge();
  if (document.body) document.body.appendChild(b);
})();
