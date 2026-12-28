const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbitControl', {
  getState: () => ipcRenderer.invoke('orbit:cp-get-state'),
  serviceAction: (service, action) => ipcRenderer.invoke('orbit:cp-action', { service, action }),
  globalAction: (action) => ipcRenderer.invoke('orbit:cp-global', { action }),
  getLogs: (service) => ipcRenderer.invoke('orbit:cp-logs', { service }),
  openDataFolder: () => ipcRenderer.invoke('orbit:cp-open-data'),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke('orbit:cp-set-login', { enabled }),
  copyPairingCode: () => ipcRenderer.invoke('orbit:cp-copy-pairing'),
  setModelRuntime: (kind) => ipcRenderer.invoke('orbit:cp-set-runtime', { kind }),
  openExternal: (url) => ipcRenderer.invoke('orbit:open-external', url),
  setBackendPort: (port) => ipcRenderer.invoke('orbit:cp-set-port', { port }),
  openDashboard: () => ipcRenderer.invoke('orbit:cp-open-dashboard'),
  openDesignStudio: () => ipcRenderer.invoke('orbit:cp-open-studio'),
  closePanel: () => ipcRenderer.invoke('orbit:cp-close'),
  onState: (fn) => {
    const listener = (_e, state) => fn(state);
    ipcRenderer.on('orbit:cp-state', listener);
    return () => ipcRenderer.removeListener('orbit:cp-state', listener);
  },
});
