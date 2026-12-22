/* طبقة التوافق: تحاكي دوال Tampermonkey (GM_*) فوق الإضافة، وتعمل في العالمين MAIN و ISOLATED */
(function () {
  'use strict';
  const W = window;
  if (W.__hxShimLoaded) return;
  W.__hxShimLoaded = true;

  const P = Math.random().toString(36).slice(2, 8);
  let seq = 0, lid = 0;
  const cache = Object.create(null);
  const touched = new Set();
  const listeners = new Map();
  const pending = new Map();

  const clone = v => {
    if (v === undefined || v === null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  };
  const send = o => {
    try { document.dispatchEvent(new CustomEvent('hx:req', { detail: JSON.stringify(o) })); }
    catch (e) { console.error('[HX] send', e); }
  };

  // ===== التخزين =====
  W.GM_getValue = (k, d) => (k in cache ? clone(cache[k]) : d);
  W.GM_setValue = (k, v) => {
    cache[k] = clone(v); touched.add(k);
    send({ op: 'set', key: k, value: v === undefined ? null : v });
  };
  W.GM_deleteValue = k => { delete cache[k]; touched.add(k); send({ op: 'del', key: k }); };
  W.GM_listValues = () => Object.keys(cache);
  W.GM_addValueChangeListener = (key, fn) => { const id = ++lid; listeners.set(id, { key, fn }); return id; };
  W.GM_removeValueChangeListener = id => { listeners.delete(id); };

  // ===== الطلبات عبر الخلفية (بدون قيود CORS) =====
  W.GM_xmlhttpRequest = function (d) {
    const id = P + (++seq);
    pending.set(id, d);
    let data = d.data;
    if (typeof FormData !== 'undefined' && data instanceof FormData) {
      const arr = [];
      data.forEach((v, k) => {
        if (typeof v === 'string') arr.push([k, v]);
        else console.warn('[HX] FormData: تم تجاهل ملف في GM_xmlhttpRequest (' + k + ')');
      });
      data = { __fd: arr };
    } else if (typeof URLSearchParams !== 'undefined' && data instanceof URLSearchParams) {
      data = data.toString();
    }
    send({
      op: 'xhr', id,
      req: {
        url: String(d.url), method: d.method || 'GET', headers: d.headers || {}, data,
        timeout: d.timeout || 0, withCredentials: !!d.withCredentials, responseType: d.responseType || ''
      }
    });
    return { abort() { pending.delete(id); } };
  };

  function finishXhr(m) {
    const d = pending.get(m.id);
    if (!d) return;
    pending.delete(m.id);
    const r = m.res || { error: 'network' };
    try {
      if (r.error) {
        const cb = r.error === 'timeout' ? (d.ontimeout || d.onerror) : d.onerror;
        if (cb) cb({ error: r.error, status: 0, readyState: 4, responseText: '' });
        return;
      }
      const resp = {
        status: r.status, statusText: r.statusText, finalUrl: r.finalUrl, readyState: 4,
        responseHeaders: r.headers || '', responseText: '', response: null
      };
      if (r.b64 != null) {
        const bin = atob(r.b64), arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resp.response = d.responseType === 'arraybuffer' ? arr.buffer : new Blob([arr], { type: r.contentType || '' });
      } else {
        resp.responseText = r.text || '';
        if (d.responseType === 'json') { try { resp.response = JSON.parse(resp.responseText); } catch (e) {} }
        else resp.response = resp.responseText;
      }
      if (d.onload) d.onload(resp);
      if (d.onloadend) d.onloadend(resp);
    } catch (e) { console.error('[HX] xhr callback', e); }
  }

  // ===== أخرى =====
  W.GM_openInTab = (url, opts) => {
    if (typeof opts === 'boolean') opts = { active: !opts };
    send({ op: 'tab', url: String(url), opts: opts || {} });
    return { close() {} };
  };
  W.GM_setClipboard = text => {
    const t = String(text);
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = t; ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(ta); ta.focus(); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).catch(fallback);
    else fallback();
  };
  W.GM_registerMenuCommand = () => 0;
  W.unsafeWindow = W;
  // الانتقال إلى تبويب واتساب (create: يفتحه إن لم يكن مفتوحاً)
  W.HX_focusWhatsApp = create => send({ op: 'wa', create: !!create });
  W.HX = { on: () => true };

  // ===== الاستقبال من الجسر =====
  document.addEventListener('hx:res', ev => {
    let m;
    try { m = JSON.parse(ev.detail); } catch (e) { return; }
    if (m.op === 'init') {
      for (const k in m.data) if (!touched.has(k)) cache[k] = m.data[k];
    } else if (m.op === 'chg') {
      if (m.has) cache[m.key] = m.new; else delete cache[m.key];
      listeners.forEach(l => {
        if (l.key !== m.key) return;
        try { l.fn(m.key, m.old, m.new, m.remote); } catch (e) { console.error('[HX] listener', e); }
      });
    } else if (m.op === 'xhr') {
      finishXhr(m);
    } else if (m.op === 'dead') {
      if (document.getElementById('hx-dead-banner') || !document.body) return;
      const b = document.createElement('div');
      b.id = 'hx-dead-banner';
      b.textContent = '🔄 تم تحديث إضافة HX — حدّث الصفحة (F5) لتعمل الأدوات';
      b.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483647;' +
        'background:#e8590c;color:#fff;padding:8px 18px;border-radius:0 0 8px 8px;font:14px sans-serif;cursor:pointer;direction:rtl';
      b.onclick = () => location.reload();
      document.body.appendChild(b);
    }
  });

  // ===== كشف أخطاء الوحدات: شريط أحمر في الصفحة + رسالة في الـ Console =====
  const errLines = [];
  function showErrors() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', showErrors, { once: true }); return; }
    let b = document.getElementById('hx-err-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = 'hx-err-banner';
      b.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:2147483647;max-width:520px;background:#c92a2a;color:#fff;' +
        'padding:8px 12px;border-radius:8px;font:12px sans-serif;direction:ltr;text-align:left;white-space:pre-wrap;cursor:pointer;opacity:.95';
      b.title = 'اضغط للإخفاء';
      b.onclick = () => b.remove();
      document.body.appendChild(b);
    }
    b.textContent = '⚠️ HX errors (click to hide)\n' + errLines.slice(-5).join('\n');
  }
  function reportErr(where, msg) {
    const line = where + ' — ' + msg;
    if (errLines.indexOf(line) !== -1) return;
    errLines.push(line);
    console.error('[HX] ' + line);
    showErrors();
  }
  const extFile = f => (f || '').indexOf('chrome-extension://') === 0 ? f.split('/').slice(-2).join('/') : '';
  if (typeof W.addEventListener === 'function') {
    W.addEventListener('error', ev => {
      const f = extFile(ev.filename);
      if (f) reportErr(f + ':' + ev.lineno, ev.message);
    });
    W.addEventListener('unhandledrejection', ev => {
      const st = String((ev.reason && ev.reason.stack) || '');
      const m = st.match(/chrome-extension:\/\/[^\s)]+\/(?:scripts|core)\/[^\s):]+(?::\d+)?/);
      if (m) reportErr(m[0].split('/').slice(-2).join('/'), String((ev.reason && ev.reason.message) || ev.reason));
    });
  }

  send({ op: 'hello' });
  let iso = false;
  try { iso = !!(chrome && chrome.runtime && chrome.runtime.id); } catch (e) {}
  console.log('[HX] طبقة التوافق جاهزة (' + (iso ? 'ISOLATED' : 'MAIN') + ')');
})();
