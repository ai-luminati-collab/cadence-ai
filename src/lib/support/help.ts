import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

type Article = { title: string; aliases: string[]; answer: string }
export const helpGap = 'I couldn’t find that in BLANC’s help articles. Use Contact support to ask the team.'
const normalized = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  .replace(/^(?:(?:please|can you|could you|tell me|how do i|how can i|where do i|what is|what are|how does|i want to)\s+)+/u, '')
  .replace(/\s+(?:in|on|with|about) blanc$/u, '').trim()

export function readHelpArticle(markdown: string): Article[] {
  return markdown.split(/^## /m).slice(1).flatMap(section => {
    const match = section.match(/^([^\n]+)\n<!-- match: ([^\n]+) -->\n([\s\S]+)$/)
    return match ? [{ title: match[1], aliases: [match[1], ...match[2].split('|')].map(normalized), answer: match[3].trim() }] : []
  })
}

export function answerHelp(question: string, articles: Article[]) {
  const query = normalized(question)
  const answer = articles.find(article => article.aliases.includes(query))
  return answer ? { found: true, title: answer.title, answer: answer.answer } : { found: false, answer: helpGap }
}

let index: Promise<Article[]> | undefined
export function helpArticles() {
  const directory = join(process.cwd(), 'src', 'knowledge-base', 'help')
  index ??= readdir(directory).then(files => Promise.all(files.filter(name => name.endsWith('.md')).sort()
    .map(name => readFile(join(directory, name), 'utf8').then(readHelpArticle)))).then(files => files.flat())
    .catch(error => { index = undefined; throw error })
  return index
}
