// Injected only by server.mjs when MB_DSH_EMBED=1. It lets the DSH host
// panel know the app is ready and forwards the host color scheme. It never
// grants access to the DSH document and does not touch CogBoard's data.
(() => {
  const root = document.documentElement;
  const localOrigin = /^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}$/;
  const declared = document.querySelector('meta[name="cogboard-dsh-parent"]');
  let parentOrigin = declared ? declared.getAttribute('content') || '' : '';
  if (!localOrigin.test(parentOrigin)) return;
  const ancestor = location.ancestorOrigins?.[0];
  if (ancestor === 'dsh-app://app') parentOrigin = ancestor;
  else if (ancestor && ancestor !== parentOrigin) return;
  root.dataset.dshEmbed = '1';
  const parent = window.parent;
  if (parent === window) return;

  const post = (message) => {
    try { parent.postMessage(message, parentOrigin); } catch {}
  };
  const applyTheme = (message) => {
    if (!message || typeof message !== 'object' || message.type !== 'cogboard-dsh:theme') return;
    if (message.colorScheme !== 'dark' && message.colorScheme !== 'light') return;
    root.dataset.dshColorScheme = message.colorScheme;
    post({ type: 'cogboard-dsh:theme-applied', colorScheme: message.colorScheme });
  };
  addEventListener('message', (event) => {
    if (event.source !== parent || event.origin !== parentOrigin) return;
    applyTheme(event.data);
  });
  const toolbarHeight = () => {
    const tools = document.querySelector('#tools');
    if (!tools) return 0;
    const height = tools.getBoundingClientRect().height;
    return Number.isFinite(height) ? Math.max(0, Math.round(height)) : 0;
  };
  const ready = () => post({
    type: 'cogboard-dsh:ready',
    colorScheme: root.dataset.dshColorScheme || 'light',
    toolbarHeight: toolbarHeight(),
  });
  let lastToolbarHeight = -1;
  const reportToolbarHeight = () => {
    const height = toolbarHeight();
    if (height === lastToolbarHeight) return;
    lastToolbarHeight = height;
    post({ type: 'cogboard-dsh:toolbar-height', height });
  };
  const observeToolbar = () => {
    const tools = document.querySelector('#tools');
    if (tools && typeof ResizeObserver === 'function') new ResizeObserver(reportToolbarHeight).observe(tools);
    reportToolbarHeight();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { ready(); observeToolbar(); }, { once: true });
  } else {
    ready();
    observeToolbar();
  }
  addEventListener('load', ready, { once: true });
})();
