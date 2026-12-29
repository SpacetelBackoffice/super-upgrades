(() => {
  const $ = id => document.getElementById(id)
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
  const num = n => n.toLocaleString('en-US')
  const pct = (n, total) => `${(total ? (n / total) * 100 : 0).toFixed(1)}%`
  const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`
  const band = r => (r >= 0.5 ? 'hi' : r >= 0.3 ? 'mid' : 'lo')
  const split = t => `<span>Non CSP ${num(t.non)} (${pct(t.non, t.total)})</span><span>Walk-in BAN ${num(t.ban)} (${pct(t.ban, t.total)})</span>`
  const wide = matchMedia('(min-width: 960px)')

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const parts = iso => iso.split('-').map(Number)
  function dayLabel(iso, short) {
    const [y, m, d] = parts(iso)
    return `${short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1]} ${d}, ${y}`
  }
  function rangeLabel(a, b, short) {
    if (a === b) return dayLabel(a, short)
    const [y1, m1, d1] = parts(a), [y2, m2, d2] = parts(b)
    const name = m => (short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1])
    if (y1 === y2 && m1 === m2) return `${name(m1)} ${d1}-${d2}, ${y1}`
    return `${name(m1)} ${d1}${y1 === y2 ? '' : `, ${y1}`} - ${name(m2)} ${d2}, ${y2}`
  }
  const shift = (iso, days) => new Date(Date.parse(iso) + days * 864e5).toISOString().slice(0, 10)

  let D, first, last, months
  const blank = () => ({ region: new Set(), market: new Set(), store: new Set(), period: 'month' })
  let state = blank()
  let view = 'markets'
  let sort = { key: 'rate', dir: -1 }

  // ---- filters -------------------------------------------------------------
  function range() {
    const p = state.period
    if (p === 'month') return [`${last.slice(0, 7)}-01`, last]
    if (p === 'latest') return [last, last]
    if (p === 'week') return [shift(last, -6), last]
    if (p === 'all') return [first, last]
    if (/^\d{4}-\d\d$/.test(p)) {
      const [y, m] = parts(p)
      const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
      return [`${p}-01`, end > last ? last : end]
    }
    return p.split('_')
  }
  const has = (key, value) => !state[key].size || state[key].has(value)
  const inScope = (s, upTo) =>
    has('region', s.region) && (upTo === 'region' || (has('market', s.market) && (upTo === 'market' || has('store', s.number))))

  // Drop choices that no longer sit inside the filter above them.
  function prune() {
    const markets = new Set(D.stores.filter(s => inScope(s, 'region')).map(s => s.market))
    state.market = new Set([...state.market].filter(m => markets.has(m)))
    const stores = new Set(D.stores.filter(s => inScope(s, 'market')).map(s => s.number))
    state.store = new Set([...state.store].filter(n => stores.has(n)))
  }

  // Filters live in the link, so a filtered view can be shared or bookmarked.
  function save() {
    const q = new URLSearchParams()
    for (const k of ['region', 'market', 'store']) for (const v of state[k]) q.append(k, v)
    if (state.period !== 'month') q.set('dates', state.period)
    const hash = q.toString()
    try { history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search) } catch {}
  }
  function load() {
    state = blank()
    const q = new URLSearchParams(location.hash.slice(1))
    const known = { region: 'region', market: 'market', store: 'number' }
    for (const k in known) {
      const all = new Set(D.stores.map(s => s[known[k]]))
      state[k] = new Set(q.getAll(k).filter(v => all.has(v)))
    }
    const p = q.get('dates') ?? ''
    if (/^(latest|week|all|\d{4}-\d\d|\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d)$/.test(p)) state.period = p
    prune()
  }

  // ---- numbers -------------------------------------------------------------
  const zero = () => ({ total: 0, csp: 0, non: 0, ban: 0 })
  function add(t, r) { t.csp += r[2]; t.non += r[3]; t.ban += r[4]; t.total += r[2] + r[3] + r[4] }
  const finish = t => Object.assign(t, { both: t.non + t.ban, rate: t.total ? (t.non + t.ban) / t.total : 0 })
  const byRate = (a, b) => b.rate - a.rate || b.total - a.total || a.name.localeCompare(b.name)

  function compute() {
    const [from, to] = range()
    const scope = D.stores.map(s => inScope(s))
    const perStore = new Map(), all = zero()
    for (const r of D.rows) {
      const day = D.dates[r[0]]
      if (!scope[r[1]] || day < from || day > to) continue
      if (!perStore.has(r[1])) perStore.set(r[1], { ...zero(), ...D.stores[r[1]] })
      add(perStore.get(r[1]), r)
      add(all, r)
    }
    const stores = [...perStore.values()].filter(s => s.total).map(finish).sort(byRate)
    stores.forEach((s, i) => { s.rank = i + 1 })
    const group = key => {
      const m = new Map()
      for (const s of stores) {
        if (!m.has(s[key])) m.set(s[key], { ...zero(), name: s[key], managers: new Set(), markets: new Set() })
        const g = m.get(s[key])
        for (const k of ['total', 'csp', 'non', 'ban']) g[k] += s[k]
        g.managers.add(s.manager); g.markets.add(s.market)
      }
      return [...m.values()].map(finish).sort(byRate)
    }
    return { from, to, all: finish(all), stores, idle: scope.filter(Boolean).length - stores.length, markets: group('market'), regions: group('region') }
  }

  // ---- drawing -------------------------------------------------------------
  function chosen(key, noun) {
    const v = [...state[key]]
    if (!v.length) return `All ${noun}s`
    if (v.length === 1) return key === 'store' ? D.stores.find(s => s.number === v[0]).name : v[0]
    return `${v.length} ${noun}s`
  }
  const periodName = () => ({ latest: 'Latest day', week: 'Last 7 days', all: 'All dates' })[state.period]

  // With every filter on "All", only the best stores are listed. Any region,
  // market or store choice brings back the complete ranking.
  const TOP = 20
  const topOnly = () => !state.region.size && !state.market.size && !state.store.size

  const HEAD = [['store', 'Store'], ['total', 'Total'], ['csp', 'CSP'], ['both', 'Non-CSP'], ['rate', 'Rate']]
  function drawStores(R) {
    $('store-head').innerHTML = '<th scope="col">#</th>' + HEAD.map(([k, label]) =>
      `<th scope="col"${k === 'store' ? ' class="l"' : ''}${sort.key === k ? ` aria-sort="${sort.dir < 0 ? 'descending' : 'ascending'}"` : ''}><button data-sort="${k}">${label}</button></th>`).join('')
    const top = topOnly() && R.stores.length > TOP
    const rows = top ? R.stores.slice(0, TOP) : [...R.stores]
    const place = state.store.size ? 'Selected stores' : state.market.size ? chosen('market', 'market') : state.region.size === 1 ? `${[...state.region][0]} region` : chosen('region', 'region')
    $('stores-h').textContent = top ? `Top ${TOP} Stores` : 'Store rankings'
    $('stores-sub').textContent = top
      ? `Highest Non-CSP % of ${num(R.stores.length)} stores in all regions. Choose a region to see all of its stores.`
      : `${place} | ${state.store.size ? plural(R.stores.length, 'store') : R.idle ? `${num(R.stores.length)} of ${plural(R.stores.length + R.idle, 'store')}` : `All ${plural(R.stores.length, 'store')}`}`
    $('tab-stores').textContent = top ? `Top ${TOP} Stores` : 'Stores'
    if (sort.key === 'store') rows.sort((a, b) => sort.dir * a.name.localeCompare(b.name))
    else if (sort.key === 'rate') { if (sort.dir > 0) rows.reverse() }
    else rows.sort((a, b) => sort.dir * (a[sort.key] - b[sort.key]) || a.rank - b.rank)
    $('store-rows').innerHTML = rows.map(s => `<tr class="${band(s.rate)}">
      <td class="rank">${s.rank}</td><td class="l">${esc(s.name)}<span class="market">${esc(s.market)}</span></td>
      <td>${num(s.total)}</td><td>${num(s.csp)}</td><td>${num(s.both)}</td>
      <td class="rate">${pct(s.both, s.total)}<span class="split">${split(s)}</span></td></tr>`).join('')
    const t = R.all
    $('store-total').textContent = `${top ? `All ${num(R.stores.length)} stores` : 'Total'}: ${num(t.total)} upgrades | ${num(t.csp)} CSP | ${num(t.both)} Non-CSP | ${pct(t.both, t.total)}`
    $('store-none').textContent = R.idle && !top ? `${plural(R.idle, 'store')} with no upgrades on these dates ${R.idle === 1 ? 'is' : 'are'} not ranked.` : ''
  }

  function drawGroups(R) {
    const regions = view === 'regions'
    $('groups-h').textContent = regions ? 'Region' : 'Market / area manager'
    $('group-list').innerHTML = R[regions ? 'regions' : 'markets'].map((g, i) => `<li><button class="group ${band(g.rate)}" data-drill="${esc(g.name)}">
      <span class="rank">${String(i + 1).padStart(2, '0')}</span><span class="name">${esc(g.name)}</span><span class="rate">${pct(g.both, g.total)}</span>
      <span class="meta"><span>${esc(regions ? plural(g.markets.size, 'market') : [...g.managers].filter(Boolean).sort().join(', '))}</span>
      <span>${num(g.both)} Non-CSP / ${num(g.csp)} CSP / ${num(g.total)} total</span></span>
      <span class="meta split"><span></span><span>${split(g)}</span></span>
      <span class="track"><i style="width:${(g.rate * 100).toFixed(1)}%"></i></span></button></li>`).join('')
  }

  function draw() {
    const R = compute()
    const label = rangeLabel(R.from, R.to)
    $('eyebrow').textContent = `Spacetel / ${state.region.size === 1 ? `${[...state.region][0]} region` : chosen('region', 'region')}`
    $('sub').textContent = `${plural(R.markets.length, 'market')} | ${plural(R.stores.length, 'store')}`
    $('period').textContent = label
    $('f-region').textContent = chosen('region', 'region')
    $('f-market').textContent = chosen('market', 'market')
    $('f-store').textContent = chosen('store', 'store')
    $('f-period').textContent = periodName() ?? rangeLabel(R.from, R.to, true)
    for (const b of document.querySelectorAll('.pick')) {
      const k = b.dataset.open
      b.classList.toggle('on', k === 'period' ? state.period !== 'month' : state[k].size > 0)
    }
    $('reset').hidden = !document.querySelector('.pick.on')

    const empty = !R.all.total
    $('content').hidden = empty
    $('message').hidden = !empty
    if (empty) {
      $('message').innerHTML = `No upgrades for these filters, ${esc(label)}.<button data-reset>Reset filters</button>`
      return
    }
    const t = R.all
    $('k-total').textContent = num(t.total)
    $('k-total-sub').textContent = `CSP ${num(t.csp)} (${pct(t.csp, t.total)})`
    $('k-non').textContent = num(t.both)
    $('k-non-sub').innerHTML = `<span>Non CSP ${num(t.non)}</span><span>Walk-in BAN ${num(t.ban)}</span>`
    $('k-rate').textContent = pct(t.both, t.total)
    $('k-rate-sub').innerHTML = `<span>Non CSP ${pct(t.non, t.total)}</span><span>Walk-in BAN ${pct(t.ban, t.total)}</span>`

    $('main').dataset.view = view
    const shown = wide.matches && view === 'stores' ? 'markets' : view
    for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-pressed', b.dataset.view === shown)
    drawGroups(R)
    drawStores(R)
  }
  function changed() { prune(); save(); draw() }
  function reset() { state = blank(); changed() }

  // ---- filter picker -------------------------------------------------------
  const sheet = $('sheet')
  let open, opener
  function options() {
    if (open === 'region') return [...new Set(D.stores.map(s => s.region))].sort().map(v => ({ v, label: v, head: '' }))
    if (open === 'market') {
      const m = new Map(D.stores.filter(s => inScope(s, 'region')).map(s => [s.market, s.region]))
      return [...m].map(([v, head]) => ({ v, label: v, head })).sort((a, b) => a.head.localeCompare(b.head) || a.label.localeCompare(b.label))
    }
    return D.stores.filter(s => inScope(s, 'market')).map(s => ({ v: s.number, label: s.name, head: s.market, note: s.number }))
      .sort((a, b) => a.head.localeCompare(b.head) || a.label.localeCompare(b.label))
  }
  function drawSheet() {
    if (open === 'period') {
      const [a, b] = range()
      const radio = (v, label, note) => `<label class="opt"><input type="radio" name="p" value="${v}"${state.period === v ? ' checked' : ''}>${label}<small>${note}</small></label>`
      $('sheet-body').innerHTML =
        radio('month', 'Month to date', rangeLabel(`${last.slice(0, 7)}-01`, last, true)) +
        radio('latest', 'Latest day', dayLabel(last, true)) +
        radio('week', 'Last 7 days', rangeLabel(shift(last, -6), last, true)) +
        months.slice(1).map(m => radio(m, `${MONTHS[parts(m)[1] - 1]} ${parts(m)[0]}`, '')).join('') +
        radio('all', 'All dates', rangeLabel(first, last, true)) +
        `<p class="opt-head">Custom dates</p><div class="custom">
          <label>From<input type="date" id="c-from" min="${first}" max="${last}" value="${a}"></label>
          <label>To<input type="date" id="c-to" min="${first}" max="${last}" value="${b}"></label></div>`
      return
    }
    const words = $('sheet-search').value.toLowerCase().split(/\s+/).filter(Boolean)
    const list = options().filter(o => words.every(w => `${o.label} ${o.head} ${o.note ?? ''}`.toLowerCase().includes(w)))
    let head = ''
    $('sheet-body').innerHTML =
      (words.length ? '' : `<label class="opt all"><input type="checkbox" value=""${state[open].size ? '' : ' checked'}>All ${open}s</label>`) +
      (list.map(o => {
        const h = o.head !== head ? `<p class="opt-head">${esc((head = o.head))}</p>` : ''
        return `${h}<label class="opt"><input type="checkbox" value="${esc(o.v)}"${state[open].has(o.v) ? ' checked' : ''}>${esc(o.label)}${o.note ? `<small>${esc(o.note)}</small>` : ''}</label>`
      }).join('') || `<p class="message">No ${open} matches that search.</p>`)
  }
  function place() {
    sheet.style.left = sheet.style.top = sheet.style.maxHeight = ''
    if (!wide.matches || !opener) return
    const r = opener.getBoundingClientRect()
    const room = Math.max(320, Math.min(560, innerHeight - r.bottom - 14))
    sheet.style.left = `${Math.min(r.left, innerWidth - 376)}px`
    sheet.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - room - 8))}px`
    sheet.style.maxHeight = `${room}px`
  }
  function openSheet(btn) {
    open = btn.dataset.open
    opener = btn
    $('sheet-h').textContent = open === 'period' ? 'Dates' : `Choose ${open}s`
    $('sheet-search').value = ''
    $('sheet-search').hidden = open === 'period' || open === 'region'
    $('sheet-search').placeholder = open === 'store' ? 'Store name, number or market' : 'Market or region'
    $('sheet-search').setAttribute('aria-label', `Search ${open}s`)
    drawSheet()
    sheet.showModal()
    $('sheet-body').scrollTop = 0
    if (!wide.matches) $('sheet-done').focus() // don't pop the phone keyboard
    place()
  }
  $('sheet-search').addEventListener('input', drawSheet)
  $('sheet-done').addEventListener('click', () => sheet.close())
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close() })
  $('sheet-body').addEventListener('change', e => {
    const el = e.target
    if (el.type === 'date') {
      let a = $('c-from').value, b = $('c-to').value
      if (!a || !b) return
      if (a > b) { if (el.id === 'c-from') $('c-to').value = b = a; else $('c-from').value = a = b }
      state.period = `${a}_${b}`
      for (const r of $('sheet-body').querySelectorAll('[type=radio]')) r.checked = false
    } else if (el.type === 'radio') {
      state.period = el.value
      const [a, b] = range()
      $('c-from').value = a; $('c-to').value = b
    } else {
      if (!el.value) state[open].clear()
      else if (el.checked) state[open].add(el.value)
      else state[open].delete(el.value)
      for (const c of $('sheet-body').querySelectorAll('[type=checkbox]')) c.checked = c.value ? state[open].has(c.value) : !state[open].size
    }
    changed()
  })

  // ---- clicks --------------------------------------------------------------
  document.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b || !D) return
    if (b.classList.contains('pick')) openSheet(b)
    else if (b.id === 'reset' || 'reset' in b.dataset) reset()
    else if (b.dataset.view) { view = b.dataset.view; draw() }
    else if (b.dataset.sort) {
      const k = b.dataset.sort
      sort = { key: k, dir: sort.key === k ? -sort.dir : k === 'store' ? 1 : -1 }
      draw()
      document.querySelector(`[data-sort=${k}]`).focus()
    } else if (b.dataset.drill) {
      const regions = view === 'regions'
      state[regions ? 'region' : 'market'] = new Set([b.dataset.drill])
      view = regions || wide.matches ? 'markets' : 'stores'
      changed()
      scrollTo(0, 0)
    }
  })
  wide.addEventListener('change', () => { if (sheet.open) sheet.close(); if (D) draw() })
  addEventListener('hashchange', () => { if (D) { load(); draw() } })

  // ---- sign in and data ----------------------------------------------------
  let role = null, passwordChanged = null, manage
  const when = t => new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })

  async function api(path, method = 'GET', body) {
    let res
    try {
      res = await fetch(`/api/${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) })
    } catch {
      throw new Error("Can't reach the dashboard. Check your connection and try again.")
    }
    const out = await res.json().catch(() => ({}))
    if (res.ok) return out
    if (res.status === 401 && path !== 'login') signedOut()
    throw Object.assign(new Error(out.error ?? (res.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'Something went wrong. Try again.')), { status: res.status })
  }

  function signedOut() {
    role = null
    D = undefined
    for (const d of document.querySelectorAll('dialog[open]')) d.close()
    for (const id of ['content', 'filters', 'account', 'message']) $(id).hidden = true
    for (const id of ['sub', 'period', 'through']) $(id).textContent = '\u00a0'
    for (const id of ['group-list', 'store-rows', 'files']) $(id).innerHTML = ''
    $('eyebrow').textContent = 'Spacetel'
    $('login').hidden = false
    if (matchMedia('(hover: hover)').matches) $('login-pw').focus()
  }

  async function refresh() {
    const out = await api('data')
    role = out.role; passwordChanged = out.passwordChanged; D = out.data
    $('login').hidden = true
    $('account').hidden = false
    $('manage-open').hidden = role !== 'admin'
    if (!D.dates.length) {
      $('content').hidden = $('filters').hidden = true
      $('message').hidden = false
      $('message').textContent = role === 'admin' ? 'No data yet. Choose Update data to upload the first file.' : 'No data has been uploaded yet.'
      return
    }
    $('filters').hidden = false
    first = D.dates[0]; last = D.dates[D.dates.length - 1]
    months = [...new Set(D.dates.map(d => d.slice(0, 7)))].reverse()
    $('through').textContent = `Data through ${dayLabel(last, true)}`
    $('files-h').textContent = `${plural(D.files.length, 'data file')}, newest from ${when(Math.max(...D.files.map(f => f.stamp)))}`
    $('files').innerHTML = D.files.map(f => `<li>${esc(f.name)}: ${rangeLabel(f.from, f.to, true)}, ${f.used === f.rows ? `${num(f.rows)} rows` : f.used ? `${num(f.used)} of ${num(f.rows)} rows used, the rest replaced by a newer file` : 'replaced by a newer file'}</li>`).join('')
    load()
    draw()
  }

  async function start() {
    try {
      await refresh()
    } catch (err) {
      if (err.status === 401) return
      $('message').hidden = false
      $('message').textContent = err.message
    }
  }

  $('login').addEventListener('submit', async e => {
    e.preventDefault()
    $('login-status').textContent = ''
    $('login-go').disabled = true
    try {
      await api('login', 'POST', { password: $('login-pw').value })
      $('login-pw').value = ''
      await refresh()
    } catch (err) {
      $('login-status').textContent = err.message
    } finally {
      $('login-go').disabled = false
    }
  })
  $('login-show').addEventListener('change', e => { $('login-pw').type = e.target.checked ? 'text' : 'password' })
  $('signout').addEventListener('click', async () => {
    try { await api('login', 'DELETE'); signedOut() } catch (err) { alert(err.message) }
  })
  $('manage-open').addEventListener('click', async () => {
    try {
      manage ??= await import('./manage.js')
      manage.openManage({ api, refresh, rangeLabel, dayLabel, when, state: () => ({ D, passwordChanged }) })
    } catch { alert("The upload panel didn't load. Refresh the page and try again.") }
  })
  start()
})()
