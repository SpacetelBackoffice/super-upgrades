import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { getStore } from '@netlify/blobs'
import { merge } from './core.mjs'
import repo from '../generated/books.mjs'

const derive = promisify(scrypt)
export const store = () => getStore({ name: 'dashboard', consistency: 'strong' })

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store', ...headers } })

// ---- passwords -------------------------------------------------------------
// Admin password: the ADMIN_PASSWORD variable in Netlify.
// Dashboard password: set by the admin on the site, stored only as a salted hash.
export const adminPassword = () => {
  const p = process.env.ADMIN_PASSWORD ?? ''
  return p.length >= 12 ? p : null
}
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())

export async function roleFor(password) {
  if (same(password, adminPassword())) return 'admin'
  const auth = await store().get('auth', { type: 'json' })
  if (!auth) return null
  const hash = await derive(password, Buffer.from(auth.salt, 'hex'), 32)
  return timingSafeEqual(hash, Buffer.from(auth.hash, 'hex')) ? 'viewer' : null
}
export async function setViewerPassword(password) {
  const salt = randomBytes(16)
  const hash = await derive(password, salt, 32)
  await store().setJSON('auth', { salt: salt.toString('hex'), hash: hash.toString('hex'), version: randomBytes(8).toString('hex'), changed: Date.now() })
}

// ---- sessions --------------------------------------------------------------
const COOKIE = 'spacetel_session'
const LIFETIME = { viewer: 30 * 86400, admin: 12 * 3600 } // seconds

async function signingKey() {
  const s = store()
  let secret = await s.get('secret')
  if (!secret) {
    await s.set('secret', randomBytes(32).toString('hex'), { onlyIfNew: true })
    secret = await s.get('secret')
  }
  // Changing ADMIN_PASSWORD signs everyone out.
  return createHash('sha256').update(`${secret}|${adminPassword()}`).digest()
}
const sign = (body, key) => createHmac('sha256', key).update(body).digest('base64url')
const cookie = (req, value, age) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}`

export async function openSession(req, role) {
  const auth = role === 'viewer' ? await store().get('auth', { type: 'json' }) : null
  const body = Buffer.from(JSON.stringify({ role, version: auth?.version, until: Date.now() + LIFETIME[role] * 1000 })).toString('base64url')
  return cookie(req, `${body}.${sign(body, await signingKey())}`, LIFETIME[role])
}
export const closeSession = req => cookie(req, '', 0)

export async function session(req) {
  const raw = req.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)\\.([\\w-]+)`))
  if (!raw || !adminPassword()) return null
  if (!same(raw[2], sign(raw[1], await signingKey()))) return null
  const s = JSON.parse(Buffer.from(raw[1], 'base64url').toString())
  if (s.until < Date.now()) return null
  if (s.role === 'admin') return 'admin'
  // Changing the dashboard password signs every viewer out.
  const auth = await store().get('auth', { type: 'json' })
  return auth && auth.version === s.version ? 'viewer' : null
}

/** Refuses changes sent from another website. */
export const sameOrigin = req => {
  const origin = req.headers.get('origin')
  return !origin || new URL(origin).host === (req.headers.get('host') ?? new URL(req.url).host)
}

// ---- data ------------------------------------------------------------------
const PREFIX = 'book/'
const KEEP_REPLACED = 10
const fresh = id => PREFIX + id

export async function dataset() {
  const s = store()
  const { blobs } = await s.list({ prefix: PREFIX })
  // The merged result is stored, and rebuilt whenever the set of files changes.
  const from = createHash('sha256').update([repo.id, ...blobs.map(b => b.key).sort()].join('\n')).digest('hex')
  const cached = await s.get('merged', { type: 'json' })
  if (cached?.from === from) return cached.data
  const uploads = (await Promise.all(blobs.map(b => s.get(b.key, { type: 'json' })))).filter(Boolean)
  const data = merge([...repo.books, ...uploads], repo.aliases)
  await s.setJSON('merged', { from, data })
  return data
}

export async function addBook(book) {
  const stamp = Date.now()
  const id = `${stamp}-${randomBytes(4).toString('hex')}`
  await store().setJSON(fresh(id), { ...book, id, stamp })
  // Uploads that newer files fully replaced are kept for a while as an undo.
  const old = (await dataset()).files.filter(f => f.id && !f.used).sort((a, b) => b.stamp - a.stamp).slice(KEEP_REPLACED)
  for (const f of old) await store().delete(fresh(f.id))
}
export const removeBook = id => store().delete(fresh(id))
