import { createHash } from 'node:crypto'
import { adminPassword, closeSession, json, openSession, roleFor, sameOrigin, store } from '../../lib/server.mjs'

const TRIES = 10
const WINDOW = 15 * 60 * 1000

// Counts the attempt before checking the password, so guesses sent in parallel count too.
async function allowed(key) {
  const s = store()
  for (let i = 0; i < 5; i++) {
    const now = Date.now()
    const got = await s.getWithMetadata(key, { type: 'json' })
    const live = got && got.data.until > now
    if (live && got.data.count >= TRIES) return false
    const next = live ? { count: got.data.count + 1, until: got.data.until } : { count: 1, until: now + WINDOW }
    const { modified } = await s.setJSON(key, next, got ? { onlyIfMatch: got.etag } : { onlyIfNew: true })
    if (modified) return true
  }
  return false
}

export default async (req, context) => {
  if (!sameOrigin(req)) return json({ error: 'Not allowed.' }, 403)
  if (req.method === 'DELETE') return json({ ok: true }, 200, { 'set-cookie': closeSession(req) })
  if (req.method !== 'POST') return json({ error: 'Not found.' }, 404)
  if (!adminPassword())
    return json({ error: 'Setup is not finished. In Netlify, add an environment variable named ADMIN_PASSWORD with at least 12 characters, then redeploy the site.' }, 503)

  const { password } = await req.json().catch(() => ({}))
  if (typeof password !== 'string' || !password || password.length > 200) return json({ error: 'Enter the password.' }, 400)
  const key = `tries/${createHash('sha256').update(context.ip ?? '').digest('hex').slice(0, 24)}`
  if (!(await allowed(key))) return json({ error: 'Too many attempts. Wait 15 minutes and try again.' }, 429)
  const role = await roleFor(password)
  if (!role) return json({ error: "That password isn't right." }, 401)
  await store().delete(key)
  return json({ role }, 200, { 'set-cookie': await openSession(req, role) })
}

export const config = {
  path: '/api/login',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
