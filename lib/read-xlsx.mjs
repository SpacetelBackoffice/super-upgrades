// Opens an .xlsx file and returns its book. Works in Node and in the browser.
import { unzipSync, strFromU8 } from 'fflate'
import { readSheet } from 'read-excel-file/universal-single-thread'
import { toBook } from './core.mjs'

export async function readXlsx(name, buffer) {
  if (!/\.xls[xm]$/i.test(name)) throw new Error(`${name}: save it as .xlsx and try again.`)
  let sheet, saved = 0
  try {
    const part = unzipSync(new Uint8Array(buffer), { filter: f => f.name === 'docProps/core.xml' })['docProps/core.xml']
    const hit = part && strFromU8(part).match(/<dcterms:modified[^>]*>([^<]+)</)
    if (hit) saved = Date.parse(hit[1]) || 0
    sheet = await readSheet(new Blob([buffer]))
  } catch {
    throw new Error(`${name}: this file can't be opened. Check that it is an Excel workbook without a password.`)
  }
  return toBook(name, sheet, saved)
}
