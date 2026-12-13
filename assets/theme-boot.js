(() => {
  try {
    const c = document.cookie.match(/(?:^|;\s*)dmxsan-theme=(dark|light)(?:;|$)/);
    const s = c ? c[1] : localStorage.getItem('dmxsan-theme');
    const t =
      s === 'dark' || s === 'light'
        ? s
        : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    document.documentElement.dataset.theme = t;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'dark' ? '#0F1411' : '#F5F6F2');
  } catch {}
})();
