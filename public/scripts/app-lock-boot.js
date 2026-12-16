if (document.querySelector('meta[name="app-lock-view"]')) {
  const url = new URL(location.href);
  if (url.searchParams.has('app-lock-ticket')) {
    url.searchParams.delete('app-lock-ticket');
    history.replaceState(history.state, '', url);
  }
}
