// @description Ctrl+Click على الإشعار يفتحه في تبويب خلفي
// @match https://admin.hi-express.co/*
// @run-at document-start
(function () {
  'use strict';
  const w = unsafeWindow;

  let capturing = false;
  let capturedUrl = null;

  const origPush = w.history.pushState;
  const origReplace = w.history.replaceState;

  w.history.pushState = function (s, t, url) {
    if (capturing) { capturedUrl = url; return; }
    return origPush.apply(this, arguments);
  };
  w.history.replaceState = function (s, t, url) {
    if (capturing) { capturedUrl = url; return; }
    return origReplace.apply(this, arguments);
  };

  document.addEventListener('click', function (e) {
    if (!e.isTrusted) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    if (!location.pathname.startsWith('/notifications')) return;

    const card = e.target.closest('.MuiCard-root');
    if (!card) return;
    if (e.target.closest('button, a, input, [role="checkbox"]')) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = e.target;
    capturing = true;
    capturedUrl = null;

    target.dispatchEvent(new MouseEvent('click', {
      bubbles: true, cancelable: true, ctrlKey: false, metaKey: false
    }));

    setTimeout(() => {
      capturing = false;
      if (capturedUrl) {
        const full = new URL(capturedUrl, location.origin).href;
        GM_openInTab(full, { active: false, insert: true, setParent: true });
        w.dispatchEvent(new PopStateEvent('popstate', { state: w.history.state }));
      }
    }, 300);
  }, true);
})();
