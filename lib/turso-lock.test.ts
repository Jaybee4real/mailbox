import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { tursoQuery } from './turso'

const HOLD_LOCK = `
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(process.argv[1])
  db.exec('CREATE TABLE notes (body TEXT)')
  db.exec('BEGIN EXCLUSIVE')
  process.stdout.write('locked')
  setTimeout(() => { db.exec('COMMIT'); db.close() }, 700)
`

test('a write waits for another container that still holds the database', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mailbox-lock-'))
  const file = join(directory, 'mail.db')
  process.env.DATABASE_URL = `file:${file}`
  const holder = spawn(process.execPath, ['-e', HOLD_LOCK, file])
  try {
    await once(holder.stdout, 'data')
    await tursoQuery('INSERT INTO notes (body) VALUES (?)', ['kept'])
    assert.equal((await tursoQuery('SELECT body FROM notes'))[0].body, 'kept')
  } finally {
    holder.kill()
    rmSync(directory, { recursive: true, force: true })
  }
})
