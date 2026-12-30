const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('dc', {
  platform: invoke('platform'),
  sources: invoke('sources'),
  selectSource: invoke('select-source'),
  screenshot: invoke('screenshot'),
  copyImage: invoke('copy-image'),
  savePng: invoke('save-png'),
  copyText: invoke('copy-text'),
  saveSrt: invoke('save-srt'),
  createFile: invoke('file-create'),
  writeFile: invoke('file-write'),
  closeFile: invoke('file-close'),
  deleteFile: invoke('file-delete'),
  openVideo: invoke('open-video'),
  showFolder: invoke('show-folder'),
  minimize: invoke('minimize'),
  restore: invoke('restore'),
  onShortcut: (handler) => {
    const listener = (_e, name) => handler(name);
    ipcRenderer.on('shortcut', listener);
    return () => ipcRenderer.removeListener('shortcut', listener);
  },
});
