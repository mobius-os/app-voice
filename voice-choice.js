// Which voice reads a reply, from this device's voice catalogue.

const LANGUAGES = Object.freeze({ en: 'English', de: 'German', it: 'Italian', pt: 'Portuguese', es: 'Spanish' })

const languageCode = (locale) => (typeof locale === 'string' ? locale : '').trim().toLowerCase().split(/[-_]/)[0]

/** The Voice language for a document's locale; '' when Voice has none. */
export const voiceLanguage = (locale) => LANGUAGES[languageCode(locale)] || ''

/** A locale Voice cannot speak, named for the owner ("French"), else ''. */
export function unspokenLanguage(locale) {
  const code = languageCode(locale)
  if (!code || LANGUAGES[code]) return ''
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code } catch { return code }
}

/**
 * The engine that turns a recording into a voice for `language`, or null. An
 * older Möbius clones with the engine that reads the language, and lists no
 * others.
 */
export function cloningEngineFor(catalog, language) {
  return (catalog.cloningEngines || catalog.engines).find((engine) => engine.languages.includes(language)) || null
}

/**
 * `voice` reads the reply now. Without one the owner sets one up: `offers` are
 * the voices to choose from, and `fallback` is a ready voice in another
 * language they may use instead. The selected voice always wins when it speaks
 * the reply's language, or when no voice does. `clone` is the recording chosen
 * as this instance's voice, which this device may not hold yet.
 */
export function chooseVoice(catalog, locale, clone = null) {
  const ready = catalog.models.filter((model) => model.state === 'ready')
  const selected = ready.find((model) => model.id === catalog.activeModelId) || ready[0] || null
  const language = voiceLanguage(locale)
  const voice = !language || selected?.language === language
    ? selected : ready.find((model) => model.language === language) || null
  if (voice) return { voice, offers: [], fallback: null }
  const wanted = language || 'English'
  const engine = cloningEngineFor(catalog, wanted)
  const own = clone?.language === wanted && engine
    ? [{ id: clone.id, name: clone.name, language: wanted, clone, engineId: engine.id,
      totalBytes: engine.storedBytes, cachedBytes: engine.cachedBytes }]
    : []
  return {
    voice: null,
    offers: [...own, ...catalog.models.filter((model) => !model.cloned && model.language === wanted)],
    fallback: selected,
  }
}

/** What is still to download for a voice, in bytes. */
export const remainingBytes = (model) => Math.max(0, (model?.totalBytes || 0) - (model?.cachedBytes || 0))
