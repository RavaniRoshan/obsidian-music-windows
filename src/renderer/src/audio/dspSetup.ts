import { useAppStore } from '../stores/appStore'
import { getEngine } from '../stores/playerStore'
import { applyDspSettings, getDspGraph, initDspGraph } from './DspChain'

let installed = false

/** Creates the Web Audio DSP graph once settings are loaded and keeps it in sync with settings. */
export function installDsp(): void {
  if (installed) return
  installed = true
  const engine = getEngine()
  initDspGraph(engine, useAppStore.getState().settings)
  engine.on('playing', () => {
    const graph = getDspGraph()
    if (graph && graph.context.state === 'suspended') {
      void graph.context.resume().catch(() => undefined)
    }
  })
  useAppStore.subscribe((state, prev) => {
    if (state.settings && state.settings !== prev.settings) {
      try {
        applyDspSettings(state.settings)
      } catch (error) {
        console.warn('[DSP] Failed to apply settings', error)
      }
    }
  })
}
