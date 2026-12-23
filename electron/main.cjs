const { app, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ensureAssets, getAssetStatus } = require('./assetDownloader.cjs');

const DEV_SERVER_URL = 'http://localhost:5173';
const isDev = process.argv.includes('--dev');

let mainWindow = null;
let apiProcess = null;
let assetsDir = null;
const assetProgress = []; // ring buffer of recent progress events for late-joining renderers

function pushAssetProgress(event) {
  assetProgress.push({ ...event, at: new Date().toISOString() });
  if (assetProgress.length > 100) assetProgress.shift();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('asset-download-progress', event);
  }
}

function startAssetDownloads() {
  // Background only — never block window creation or startup.
  assetsDir = path.join(app.getPath('userData'), 'orbit-assets');
  ensureAssets(assetsDir, pushAssetProgress).catch(() => {});
}

function startApiServer() {
  if (isDev) return; // dev: api runs via concurrently
  const serverPath = path.join(__dirname, '..', 'server', 'index.mjs');
  apiProcess = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: '4177',
      ELECTRON_RUN_AS_NODE: '1',
      // user-writable data dir — the install tree is read-only under Program Files
      ORBIT_DATA_DIR: path.join(app.getPath('userData'), 'orbit-data'),
    },
    stdio: 'ignore',
  });
  apiProcess.on('error', () => {});
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#050811',
    title: 'OrbitApply',
    webPreferences: {
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // Clean user-agent compatibility for webview partitions so Google / Microsoft /
  // LinkedIn auth flows render smoothly.
  const patchSession = (ses) => {
    const ua = ses.getUserAgent().replace(/Electron\/\S+\s?/, '').replace(/orbit-apply\/\S+\s?/i, '');
    ses.setUserAgent(ua);
  };
  patchSession(session.defaultSession);
  app.on('web-contents-created', (event, contents) => {
    if (contents.getType() === 'webview') {
      patchSession(contents.session);
      contents.setWindowOpenHandler(({ url }) => {
        // Let OAuth popups open in a clean child window.
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 560,
            height: 720,
            autoHideMenuBar: true,
            backgroundColor: '#ffffff',
          },
        };
      });
    }
  });

  if (isDev) {
    mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    // Load the UI over HTTP from the embedded backend (which statically serves
    // dist/) — every relative /api fetch in the frontend then just works.
    // file:// would strand those calls, so wait for the backend to come up.
    const target = 'http://127.0.0.1:4177';
    const tryLoad = (attempt) => {
      fetch(`${target}/api/health`)
        .then((r) => (r.ok ? mainWindow.loadURL(target) : Promise.reject(new Error('not ready'))))
        .catch(() => {
          if (mainWindow && !mainWindow.isDestroyed() && attempt < 60) {
            setTimeout(() => tryLoad(attempt + 1), 500);
          } else if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(target); // last resort — backend may still be booting
          }
        });
    };
    tryLoad(0);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('orbit:open-external', async (event, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    await shell.openExternal(url);
  }
});

ipcMain.handle('orbit:clear-partition', async (event, partition) => {
  if (typeof partition !== 'string' || !/^persist:orbit_[\w-]+$/.test(partition)) return false;
  const ses = session.fromPartition(partition);
  await ses.clearStorageData();
  await ses.clearCache();
  return true;
});

ipcMain.handle('orbit:app-info', async () => {
  return {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  };
});

ipcMain.handle('orbit:asset-status', async () => {
  if (!assetsDir) assetsDir = path.join(app.getPath('userData'), 'orbit-assets');
  return { ...getAssetStatus(assetsDir), recentProgress: assetProgress.slice(-10) };
});

app.whenReady().then(() => {
  startApiServer();
  createWindow();
  startAssetDownloads();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (apiProcess) {
    apiProcess.kill();
    apiProcess = null;
  }
});
