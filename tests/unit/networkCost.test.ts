import { describe, expect, it } from 'vitest'
import {
  METERED_COST_TYPES,
  NETWORK_COST_CACHE_MS,
  POWERSHELL_NETWORK_COST_SCRIPT,
  parseNetworkCostOutput
} from '../../src/main/network/NetworkCost'

describe('parseNetworkCostOutput (Windows WinRT NetworkInformation.GetConnectionCost)', () => {
  it('treats an unrestricted connection as unmetered', () => {
    expect(parseNetworkCostOutput('CostType=Unrestricted;Roaming=False;ApproachingDataLimit=False;OverDataLimit=False')).toEqual({
      metered: false,
      costType: 'Unrestricted',
      roaming: false,
      approachingDataLimit: false,
      overDataLimit: false
    })
  })

  it('marks Fixed and Variable cost types as metered', () => {
    expect(parseNetworkCostOutput('CostType=Fixed;Roaming=False;ApproachingDataLimit=False;OverDataLimit=False')?.metered).toBe(true)
    expect(parseNetworkCostOutput('CostType=Variable;Roaming=False;ApproachingDataLimit=False;OverDataLimit=False')?.metered).toBe(true)
    expect(METERED_COST_TYPES).toEqual(['Fixed', 'Variable'])
  })

  it('marks roaming and data limit states as metered', () => {
    expect(parseNetworkCostOutput('CostType=Unrestricted;Roaming=True;ApproachingDataLimit=False;OverDataLimit=False')).toMatchObject({ metered: true, roaming: true })
    expect(parseNetworkCostOutput('CostType=Unrestricted;Roaming=False;ApproachingDataLimit=True;OverDataLimit=False')).toMatchObject({ metered: true, approachingDataLimit: true })
    expect(parseNetworkCostOutput('CostType=Unrestricted;Roaming=False;ApproachingDataLimit=False;OverDataLimit=True')).toMatchObject({ metered: true, overDataLimit: true })
  })

  it('handles NoProfile and malformed output', () => {
    expect(parseNetworkCostOutput('NoProfile')).toEqual({
      metered: false,
      costType: 'NoProfile',
      roaming: false,
      approachingDataLimit: false,
      overDataLimit: false
    })
    expect(parseNetworkCostOutput('')).toBeNull()
    expect(parseNetworkCostOutput('garbage')).toBeNull()
    expect(parseNetworkCostOutput('Roaming=True')).toBeNull()
  })

  it('ignores surrounding whitespace/newlines and extra lines', () => {
    const out = 'Welcome to Windows PowerShell\r\nCostType=Fixed;Roaming=False;ApproachingDataLimit=False;OverDataLimit=False\r\n'
    expect(parseNetworkCostOutput(out)?.metered).toBe(true)
    expect(parseNetworkCostOutput(out)?.costType).toBe('Fixed')
  })

  it('the PowerShell script queries the WinRT internet connection profile and cost', () => {
    expect(POWERSHELL_NETWORK_COST_SCRIPT).toContain('Windows.Networking.Connectivity.NetworkInformation')
    expect(POWERSHELL_NETWORK_COST_SCRIPT).toContain('GetInternetConnectionProfile')
    expect(POWERSHELL_NETWORK_COST_SCRIPT).toContain('GetConnectionCost')
    expect(POWERSHELL_NETWORK_COST_SCRIPT).toContain('ApproachingDataLimit')
    expect(NETWORK_COST_CACHE_MS).toBe(60_000)
  })
})
