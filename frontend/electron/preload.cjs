const { contextBridge, ipcRenderer } = require('electron')

/**
 * Restricted IPC bridge exposed to the renderer process.
 * Zero Node.js or filesystem APIs cross this boundary.
 */
contextBridge.exposeInMainWorld('compilecraft', {
  compile: (request) => ipcRenderer.invoke('compilecraft:compile', request),
  startRun: (request) => ipcRenderer.invoke('compilecraft:start-run', request),
  sendInput: (runId, input) =>
    ipcRenderer.invoke('compilecraft:send-input', { runId, input }),
  sendEof: (runId) => ipcRenderer.invoke('compilecraft:send-eof', runId),
  stopExecution: (runId) => ipcRenderer.invoke('compilecraft:stop', runId),
  onExecutionEvent: (listener) => {
    if (typeof listener !== 'function') {
      return () => {}
    }
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('compilecraft:exec-event', handler)
    return () => {
      ipcRenderer.removeListener('compilecraft:exec-event', handler)
    }
  },
  checkCompiler: () => ipcRenderer.invoke('compilecraft:health'),
  getPlatformInfo: () => ({
    runtime: 'electron',
    platform: process.platform,
  }),
  workspace: {
    selectDirectory: () => ipcRenderer.invoke('compilecraft:workspace:select-dir'),
    saveAs: (payload) => ipcRenderer.invoke('compilecraft:workspace:save-as', payload),
    saveFile: (payload) => ipcRenderer.invoke('compilecraft:workspace:save-file', payload),
    readFile: (payload) => ipcRenderer.invoke('compilecraft:workspace:read-file', payload),
    createFolder: (payload) => ipcRenderer.invoke('compilecraft:workspace:create-folder', payload),
    renameFile: (payload) => ipcRenderer.invoke('compilecraft:workspace:rename-file', payload),
    moveFile: (payload) => ipcRenderer.invoke('compilecraft:workspace:move-file', payload),
    deleteFile: (payload) => ipcRenderer.invoke('compilecraft:workspace:delete-file', payload),
    persistUiState: (payload) =>
      ipcRenderer.invoke('compilecraft:workspace:persist-ui-state', payload),
    loadPersisted: () => ipcRenderer.invoke('compilecraft:workspace:load-persisted'),
    openFile: () => ipcRenderer.invoke('compilecraft:workspace:open-file'),
    saveExternalFile: (payload) =>
      ipcRenderer.invoke('compilecraft:workspace:save-external-file', payload),
    readExternalFile: (payload) =>
      ipcRenderer.invoke('compilecraft:workspace:read-external-file', payload),
    saveFileAs: (payload) => ipcRenderer.invoke('compilecraft:workspace:save-file-as', payload),
    openFolder: () => ipcRenderer.invoke('compilecraft:workspace:open-folder'),
    openWorkspaceFile: () => ipcRenderer.invoke('compilecraft:workspace:open-workspace-file'),
    closeFolder: () => ipcRenderer.invoke('compilecraft:workspace:close-folder'),
  },
  windowControls: {
    newWindow: () => ipcRenderer.invoke('compilecraft:window:new'),
    closeWindow: () => ipcRenderer.invoke('compilecraft:window:close'),
    exitApp: () => ipcRenderer.invoke('compilecraft:window:exit'),
  },
})
