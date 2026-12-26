type BroadcastFn = (channel: string, payload: unknown) => void

let broadcastFn: BroadcastFn = () => undefined

export function setBroadcast(fn: BroadcastFn): void {
  broadcastFn = fn
}

export function broadcast(channel: string, payload: unknown): void {
  try {
    broadcastFn(channel, payload)
  } catch {
    // Broadcast failures must never crash the app.
  }
}
