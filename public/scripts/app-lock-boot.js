(function () {
  // The status bar sits above the page, but the launch picture fills the screen. https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariHTMLRef/Articles/MetaTags.html
  function alignLaunchLogo() {
    var belowStatusBar = navigator.standalone && innerWidth === screen.width;
    var offset = belowStatusBar ? Math.max(0, screen.height - innerHeight) : 0;
    document.documentElement.style.setProperty('--launch-logo-raise', offset / 2 + 'px');
  }

  alignLaunchLogo();
  window.addEventListener('resize', alignLaunchLogo);
  document.addEventListener('astro:after-swap', alignLaunchLogo);
})();
if (document.querySelector('meta[name="app-lock-view"]')) {
  const url = new URL(location.href);
  if (url.searchParams.has('app-lock-ticket')) {
    url.searchParams.delete('app-lock-ticket');
    history.replaceState(history.state, '', url);
  }
}
if (document.querySelector('meta[name="app-lock-check"]')) {
  document.documentElement.dataset.appLockTitle = document.title;
  document.title = 'Allowealth';
  document.documentElement.dataset.appLockPending = 'true';
}
