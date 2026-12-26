// Reads one reply aloud, and fetches a voice first when the device has none.
// The Listen view in a chat reply (listen.jsx) draws this state.

import { chooseVoice } from './voice-choice.js'
import { activeClone, mirrorClone } from './clones.js'

const SPEECH = 'media.speech'
const SPEECH_MODELS = 'device.speech-models'
const IDLE = Object.freeze({ phase: 'idle' })

// On iPhone the default session follows the ring switch; speech the owner
// asked for should be heard either way.
function setAudioSession(type) {
  try { if (globalThis.navigator?.audioSession) globalThis.navigator.audioSession.type = type } catch { /* a preference only */ }
}

/**
 * Phases: idle, checking (which voices are here), setup (none fits: `offers`,
 * `fallback`), downloading (`percent`), loading, playing, paused and error.
 */
export function createListenPlayer({
  document,
  capabilities,
  clones = { activeClone, mirrorClone },
  createContext = () => new (globalThis.AudioContext || globalThis.webkitAudioContext)(),
}) {
  let state = IDLE
  let run = null
  const listeners = new Set()

  const publish = (next) => {
    state = next
    for (const listener of listeners) listener()
  }

  // Called inside the owner's tap, before anything is awaited: browsers only
  // let audio start from a gesture.
  function startRun() {
    endRun()
    const next = { context: null, session: null, sources: new Set(), nextAt: 0, spoken: false }
    run = next
    try {
      next.context = createContext()
      next.context.onstatechange = () => followSound(next)
      setAudioSession('playback')
      Promise.resolve(next.context.resume()).catch(() => {})
    } catch {
      run = null
      publish({ phase: 'error', error: 'This browser cannot play spoken replies.' })
      return null
    }
    return next
  }

  function endRun() {
    const ended = run
    run = null
    if (!ended) return
    ended.session?.cancel()
    for (const source of ended.sources) { try { source.stop() } catch { /* not started */ } }
    ended.sources.clear()
    if (ended.context && ended.context.state !== 'closed') Promise.resolve(ended.context.close()).catch(() => {})
    setAudioSession('auto')
  }

  // The browser has the last word on whether sound runs: a phone call can
  // silence it, and a quick second tap can overtake the first.
  function followSound(current) {
    if (run !== current || !['playing', 'paused'].includes(state.phase)) return
    const phase = current.context.state === 'running' ? 'playing' : 'paused'
    if (phase !== state.phase) publish({ ...state, phase })
  }

  function failRun(current, error, fallback) {
    if (run !== current) return
    endRun()
    publish(error?.name === 'AbortError' ? IDLE : { phase: 'error', error: error?.message || fallback })
  }

  // A request belongs to the run that made it, so stopping one ends the other.
  function openFor(current, capability, input) {
    const session = capabilities().open(capability, input)
    current.session = session
    return session
  }

  async function speak(current, voice) {
    const { context } = current
    publish({ phase: 'loading', voice })
    const finishWhenHeard = () => {
      if (run === current && current.spoken && !current.sources.size) {
        endRun()
        publish(IDLE)
      }
    }
    try {
      const synthesis = openFor(current, SPEECH, { operation: 'synthesize', document, modelId: voice.id })
      synthesis.on('audio', ({ samples }) => {
        if (run !== current || !samples?.length) return
        const buffer = context.createBuffer(1, samples.length, voice.sampleRate || 24_000)
        buffer.copyToChannel(samples, 0)
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        source.onended = () => { current.sources.delete(source); finishWhenHeard() }
        current.sources.add(source)
        const startAt = Math.max(current.nextAt, context.currentTime + 0.08)
        current.nextAt = startAt + buffer.duration
        source.start(startAt)
        // Sound the browser is still holding back waits for the owner's next
        // tap, as paused.
        if (state.phase === 'loading') publish({ phase: context.state === 'running' ? 'playing' : 'paused', voice })
      })
      synthesis.on('boundary', ({ pauseAfterMs } = {}) => {
        if (run === current && pauseAfterMs > 0) current.nextAt += pauseAfterMs / 1000
      })
      await synthesis.result
      current.spoken = true
      finishWhenHeard()
    } catch (error) {
      failRun(current, error, 'This reply could not be read aloud.')
    }
  }

  async function choose() {
    const catalog = await capabilities().invoke(SPEECH_MODELS, { operation: 'catalog' })
    const choice = chooseVoice(catalog, document.locale)
    // The owner's own recording is read only when it could be offered.
    return choice.voice ? choice : chooseVoice(catalog, document.locale, await clones.activeClone())
  }

  // `picked` is the voice whose download just ended early: still their choice.
  const offerSetup = (choice, { picked = '', error = '' } = {}) => publish({
    phase: 'setup', offers: choice.offers, fallback: choice.fallback, picked, error,
  })

  /** Read the reply, or open setup when this device has no fitting voice.
   *  Setup's `fallback` may be passed as the voice to read with anyway. */
  async function listen(voice = null) {
    const current = startRun()
    if (!current) return
    publish({ phase: 'checking' })
    try {
      const choice = voice ? { voice } : await choose()
      if (run !== current) return
      if (choice.voice) {
        await speak(current, choice.voice)
      } else {
        endRun()
        offerSetup(choice)
      }
    } catch (error) {
      failRun(current, error, 'The voices on this device could not be checked.')
    }
  }

  async function install(current, voice) {
    const session = openFor(current, SPEECH_MODELS, voice.clone
      ? { operation: 'install-engine', engineId: voice.engineId }
      : { operation: 'install', modelId: voice.id })
    session.on('progress', ({ downloadedBytes = 0, totalBytes = 0 } = {}) => {
      const percent = totalBytes ? Math.min(100, Math.floor(downloadedBytes / totalBytes * 100)) : 0
      if (run === current && state.phase === 'downloading' && percent !== state.percent) publish({ ...state, percent })
    })
    await session.result
  }

  /** Download a voice with its language, then read the reply. */
  async function downloadAndListen(voice) {
    const current = startRun()
    if (!current) return
    publish({ phase: 'downloading', voice, percent: 0 })
    let ready = null
    let downloaded = false
    let failure = null
    try {
      await install(current, voice)
      downloaded = true
      ready = voice.clone ? await clones.mirrorClone(capabilities, voice.clone) : voice
    } catch (error) {
      failure = error || new Error('')
    }
    if (run !== current) return
    if (!failure) {
      await speak(current, ready)
      return
    }
    endRun()
    // A recording that cannot be used says why; a download can carry on.
    const error = downloaded ? failure.message || 'That cloned voice could not be used on this device.'
      : 'The download stopped. Check your connection, then carry on where it left off.'
    await reopenSetup(voice, error)
  }

  async function reopenSetup(voice, error) {
    publish({ phase: 'checking' })
    try {
      const choice = await choose()
      if (run || state.phase !== 'checking') return
      if (choice.voice) publish(IDLE)
      else offerSetup(choice, { picked: voice.id, error })
    } catch {
      if (!run) publish({ phase: 'error', error: error || 'The download was cancelled.' })
    }
  }

  function cancelDownload() {
    if (state.phase !== 'downloading') return
    const { voice } = state
    endRun()
    reopenSetup(voice, '')
  }

  async function togglePause() {
    const current = run
    if (!current) return
    const { context } = current
    if (state.phase === 'playing') {
      publish({ ...state, phase: 'paused' })
      await context.suspend().catch(() => {})
    } else if (state.phase === 'paused') {
      await context.resume().catch(() => {})
    }
    followSound(current)
  }

  /** Stop reading, or close setup. */
  function stop() {
    endRun()
    publish(IDLE)
  }

  return {
    cancelDownload, downloadAndListen, listen, stop, togglePause,
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
