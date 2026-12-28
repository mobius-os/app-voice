/* Listen in a chat reply: which voice reads it, playback, setup and download. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createListenPlayer } from '../listen-player.js'
import { chooseVoice, voiceEngines } from '../voice-choice.js'

const tick = () => new Promise((resolve) => setImmediate(resolve))
const voice = (id, language, state = 'missing', extra = {}) => ({
  id, name: id, language, state, sampleRate: 24_000, totalBytes: 100, cachedBytes: state === 'ready' ? 100 : 0, ...extra,
})
const ENGINES = [{ id: 'en', languages: ['English'], storedBytes: 90, cachedBytes: 0 },
  { id: 'de', languages: ['German'], storedBytes: 90, cachedBytes: 90 }]
const catalog = (models, activeModelId = '') => ({ activeModelId, engines: ENGINES, models })
const DOCUMENT = { version: 1, locale: 'en-GB', segments: [{ text: 'Hello.' }] }

/** A Voice frame's capabilities: each opened request is settled by the test. */
function harness({ models, activeModelId, document = DOCUMENT }) {
  const opened = []
  const contexts = []
  const lists = { models, activeModelId }
  const capabilities = () => ({
    invoke: async () => catalog(lists.models, lists.activeModelId),
    open(capability, input) {
      const session = { capability, input, handlers: {}, cancelled: false }
      session.result = new Promise((resolve, reject) => { session.finish = resolve; session.fail = reject })
      opened.push(session)
      return {
        result: session.result,
        on(name, handler) { session.handlers[name] = handler },
        cancel() { session.cancelled = true; session.fail(Object.assign(new Error('Stopped'), { name: 'AbortError' })) },
      }
    },
  })
  const createContext = () => {
    const context = {
      state: 'running', currentTime: 0, destination: {}, sources: [],
      resume: async () => { context.state = 'running' },
      suspend: async () => { context.state = 'suspended' },
      close: async () => { context.state = 'closed' },
      createBuffer: (_, length, rate) => ({ duration: length / rate, copyToChannel() {} }),
      createBufferSource: () => {
        const source = { connect() {}, start(at) { source.at = at }, stop() { source.stopped = true } }
        context.sources.push(source)
        return source
      },
    }
    contexts.push(context)
    return context
  }
  const player = createListenPlayer({ document, capabilities, createContext })
  const phases = []
  player.subscribe(() => phases.push(player.snapshot().phase))
  return { player, opened, contexts, phases, lists }
}

test('the selected voice reads its own language; otherwise a ready voice in the language does', () => {
  const models = [voice('alba', 'English', 'ready'), voice('lola', 'Spanish', 'ready'), voice('juergen', 'German')]
  assert.equal(chooseVoice(catalog(models, 'lola'), 'es').voice.id, 'lola')
  assert.equal(chooseVoice(catalog(models, 'lola'), 'en-GB').voice.id, 'alba')
  assert.equal(chooseVoice(catalog(models, 'lola'), 'pl').voice.id, 'lola', 'no voice speaks it: the selected one reads')
  const german = chooseVoice(catalog(models, 'alba'), 'de')
  assert.equal(german.voice, null)
  assert.deepEqual(german.offers.map((item) => item.id), ['juergen'])
  assert.equal(german.fallback.id, 'alba')
  assert.deepEqual([german.language, german.missing], ['German', ''])
  assert.equal(chooseVoice(catalog(models, 'lola'), '').missing, '')
})

test('a language this Möbius has no voices for is named, and another voice reads it', () => {
  for (const [locale, missing] of [['fr-FR', 'French'], ['pl', 'Polish']]) {
    const models = [voice('george', 'English', 'ready'), voice('juergen', 'German')]
    const choice = chooseVoice(catalog(models, 'george'), locale)
    assert.deepEqual([choice.voice.id, choice.language, choice.missing], ['george', '', missing])
    const setup = chooseVoice(catalog([voice('george', 'English'), voice('juergen', 'German')]), locale)
    assert.deepEqual([setup.offers.map((item) => item.id), setup.missing], [['george'], missing])
  }
  assert.equal(chooseVoice(catalog([]), 'en').missing, '')
})

