// Shared by the browser upload, the Netlify function and the build.
// A "book" is one workbook boiled down to counts per day and store. Employee
// IDs, BAN and CTN are never part of it.

const COLUMNS = {
  code: ['location code'],
  region: ['region'],
  market: ['district name', 'market'],
  manager: ['area managers', 'area manager'],
  store: ['store names', 'store name'],
  date: ['activity date'],
  qty: ['qty', 'quantity'],
  type: ['csp or non csp'],
}
// Spaces, dashes, brackets and capitals are ignored. "New BAN" is the old name for "Walk-in BAN".
const TYPES = { csp: 0, noncsp: 1, noncspwalkinban: 2, noncspnewban: 2 }
const EXCEL_ERROR = /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!|NULL!|NUM!)/

const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim()

function toISO(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10)
  if (typeof v === 'number' && v > 40000 && v < 80000)
    return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10)
  const s = clean(v)
  let y, m, d
  let hit = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/) // MM/DD/YYYY
  if (hit) [, m, d, y] = hit
  else if ((hit = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [, y, m, d] = hit
  else return null
  const t = new Date(Date.UTC(+y, +m - 1, +d))
  return t.getUTCMonth() === +m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : null
}

/** Turns the first sheet (rows of cells) into a book, or throws a readable error. */
export function toBook(name, sheet, saved = 0) {
  const header = (sheet[0] ?? []).map(h => clean(h).toLowerCase())
  const at = {}
  for (const [key, names] of Object.entries(COLUMNS)) {
    at[key] = header.findIndex(h => names.includes(h))
    if (at[key] < 0) throw new Error(`${name}: column "${names[0]}" is missing from row 1 of the first sheet.`)
  }

  const stores = [], storeAt = new Map(), cells = new Map(), problems = []
  let rows = 0
  sheet.slice(1).forEach((r, i) => {
    if (r.every(v => clean(v) === '')) return
    const code = clean(r[at.code])
    const region = clean(r[at.region]).replace(/ Region$/i, '')
    const market = clean(r[at.market]).replace(/ District$/i, '')
    const manager = clean(r[at.manager])
    const store = clean(r[at.store])
    const date = toISO(r[at.date])
    const qty = Number(r[at.qty])
    const type = TYPES[clean(r[at.type]).toLowerCase().replace(/[^a-z]/g, '')]
    const bad = []
    for (const [k, v] of Object.entries({ code, region, market, store }))
      if (!v || EXCEL_ERROR.test(v)) bad.push(`${COLUMNS[k][0]} is blank or an Excel error`)
    if (!date) bad.push(`activity date "${clean(r[at.date])}" is not a date`)
    if (clean(r[at.qty]) === '' || !Number.isFinite(qty)) bad.push(`qty "${clean(r[at.qty])}" is not a number`)
    if (type === undefined) bad.push(`"${clean(r[at.type])}" is not CSP, Non CSP or Non CSP (Walk-in BAN)`)
    if (bad.length) return problems.push(`row ${i + 2}: ${bad.join('; ')}`)

    const info = [code, region, market, EXCEL_ERROR.test(manager) ? '' : manager, store]
    const id = info.join('|')
    if (!storeAt.has(id)) storeAt.set(id, stores.push(info) - 1)
    const s = storeAt.get(id), key = `${date}|${s}`
    if (!cells.has(key)) cells.set(key, [date, s, 0, 0, 0, 0])
    const cell = cells.get(key)
    cell[2 + type] += qty
    cell[5]++
    rows++
  })
  if (problems.length)
    throw new Error(`${name}: ${problems.length} row(s) can't be read. Fix them and upload the file again.\n${problems.slice(0, 20).join('\n')}`)
  if (!rows) throw new Error(`${name}: no data rows found.`)

  const dates = [...cells.values()].map(c => c[0]).sort()
  return { name, stamp: saved, from: dates[0], to: dates.at(-1), rows, stores, cells: [...cells.values()] }
}

function shortName(full, code, aliases) {
  const number = full.match(/^\d+/)?.[0] ?? code.slice(-3)
  const name = full.replace(/^\d+\s*:\s*/, '').replace(/^Spacetel[^-]*-\s*/i, '')
  return { number, name: aliases[number] ?? name }
}

/**
 * Merges books. When two contain the same day, the one with the newest stamp
 * is used for that region (or store) and day. Days are replaced whole, never
 * added together, so uploading twice can't double count.
 */
export function merge(books, aliases = {}) {
  books = [...books].sort((a, b) => a.stamp - b.stamp || a.to.localeCompare(b.to) || a.name.localeCompare(b.name))
  let kept = []
  books.forEach((book, b) => {
    const covered = new Set()
    const cells = book.cells.map(([date, s, csp, non, ban, n]) => {
      const [code, region, market, manager, store] = book.stores[s]
      covered.add(`r|${region}|${date}`).add(`s|${code}|${date}`)
      return { b, date, code, region, market, manager, store, counts: [csp, non, ban], n }
    })
    kept = kept.filter(c => !covered.has(`r|${c.region}|${c.date}`) && !covered.has(`s|${c.code}|${c.date}`)).concat(cells)
  })

  // A store always appears under its most recent market and manager.
  const latest = new Map()
  for (const c of kept) if (!latest.has(c.code) || c.date >= latest.get(c.code).date) latest.set(c.code, c)
  const list = [...latest.values()].map(c => ({
    code: c.code, ...shortName(c.store, c.code, aliases), region: c.region, market: c.market, manager: c.manager,
  }))
  // Same name twice (e.g. three "Long Beach" stores): add the store number.
  const count = {}
  for (const s of list) count[s.name] = (count[s.name] ?? 0) + 1
  for (const s of list) if (count[s.name] > 1) s.name = `${s.name} (${s.number})`
  list.sort((a, b) => a.name.localeCompare(b.name))

  const dates = [...new Set(kept.map(c => c.date))].sort()
  const storeAt = new Map(list.map((s, i) => [s.code, i]))
  const dateAt = new Map(dates.map((d, i) => [d, i]))
  const rows = new Map()
  for (const c of kept) {
    const key = `${dateAt.get(c.date)}|${storeAt.get(c.code)}`
    if (!rows.has(key)) rows.set(key, [dateAt.get(c.date), storeAt.get(c.code), 0, 0, 0])
    c.counts.forEach((q, i) => { rows.get(key)[2 + i] += q })
  }
  const used = books.map(() => 0)
  for (const c of kept) used[c.b] += c.n
  return {
    files: books.map((b, i) => ({ id: b.id, name: b.name, from: b.from, to: b.to, rows: b.rows, used: used[i], stamp: b.stamp })),
    dates,
    stores: list.map(({ code, ...s }) => s),
    rows: [...rows.values()], // [date, store, CSP, Non CSP, Non CSP (Walk-in BAN)]
  }
}

/** Checks a book that arrived over the network. Returns a clean copy or throws. */
export function checkBook(b) {
  const fail = () => { throw new Error('That upload is not a valid data file.') }
  const day = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d))
  const text = (s, max) => typeof s === 'string' && s.length <= max
  if (!b || !text(b.name, 200) || !Array.isArray(b.stores) || !Array.isArray(b.cells)) fail()
  if (!b.stores.length || b.stores.length > 5000 || !b.cells.length || b.cells.length > 400000) fail()
  const stores = b.stores.map(s => {
    if (!Array.isArray(s) || s.length !== 5 || !s.every(v => text(v, 200)) || !s[0] || !s[1] || !s[2] || !s[4]) fail()
    return [...s]
  })
  let rows = 0
  const cells = b.cells.map(c => {
    if (!Array.isArray(c) || c.length !== 6 || !day(c[0]) || !stores[c[1]] || !c.slice(1).every(Number.isFinite)) fail()
    rows += c[5]
    return [...c]
  })
  const dates = cells.map(c => c[0]).sort()
  return { name: b.name, from: dates[0], to: dates.at(-1), rows, stores, cells }
}
