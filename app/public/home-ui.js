// Figma-inspired File Browser / Home Overlay for AI白板.
// Dynamically imported on demand so cold-start static module count stays at 28.
import { renderBoardThumb } from './thumb-render.js';
export { renderBoardThumb };

const STAR_KEY = 'cogboard.home.starred.v1';
const PREF_KEY = 'cogboard.home.prefs.v1';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadStarred() {
  try {
    const raw = JSON.parse(localStorage.getItem(STAR_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter(x => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
function saveStarred(set) {
  try { localStorage.setItem(STAR_KEY, JSON.stringify([...set])); } catch {}
}
function loadPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return {
      view: raw.view === 'list' ? 'list' : 'grid',
      sort: ['recent', 'title', 'count'].includes(raw.sort) ? raw.sort : 'recent'
    };
  } catch {
    return { view: 'grid', sort: 'recent' };
  }
}
function savePrefs(p) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch {}
}

function formatRelativeTime(ts) {
  if (!ts) return '未记录时间';
  const diff = Date.now() - ts;
  if (diff < 45_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.max(1, Math.floor(diff / 60_000))} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  const d = new Date(ts);
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diff < 172_800_000 && d.getDate() !== now.getDate()) return `昨天 ${hm}`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Unified rule for identifying built-in course boards (both deterministic course-* docIds and legacy saved course titles).
const LEGACY_COURSE_TITLE_RE = /^(PLCdev\s*研习\s*·|电路研习\s*·|线性变换\s*·|01[ABC]\s*·|第\s*[1-4]\s*板\s*·|真板原理图研读|卡帕西\s*\d+\s*·)/;

function isCourseDoc(d) {
  return !!(d.study || String(d.docId || '').startsWith('course-') || LEGACY_COURSE_TITLE_RE.test(String(d.title || '').trim()));
}

// Display title cleaner for awkward legacy prefixes (never mutates stored scene title).
function displayBoardTitle(raw) {
  return String(raw || '无标题白板').replace(/^PLCdev\s*研习\s*·\s*/i, '电路研习 · ');
}

export function mountHome(api) {
  const starred = loadStarred();
  const prefs = loadPrefs();
  const thumbCache = new Map();

  let docs = [];
  let courseGroups = null;
  let courseThumbs = null;
  let courseLoading = null;
  let courseCategory = 'all';
  let filter = 'recent'; // recent | starred | mine | courses
  let query = '';
  let renamingId = null;
  let menuDocId = null;
  let pendingDeleteId = null;
  let isOpen = false;

  const root = document.createElement('div');
  root.id = 'homeOverlay';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'AI白板主页');
  root.innerHTML = `
    <aside class="home-sidebar">
      <div class="home-brand">
        <img src="/cogboard-96.png" alt="" width="40" height="40" draggable="false">
        <strong>AI 白板</strong>
      </div>
      <div class="home-search-wrap">
        <i data-lucide="search"></i>
        <input id="homeSearch" type="text" placeholder="搜索白板或课程…" autocomplete="off" aria-label="搜索白板或课程">
        <button id="homeSearchClear" type="button" title="清空搜索" hidden><i data-lucide="x"></i></button>
      </div>
      <nav class="home-nav" aria-label="白板分类">
        <button class="home-nav-btn active" data-home-filter="recent"><i data-lucide="clock"></i><span>最近使用</span><span class="home-nav-count" data-count="recent">0</span></button>
        <button class="home-nav-btn" data-home-filter="starred"><i data-lucide="star"></i><span>已加星标</span><span class="home-nav-count" data-count="starred">0</span></button>
        <button class="home-nav-btn" data-home-filter="mine"><i data-lucide="file-text"></i><span>我的白板</span><span class="home-nav-count" data-count="mine">0</span></button>
        <button class="home-nav-btn" id="examples" data-home-filter="courses"><i data-lucide="graduation-cap"></i><span>内置课程</span><span class="home-nav-count" data-count="courses">52</span></button>
      </nav>
      <div class="home-sidebar-spacer"></div>
      <div class="home-sidebar-foot">
        <button class="home-nav-btn" id="import" data-home-act="import"><i data-lucide="upload"></i><span>导入 JSON 白板</span></button>
        <button class="home-nav-btn" id="openBackups" data-home-act="backups"><i data-lucide="shield-check"></i><span>备份与恢复</span></button>
        <button class="home-nav-btn" id="homeCheckUpdate" data-home-act="check-update"><i data-lucide="refresh-cw"></i><span data-update-version>v${esc(globalThis.mathboardRuntimeSettings?.releaseVersion || '1.6.0')} · 检查更新</span></button>
      </div>
    </aside>
    <section class="home-main">
      <header class="home-topbar">
        <h1 class="home-topbar-title" id="homeViewTitle">最近使用</h1>
        <span class="home-topbar-count" id="homeViewCount"></span>
        <div class="home-topbar-spacer"></div>
        <button id="homeUpdateBtn" class="upd-pill" data-update-pill data-home-act="update-pill" hidden><span class="upd-dot"></span><span class="upd-label"></span></button>
        <button class="home-resume-btn" id="homeResumeBtn" hidden><i data-lucide="arrow-right"></i><span id="homeResumeLabel">返回当前白板</span></button>
        <select id="homeSort" aria-label="排序方式">
          <option value="recent">最近修改</option>
          <option value="title">名称 A→Z</option>
          <option value="count">对象数量</option>
        </select>
        <div class="home-view-toggle" id="homeViewToggle" role="group" aria-label="切换视图">
          <button type="button" data-home-view="grid" title="网格卡片视图" aria-label="网格卡片视图"><i data-lucide="layout-grid"></i></button>
          <button type="button" data-home-view="list" title="列表视图" aria-label="列表视图"><i data-lucide="list"></i></button>
        </div>
      </header>
      <div class="home-scroll" id="homeScroll">
        <div class="home-quick-strip" id="homeQuickStrip">
          <button class="home-quick-card primary" id="new" data-home-act="new">
            <span class="home-quick-icon"><i data-lucide="plus"></i></span>
            <span class="home-quick-text"><strong>新建空白白板</strong><span>自由画布 · 手写、便签与标注</span></span>
          </button>
          <button class="home-quick-card" data-home-act="examples">
            <span class="home-quick-icon"><i data-lucide="book-open"></i></span>
            <span class="home-quick-text"><strong>从内置课程开始</strong><span data-courses-subtitle>52 节大模型 · 数学 · 电路实战课</span></span>
          </button>
          <button class="home-quick-card" data-home-act="import">
            <span class="home-quick-icon"><i data-lucide="upload"></i></span>
            <span class="home-quick-text"><strong>导入 JSON 白板</strong><span>打开或恢复本机 .json 文件</span></span>
          </button>
        </div>
        <div class="home-section-label" id="homeSectionLabel">全部白板</div>
        <div id="homeBoardContainer"></div>
      </div>
    </section>
    <div id="homeMenu" hidden role="menu">
      <button type="button" data-menu-act="open">打开白板</button>
      <button type="button" data-menu-act="rename">重命名</button>
      <button type="button" data-menu-act="duplicate">创建副本</button>
      <button type="button" data-menu-act="star" id="homeMenuStar">加星标</button>
      <button type="button" data-menu-act="export">导出 JSON</button>
      <hr>
      <button type="button" class="danger" data-menu-act="delete">删除白板</button>
    </div>
    <div id="homeConfirm" hidden role="alertdialog" aria-modal="true">
      <div class="home-confirm-box">
        <h3>删除白板？</h3>
        <p id="homeConfirmText"></p>
        <div class="home-confirm-actions">
          <button type="button" id="homeConfirmCancel">取消</button>
          <button type="button" class="danger" id="homeConfirmOk">确认删除</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const $h = sel => root.querySelector(sel);
  const searchInput = $h('#homeSearch');
  const searchClear = $h('#homeSearchClear');
  const sortSelect = $h('#homeSort');
  const menuEl = $h('#homeMenu');
  const confirmEl = $h('#homeConfirm');
  const boardContainer = $h('#homeBoardContainer');

  const refreshIcons = () => {
    if (window.lucide?.createIcons) window.lucide.createIcons({ root });
  };
  refreshIcons();

  function filteredDocs() {
    const q = query.trim().toLowerCase();
    let list = docs.filter(d => {
      if (filter === 'starred' && !starred.has(d.docId)) return false;
      if (filter === 'mine' && isCourseDoc(d)) return false;
      if (q && !displayBoardTitle(d.title).toLowerCase().includes(q) && !String(d.title || '').toLowerCase().includes(q)) return false;
      return true;
    });
    if (prefs.sort === 'title') {
      list.sort((a, b) => displayBoardTitle(a.title).localeCompare(displayBoardTitle(b.title), 'zh-Hans-CN'));
    } else if (prefs.sort === 'count') {
      list.sort((a, b) => (b.count || 0) - (a.count || 0) || (b.time || 0) - (a.time || 0));
    } else {
      list.sort((a, b) => (b.time || 0) - (a.time || 0));
    }
    return list;
  }

  function updateSidebarCounts() {
    const totalCourses = courseGroups ? courseGroups.reduce((sum, g) => sum + g.items.length, 0) : 52;
    const subEl = root.querySelector('[data-courses-subtitle]');
    if (subEl) subEl.textContent = `${totalCourses} 节大模型 · 数学 · 电路实战课`;
    const counts = {
      recent: docs.length,
      starred: docs.filter(d => starred.has(d.docId)).length,
      mine: docs.filter(d => !isCourseDoc(d)).length,
      courses: totalCourses
    };
    for (const [k, v] of Object.entries(counts)) {
      const el = root.querySelector(`[data-count="${k}"]`);
      if (el) el.textContent = String(v);
    }
    root.querySelectorAll('.home-nav-btn[data-home-filter]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.homeFilter === filter);
    });
  }

  async function ensureCourses() {
    if (courseGroups && courseThumbs) return courseGroups;
    if (!courseLoading) {
      courseLoading = Promise.all([
        api.loadCourses(),
        fetch('/courses/thumbs.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : {}).catch(() => ({}))
      ]).then(([groups, thumbs]) => {
        courseGroups = groups;
        courseThumbs = thumbs || {};
        return groups;
      }).catch(err => {
        courseLoading = null;
        api.toast?.('课程目录加载失败：' + err.message, true);
        return [];
      });
    }
    return courseLoading;
  }

  async function hydrateThumbnails(list) {
    const cur = api.currentDoc();
    for (const d of list) {
      const cacheKey = `${d.docId}:${d.revision ?? 0}:${d.time ?? 0}:${d.count ?? 0}`;
      let svg = thumbCache.get(cacheKey);
      if (svg === undefined) {
        try {
          const scene = (cur && cur.docId === d.docId && cur.scene) ? cur.scene : await api.readScene(d.docId);
          svg = scene ? renderBoardThumb(scene) : '';
        } catch {
          svg = '';
        }
        thumbCache.set(cacheKey, svg);
      }
      if (!isOpen) return;
      const slot = boardContainer.querySelector(`[data-thumb-id="${CSS.escape(d.docId)}"]`);
      if (slot && svg) {
        slot.innerHTML = svg;
      }
    }
  }

  function renderCourses() {
    const cur = api.currentDoc();
    const savedById = new Map(docs.map(d => [d.docId, d]));
    $h('#homeQuickStrip').hidden = true;
    $h('#homeSort').hidden = true;
    $h('#homeViewToggle').hidden = false;
    $h('#homeSectionLabel').hidden = true;

    if (!courseGroups) {
      $h('#homeViewCount').textContent = '加载中…';
      boardContainer.innerHTML = '<div class="home-empty"><strong>正在载入内置课程…</strong><p>请稍候</p></div>';
      ensureCourses().then(() => { if (isOpen && filter === 'courses') render(); });
      return;
    }

    const q = query.trim().toLowerCase();
    const cats = [
      { key: 'all', label: '全部' },
      { key: 'llm', label: '大模型与 GPT' },
      { key: 'math', label: '数学与线代' },
      { key: 'atg', label: '算术张量几何' },
      { key: 'foundations', label: '电路基础' },
      { key: 'plcdev', label: '硬件与仿真' },
      { key: 'reader', label: '真板原理图' }
    ];
    const catCount = key => key === 'all'
      ? courseGroups.reduce((s, g) => s + g.items.length, 0)
      : courseGroups.filter(g => g.category === key).reduce((s, g) => s + g.items.length, 0);

    const filteredGroups = courseGroups
      .filter(g => courseCategory === 'all' || g.category === courseCategory)
      .map(g => ({
        ...g,
        items: g.items.filter(item => !q || item.title.toLowerCase().includes(q) || g.title.toLowerCase().includes(q))
      }))
      .filter(g => g.items.length > 0);

    const visibleCount = filteredGroups.reduce((s, g) => s + g.items.length, 0);
    $h('#homeViewCount').textContent = `${visibleCount} 节课程`;

    const pillsHtml = `<div class="home-course-pills">${cats.map(c =>
      `<button type="button" class="home-course-pill${courseCategory === c.key ? ' active' : ''}" data-course-cat="${c.key}">${c.label}<span class="home-pill-count">${catCount(c.key)}</span></button>`
    ).join('')}</div>`;

    if (!filteredGroups.length) {
      boardContainer.innerHTML = `<div id="examplesCatalog">${pillsHtml}<div class="home-empty"><strong>没有找到包含「${esc(query.trim())}」的课程</strong><p>试试清空搜索词或切换分类。</p><button type="button" data-home-act="clear-search">清空搜索</button></div></div>`;
      return;
    }

    const savedToHydrate = [];
    const groupsHtml = filteredGroups.map(g => {
      if (prefs.view === 'list') {
        return `<section class="home-course-group">
          <h2 class="home-course-group-title">${esc(g.title)}<span>${g.items.length} 节</span></h2>
          <div class="home-list">${g.items.map(item => {
            const savedDoc = savedById.get(item.docId);
            if (savedDoc) savedToHydrate.push(savedDoc);
            const isCur = cur?.docId === item.docId;
            const thumb = (savedDoc && thumbCache.get(`${savedDoc.docId}:${savedDoc.revision ?? 0}:${savedDoc.time ?? 0}:${savedDoc.count ?? 0}`))
              || courseThumbs?.[item.docId] || '';
            return `<div class="home-list-row home-course-card${isCur ? ' is-current' : ''}" role="button" tabindex="0" data-course-attr="${esc(item.attr)}" data-${esc(item.attr)}="${esc(item.value)}" aria-current="${isCur}">
              <div class="home-list-thumb" data-thumb-id="${esc(item.docId)}">${thumb}</div>
              <div class="home-list-title"><div class="home-card-title" title="${esc(item.title)}">${esc(item.title)}</div><span class="home-tag-course">课程</span>${isCur ? '<span class="home-badge">当前打开</span>' : savedDoc ? '<span class="home-tag-saved">继续学习</span>' : ''}</div>
              <div class="home-list-col">${savedDoc ? formatRelativeTime(savedDoc.time) : '内置模板'}</div>
            </div>`;
          }).join('')}</div>
        </section>`;
      }
      return `<section class="home-course-group">
        <h2 class="home-course-group-title">${esc(g.title)}<span>${g.items.length} 节</span></h2>
        <div class="home-grid">${g.items.map(item => {
          const savedDoc = savedById.get(item.docId);
          if (savedDoc) savedToHydrate.push(savedDoc);
          const isCur = cur?.docId === item.docId;
          const thumb = (savedDoc && thumbCache.get(`${savedDoc.docId}:${savedDoc.revision ?? 0}:${savedDoc.time ?? 0}:${savedDoc.count ?? 0}`))
            || courseThumbs?.[item.docId] || '';
          const thumbInner = thumb || '<span class="home-thumb-empty">课程白板</span>';
          const statusSub = isCur
            ? '<span class="home-tag-saved">当前打开</span>'
            : savedDoc
              ? `<span class="home-tag-saved">继续学习</span><span>·</span><span>${formatRelativeTime(savedDoc.time)}</span>`
              : '<span>点击打开独立白板</span>';
          return `<article class="home-card home-course-card${isCur ? ' is-current' : ''}" role="button" tabindex="0" data-course-attr="${esc(item.attr)}" data-${esc(item.attr)}="${esc(item.value)}" aria-current="${isCur}">
            <div class="home-thumb">
              <div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center" data-thumb-id="${esc(item.docId)}">${thumbInner}</div>
              ${isCur ? '<span class="home-current-pill">当前打开</span>' : ''}
            </div>
            <div class="home-card-foot">
              <div class="home-card-meta">
                <div class="home-card-title" title="${esc(item.title)}">${esc(item.title)}</div>
                <div class="home-card-sub"><span class="home-tag-course">课程</span>${statusSub}</div>
              </div>
            </div>
          </article>`;
        }).join('')}</div>
      </section>`;
    }).join('');

    boardContainer.innerHTML = `<div id="examplesCatalog">${pillsHtml}${groupsHtml}</div>`;
    if (savedToHydrate.length) hydrateThumbnails(savedToHydrate);
  }

  function render() {
    updateSidebarCounts();
    sortSelect.value = prefs.sort;
    root.querySelectorAll('[data-home-view]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.homeView === prefs.view);
    });

    const titleMap = { recent: '最近使用', starred: '已加星标', mine: '我的白板', courses: '内置课程' };
    $h('#homeViewTitle').textContent = titleMap[filter] || '最近使用';

    const cur = api.currentDoc();
    const resumeBtn = $h('#homeResumeBtn');
    if (cur && cur.docId) {
      resumeBtn.hidden = false;
      $h('#homeResumeLabel').textContent = `回到「${displayBoardTitle(cur.title)}」`;
    } else {
      resumeBtn.hidden = true;
    }

    if (filter === 'courses') {
      renderCourses();
      return;
    }

    $h('#homeSort').hidden = false;
    $h('#homeViewToggle').hidden = false;
    $h('#homeSectionLabel').hidden = false;

    const list = filteredDocs();
    $h('#homeViewCount').textContent = `${list.length} 个白板`;
    $h('#homeQuickStrip').hidden = !!(query.trim() || filter === 'starred');
    $h('#homeSectionLabel').textContent = query.trim() ? `搜索结果（${list.length}）` : (filter === 'recent' ? '全部白板' : titleMap[filter]);

    if (!list.length) {
      const emptyTitle = query.trim()
        ? `没有找到包含「${esc(query.trim())}」的白板`
        : filter === 'starred'
          ? '还没有加星标的白板'
          : '还没有保存的白板';
      const emptyBtn = query.trim()
        ? '<button type="button" data-home-act="clear-search">清空搜索</button>'
        : '<button type="button" data-home-act="new">+ 新建空白白板</button>';
      boardContainer.innerHTML = `<div class="home-empty"><strong>${emptyTitle}</strong><p>点击下方按钮快速开始。</p>${emptyBtn}</div>`;
      return;
    }

    const starSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
    const moreSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>';

    if (prefs.view === 'list') {
      boardContainer.innerHTML = `<div class="home-list">${list.map(d => {
        const isCurrent = cur?.docId === d.docId;
        const isStarred = starred.has(d.docId);
        const shownTitle = displayBoardTitle(d.title);
        const courseBadge = isCourseDoc(d) ? '<span class="home-tag-course">课程</span>' : '';
        const cacheKey = `${d.docId}:${d.revision ?? 0}:${d.time ?? 0}:${d.count ?? 0}`;
        const cachedSvg = thumbCache.get(cacheKey) || '';
        const titleHtml = renamingId === d.docId
          ? `<input class="home-rename-input" data-rename-id="${esc(d.docId)}" value="${esc(d.title || '无标题白板')}" maxlength="100">`
          : `<div class="home-card-title" title="${esc(shownTitle)}">${esc(shownTitle)}</div>`;
        return `<div class="home-list-row${isCurrent ? ' is-current' : ''}" data-doc-card="${esc(d.docId)}">
          <div class="home-list-thumb" data-thumb-id="${esc(d.docId)}">${cachedSvg}</div>
          <div class="home-list-title">${titleHtml}${courseBadge}${isCurrent ? '<span class="home-badge">当前</span>' : ''}</div>
          <div class="home-list-col">${d.count ?? 0} 个对象</div>
          <div class="home-list-col">${formatRelativeTime(d.time)}</div>
          <button type="button" class="home-star-btn${isStarred ? ' starred' : ''}" data-star-id="${esc(d.docId)}" title="${isStarred ? '取消星标' : '加星标'}" aria-label="${isStarred ? '取消星标' : '加星标'}">${starSvg}</button>
          <button type="button" class="home-more-btn" data-more-id="${esc(d.docId)}" title="更多操作" aria-label="更多操作">${moreSvg}</button>
        </div>`;
      }).join('')}</div>`;
    } else {
      boardContainer.innerHTML = `<div class="home-grid">${list.map(d => {
        const isCurrent = cur?.docId === d.docId;
        const isStarred = starred.has(d.docId);
        const shownTitle = displayBoardTitle(d.title);
        const courseBadge = isCourseDoc(d) ? '<span class="home-tag-course">课程</span>' : '';
        const cacheKey = `${d.docId}:${d.revision ?? 0}:${d.time ?? 0}:${d.count ?? 0}`;
        const cachedSvg = thumbCache.get(cacheKey);
        const thumbInner = cachedSvg ? cachedSvg : '<span class="home-thumb-empty">空白画布</span>';
        const titleHtml = renamingId === d.docId
          ? `<input class="home-rename-input" data-rename-id="${esc(d.docId)}" value="${esc(d.title || '无标题白板')}" maxlength="100">`
          : `<div class="home-card-title" title="${esc(shownTitle)}">${esc(shownTitle)}</div>`;
        return `<article class="home-card${isCurrent ? ' is-current' : ''}" data-doc-card="${esc(d.docId)}">
          <div class="home-thumb">
            <div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center" data-thumb-id="${esc(d.docId)}">${thumbInner}</div>
            ${isCurrent ? '<span class="home-current-pill">当前打开</span>' : ''}
            <button type="button" class="home-star-btn${isStarred ? ' starred' : ''}" data-star-id="${esc(d.docId)}" title="${isStarred ? '取消星标' : '加星标'}" aria-label="${isStarred ? '取消星标' : '加星标'}">${starSvg}</button>
          </div>
          <div class="home-card-foot">
            <div class="home-card-meta">
              ${titleHtml}
              <div class="home-card-sub">${courseBadge}<span>${formatRelativeTime(d.time)}</span><span>·</span><span>${d.count ?? 0} 个对象</span></div>
            </div>
            <button type="button" class="home-more-btn" data-more-id="${esc(d.docId)}" title="更多操作" aria-label="更多操作">${moreSvg}</button>
          </div>
        </article>`;
      }).join('')}</div>`;
    }

    if (renamingId) {
      const inp = boardContainer.querySelector(`input[data-rename-id="${CSS.escape(renamingId)}"]`);
      if (inp) {
        inp.focus();
        inp.select();
        const commitRename = async () => {
          const id = renamingId;
          const next = inp.value.trim();
          renamingId = null;
          if (id && next) {
            await api.renameDoc(id, next);
            await refresh();
          } else {
            render();
          }
        };
        inp.addEventListener('keydown', e => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitRename(); }
          if (e.key === 'Escape') { e.preventDefault(); renamingId = null; render(); }
        });
        inp.addEventListener('blur', () => { if (renamingId) commitRename(); });
      }
    }

    hydrateThumbnails(list);
  }

  function closeMenu() {
    menuDocId = null;
    menuEl.hidden = true;
  }

  function openMenuAt(docId, x, y) {
    menuDocId = docId;
    $h('#homeMenuStar').textContent = starred.has(docId) ? '取消星标' : '加星标';
    menuEl.hidden = false;
    const rect = menuEl.getBoundingClientRect();
    const left = Math.min(window.innerWidth - rect.width - 10, Math.max(10, x));
    const top = Math.min(window.innerHeight - rect.height - 10, Math.max(10, y));
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;
  }

  function showDeleteConfirm(docId) {
    const doc = docs.find(d => d.docId === docId);
    pendingDeleteId = docId;
    $h('#homeConfirmText').textContent = `确定删除「${displayBoardTitle(doc?.title)}」吗？该操作会从本机资料库移除此白板（如需找回可前往“备份与恢复”）。`;
    confirmEl.hidden = false;
    $h('#homeConfirmCancel').focus();
  }

  async function refresh() {
    const list = await api.listDocs();
    const cur = api.currentDoc();
    const map = new Map(list.map(d => [d.docId, d]));
    if (cur && cur.docId) {
      const existing = map.get(cur.docId);
      map.set(cur.docId, {
        ...(existing || {}),
        docId: cur.docId,
        title: cur.title || existing?.title || '无标题白板',
        count: cur.count ?? existing?.count ?? 0,
        time: existing?.time || Date.now(),
        revision: cur.revision ?? existing?.revision ?? 0,
        ...(cur.study ? { study: cur.study } : {})
      });
    }
    docs = [...map.values()];
    render();
  }

  async function open(initialFilter) {
    isOpen = true;
    filter = initialFilter || 'recent';
    root.hidden = false;
    closeMenu();
    confirmEl.hidden = true;
    await refresh();
    api.syncUpdate?.();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    renamingId = null;
    closeMenu();
    confirmEl.hidden = true;
    root.hidden = true;
    api.onClose?.();
  }

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    searchClear.hidden = !query;
    render();
  });
  searchClear.addEventListener('click', () => {
    query = '';
    searchInput.value = '';
    searchClear.hidden = true;
    searchInput.focus();
    render();
  });
  sortSelect.addEventListener('change', () => {
    prefs.sort = sortSelect.value;
    savePrefs(prefs);
    render();
  });

  root.addEventListener('click', async ev => {
    const t = ev.target;
    if (!t.closest('#homeMenu')) closeMenu();

    const filterBtn = t.closest('[data-home-filter]');
    if (filterBtn) {
      filter = filterBtn.dataset.homeFilter;
      render();
      return;
    }

    const viewBtn = t.closest('[data-home-view]');
    if (viewBtn) {
      prefs.view = viewBtn.dataset.homeView;
      savePrefs(prefs);
      render();
      return;
    }

    if (t.closest('#homeResumeBtn')) {
      close();
      return;
    }

    const courseCatBtn = t.closest('[data-course-cat]');
    if (courseCatBtn) {
      courseCategory = courseCatBtn.dataset.courseCat;
      render();
      return;
    }

    const courseCard = t.closest('.home-course-card[data-course-attr]');
    if (courseCard) {
      const attr = courseCard.dataset.courseAttr;
      const val = courseCard.getAttribute('data-' + attr);
      close();
      await api.openCourseItem(attr, val);
      return;
    }

    const actBtn = t.closest('[data-home-act]');
    if (actBtn) {
      const act = actBtn.dataset.homeAct;
      if (act === 'new') { close(); await api.newBoard(); }
      else if (act === 'examples') { filter = 'courses'; courseCategory = 'all'; render(); }
      else if (act === 'import') { close(); api.importFile(); }
      else if (act === 'backups') { api.openBackups(); }
      else if (act === 'check-update') { await api.checkUpdate?.(); }
      else if (act === 'update-pill') { await api.handleUpdatePill?.(); }
      else if (act === 'clear-search') { query = ''; searchInput.value = ''; searchClear.hidden = true; render(); }
      return;
    }

    const starBtn = t.closest('[data-star-id]');
    if (starBtn) {
      ev.stopPropagation();
      const id = starBtn.dataset.starId;
      if (starred.has(id)) starred.delete(id); else starred.add(id);
      saveStarred(starred);
      render();
      return;
    }

    const moreBtn = t.closest('[data-more-id]');
    if (moreBtn) {
      ev.stopPropagation();
      const r = moreBtn.getBoundingClientRect();
      openMenuAt(moreBtn.dataset.moreId, r.right - 164, r.bottom + 6);
      return;
    }

    const menuAct = t.closest('[data-menu-act]');
    if (menuAct && menuDocId) {
      const id = menuDocId;
      const act = menuAct.dataset.menuAct;
      closeMenu();
      if (act === 'open') { close(); await api.openDoc(id); }
      else if (act === 'rename') { renamingId = id; render(); }
      else if (act === 'duplicate') { await api.duplicateDoc(id); await refresh(); }
      else if (act === 'star') {
        if (starred.has(id)) starred.delete(id); else starred.add(id);
        saveStarred(starred);
        render();
      }
      else if (act === 'export') { await api.exportDoc(id); }
      else if (act === 'delete') { showDeleteConfirm(id); }
      return;
    }

    if (t.closest('#homeConfirmCancel') || t === confirmEl) {
      pendingDeleteId = null;
      confirmEl.hidden = true;
      return;
    }
    if (t.closest('#homeConfirmOk') && pendingDeleteId) {
      const id = pendingDeleteId;
      pendingDeleteId = null;
      confirmEl.hidden = true;
      starred.delete(id);
      saveStarred(starred);
      await api.deleteDoc(id);
      await refresh();
      return;
    }

    const card = t.closest('[data-doc-card]');
    if (card && !t.closest('input, button')) {
      const id = card.dataset.docCard;
      close();
      await api.openDoc(id);
    }
  });

  boardContainer.addEventListener('contextmenu', ev => {
    const card = ev.target.closest('[data-doc-card]');
    if (!card) return;
    ev.preventDefault();
    openMenuAt(card.dataset.docCard, ev.clientX, ev.clientY);
  });

  window.addEventListener('keydown', ev => {
    if (!isOpen) return;
    if (ev.key === 'Escape') {
      if (!confirmEl.hidden) { pendingDeleteId = null; confirmEl.hidden = true; return; }
      if (!menuEl.hidden) { closeMenu(); return; }
      if (renamingId) { renamingId = null; render(); return; }
      if (document.activeElement === searchInput && query) {
        query = ''; searchInput.value = ''; searchClear.hidden = true; render(); return;
      }
      close();
    } else if (ev.key === '/' && document.activeElement !== searchInput && !renamingId && confirmEl.hidden) {
      ev.preventDefault();
      searchInput.focus();
    }
  });

  return { open, close, refresh, isOpen: () => isOpen };
}
