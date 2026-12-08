import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('portalkDesktop', {
  platform: process.platform,
  /** 异形窗口（透明无边框+斜切角）是否启用；PORTALK_WINDOW_SHAPE=rect 时为 false */
  shapedWindow: process.env.PORTALK_WINDOW_SHAPE !== 'rect',
  setWindowPreset: (preset: 'compact' | 'standard' | 'reference') =>
    ipcRenderer.invoke('window:set-preset', preset) as Promise<boolean>,
  windowControl: (action: 'minimize' | 'toggle-maximize' | 'close') =>
    ipcRenderer.invoke('window:control', action) as Promise<boolean>
})
