import { checkBook } from '../../lib/core.mjs'
import { addBook, adminPassword, dataset, json, removeBook, roleFor, sameOrigin, session, setViewerPassword, store } from '../../lib/server.mjs'

export default async req => {
  const { pathname } = new URL(req.url)
  const role = await session(req)
  if (!role) return json({ error: 'Sign in to continue.', setup: !adminPassword() }, 401)

  if (req.method === 'GET' && pathname === '/api/data') {
    const data = await dataset()
    if (role !== 'admin') return json({ role, data: { ...data, files: data.files.map(({ id, ...f }) => f) } })
    const auth = await store().get('auth', { type: 'json' })
    return json({ role, passwordChanged: auth?.changed ?? null, data })
  }

  if (role !== 'admin' || !sameOrigin(req)) return json({ error: 'Only the admin can do this.' }, 403)

  if (req.method === 'POST' && pathname === '/api/files') {
    let book
    try { book = checkBook(await req.json()) } catch { return json({ error: 'That upload is not a valid data file.' }, 400) }
    await addBook(book)
    return json({ ok: true })
  }
  const file = pathname.match(/^\/api\/files\/(\d+-[0-9a-f]{8})$/)
  if (req.method === 'DELETE' && file) {
    await removeBook(file[1])
    return json({ ok: true })
  }
  if (req.method === 'POST' && pathname === '/api/password') {
    const { password } = await req.json().catch(() => ({}))
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) return json({ error: 'Use at least 8 characters.' }, 400)
    if ((await roleFor(password)) === 'admin') return json({ error: 'Choose a password that is different from the admin password.' }, 400)
    await setViewerPassword(password)
    return json({ ok: true })
  }
  return json({ error: 'Not found.' }, 404)
}

export const config = { path: ['/api/data', '/api/files', '/api/files/:id', '/api/password'] }
