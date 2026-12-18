/* 应用入口：路由 / 主题 / 快捷新增 / Service Worker */
(function (global) {
  'use strict';

  const TABS = ['home', 'schedule', 'finance', 'works', 'me'];
  const ROUTES = {
    home: 'home', schedule: 'schedule', finance: 'finance', report: 'report',
    works: 'works', links: 'links', me: 'me'
  };

  let current = null;

  // 主题取值：auto（跟随系统，浅色为香槟金）| pink（粉色）| dark（深色）
  // 兼容旧版本存下的 'light'：当时就是默认的浅色香槟金，归一为 auto
  function normTheme(t) {
    if (t === 'pink' || t === 'dark') return t;
    return 'auto';
  }

  function applyTheme() {
    const t = normTheme(Store.settings().theme);
    const root = document.documentElement;
    if (t === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const sysDark = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches;
      const color = t === 'pink' ? '#fdf1f5' : (t === 'dark' || (t === 'auto' && sysDark) ? '#17140f' : '#faf7f2');
      meta.setAttribute('content', color);
    }
  }

  function cycleTheme() {
    const order = ['auto', 'pink', 'dark'];
    const cur = normTheme(Store.settings().theme);
    const next = order[(order.indexOf(cur) + 1) % order.length];
    Store.updateSettings({ theme: next });
    applyTheme();
    UI.toast({ auto: '跟随系统', pink: '粉色主题', dark: '深色模式' }[next]);
    if (current === 'me' && Pages.me) Pages.me.render(document.getElementById('view'));
  }

  function parseHash() {
    const h = (location.hash || '#home').replace(/^#\/?/, '');
    const name = h.split('?')[0] || 'home';
    return ROUTES[name] ? name : 'home';
  }

  function setTab(name) {
    const activeTab = TABS.indexOf(name) > -1 ? name : null;
    document.querySelectorAll('#tabbar a').forEach(a => {
      a.classList.toggle('active', a.dataset.tab === activeTab);
    });
  }

  function setFab(page) {
    const fab = document.getElementById('fab');
    if (!page || !page.fab) { fab.hidden = true; fab.onclick = null; return; }
    fab.hidden = false;
    fab.setAttribute('aria-label', page.fab.label || '新增');
    fab.onclick = () => page.fab.onClick();
  }

  function render() {
    const name = parseHash();
    current = name;
    const page = Pages[name];
    const view = document.getElementById('view');
    if (!page) { view.innerHTML = '<div class="empty">页面不存在</div>'; return; }
    setTab(name);
    setFab(page);
    try {
      page.render(view);
    } catch (e) {
      console.error(e);
      view.innerHTML = '<div class="card"><div class="empty">页面出错了：' +
        UI.esc(e.message || '未知错误') + '</div></div>';
    }
    global.scrollTo({ top: 0, behavior: 'instant' in global ? 'instant' : 'auto' });
  }

  function refresh() {
    const name = current || parseHash();
    const page = Pages[name];
    const view = document.getElementById('view');
    try {
      if (name === 'report' && Pages.report) {
        // 保留月份状态，直接重绘
      }
      if (page) page.render(view);
    } catch (e) { console.error(e); }
  }

  function boot() {
    applyTheme();
    render();

    global.addEventListener('hashchange', render);
    if (global.matchMedia) {
      const mq = global.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => applyTheme();
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }

    // 双击标签栏回到顶部
    document.querySelectorAll('#tabbar a').forEach(a => {
      a.addEventListener('click', () => {
        if (a.dataset.tab === current) global.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    // 注册 Service Worker（离线可用）
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(err => {
        console.warn('SW 注册失败', err);
      });
    }

    // 请求持久化存储，降低被系统清理的概率
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }

    // 启动后清理历史遗留的孤儿图片（只清 1 小时前、且没有被任何作品引用的），并触发云同步
    setTimeout(() => {
      if (Store.cleanupOrphanImages) {
        Store.cleanupOrphanImages(60 * 60 * 1000).catch(() => {});
      }
      if (global.Sync && global.Sync.onAppStart) {
        try { global.Sync.onAppStart(); } catch (e) { /* 忽略 */ }
      }
    }, 1500);

    // 离开前落盘
    global.addEventListener('pagehide', () => {
      try { Store.persist(); } catch (e) {}
    });
  }

  global.App = { render, refresh, applyTheme, cycleTheme };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
