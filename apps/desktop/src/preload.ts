import { contextBridge, ipcRenderer } from 'electron';

/**
 * Only the app's own start-up and setup pages (file://) use this bridge; the main process refuses the same
 * calls from any other page. The web app itself does not need it.
 */
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('desktop', {
    info: () => ipcRenderer.invoke('desktop:info'),
    inspect: (dataDir: string) => ipcRenderer.invoke('desktop:inspect', dataDir),
    pickFolder: (current: string) => ipcRenderer.invoke('desktop:pick-folder', current),
    testServer: (url: string) => ipcRenderer.invoke('desktop:test-server', url),
    save: (input: unknown) => ipcRenderer.invoke('desktop:save', input),
    cancel: () => ipcRenderer.invoke('desktop:cancel'),
    onStatus: (fn: (text: string) => void) => { ipcRenderer.on('desktop:status', (_e, text: string) => fn(text)); },
  });
}
