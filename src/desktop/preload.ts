import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS } from './ipc-contract.js'

/** The only surface the renderer gets. Nothing else crosses the bridge. */
contextBridge.exposeInMainWorld('zhiHuddy', {
  send: (text: string): Promise<unknown> => ipcRenderer.invoke(CHANNELS.chatSend, text),

  onState: (callback: (state: string) => void): void => {
    ipcRenderer.on(CHANNELS.petState, (_event, state: unknown) => {
      if (typeof state === 'string') callback(state)
    })
  },

  onCard: (callback: (outcome: unknown) => void): void => {
    ipcRenderer.on(CHANNELS.cardResult, (_event, outcome: unknown) => { callback(outcome) })
  },

  onObserve: (callback: (text: string) => void): void => {
    ipcRenderer.on(CHANNELS.observeResult, (_event, text: unknown) => {
      if (typeof text === 'string') callback(text)
    })
  },

  onProactive: (callback: (text: string) => void): void => {
    ipcRenderer.on(CHANNELS.proactiveSay, (_event, text: unknown) => {
      if (typeof text === 'string') callback(text)
    })
  },

  openExternal: (url: string): void => { void ipcRenderer.invoke(CHANNELS.openExternal, url) },

  dragStart: (): void => { ipcRenderer.send(CHANNELS.dragStart) },
  dragMove: (dx: number, dy: number): void => { ipcRenderer.send(CHANNELS.dragMove, dx, dy) },
  dragEnd: (): void => { ipcRenderer.send(CHANNELS.dragEnd) },
  tracePointer: (message: string): void => { ipcRenderer.send(CHANNELS.pointerTrace, message) },
  uiAction: (action: string): void => { ipcRenderer.send(CHANNELS.uiAction, action) },
  onOpenSettings: (callback: () => void): void => {
    ipcRenderer.on(CHANNELS.openSettings, () => { callback() })
  },
  onOpenGuide: (callback: () => void): void => {
    ipcRenderer.on(CHANNELS.openGuide, () => { callback() })
  },
  guideDone: (): void => { ipcRenderer.send(CHANNELS.guideDone) },
  closeSettings: (): void => { ipcRenderer.send(CHANNELS.closeSettings) },
  zhihuAuthStatus: (): Promise<unknown> => ipcRenderer.invoke(CHANNELS.zhihuAuthStatus),
  zhihuAuthSet: (secret: string): Promise<unknown> => ipcRenderer.invoke(CHANNELS.zhihuAuthSet, secret),
  readSettings: (): Promise<unknown> => ipcRenderer.invoke(CHANNELS.settingsRead),
  saveSettings: (patch: unknown): Promise<unknown> => ipcRenderer.invoke(CHANNELS.settingsWrite, patch),
  restart: (): void => { ipcRenderer.send(CHANNELS.restart) },
  setScale: (scale: number, persist: boolean): void => {
    ipcRenderer.send(CHANNELS.scaleSet, { scale, persist })
  },
  listModels: (payload: unknown): Promise<unknown> => ipcRenderer.invoke(CHANNELS.settingsModels, payload),
  onQuickResult: (callback: (text: string) => void): void => {
    ipcRenderer.on(CHANNELS.quickResult, (_event, text: unknown) => {
      if (typeof text === 'string') callback(text)
    })
  },
  onPreview: (callback: (state: string) => void): void => {
    ipcRenderer.on(CHANNELS.preview, (_event, state: unknown) => {
      if (typeof state === 'string') callback(state)
    })
  },
})
