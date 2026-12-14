import { getCurrentWindow, LogicalSize, type PhysicalSize } from '@tauri-apps/api/window'
import { api } from './ipc'
import * as koel from './catalog'
import { APP_VERSION } from '../../../shared/version'

const win = getCurrentWindow()
let mini = false
let normalSize: PhysicalSize | undefined
let miniSize: PhysicalSize | undefined
let maximized = false
let switching = false
const listeners = new Set<(value: boolean) => void>()
async function resize(active: boolean) {
  if (active === mini || switching) return
  switching = true
  try {
    if (active) {
      maximized = await win.isMaximized()
      if (maximized) await win.unmaximize()
      normalSize = await win.innerSize()
      await win.setMinSize(new LogicalSize(380,190))
      await win.setSize(miniSize ?? new LogicalSize(460,230))
      await win.setMaxSize(new LogicalSize(600,300))
    } else {
      miniSize = await win.innerSize()
      await win.setMaxSize(null)
      await win.setMinSize(new LogicalSize(840,540))
      await win.setSize(normalSize ?? new LogicalSize(1180,760))
      if (maximized) await win.maximize()
    }
    mini = active
    listeners.forEach(fn => fn(active))
    await win.setAlwaysOnTop(active)
  } finally { switching = false }
}
document.addEventListener('mousedown', e => {
  if (e.button !== 0 || !(e.target instanceof Element) || e.target.closest('button,input,a,.no-drag')) return
  if (e.target.closest('.title-drag,.mini-drag-surface')) void win.startDragging()
})
window.desktop = {
  koel,
  getInfo: async () => ({platform: navigator.platform, version: APP_VERSION}),
  checkAppUpdate: () => api('update'),
  openLatestAppRelease: () => api('release'),
  minimize: () => void win.minimize(),
  toggleMaximize: () => void win.toggleMaximize(),
  close: () => void win.close(),
  isMaximized: () => win.isMaximized(),
  onMaximizedChange(callback) {
    const off = win.onResized(() => { void win.isMaximized().then(callback) })
    return () => { void off.then(dispose => dispose()) }
  },
  native: {
    getMiniMode: async () => mini,
    onMiniMode(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    openMini: () => void resize(true),
    closeMini: () => void resize(false)
  }
}
