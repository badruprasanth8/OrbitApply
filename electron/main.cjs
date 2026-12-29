const { app, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { ensureAssets, getAssetStatus } = require('./assetDownloader.cjs');
const { initTrayControlCenter } = require('./trayControlPanel.cjs');
const { migrateLegacyUserData } = require('./userDataMigration.cjs');
const { execFile } = require('node:child_process');

// desktop auto-update: before this existed, every installed desktop was
// stranded on its build version forever — a pre-launch must-fix, since the
// desktop channel is how non-technical users consume the app.
// honest constraints: macOS artifacts are unsigned, and electron-updater
// refuses unsigned mac builds entirely — update checks there log honestly
// and the user relies on the manual download path until signing exists.
let autoUpdater = null;
try {
  autoUpdater = require('electron-updater').autoUpdater;
} catch {
  autoUpdater = null; // dev checkouts without the dep — the app must still boot
}

const DEV_SERVER_URL = 'http://localhost:5173';
const isDev = process.argv.includes('--dev');

let mainWindow = null;
let apiProcess = null;
let assetsDir = null;
let trayCenter = null;
let serviceManager = null;
let isQuitting = false;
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

function readBackendPort() {
  // the Control Panel port override lives in userData/ports.json — read it
  // directly so every spawn/probe in this file agrees with the service manager
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'ports.json'), 'utf8'));
    const n = Number(parsed?.backendPort);
    if (Number.isInteger(n) && n > 1024 && n < 65536) return n;
  } catch { /* no override */ }
  return 4177;
}

function startApiServer() {
  if (isDev) return; // dev: api runs via concurrently
  const serverPath = path.join(__dirname, '..', 'server', 'index.mjs');
  apiProcess = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: String(readBackendPort()),
      ELECTRON_RUN_AS_NODE: '1',
      // user-writable data dir — the install tree is read-only under Program Files
      ORBIT_DATA_DIR: path.join(app.getPath('userData'), 'orbit-data'),
    },
    stdio: 'ignore',
  });
  apiProcess.on('error', () => {});
}

function createWindow() {
  // idempotent — a second-instance relaunch during boot can create the window
  // before whenReady's own createWindow runs; without this guard the user gets
  // two dashboards whose close buttons cross-hide each other
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#050811',
    title: 'resume-scan',
    // brand icon for the window/taskbar — without it Windows and Linux show
    // the default Electron icon in the taskbar and alt-tab switcher
    icon: path.join(__dirname, 'icon.png'),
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
    const ua = ses.getUserAgent().replace(/Electron\/\S+\s?/, '').replace(/resume-scan\/\S+\s?/i, '');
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
    const target = `http://127.0.0.1:${readBackendPort()}`;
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

  // Minimize-to-tray: closing the window hides it so the backend (:4177)
  // stays alive and the browser extension side panel remains paired while
  // the user browses job boards. Only tray "Quit resume-scan" exits cleanly.
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function showMainWindow(hash) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  const win = mainWindow;
  if (!win) return;
  if (hash) win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {});
  win.show();
  win.focus();
}

function openDashboard() {
  showMainWindow(null);
}

function openDesignStudio() {
  // deep-link into the profiles studio surface
  showMainWindow('#/profiles');
}

function execAsync(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 15000, ...opts }, (err, stdout, stderr) => {
      if (err) resolve({ code: typeof err.code === 'number' ? err.code : 1, stdout: String(stdout ?? ''), stderr: String(stderr ?? err.message) });
      else resolve({ code: 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
  });
}

function spawnPipe(cmd, args, opts = {}) {
  return spawn(cmd, args, { windowsHide: true, ...opts });
}

