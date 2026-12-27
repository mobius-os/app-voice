/* Listen in a chat reply: which voice reads it, playback, setup and download. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createListenPlayer } from '../listen-player.js'
import { chooseVoice, remainingBytes, unspokenLanguage } from '../voice-choice.js'

const tick = () => new Promise((resolve) => setImmediate(resolve))
const voice = (id, language, state = 'missing', extra = {}) => ({
  id, name: id, language, state, sampleRate: 24_000, totalBytes: 100, cachedBytes: state === 'ready' ? 100 : 0, ...extra,
})
const ENGINES = [{ id: 'en', languages: ['English'], storedBytes: 90, cachedBytes: 0 },
  { id: 'de', languages: ['German'], storedBytes: 90, cachedBytes: 90 }]
const catalog = (models, activeModelId = '') => ({ activeModelId, engines: ENGINES, models })
const DOCUMENT = { version: 1, locale: 'en-GB', segments: [{ text: 'Hello.' }] }
const CLONE = { id: 'mine', name: 'My voice', language: 'English' }

/** A Voice frame's capabilities: each opened request is settled by the test. */
function harness({ models, activeModelId, clone = null, unusable = '', document = DOCUMENT }) {
  const opened = []
  const contexts = []
  const mirrored = []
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
  const player = createListenPlayer({
    document, capabilities, createContext,
    clones: { activeClone: async () => clone, mirrorClone: async (_, record) => { if (unusable) throw new Error(unusable); mirrored.push(record.id); return voice('mirror', 'English', 'ready') } },
  })
  const phases = []
  player.subscribe(() => phases.push(player.snapshot().phase))
  return { player, opened, contexts, phases, mirrored, lists }
}

test('the selected voice reads its own language; otherwise a ready voice in the language does', () => {
  const models = [voice('alba', 'English', 'ready'), voice('lola', 'Spanish', 'ready'), voice('juergen', 'German')]
  assert.equal(chooseVoice(catalog(models, 'lola'), 'es').voice.id, 'lola')
  assert.equal(chooseVoice(catalog(models, 'lola'), 'en-GB').voice.id, 'alba')
  assert.equal(chooseVoice(catalog(models, 'lola'), 'fr').voice.id, 'lola', 'no voice speaks it: the selected one reads')
  const german = chooseVoice(catalog(models, 'alba'), 'de')
  assert.equal(german.voice, null)
  assert.deepEqual(german.offers.map((item) => item.id), ['juergen'])
  assert.equal(german.fallback.id, 'alba')
  assert.equal(unspokenLanguage('fr-FR'), 'French')
  assert.equal(unspokenLanguage('en'), '')
})

test('a cloned voice this device does not hold is offered first, for the size of its language', () => {
  const { offers } = chooseVoice(catalog([voice('alba', 'English')]), 'en', CLONE)
  assert.deepEqual(offers.map((item) => item.id), ['mine', 'alba'])
  assert.equal(remainingBytes(offers[0]), 90)
  assert.deepEqual(chooseVoice(catalog([voice('juergen', 'German')]), 'de', CLONE).offers.map((item) => item.id), ['juergen'],
    'a recording in another language is not offered')
})

test('a cloned voice is fetched with the engine that clones, when that is not the one that reads', () => {
  const split = { ...catalog([voice('harper', 'English')]),
    cloningEngines: [{ id: 'en-cloning', languages: ['English'], storedBytes: 200, cachedBytes: 0 }] }
  const [own] = chooseVoice(split, 'en', CLONE).offers
  assert.equal(own.engineId, 'en-cloning')
  assert.equal(remainingBytes(own), 200)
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

test('choosing the cloned voice fetches only its language, then reads in it', async () => {
  const { player, opened, mirrored } = harness({ models: [voice('alba', 'English')], clone: CLONE })
  await player.listen()
  player.downloadAndListen(player.snapshot().offers[0])
  assert.deepEqual(opened[0].input, { operation: 'install-engine', engineId: 'en' })
  opened[0].finish()
  await tick()
  assert.deepEqual(mirrored, ['mine'])
  assert.equal(opened[1].input.modelId, 'mirror')
})

test('a recording that cannot be used says so, not that the download stopped', async () => {
  const { player, opened } = harness({ models: [voice('alba', 'English')], clone: CLONE, unusable: 'This recording is silent.' })
  await player.listen()
  player.downloadAndListen(player.snapshot().offers[0])
  opened[0].finish()
  await tick()
  assert.deepEqual([player.snapshot().phase, player.snapshot().error], ['setup', 'This recording is silent.'])
})
