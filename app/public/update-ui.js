// Live update UI controller (Codex-style top-right "Restart to update" pill + manual check).
// Dynamically imported so cold-start static core module count stays at 28.

const HEADERS = { 'X-MathBoard-Client': '1' };

export function createUpdateController({ saveCurrent, toast }) {
  let state = {
    currentVersion: globalThis.mathboardRuntimeSettings?.releaseVersion || '1.6.0',
    state: 'idle',
    latestVersion: null,
    releaseUrl: 'https://github.com/HellsegaMIMIC/CogBoard/releases',
    progress: 0,
    canApply: !!globalThis.mathboardRuntimeSettings?.canApplyUpdate,
    error: null
  };
  let pollTimer = null;
  let restarting = false;
  const listeners = new Set();

  function emit() {
    for (const fn of listeners) {
      try { fn(state); } catch {}
    }
    syncButtons();
  }

  function formatButton(s) {
    if (s.state === 'available') {
      return { show: true, cls: 'is-available', label: `更新 v${s.latestVersion}`, title: `发现新版本 v${s.latestVersion}，点击自动下载更新包` };
    }
    if (s.state === 'downloading') {
      const pct = s.progress > 0 ? ` ${s.progress}%` : '…';
      return { show: true, cls: 'is-downloading', label: `下载更新${pct}`, title: `正在下载并校验 v${s.latestVersion}…` };
    }
    if (s.state === 'ready') {
      return {
        show: true,
        cls: 'is-ready',
        label: s.canApply ? `重启以更新 v${s.latestVersion}` : `v${s.latestVersion} 已就绪`,
        title: s.canApply ? `v${s.latestVersion} 已下载并校验通过，点击重启并自动更新` : '已下载新版本，点击前往发布页查看'
      };
    }
    if (s.state === 'applying') {
      return { show: true, cls: 'is-ready', label: '正在重启更新…', title: '正在应用更新并重启本机服务' };
    }
    if (s.state === 'error' && s.latestVersion) {
      return { show: true, cls: 'is-error', label: '更新失败 · 重试', title: `${s.error || '下载更新失败'}（点击重试）` };
    }
    return { show: false, cls: '', label: '', title: '' };
  }

  function syncButtons() {
    const info = formatButton(state);
    document.querySelectorAll('[data-update-pill]').forEach(btn => {
      btn.hidden = !info.show;
      btn.classList.remove('is-available', 'is-downloading', 'is-ready', 'is-error');
      if (info.cls) btn.classList.add(info.cls);
      btn.disabled = state.state === 'downloading' || state.state === 'applying';
      btn.title = info.title;
      const lbl = btn.querySelector('.upd-label');
      if (lbl) lbl.textContent = info.label;
      else btn.textContent = info.label;
    });
    document.querySelectorAll('[data-update-version]').forEach(el => {
      if (state.state === 'checking') { el.textContent = '正在检查更新…'; el.title = ''; }
      else if (state.state === 'available') { el.textContent = `发现 v${state.latestVersion}`; el.title = ''; }
      else if (state.state === 'downloading') { el.textContent = `下载中 ${state.progress || 0}%`; el.title = ''; }
      else if (state.state === 'ready') { el.textContent = `重启以更新 v${state.latestVersion}`; el.title = ''; }
      else if (state.state === 'up-to-date') { el.textContent = `v${state.currentVersion} · 已最新`; el.title = ''; }
      else if (state.state === 'error') { el.textContent = '更新失败 · 点击重试'; el.title = state.error || ''; }
      else { el.textContent = `v${state.currentVersion} · 检查更新`; el.title = ''; }
    });
  }

  async function apiGetStatus() {
    const r = await fetch('/api/update/status', { cache: 'no-store' });
    if (!r.ok) return state;
    const data = await r.json();
    state = { ...state, ...data };
    emit();
    return state;
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(async () => {
      try {
        const s = await apiGetStatus();
        if (s.state === 'ready') {
          stopPolling();
          toast?.(`新版本 v${s.latestVersion} 已下载并校验完成，点击右上角「重启以更新」即可生效`);
        } else if (s.state === 'error') {
          stopPolling();
          toast?.(s.error || '更新下载失败', true);
        } else if (s.state !== 'downloading' && s.state !== 'checking') {
          stopPolling();
        }
      } catch {}
    }, 500);
  }

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  async function check(manual = false) {
    state = { ...state, state: 'checking', error: null };
    emit();
    try {
      const r = await fetch('/api/update/check', { method: 'POST', headers: HEADERS });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      state = { ...state, ...data };
      emit();
      if (manual) {
        if (state.state === 'available') toast?.(`发现新版本 v${state.latestVersion}，点击右上角按钮即可自动下载`);
        else if (state.state === 'up-to-date') toast?.(`当前已是最新版本 v${state.currentVersion}`);
        else if (state.state === 'error') toast?.(state.error || '检查更新失败', true);
      }
      return state;
    } catch (err) {
      state = { ...state, state: 'error', error: err.message };
      emit();
      if (manual) toast?.('检查更新失败：' + err.message, true);
      return state;
    }
  }

  async function startDownload() {
    try {
      const r = await fetch('/api/update/download', { method: 'POST', headers: HEADERS });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      state = { ...state, ...data };
      emit();
      if (state.state === 'downloading' || state.state === 'checking') startPolling();
      else if (state.state === 'ready') toast?.(`新版本 v${state.latestVersion} 已就绪，点击「重启以更新」`);
    } catch (err) {
      state = { ...state, state: 'error', error: err.message };
      emit();
      toast?.('下载更新失败：' + err.message, true);
    }
  }

  function showRestartBanner(ver) {
    let overlay = document.getElementById('updateRestartOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'updateRestartOverlay';
      overlay.innerHTML = `<div class="upd-modal"><strong>正在更新至 v${ver} 并重启…</strong><p>白板进度已自动保存，稍后页面将自动刷新。</p></div>`;
      document.body.appendChild(overlay);
    }
  }

  async function applyUpdate() {
    if (restarting) return;
    if (!state.canApply) {
      window.open(state.releaseUrl, '_blank', 'noopener');
      toast?.('当前安装模式不支持自动覆盖，已打开 Release 发布页');
      return;
    }
    restarting = true;
    try {
      await saveCurrent?.();
      const targetVer = state.latestVersion;
      const r = await fetch('/api/update/apply', { method: 'POST', headers: HEADERS });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      state = { ...state, state: 'applying' };
      emit();
      showRestartBanner(targetVer);
      // Wait for updated server to come back up on the same port, then reload cleanly
      const started = Date.now();
      const pollBack = setInterval(async () => {
        if (Date.now() - started > 45_000) {
          clearInterval(pollBack);
          toast?.('重启超时，请手动双击启动 AI白板', true);
          return;
        }
        try {
          const ping = await fetch('/manifest.json?ts=' + Date.now(), { cache: 'no-store' });
          if (ping.ok && Date.now() - started > 1200) {
            clearInterval(pollBack);
            location.reload();
          }
        } catch {}
      }, 650);
    } catch (err) {
      restarting = false;
      toast?.('应用更新失败：' + err.message, true);
    }
  }

  async function handlePillClick() {
    if (state.state === 'available') return startDownload();
    if (state.state === 'error' && state.latestVersion) return startDownload();
    if (state.state === 'ready') return applyUpdate();
    if (state.state === 'idle' || state.state === 'up-to-date' || state.state === 'error') return check(true);
  }

  function onChange(fn) {
    listeners.add(fn);
    fn(state);
    return () => listeners.delete(fn);
  }

  return {
    getState: () => state,
    syncButtons,
    check,
    startDownload,
    applyUpdate,
    handlePillClick,
    onChange,
    refreshStatus: apiGetStatus
  };
}
