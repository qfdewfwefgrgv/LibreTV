(function () {
  if (window.__ltrvStaticNav || document.getElementById('ltrv-static-nav')) return;
  window.__ltrvStaticNav = true;
  var style = document.createElement('style');
  style.id = 'ltrv-static-nav-style';
  style.textContent = [
    '#ltrv-static-nav{position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:calc(12px + env(safe-area-inset-left,0px));z-index:2147483600;display:flex;align-items:center;gap:8px;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}',
    '#ltrv-static-nav button{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 13px;border-radius:999px;border:1px solid rgba(255,255,255,.24);background:rgba(8,14,28,.62);color:#e8f0ff;font-size:13px;font-weight:600;line-height:1;cursor:pointer;backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%);box-shadow:0 8px 26px rgba(0,0,0,.3);transition:background .16s ease,border-color .16s ease,transform .12s ease;white-space:nowrap}',
    '#ltrv-static-nav button:hover{background:rgba(30,64,175,.72);border-color:rgba(147,197,253,.65);color:#fff}',
    '#ltrv-static-nav button:active{transform:scale(.95)}',
    '#ltrv-static-nav svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:0 0 auto}',
    '@media (max-width:640px){#ltrv-static-nav{top:calc(8px + env(safe-area-inset-top,0px));left:calc(8px + env(safe-area-inset-left,0px));gap:6px}#ltrv-static-nav button{height:36px;padding:0 10px;font-size:12px}#ltrv-static-nav svg{width:15px;height:15px}}'
  ].join('\n');
  document.head.appendChild(style);

  var box = document.createElement('div');
  box.id = 'ltrv-static-nav';
  box.setAttribute('role', 'navigation');
  box.setAttribute('aria-label', '页面导航');
  box.innerHTML = '<button type="button" id="ltrv-static-back" aria-label="返回上一级" title="返回上一级"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg><span>返回上一级</span></button>' +
    '<button type="button" id="ltrv-static-home" aria-label="返回首页" title="返回首页"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5L12 4l9 7.5M5.5 10.5V20h4.5v-5h4v5h4.5v-9.5"/></svg><span>返回首页</span></button>';
  document.body.appendChild(box);

  box.querySelector('#ltrv-static-back').addEventListener('click', function () {
    var canBack = false;
    try { canBack = sessionStorage.getItem('ltrv:can-back') === '1'; } catch (e) {}
    if (!canBack) {
      try {
        if (document.referrer && new URL(document.referrer).origin === location.origin) canBack = true;
      } catch (e) {}
    }
    if (canBack && window.history.length > 1) history.back();
    else location.href = '/';
  });
  box.querySelector('#ltrv-static-home').addEventListener('click', function () {
    location.href = '/';
  });
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a) {
      var href = a.getAttribute('href') || '';
      if (href.charAt(0) === '/' || href.indexOf('.html') !== -1) {
        try { sessionStorage.setItem('ltrv:can-back', '1'); } catch (err) {}
      }
    }
  }, true);
})();