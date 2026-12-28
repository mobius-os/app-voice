// Which voice reads a reply, from this device's voice catalogue.

/** The language of a document's locale, as the catalogue names it ("French"), or ''. */
function languageName(locale) {
  const code = (typeof locale === 'string' ? locale : '').trim().toLowerCase().split(/[-_]/)[0]
  if (!code) return ''
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code } catch { return code }
}

// The same people speak every language, copied ones too.
const person = (model) => model.copyId || model.voice || model.name
const samePerson = (a, b) => Boolean(a && b) && person(a) === person(b)

/**
 * `voice` reads the reply now. Without one the owner sets one up: `offers` are
 * the voices to choose from, and `fallback` is a ready voice in another
 * language they may use instead. The selected voice always wins when it speaks
 * the reply's language, or when no voice does; in another language the same
 * person comes first. `language` is what the reply is read in, or '' when that is
 * unknown or this Möbius has no voice for it; `missing` then names it.
 */
export function chooseVoice(catalog, locale) {
  const offered = offeredVoices(catalog)
  const name = languageName(locale)
  const spoken = name === 'English' || offered.some((model) => model.language === name)
  const language = spoken ? name : ''
  const ready = offered.filter((model) => model.state === 'ready')
  const selected = ready.find((model) => model.id === catalog.activeModelId) || ready[0] || null
  const personFirst = (models) => [...models].sort((a, b) => samePerson(b, selected) - samePerson(a, selected))
  const voice = !language || selected?.language === language
    ? selected : personFirst(ready.filter((model) => model.language === language))[0] || null
  const missing = spoken ? '' : name
  if (voice) return { voice, offers: [], fallback: null, language, missing }
  const wanted = language || 'English'
  return {
    voice: null,
    language,
    missing,
    offers: personFirst(offered.filter((model) => model.language === wanted)),
    fallback: selected,
  }
}

/**
 * The voices Voice offers. A Möbius that copies voices the way Voice does says
 * so with `copying`; an older one lists copies this Voice cannot speak in.
 */
export function offeredVoices(catalog) {
  return (catalog?.models || []).filter((model) => !model.cloned || catalog.copying)
}

/**
 * The downloads that carry those voices. An older Möbius also lists an English
 * download that only copied recorded voices; it has no voices of its own.
 */
export function voiceEngines(catalog) {
  const voices = offeredVoices(catalog)
  return (catalog?.engines || []).filter((engine) => voices.some((model) => model.engineId === engine.id))
}

/** What is still to download for a voice, in bytes. */
export const remainingBytes = (model) => Math.max(0, (model?.totalBytes || 0) - (model?.cachedBytes || 0))
