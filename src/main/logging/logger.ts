import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

type Level = 'debug' | 'info' | 'warn' | 'error'

let logFile: string | null = null
let stream: fs.WriteStream | null = null

function ensureStream(): fs.WriteStream | null {
  if (stream) return stream
  try {
    const userData = app?.getPath?.('userData')
    if (!userData) return null
    const dir = path.join(userData, 'logs')
    fs.mkdirSync(dir, { recursive: true })
    logFile = path.join(dir, 'obsidian.log')
    stream = fs.createWriteStream(logFile, { flags: 'a' })
  } catch {
    stream = null
  }
  return stream
}

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function write(level: Level, tag: string, message: string, extra?: unknown): void {
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${tag}: ${message}${
    extra === undefined ? '' : ' ' + describe(extra)
  }`
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
  try {
    ensureStream()?.write(line + '\n')
  } catch {
    // Logging must never crash the app.
  }
}

export const log = {
  debug: (tag: string, message: string, extra?: unknown) => write('debug', tag, message, extra),
  info: (tag: string, message: string, extra?: unknown) => write('info', tag, message, extra),
  warn: (tag: string, message: string, extra?: unknown) => write('warn', tag, message, extra),
  error: (tag: string, message: string, extra?: unknown) => write('error', tag, message, extra),
  file: () => logFile
}
