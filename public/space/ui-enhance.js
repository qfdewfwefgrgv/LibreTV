(function () {
  if (window.__ltrvUiEnhance) return;
  window.__ltrvUiEnhance = true;

    var CATS = [
    { label: '电影', href: '/?cat=movie&tag=%E7%83%AD%E9%97%A8', cat: 'movie', tag: '热门', def: true, icon: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4' },
    { label: '剧集', href: '/?cat=tv&tag=%E7%83%AD%E9%97%A8', cat: 'tv', tag: '热门', icon: 'M3 6h18v12H3zM8 21h8M12 3v3' },
    { label: '最新上架', href: '/?cat=movie&tag=%E6%9C%80%E6%96%B0', cat: 'movie', tag: '最新', icon: 'M12 5v7l4 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z' },
    { label: '经典老片', href: '/?cat=movie&tag=%E7%BB%8F%E5%85%B8', cat: 'movie', tag: '经典', icon: 'M4 5h16v14H4zM8 9h8M8 13h8M8 17h5' },
    { label: '豆瓣高分', href: '/?cat=movie&tag=%E8%B1%86%E7%93%A3%E9%AB%98%E5%88%86', cat: 'movie', tag: '豆瓣高分', icon: 'M12 3l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.4l6-.9L12 3z' },
    { label: '冷门佳片', href: '/?cat=movie&tag=%E5%86%B7%E9%97%A8%E4%BD%B3%E7%89%87', cat: 'movie', tag: '冷门佳片', icon: 'M20.5 13.5A8.5 8.5 0 1110.5 3.5a7 7 0 0010 10z' },
    { label: '华语', href: '/?cat=movie&tag=%E5%8D%8E%E8%AF%AD', cat: 'movie', tag: '华语', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18' },
    { label: '欧美', href: '/?cat=movie&tag=%E6%AC%A7%E7%BE%8E', cat: 'movie', tag: '欧美', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4' },
    { label: '韩国电影', href: '/?cat=movie&tag=%E9%9F%A9%E5%9B%BD', cat: 'movie', tag: '韩国', icon: 'M4 12h16M9 7l-5 5 5 5M15 7l5 5-5 5' },
    { label: '日本电影', href: '/?cat=movie&tag=%E6%97%A5%E6%9C%AC', cat: 'movie', tag: '日本', icon: 'M12 4l3 5-3 5-3-5zM7 17h10M9 20h6' },
    { label: '动画电影', href: '/?cat=movie&tag=%E5%8A%A8%E7%94%BB', cat: 'movie', tag: '动画', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 10h.01M15 10h.01M8.5 14.5c1 1 2.2 1.5 3.5 1.5s2.5-.5 3.5-1.5' },
    { label: '漫威', href: '/?cat=movie&tag=%E6%BC%AB%E5%A8%81', cat: 'movie', tag: '漫威', icon: 'M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6l8-3z' },
    { label: 'DC', href: '/?cat=movie&tag=DC', cat: 'movie', tag: 'DC', icon: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z' },
    { label: '国产剧', href: '/?cat=tv&tag=%E5%9B%BD%E4%BA%A7%E5%89%A7', cat: 'tv', tag: '国产剧', icon: 'M3 6h18v12H3zM8 21h8M12 3v3' },
    { label: '港剧', href: '/?cat=tv&tag=%E6%B8%AF%E5%89%A7', cat: 'tv', tag: '港剧', icon: 'M4 5h16v14H4zM8 9h8M8 13h8M8 17h5' },
    { label: '美剧', href: '/?cat=tv&tag=%E7%BE%8E%E5%89%A7', cat: 'tv', tag: '美剧', icon: 'M12 3l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.4l6-.9L12 3z' },
    { label: '英剧', href: '/?cat=tv&tag=%E8%8B%B1%E5%89%A7', cat: 'tv', tag: '英剧', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18' },
    { label: '韩剧', href: '/?cat=tv&tag=%E9%9F%A9%E5%89%A7', cat: 'tv', tag: '韩剧', icon: 'M12 20s-7-4.5-7-9A4 4 0 0112 8.5 4 4 0 0119 11c0 4.5-7 9-7 9z' },
    { label: '日剧', href: '/?cat=tv&tag=%E6%97%A5%E5%89%A7', cat: 'tv', tag: '日剧', icon: 'M4 5h16v14H4zM8 9h8M8 13h8M8 17h5' },
    { label: '日漫', href: '/?cat=tv&tag=%E6%97%A5%E6%9C%AC%E5%8A%A8%E7%94%BB', cat: 'tv', tag: '日本动画', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 10h.01M15 10h.01M8.5 14.5c1 1 2.2 1.5 3.5 1.5s2.5-.5 3.5-1.5' },
    { label: '纪录片', href: '/?cat=tv&tag=%E7%BA%AA%E5%BD%95%E7%89%87', cat: 'tv', tag: '纪录片', icon: 'M4 5h16v14H4zM8 9h8M8 13h8M8 17h5' },
    { label: '综艺', href: '/?cat=tv&tag=%E7%BB%BC%E8%89%BA', cat: 'tv', tag: '综艺', icon: 'M12 3a3 3 0 013 3v6a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3M8 21h8' },
    { label: '恐怖片', href: '/?s=%E6%81%90%E6%80%96#search', icon: 'M7 11a5 5 0 0110 0v8.5l-2.5-1.7-2.5 1.7-2.5-1.7L7 19.5zM10 10.5h.01M14 10.5h.01' },
    { label: '动作片', href: '/?s=%E5%8A%A8%E4%BD%9C#search', icon: 'M13.5 3L6 13.5h5L10 21l7.5-10.5h-5z' },
    { label: '喜剧片', href: '/?s=%E5%96%9C%E5%89%A7#search', icon: 'M6 6h12v5a6 6 0 01-12 0zM9.5 10h.01M14.5 10h.01' },
    { label: '爱情片', href: '/?s=%E7%88%B1%E6%83%85#search', icon: 'M12 20s-7-4.5-7-9A4 4 0 0112 8.5 4 4 0 0119 11c0 4.5-7 9-7 9z' },
    { label: '科幻片', href: '/?s=%E7%A7%91%E5%B9%BB#search', icon: 'M12 3.5c3 3.2 4.2 7 4.2 10.2L12 18l-4.2-4.3C7.8 10.5 9 6.7 12 3.5zM7.5 16.5L5 20.5M16.5 16.5L19 20.5' },
    { label: '悬疑推理', href: '/?s=%E6%82%AC%E7%96%91#search', icon: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16.2 16.2L21 21' },
    { label: '战争片', href: '/?s=%E6%88%98%E4%BA%89#search', icon: 'M12 3.5v8M8 6.5l4 5 4-5M5.5 15.5h13M7 19.5h10' },
    { label: '动漫剧集', href: '/?s=%E5%8A%A8%E6%BC%AB#search', icon: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 10h.01M15 10h.01M8.5 14.5c1 1 2.2 1.5 3.5 1.5s2.5-.5 3.5-1.5' },
    { label: '短剧速看', href: '/short', icon: 'M4.5 6.5h15v11h-15zM10.5 9.8l4 2.2-4 2.2z' },
    { label: '漫画', href: '/comic', icon: 'M4.5 5.5h7a2 2 0 012 2v11a2 2 0 00-2-2h-7zM19.5 5.5h-7a2 2 0 00-2 2v11a2 2 0 012-2h7z' },
    { label: '音乐', href: '/music', icon: 'M9.5 18V6.5l10-2V16M9.5 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM19.5 16a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z' },
    { label: '电视直播', href: '/live', icon: 'M12 12h.01M8.6 8.6a4.8 4.8 0 000 6.8M15.4 8.6a4.8 4.8 0 010 6.8M5.6 5.6a9 9 0 000 12.8M18.4 5.6a9 9 0 010 12.8' },
    { label: '平台直播', href: '/platform-live', icon: 'M3 6h18v12H3zM8 21h8M12 3v3' }
  ];

  var HOT_WORDS = ['海贼王', '火影忍者', '漫威', '哪吒', '庆余年', '流浪地球', '繁花', '甄嬛传', '斗罗大陆', '三体'];
  var LS_SEARCH = 'ltrv:search-history:v1';
  var LS_FAV = 'ltrv:favorites:v1';
  var LS_RECENT = 'ltrv:recent:v1';

  function readArray(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function writeArray(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function timeLabel(ts) {
    var d = Date.now() - (ts || 0);
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    if (d < 86400000 * 30) return Math.floor(d / 86400000) + ' 天前';
    try { return new Date(ts).toLocaleDateString('zh-CN'); } catch (e) { return ''; }
  }

  function toast(msg) {
    var el = document.getElementById('ltrv-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ltrv-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(el.__timer);
    el.__timer = setTimeout(function () { el.classList.remove('on'); }, 2200);
  }

  function recordSearch(q) {
    q = String(q || '').trim().slice(0, 100);
    if (!q) return;
    var list = readArray(LS_SEARCH).filter(function (x) { return x !== q; });
    list.unshift(q);
    writeArray(LS_SEARCH, list.slice(0, 12));
  }

  function currentVideo() {
    if (location.pathname !== '/watch') return null;
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { params = null; }
    var title = params ? (params.get('title') || '') : '';
    if (!title) title = (document.title || '').replace(/\s*[-|—]\s*LibreTV.*$/i, '').trim() || '正在播放';
    return { title: title.slice(0, 90), href: location.pathname + location.search, time: Date.now() };
  }
  var lastRouteKey = location.pathname + location.search;

  function recordRecent() {
    var cur = currentVideo();
    if (!cur) return;
    lastRouteKey = location.pathname + location.search;
    var list = readArray(LS_RECENT).filter(function (x) { return x && x.href !== cur.href; });
    list.unshift(cur);
    writeArray(LS_RECENT, list.slice(0, 20));
  }
  function isFavorite(href) {
    return readArray(LS_FAV).some(function (x) { return x && x.href === href; });
  }

  /* 播放页可见的「☆ 收藏 / ★ 已收藏」按钮：点一下即收藏/取消，不再需要先点星形按钮进弹层 */
  function toggleCurrentFavorite() {
    var cur = currentVideo();
    if (!cur) return;
    var list = readArray(LS_FAV);
    var added = list.some(function (x) { return x && x.href === cur.href; });
    if (added) {
      list = list.filter(function (x) { return x && x.href !== cur.href; });
      toast('已取消收藏');
    } else {
      list = list.filter(function (x) { return x && x.href !== cur.href; });
      list.unshift({ title: cur.title, href: cur.href, time: Date.now() });
      list = list.slice(0, 50);
      toast('已收藏到我的片单');
    }
    writeArray(LS_FAV, list);
    var lm = document.getElementById('ltrv-lib-modal');
    if (lm && lm.classList.contains('on')) renderLibrary('fav');
    syncTopState();
  }

  /* 登录态：收藏只对已登录用户出现（与 React 侧 useAuth().verified 同口径，
     取 /api/auth 的 verified+user）。null=尚未知，异步查一次后缓存。 */
  var AUTH_OK = null;
  function checkAuth(cb) {
    fetch('/api/auth', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { AUTH_OK = !!(j && j.verified && j.user); if (cb) cb(AUTH_OK); })
      .catch(function () { AUTH_OK = false; if (cb) cb(false); });
  }
  function openInPageLogin() {
    if (typeof window.__ltrvOpenLogin === 'function') {
      window.__ltrvOpenLogin();
      return;
    }
    var loginBtn = findNativeButton('登录', true);
    if (loginBtn) {
      reactClick(loginBtn);
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent('libretv:open-login'));
    } catch (e) {}
    if (!document.querySelector('[role="dialog"][aria-label*="登录"]')) {
      location.href = '/?auth=login';
    }
  }
  window.addEventListener('libretv:auth-changed', function (e) {
    var d = e && e.detail ? e.detail : null;
    AUTH_OK = !!(d && d.verified);
    if (AUTH_OK) ensureWatchFav();
    else dropWatchFav();
    refreshAccountButton();
    var am = document.getElementById('ltrv-account-modal');
    if (am && am.classList.contains('on')) refreshAccountModal();
  });
  window.addEventListener('pageshow', function (e) {
    if (e && e.persisted) {
      AUTH_OK = null;
      checkAuth(function (ok) {
        if (ok) ensureWatchFav();
        else dropWatchFav();
      });
      refreshAccountButton();
    }
  });
  function dropWatchFav() {
    var els = document.querySelectorAll('.ltrv-watch-fav');
    for (var i = 0; i < els.length; i++) els[i].parentNode.removeChild(els[i]);
  }

  function ensureWatchFav() {
    if (!currentVideo()) return;
    if (AUTH_OK === false) { dropWatchFav(); return; }
    if (AUTH_OK === null) { checkAuth(function (ok) { if (ok) ensureWatchFav(); }); return; }
    var head = document.querySelector('.watch-header .watch-head-actions');
    if (head) {
      /* 如果 React 已经渲染了原生「收藏 / 已收藏」按钮，直接复用它，不再重复插入第二颗星形按钮 */
      var hasNativeFav = false;
      var hBtns = head.querySelectorAll('button');
      for (var i = 0; i < hBtns.length; i++) {
        var b0 = hBtns[i];
        if (b0.classList.contains('ltrv-watch-fav')) continue;
        var t0 = (b0.getAttribute('data-ltrv-label') || b0.textContent || '').trim();
        if (b0.hasAttribute('aria-pressed') || /收藏/.test(t0)) { hasNativeFav = true; break; }
      }
      if (hasNativeFav) {
        var dup = head.querySelector('.ltrv-watch-fav');
        if (dup && dup.parentNode) dup.parentNode.removeChild(dup);
      } else if (!head.querySelector('.ltrv-watch-fav')) {
        var b = document.createElement('button');
        b.type = 'button';
        b.id = 'ltrv-watch-fav';
        b.className = 'btn-ghost btn-sm whitespace-nowrap ltrv-watch-fav';
        b.addEventListener('click', toggleCurrentFavorite);
        head.appendChild(b);
      }
    }
    var mob = document.querySelector('.watch-mobile-actions');
    if (mob) {
      var hasMobNativeFav = false;
      var mBtns = mob.querySelectorAll('button');
      for (var j = 0; j < mBtns.length; j++) {
        var mb = mBtns[j];
        if (mb.classList.contains('ltrv-watch-fav')) continue;
        var mt = (mb.textContent || '').trim();
        if (mb.hasAttribute('aria-pressed') || /收藏/.test(mt)) { hasMobNativeFav = true; break; }
      }
      if (hasMobNativeFav) {
        var mdup = mob.querySelector('.ltrv-watch-fav');
        if (mdup && mdup.parentNode) mdup.parentNode.removeChild(mdup);
      } else if (!mob.querySelector('.ltrv-watch-fav')) {
        var m = document.createElement('button');
        m.type = 'button';
        m.id = 'ltrv-watch-fav-m';
        m.className = 'btn-ghost btn-sm flex-1 justify-center whitespace-nowrap ltrv-watch-fav';
        m.style.minHeight = '36px';
        m.addEventListener('click', toggleCurrentFavorite);
        mob.appendChild(m);
      }
    }
    syncWatchFav();
  }

  var WB_ICON = {
    refresh: 'M21 12a9 9 0 11-2.64-6.36M21 3v6h-6',
    download: 'M12 3v12M7.5 10.5L12 15l4.5-4.5M4 20h16',
    switch: 'M7 4L3 8l4 4M3 8h13M17 20l4-4-4-4M21 16H8',
    star: 'M12 3l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.4l6-.9L12 3z'
  };

  function syncWatchFav() {
    var cur = currentVideo();
    var on = !!(cur && isFavorite(cur.href));
    var els = document.querySelectorAll('.ltrv-watch-fav');
    for (var i = 0; i < els.length; i++) {
      var b = els[i];
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var tip = on ? '点击取消收藏' : '收藏到我的片单';
      if (b.title !== tip) b.title = tip;
      b.setAttribute('aria-label', tip);
      b.setAttribute('data-ltrv-ico', 'star');
      if (!b.querySelector('svg')) b.innerHTML = iconSvg('<path d="' + WB_ICON.star + '"/>', 'ltrv-ico');
    }
  }

  /* 播放页顶栏：刷新 | 下载 | 切换资源 | 收藏，统一小图标胶囊；手机端重复的一行操作键去掉 */
  function wbIconize(btn, key, tip) {
    if (!btn) return;
    if (!btn.getAttribute('data-ltrv-ico')) {
      var txt = (btn.textContent || '').trim().slice(0, 20);
      if (txt) btn.setAttribute('data-ltrv-label', txt);
      btn.setAttribute('data-ltrv-ico', key);
    }
    var label = tip || btn.getAttribute('data-ltrv-label') || '';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    if (!btn.querySelector('svg')) btn.innerHTML = iconSvg('<path d="' + WB_ICON[key] + '"/>', 'ltrv-ico');
  }

  function wbRefreshClick(btn) {
    btn.classList.add('ltrv-spin');
    toast('刷新中…');
    setTimeout(function () {
      try { location.reload(); } catch (e) {}
    }, 120);
  }

  function ensureWatchBar() {
    if (!document.getElementById('ltrv-wb-style')) {
      var st = document.createElement('style');
      st.id = 'ltrv-wb-style';
      st.textContent = [
        /* 仅在桌面/平板(>=640px)把操作栏收成紧凑图标胶囊；手机端(<640px)留在播放器下方，防止顶栏超宽横向溢出 */
        '@media (min-width:640px){.watch-header .watch-head-actions.ltrv-iconbar{display:flex!important;gap:6px}}',
        '@media (max-width:639px){.watch-header{max-width:calc(100vw - 16px)!important;overflow:hidden!important;box-sizing:border-box!important}.watch-header .watch-header-inner{overflow:hidden!important;min-width:0!important}.watch-header .watch-head-actions.ltrv-iconbar{display:none!important}.watch-mobile-actions{display:grid!important}}',
        '.watch-header .watch-head-actions.ltrv-iconbar .btn-ghost{height:30px;min-width:30px;padding:0 8px;display:inline-flex;align-items:center;justify-content:center;font-size:0;line-height:0;border-radius:999px;background:rgba(120,132,152,.15);border:1px solid rgba(120,132,152,.22);backdrop-filter:blur(6px);transition:background .15s ease}',
        '.watch-header .watch-head-actions.ltrv-iconbar .btn-ghost:hover{background:rgba(120,132,152,.28)}',
        '.watch-header .watch-head-actions.ltrv-iconbar svg.ltrv-ico{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}',
        '.watch-header .watch-head-actions.ltrv-iconbar .btn-ghost.is-on svg.ltrv-ico,.watch-header .watch-head-actions.ltrv-iconbar .btn-ghost[aria-pressed="true"] svg.ltrv-ico{fill:currentColor}',
        '.watch-header .watch-head-actions.ltrv-iconbar .btn-ghost[aria-pressed="true"]{color:#fbbf24!important;border-color:rgba(251,191,36,.55)!important;background:rgba(251,191,36,.12)!important}',
        '.watch-header .watch-head-actions.ltrv-iconbar .ltrv-spin svg.ltrv-ico{animation:ltrv-wb-spin .7s linear}',
        '@keyframes ltrv-wb-spin{to{transform:rotate(360deg)}}',
        /* 桌面端操作行已有刷新图标，隐藏 top-nav 里重复的刷新；手机端保留 top-nav 的刷新 */
        '@media (min-width:640px){body .watch-header #ltrv-top-nav #ltrv-refresh-btn{display:none!important}}',
        '@media (max-width:639px){body .watch-header #ltrv-top-nav #ltrv-fav-btn{display:none!important}}'
      ].join('\n');
      document.head.appendChild(st);
    }

    var head = document.querySelector('.watch-header .watch-head-actions');
    if (!head) return;
    head.classList.add('ltrv-iconbar');

    /* 刷新按钮：顶栏没有这个入口，补一个，放在行首 */
    var rf = document.getElementById('ltrv-watch-refresh');
    if (!rf) {
      rf = document.createElement('button');
      rf.type = 'button';
      rf.id = 'ltrv-watch-refresh';
      rf.className = 'btn-ghost btn-sm ltrv-wb-btn';
      rf.addEventListener('click', function () { wbRefreshClick(rf); });
      head.insertBefore(rf, head.firstChild);
    } else if (rf.parentNode !== head) {
      head.insertBefore(rf, head.firstChild);
    }
    wbIconize(rf, 'refresh', '刷新当前播放');

    /* 原有按钮：下载 / 收藏 / 切换资源，保持 React 节点不变并补齐对应图标，避免出现空白按键 */
    var kids = head.querySelectorAll('button');
    for (var i = 0; i < kids.length; i++) {
      var b = kids[i];
      if (b === rf || b.classList.contains('ltrv-watch-fav')) continue;
      var label = (b.getAttribute('data-ltrv-label') || b.textContent || '').trim();
      if (/下载/.test(label)) wbIconize(b, 'download', '下载本集');
      else if (/收藏/.test(label) || b.hasAttribute('aria-pressed')) {
        var pressed = b.getAttribute('aria-pressed') === 'true';
        b.classList.toggle('is-on', pressed);
        wbIconize(b, 'star', pressed ? '已收藏（点击取消）' : '收藏影片');
      } else if (/切换|资源|线路/.test(label)) wbIconize(b, 'switch', '切换资源');
      else if (label && !b.querySelector('svg')) {
        b.title = label;
        b.setAttribute('aria-label', label);
      }
    }

    /* 手机端保留播放器下方的操作栏，不再隐藏 */
    var mob = document.querySelectorAll('.watch-mobile-actions.ltrv-off');
    for (var k = 0; k < mob.length; k++) mob[k].classList.remove('ltrv-off');
  }

  function addStyle() {
    if (document.getElementById('ltrv-ui-style')) return;
    var style = document.createElement('style');
    style.id = 'ltrv-ui-style';
    style.textContent = [
      /* 顶栏返回/首页/片单/工具按钮 */
      '#ltrv-top-nav{display:inline-flex;align-items:center;gap:2px;flex:0 0 auto;margin-right:0;padding:3px;border-radius:13px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12)}',
      '.ltrv-top-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;height:32px;min-width:32px;padding:0 5px;border:0;border-radius:9px;background:transparent;color:rgba(230,238,251,.86);font:500 12px/1 inherit;cursor:pointer;transition:background .16s ease,color .16s ease,transform .2s cubic-bezier(.22,1,.36,1);white-space:nowrap;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transform-origin:center}',
      '.ltrv-top-btn:hover{color:#fff;background:rgba(255,255,255,.16);transform:scale(1.12)}',
      '.ltrv-top-btn:focus-visible{outline:2px solid #60a5fa;outline-offset:2px}',
      '.ltrv-top-btn:active{transform:scale(.88)}',
      '.ltrv-top-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:0 0 auto}',
      '.ltrv-top-btn .ltrv-top-label{display:none}',
      '.ltrv-top-btn.is-active{color:#93c5fd;background:rgba(59,130,246,.22)}',
      '.ltrv-watch-fav.is-on{color:#fbbf24!important;border-color:rgba(251,191,36,.55)!important;background:rgba(251,191,36,.12)!important}',
      /* 顶栏统一为深色磨砂悬浮胶囊；快捷按钮并入顶栏，避免出现第二条悬浮栏 */
      'header.glass{top:10px!important;margin:10px 12px 0!important;border-radius:18px!important;border:1px solid rgba(255,255,255,.14)!important;background:rgba(8,14,28,.68)!important;box-shadow:0 12px 36px rgba(2,8,23,.28)!important;backdrop-filter:blur(20px) saturate(160%)!important;-webkit-backdrop-filter:blur(20px) saturate(160%)!important;color:#e6eefb}',
      'header.glass > div{height:54px!important;max-width:1360px!important;gap:6px!important;padding-left:12px!important;padding-right:12px!important}',
      'header.glass > div > div.flex-1{display:none!important}',
      'header.glass button,header.glass a{color:rgba(230,238,251,.84)!important}',
      'header.glass button:hover,header.glass a:hover{color:#fff!important}',
      'header.glass button:hover{background:rgba(255,255,255,.10)!important}',
      /* 顶栏内弹出的主题下拉菜单（更多导航、分类、用户菜单、搜索历史）恢复高对比度文字与悬停态 */
      'header.glass .bg-surface,header.glass .bg-surface-raised{color:rgb(var(--c-content))!important}',
      'header.glass .bg-surface a,header.glass .bg-surface button,header.glass .bg-surface-raised a,header.glass .bg-surface-raised button{color:rgb(var(--c-content))!important}',
      'header.glass .bg-surface a:hover,header.glass .bg-surface button:hover,header.glass .bg-surface-raised a:hover,header.glass .bg-surface-raised button:hover{color:rgb(var(--c-accent))!important;background:rgb(var(--c-hover))!important}',
      'header.glass .bg-surface button[class*="hover:text-danger"]:hover,header.glass .bg-surface-raised button[class*="hover:text-danger"]:hover{color:rgb(var(--c-danger))!important}',
      'header.glass nav{gap:2px!important;margin-left:auto!important;min-width:0}',
      'header.glass nav > a{color:rgba(230,238,251,.76)!important;border-radius:9px;padding:6px 9px!important;font-size:13px!important;line-height:1.2}',
      'header.glass nav > a:hover{color:#fff!important;background:rgba(255,255,255,.12)!important}',
      'header.glass nav > a[class*="bg-hover"]{color:#fff!important;background:rgba(255,255,255,.16)!important}',
      'header.glass input{background:rgba(255,255,255,.94)!important;color:#0f172a!important;border-color:rgba(255,255,255,.35)!important;box-shadow:0 2px 12px rgba(2,8,23,.18)!important}',
      'header.glass #ltrv-top-nav{margin-left:0!important;margin-right:0!important}',
      'header.glass #ltrv-top-nav .ltrv-top-btn{color:rgba(230,238,251,.86)!important}',
      'header.glass #ltrv-top-nav .ltrv-top-btn:hover{color:#fff!important;background:rgba(255,255,255,.16)!important}',
      'header.glass #ltrv-top-nav .ltrv-top-btn.is-active{color:#93c5fd!important;background:rgba(59,130,246,.24)!important}',
      /* 顶部快捷按钮悬浮容器保留给旧页面兼容，但不再显示 */
      '#ltrv-quick-float{display:none!important}',
      /* 原生顶栏按钮恢复悬停伸缩反馈 */
      '@media (hover:hover) and (pointer:fine){header button[aria-label="切换壁纸"],header button[aria-label="刷新页面"],header button[aria-label^="切换主题"],header button[aria-label="观看历史"],header button[aria-label="下载管理"],header button[aria-label="设置"]{transition:transform .2s cubic-bezier(.22,1,.36,1),background-color .16s ease,color .16s ease}header button[aria-label="切换壁纸"]:hover,header button[aria-label="刷新页面"]:hover,header button[aria-label^="切换主题"]:hover,header button[aria-label="观看历史"]:hover,header button[aria-label="下载管理"]:hover,header button[aria-label="设置"]:hover{transform:scale(1.08)}header button[aria-label="切换壁纸"]:active,header button[aria-label="刷新页面"]:active,header button[aria-label^="切换主题"]:active,header button[aria-label="观看历史"]:active,header button[aria-label="下载管理"]:active,header button[aria-label="设置"]:active{transform:scale(.92)}header nav > a,header nav > button{transform-origin:center;transition:transform .2s cubic-bezier(.22,1,.36,1),background-color .16s ease,color .16s ease}header nav > a:hover,header nav > button:hover{transform:scale(1.06)}header nav > a:active,header nav > button:active{transform:scale(.94)}}',
      '#ltrv-watch-top{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));right:calc(10px + env(safe-area-inset-right,0px));z-index:60;display:flex;align-items:center;gap:2px;padding:4px;border-radius:14px;background:rgba(10,18,34,.74);border:1px solid rgba(148,163,184,.24);box-shadow:0 8px 26px rgba(2,8,23,.34);backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%)}',
      '#ltrv-watch-top #ltrv-top-nav{gap:2px}',
      '#ltrv-watch-top .ltrv-top-btn{color:#cbd5e1}',
      '#ltrv-watch-top .ltrv-top-btn:hover{color:#fff;background:rgba(148,163,184,.2)}',
      '#ltrv-watch-top .ltrv-top-btn.is-active{color:#7dd3fc;background:rgba(56,189,248,.18)}',
      '@media (max-width:767px){header.glass{top:8px!important;margin:8px 8px 0!important;border-radius:16px!important}header.glass > div{height:50px!important;padding-left:9px!important;padding-right:9px!important;gap:3px!important}header.glass #ltrv-top-nav{margin-left:auto!important;padding:2px!important;gap:1px!important;border-radius:12px!important}header.glass #ltrv-top-nav .ltrv-top-btn{height:31px!important;min-width:31px!important;padding:0 4px!important}header.glass #ltrv-top-nav .ltrv-top-btn svg{width:18px!important;height:18px!important}}',
      '@media (max-width:370px){header.glass #ltrv-top-nav .ltrv-top-btn{height:29px!important;min-width:28px!important;padding:0 2px!important}header.glass #ltrv-top-nav .ltrv-top-btn svg{width:17px!important;height:17px!important}}',
      '@media (min-width:1024px) and (max-width:1279px){header.glass nav > a{display:none!important}header.glass nav > div.lg\\:hidden{display:block!important}}',
      'header.glass #ltrv-fn-bar{display:none;height:42px!important;max-width:none!important;padding:5px 10px 6px!important;margin:0!important;border-top:1px solid rgba(255,255,255,.10)!important;border-radius:0 0 18px 18px!important;background:transparent!important;gap:4px!important}',
      '@media (min-width:768px) and (max-width:1023px){header.glass #ltrv-fn-bar{display:flex!important}}',
      'header.glass .ltrv-fn-link{color:rgba(230,238,251,.78)!important;height:28px!important;padding:0 10px!important;border-radius:999px!important;font-size:12px!important}',
      'header.glass .ltrv-fn-link:hover{color:#fff!important;background:rgba(255,255,255,.14)!important}',
      'header.glass .ltrv-fn-link.is-active{color:#93c5fd!important;background:rgba(59,130,246,.24)!important;border-color:rgba(96,165,250,.35)!important}',

      /* 手机/平板壁纸按屏幕方向铺满：竖屏铺成竖向全屏长方形，横屏铺满横向长方形；不模糊、不拉伸、不变形 */
      '@media (max-width:900px), (max-width:1200px) and (orientation:portrait){html[data-wp-kind="image"] .wp-layer,html[data-wp-kind="custom"] .wp-layer{background-image:var(--wp-image)!important;background-size:cover!important;background-position:center center!important;background-repeat:no-repeat!important;background-color:#08101f!important;animation:none!important;transform:none!important;filter:none!important;overflow:hidden;will-change:auto!important}html[data-wp-kind="image"] .wp-layer::before,html[data-wp-kind="custom"] .wp-layer::before{content:none!important;display:none!important}html[data-wp-kind="image"] .wp-layer::after,html[data-wp-kind="custom"] .wp-layer::after{content:""!important;position:absolute!important;inset:0!important;background:linear-gradient(180deg,rgba(4,10,22,.06),rgba(4,10,22,.24))!important;z-index:1!important;pointer-events:none!important}}',
      '@media (max-width:1200px) and (orientation:portrait){html[data-wp-kind="image"] .wp-layer,html[data-wp-kind="custom"] .wp-layer{background-position:var(--wp-focus-x,50%) var(--wp-focus-y,50%)!important}}',
      /* 所有尺寸统一按每张壁纸的取景重心裁切，保证任何比例下都刚好铺满且主体不被挤到一侧 */
      'html[data-wp-kind="image"] .wp-layer,html[data-wp-kind="custom"] .wp-layer{background-position:var(--wp-focus-x,50%) var(--wp-focus-y,50%)!important;background-size:cover!important;background-repeat:no-repeat!important}',

      /* 通用弹层：搜索 / 片单 / 工具 */
      '#ltrv-search-modal,.ltrv-sheet-mask{position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(2,8,23,.56);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);box-sizing:border-box}',
      '#ltrv-search-modal{z-index:2147483100;align-items:flex-start;padding-top:14vh}',
      '#ltrv-search-modal.on,.ltrv-sheet-mask.on{display:flex}',
      '.ltrv-card{width:min(540px,100%);min-width:0;flex:0 0 auto;max-height:min(82vh,720px);display:flex;flex-direction:column;border-radius:20px;background:rgba(255,255,255,.97);border:1px solid rgba(255,255,255,.78);box-shadow:0 22px 64px rgba(2,8,23,.46);color:#0f172a;overflow:hidden;box-sizing:border-box;font-family:inherit}',
      '#ltrv-search-modal > :not(#ltrv-search-card),.ltrv-sheet-mask > :not(.ltrv-card){display:none!important}',
      '#ltrv-search-card{padding:16px;overflow-y:auto}',
      '.ltrv-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px 10px;flex:0 0 auto}',
      '.ltrv-card-title{font-size:15px;font-weight:700;letter-spacing:.01em}',
      '.ltrv-card-close{width:32px;height:32px;border:0;border-radius:10px;background:rgba(15,23,42,.08);color:#334155;font-size:17px;line-height:1;cursor:pointer;flex:0 0 auto}',
      '.ltrv-card-close:hover{background:rgba(15,23,42,.14)}',
      '.ltrv-card-body{padding:0 16px 16px;overflow-y:auto;min-height:0;flex:1 1 auto}',
      '#ltrv-search-card .ltrv-card-head{padding:0 0 10px}',
      '#ltrv-search-form{display:flex;gap:8px}',
      '#ltrv-search-input{flex:1;min-width:0;height:44px;padding:0 13px;border:1px solid #d7dfeb;border-radius:12px;font-size:15px;outline:none;color:#0f172a;background:#fff;box-sizing:border-box}',
      '#ltrv-search-input:focus{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.16)}',
      '.ltrv-search-submit{height:44px;padding:0 18px;border:0;border-radius:12px;background:#2563eb;color:#fff;font-size:14px;font-weight:600;cursor:pointer;flex:0 0 auto}',
      '.ltrv-sec{margin-top:14px}',
      '.ltrv-sec-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-size:12px;font-weight:600;color:#64748b}',
      '.ltrv-linkbtn{border:0;background:transparent;color:#2563eb;font-size:12px;cursor:pointer;padding:2px 4px;border-radius:6px}',
      '.ltrv-linkbtn:hover{background:rgba(37,99,235,.1)}',
      '.ltrv-chips{display:flex;flex-wrap:wrap;gap:7px}',
      '.ltrv-chip{border:1px solid #dbe3ef;border-radius:999px;background:#f7f9fc;color:#475569;font-size:12px;line-height:1.2;padding:6px 11px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;transition:all .15s ease}',
      '.ltrv-chip:hover{border-color:#93c5fd;color:#1d4ed8;background:#eff6ff}',
      '.ltrv-empty{padding:22px 8px;text-align:center;font-size:12.5px;color:#94a3b8;line-height:1.7}',

      /* 片单 / 继续观看 */
      '.ltrv-tabs{display:flex;gap:6px;padding:0 16px 10px;flex:0 0 auto}',
      '.ltrv-tab{flex:1;height:36px;border:1px solid #e2e8f0;border-radius:11px;background:#f8fafc;color:#64748b;font-size:13px;font-weight:600;cursor:pointer}',
      '.ltrv-tab.on{background:#eff6ff;border-color:#93c5fd;color:#1d4ed8}',
      '.ltrv-current-act{margin:0 16px 12px;display:flex;gap:8px;flex:0 0 auto}',
      '.ltrv-btn{height:38px;padding:0 14px;border-radius:11px;border:1px solid #dbe3ef;background:#fff;color:#334155;font-size:13px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}',
      '.ltrv-btn:hover{border-color:#93c5fd;color:#1d4ed8;background:#eff6ff}',
      '.ltrv-btn.primary{background:#2563eb;border-color:#2563eb;color:#fff}',
      '.ltrv-btn.primary:hover{background:#1d4ed8;color:#fff}',
      '.ltrv-lib-list{display:flex;flex-direction:column;gap:8px}',
      '.ltrv-lib-item{display:flex;align-items:stretch;gap:8px;border:1px solid #e5ebf3;border-radius:12px;background:#f8fafc;overflow:hidden}',
      '.ltrv-lib-item a{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:10px 12px;text-decoration:none;color:#0f172a}',
      '.ltrv-lib-item a:hover{background:#eff6ff}',
      '.ltrv-lib-ico{width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#dbeafe,#bfdbfe);display:flex;align-items:center;justify-content:center;color:#1d4ed8;font-size:13px;font-weight:700;flex:0 0 auto}',
      '.ltrv-lib-txt{min-width:0;flex:1}',
      '.ltrv-lib-title{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.ltrv-lib-meta{font-size:11px;color:#94a3b8;margin-top:3px}',
      '.ltrv-lib-remove{width:40px;border:0;border-left:1px solid #e5ebf3;background:transparent;color:#94a3b8;font-size:17px;cursor:pointer;flex:0 0 auto}',
      '.ltrv-lib-remove:hover{background:#fee2e2;color:#dc2626}',
      '.ltrv-lib-foot{padding:10px 16px 14px;display:flex;justify-content:flex-end;flex:0 0 auto}',

      /* 工具面板 */
      '.ltrv-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}',
      '.ltrv-tool{min-height:44px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;color:#334155;font-size:13px;font-weight:600;cursor:pointer;text-align:left;display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.ltrv-tool:hover{border-color:#93c5fd;background:#eff6ff;color:#1d4ed8}',
      '.ltrv-tool span{font-size:11px;font-weight:400;color:#94a3b8;white-space:nowrap}',
      '.ltrv-tool.full{grid-column:1/-1}',

      /* 我的账号面板 */
      '.ltrv-account-box{display:flex;align-items:center;gap:12px;padding:14px;border-radius:14px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:12px}',
      '.ltrv-account-avatar{width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#2563eb,#38bdf8);display:flex;align-items:center;justify-content:center;color:#fff;font-size:18px;font-weight:700;flex:0 0 auto}',
      '.ltrv-account-name{font-size:14px;font-weight:700;color:#0f172a}',
      '.ltrv-account-sub{font-size:11.5px;color:#64748b;margin-top:3px}',
      '.ltrv-account-actions{display:flex;flex-direction:column;gap:8px}',
      '.ltrv-account-actions .ltrv-btn{width:100%;height:42px}',
      '.ltrv-account-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
      '.dark .ltrv-account-box{background:rgba(30,41,59,.9);border-color:rgba(148,163,184,.24)}',
      '.dark .ltrv-account-name{color:#f1f5f9}',

      '#ltrv-toast{position:fixed;left:50%;top:calc(64px + env(safe-area-inset-top,0px));transform:translate(-50%,-8px);z-index:2147483700;max-width:calc(100vw - 32px);padding:9px 14px;border-radius:999px;background:rgba(15,23,42,.9);color:#f8fafc;font-size:12.5px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;box-shadow:0 10px 30px rgba(2,8,23,.32)}',
      '#ltrv-toast.on{opacity:1;transform:translate(-50%,0)}',

      /* 左侧透明电影分类栏 */
      '#ltrv-side-nav{display:flex;flex-direction:column;position:fixed;left:10px;top:48%;transform:translateY(-50%);z-index:42;width:52px;max-height:calc(100dvh - 150px);padding:6px 5px;border-radius:18px;background:rgba(255,255,255,.42);backdrop-filter:blur(20px) saturate(155%);-webkit-backdrop-filter:blur(20px) saturate(155%);border:1px solid rgba(255,255,255,.62);box-shadow:0 10px 34px rgba(2,8,23,.24),inset 0 1px 0 rgba(255,255,255,.55);overflow:hidden;transition:width .28s cubic-bezier(.22,1,.36,1),background .22s ease,box-shadow .22s ease;box-sizing:border-box;color:#0f172a}',
      '#ltrv-side-nav.is-open{width:146px;background:rgba(255,255,255,.72);box-shadow:0 14px 42px rgba(2,8,23,.32),inset 0 1px 0 rgba(255,255,255,.7)}',
      '@media (hover:hover) and (pointer:fine){#ltrv-side-nav:hover{width:146px;background:rgba(255,255,255,.72);box-shadow:0 14px 42px rgba(2,8,23,.32),inset 0 1px 0 rgba(255,255,255,.7)}}',
      '#ltrv-side-nav[hidden]{display:none}',
      '#ltrv-side-handle{display:flex;align-items:center;justify-content:center;width:100%;height:28px;flex:0 0 auto;margin:0 0 3px;border:0;border-radius:10px;background:rgba(255,255,255,.38);color:rgba(15,23,42,.72);cursor:pointer;padding:0;transition:background .16s ease}',
      '#ltrv-side-handle:hover{background:rgba(255,255,255,.78)}',
      '#ltrv-side-handle svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;transition:transform .25s ease;flex:0 0 auto}',
      '.ltrv-side-handle-text{font-size:10px;font-weight:600;line-height:1;margin-right:1px;white-space:nowrap}',
      '#ltrv-side-nav.is-open .ltrv-side-handle-text{display:none}',
      '@media (hover:hover) and (pointer:fine){#ltrv-side-nav:hover .ltrv-side-handle-text{display:none}}',
      '#ltrv-side-nav.is-open #ltrv-side-handle svg{transform:rotate(180deg)}',
      '#ltrv-side-title{display:none;font-size:11px;font-weight:600;letter-spacing:.06em;color:rgba(15,23,42,.62);padding:0 8px 5px;white-space:nowrap}',
      '#ltrv-side-nav.is-open #ltrv-side-title{display:block}',
      '@media (hover:hover) and (pointer:fine){#ltrv-side-nav:hover #ltrv-side-title{display:block}}',
      '#ltrv-side-items{display:flex;flex-direction:column;gap:2px;overflow-y:auto;overflow-x:hidden;scrollbar-width:none;min-height:0}',
      '#ltrv-side-items::-webkit-scrollbar{display:none}',
      '.ltrv-side-item{display:flex;align-items:center;gap:11px;height:40px;padding:0 11px;border-radius:11px;color:rgba(15,23,42,.78);text-decoration:none;white-space:nowrap;flex:0 0 auto;transition:background .16s ease,color .16s ease,transform .12s ease}',
      '.ltrv-side-item:hover{background:rgba(37,99,235,.12);color:#1d4ed8}',
      '.ltrv-side-item:active{transform:scale(.97)}',
      '.ltrv-side-item.is-active{background:rgba(37,99,235,.16);color:#1d4ed8;box-shadow:inset 2px 0 0 #2563eb}',
      '.ltrv-side-ico{display:flex;align-items:center;justify-content:center;width:20px;height:20px;flex:0 0 auto}',
      '.ltrv-side-ico svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
      '.ltrv-side-label{display:inline-block;font-size:12.5px;font-weight:500;line-height:1;opacity:0;max-width:0;overflow:hidden;transition:opacity .18s ease,max-width .28s ease}',
      '#ltrv-side-nav.is-open .ltrv-side-label{opacity:1;max-width:84px}',
      '@media (hover:hover) and (pointer:fine){#ltrv-side-nav:hover .ltrv-side-label{opacity:1;max-width:84px}}',
      '@media (max-width:767px){#ltrv-side-nav{left:0;top:auto;bottom:calc(84px + env(safe-area-inset-bottom,0px));transform:none;width:32px;padding:2px;border-radius:0 13px 13px 0;max-height:calc(100dvh - 350px);opacity:.86;box-shadow:0 6px 20px rgba(2,8,23,.18);transition:width .24s cubic-bezier(.22,1,.36,1),left .24s cubic-bezier(.22,1,.36,1),opacity .2s ease,box-shadow .2s ease}#ltrv-side-nav:not(.is-open){width:32px;padding:2px;background:rgba(255,255,255,.5)}#ltrv-side-nav:not(.is-open) #ltrv-side-items,#ltrv-side-nav:not(.is-open) #ltrv-side-title{display:none}#ltrv-side-nav.is-open{left:6px;width:132px;padding:5px 4px;border-radius:15px;opacity:1;box-shadow:0 14px 42px rgba(2,8,23,.32)}#ltrv-side-handle{flex-direction:column;height:34px;gap:1px;margin-bottom:2px}#ltrv-side-nav:not(.is-open) #ltrv-side-handle{height:48px;width:100%;gap:3px;margin:0;background:transparent;border-radius:11px}#ltrv-side-handle svg{width:11px;height:11px}#ltrv-side-nav:not(.is-open) #ltrv-side-handle svg{width:13px;height:13px}.ltrv-side-handle-text{font-size:9px;margin-right:0;line-height:1.15;letter-spacing:0}#ltrv-side-nav:not(.is-open) .ltrv-side-handle-text{font-size:10px}.ltrv-side-item{height:34px;padding:0 7px;gap:0;border-radius:9px}#ltrv-side-nav.is-open .ltrv-side-item{gap:8px;padding:0 8px}.ltrv-side-ico{width:16px;height:16px}.ltrv-side-ico svg{width:15px;height:15px}.ltrv-side-label{font-size:11.5px}}',
      '@media (max-width:767px){body.ltrv-home #ltrv-side-nav ~ * main{padding-left:0}}',

      /* 手机端弹层改底部抽屉 */
      '@media (max-width:640px){.ltrv-sheet-mask{padding:0;align-items:flex-end}.ltrv-card{width:100%;flex:0 0 auto;max-width:100%;max-height:84vh;border-radius:22px 22px 0 0}.ltrv-card-body{padding-bottom:calc(16px + env(safe-area-inset-bottom,0px))}.ltrv-search-wrap{padding-top:0}#ltrv-search-modal{padding:12vh 10px 14px}.ltrv-tools{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '@media (min-width:641px){.ltrv-tools{grid-template-columns:repeat(3,minmax(0,1fr))}}',

      /* 暗色主题兼容 */
      '.dark .ltrv-card{background:rgba(15,23,42,.97);color:#e2e8f0;border-color:rgba(148,163,184,.28)}',
      '.dark .ltrv-card-close{background:rgba(148,163,184,.16);color:#e2e8f0}',
      '.dark .ltrv-tab,.dark .ltrv-tool,.dark .ltrv-lib-item,.dark .ltrv-chip{background:rgba(30,41,59,.9);border-color:rgba(148,163,184,.24);color:#cbd5e1}',
      '.dark .ltrv-tab.on,.dark .ltrv-tool:hover,.dark .ltrv-chip:hover{background:rgba(37,99,235,.24);border-color:#3b82f6;color:#93c5fd}',
      '.dark .ltrv-lib-item a{color:#e2e8f0}',
      '.dark .ltrv-lib-item a:hover{background:rgba(37,99,235,.18)}',
      '.dark .ltrv-lib-remove{border-left-color:rgba(148,163,184,.22)}',
      '.dark .ltrv-lib-title{color:#f1f5f9}',
      '.dark .ltrv-sec-head{color:#94a3b8}',
      '.dark .ltrv-btn{background:rgba(30,41,59,.9);border-color:rgba(148,163,184,.24);color:#cbd5e1}',
      '.dark .ltrv-btn:hover{border-color:#3b82f6;color:#93c5fd;background:rgba(37,99,235,.22)}',
      '.dark .ltrv-btn.primary{background:#2563eb;border-color:#2563eb;color:#fff}',
      '.dark #ltrv-search-input{background:#0f172a;border-color:rgba(148,163,184,.32);color:#f1f5f9}',
      '.dark .ltrv-chip{border-color:rgba(148,163,184,.22);background:rgba(30,41,59,.9);color:#cbd5e1}',
      /* 直播页：手机/平板频道列表直接排在播放器下方，壁纸固定铺满在最底层 */
      '@media (max-width:1023px){.live-layout{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:12px!important;padding-bottom:76px}.live-layout > .live-main{display:contents!important}.live-layout .live-main > *{order:3;width:100%!important}.live-layout .live-main > .live-player-box{order:1;width:100%!important;height:auto!important;aspect-ratio:16/9}.live-layout > .live-aside{order:2;position:relative!important;inset:auto!important;width:100%!important;height:min(52vh,460px)!important;min-height:300px!important;max-height:none!important;border-radius:16px!important;box-shadow:0 12px 32px rgba(2,8,23,.24)!important;z-index:1!important}}',
      '@media (max-width:1200px){body:has(.live-page-root) .wp-layer{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;background-size:cover!important;background-position:var(--wp-focus-x,50%) var(--wp-focus-y,50%)!important;background-repeat:no-repeat!important;animation:none!important;transform:none!important;filter:none!important;z-index:-8!important}}',
      /* 播放页顶栏：手机端不挤压标题/按钮，下载与切源移到播放器下方；保留统一的返回首页与搜索片单工具按钮 */
      /* 播放页顶栏：与站点顶栏一致的深色磨砂悬浮胶囊，返回/首页/标题/工具统一风格 */
      '.watch-header{top:10px!important;margin:10px 12px 0!important;border-radius:18px!important;border:1px solid rgba(255,255,255,.14)!important;background:rgba(8,14,28,.68)!important;box-shadow:0 12px 36px rgba(2,8,23,.28)!important;backdrop-filter:blur(20px) saturate(160%)!important;-webkit-backdrop-filter:blur(20px) saturate(160%)!important;color:#e6eefb;overflow:visible!important}',
      '.watch-header .watch-header-inner{height:54px!important;max-width:1360px!important;gap:6px!important;padding-left:12px!important;padding-right:12px!important}',
      '.watch-header .watch-header-inner > button:first-child{margin-left:0!important}',
      '.watch-header button,.watch-header a{color:rgba(230,238,251,.84)!important}',
      '.watch-header button:hover,.watch-header a:hover{color:#fff!important}',
      '.watch-header button:hover{background:rgba(255,255,255,.10)!important}',
      '.watch-header .watch-heading{min-width:0;flex:1 1 auto;margin-left:2px;padding-left:12px;border-left:1px solid rgba(255,255,255,.13)}',
      '.watch-header .watch-heading h1{color:#f3f7ff!important;font-size:15px!important;font-weight:600!important;letter-spacing:.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 2px rgba(2,8,23,.35)}',
      '.watch-header .watch-heading p{color:rgba(191,212,240,.76)!important;font-size:11px!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.watch-header .watch-head-actions{margin-left:4px;padding-left:12px;border-left:1px solid rgba(255,255,255,.13)}',
      '.watch-header .watch-head-actions .btn-ghost{background:rgba(255,255,255,.08)!important;border:1px solid rgba(255,255,255,.15)!important;color:rgba(236,244,255,.92)!important;border-radius:10px!important;height:32px!important;padding:0 12px!important;display:inline-flex;align-items:center;letter-spacing:.01em}',
      '.watch-header .watch-head-actions .btn-ghost:hover{background:rgba(255,255,255,.16)!important;border-color:rgba(255,255,255,.28)!important;color:#fff!important}',
      '.watch-header #ltrv-top-nav{margin-left:0!important;padding:3px!important;gap:2px;background:rgba(255,255,255,.08)!important;border:1px solid rgba(255,255,255,.12)!important;border-radius:13px!important;box-shadow:none!important;flex:0 0 auto}',
      '.watch-header #ltrv-top-nav .ltrv-top-btn{color:rgba(230,238,251,.86)!important}',
      '.watch-header #ltrv-top-nav .ltrv-top-btn:hover{color:#fff!important;background:rgba(255,255,255,.16)!important}',
      '.watch-header #ltrv-top-nav #ltrv-back-btn,.watch-header #ltrv-top-nav #ltrv-home-btn{display:none!important}',
      /* 刷新按钮默认隐藏（原生顶栏已有刷新），仅在播放页顶栏显示 */
      '#ltrv-top-nav #ltrv-refresh-btn{display:none!important}',
      '.watch-header #ltrv-top-nav #ltrv-refresh-btn{display:inline-flex!important}',
      '.watch-header #ltrv-top-nav #ltrv-refresh-btn.is-spinning svg{animation:ltrv-spin .7s linear}',
      '@keyframes ltrv-spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}',
      '.watch-header #ltrv-fn-bar{display:none;height:42px!important;max-width:none!important;padding:5px 10px 6px!important;margin:0!important;border-top:1px solid rgba(255,255,255,.10)!important;border-radius:0 0 18px 18px!important;background:transparent!important;gap:4px!important}',
      '.watch-header .ltrv-fn-link{color:rgba(230,238,251,.78)!important;height:28px!important;padding:0 10px!important;border-radius:999px!important;font-size:12px!important}',
      '.watch-header .ltrv-fn-link:hover{color:#fff!important;background:rgba(255,255,255,.14)!important}',
      '.watch-header .ltrv-fn-link.is-active{color:#93c5fd!important;background:rgba(59,130,246,.24)!important;border-color:rgba(96,165,250,.35)!important}',
      '@media (min-width:768px) and (max-width:1023px){.watch-header #ltrv-fn-bar{display:flex!important}}',
      '.watch-head-actions .btn-ghost,.watch-mobile-actions .btn-ghost{white-space:nowrap;justify-content:center}',
      '.watch-mobile-actions .btn-ghost{min-height:36px!important;padding-top:6px;padding-bottom:6px;line-height:1.2;background:rgba(8,14,28,.62)!important;border:1px solid rgba(255,255,255,.16)!important;color:#e6eefb!important;border-radius:12px!important;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);display:inline-flex;align-items:center;justify-content:center}',
      '.watch-mobile-actions .btn-ghost:hover{background:rgba(20,32,56,.72)!important;border-color:rgba(255,255,255,.28)!important;color:#fff!important}',
      /* 播放器控制条：去掉重复/无用按钮，手机/小屏只保留 播放/时间/设置/全屏 */
      '.art-video-player button[title="全屏播放"]{display:none!important}',
      '@media (max-width:767px){.watch-header{top:8px!important;margin:8px 8px 0!important;border-radius:16px!important;max-width:calc(100vw - 16px)!important;overflow:hidden!important}.watch-header .watch-header-inner{height:50px!important;gap:4px!important;padding-left:9px!important;padding-right:9px!important;min-width:0!important}.watch-header .watch-heading{margin-left:0!important;padding-left:9px!important;border-left-color:rgba(255,255,255,.10);min-width:0!important}.watch-header .watch-heading h1{font-size:13.5px!important;line-height:1.25}.watch-header .watch-heading p{font-size:10.5px!important;line-height:1.3}.watch-header .watch-head-actions{display:none!important}.watch-mobile-actions{display:grid!important}.watch-header #ltrv-top-nav{padding:2px!important;gap:1px!important;border-radius:12px!important}.watch-header #ltrv-top-nav .ltrv-top-btn{height:31px;min-width:31px;padding:0 4px}}',
      '@media (max-width:900px){.art-video-player .art-control-volume,.art-video-player .art-control-screenshot,.art-video-player .art-control-pip,.art-video-player .art-control-fullscreenWeb{display:none!important}.art-video-player .art-controls .art-control{width:38px!important;height:38px!important;line-height:38px!important;padding:0!important}.art-video-player .art-controls .art-control-playAndPause{width:42px!important}.art-video-player .art-controls .art-control-time{width:auto!important;min-width:86px!important;padding:0 4px!important;font-size:11px!important;justify-content:flex-start!important;text-align:left!important}.art-video-player .art-controls{padding:0 4px!important;gap:0!important}.art-video-player .art-controls-left,.art-video-player .art-controls-right{gap:0!important}.art-video-player .art-bottom{padding:0!important}.art-video-player .art-progress{padding:0 6px!important}}',
      '/* LTRV_PANEL_NO_OVERLAP_CSS 设置/下载抽屉打开时主内容右移避免遮住播放器 */html[data-ltrv-side-drawer] .live-page-main{padding-right:464px!important}html[data-ltrv-side-drawer] .watch-page-root>main{padding-right:464px!important}@media(max-width:1023px){html[data-ltrv-side-drawer] .live-page-main,html[data-ltrv-side-drawer] .watch-page-root>main{padding-right:0!important}}',
    ].join('\n');
    document.head.appendChild(style);
  }

  function svgWrap(path) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  }
  function iconSvg(body, cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + body + '</svg>';
  }

  /* ---------------- 顶栏 ---------------- */
  function ensureQuickFloat() {
    var host = document.getElementById('ltrv-quick-float');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ltrv-quick-float';
      host.setAttribute('role', 'toolbar');
      host.setAttribute('aria-label', '快捷操作');
      document.body.appendChild(host);
    }
    return host;
  }
  function ensureTopNav() {
    var header = document.querySelector('header');
    var existing = document.getElementById('ltrv-top-nav');
    var wrap = existing;
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.id = 'ltrv-top-nav';

      var search = document.createElement('button');
      search.type = 'button';
      search.className = 'ltrv-top-btn';
      search.id = 'ltrv-search-btn';
      search.setAttribute('aria-label', '搜索影片');
      search.title = '搜索影片';
      search.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
      search.addEventListener('click', openSearch);

      var back = document.createElement('button');
      back.type = 'button';
      back.className = 'ltrv-top-btn';
      back.id = 'ltrv-back-btn';
      back.setAttribute('aria-label', '返回上一级');
      back.title = '返回上一级';
      back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
      back.addEventListener('click', function () {
        if (canGoBack()) window.history.back();
        else window.location.href = '/';
      });

      var home = document.createElement('button');
      home.type = 'button';
      home.className = 'ltrv-top-btn';
      home.id = 'ltrv-home-btn';
      home.setAttribute('aria-label', '返回首页');
      home.title = '返回首页';
      home.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5L12 4l9 7.5M5.5 10.5V20h4.5v-5h4v5h4.5v-9.5"/></svg>';
      home.addEventListener('click', function () {
        if (location.pathname === '/' && !location.search && !location.hash) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          window.location.href = '/';
        }
      });

      var fav = document.createElement('button');
      fav.type = 'button';
      fav.className = 'ltrv-top-btn';
      fav.id = 'ltrv-fav-btn';
      fav.setAttribute('aria-label', '我的片单');
      fav.title = '我的片单 / 继续观看';
      fav.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.6z"/></svg>';
      fav.addEventListener('click', function () { openLibrary('fav'); });
      /* 未登录不出现「我的片单」入口（收藏需登录）*/
      if (AUTH_OK === false) fav.style.display = 'none';
      else if (AUTH_OK === null) checkAuth(function (ok) { fav.style.display = ok ? '' : 'none'; });

      var tools = document.createElement('button');
      tools.type = 'button';
      tools.className = 'ltrv-top-btn';
      tools.id = 'ltrv-tools-btn';
      tools.setAttribute('aria-label', '更多工具');
      tools.title = '更多工具';
      tools.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/></svg>';
      tools.addEventListener('click', openTools);

      var refreshTop = document.createElement('button');
      refreshTop.type = 'button';
      refreshTop.className = 'ltrv-top-btn';
      refreshTop.id = 'ltrv-refresh-btn';
      refreshTop.setAttribute('aria-label', '刷新页面');
      refreshTop.title = '刷新页面';
      refreshTop.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.7-6"/><path d="M20 4v5h-5"/></svg>';
      refreshTop.addEventListener('click', function () {
        refreshTop.classList.add('is-spinning');
        setTimeout(function () { refreshTop.classList.remove('is-spinning'); }, 700);
        setTimeout(function () { window.location.reload(); }, 120);
      });

      wrap.appendChild(search);
      wrap.appendChild(back);
      wrap.appendChild(home);
      wrap.appendChild(fav);
      wrap.appendChild(tools);
      wrap.appendChild(refreshTop);
    }

    if (!header) {
      if (location.pathname !== '/watch' && location.pathname.indexOf('/watch/') !== 0) {
        syncTopState();
        return;
      }
      var bar = document.getElementById('ltrv-watch-top');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'ltrv-watch-top';
        bar.className = 'ltrv-watch-top';
        bar.setAttribute('role', 'navigation');
        bar.setAttribute('aria-label', '播放页快捷操作');
        document.body.appendChild(bar);
      }
      if (wrap.parentNode !== bar) bar.appendChild(wrap);
      syncTopState();
      return;
    }

    /* 所有尺寸统一把 5 个快捷按钮并入顶栏胶囊，不再生成独立的悬浮栏 */
    var inner = header.firstElementChild || header;
    var refresh = inner.querySelector(':scope > button[aria-label="刷新页面"]');
    if (!refresh) refresh = inner.querySelector('button[aria-label="刷新页面"]');
    if (refresh && refresh.parentNode === inner) {
      if (wrap.parentNode !== inner || wrap.previousElementSibling !== refresh) inner.insertBefore(wrap, refresh.nextSibling);
    } else if (wrap.parentNode !== inner) {
      inner.appendChild(wrap);
    }
    var oldFloat = document.getElementById('ltrv-quick-float');
    if (oldFloat && oldFloat.parentNode) oldFloat.parentNode.removeChild(oldFloat);
    /* 播放页切回普通页面时清理空的悬浮条 */
    var oldWatch = document.getElementById('ltrv-watch-top');
    if (oldWatch && oldWatch.parentNode && wrap.parentNode !== oldWatch) oldWatch.parentNode.removeChild(oldWatch);
    syncTopState();
  }

  function canGoBack() {
    try {
      if (sessionStorage.getItem('ltrv:can-back') === '1' && window.history.length > 1) return true;
    } catch (e) {}
    try {
      if (document.referrer) {
        var ref = new URL(document.referrer);
        if (ref.origin === location.origin && ref.href !== location.href) return true;
      }
    } catch (e) {}
    return window.history.length > 1 && location.pathname !== '/';
  }

  function syncTopState() {
    var fav = document.getElementById('ltrv-fav-btn');
    if (!fav) return;
    var cur = currentVideo();
    fav.classList.toggle('is-active', !!(cur && isFavorite(cur.href)));
    syncWatchFav();
  }

  /* ---------------- 分类精选片单 ---------------- */
  /* 豆瓣上游已不支持类型标签（动作/喜剧/恐怖等实测返回空），
     所以类型分类改为内置精选片单：点片名走全站聚合搜索，能直接搜到并播放。 */
  var PICKS = {
    '恐怖片': ['咒怨', '午夜凶铃', '招魂', '潜伏', '寂静之地', '闪灵', '鬼影', '见鬼', '双瞳', '僵尸先生', '林中小屋', '安娜贝尔'],
    '动作片': ['战狼2', '红海行动', '疾速追杀', '突袭', '第一滴血', '速度与激情5', '碟中谍4', '警察故事', '杀破狼', '叶问', '虎胆龙威', '拆弹专家2'],
    '喜剧片': ['功夫', '美人鱼', '西虹市首富', '疯狂的石头', '夏洛特烦恼', '唐伯虎点秋香', '九品芝麻官', '人在囧途', '你好，李焕英', '三傻大闹宝莱坞', '羞羞的铁拳', '让子弹飞'],
    '爱情片': ['泰坦尼克号', '你的名字。', '假如爱有天意', '比悲伤更悲伤的故事', '我的野蛮女友', '那些年，我们一起追的女孩', '大话西游', '罗马假日', '恋恋笔记本', '爱在黎明破晓前', '后来的我们', '同桌的你'],
    '科幻片': ['流浪地球', '流浪地球2', '星际穿越', '盗梦空间', '黑客帝国', '降临', '火星救援', '银翼杀手2049', '头号玩家', '异形', '独行月球', '2001太空漫游'],
    '悬疑推理': ['看不见的客人', '禁闭岛', '致命ID', '白夜追凶', '隐秘的角落', '沉默的羔羊', '七宗罪', '十二怒汉', '嫌疑人X的献身', '记忆大师', '东方快车谋杀案', '无证之罪'],
    '战争片': ['长津湖', '八佰', '战狼2', '血战钢锯岭', '拯救大兵瑞恩', '辛德勒的名单', '敦刻尔克', '1917', '集结号', '芳华', '金陵十三钗', '高山下的花环'],
    '动漫剧集': ['海贼王', '火影忍者', '咒术回战', '鬼灭之刃', '进击的巨人', '间谍过家家', '斗罗大陆', '完美世界', '沧元图', '凡人修仙传', '一念永恒', '葬送的芙莉莲']
  };
  function pickChips(box, m, words) {
    if (!box) return;
    box.innerHTML = '';
    words.forEach(function (q) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ltrv-chip';
      b.textContent = q;
      b.addEventListener('click', function () {
        var input = m.querySelector('#ltrv-search-input');
        if (input) input.value = q;
        submitSearch(q);
      });
      box.appendChild(b);
    });
  }
  function resetSearchModal() {
    var m = document.getElementById('ltrv-search-modal');
    if (!m) return;
    var title = m.querySelector('.ltrv-card-title');
    if (title) title.textContent = '搜索影片';
    var input = m.querySelector('#ltrv-search-input');
    if (input) input.placeholder = '输入影片名称，例如：海贼王';
    var box = m.querySelector('#ltrv-search-hot');
    var head = box && box.parentNode ? box.parentNode.querySelector('.ltrv-sec-head span') : null;
    if (head) head.textContent = '热门搜索';
    pickChips(box, m, HOT_WORDS);
  }
  function showPicks(label) {
    var list = PICKS[label];
    if (!list || !list.length) return false;
    var m = ensureSearchModal();
    var title = m.querySelector('.ltrv-card-title');
    if (title) title.textContent = label + ' · 精选片单';
    var box = m.querySelector('#ltrv-search-hot');
    var head = box && box.parentNode ? box.parentNode.querySelector('.ltrv-sec-head span') : null;
    if (head) head.textContent = '点片名直接找片';
    pickChips(box, m, list);
    var input = m.querySelector('#ltrv-search-input');
    if (input) {
      input.value = '';
      input.placeholder = '也可以直接搜' + label + '关键词';
    }
    m.classList.add('on');
    return true;
  }

  

  /* ---------------- 搜索 ---------------- */
  function openSearch() {
    var m = ensureSearchModal();
    resetSearchModal();
    renderSearchHistory();
    m.classList.add('on');
    setTimeout(function () {
      var input = document.getElementById('ltrv-search-input');
      if (input) input.focus();
    }, 40);
  }
  function closeSearch() {
    var m = document.getElementById('ltrv-search-modal');
    if (m) m.classList.remove('on');
  }
  function submitSearch(q) {
    q = String(q || '').trim().slice(0, 100);
    if (!q) return;
    recordSearch(q);
    closeSearch();
    window.location.href = '/?s=' + encodeURIComponent(q);
  }
  function renderSearchHistory() {
    var wrap = document.getElementById('ltrv-search-history');
    var clear = document.getElementById('ltrv-search-clear');
    if (!wrap) return;
    var list = readArray(LS_SEARCH);
    wrap.innerHTML = '';
    if (!list.length) {
      if (clear) clear.style.display = 'none';
      var e = document.createElement('span');
      e.className = 'ltrv-empty';
      e.style.padding = '4px 2px 6px';
      e.style.display = 'block';
      e.style.textAlign = 'left';
      e.textContent = '暂无搜索记录，搜过的影片会自动保存在这里';
      wrap.appendChild(e);
      return;
    }
    if (clear) clear.style.display = '';
    list.forEach(function (q) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ltrv-chip';
      b.title = q;
      b.textContent = q;
      b.addEventListener('click', function () {
        var input = document.getElementById('ltrv-search-input');
        if (input) input.value = q;
        submitSearch(q);
      });
      wrap.appendChild(b);
    });
  }
  function ensureSearchModal() {
    var m = document.getElementById('ltrv-search-modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'ltrv-search-modal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', '搜索影片');
    var hotHtml = HOT_WORDS.map(function (q) {
      return '<button type="button" class="ltrv-chip" data-hot="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('');
    m.innerHTML = '<div id="ltrv-search-card" class="ltrv-card">' +
      '<div class="ltrv-card-head"><span class="ltrv-card-title">搜索影片</span><button type="button" id="ltrv-search-close" class="ltrv-card-close" aria-label="关闭搜索">✕</button></div>' +
      '<form id="ltrv-search-form"><input id="ltrv-search-input" type="search" placeholder="输入影片名称，例如：海贼王" autocomplete="off" aria-label="搜索影片" /><button type="submit" class="ltrv-search-submit">搜索</button></form>' +
      '<div class="ltrv-sec"><div class="ltrv-sec-head"><span>最近搜索</span><button type="button" id="ltrv-search-clear" class="ltrv-linkbtn">清空</button></div><div id="ltrv-search-history" class="ltrv-chips"></div></div>' +
      '<div class="ltrv-sec"><div class="ltrv-sec-head"><span>热门搜索</span></div><div id="ltrv-search-hot" class="ltrv-chips">' + hotHtml + '</div></div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) closeSearch(); });
    m.querySelector('#ltrv-search-close').addEventListener('click', closeSearch);
    var form = m.querySelector('#ltrv-search-form');
    var input = m.querySelector('#ltrv-search-input');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = input.value.trim();
      if (!q) { input.focus(); return; }
      submitSearch(q);
    });
    var submitBtn = m.querySelector('.ltrv-search-submit');
    if (submitBtn) {
      submitBtn.addEventListener('click', function (e) {
        e.preventDefault();
        var q = input.value.trim();
        if (!q) { input.focus(); return; }
        submitSearch(q);
      });
    }
    input.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSearch(); });
    m.querySelector('#ltrv-search-clear').addEventListener('click', function () {
      writeArray(LS_SEARCH, []);
      renderSearchHistory();
      toast('已清空搜索记录');
    });
    m.querySelectorAll('[data-hot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var q = btn.getAttribute('data-hot') || '';
        input.value = q;
        submitSearch(q);
      });
    });
    return m;
  }

  /* ---------------- 我的片单 / 继续观看 ---------------- */
  function openLibrary(tab) {
    var m = ensureLibraryModal();
    m.classList.add('on');
    renderLibrary(tab || 'fav');
  }
  function closeLibrary() {
    var m = document.getElementById('ltrv-lib-modal');
    if (m) m.classList.remove('on');
  }
  function ensureLibraryModal() {
    var m = document.getElementById('ltrv-lib-modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'ltrv-lib-modal';
    m.className = 'ltrv-sheet-mask';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', '我的片单与继续观看');
    m.innerHTML = '<div class="ltrv-card">' +
      '<div class="ltrv-card-head"><span class="ltrv-card-title" id="ltrv-lib-title">我的片单</span><button type="button" class="ltrv-card-close" id="ltrv-lib-close" aria-label="关闭">✕</button></div>' +
      '<div class="ltrv-tabs"><button type="button" class="ltrv-tab" data-tab="fav" id="ltrv-tab-fav">我的片单</button><button type="button" class="ltrv-tab" data-tab="recent" id="ltrv-tab-recent">继续观看</button></div>' +
      '<div id="ltrv-lib-current" class="ltrv-current-act" style="display:none"></div>' +
      '<div class="ltrv-card-body"><div id="ltrv-lib-list" class="ltrv-lib-list"></div></div>' +
      '<div class="ltrv-lib-foot"><button type="button" class="ltrv-btn" id="ltrv-lib-clear">清空当前列表</button></div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) closeLibrary(); });
    m.querySelector('#ltrv-lib-close').addEventListener('click', closeLibrary);
    m.querySelectorAll('.ltrv-tab').forEach(function (b) {
      b.addEventListener('click', function () { renderLibrary(b.getAttribute('data-tab')); });
    });
    m.querySelector('#ltrv-lib-clear').addEventListener('click', function () {
      var tab = m.__tab || 'fav';
      if (tab === 'fav') {
        writeArray(LS_FAV, []);
        toast('已清空我的片单');
      } else {
        writeArray(LS_RECENT, []);
        toast('已清空继续观看');
      }
      renderLibrary(tab);
      syncTopState();
    });
    return m;
  }
  function renderLibrary(tab) {
    var m = ensureLibraryModal();
    if (tab !== 'fav' && tab !== 'recent') tab = 'fav';
    m.__tab = tab;
    var favList = readArray(LS_FAV);
    var recentList = readArray(LS_RECENT);
    var title = m.querySelector('#ltrv-lib-title');
    title.textContent = tab === 'fav' ? '我的片单' : '继续观看';
    var tabFav = m.querySelector('#ltrv-tab-fav');
    var tabRecent = m.querySelector('#ltrv-tab-recent');
    tabFav.textContent = '我的片单 (' + favList.length + ')';
    tabRecent.textContent = '继续观看 (' + recentList.length + ')';
    tabFav.classList.toggle('on', tab === 'fav');
    tabRecent.classList.toggle('on', tab === 'recent');

    var act = m.querySelector('#ltrv-lib-current');
    act.innerHTML = '';
    var cur = currentVideo();
    if (tab === 'fav' && cur) {
      var added = isFavorite(cur.href);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ltrv-btn' + (added ? '' : ' primary');
      b.style.width = '100%';
      b.textContent = added ? '★ 已收藏当前播放（点击取消）' : '☆ 收藏当前播放：' + cur.title;
      b.addEventListener('click', function () {
        var list = readArray(LS_FAV);
        if (added) {
          list = list.filter(function (x) { return x && x.href !== cur.href; });
          toast('已从片单移除');
        } else {
          list = list.filter(function (x) { return x && x.href !== cur.href; });
          list.unshift({ title: cur.title, href: cur.href, time: Date.now() });
          list = list.slice(0, 50);
          toast('已收藏到我的片单');
        }
        writeArray(LS_FAV, list);
        renderLibrary('fav');
        syncTopState();
      });
      act.style.display = 'flex';
      act.appendChild(b);
    } else {
      act.style.display = 'none';
    }

    var listWrap = m.querySelector('#ltrv-lib-list');
    listWrap.innerHTML = '';
    var items = tab === 'fav' ? favList : recentList;
    var clearBtn = m.querySelector('#ltrv-lib-clear');
    clearBtn.style.display = items.length ? '' : 'none';
    if (!items.length) {
      var empty = document.createElement('div');
      empty.className = 'ltrv-empty';
      empty.textContent = tab === 'fav'
        ? '还没有收藏影片。打开任意影片播放页，点击本面板里的“收藏当前播放”即可加入片单。'
        : '还没有播放记录。打开任意影片播放后，会自动出现在这里，方便继续观看。';
      listWrap.appendChild(empty);
      return;
    }
    items.forEach(function (item) {
      if (!item || !item.href) return;
      var row = document.createElement('div');
      row.className = 'ltrv-lib-item';
      var a = document.createElement('a');
      a.href = item.href;
      a.title = item.title || '';
      var ico = document.createElement('span');
      ico.className = 'ltrv-lib-ico';
      ico.textContent = (item.title || '影').slice(0, 1);
      var txt = document.createElement('span');
      txt.className = 'ltrv-lib-txt';
      var t = document.createElement('div');
      t.className = 'ltrv-lib-title';
      t.textContent = item.title || '未命名影片';
      var meta = document.createElement('div');
      meta.className = 'ltrv-lib-meta';
      meta.textContent = (tab === 'fav' ? '已收藏 · ' : '观看于 ') + timeLabel(item.time);
      txt.appendChild(t);
      txt.appendChild(meta);
      a.appendChild(ico);
      a.appendChild(txt);
      a.addEventListener('click', function () { closeLibrary(); });
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'ltrv-lib-remove';
      rm.setAttribute('aria-label', '移除 ' + (item.title || '影片'));
      rm.title = '移除';
      rm.textContent = '×';
      rm.addEventListener('click', function () {
        var key = tab === 'fav' ? LS_FAV : LS_RECENT;
        var next = readArray(key).filter(function (x) { return x && x.href !== item.href; });
        writeArray(key, next);
        renderLibrary(tab);
        syncTopState();
      });
      row.appendChild(a);
      row.appendChild(rm);
      listWrap.appendChild(row);
    });
  }

  /* ---------------- 更多工具面板 ---------------- */
  function openTools() {
    var m = ensureToolsModal();
    m.classList.add('on');
    refreshAccountButton();
  }
  function closeTools() {
    var m = document.getElementById('ltrv-tools-modal');
    if (m) m.classList.remove('on');
  }
  function ensureToolsModal() {
    var m = document.getElementById('ltrv-tools-modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'ltrv-tools-modal';
    m.className = 'ltrv-sheet-mask';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', '更多工具');
    m.innerHTML = '<div class="ltrv-card">' +
      '<div class="ltrv-card-head"><span class="ltrv-card-title">更多工具</span><button type="button" class="ltrv-card-close" id="ltrv-tools-close" aria-label="关闭">✕</button></div>' +
      '<div class="ltrv-card-body"><div id="ltrv-tools-grid" class="ltrv-tools"></div></div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) closeTools(); });
    m.querySelector('#ltrv-tools-close').addEventListener('click', closeTools);
    var grid = m.querySelector('#ltrv-tools-grid');
    var defs = [
      { label: '搜索影片', hint: 'Ctrl K', act: function () { closeTools(); openSearch(); } },
      { label: '我的片单', hint: '收藏', act: function () { closeTools(); openLibrary('fav'); } },
      { label: '继续观看', hint: '最近播放', act: function () { closeTools(); openLibrary('recent'); } },
      { label: '观看历史', hint: '本机', act: function () { closeTools(); openLibrary('recent'); } },
      { label: '我的影库', hint: '离线观看', act: function () { closeTools(); location.href = '/downloads'; } },
      { label: '下载客户端', hint: 'Win/安卓', act: function () { closeTools(); try { window.dispatchEvent(new CustomEvent('libretv:show-client-download')); } catch (e) { location.href = '/client'; } } },
      { label: '下载管理', hint: '离线', act: function () { closeTools(); try { window.dispatchEvent(new CustomEvent('libretv:show-download-manager')); } catch (e) { if (!clickNative('下载管理')) toast('请先登录后再使用下载管理'); } } },
      { label: '设置', hint: '数据源', act: function () { closeTools(); setTimeout(function () { if (!clickNative('设置')) toast('未找到设置入口'); }, 60); } },
      { label: '切换主题', hint: '浅色/深色', act: function () { closeTools(); try { var d = !document.documentElement.classList.contains('dark'); document.documentElement.classList.toggle('dark', d); localStorage.setItem('libretv-theme-v2', d ? 'dark' : 'light'); var nb = findNativeButton('切换主题', false); if (nb) { var k2 = Object.keys(nb).find(function (x) { return x.indexOf('__reactProps$') === 0; }); if (k2 && nb[k2] && typeof nb[k2].onChange === 'function') { try { nb[k2].onChange(d ? 'dark' : 'light'); } catch (e) {} } } } catch (e) { if (!clickNative('切换主题')) toast('未找到主题切换入口'); } } },
      { label: '分类导航', hint: '全部频道', act: function () { closeTools(); openSideNav(); } },
      { label: '刷新页面', hint: '重新加载', act: function () { closeTools(); if (!clickNative('刷新页面')) location.reload(); } },
      { label: '返回顶部', hint: '回到页首', act: function () { closeTools(); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
      { label: '地理工具', hint: 'Google 地图', act: function () { closeTools(); window.open('https://www.google.com/maps', '_blank', 'noopener,noreferrer'); } },
      { label: 'QQ 授权登录', hint: '官方', act: function () { closeTools(); location.href = '/api/auth/oauth/qq'; } },
      { label: '登录 / 注册', hint: '', id: 'ltrv-tool-account', full: true, act: accountAction }
    ];
    defs.forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ltrv-tool' + (d.full ? ' full' : '');
      if (d.id) b.id = d.id;
      var txt = document.createElement('b');
      txt.textContent = d.label;
      txt.style.fontWeight = '600';
      b.appendChild(txt);
      if (d.hint) {
        var h = document.createElement('span');
        h.textContent = d.hint;
        b.appendChild(h);
      }
      b.addEventListener('click', d.act);
      grid.appendChild(b);
    });
    return m;
  }
  function refreshAccountButton() {
    var btn = document.getElementById('ltrv-tool-account');
    if (!btn) return;
    fetch('/api/auth', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.verified && j.user) {
          btn.dataset.action = 'logout';
          btn.firstChild.textContent = '账号：' + (j.user.username || j.user.role || '已登录');
          var hint = btn.querySelector('span');
          if (hint) hint.textContent = '点击退出登录';
        } else {
          btn.dataset.action = 'login';
          btn.firstChild.textContent = '登录 / 注册';
          var h = btn.querySelector('span');
          if (h) h.textContent = '访客、账号';
        }
      })
      .catch(function () {
        btn.dataset.action = 'login';
        btn.firstChild.textContent = '登录 / 注册';
      });
  }
  function accountAction() {
    var btn = document.getElementById('ltrv-tool-account');
    if (btn && btn.dataset.action === 'logout') {
      fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' })
        .then(function () { closeTools(); location.reload(); })
        .catch(function () { toast('退出登录失败'); });
      return;
    }
    closeTools();
    openInPageLogin();
  }

  /* ---------------- 我的账号（底部栏入口） ---------------- */
  function ensureAccountModal() {
    var m = document.getElementById('ltrv-account-modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'ltrv-account-modal';
    m.className = 'ltrv-sheet-mask';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', '我的账号');
    m.innerHTML = '<div class="ltrv-card" style="max-width:400px">' +
      '<div class="ltrv-card-head"><span class="ltrv-card-title">我的</span><button type="button" class="ltrv-card-close" id="ltrv-account-close" aria-label="关闭">✕</button></div>' +
      '<div class="ltrv-card-body">' +
        '<div class="ltrv-account-box"><div class="ltrv-account-avatar" id="ltrv-account-avatar">我</div><div style="min-width:0"><div class="ltrv-account-name" id="ltrv-account-name">检查登录状态...</div><div class="ltrv-account-sub" id="ltrv-account-sub">请稍候</div></div></div>' +
        '<div class="ltrv-account-actions">' +
          '<button type="button" class="ltrv-btn primary" id="ltrv-account-primary">登录 / 注册</button>' +
          '<div class="ltrv-account-grid">' +
            '<button type="button" class="ltrv-btn" id="ltrv-account-library">我的影库</button>' +
            '<button type="button" class="ltrv-btn" id="ltrv-account-client">下载客户端</button>' +
            '<button type="button" class="ltrv-btn" id="ltrv-account-fav">我的片单</button>' +
            '<button type="button" class="ltrv-btn" id="ltrv-account-recent">继续观看</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.classList.remove('on'); });
    m.querySelector('#ltrv-account-close').addEventListener('click', function () { m.classList.remove('on'); });
    m.querySelector('#ltrv-account-library').addEventListener('click', function () { m.classList.remove('on'); location.href = '/downloads'; });
    m.querySelector('#ltrv-account-client').addEventListener('click', function () {
      m.classList.remove('on');
      try { window.dispatchEvent(new CustomEvent('libretv:show-client-download')); } catch (e) { location.href = '/client'; }
    });
    m.querySelector('#ltrv-account-fav').addEventListener('click', function () { m.classList.remove('on'); openLibrary('fav'); });
    m.querySelector('#ltrv-account-recent').addEventListener('click', function () { m.classList.remove('on'); openLibrary('recent'); });
    m.querySelector('#ltrv-account-primary').addEventListener('click', function () {
      var btn = this;
      if (btn.dataset.action === 'logout') {
        fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' })
          .then(function () { toast('已退出登录'); setTimeout(function () { location.reload(); }, 400); })
          .catch(function () { toast('退出登录失败'); });
        return;
      }
      m.classList.remove('on');
      openInPageLogin();
    });
    return m;
  }
  function refreshAccountModal() {
    var nameEl = document.getElementById('ltrv-account-name');
    var subEl = document.getElementById('ltrv-account-sub');
    var avatar = document.getElementById('ltrv-account-avatar');
    var btn = document.getElementById('ltrv-account-primary');
    if (!nameEl || !subEl || !avatar || !btn) return;
    nameEl.textContent = '检查登录状态...';
    subEl.textContent = '请稍候';
    btn.dataset.action = 'login';
    fetch('/api/auth', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.verified && j.user) {
          var uname = j.user.username || j.user.role || '已登录';
          nameEl.textContent = uname;
          subEl.textContent = '已登录 · 可同步账号数据';
          avatar.textContent = String(uname).slice(0, 1).toUpperCase();
          btn.textContent = '退出登录';
          btn.dataset.action = 'logout';
          btn.classList.remove('primary');
        } else {
          nameEl.textContent = '未登录';
          subEl.textContent = '登录后可同步片单与观看记录';
          avatar.textContent = '我';
          btn.textContent = '登录 / 注册';
          btn.dataset.action = 'login';
          btn.classList.add('primary');
        }
      })
      .catch(function () {
        nameEl.textContent = '未登录';
        subEl.textContent = '登录状态获取失败，可直接点击登录';
        avatar.textContent = '我';
        btn.textContent = '登录 / 注册';
        btn.dataset.action = 'login';
        btn.classList.add('primary');
      });
  }
  function openAccountModal() {
    var m = ensureAccountModal();
    m.classList.add('on');
    refreshAccountModal();
  }
  window.__ltrvOpenAccount = openAccountModal;

  function findNativeButton(label, exactText) {
    var root = document.querySelector('header');
    if (!root) return null;
    var btns = root.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var al = b.getAttribute('aria-label') || '';
      var title = b.getAttribute('title') || '';
      var txt = (b.textContent || '').trim();
      if (al === label || al.indexOf(label) === 0 || title.indexOf(label) === 0) return b;
      if (exactText && txt === label) return b;
    }
    return null;
  }
  function reactClick(el) {
    if (!el) return false;
    try {
      var key = null;
      var keys = Object.keys(el);
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf('__reactProps$') === 0) { key = keys[i]; break; }
      }
      var props = key ? el[key] : null;
      if (props && typeof props.onClick === 'function') {
        props.onClick({
          type: 'click', target: el, currentTarget: el, isTrusted: true, bubbles: true, cancelable: true,
          nativeEvent: { isTrusted: true, type: 'click', target: el },
          preventDefault: function () {}, stopPropagation: function () {}, persist: function () {}
        });
        return true;
      }
    } catch (e) {}
    try { el.click(); return true; } catch (e2) { return false; }
  }
  function clickNative(label) {
    var btn = findNativeButton(label, true);
    if (!btn) return false;
    return reactClick(btn);
  }
  function openSideNav() {
    var nav = ensureSideNav();
    nav.hidden = false;
    nav.classList.add('is-open');
    var h = document.getElementById('ltrv-side-handle');
    if (h) h.setAttribute('aria-expanded', 'true');
  }

  /* ---------------- 左侧透明分类 ---------------- */
  function ensureSideNav() {
    var nav = document.getElementById('ltrv-side-nav');
    if (!nav) {
      nav = document.createElement('nav');
      nav.id = 'ltrv-side-nav';
      nav.setAttribute('aria-label', '电影分类快捷栏');
      var handle = document.createElement('button');
      handle.type = 'button';
      handle.id = 'ltrv-side-handle';
      handle.setAttribute('aria-label', '展开或收起电影分类');
      handle.title = '展开 / 收起分类';
      handle.setAttribute('aria-expanded', 'false');
      handle.innerHTML = '<span class="ltrv-side-handle-text">分类</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
      handle.addEventListener('click', function (e) {
        e.stopPropagation();
        nav.classList.toggle('is-open');
        handle.setAttribute('aria-expanded', nav.classList.contains('is-open') ? 'true' : 'false');
      });
      nav.appendChild(handle);
      var title = document.createElement('div');
      title.id = 'ltrv-side-title';
      title.textContent = '电影分类';
      nav.appendChild(title);
      var box = document.createElement('div');
      box.id = 'ltrv-side-items';
      CATS.forEach(function (item) {
        var a = document.createElement('a');
        a.className = 'ltrv-side-item';
        a.href = item.href + (item.href.indexOf('#') > -1 ? '' : '#recommend');
        a.title = item.label;
        a.setAttribute('data-cat', item.cat || '');
        a.setAttribute('data-tag', item.tag || '');
        a.setAttribute('data-hash', item.hash || '');
        if (item.def) a.setAttribute('data-default', '1');
        a.innerHTML = '<span class="ltrv-side-ico">' + svgWrap(item.icon) + '</span><span class="ltrv-side-label">' + item.label + '</span>';
        if (item.href.indexOf('?s=') > -1 && PICKS[item.label]) {
          a.addEventListener('click', function (ev) {
            ev.preventDefault();
            showPicks(item.label);
          });
        }
        box.appendChild(a);
      });
      nav.appendChild(box);
      document.body.appendChild(nav);
      if (!window.__ltrvSideAutoClose) {
        window.__ltrvSideAutoClose = true;
        document.addEventListener('click', function (e) {
          var n = document.getElementById('ltrv-side-nav');
          if (!n || !n.classList.contains('is-open')) return;
          if (n.contains(e.target)) return;
          n.classList.remove('is-open');
          var h = document.getElementById('ltrv-side-handle');
          if (h) h.setAttribute('aria-expanded', 'false');
        });
        window.addEventListener('scroll', function () {
          if (window.innerWidth >= 768) return;
          var n = document.getElementById('ltrv-side-nav');
          if (!n || !n.classList.contains('is-open')) return;
          n.classList.remove('is-open');
          var h = document.getElementById('ltrv-side-handle');
          if (h) h.setAttribute('aria-expanded', 'false');
        }, { passive: true });
        window.addEventListener('keydown', function (e) {
          if (e.key !== 'Escape') return;
          var n = document.getElementById('ltrv-side-nav');
          if (!n || !n.classList.contains('is-open')) return;
          n.classList.remove('is-open');
          var h = document.getElementById('ltrv-side-handle');
          if (h) h.setAttribute('aria-expanded', 'false');
        });
      }
    }
    var home = window.location.pathname === '/';
    if (!nav.classList.contains('is-open')) nav.hidden = !home;
    document.body.classList.toggle('ltrv-home', home);
    updateSideActive();
    return nav;
  }
  function updateSideActive() {
    var nav = document.getElementById('ltrv-side-nav');
    if (!nav) return;
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { params = null; }
    var cat = params ? (params.get('cat') || '') : '';
    var tag = params ? (params.get('tag') || '') : '';
    var hash = window.location.hash || '';
    nav.querySelectorAll('.ltrv-side-item').forEach(function (a) {
      var active = false;
      var ahash = a.getAttribute('data-hash') || '';
      var acat = a.getAttribute('data-cat') || '';
      var atag = a.getAttribute('data-tag') || '';
      if (ahash) active = hash === ahash;
      else if (tag) active = tag === atag && (!acat || acat === cat);
      else active = !hash && a.getAttribute('data-default') === '1' && window.location.pathname === '/';
      a.classList.toggle('is-active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function scrollToRecommend() {
    try { if (window.__ltrvAutoScroll) window.__ltrvAutoScroll(); } catch (e) {}
    var start = Date.now(), stopped = false, iv = 0;
    function stop() {
      stopped = true;
      if (iv) clearInterval(iv);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('pointerdown', stop);
      window.removeEventListener('keydown', stop);
    }
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('pointerdown', stop, { passive: true });
    window.addEventListener('keydown', stop);
    window.__ltrvAutoScroll = stop;
    function tick() {
      if (stopped) return;
      var el = document.getElementById('recommend');
      if (el) {
        var top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 64);
        if (top > 80 && Math.abs(window.scrollY - top) > 80) window.scrollTo(0, top);
      }
      if (Date.now() - start > 8000) stop();
    }
    tick();
    iv = setInterval(tick, 200);
    setTimeout(tick, 450);
    setTimeout(tick, 1000);
    setTimeout(tick, 1800);
  }

  /* ---------------- 全局事件 / 初始化 ---------------- */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }

  /* 每张壁纸的取景重心（0-1，按图片宽高百分比）：保证任何尺寸下 cover 裁切都对着主体，不会把人物挤到屏幕右侧 */
  var WP_FOCUS = {"anime-asuka.jpg":[0.466,0.532],"anime-asuna.jpg":[0.433,0.604],"anime-emilia.jpg":[0.495,0.645],"anime-esdeath.jpg":[0.584,0.525],"anime-haibara.jpg":[0.620,0.641],"anime-hancock.jpg":[0.680,0.600],"anime-hinata.jpg":[0.616,0.717],"anime-ino.jpg":[0.594,0.614],"anime-kikyo.jpg":[0.583,0.559],"anime-kushina.jpg":[0.615,0.580],"anime-mei.jpg":[0.628,0.708],"anime-mikasa.jpg":[0.576,0.550],"anime-misaka.jpg":[0.594,0.628],"anime-mitsuri.jpg":[0.600,0.476],"anime-nami.jpg":[0.472,0.710],"anime-nezuko.jpg":[0.391,0.374],"anime-rangiku.jpg":[0.449,0.551],"anime-rem.jpg":[0.594,0.598],"anime-robin.jpg":[0.500,0.453],"anime-rukia.jpg":[0.570,0.640],"anime-saber.jpg":[0.562,0.745],"anime-sakura.jpg":[0.427,0.455],"anime-sasuke.jpg":[0.496,0.605],"anime-shinobu.jpg":[0.428,0.443],"anime-shirahoshi.jpg":[0.438,0.658],"anime-tsunade.jpg":[0.610,0.592],"anime-yamato.jpg":[0.505,0.596],"anime-yor.jpg":[0.564,0.479],"beauty-bookstore.jpg":[0.550,0.342],"beauty-cafe.jpg":[0.402,0.447],"beauty-garden.jpg":[0.302,0.391],"beauty-rainynight.jpg":[0.505,0.663],"beauty-seaside.jpg":[0.632,0.688],"beauty-snowpeak.jpg":[0.389,0.639],"cn-fengbaobao.jpg":[0.553,0.669],"cn-honghong.jpg":[0.488,0.302],"cn-medusa.jpg":[0.645,0.677],"cn-ningrongrong.jpg":[0.616,0.603],"cn-tangsan.jpg":[0.320,0.757],"cn-xiaowu.jpg":[0.511,0.767],"cn-yanlingji.jpg":[0.499,0.740],"cn-yunyun.jpg":[0.698,0.613],"fengjing-1.jpg":[0.387,0.573],"fengjing-2.jpg":[0.482,0.720],"fengjing-3.jpg":[0.569,0.653],"landscape-autumn.jpg":[0.429,0.406],"landscape-blackbeach.jpg":[0.467,0.606],"landscape-cloudsea.jpg":[0.381,0.444],"landscape-fuji.jpg":[0.598,0.246],"landscape-galaxy.jpg":[0.470,0.414],"manwei-1.jpg":[0.376,0.722],"marvel-blackpanther.jpg":[0.425,0.348],"marvel-captain.jpg":[0.344,0.548],"marvel-ironman.jpg":[0.525,0.759],"marvel-scarlet.jpg":[0.311,0.465],"marvel-spiderman.jpg":[0.482,0.652],"marvel-strange.jpg":[0.483,0.629],"marvel-thor.jpg":[0.509,0.536],"meinv-1.jpg":[0.648,0.552],"meinv-2.jpg":[0.545,0.572],"real-greatwall.jpg":[0.444,0.571],"real-guilin.jpg":[0.482,0.467],"real-kyoto.jpg":[0.578,0.364],"real-santorini.jpg":[0.596,0.550],"real-skogafoss.jpg":[0.641,0.506],"real-zhangjiajie.jpg":[0.766,0.615],"riman-1.jpg":[0.592,0.739],"wp-default.jpg":[0.537,0.674],"xianshi-1.jpg":[0.689,0.652],"xianshi-2.jpg":[0.728,0.480]};
  function wallpaperFocus(url) {
    var m = /([^\/'"?]+\.(?:jpe?g|png|webp|avif))/i.exec(url || '');
    var key = m ? m[1].toLowerCase() : '';
    var v = (WP_FOCUS[key] || [0.5, 0.5]);
    return v;
  }

  function syncWallpaperFocus() {
    try {
      var html = document.documentElement;
      var v = '';
      try { v = html.style.getPropertyValue('--wp-image') || ''; } catch (e1) {}
      if (!v) { try { v = window.getComputedStyle(html).getPropertyValue('--wp-image') || ''; } catch (e2) {} }
      var f = wallpaperFocus(v);
      var fx = (Math.round(f[0] * 1000) / 10) + '%';
      var fy = (Math.round(f[1] * 1000) / 10) + '%';
      if (html.style.getPropertyValue('--wp-focus-x') !== fx) html.style.setProperty('--wp-focus-x', fx);
      if (html.style.getPropertyValue('--wp-focus-y') !== fy) html.style.setProperty('--wp-focus-y', fy);
    } catch (e) {}
  }

  function init() {
/* LTRV_PANEL_NO_OVERLAP_JS */
    try {
      var sideDrawerObserver = new MutationObserver(function () {
        var d = document.querySelector('div[role="dialog"][aria-label="设置"],div[role="dialog"][aria-label="下载管理"]');
        if (d) document.documentElement.setAttribute('data-ltrv-side-drawer', '1');
        else document.documentElement.removeAttribute('data-ltrv-side-drawer');
      });
      sideDrawerObserver.observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}
    syncWallpaperFocus();
    try {
      new MutationObserver(syncWallpaperFocus).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-wp-kind', 'data-wp'] });
    } catch (e) {}
    addStyle();
    ensureTopNav();
    ensureSideNav();
    ensureSearchModal();
    ensureWatchFav();
    ensureWatchBar();
    registerServiceWorker();

    try {
      var sp = new URLSearchParams(location.search);
      if (location.pathname === '/' && sp.get('s')) recordSearch(sp.get('s'));
      if (location.pathname === '/' && (sp.get('cat') || sp.get('tag'))) scrollToRecommend();
    } catch (e) {}
    recordRecent();
    syncTopState();

    document.addEventListener('click', function (e) {
      var target = e.target;
      var a = target && target.closest ? target.closest('a[href]') : null;
      if (a) {
        var href = a.getAttribute('href') || '';
        if (href.charAt(0) === '/' && href.indexOf('//') !== 0) {
          try { sessionStorage.setItem('ltrv:can-back', '1'); } catch (err) {}
        }
      }
      var nav = document.getElementById('ltrv-side-nav');
      if (nav && nav.classList.contains('is-open') && !nav.contains(e.target)) {
        nav.classList.remove('is-open');
        var h = document.getElementById('ltrv-side-handle');
        if (h) h.setAttribute('aria-expanded', 'false');
        if (location.pathname !== '/') nav.hidden = true;
      }
    }, true);

    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form || !form.querySelector) return;
      var inp = form.querySelector('input[aria-label="搜索影片"], input[placeholder^="搜索影片"]');
      if (inp) recordSearch(inp.value);
    }, true);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSearch(); closeTools(); closeLibrary(); }
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
      }
    });

    var scheduled = false;
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(function () {
        scheduled = false;
        addStyle();
        ensureTopNav();
        ensureSideNav();
        ensureSearchModal();
        ensureWatchFav();
        ensureWatchBar();
        var cur = currentVideo();
        var key = location.pathname + location.search;
        if (cur && key !== lastRouteKey) {
          lastRouteKey = key;
          recordRecent();
        }
        syncTopState();
      });
    }
    var mo = new MutationObserver(schedule);
    if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('popstate', schedule);
    window.addEventListener('hashchange', schedule);
    window.addEventListener('resize', schedule);
  }

  window.__ltrvOpenLibrary = openLibrary;
  window.__ltrvOpenSearch = openSearch;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();