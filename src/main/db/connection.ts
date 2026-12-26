import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { log } from '../logging/logger'
import { SCHEMA_SQL, SCHEMA_VERSION } from './schema'

let connection: DatabaseSync | null = null

function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined
  const current = Number(row?.user_version ?? 0)
  if (current >= SCHEMA_VERSION) return
  log.info('DB', `Migrating database schema ${current} -> ${SCHEMA_VERSION}`)
  db.exec('BEGIN')
  try {
    db.exec(SCHEMA_SQL)
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function openDatabase(dbPath: string): DatabaseSync {
  if (connection) return connection
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
  migrate(db)
  connection = db
  log.info('DB', `Opened ${dbPath}`)
  return db
}

export function getDb(): DatabaseSync {
  if (!connection) throw new Error('Database has not been opened yet')
  return connection
}

export function closeDatabase(): void {
  if (connection) {
    try {
      connection.close()
    } catch {
      // ignore
    }
    connection = null
  }
}
