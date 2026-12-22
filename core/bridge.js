/* الجسر: يعمل في العالم المعزول (له وصول لـ chrome.*) ويخدم طبقة التوافق عبر أحداث DOM */
(function () {
  'use strict';
  if (window.__hxBridgeLoaded) return;
  window.__hxBridgeLoaded = true;

  const ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const PFX = 'v:';
  const emit = o => document.dispatchEvent(new CustomEvent('hx:res', { detail: JSON.stringify(o) }));

  const snapshot = chrome.storage.local.get(null).then(all => {
    const out = {};
    for (const k in all) if (k.startsWith(PFX) && all[k]) out[k.slice(PFX.length)] = all[k].v;
    return out;
  }).catch(() => ({}));

  document.addEventListener('hx:req', async ev => {
    let m;
    try { m = JSON.parse(ev.detail); } catch (e) { return; }
    try {
      switch (m.op) {
        case 'hello':
          emit({ op: 'init', data: await snapshot });
          break;
        case 'set':
          await chrome.storage.local.set({ [PFX + m.key]: { v: m.value, t: ID } });
          break;
        case 'del':
          await chrome.storage.local.remove(PFX + m.key);
          break;
        case 'xhr':
          try {
            const res = await chrome.runtime.sendMessage({ type: 'xhr', req: m.req });
            emit({ op: 'xhr', id: m.id, res: res || { error: 'network' } });
          } catch (e) { emit({ op: 'xhr', id: m.id, res: { error: 'network' } }); }
          break;
        case 'wa':
          chrome.runtime.sendMessage({ type: 'wa', create: !!m.create }).catch(() => {});
          break;
        case 'tab':
          chrome.runtime.sendMessage({ type: 'tab', url: m.url, opts: m.opts || {} }).catch(() => {});
          break;
      }
    } catch (e) { console.warn('[HX bridge]', m && m.op, e && e.message); }
  });

  // تغييرات التخزين (من هذا التبويب أو غيره) تُرسل لطبقة التوافق
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const k in changes) {
      if (!k.startsWith(PFX)) continue;
      const nv = changes[k].newValue, ov = changes[k].oldValue;
      emit({
        op: 'chg', key: k.slice(PFX.length),
        old: ov ? ov.v : undefined, new: nv ? nv.v : undefined,
        has: !!nv, remote: !(nv && nv.t === ID)
      });
    }
  });

  // إذا حُدّثت الإضافة أثناء فتح الصفحة يموت الجسر: ننبّه المستخدم
  const iv = setInterval(() => {
    let alive = false;
    try { alive = !!(chrome.runtime && chrome.runtime.id); } catch (e) {}
    if (!alive) { clearInterval(iv); emit({ op: 'dead' }); }
  }, 3000);
})();