async function bootServiceManager() {
  const { ServiceManager } = await import('./serviceManager.mjs');
  serviceManager = new ServiceManager({
    spawnFn: spawnPipe,
    exec: execAsync,
    fetchFn: globalThis.fetch?.bind(globalThis),
    backendBaseUrl: `http://127.0.0.1:${readBackendPort()}`,
    workspaceUrl: isDev ? DEV_SERVER_URL : `http://127.0.0.1:${readBackendPort()}`,
    modelBaseUrl: 'http://127.0.0.1:8000',
    composeDir: path.join(__dirname, '..'),
    serverEntry: path.join(__dirname, '..', 'server', 'index.mjs'),
    dataDir: path.join(app.getPath('userData'), 'orbit-data'),
    nodeBin: process.execPath,
    settingsFile: path.join(app.getPath('userData'), 'model-runtime.json'),
    portsFile: path.join(app.getPath('userData'), 'ports.json'),
    // in packaged mode the tray manager owns the core lifecycle itself,
    // replacing the legacy fire-and-forget spawn in startApiServer()
    ownsCore: !isDev,
  });
  return serviceManager;
}

function quitResumeScan() {
  isQuitting = true;
  const done = () => {
    if (trayCenter) trayCenter.destroy();
    app.quit();
  };
  if (serviceManager) {
    // hard ceiling — never hang the quit path on a wedged child
    const timer = setTimeout(done, 4000);
    serviceManager.shutdown().then(() => { clearTimeout(timer); done(); }).catch(() => { clearTimeout(timer); done(); });
  } else {
    done();
  }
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

// Single-instance lock — without it every extra launch (impatient double-clicks,
// the NSIS post-install auto-launch plus a manual start, a shortcut pinned twice)
// boots a FULL second app with its own backend child, renderer and GPU processes.
// A handful of those exhaust RAM on a typical Windows machine — observed in the
// wild as "it keeps launching new instances until the PC crashes". The lock must
// be taken before any boot work so a duplicate instance quits before spawning.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // a second launch attempt just focuses the running instance
    openDashboard();
  });
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  try {
    migrateLegacyUserData({ appDataDir: app.getPath('appData'), userDataDir: app.getPath('userData') });
  } catch (err) {
    console.error('legacy user-data migration failed', err);
  }
  await bootServiceManager();
  // packaged mode: the tray service manager owns the core child (log capture,
  // restart control) — no separate fire-and-forget spawn. dev mode: the dev
  // runner owns it and the tray probes only.
  if (!isDev) {
    serviceManager.startCore().catch(() => {});
  }
  createWindow();
  startAssetDownloads();

  // auto-update: check on boot and hourly thereafter, download in the
  // background, and offer the restart — never force-install mid-work, the
  // user's in-flight application run matters more than our release cadence.
  if (autoUpdater && !isDev && app.isPackaged) {
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-available', (info) => {
      console.log('update available:', info?.version);
    });
    autoUpdater.on('update-downloaded', (info) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win?.webContents) {
        win.webContents.send('resume-scan:update-ready', { version: info?.version });
      }
    });
    autoUpdater.on('error', (err) => {
      // unsigned-mac refusal and offline states land here — a log line is the
      // honest ceiling until apple signing exists; never a crash or a fake
      console.log('auto-update check failed (expected on unsigned mac builds):', String(err?.message ?? err).slice(0, 160));
    });
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 60 * 60 * 1000).unref();
    ipcMain.handle('resume-scan:apply-update', () => {
      autoUpdater.quitAndInstall(false, true);
    });
  }
  trayCenter = initTrayControlCenter({
    serviceManager,
    getMainWindow: () => mainWindow,
    openDashboard,
    openDesignStudio,
    onPortChanged: (baseUrl) => {
      if (mainWindow && !mainWindow.isDestroyed() && !isDev) {
        mainWindow.loadURL(baseUrl).catch(() => {});
      }
    },
    dataDir: path.join(app.getPath('userData'), 'orbit-data'),
    onQuit: quitResumeScan,
  });
  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    } else if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// window-all-closed no longer quits — the app lives in the tray until the
// user explicitly chooses Quit resume-scan (keeps the extension paired).
app.on('window-all-closed', () => {
  // intentionally empty — tray-resident lifecycle
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  if (apiProcess) {
    apiProcess.kill();
    apiProcess = null;
  }
});
