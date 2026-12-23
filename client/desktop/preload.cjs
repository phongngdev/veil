const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('veilDesktop', {
  isDesktop: true,
  platform: process.platform,
  notify(opts) {
    if (!opts || typeof opts.title !== 'string' || typeof opts.body !== 'string') return;
    ipcRenderer.send('veil:notify', {
      title: opts.title,
      body: opts.body,
      tag: typeof opts.tag === 'string' ? opts.tag : undefined,
      conversationId: typeof opts.conversationId === 'string' ? opts.conversationId : undefined,
      route: typeof opts.route === 'string' ? opts.route : undefined,
    });
  },
  dismissNotification(tag) {
    if (typeof tag === 'string' && tag.length > 0) {
      ipcRenderer.send('veil:dismiss-notification', tag);
    }
  },
  setBadgeCount(count) {
    const normalized = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    ipcRenderer.send('veil:set-badge', normalized);
  },
  onNavigate(listener) {
    if (typeof listener !== 'function') {
      return () => {};
    }
    const handler = (_event, route) => {
      if (typeof route === 'string' && route.startsWith('/')) {
        listener(route);
      }
    };
    ipcRenderer.on('veil:navigate', handler);
    return () => {
      ipcRenderer.removeListener('veil:navigate', handler);
    };
  },
  auth: {
    getRefreshToken() {
      return ipcRenderer.invoke('veil:auth:get-refresh-token');
    },
    setRefreshToken(token) {
      return ipcRenderer.invoke('veil:auth:set-refresh-token', token);
    },
    clearRefreshToken() {
      return ipcRenderer.invoke('veil:auth:clear-refresh-token');
    },
  },
});
