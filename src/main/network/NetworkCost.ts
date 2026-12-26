/**
 * Windows network cost detection for the "Download over Wi-Fi only" setting.
 * Uses the WinRT NetworkInformation API through Windows PowerShell and caches the result.
 */
import { execFile } from 'node:child_process'
import { log } from '../logging/logger'

const TAG = 'NetworkCost'

export const NETWORK_COST_CACHE_MS = 60_000
export const NETWORK_COST_TIMEOUT_MS = 8000
export const METERED_COST_TYPES = ['Fixed', 'Variable']

export interface NetworkCostStatus {
  metered: boolean
  costType: string
  roaming: boolean
  approachingDataLimit: boolean
  overDataLimit: boolean
}

export const POWERSHELL_NETWORK_COST_SCRIPT =
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime; ' +
  '[Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType=WindowsRuntime] | Out-Null; ' +
  '$p = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile(); ' +
  "if ($p) { $c = $p.GetConnectionCost(); Write-Output ('CostType=' + $c.NetworkCostType + ';Roaming=' + $c.Roaming + ';ApproachingDataLimit=' + $c.ApproachingDataLimit + ';OverDataLimit=' + $c.OverDataLimit) } else { Write-Output 'NoProfile' }"

/** Parses the PowerShell output line `CostType=…;Roaming=…;ApproachingDataLimit=…;OverDataLimit=…`. */
export function parseNetworkCostOutput(output: string): NetworkCostStatus | null {
  const text = (output ?? '').trim()
  if (!text) return null
  if (text.includes('NoProfile')) {
    return { metered: false, costType: 'NoProfile', roaming: false, approachingDataLimit: false, overDataLimit: false }
  }
  const field = (key: string): string => {
    const m = new RegExp(`${key}=([^;\\s]+)`).exec(text)
    return m ? m[1].trim() : ''
  }
  const costType = field('CostType')
  if (!costType) return null
  const roaming = field('Roaming').toLowerCase() === 'true'
  const approachingDataLimit = field('ApproachingDataLimit').toLowerCase() === 'true'
  const overDataLimit = field('OverDataLimit').toLowerCase() === 'true'
  const metered =
    METERED_COST_TYPES.includes(costType) || roaming || approachingDataLimit || overDataLimit
  return { metered, costType, roaming, approachingDataLimit, overDataLimit }
}

let cached: { status: NetworkCostStatus; checkedAt: number } | null = null

export function resetNetworkCostCacheForTests(): void {
  cached = null
}

function runPowerShell(): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve('')
      return
    }
    try {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_NETWORK_COST_SCRIPT],
        { timeout: NETWORK_COST_TIMEOUT_MS, windowsHide: true },
        (error, stdout) => {
          if (error) {
            log.debug(TAG, `Network cost check failed: ${error.message}`)
            resolve('')
          } else {
            resolve(String(stdout ?? ''))
          }
        }
      )
    } catch (error) {
      log.debug(TAG, `Network cost check could not start: ${error instanceof Error ? error.message : String(error)}`)
      resolve('')
    }
  })
}

/** Returns the Windows network cost status (cached for 60 s). Null when unknown. */
export async function getNetworkCost(force: boolean = false, now: number = Date.now()): Promise<NetworkCostStatus | null> {
  if (!force && cached && now - cached.checkedAt < NETWORK_COST_CACHE_MS) return cached.status
  const output = await runPowerShell()
  const parsed = parseNetworkCostOutput(output)
  if (parsed) {
    cached = { status: parsed, checkedAt: now }
    return parsed
  }
  return cached?.status ?? null
}

/** True when the current internet connection is metered (cost-limited, roaming or over data limit). */
export async function isMeteredConnection(): Promise<boolean> {
  const status = await getNetworkCost()
  return status?.metered === true
}
