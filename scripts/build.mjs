import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { merge } from '../lib/core.mjs'
import { readXlsx } from '../lib/read-xlsx.mjs'

try {
  const aliases = JSON.parse(await readFile('config/store-names.json', 'utf8'))
  const names = (await readdir('data').catch(() => [])).filter(n => !n.startsWith('~$') && !n.startsWith('.'))
  const wrong = names.filter(n => /\.(xls|xlsb|csv|numbers)$/i.test(n))
  if (wrong.length) throw new Error(`Save as .xlsx and upload again: ${wrong.join(', ')}`)
  const books = []
  for (const n of names.filter(n => /\.xls[xm]$/i.test(n))) books.push(await readXlsx(n, await readFile(`data/${n}`)))

  // The numbers go into the password-checked function, never into the public site folder.
  const id = createHash('sha256').update(JSON.stringify([books, aliases])).digest('hex')
  await rm('generated', { recursive: true, force: true })
  await mkdir('generated')
  await writeFile('generated/books.mjs', `export default ${JSON.stringify({ id, aliases, books })}\n`)

  await rm('dist', { recursive: true, force: true })
  await cp('site', 'dist', { recursive: true })
  await build({ entryPoints: ['src/manage.js'], outfile: 'dist/manage.js', bundle: true, format: 'esm', minify: true, target: ['es2020'], logLevel: 'warning' })

  const data = merge(books, aliases)
  for (const f of data.files) console.log(`${f.name}: ${f.from} to ${f.to}, ${f.used} of ${f.rows} rows used`)
  const sum = i => data.rows.reduce((t, r) => t + r[i], 0)
  console.log(`GitHub data: ${sum(2)} CSP, ${sum(3)} Non CSP, ${sum(4)} Non CSP (Walk-in BAN) across ${data.stores.length} stores and ${data.dates.length} days`)
} catch (err) {
  console.error(`\nBUILD STOPPED - the live dashboard has not changed.\n${err.message}\n`)
  process.exit(1)
}
