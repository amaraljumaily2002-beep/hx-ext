// @description Ctrl أو الزر الأوسط على عرض التذكرة يفتحها في تبويب جديد
// @match https://admin.hi-express.co/*
// @run-at document-start
/* HX_OK */
(function () {
  'use strict';

  if (window.__hxTicketTabLoaded) return;
  window.__hxTicketTabLoaded = true;

  const BASE_URL = 'https://admin.hi-express.co/orders/';
  const TICKETS_API = /(^|\/)tickets\?/;
  const VIEW_LABEL = 'عرض التذكرة';

  // ticketId -> orderId
  const ticketOrders = new Map();

  function collect(json) {
    try {
      const list = json && Array.isArray(json.data) ? json.data : null;
      if (!list) return;
      for (const item of list) {
        if (item && item.id != null && item.order_id != null) {
          ticketOrders.set(String(item.id), String(item.order_id));
        }
      }
    } catch (e) {
      console.warn('[TicketTab] collect error', e);
    }
  }

  // ---- Hook XMLHttpRequest ----
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      this.__ttUrl = String(url);
    } catch (e) {
      this.__ttUrl = '';
    }
    return origOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function () {
    try {
      if (this.__ttUrl && TICKETS_API.test(this.__ttUrl)) {
        this.addEventListener('load', function () {
          try {
            let data = null;
            if (this.responseType === 'json') {
              data = this.response;
            } else if (this.responseType === '' || this.responseType === 'text') {
              data = JSON.parse(this.responseText);
            }
            collect(data);
          } catch (e) {
            console.warn('[TicketTab] parse error', e);
          }
        });
      }
    } catch (e) {
      console.warn('[TicketTab] send hook error', e);
    }
    return origSend.apply(this, arguments);
  };

  // ---- Hook fetch (احتياط) ----
  if (window.fetch) {
    const origFetch = window.fetch;
    window.fetch = function (input) {
      const p = origFetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (TICKETS_API.test(url)) {
          p.then(function (res) {
            try {
              res.clone().json().then(collect).catch(function () {});
            } catch (e) {}
          }).catch(function () {});
        }
      } catch (e) {}
      return p;
    };
  }

  // ---- فتح التذكرة بتبويب جديد ----
  function handle(e, isMiddle) {
    const btn = e.target && e.target.closest
      ? e.target.closest('button[aria-label="' + VIEW_LABEL + '"]')
      : null;
    if (!btn) return;

    if (!isMiddle && !(e.ctrlKey || e.metaKey)) return;

    const row = btn.closest('[role="row"]');
    const ticketId = row ? row.getAttribute('data-id') : null;
    if (!ticketId) return;

    const orderId = ticketOrders.get(String(ticketId));
    if (!orderId) {
      console.warn('[TicketTab] order id not found for ticket', ticketId);
      return; // يخلي السلوك الافتراضي يشتغل
    }

    e.preventDefault();
    e.stopImmediatePropagation();
    window.open(BASE_URL + orderId + '?scrollto=' + ticketId, '_blank');
  }

  document.addEventListener('click', function (e) {
    handle(e, false);
  }, true);

  document.addEventListener('auxclick', function (e) {
    if (e.button === 1) handle(e, true);
  }, true);
})();
