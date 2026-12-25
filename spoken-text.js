// What to read aloud from a chat reply: its sentences, without
// the parts that only make sense on screen.

const MAX_CHARS = 50_000
const PAUSE_MS = 250

// Where a footnote or a reference link leads: "[^1]: …", "[docs]: https://…".
const DEFINITION = /^\s{0,3}\[(?:\^[^\]]+\]:|[^\]]+\]:\s*<?(?:[a-z][\w+.-]*:|[/#.])\S*(?:\s+["'(].*)?\s*$)/i

const inline = (text) => text
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[\^[^\]]+\]/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/(^|[^\w\]])\[([^\]]+)\]\[[^\]]*\]/g, '$1$2')
  .replace(/<?https?:\/\/[^\s>)]+>?/g, '')
  .replace(/\(\s*\)/g, '')
  .replace(/<\/?[a-z][^>]*>/gi, '')
  .replace(/`+([^`]*)`+/g, '$1')
  .replace(/(\*\*|__|~~)(?=\S)(.+?)\1/g, '$2')
  .replace(/(^|[^\w*])[*_](?=\S)([^*_\n]+)[*_](?!\w)/g, '$1$2')
  .replace(/\s+/g, ' ')
  .trim()

const tableRow = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()).filter(Boolean).join(', ')

/** The paragraphs to read from Markdown (or plain text): code blocks, images,
 *  addresses and formatting marks are left out. */
export function spokenParagraphs(markdown) {
  const lines = String(markdown || '').replace(/<!--[\s\S]*?-->/g, '').split('\n')
  const paragraphs = []
  let open = false
  let fence = ''
  for (const line of lines) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (mark?.startsWith(fence) && !line.trim().slice(mark.length)) fence = ''
      continue
    }
    if (mark) { fence = mark; open = false; continue }
    if (!line.trim() || /^\s*([-*_=]\s*){3,}$/.test(line)) { open = false; continue }
    if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) || DEFINITION.test(line)) continue
    const own = /^\s*(#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\|)/.test(line)
    const text = inline(/^\s*\|/.test(line) ? tableRow(line)
      : line.replace(/^\s*(?:>\s?)*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?)?/, ''))
    if (!text) continue
    if (own || !open) paragraphs.push(text)
    else paragraphs[paragraphs.length - 1] += ` ${text}`
    open = true
  }
  return paragraphs
}

/** A Speech Document for one reply, or null with nothing to say. */
export function documentFromItem(item) {
  const segments = []
  let left = MAX_CHARS
  for (const text of spokenParagraphs(item?.markdown || item?.text)) {
    if (text.length > left || segments.length === 500) break
    left -= text.length
    segments.push({ kind: 'paragraph', text, pauseAfterMs: PAUSE_MS })
  }
  return segments.length ? { version: 1, locale: '', hints: [], segments } : null
}
