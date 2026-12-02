import { createHash } from 'node:crypto'
import { newOffer, stockSchema, webLink, type Offer } from './catalog'

function csvRows(text: string, delimiter: string) {
  const rows: string[][] = [[]]
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '"' && quoted && text[i + 1] === '"') { field += char; i++; continue }
    if (char === '"' && (quoted || !field)) { quoted = !quoted; continue }
    if (quoted || ![delimiter, '\n', '\r'].includes(char)) { field += char; continue }
    rows.at(-1)?.push(field.trim())
    field = ''
    if (char === delimiter) continue
    if (char === '\r' && text[i + 1] === '\n') i++
    rows.push([])
  }
  if (quoted) throw new Error('Close the quoted cell and paste again.')
  rows.at(-1)?.push(field.trim())
  return rows.filter(row => row.some(Boolean))
}

export function parseSpreadsheet(text: string, now = new Date()): Offer[] {
  const rows = csvRows(text, text.split(/\r?\n/)[0].includes('\t') ? '\t' : ',')
  if (rows[0]?.[0].toLowerCase() === 'name') rows.shift()
  return rows.slice(0, 350).map(([name, price, url, stockValue], index) => {
    if (!name || url && !webLink.safeParse(url).success) throw new Error(`Check the name and listing link in row ${index + 1}.`)
    const stock = stockSchema.safeParse(stockValue?.toLowerCase().replace(/[- ]/g, '_'))
    return { ...newOffer(`sheet:${createHash('sha256').update(url || name).digest('hex')}:${index}`, name), price: price || undefined, priceSource: price ? 'owner' : undefined,
      link: url || undefined, stock: stock.success ? stock.data : 'unknown', stockSource: stock.success ? 'owner' : undefined,
      stockCheckedAt: stock.success ? now.toISOString() : undefined }
  })
}
