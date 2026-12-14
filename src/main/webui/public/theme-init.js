(function () {
  try {
    var requested = new URLSearchParams(location.search).get('theme');
    var theme = requested === 'light' || requested === 'dark' || requested === 'system' ? requested : localStorage.getItem('pdf-toolbox.theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch (_) { /* Storage can be unavailable. */ }
})();
