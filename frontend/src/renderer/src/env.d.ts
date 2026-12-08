/// <reference types="vite/client" />

interface Window {
  portalkDesktop?: {
    platform: string
    shapedWindow: boolean
    setWindowPreset: (preset: 'compact' | 'standard' | 'reference') => Promise<boolean>
    windowControl: (action: 'minimize' | 'toggle-maximize' | 'close') => Promise<boolean>
  }
}
