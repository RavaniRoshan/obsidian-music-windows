import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { EVENTS, IPC } from '../shared/ipc'

const allowedChannels = new Set<string>(Object.values(IPC))
const allowedEvents = new Set<string>(Object.values(EVENTS))

contextBridge.exposeInMainWorld('obsidian', {
  invoke: (channel: string, payload?: unknown) => {
    if (!allowedChannels.has(channel)) {
      return Promise.reject(new Error(`Blocked IPC channel: ${channel}`))
    }
    return ipcRenderer.invoke(channel, payload)
  },
  on: (channel: string, listener: (payload: unknown) => void) => {
    if (!allowedEvents.has(channel)) {
      throw new Error(`Blocked event channel: ${channel}`)
    }
    const wrapped = (_event: Electron.IpcRendererEvent, payload: unknown): void => listener(payload)
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  },
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  platform: process.platform
})
