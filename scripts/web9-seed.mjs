// Seed a QA user into a fresh local DB for the WEB-9 visual verification.
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'

const DB = process.argv[2] || '/tmp/web9-visual.db'
const EMAIL = 'web9@test.local'
const USER = 'web9'
const PASS = 'Web9-Visual-2026!'

const ITERATIONS = 100_000
const salt = randomBytes(16)
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASS), 'PBKDF2', false, ['deriveBits'])
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256)
const toB64 = (buf) => Buffer.from(buf).toString('base64')
const hash = `pbkdf2$${ITERATIONS}$${toB64(salt)}$${toB64(Buffer.from(bits))}`
const now = new Date().toISOString()
const id = randomBytes(16).toString('hex')

const db = new DatabaseSync(DB)
try { db.exec("DELETE FROM users WHERE email = 'web9@test.local'") } catch { /* first run */ }
db.exec(`INSERT INTO users (id, username, email, password_hash, role, language_pref, calendar_pref, timezone, created_at, email_verified_at)
  VALUES ('${id}', '${USER}', '${EMAIL}', '${hash}', 'owner', 'en', 'gregorian', 'UTC', '${now}', '${now}')`)

// a couple of todo tasks so the quadrant rows render (the sadhana_tasks shape, 0018)
const t = (n) => randomBytes(16).toString('hex')
for (const [title, quadrant] of [['Call with Irnic and extend aliassadi.ir', 4], ['Review the Q1 roadmap draft', 4], ['Book dentist appointment', 3]]) {
  db.exec(`INSERT INTO sadhana_tasks (id, user_id, title, quadrant, done, position, progress, note, recurring, created_at, updated_at)
    VALUES ('${t()}', '${id}', '${title.replace(/'/g, "''")}', ${quadrant}, 0, 0, 'untouched', '', 0, '${now}', '${now}')`)
}
// a sticky note + a read-later link with a note
try {
  db.exec(`INSERT INTO notes (id, user_id, kind, title, content, color, sticky, sort_order, created_at, updated_at)
    VALUES ('${t()}', '${id}', 'note', '', 'The Kalam handwriting font renders the stickies now', 'yellow', 1, 0, '${now}', '${now}')`)
} catch (e) { console.log('notes seed skipped:', e.message) }
try {
  db.exec(`INSERT INTO link_dumps (id, user_id, url, domain, note, created_at, updated_at)
    VALUES ('${t()}', '${id}', 'https://www.google.com/search?q=hibana', 'www.google.com', 'best search engine', '${now}', '${now}')`)
} catch (e) { console.log('link seed note:', e.message) }

console.log('SEEDED', { id, email: EMAIL, pass: PASS })
db.close()
