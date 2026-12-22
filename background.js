// ===== 1) تحديث ذاتي: يفحص build.txt كل دقيقة ويعيد تحميل الإضافة إن تغيّر (بعد git pull) =====
const check = async () => {
  try {
    const t = await (await fetch(chrome.runtime.getURL('build.txt'), { cache: 'no-store' })).text();
    const { b } = await chrome.storage.local.get('b');
    if (b === undefined) return chrome.storage.local.set({ b: t });
    if (b !== t) { await chrome.storage.local.set({ b: t }); chrome.runtime.reload(); }
  } catch (e) {}
};
chrome.alarms.create('chk', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(check);
chrome.runtime.onStartup.addListener(check);

// ===== 2) خدمة GM_xmlhttpRequest و GM_openInTab لطبقة التوافق =====
const PRIVATE = [/^localhost$/i, /\.local$/i, /^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^0\./, /^\[/];
function blockedUrl(u) {
  return !/^https?:$/.test(u.protocol) || PRIVATE.some(re => re.test(u.hostname));
}

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function doXhr(r) {
  let timer;
  try {
    const u = new URL(r.url);
    if (blockedUrl(u)) return { error: 'blocked' };
    const ctl = new AbortController();
    let timedOut = false;
    if (r.timeout) timer = setTimeout(() => { timedOut = true; ctl.abort(); }, r.timeout);

    const method = (r.method || 'GET').toUpperCase();
    const init = {
      method, headers: r.headers || {}, signal: ctl.signal,
      credentials: r.withCredentials ? 'include' : 'omit', redirect: 'follow'
    };
    if (r.data != null && method !== 'GET' && method !== 'HEAD') {
      if (r.data && r.data.__fd) {
        const fd = new FormData();
        r.data.__fd.forEach(([k, v]) => fd.append(k, v));
        init.body = fd;
      } else init.body = r.data;
    }

    let res;
    try { res = await fetch(r.url, init); }
    catch (e) { return { error: timedOut ? 'timeout' : 'network' }; }

    const out = {
      status: res.status, statusText: res.statusText, finalUrl: res.url,
      headers: [...res.headers].map(([k, v]) => k + ': ' + v).join('\r\n')
    };
    if (r.responseType === 'blob' || r.responseType === 'arraybuffer') {
      out.b64 = toB64(await res.arrayBuffer());
      out.contentType = res.headers.get('content-type') || '';
    } else {
      out.text = await res.text();
    }
    return out;
  } catch (e) {
    return { error: 'network' };
  } finally { clearTimeout(timer); }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || sender.id !== chrome.runtime.id || !sender.tab) return;
  if (msg.type === 'xhr') {
    doXhr(msg.req).then(sendResponse);
    return true;
  }
  if (msg.type === 'wa') {
    chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }).then(async tabs => {
      const t = tabs.find(x => x.windowId === sender.tab.windowId) || tabs[0];
      if (t) {
        await chrome.tabs.update(t.id, { active: true });
        await chrome.windows.update(t.windowId, { focused: true });
      } else if (msg.create) await chrome.tabs.create({ url: 'https://web.whatsapp.com/' });
    }).catch(() => {});
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === 'tab') {
    try {
      const u = new URL(msg.url);
      if (!/^https?:$/.test(u.protocol)) return;
      const o = msg.opts || {};
      const props = { url: u.href, active: o.active !== false };
      if (o.insert) props.index = sender.tab.index + 1;
      if (o.setParent) props.openerTabId = sender.tab.id;
      chrome.tabs.create(props);
    } catch (e) {}
    sendResponse({ ok: true });
  }
});
