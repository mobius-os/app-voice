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

// Everyday words that tell languages apart.
const EVERYDAY = Object.entries({
  en: 'the and is of to that it you for with this are was have not your can now i my in on be but at from what when there we they will',
  de: 'der die das und ist nicht ich du mit ein eine für auf auch wenn sie es den dem des im in zu von wir uns sich bei nach noch wie am um hat war wird sind einen einem einer',
  nl: 'de het een en van is dat niet ik je jij u we wij ze zijn was heeft hebben met voor op te aan er maar ook als dan om bij naar uit nog wel kan wat dit die deze hoe zo in al',
  it: 'il che di è non per una un con della del gli ma anche più questo la le lo i e hai ho si sono nel nella al alla da dal delle dei come ci mi ti se poi',
  pt: 'o que não uma um com para os as do da dos das em no na nos nas você e é mas isso mais são por foi ao à eu se muito está de a',
  es: 'el que de los las una un por con para no es pero más está la y en del al lo se su mi tu si ya muy como son fue hay o a',
  fr: 'le les des est et une un que pas pour dans sur il elle vous nous je ce cette mais du au aux la en avec sont qui se plus de à',
}).map(([code, words]) => [code, new Set(words.split(' '))])

/** The language a reply is written in, or '' when it is not clear enough to
 *  pick a voice by. */
export function guessLanguage(text) {
  const words = String(text || '').slice(0, 4_000).toLowerCase().match(/\p{L}+/gu) || []
  const [best, next] = EVERYDAY
    .map(([code, everyday]) => ({ code, hits: words.filter((word) => everyday.has(word)).length }))
    .sort((a, b) => b.hits - a.hits)
  return best.hits >= 2 && best.hits >= words.length * 0.2 && best.hits >= next.hits * 1.3 ? best.code : ''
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
  return segments.length
    ? { version: 1, locale: guessLanguage(segments.map((segment) => segment.text).join(' ')), hints: [], segments } : null
}