test('the same person reads another language when their voice for it is there', () => {
  const people = (language, state) => ['George', 'Anna'].map((name) => voice(`${language}-${name}`, language, state, { name }))
  const models = [...people('English', 'ready'), ...people('German', 'ready'), ...people('Spanish')]
  assert.equal(chooseVoice(catalog(models, 'English-Anna'), 'de').voice.id, 'German-Anna')
  assert.equal(chooseVoice(catalog(models.filter((model) => model.id !== 'German-Anna'), 'English-Anna'), 'de').voice.id, 'German-George')
  assert.deepEqual(chooseVoice(catalog(models, 'English-Anna'), 'es').offers.map((item) => item.name), ['Anna', 'George'])
})

test('a voice copied from a recording on an older Möbius is never chosen or offered', () => {
  const copied = voice('pocket-tts-clone-english', 'English', 'ready', { cloned: true })
  const choice = chooseVoice(catalog([copied, voice('easton', 'English')], copied.id), 'en')
  assert.equal(choice.voice, null, 'the copied voice does not read the reply')
  assert.deepEqual(choice.offers.map((item) => item.id), ['easton'])
  const withGerman = chooseVoice(catalog([copied, voice('juergen', 'German', 'ready')], copied.id), 'en')
  assert.equal(withGerman.voice, null)
  assert.equal(withGerman.fallback.id, 'juergen', 'the ready voice is offered instead, not the copied one')
})

test('a voice copied from a recording speaks every language as the same person', () => {
  const copy = (id, language, state) => voice(id, language, state, { cloned: true, copyId: 'one', voice: 'Hana' })
  const models = [
    voice('george', 'German', 'ready'), voice('anna', 'French'),
    copy('en-copy', 'English', 'ready'), copy('de-copy', 'German', 'ready'), copy('fr-copy', 'French', 'partial'),
  ]
  const copying = { ...catalog(models, 'en-copy'), copying: { state: 'ready' } }
  assert.equal(chooseVoice(copying, 'en').voice.id, 'en-copy')
  assert.equal(chooseVoice(copying, 'de').voice.id, 'de-copy', 'not George, who is ready too')
  assert.deepEqual(chooseVoice(copying, 'fr').offers.map((item) => item.id), ['fr-copy', 'anna'])
})

test('a ready voice reads the reply, pauses, resumes and ends', async () => {
  const { player, opened, contexts, phases } = harness({ models: [voice('alba', 'English', 'ready')], activeModelId: 'alba' })
  player.listen()
  assert.equal(contexts.length, 1, 'sound starts inside the tap')
  await tick()
  const [speech] = opened
  assert.equal(speech.capability, 'media.speech')
  assert.deepEqual(speech.input, { operation: 'synthesize', document: DOCUMENT, modelId: 'alba' })
  assert.equal(player.snapshot().phase, 'loading')
  speech.handlers.audio({ samples: new Float32Array(24_000) })
  speech.handlers.boundary({ pauseAfterMs: 500 })
  speech.handlers.audio({ samples: new Float32Array(24_000) })
  const [first, second] = contexts[0].sources
  assert.ok(Math.abs(second.at - first.at - 1.5) < 1e-9, 'the pause between segments is kept')
  assert.equal(player.snapshot().phase, 'playing')
  await player.togglePause()
  assert.equal(player.snapshot().phase, 'paused')
  await player.togglePause()
  assert.equal(player.snapshot().phase, 'playing')
  speech.finish()
  await tick()
  assert.equal(player.snapshot().phase, 'playing', 'it ends when heard, not when made')
  first.onended()
  second.onended()
  assert.equal(player.snapshot().phase, 'idle')
  assert.equal(contexts[0].state, 'closed')
  assert.deepEqual(phases, ['checking', 'loading', 'playing', 'paused', 'playing', 'idle'])
})

