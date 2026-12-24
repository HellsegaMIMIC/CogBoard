window.__ModuleLoader__.load({
  id: '@local/cogboard-dsh',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;

    const NS = 'cogboardDsh';
    const PANEL_ID = 'cogboard';
    const VIEW_ID = 'cogboard';
    const VIEW_DEFAULT_MARKER = 'cogboardDsh.viewDefault.v1';
    const CONVERSATION_STORE_PREFIX = 'dsh.conversation.';
    const ORIGIN = 'http://127.0.0.1:4391';
    const ENTRY_URL = ORIGIN + '/?view=home';
    const STATUS_PATH = '/api/cogboard-dsh/status';
    const RESTART_PATH = '/api/cogboard-dsh/restart';

    const dictionaries = {
      zh: {
        panel: 'CogBoard 白板',
        viewLabel: '白板',
        title: 'CogBoard',
        isolated: 'DSH 独立板库 · 不改动日用版',
        isolationHint: '这是 DSH 专用的 CogBoard 独立板库：端口 4391、独立数据目录，不读取或写入桌面日用版资料。',
        connected: '已连接',
        starting: '正在启动独立服务…',
        unavailable: '独立服务未就绪',
        refresh: '刷新',
        refreshHint: '重新载入 CogBoard 画面',
        frameTitle: 'CogBoard 白板（DSH 独立板库）',
        loadingTitle: '正在打开 CogBoard',
        loadingBody: '正在启动由 DSH 托管的独立白板服务，首次打开可能需要几秒。',
        failedTitle: '无法连接 CogBoard 独立服务',
        failPort: '端口 4391 已被占用。请先释放端口，然后点「重试」。',
        failExited: 'CogBoard 独立服务已退出。点「重试」会重新启动服务。',
        failTimeout: 'CogBoard 独立服务启动超时。点「重试」会重新启动服务。',
        failNoResponse: 'CogBoard 独立服务已启动，但画布没有响应。点「重试」会重新启动服务。',
        failControl: '无法联系 DSH 的 CogBoard 控制接口。请确认插件仍处于启用状态，然后重试。',
        failUnknown: 'CogBoard 独立服务启动失败。点「重试」会重新启动服务。',
        retry: '重试',
        loadingProgress: '正在连接',
      },
      en: {
        panel: 'CogBoard',
        viewLabel: 'Whiteboard',
        title: 'CogBoard',
        isolated: 'DSH library · daily app untouched',
        isolationHint: 'This is the CogBoard library dedicated to DSH: port 4391 and its own data folder. It does not read or write the desktop daily library.',
        connected: 'Connected',
        starting: 'Starting isolated service…',
        unavailable: 'Service not ready',
        refresh: 'Refresh',
        refreshHint: 'Reload the CogBoard view',
        frameTitle: 'CogBoard whiteboard (DSH isolated library)',
        loadingTitle: 'Opening CogBoard',
        loadingBody: 'Starting the DSH-managed whiteboard service. The first open may take a few seconds.',
        failedTitle: 'CogBoard service is not reachable',
        failPort: 'Port 4391 is already in use. Free the port, then choose Retry.',
        failExited: 'The CogBoard service exited. Retry restarts it.',
        failTimeout: 'The CogBoard service timed out while starting. Retry restarts it.',
        failNoResponse: 'The CogBoard service is running but its view did not respond. Retry restarts it.',
        failControl: 'The DSH CogBoard control endpoint is unavailable. Check that the plugin is still enabled, then retry.',
        failUnknown: 'The CogBoard service could not start. Retry restarts it.',
        retry: 'Retry',
        loadingProgress: 'Connecting',
      },
    };

    const CSS = `
.cgdsh-root {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  box-sizing: border-box;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
}
.cgdsh-root[data-cogboard-surface='conversation'] {
  /* The Conversation shell treats a View that marks an overlay as the owner
     of the full view area and floats the native composer above it. The board
     runs all the way behind the composer; only the input card and its small
     status row remain on top, so there is no cut-out white band. */
  isolation: isolate;
  flex: 1 1 0;
  min-height: 0;
}
[data-conversation-content]:has([data-cogboard-surface='conversation']) [data-composer-seat] {
  bottom: var(--cgdsh-composer-lift, 0px);
  background: transparent !important;
}
[data-conversation-content]:has([data-cogboard-surface='conversation']) [data-composer-dock] {
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 84%, transparent);
  box-shadow: 0 1px 3px color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
}
.cgdsh-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
  min-height: 42px;
  padding: 6px 12px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  -webkit-app-region: no-drag;
}
.cgdsh-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex: none;
  color: var(--dsw-alias-brand-primary);
}
.cgdsh-title {
  flex: none;
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
  letter-spacing: 0.01em;
}
.cgdsh-chip {
  flex: none;
  padding: 1px 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}
.cgdsh-spacer { flex: 1 1 auto; min-width: 0; }
.cgdsh-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}
.cgdsh-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary);
}
.cgdsh-dot.is-ready { background: var(--dsw-alias-state-success-primary); }
.cgdsh-dot.is-error { background: var(--dsw-alias-state-error-primary); }
.cgdsh-btn {
  flex: none;
  padding: 4px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.cgdsh-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.cgdsh-btn:disabled { cursor: default; opacity: .55; }
.cgdsh-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.cgdsh-frame-wrap {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  background: var(--dsw-alias-bg-base);
}
.cgdsh-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: var(--dsw-alias-bg-base);
}
.cgdsh-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  box-sizing: border-box;
  padding: 24px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  text-align: center;
}
.cgdsh-overlay:focus { outline: none; }
.cgdsh-overlay-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-bottom: 2px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-brand-primary);
}
.cgdsh-overlay.is-error .cgdsh-overlay-mark { color: var(--dsw-alias-state-error-primary); }
.cgdsh-overlay-title {
  max-width: 440px;
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
}
.cgdsh-overlay-body {
  max-width: 380px;
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.cgdsh-overlay-detail {
  max-width: 520px;
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.cgdsh-progress {
  width: min(260px, 60%);
  height: 3px;
  margin-top: 4px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
}
.cgdsh-progress-bar {
  display: block;
  width: 36%;
  height: 100%;
  border-radius: inherit;
  background: var(--dsw-alias-brand-primary);
  animation: cgdsh-progress-slide 1.15s ease-in-out infinite;
}
.cgdsh-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@keyframes cgdsh-progress-slide {
  from { transform: translateX(-120%); }
  to { transform: translateX(320%); }
}
@media (prefers-reduced-motion: reduce) {
  .cgdsh-progress-bar { width: 100%; opacity: .45; animation: none; }
}
@media (max-width: 620px) {
  .cgdsh-chip { display: none; }
}
`;

    function fallbackT(key) {
      return dictionaries.en[key] || key;
    }

    function useLightTheme(selector) {
      return selector({ active: { colorScheme: 'light' } });
    }

    function failureCopy(failure, t) {
      if (failure === 'PORT_CONFLICT') return t('failPort');
      if (failure === 'EXITED') return t('failExited');
      if (failure === 'START_TIMEOUT') return t('failTimeout');
      if (failure === 'NO_RESPONSE') return t('failNoResponse');
      if (failure === 'CONTROL_UNAVAILABLE') return t('failControl');
      return t('failUnknown');
    }

    // DSH 0.3.0-rc.4 has no public "select View" API, but its conversation
    // store persists the selected View per Session under this key. Use that
    // documented selection first: seed it once as our default, then respect
    // every later choice the user makes (for example clicking 对话).
    function writeConversationView(sessionId, force) {
      if (typeof localStorage === 'undefined' || typeof sessionId !== 'string') return false;
      const key = CONVERSATION_STORE_PREFIX + sessionId;
      let raw = null;
      try { raw = localStorage.getItem(key); } catch { return false; }
      let record = {};
      if (raw !== null) {
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
          record = parsed;
        } catch {
          return false;
        }
      }
      if (record.view === VIEW_ID) return false;
      if (!force && typeof record.view === 'string' && record.view !== '') return false;
      try {
        localStorage.setItem(key, JSON.stringify({ ...record, view: VIEW_ID }));
        return true;
      } catch {
        return false;
      }
    }

    function migrateConversationViews(ctx) {
      if (typeof localStorage === 'undefined') return false;
      try { if (localStorage.getItem(VIEW_DEFAULT_MARKER) === '1') return false; } catch { return false; }
      const candidates = new Set();
      try {
        const snapshot = ctx.sessions.list.getSnapshot();
        for (const id of snapshot.ids || []) candidates.add(id);
      } catch {}
      try {
        for (let index = 0; index < localStorage.length; index++) {
          const key = localStorage.key(index);
          if (typeof key === 'string' && key.startsWith(CONVERSATION_STORE_PREFIX)) {
            candidates.add(key.slice(CONVERSATION_STORE_PREFIX.length));
          }
        }
      } catch {}
      let changed = false;
      for (const id of candidates) {
        if (writeConversationView(id, true)) changed = true;
      }
      try { localStorage.setItem(VIEW_DEFAULT_MARKER, '1'); } catch { return false; }
      return changed;
    }

    function seedNewConversationViews(ctx) {
      if (typeof localStorage === 'undefined') return () => {};
      const seen = new Set();
      const sync = () => {
        let ids = [];
        try {
          const snapshot = ctx.sessions.list.getSnapshot();
          ids = Array.isArray(snapshot && snapshot.ids) ? snapshot.ids : [];
        } catch {}
        for (const id of ids) {
          if (seen.has(id)) continue;
          seen.add(id);
          writeConversationView(id, false);
        }
      };
      sync();
      try { return ctx.sessions.list.subscribe(sync); } catch { return () => {}; }
    }

    function CogBoardGlyph({ size = 20 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          'aria-hidden': 'true',
          focusable: 'false',
          style: { display: 'block', flex: 'none' },
        },
        h('rect', {
          x: 3,
          y: 4,
          width: 18,
          height: 16,
          rx: 4.5,
          stroke: 'currentColor',
          strokeWidth: 1.7,
        }),
        h('path', {
          d: 'M7.2 13.3c2.4-.1 3.2-3.2 5.2-3.2 1.5 0 1.9 1.5 2.9 1.5 1.1 0 1.5-1.5 2.2-1.9',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
        }),
        h('circle', { cx: 12.2, cy: 9.8, r: 1.25, fill: 'currentColor' }),
      );
    }

    function CogBoardPage(props) {
      const t = typeof props.t === 'function' ? props.t : fallbackT;
      const useTheme = typeof props.useTheme === 'function' ? props.useTheme : useLightTheme;
      const dark = useTheme((snapshot) => Boolean(snapshot && snapshot.active && snapshot.active.colorScheme === 'dark'));
      const surface = props.surface === 'conversation' ? 'conversation' : 'panel';
      const frameRef = useRef(null);
      const overlayRef = useRef(null);
      const [ready, setReady] = useState(false);
      const [host, setHost] = useState(null);
      const [timedOut, setTimedOut] = useState(false);
      const [frameKey, setFrameKey] = useState(0);
      const [restarting, setRestarting] = useState(false);
      const [toolbarHeight, setToolbarHeight] = useState(0);

      const hostFailure = host && host.status === 'failed' ? (host.failure || 'START_FAILED') : null;
      const failure = hostFailure || (timedOut ? 'NO_RESPONSE' : null);
      const hostReady = Boolean(host && host.status === 'ready');

      // The panel follows the Host's real service state. A browser-only timeout is
      // only a fallback for a frame that silently failed before any handshake.
      useEffect(() => {
        let stopped = false;
        let timer = 0;
        let haveSnapshot = false;
        let missed = 0;
        const poll = async () => {
          let next = null;
          try {
            const response = await fetch(STATUS_PATH, {
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { accept: 'application/json' },
            });
            if (response.ok) next = await response.json();
          } catch {}
          if (stopped) return;
          if (next && typeof next.status === 'string') {
            haveSnapshot = true;
            missed = 0;
            setHost(next);
            if (next.status !== 'ready') setReady(false);
          } else if (haveSnapshot) {
            // A transient poll failure does not invalidate an already-known Host state.
          } else if (++missed >= 3) {
            setHost({
              status: 'failed',
              failure: 'CONTROL_UNAVAILABLE',
              error: 'DSH CogBoard status endpoint is unavailable',
            });
          } else {
            setHost((previous) => previous ?? { status: 'unknown' });
          }
          timer = window.setTimeout(poll, 1800);
        };
        void poll();
        return () => {
          stopped = true;
          window.clearTimeout(timer);
        };
      }, []);

      useEffect(() => {
        const onMessage = (event) => {
          const frame = frameRef.current;
          if (!frame || event.source !== frame.contentWindow || event.origin !== ORIGIN) return;
          const data = event.data;
          if (data && typeof data === 'object') {
            if (data.type === 'cogboard-dsh:ready') {
              setReady(true);
              setTimedOut(false);
              if (Number.isFinite(data.toolbarHeight)) {
                setToolbarHeight(Math.min(200, Math.max(0, Math.round(data.toolbarHeight))));
              }
            } else if (data.type === 'cogboard-dsh:toolbar-height' && Number.isFinite(data.height)) {
              setToolbarHeight(Math.min(200, Math.max(0, Math.round(data.height))));
            }
          }
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
      }, []);

      useEffect(() => {
        if (!hostReady || ready || failure) return undefined;
        const timer = window.setTimeout(() => setTimedOut(true), 10000);
        return () => window.clearTimeout(timer);
      }, [hostReady, ready, failure, frameKey]);

      useEffect(() => {
        if (failure) overlayRef.current?.focus();
      }, [failure]);

      useEffect(() => {
        if (!ready) return;
        const frame = frameRef.current;
        if (!frame || !frame.contentWindow) return;
        try {
          frame.contentWindow.postMessage(
            { type: 'cogboard-dsh:theme', colorScheme: dark ? 'dark' : 'light' },
            ORIGIN,
          );
        } catch {
          // The frame navigated away between the handshake and this send;
          // a fresh ready message will retry the theme delivery.
        }
      }, [dark, ready]);

      // Keep CogBoard's own bottom tool strip anchored to the bottom of the
      // board and float the DSH composer just above it instead of covering it.
      // The embedded app reports its measured toolbar height; leave an 8px gap.
      useEffect(() => {
        if (surface !== 'conversation' || !ready || !toolbarHeight) return undefined;
        const frame = frameRef.current;
        const area = frame && frame.closest('[data-conversation-content]');
        const seat = area && area.querySelector('[data-composer-seat]');
        if (!seat) return undefined;
        seat.style.setProperty('--cgdsh-composer-lift', `${toolbarHeight + 8}px`);
        return () => seat.style.removeProperty('--cgdsh-composer-lift');
      }, [ready, surface, toolbarHeight, frameKey]);

      const retry = async () => {
        if (restarting) return;
        setRestarting(true);
        setReady(false);
        setTimedOut(false);
        setHost((previous) => ({
          ...(previous || {}),
          status: 'starting',
          failure: null,
          error: null,
        }));
        try {
          const response = await fetch(RESTART_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: '{}',
          });
          if (!response.ok) throw new Error('HTTP ' + response.status);
          const snapshot = await response.json();
          setHost(snapshot);
          if (snapshot.status === 'failed') setTimedOut(false);
        } catch (error) {
          setHost({
            status: 'failed',
            failure: 'CONTROL_UNAVAILABLE',
            error: String((error && error.message) || error),
          });
        } finally {
          setFrameKey((value) => value + 1);
          setRestarting(false);
        }
      };

      const refresh = () => {
        setReady(false);
        setTimedOut(false);
        setFrameKey((value) => value + 1);
      };

      const stateText = ready ? t('connected') : failure ? t('unavailable') : t('starting');
      const stateClass = ready ? 'is-ready' : failure ? 'is-error' : 'is-wait';

      return h(
        React.Fragment,
        null,
        h('style', null, CSS),
        h(
          'section',
          {
            className: 'cgdsh-root',
            'data-cogboard-dsh': surface === 'conversation' ? 'conversation-view' : 'panel',
            'data-cogboard-surface': surface,
            'data-conversation-composer-overlay': surface === 'conversation' ? '' : undefined,
            'data-conversation-overscroll': surface === 'conversation' ? 'none' : undefined,
            'data-conversation-scroll-anchor': surface === 'conversation' ? 'none' : undefined,
            'aria-labelledby': 'cgdsh-panel-title',
            'aria-describedby': 'cgdsh-isolation',
          },
          h(
            'header',
            { className: 'cgdsh-bar' },
            h('span', { className: 'cgdsh-mark' }, h(CogBoardGlyph, { size: 21 })),
            h('h1', { className: 'cgdsh-title', id: 'cgdsh-panel-title' }, t('title')),
            h('span', { className: 'cgdsh-chip' }, t('isolated')),
            h('span', { className: 'cgdsh-sr-only', id: 'cgdsh-isolation' }, t('isolationHint')),
            h('span', { className: 'cgdsh-spacer' }),
            h(
              'span',
              { className: 'cgdsh-state', 'aria-live': 'polite' },
              h('span', { className: 'cgdsh-dot ' + stateClass, 'aria-hidden': 'true' }),
              stateText,
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'cgdsh-btn',
                onClick: refresh,
                title: t('refreshHint'),
                disabled: restarting || !hostReady,
              },
              t('refresh'),
            ),
          ),
          h(
            'div',
            { className: 'cgdsh-frame-wrap' },
            hostReady
              ? h('iframe', {
                  key: frameKey,
                  ref: frameRef,
                  className: 'cgdsh-frame',
                  src: ENTRY_URL,
                  title: t('frameTitle'),
                  allow: 'clipboard-read; clipboard-write; fullscreen',
                  referrerPolicy: 'no-referrer',
                  inert: ready ? undefined : 'inert',
                  'aria-hidden': ready ? undefined : true,
                })
              : null,
            !ready
              ? h(
                  'div',
                  {
                    ref: overlayRef,
                    className: 'cgdsh-overlay' + (failure ? ' is-error' : ''),
                    role: failure ? 'alert' : 'status',
                    tabIndex: failure ? -1 : undefined,
                  },
                  h('span', { className: 'cgdsh-overlay-mark' }, h(CogBoardGlyph, { size: 26 })),
                  h('h2', { className: 'cgdsh-overlay-title' }, failure ? t('failedTitle') : t('loadingTitle')),
                  h(
                    'p',
                    { className: 'cgdsh-overlay-body' },
                    failure ? failureCopy(failure, t) : t('loadingBody'),
                  ),
                  failure && host && host.error
                    ? h('p', { className: 'cgdsh-overlay-detail' }, host.error)
                    : null,
                  failure
                    ? h('button', {
                        type: 'button',
                        className: 'cgdsh-btn',
                        onClick: () => { void retry(); },
                        disabled: restarting,
                      }, t('retry'))
                    : h(
                        'div',
                        { className: 'cgdsh-progress', role: 'progressbar', 'aria-label': t('loadingProgress') },
                        h('span', { className: 'cgdsh-progress-bar' }),
                      ),
                )
              : null,
          ),
        ),
      );
    }

    function CogBoardConversationView(props) {
      return h(CogBoardPage, Object.assign({}, props, { surface: 'conversation' }));
    }

    function CogBoardSidebarIcon({ size = 18 }) {
      return h(CogBoardGlyph, { size });
    }

    return {
      inject: ['slots', 'locale', 'sessions'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'cogboard-dsh: dictionaries');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, CogBoardPage));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 10,
          label: () => t('panel'),
          locale: NS,
        }, CogBoardSidebarIcon));
        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: VIEW_ID,
          order: 1,
          label: () => t('viewLabel'),
          locale: NS,
        }, CogBoardConversationView));
        // Persist the default View preference for existing Sessions without
        // forcing a page reload: a reload during a live client update can make
        // the DSH module loader request a stale plugin revision. The selected
        // tab takes effect immediately; other Sessions read this preference
        // when their own store is first created.
        migrateConversationViews(ctx);
        ctx.effect(() => seedNewConversationViews(ctx), 'cogboard-dsh: default conversation view');
      },
    };
  },
});
