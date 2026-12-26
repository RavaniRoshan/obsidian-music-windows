import { contextBridge, ipcRenderer } from 'electron'

// Bridge used by the hidden Spotify web-player window to hand /api/token payloads to main.
contextBridge.exposeInMainWorld('__obsidianTokenBridge', {
  onTokenPayload: (payload: string) => {
    if (typeof payload === 'string') ipcRenderer.send('spotify-token:payload', payload)
  }
})
