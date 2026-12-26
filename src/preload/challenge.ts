import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('obsidianChallenge', {
  send: (payload: unknown) => ipcRenderer.send('monochrome-challenge:event', payload)
})
