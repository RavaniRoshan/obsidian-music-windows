/** Small input validators for IPC payloads coming from the renderer. */

export function requireString(value: unknown, name: string, maxLength: number = 2000): string {
  if (typeof value !== 'string') throw new Error(`${name} must be a string`)
  if (value.length > maxLength) throw new Error(`${name} is too long (max ${maxLength} characters)`)
  return value
}

export function optionalString(value: unknown, name: string, maxLength: number = 2000): string | null {
  if (value === null || value === undefined) return null
  return requireString(value, name, maxLength)
}

export function requireFiniteNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} must be a finite number`)
  return value
}

export function requireStringArray(value: unknown, name: string, maxItems: number = 5000): string[] {
  if (!Array.isArray(value)) throw new Error(`${name} must be an array`)
  if (value.length > maxItems) throw new Error(`${name} has too many items (max ${maxItems})`)
  return value.map((item, i) => requireString(item, `${name}[${i}]`, 4000))
}

export function requireObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be an object`)
  return value as Record<string, unknown>
}