test('stopping cancels speech and stays quiet about it', async () => {
  const { player, opened, contexts } = harness({ models: [voice('alba', 'English', 'ready')], activeModelId: 'alba' })
  player.listen()
  await tick()
  opened[0].handlers.audio({ samples: new Float32Array(10) })
  player.stop()
  await tick()
  assert.equal(opened[0].cancelled, true)
  assert.equal(contexts[0].sources[0].stopped, true)
  assert.deepEqual(player.snapshot(), { phase: 'idle' })
})

test('a failed reading can be tried again', async () => {
  const { player, opened } = harness({ models: [voice('alba', 'English', 'ready')], activeModelId: 'alba' })
  player.listen()
  await tick()
  opened[0].fail(new Error('Not enough memory.'))
  await tick()
  assert.deepEqual(player.snapshot(), { phase: 'error', error: 'Not enough memory.' })
  player.listen()
  await tick()
  assert.equal(player.snapshot().phase, 'loading')
})

test('without a voice Listen opens setup, downloads the chosen one and then reads', async () => {
  const { player, opened } = harness({ models: [voice('alba', 'English'), voice('marius', 'English')] })
  await player.listen()
  assert.equal(player.snapshot().phase, 'setup')
  const marius = player.snapshot().offers[1]
  player.downloadAndListen(marius)
  const [download] = opened
  assert.deepEqual(download.input, { operation: 'install', modelId: 'marius' })
  download.handlers.progress({ downloadedBytes: 50, totalBytes: 100 })
  assert.equal(player.snapshot().percent, 50)
  download.finish()
  await tick()
  assert.equal(opened[1].input.modelId, 'marius')
})

test('a cancelled or broken download returns to setup with the same voice chosen', async () => {
  const { player, opened, contexts } = harness({ models: [voice('alba', 'English'), voice('marius', 'English')] })
  await player.listen()
  player.downloadAndListen(player.snapshot().offers[1])
  player.cancelDownload()
  await tick()
  assert.equal(opened[0].cancelled, true)
  assert.deepEqual([player.snapshot().phase, player.snapshot().picked, player.snapshot().error], ['setup', 'marius', ''])
  player.downloadAndListen(player.snapshot().offers[1])
  opened[1].fail(new Error('Network'))
  await tick()
  assert.equal(player.snapshot().picked, 'marius')
  assert.match(player.snapshot().error, /download stopped/)
  assert.ok(contexts.every((context) => context.state === 'closed'))
})

// An older Möbius also lists an English download that only copied recordings.
const OLDER_ENGINES = [
  { id: 'pocket-en', languages: ['English'], storedBytes: 148, cachedBytes: 0, cloning: true },
  { id: 'phonon-en', languages: ['English'], storedBytes: 65, cachedBytes: 0, cloning: false },
  { id: 'pocket-de', languages: ['German'], storedBytes: 148, cachedBytes: 0, cloning: true },
]

test('Voice shows only the downloads that carry voices, one per language', () => {
  const models = [
    voice('easton', 'English', 'missing', { engineId: 'phonon-en' }),
    voice('harper', 'English', 'missing', { engineId: 'phonon-en' }),
    voice('juergen', 'German', 'missing', { engineId: 'pocket-de' }),
  ]
  const older = { activeModelId: '', engines: OLDER_ENGINES, models }
  assert.deepEqual(voiceEngines(older).map((engine) => engine.id), ['phonon-en', 'pocket-de'])
  assert.deepEqual(chooseVoice(older, 'en').offers.map((item) => item.id), ['easton', 'harper'])
  assert.deepEqual(chooseVoice(older, 'de').offers.map((item) => item.id), ['juergen'])
})
