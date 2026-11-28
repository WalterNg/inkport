const { contextBridge, ipcRenderer } = require('electron');
const invoke = (method, value) => ipcRenderer.invoke('inkport:command', method, value).then(result => {
  if (!result.ok) throw Error(result.error); return result.value;
});
contextBridge.exposeInMainWorld('inkport', Object.freeze({
  status: () => invoke('status'), connect: () => invoke('connect'), pair: () => invoke('pair'),
  logout: () => invoke('logout'), unpair: () => invoke('unpair'), startup: enabled => invoke('startup', enabled),
  resetSession: () => invoke('resetSession'), retry: () => invoke('retry'), minimize: () => invoke('minimize'), hide: () => invoke('hide'), quit: () => invoke('quit'),
}));
