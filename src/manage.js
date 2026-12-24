// The admin panel. Loaded only after an admin opens it.
import { readXlsx } from '../lib/read-xlsx.mjs'

const $ = id => document.getElementById(id)
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const num = n => n.toLocaleString('en-US')
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`

let ctx // { api, refresh, state(), rangeLabel, dayLabel }
let ready = []

function status(id, text, kind = '') {
  $(id).textContent = text
  $(id).className = `status ${kind}`
}

/** What publishing this book would do to the days already on the dashboard. */
function compare(book, D) {
  const have = new Set(D.dates)
  const days = [...new Set(book.cells.map(c => c[0]))].sort()
  const added = days.filter(d => !have.has(d))
  const now = {}, next = {}
  for (const r of D.rows) {
    const k = `${D.stores[r[1]].region}|${D.dates[r[0]]}`
    now[k] = (now[k] ?? 0) + r[2] + r[3] + r[4]
  }
  for (const c of book.cells) {
    const k = `${book.stores[c[1]][1]}|${c[0]}`
    next[k] = (next[k] ?? 0) + c[2] + c[3] + c[4]
  }
  const fewer = Object.keys(next).filter(k => next[k] < (now[k] ?? 0)).map(k => {
    const [region, day] = k.split('|')
    return `${region}, ${ctx.dayLabel(day, true)}: ${num(now[k])} now, ${num(next[k])} in this file`
  })
  return { days, added, fewer }
}

async function choose(files) {
  ready = []
  $('up-list').innerHTML = ''
  $('up-publish').hidden = true
  if (!files.length) return status('up-status', '')
  status('up-status', 'Reading…')
  await new Promise(r => setTimeout(r, 30)) // let "Reading…" appear
  try {
    for (const f of files) ready.push(await readXlsx(f.name, await f.arrayBuffer()))
  } catch (err) {
    ready = []
    return status('up-status', `${err.message}\nNothing was uploaded.`, 'bad')
  }
  // Publish oldest save first, so the newest file has the last word.
  ready.sort((a, b) => a.stamp - b.stamp || a.to.localeCompare(b.to))
  const { D } = ctx.state()
  $('up-list').innerHTML = ready.map(b => {
    const c = compare(b, D)
    const regions = new Set(b.stores.map(s => s[1])).size, stores = new Set(b.stores.map(s => s[0])).size
    const replaced = c.days.length - c.added.length
    return `<li><strong>${esc(b.name)}</strong>
      <span>${ctx.rangeLabel(b.from, b.to, true)} · ${plural(b.rows, 'row')} · ${plural(stores, 'store')} in ${plural(regions, 'region')}</span>
      <span>${c.added.length ? `Adds ${plural(c.added.length, 'new day')}. ` : ''}${replaced ? `Replaces ${plural(replaced, 'day')} already on the dashboard.` : ''}</span>
      ${c.fewer.length ? `<span class="warn">Check this file is complete. The dashboard already has more upgrades for:<br>${c.fewer.slice(0, 4).map(esc).join('<br>')}${c.fewer.length > 4 ? `<br>and ${c.fewer.length - 4} more` : ''}</span>` : ''}</li>`
  }).join('')
  status('up-status', '')
  $('up-publish').textContent = `Publish ${plural(ready.length, 'file')}`
  $('up-publish').hidden = false
}

async function publish() {
  const total = ready.length
  $('up-publish').disabled = $('up-file').disabled = true
  try {
    while (ready.length) {
      status('up-status', `Publishing ${total - ready.length + 1} of ${total}…`)
      await ctx.api('files', 'POST', ready[0])
      ready.shift()
    }
    await ctx.refresh()
    $('up-list').innerHTML = ''
    $('up-file').value = ''
    $('up-publish').hidden = true
    const { D } = ctx.state()
    status('up-status', `Published. The dashboard now has data through ${ctx.dayLabel(D.dates[D.dates.length - 1], true)}.`, 'good')
  } catch (err) {
    status('up-status', `${total - ready.length} of ${total} published. ${err.message}`, 'bad')
  } finally {
    $('up-publish').disabled = $('up-file').disabled = false
  }
  drawFiles()
}

function drawFiles() {
  const { D, passwordChanged } = ctx.state()
  $('file-list').innerHTML = [...D.files].reverse().map(f => `<li><div><strong>${esc(f.name)}</strong>
    <span>${ctx.rangeLabel(f.from, f.to, true)} · ${f.used === f.rows ? 'in use' : f.used ? `${num(f.used)} of ${num(f.rows)} rows in use` : 'replaced by a newer file'}</span>
    <span>${f.id ? `Uploaded ${ctx.when(f.stamp)}` : 'From GitHub'}</span></div>
    ${f.id ? `<button class="link" data-remove="${esc(f.id)}">Remove</button>` : ''}</li>`).join('') || '<li>No files yet.</li>'
  $('pw-note').textContent = passwordChanged ? `Last changed ${ctx.when(passwordChanged)}.` : 'Not set yet. Until you set one, only the admin password works.'
}

async function remove(button) {
  if (!button.dataset.sure) { // first press asks, second press removes
    button.dataset.sure = '1'
    button.textContent = 'Remove this file?'
    button.classList.add('sure')
    return
  }
  button.disabled = true
  try {
    await ctx.api(`files/${button.dataset.remove}`, 'DELETE')
    await ctx.refresh()
    status('files-status', 'Removed. Older files are used again for those days.', 'good')
    drawFiles()
  } catch (err) {
    status('files-status', err.message, 'bad')
    button.disabled = false
  }
}

async function password(e) {
  e.preventDefault()
  const value = $('pw-new').value
  if (value.length < 8) return status('pw-status', 'Use at least 8 characters.', 'bad')
  $('pw-save').disabled = true
  try {
    await ctx.api('password', 'POST', { password: value })
    $('pw-new').value = ''
    await ctx.refresh()
    drawFiles()
    status('pw-status', 'Password changed. Everyone using the old one has been signed out.', 'good')
  } catch (err) {
    status('pw-status', err.message, 'bad')
  } finally {
    $('pw-save').disabled = false
  }
}

export function openManage(context) {
  const firstTime = !ctx
  ctx = context
  if (firstTime) {
    $('up-file').addEventListener('change', e => choose([...e.target.files]))
    $('up-publish').addEventListener('click', publish)
    $('file-list').addEventListener('click', e => { const b = e.target.closest('[data-remove]'); if (b) remove(b) })
    $('pw-form').addEventListener('submit', password)
    $('pw-show').addEventListener('change', e => { $('pw-new').type = e.target.checked ? 'text' : 'password' })
    $('manage-done').addEventListener('click', () => $('manage').close())
  }
  for (const id of ['up-status', 'files-status', 'pw-status']) status(id, '')
  drawFiles()
  $('manage').showModal()
}
