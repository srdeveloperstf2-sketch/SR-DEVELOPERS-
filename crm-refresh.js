(() => {
  const connection = document.getElementById('crmConnectionStatus');
  const lastSynced = document.getElementById('crmLastSynced');
  if (!connection || !lastSynced) return;

  const checkpointPrefix = 'srcrm_refresh_ui_checkpoint_v1:';
  let userId = null;

  const renderConnection = () => {
    const online = navigator.onLine !== false;
    connection.dataset.state = online ? 'online' : 'offline';
    connection.textContent = online ? 'Online' : 'Offline';
    connection.setAttribute('aria-label', online ? 'Internet connection available' : 'Internet connection unavailable');
  };

  const renderLastSynced = value => {
    const parsed = value ? new Date(value) : null;
    if (!parsed || !Number.isFinite(parsed.getTime())) {
      lastSynced.textContent = 'Last synced —';
      lastSynced.removeAttribute('title');
      return;
    }
    const formatted = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium', timeStyle: 'short'
    }).format(parsed);
    lastSynced.textContent = `Last synced ${formatted}`;
    lastSynced.setAttribute('title', parsed.toISOString());
  };

  window.addEventListener('online', renderConnection);
  window.addEventListener('offline', renderConnection);
  window.addEventListener('sr-auth-ready', event => {
    userId = event.detail?.user?.id || event.detail?.profile?.id || null;
    let checkpoint = null;
    try {
      if (userId) checkpoint = localStorage.getItem(checkpointPrefix + userId);
    } catch (_) {}
    renderLastSynced(checkpoint);
    renderConnection();
  });
  window.addEventListener('sr-auth-logout', () => {
    userId = null;
    renderLastSynced(null);
    renderConnection();
  });
  window.addEventListener('sr-cloud-refresh-complete', event => {
    const syncedAt = event.detail?.syncedAt || new Date().toISOString();
    renderLastSynced(syncedAt);
    try {
      if (userId) localStorage.setItem(checkpointPrefix + userId, syncedAt);
    } catch (_) {}
  });

  renderConnection();
  renderLastSynced(null);
})();
