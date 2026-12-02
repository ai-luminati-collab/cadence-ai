import { formatName, postLink, type CompetitorPost } from './data'

export const auditColumns = ['link', 'date', 'format', 'first line', 'likes', 'comments', 'views', 'account median']

function rowsFromCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let closed = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (char === '"') { quoted = false; closed = true }
      else field += char
      continue
    }
    if (char === '"') {
      if (field || closed) throw new Error('A CSV field has an unexpected quote.')
      quoted = true
    } else if (char === ',') {
      row.push(field)
      field = ''
      closed = false
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      rows.push([...row, field])
      row = []
      field = ''
      closed = false
    } else if (closed) {
      throw new Error('A quoted CSV field must end at the next comma or newline.')
    } else field += char
  }
  if (quoted) throw new Error('A CSV field is missing its closing quote.')
  if (row.length || field || closed) rows.push([...row, field])
  return rows.filter(cells => cells.some(cell => cell.trim()))
}

export function parseCompetitorCsv(text: string, today = new Date().toISOString().slice(0, 10)): CompetitorPost[] {
  if (text.length > 300_000) throw new Error('The audit CSV is too large.')
  const [header, ...rows] = rowsFromCsv(text.replace(/^\uFEFF/, ''))
  if (header?.map(s => s.trim().toLowerCase()).join(',') !== auditColumns.join(',')) {
    throw new Error('Use these CSV columns in order: ' + auditColumns.join(', ') + '.')
  }
  if (!rows.length || rows.length > 200) throw new Error('Add between 1 and 200 audit rows.')
  const links = new Set<string>()
  return rows.map((row, index) => {
    const [rawLink, date, rawFormat, firstLine, ...rawCounts] = row.map(s => s.trim())
    const link = postLink(rawLink)
    const format = rawFormat && formatName(rawFormat)
    const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date) && date <= today
    const counts = rawCounts.map(value => value === '' ? undefined : !/^\d+(?:\.\d+)?$/.test(value) ? NaN : Number(value))
    if (row.length !== auditColumns.length || !link || !dateValid || !format || links.has(link.url) ||
      counts.some((value, i) => value !== undefined && (!Number.isFinite(value) || value < 0 || (i < 3 && !Number.isSafeInteger(value)))) ||
      counts.slice(0, 3).every(value => value === undefined) || firstLine.length > 1000) {
      throw new Error('Check the link, date, format and numbers on CSV row ' + (index + 2) + '.')
    }
    links.add(link.url)
    const [likes, comments, views, accountMedian] = counts
    return { link: link.url, date, format, firstLine, likes, comments, views, accountMedian }
  })
}
