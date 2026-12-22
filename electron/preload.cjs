const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbitDesktop', {
  isDesktop: true,
  platform: process.platform,
  openExternal: (url) => ipcRenderer.invoke('orbit:open-external', url),
  clearPartition: (partition) => ipcRenderer.invoke('orbit:clear-partition', partition),
  getAppInfo: () => ipcRenderer.invoke('orbit:app-info'),
  // First-run asset bridge (chromium + ONNX model downloads).
  // Returns { assetsDir, chromium: 'ready'|'missing', minilm: 'ready'|'missing', recentProgress: [...] }
  getAssetStatus: () => ipcRenderer.invoke('orbit:asset-status'),
  // Subscribe to 'asset-download-progress' events:
  //   { asset: 'chromium'|'minilm', phase: 'checking'|'downloading'|'installing'|'done'|'error'|'skipped', percent?, detail? }
  // Returns an unsubscribe function. In pure-web mode window.orbitDesktop is
  // undefined — the UI should hide the download card entirely.
  onAssetDownloadProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('asset-download-progress', listener);
    return () => ipcRenderer.removeListener('asset-download-progress', listener);
  },
});
