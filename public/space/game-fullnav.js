(function () {
  if (window.__ltrvFullNav) return;
  window.__ltrvFullNav = true;

  var LINKS = [
    { href: '/', label: '电影' },
    { href: '/ai', label: '拥抱AI' },
    { href: '/game', label: '游戏', reload: true },
    { href: '/short', label: '短视频' },
    { href: '/comic', label: '漫画' },
    { href: '/live', label: '直播' },
    { href: '/music', label: '音乐' },
    { href: '/platform-live', label: '平台直播' },
    { href: '/github', label: 'GitHub' },
    { href: '/space', label: '探索宇宙' },
    { href: '/game/naiwa', label: '奶娃闯关', reload: true },
    { href: '/about', label: '关于' }
  ];

  var MOBILE_LINKS = [
    { href: '/', label: '电影' },
    { href: '/space', label: '探索宇宙' },
    { href: '/ai', label: '拥抱AI' },
    { href: '/game', label: '游戏', reload: true },
    { href: '/short', label: '短视频' },
    { href: '/comic', label: '漫画' },
    { href: '/live', label: '直播' },
    { href: '/music', label: '音乐' }
  ];

  function css() {
    var style = document.createElement('style');
    style.id = 'ltrv-fullnav-style';
    style.textContent = [
      '#ltrv-fn-bar{display:none;align-items:center;gap:4px;padding:6px 12px 7px;overflow-x:auto;white-space:nowrap;border-top:1px solid var(--line,rgba(148,163,184,.22));background:linear-gradient(90deg,color-mix(in srgb,var(--surface,#fff) 90%,#38bdf8 10%),var(--surface,#fff));scrollbar-width:none;-webkit-overflow-scrolling:touch}',
      '#ltrv-fn-bar::-webkit-scrollbar{display:none}',
      '@media (min-width:768px) and (max-width:1023px){#ltrv-fn-bar{display:flex}}',
      '.ltrv-fn-link{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;height:30px;padding:0 11px;border-radius:999px;font-size:13px;font-weight:500;line-height:1;color:var(--muted,#64748b);text-decoration:none;transition:all .16s ease;border:1px solid transparent}',
      '.ltrv-fn-link:hover{color:var(--accent,#2563eb);background:var(--hover,rgba(148,163,184,.14))}',
      '.ltrv-fn-link.is-active{color:var(--accent,#2563eb);background:color-mix(in srgb,var(--accent,#2563eb) 12%,transparent);border-color:color-mix(in srgb,var(--accent,#2563eb) 26%,transparent)}',
      '#ltrv-fn-dock{display:none;position:fixed;left:0;right:0;bottom:0;z-index:46;padding:6px 8px calc(6px + env(safe-area-inset-bottom,0px));background:rgba(10,18,34,.84);backdrop-filter:blur(18px) saturate(140%);-webkit-backdrop-filter:blur(18px) saturate(140%);border-top:1px solid rgba(148,163,184,.22);box-shadow:0 -8px 28px rgba(2,8,23,.28)}',
      '#ltrv-fn-dock-inner{display:flex;align-items:center;gap:4px}',
      '#ltrv-fn-dock-links{display:flex;align-items:center;gap:2px;flex:1;min-width:0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}',
      '#ltrv-fn-dock-links::-webkit-scrollbar{display:none}',
      '#ltrv-fn-dock-fixed{display:flex;align-items:center;gap:2px;flex:0 0 auto;padding-left:2px;border-left:1px solid rgba(148,163,184,.18)}',
      '.ltrv-fn-dock-item{flex:1 0 42px;min-width:42px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:6px 2px 5px;border-radius:12px;color:#94a3b8;text-decoration:none;font-size:10px;font-weight:500;line-height:1.1;transition:all .16s ease;white-space:nowrap}',
      '#ltrv-fn-dock-fixed .ltrv-fn-dock-item{flex:0 0 46px;width:46px;min-width:46px;padding-left:0;padding-right:0}',
      '.ltrv-fn-dock-item svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
      '.ltrv-fn-dock-item.is-active{color:#7dd3fc;background:rgba(56,189,248,.13)}',
      '.ltrv-fn-dock-item:active{transform:scale(.94)}',
      '@media (max-width:767px){#ltrv-fn-dock{display:block}body{padding-bottom:calc(64px + env(safe-area-inset-bottom,0px))}}',
      '#ltrv-fn-sheet-mask{display:none;position:fixed;inset:0;z-index:2147482100;background:rgba(2,8,23,.62);backdrop-filter:blur(4px)}',
      '#ltrv-fn-sheet-mask.on{display:block}',
      '#ltrv-fn-sheet{display:block;position:absolute;left:0;right:0;bottom:0;max-height:82vh;overflow:auto;padding:16px 14px calc(20px + env(safe-area-inset-bottom,0px));border-radius:22px 22px 0 0;background:linear-gradient(180deg,#111c34,#0b1426);border-top:1px solid rgba(148,163,184,.26);box-shadow:0 -18px 50px rgba(2,8,23,.55);color:#e2e8f0}',
      '#ltrv-fn-sheet h4{margin:0 0 12px;text-align:center;font-size:14px;font-weight:600;color:#f1f5f9}',
      '#ltrv-fn-sheet-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}',
      '#ltrv-fn-sheet-grid a{display:flex;align-items:center;justify-content:center;min-height:44px;padding:8px;border-radius:12px;background:rgba(148,163,184,.1);border:1px solid rgba(148,163,184,.16);color:#e2e8f0;font-size:13px;text-decoration:none}',
      '#ltrv-fn-sheet-grid a.is-active{color:#7dd3fc;border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.14)}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function iconFor(href) {
    var p = {
      '/': 'M4 6h16M4 12h16M4 18h16',
      '/ai': 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z',
      '/game': 'M7 8h10a5 5 0 015 5v1a4 4 0 01-7.2 2.4L14 15h-4l-.8 1.4A4 4 0 012 14v-1a5 5 0 015-5zM7 11v3M5.5 12.5h3M16 11.5h.01M18 13.5h.01',
      '/short': 'M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM10 9l5 3-5 3V9z',
      '/comic': 'M4 5h16v14H4zM8 5v14M4 10h16M12 10v9',
      '/live': 'M12 8a3 3 0 100 6 3 3 0 000-6zM6.5 6.5a8 8 0 000 11M17.5 6.5a8 8 0 010 11M3.8 3.8a12 12 0 000 16.4M20.2 3.8a12 12 0 010 16.4',
      '/music': 'M9 18V6l10-2v12M9 10l10-2M9 18a3 3 0 11-3-3 3 3 0 013 3zM19 16a3 3 0 11-3-3 3 3 0 013 3z',
      '/space': 'M12 3c3.4 2.4 5 5.8 5 9l2.2 3.2-3.2-1.2c-1.2 1.7-2.7 3-4 3.8-1.3-.8-2.8-2.1-4-3.8l-3.2 1.2L7 12c0-3.2 1.6-6.6 5-9zM12 9a1.8 1.8 0 100 3.6 1.8 1.8 0 000-3.6z'
    };
    return p[href] || 'M12 5v14M5 12h14';
  }

  function isActive(href) {
    var p = location.pathname;
    if (href === '/') return p === '/';
    return p === href || p.indexOf(href + '/') === 0;
  }

  function createLink(item, cls) {
    var a = document.createElement('a');
    a.href = item.href;
    a.className = cls + (isActive(item.href) ? ' is-active' : '');
    a.textContent = item.label;
    if (item.reload) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        window.location.href = item.href;
      });
    }
    return a;
  }

  function buildBar() {
    if (document.getElementById('ltrv-fn-bar')) return;
    var header = document.querySelector('header');
    if (!header) return;
    var bar = document.createElement('div');
    bar.id = 'ltrv-fn-bar';
    bar.setAttribute('aria-label', 'LibreTV 快捷入口');
    LINKS.forEach(function (item) {
      bar.appendChild(createLink(item, 'ltrv-fn-link'));
    });
    header.appendChild(bar);
  }

  function ensureDesktopMusic() {
    if (window.innerWidth < 1024) return;
    var nav = null;
    var navs = document.querySelectorAll('header nav');
    for (var i = 0; i < navs.length; i++) {
      if (navs[i].querySelector('a[href="/about"]') || navs[i].querySelector('a[href="/ai"]')) { nav = navs[i]; break; }
    }
    if (!nav || nav.querySelector('a[href="/music"]')) return;
    var about = nav.querySelector('a[href="/about"]');
    var a = document.createElement('a');
    a.href = '/music';
    a.textContent = '音乐';
    a.className = 'shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-md text-sm transition-colors text-muted hover:text-content';
    if (about && about.parentNode === nav) nav.insertBefore(a, about);
    else nav.appendChild(a);
  }

  function buildDock() {
    if (document.getElementById('ltrv-fn-dock')) return;
    var dock = document.createElement('nav');
    dock.id = 'ltrv-fn-dock';
    dock.setAttribute('aria-label', '手机底部导航');
    var inner = document.createElement('div');
    inner.id = 'ltrv-fn-dock-inner';
    var linksWrap = document.createElement('div');
    linksWrap.id = 'ltrv-fn-dock-links';
    MOBILE_LINKS.forEach(function (item) {
      var a = document.createElement('a');
      a.href = item.href;
      a.className = 'ltrv-fn-dock-item' + (isActive(item.href) ? ' is-active' : '');
      a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + iconFor(item.href) + '"/></svg><span>' + item.label + '</span>';
      if (item.reload) {
        a.addEventListener('click', function (e) {
          e.preventDefault();
          window.location.href = item.href;
        });
      }
      linksWrap.appendChild(a);
    });
    inner.appendChild(linksWrap);
    var fixed = document.createElement('div');
    fixed.id = 'ltrv-fn-dock-fixed';
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'ltrv-fn-dock-item';
    more.style.border = '0';
    more.style.background = 'transparent';
    more.style.fontFamily = 'inherit';
    more.style.cursor = 'pointer';
    more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg><span>更多</span>';
    more.addEventListener('click', openSheet);
    fixed.appendChild(more);
    var account = document.createElement('button');
    account.type = 'button';
    account.id = 'ltrv-fn-dock-account';
    account.className = 'ltrv-fn-dock-item';
    account.setAttribute('aria-label', '我的账号');
    account.style.border = '0';
    account.style.background = 'transparent';
    account.style.fontFamily = 'inherit';
    account.style.cursor = 'pointer';
    account.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/></svg><span>我的</span>';
    account.addEventListener('click', function () {
      if (typeof window.__ltrvOpenAccount === 'function') {
        window.__ltrvOpenAccount();
        return;
      }
      if (typeof window.__ltrvOpenLogin === 'function') {
        window.__ltrvOpenLogin();
        return;
      }
      var loginBtn = null;
      var btns = document.querySelectorAll('header button');
      for (var i = 0; i < btns.length; i++) {
        var txt = (btns[i].textContent || '').trim();
        var al = btns[i].getAttribute('aria-label') || '';
        if (txt === '登录' || al.indexOf('登录') === 0) { loginBtn = btns[i]; break; }
      }
      if (loginBtn) loginBtn.click();
      else window.location.href = '/?auth=login';
    });
    fixed.appendChild(account);
    inner.appendChild(fixed);
    dock.appendChild(inner);
    document.body.appendChild(dock);
    buildSheet();
  }

  function buildSheet() {
    if (document.getElementById('ltrv-fn-sheet-mask')) return;
    var mask = document.createElement('div');
    mask.id = 'ltrv-fn-sheet-mask';
    var sheet = document.createElement('div');
    sheet.id = 'ltrv-fn-sheet';
    sheet.innerHTML = '<h4>全部模块</h4><div id="ltrv-fn-sheet-grid"></div>';
    var grid = sheet.querySelector('#ltrv-fn-sheet-grid');
    LINKS.forEach(function (item) {
      var a = document.createElement('a');
      a.href = item.href;
      a.textContent = item.label;
      if (isActive(item.href)) a.className = 'is-active';
      if (item.reload) {
        a.addEventListener('click', function (e) {
          e.preventDefault();
          window.location.href = item.href;
        });
      }
      grid.appendChild(a);
    });
    mask.appendChild(sheet);
    mask.addEventListener('click', function (e) {
      if (e.target === mask) mask.classList.remove('on');
    });
    document.body.appendChild(mask);
  }

  function openSheet() {
    var mask = document.getElementById('ltrv-fn-sheet-mask');
    if (mask) mask.classList.add('on');
  }

  function init() {
    css();
    buildBar();
    buildDock();
    ensureDesktopMusic();
    var scheduled = false;
    function retry() {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(function () {
        scheduled = false;
        buildBar();
        buildDock();
        ensureDesktopMusic();
      });
    }
    try {
      var mo = new MutationObserver(retry);
      if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
    window.addEventListener('resize', ensureDesktopMusic);
    retry();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();