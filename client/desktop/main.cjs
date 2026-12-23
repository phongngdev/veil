const path = require('node:path');
const {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  session,
  shell,
  Tray,
} = require('electron');
const { startStaticProxy } = require('./static-proxy.cjs');
const tokenStore = require('./token-store.cjs');

let mainWindow = null;
let tray = null;
let proxyServer = null;
let isQuitting = false;
const activeNotifications = new Map();

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusMainWindow();
  });
}

function createAppIcon(size = 64) {
  const buf = Buffer.alloc(size * size * 4, 0);
  const scale = size / 32;
  // Helper: signed triangle containment test in 32x32 viewBox coordinates
  const pointInTri = (px, py, ax, ay, bx, by, cx, cy) => {
    const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
    const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
    const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  };
  const inLeftArm = (x, y) =>
    pointInTri(x, y, 5, 7, 13.5, 7, 16, 26) || pointInTri(x, y, 13.5, 7, 21.5, 16.5, 16, 26);
  const inRightArm = (x, y) =>
    pointInTri(x, y, 27, 7, 18.5, 7, 16, 26) || pointInTri(x, y, 18.5, 7, 10.5, 16.5, 16, 26);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const vx = (x + 0.5) / scale;
      const vy = (y + 0.5) / scale;
      if (inRightArm(vx, vy)) {
        // Solid Veil dark graphite (BGRA)
        buf[idx] = 0x1b;
        buf[idx + 1] = 0x18;
        buf[idx + 2] = 0x18;
        buf[idx + 3] = 0xff;
      } else if (inLeftArm(vx, vy)) {
        // Semi-transparent Veil left arm (BGRA)
        buf[idx] = 0x1b;
        buf[idx + 1] = 0x18;
        buf[idx + 2] = 0x18;
        buf[idx + 3] = 0x73;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
}

function setupTray() {
  if (tray) return;
  try {
    tray = new Tray(createAppIcon(16));
    tray.setToolTip('Veil');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Show Veil', click: () => focusMainWindow() },
        { type: 'separator' },
        {
          label: 'Quit',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ]),
    );
    tray.on('click', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isVisible() && mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        focusMainWindow();
      }
    });
  } catch {
    tray = null;
  }
}

function registerIpc() {
  ipcMain.handle('veil:auth:get-refresh-token', () => tokenStore.getToken());
  ipcMain.handle('veil:auth:set-refresh-token', (_event, token) => {
    tokenStore.setToken(token);
  });
  ipcMain.handle('veil:auth:clear-refresh-token', () => {
    tokenStore.clearToken();
  });

  ipcMain.on('veil:notify', (_event, opts) => {
    if (!Notification.isSupported() || !opts) return;
    if (opts.tag && activeNotifications.has(opts.tag)) {
      const prev = activeNotifications.get(opts.tag);
      try {
        prev.close();
      } catch {
        // Ignore close errors.
      }
      activeNotifications.delete(opts.tag);
    }
    const notification = new Notification({
      title: opts.title,
      body: opts.body,
      silent: true,
    });
    if (opts.tag) {
      activeNotifications.set(opts.tag, notification);
    }
    notification.on('click', () => {
      focusMainWindow();
      if (opts.route && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('veil:navigate', opts.route);
      }
    });
    notification.on('close', () => {
      if (opts.tag && activeNotifications.get(opts.tag) === notification) {
        activeNotifications.delete(opts.tag);
      }
    });
    notification.show();
  });

  ipcMain.on('veil:dismiss-notification', (_event, tag) => {
    const active = activeNotifications.get(tag);
    if (active) {
      try {
        active.close();
      } catch {
        // Ignore close errors.
      }
      activeNotifications.delete(tag);
    }
  });

  ipcMain.on('veil:set-badge', (_event, count) => {
    const unread = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    try {
      app.setBadgeCount(unread);
    } catch {
      // Badge count is not supported on every desktop environment.
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle(unread > 0 ? `(${unread}) Veil` : 'Veil');
    }
    if (tray) {
      tray.setToolTip(unread > 0 ? `Veil — ${unread} unread` : 'Veil');
    }
  });
}

function setupScreenShare() {
  if (typeof session.defaultSession.setDisplayMediaRequestHandler !== 'function') {
    return;
  }
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      if (sources.length === 0) {
        callback({});
        return;
      }
      callback({ video: sources[0] });
    } catch {
      callback({});
    }
  });
}

async function resolveStartUrl() {
  const devUrl = process.env.VEIL_DESKTOP_URL;
  if (devUrl && devUrl.trim().length > 0) {
    return devUrl.trim();
  }
  const serverUrl = process.env.VEIL_SERVER_URL || 'http://localhost:8080';
  const distDir = path.join(__dirname, '..', 'web', 'dist', 'web', 'browser');
  proxyServer = await startStaticProxy({ distDir, serverUrl });
  return proxyServer.url;
}

async function createMainWindow() {
  const startUrl = await resolveStartUrl();
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'Veil',
    icon: createAppIcon(64),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed external URLs.
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(startUrl);
}

app.whenReady().then(async () => {
  if (!singleInstance) return;
  registerIpc();
  setupScreenShare();
  setupTray();
  await createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    } else {
      focusMainWindow();
    }
  });
});

app.on('before-quit', async () => {
  isQuitting = true;
  if (proxyServer) {
    const server = proxyServer;
    proxyServer = null;
    await server.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isQuitting) {
    app.quit();
  }
});
