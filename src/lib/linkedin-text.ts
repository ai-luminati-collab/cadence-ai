/**
 * LinkedIn "little text" escaping for the Posts API `commentary` field.
 * Docs: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format
 *
 * Every reserved character must be escaped with a backslash, "even if those characters are not
 * used in one of the supported elements", otherwise LinkedIn can cut the post off or reject it.
 * Hashtags are left as hashtags: plain `#word`, or the hashtag template when the word has an underscore.
 */

const RESERVED = /[\\|{}@[\]()<>#*_~]/g
const escapeReserved = (text: string) => text.replace(RESERVED, (ch) => `\\${ch}`)

// '#' at the start or after a non-word character, then letters/digits with at least one letter ("#1" is not a hashtag)
const HASHTAG = /(^|[^\p{L}\p{N}_#&/])#(?=[\p{N}_]*\p{L})([\p{L}\p{N}_]+)/gu

export function escapeLinkedInCommentary(text: string): string {
  let out = ''
  let last = 0
  for (const m of text.matchAll(HASHTAG)) {
    const start = m.index + m[1].length
    out += escapeReserved(text.slice(last, start))
    out += m[2].includes('_') ? `{hashtag|\\#|${escapeReserved(m[2])}}` : `#${m[2]}`
    last = start + 1 + m[2].length
  }
  return out + escapeReserved(text.slice(last))
}
