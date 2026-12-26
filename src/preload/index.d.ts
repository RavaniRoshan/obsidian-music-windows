export interface ObsidianBridge {
  invoke<T = unknown>(channel: string, payload?: unknown): Promise<T>
  on(channel: string, listener: (payload: unknown) => void): () => void
  getPathForFile(file: File): string
  platform: string
}

declare global {
  interface Window {
    obsidian: ObsidianBridge
  }
}

export {}
