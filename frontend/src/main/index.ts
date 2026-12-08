import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'

app.setName('Portalk')

const rendererUrl = process.env.ELECTRON_RENDERER_URL
const isDevelopment = Boolean(rendererUrl || process.env.PORTALK_DEVELOPMENT)
// Dev-only CDP 端口：视觉验收用页面自截图（不抢用户桌面焦点）；9222 常被其他 Electron 应用占用
if (isDevelopment) app.commandLine.appendSwitch('remote-debugging-port', '9223')
const developmentDataRoot = join(process.cwd(), '.cache', 'electron-user-data')
const productionDataRoot = join(app.getPath('appData'), 'Portalk-front-v2')
const runtimeDataRoot = isDevelopment ? developmentDataRoot : productionDataRoot

// Development previews stay isolated and disposable. Installed builds still use
// the normal per-user application-data location.
app.setPath('userData', runtimeDataRoot)
app.setPath('sessionData', join(runtimeDataRoot, 'session'))

const WINDOW_PRESETS = {
  compact: { width: 1280, height: 800 },
  standard: { width: 1440, height: 900 },
  reference: { width: 1600, height: 1000 }
} as const

type WindowPreset = keyof typeof WINDOW_PRESETS

const requestedPreset = process.env.PORTALK_WINDOW_PRESET
const keepQaWindowOnTop = process.env.PORTALK_QA_ALWAYS_ON_TOP === '1'
const initialWindowPreset: WindowPreset =
  requestedPreset && Object.hasOwn(WINDOW_PRESETS, requestedPreset)
    ? (requestedPreset as WindowPreset)
    : 'reference'

const NATIVE_WINDOW_THEME = {
  background: '#000000',
  symbols: '#dbe5f2'
} as const

// 异形窗口：透明无边框，斜切角由渲染层 clip-path 画出。
// PORTALK_WINDOW_SHAPE=rect 回退常规矩形窗（保留原生窗控 overlay）。
const shapedWindow = process.env.PORTALK_WINDOW_SHAPE !== 'rect'

async function createWindow(): Promise<void> {
  const mainWindow = new BrowserWindow({
    ...WINDOW_PRESETS[initialWindowPreset],
    minWidth: 1120,
    minHeight: 720,
    show: false,
    alwaysOnTop: keepQaWindowOnTop,
    autoHideMenuBar: true,
    frame: !shapedWindow,
    transparent: shapedWindow,
    backgroundColor: shapedWindow ? '#00000000' : NATIVE_WINDOW_THEME.background,
    title: 'Portalk',
    titleBarStyle: 'hidden',
    titleBarOverlay: shapedWindow
      ? undefined
      : {
          color: NATIVE_WINDOW_THEME.background,
          symbolColor: NATIVE_WINDOW_THEME.symbols,
          height: 44
        },
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      partition: isDevelopment ? 'portalk-front-v2-dev' : 'persist:portalk-front-v2',
      // 实时监控面板（水银额度环 / 编队态势）：窗口被遮挡或后台时不节流渲染，
      // rAF 持续跑——否则液环冻结、画面停在旧帧（"窗口像坏了"事故的根源）
      backgroundThrottling: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
  mainWindow.webContents.on('did-finish-load', () => mainWindow.setTitle('Portalk'))

  if (isDevelopment) {
    await Promise.all([
      mainWindow.webContents.session.clearCache(),
      mainWindow.webContents.session.clearStorageData()
    ])
  }

  if (rendererUrl) {
    await mainWindow.loadURL(rendererUrl)
  } else {
    await mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

ipcMain.handle('window:set-preset', (event, preset: WindowPreset) => {
  const window = BrowserWindow.fromWebContents(event.sender)
  const size = WINDOW_PRESETS[preset]
  if (!window || !size) return false

  window.setSize(size.width, size.height, true)
  window.center()
  return true
})

ipcMain.handle('window:control', (event, action: 'minimize' | 'toggle-maximize' | 'close') => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window) return false

  if (action === 'minimize') window.minimize()
  else if (action === 'toggle-maximize') {
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  } else if (action === 'close') window.close()
  return true
})

app.whenReady().then(() => {
  void createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

