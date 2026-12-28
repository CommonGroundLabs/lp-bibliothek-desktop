'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lpbLog', {
  read: () => ipcRenderer.invoke('log-text'),
});
