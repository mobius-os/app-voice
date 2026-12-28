// In-frame speech synthesis.
//
// The shared engine normally runs in the Möbius shell. A document's
// Content-Security-Policy also governs every worker it spawns, and the shell's
// policy has not always permitted WebAssembly — when it does not, no amount of
// model data helps, because the engine can never compile. Mini-app frames are
// granted WebAssembly by their own policy, which is why speech worked from
// inside an app frame before it was centralised.
//
// So Voice runs the engine itself: it streams the model bytes it already owns
// through `device.speech-models`, drives the shared worker script the shell
// names for that model, and plays the audio locally. There is still one
// downloaded model — only the frame it executes in changes.

const SPEECH_MODELS = 'device.speech-models'
// What a shell that names no engine streams: the retired Pocket TTS worker.
const POCKET_RUNTIME = Object.freeze({
  worker: '/speech/pocket-tts-worker.js', wasm: '/speech/pocket-tts-xn.wasm',
})

/**
 * The worker and binary a model's manifest names. Only Möbius's own speech
 * assets are accepted, so a manifest can never point this frame at other code.
 */
export function manifestRuntime(manifest) {
  const runtime = manifest?.runtime
  if (runtime == null) return POCKET_RUNTIME
  const served = (path, extension) => typeof path === 'string'
    && /^\/speech\/[a-z0-9-]+\.[a-z]+$/.test(path) && path.endsWith(extension)
  if (!served(runtime.worker, '.js') || !served(runtime.wasm, '.wasm')) {
    throw speechError('This voice needs a newer version of Voice.')
  }
  return { worker: runtime.worker, wasm: runtime.wasm }
}
// The engine reports something (a model chunk, a stage, audio) as it works,
// except while it sets up the downloaded model, which can take tens of seconds on a phone without a word. Silence longer than that
// means the worker died, typically because the device ran out of memory, which
// browsers do not report.
const STALL_TIMEOUT_MS = 120_000

function speechError(message) {
  return new Error(message)
}

export function localSpeechSupported() {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'
}

export const PREVIEW_INTERRUPTED = 'The voice preview was interrupted. Play it again to retry.'

/**
 * What a preview whose synthesis failed with `error` should tell the listener,
 * or '' to end quietly. Stop fulfills rather than failing, and the shell
 * cancels the model stream when the app leaves the screen, so an abort only
 * deserves a word while its preview is still the current one and on screen:
 * then the shell withdrew the stream for its own reasons.
 */
export function previewFailureMessage(error, { current, visible }) {
  if (error?.name !== 'AbortError' && error?.code !== 'aborted') {
    return error?.message || 'The voice preview stopped.'
  }
  return current && visible ? PREVIEW_INTERRUPTED : ''
}

/**
 * Load a model into a frame-owned worker and generate speech for `text`.
 * Calls `onAudio(Float32Array)` per chunk. Returns a handle with `cancel()`.
 */
export function synthesizeLocally({
  capabilities, modelId, text, onAudio, onProgress,
}) {
  // This frame is a sandboxed, opaque origin: it cannot construct a Worker from
  // a URL, because that URL is never same-origin with an opaque document. The
  // script is fetched and wrapped in a Blob instead, which the frame's policy
  // permits. The Wasm binary is then passed as an absolute URL, since a blob:
  // worker has no base to resolve a relative one against. Which worker runs is
  // known only once the model's manifest arrives.
  const absolute = (path) => new URL(path, globalThis.location.href).href
  // Open before starting the timer or worker: setup can throw synchronously.
  const session = capabilities().open(SPEECH_MODELS, { operation: 'read', modelId })
  let worker = null
  let settle
  let fail
  const result = new Promise((resolve, reject) => { settle = resolve; fail = reject })
  let done = false

  let blobUrl = ''
  let timer = 0
  const stop = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    try { session?.cancel?.() } catch { /* already closed */ }
    try { worker?.terminate() } catch { /* already gone */ }
    if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = '' }
  }

  const rejectWith = (error) => {
    if (done) return
    stop()
    fail(error)
  }

  const stillWorking = () => {
    if (done) return
    clearTimeout(timer)
    timer = setTimeout(() => rejectWith(speechError(
      'The speech engine stopped responding. Close other apps to free memory, then try again.',
    )), STALL_TIMEOUT_MS)
  }
  stillWorking()

  let workerPath = ''
  const attach = () => {
    worker.onerror = (event) => rejectWith(speechError(
      event?.message || `The speech engine could not start: ${workerPath} did not load.`,
    ))
    worker.onmessage = ({ data }) => handleMessage(data)
  }

  function handleMessage(data) {
    if (!data || done) return
    stillWorking()
    if (data.type === 'load-progress') {
      onProgress?.({ stage: 'preparing' })
      return
    }
    if (data.type === 'load-ready') {
      // The worker has compiled the engine and reserved the model's buffer.
      // Only now may the bytes start arriving.
      session?.control?.('start')
      return
    }
    if (data.type === 'chunk-accepted') {
      // The worker has copied this chunk into its Wasm allocation. Release
      // exactly one more chunk from the shell, keeping the frame queue bounded.
      session?.control?.('chunk-accepted')
      return
    }
    if (data.type === 'load-complete') {
      onProgress?.({ stage: 'generating' })
      send({ type: 'generate', requestId: 'local-1', text })
      return
    }
    if (data.type === 'audio') {
      onAudio?.(data.samples)
      return
    }
    if (data.type === 'generate-complete') {
      stop()
      settle({ ok: true })
      return
    }
    if (data.type === 'worker-error' || data.type === 'generate-error') {
      rejectWith(speechError(data.error?.message || 'Speech stopped unexpectedly.'))
    }
  }

  const start = async (runtime) => {
    workerPath = runtime.worker
    const source = await fetch(absolute(runtime.worker), { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw speechError(`The speech engine script returned ${response.status}.`)
        return response.text()
      })
    if (done) return
    blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
    worker = new Worker(blobUrl)
    attach()
  }

  // The capability starts streaming as soon as it is opened, so every message
  // to the worker is sequenced behind the manifest and the fetch that creates
  // the worker it names.
  let started = null
  let pump = new Promise(() => {})
  const send = (message, transfer = []) => {
    pump = pump.then(() => { if (!done && worker) worker.postMessage(message, transfer) })
    pump.catch(rejectWith)
  }
  session.on('manifest', (value) => {
    let runtime
    try { runtime = manifestRuntime(value) } catch (error) {
      rejectWith(error)
      return
    }
    if (!started) {
      started = start(runtime)
      started.catch((error) => rejectWith(error instanceof Error ? error : speechError(String(error))))
      pump = started
    }
    send({
      type: 'load-start',
      wasmUrl: absolute(runtime.wasm),
      assetBytes: value.assetBytes,
      temperature: value.temperature,
    })
  })
  // Chunks arrive in order and are transferred, never copied. Forward each one
  // straight through so the model is only ever resident inside the worker.
  session.on('chunk', (value) => {
    send({
      type: 'asset-chunk',
      chunkId: value.index,
      assetId: value.assetId,
      index: value.index,
      offset: value.offset,
      bytes: value.bytes,
    }, [value.bytes])
  })
  session.on('progress', (value) => {
    stillWorking()
    onProgress?.({ stage: 'loading', percent: Number(value?.percent) || 0 })
  })
  session.result
    .then(() => send({ type: 'load-finish' }))
    .catch((error) => {
      rejectWith(error instanceof Error ? error : speechError(String(error)))
    })

  return {
    result,
    cancel() {
      stop()
      settle({ ok: false, cancelled: true })
    },
  }
}
