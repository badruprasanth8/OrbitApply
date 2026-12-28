/**
 * System Tray Control Center — WAMP-style lifecycle glue. Owns:
 *   - the programmatic status-dot tray icon (green/amber/red)
 *   - the native context menu
 *   - the frameless 380×480 Control Center popover (controlPanel.html)
 *   - the 3s health-probe loop feeding both the icon and the popover
 *   - every IPC channel the popover uses
 *
 * Pure service logic lives in serviceManager.mjs (unit-tested); this file
 * is the thin electron-only adapter.
 */
const { Tray, Menu, BrowserWindow, ipcMain, nativeImage, shell, clipboard, screen, app } = require('electron');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

// ---- programmatic status-dot tray icons --------------------------------
// nativeImage.createFromBitmap takes raw BGRA pixels — no asset files needed.
function dotIcon(hexColor, size = 32) {
  const buf = Buffer.alloc(size * size * 4, 0);
  const cx = size / 2 - 0.5;
  const cy = size / 2 - 0.5;
  const r = size / 2 - 2.5;
  const ri = r - 2.2; // inner fill radius — leaves a soft ring edge
  const cr = parseInt(hexColor.slice(1, 3), 16);
  const cg = parseInt(hexColor.slice(3, 5), 16);
  const cb = parseInt(hexColor.slice(5, 7), 16);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
      const off = (y * size + x) * 4;
      if (d <= ri) {
        // solid fill
        buf[off] = cb; buf[off + 1] = cg; buf[off + 2] = cr; buf[off + 3] = 255;
      } else if (d <= r) {
        // antialiased rim — fade alpha toward the edge
        const t = Math.max(0, Math.min(1, (r - d) / (r - ri)));
        buf[off] = cb; buf[off + 1] = cg; buf[off + 2] = cr; buf[off + 3] = Math.round(255 * t);
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

const TRAY_COLORS = { green: '#22C55E', amber: '#F59E0B', red: '#EF4444' };

function execAsync(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 15000, ...opts }, (err, stdout, stderr) => {
      if (err) resolve({ code: err.code ?? 1, stdout: String(stdout ?? ''), stderr: String(stderr ?? err.message) });
      else resolve({ code: 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
  });
}

function spawnPipe(cmd, args, opts = {}) {
  const detached = process.platform !== 'win32';
  const child = spawn(cmd, args, { ...opts, detached, windowsHide: true });
  return child;
}

/**
 * @param {object} cfg
 *   serviceManager — instance of ServiceManager (serviceManager.mjs)
 *   getMainWindow() → BrowserWindow | null
 *   openDashboard() / openDesignStudio() — focus main window at a route
 *   dataDir — userData orbit-data path for "Open Data Folder"
 *   onQuit() — clean shutdown path (kills services then quits)
 */
function initTrayControlCenter(cfg) {
  const { serviceManager, getMainWindow, dataDir } = cfg;
  const icons = {
    green: dotIcon(TRAY_COLORS.green),
    amber: dotIcon(TRAY_COLORS.amber),
    red: dotIcon(TRAY_COLORS.red),
  };
  let tray = null;
  let panel = null;
  let probeTimer = null;
  let lastTray = 'red';
  const loginItemKey = 'launchAtLogin';

  function trayTooltip(status) {
    const names = { green: 'all services healthy', amber: 'core running — model offline', red: 'core engine stopped' };
    return `resume-scan — ${names[status] ?? 'unknown'}`;
  }

  function setTrayStatus(status) {
    if (!tray || status === lastTray) {
      if (tray && status !== lastTray) { /* fallthrough to update */ }
      else if (tray) return;
    }
    lastTray = status;
    if (tray) {
      tray.setImage(icons[status] ?? icons.red);
      tray.setToolTip(trayTooltip(status));
    }
  }

  function panelPosition() {
    const display = screen.getPrimaryDisplay();
    const area = display.workArea;
    const W = 380;
    const H = 480;
    if (process.platform === 'darwin') {
      return { x: Math.round(area.x + area.width - W - 8), y: Math.round(area.y + 6), width: W, height: H };
    }
    // windows / linux — bottom-right of the work area
    return { x: Math.round(area.x + area.width - W - 8), y: Math.round(area.y + area.height - H - 8), width: W, height: H };
  }

  function ensurePanel() {
    if (panel && !panel.isDestroyed()) return panel;
    panel = new BrowserWindow({
      ...panelPosition(),
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      backgroundColor: '#F8FAFC',
      title: 'resume-scan Control Center',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, 'controlPanelPreload.cjs'),
      },
    });
    panel.setMenu(null);
    panel.loadFile(path.join(__dirname, 'controlPanel.html'));
    panel.on('blur', () => {
      // WAMP-style popover behavior — clicking away dismisses it.
      if (panel && !panel.isDestroyed() && !panel.webContents.isDevToolsOpened()) panel.hide();
    });
    panel.on('closed', () => { panel = null; });
    return panel;
  }

  function togglePanel() {
    const p = ensurePanel();
    if (p.isVisible()) {
      p.hide();
    } else {
      p.setBounds(panelPosition());
      p.show();
      p.focus();
      pushState(); // immediate refresh on open
    }
  }

  async function pushState() {
    if (!panel || panel.isDestroyed() || !panel.isVisible()) return;
    try {
      const snap = await serviceManager.refresh();
      const runtime = await serviceManager.detectRuntime();
      panel.webContents.send('orbit:cp-state', {
        ...snap,
        runtime,
        platform: process.platform,
        launchAtLogin: app.getLoginItemSettings().openAtLogin,
        version: app.getVersion(),
      });
    } catch { /* panel closing mid-push — harmless */ }
  }

  function buildMenu() {
    const login = app.getLoginItemSettings().openAtLogin;
    return Menu.buildFromTemplate([
      { label: 'Open resume-scan Dashboard', click: () => cfg.openDashboard() },
      { label: 'Control Center', click: () => togglePanel() },
      { label: 'Design Studio', click: () => cfg.openDesignStudio() },
      { type: 'separator' },
      { label: 'Start All Services', click: async () => { await serviceManager.startAll(); updateProbe(); } },
      { label: 'Restart All Services', click: async () => { await serviceManager.restartAll(); updateProbe(); } },
      { label: 'Stop All Services', click: async () => { await serviceManager.stopAll(); updateProbe(); } },
      { type: 'separator' },
      {
        label: 'Launch at Login',
        type: 'checkbox',
        checked: login,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          rebuildMenu();
        },
      },
      { type: 'separator' },
      { label: 'Quit resume-scan', click: () => cfg.onQuit() },
    ]);
  }

  function rebuildMenu() {
    if (tray) tray.setContextMenu(buildMenu());
  }

  async function updateProbe() {
    try {
      const snap = await serviceManager.refresh();
      setTrayStatus(snap.tray);
      pushState();
    } catch { /* transient probe failure — next tick recovers */ }
  }

  // ---- IPC surface --------------------------------------------------------
  ipcMain.handle('orbit:cp-get-state', async () => {
    const snap = await serviceManager.refresh();
    const runtime = await serviceManager.detectRuntime();
    return {
      ...snap,
      runtime,
      platform: process.platform,
      launchAtLogin: app.getLoginItemSettings().openAtLogin,
      version: app.getVersion(),
    };
  });

  ipcMain.handle('orbit:cp-action', async (_e, payload) => {
    const { service, action } = payload ?? {};
    const valid = {
      core: { start: 'startCore', stop: 'stopCore', restart: 'restartCore' },
      model: { start: 'startModel', stop: 'stopModel', restart: 'restartModel' },
    };
    const method = valid[service]?.[action];
    if (method) await serviceManager[method]();
    await updateProbe();
    return serviceManager.snapshot();
  });

  ipcMain.handle('orbit:cp-global', async (_e, payload) => {
    const action = payload?.action;
    if (action === 'start-all') await serviceManager.startAll();
    else if (action === 'stop-all') await serviceManager.stopAll();
    else if (action === 'restart-all') await serviceManager.restartAll();
    await updateProbe();
    return serviceManager.snapshot();
  });

  ipcMain.handle('orbit:cp-set-runtime', async (_e, payload) => {
    await serviceManager.setModelRuntime(payload?.kind ?? null);
    await updateProbe();
    return serviceManager.snapshot();
  });

  ipcMain.handle('orbit:cp-set-port', async (_e, payload) => {
    const result = await serviceManager.setBackendPort(payload?.port ?? null);
    await updateProbe();
    // reload the dashboard onto the new address — but only when the port
    // actually changed: an unchanged or invalid Apply must not discard
    // in-progress edits in the open window
    if (result?.portChanged && cfg.onPortChanged) {
      try { cfg.onPortChanged(serviceManager.backendUrl()); } catch { /* best effort */ }
    }
    return serviceManager.snapshot();
  });

  ipcMain.handle('orbit:cp-logs', async (_e, payload) => {
    const service = payload?.service;
    if (service === 'model' && serviceManager._modelRuntime?.kind === 'docker') {
      // docker-owned child — read compose logs instead of the spawn pipe
      const r = await execAsync('docker', ['compose', 'logs', '--tail', '100', 'model-server'], { cwd: serviceManager.deps.composeDir });
      if (r.code === 0 && r.stdout.trim()) {
        return r.stdout.split(/\r?\n/).filter(Boolean).slice(-100).map((text) => ({ at: '', text }));
      }
    }
    return serviceManager.logsFor(service, 100);
  });

  ipcMain.handle('orbit:cp-open-data', async () => {
    if (dataDir) await shell.openPath(dataDir);
    return true;
  });

  ipcMain.handle('orbit:cp-set-login', async (_e, payload) => {
    app.setLoginItemSettings({ openAtLogin: !!payload?.enabled });
    rebuildMenu();
    return app.getLoginItemSettings().openAtLogin;
  });

  ipcMain.handle('orbit:cp-copy-pairing', async () => {
    try {
      const res = await fetch(`${serviceManager.backendUrl()}/api/extension/pairing-code`);
      if (res.ok) {
        const body = await res.json();
        const code = body.code ?? body.pairingCode;
        if (code) {
          clipboard.writeText(String(code));
          return { ok: true, code: String(code) };
        }
      }
      return { ok: false, error: 'backend did not return a code' };
    } catch (err) {
      return { ok: false, error: String(err?.message ?? err) };
    }
  });

  ipcMain.handle('orbit:cp-open-dashboard', () => cfg.openDashboard());
  ipcMain.handle('orbit:cp-open-studio', () => cfg.openDesignStudio());
  ipcMain.handle('orbit:cp-close', () => {
    if (panel && !panel.isDestroyed()) panel.hide();
  });

  // ---- lifecycle ------------------------------------------------------------
  tray = new Tray(icons.red);
  tray.setToolTip(trayTooltip('red'));
  rebuildMenu();
  tray.on('click', () => togglePanel());
  tray.on('right-click', () => tray.popUpContextMenu());

  // probe loop — 3s cadence while the app lives
  probeTimer = setInterval(updateProbe, 3000);
  updateProbe();

  return {
    togglePanel,
    destroy() {
      if (probeTimer) clearInterval(probeTimer);
      if (tray) tray.destroy();
      if (panel && !panel.isDestroyed()) panel.destroy();
    },
  };
}

module.exports = { initTrayControlCenter, dotIcon, TRAY_COLORS };
module.exports._deps = { spawnPipe, execAsync };
