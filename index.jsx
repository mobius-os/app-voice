import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Download, Mic, Play, Stop, TextToSpeech, Trash } from '@openai/apps-sdk-ui/components/Icon'
import { VOICE_ICON_DATA_URL } from './icon-data.js'
import { PREVIEW_INTERRUPTED, previewFailureMessage, synthesizeLocally } from './local-speech.js'
import {
  MAX_COPIES, listCopies, loadRecording, matchDevice, removeCopy, savePrint, saveRecording,
} from './copied-voices.js'
import CopyVoice, { COPY_CSS } from './copy-voice.jsx'
import ListenView from './listen.jsx'
import { offeredVoices, voiceEngines } from './voice-choice.js'

const SPEECH_MODELS = 'device.speech-models'
const MICROPHONE = 'media.microphone.capture'
const PREVIEW_TEXT = Object.freeze({
  English: 'The morning begins quietly. After a brief pause, the city wakes — slowly, then all at once.',
  Dutch: 'De ochtend begint rustig. Na een korte pauze wordt de stad wakker — langzaam, en dan ineens helemaal.',
  French: 'Le matin commence en silence. Après une courte pause, la ville se réveille — lentement, puis d’un seul coup.',
  German: 'Der Morgen beginnt ganz leise. Nach einer kurzen Pause erwacht die Stadt — langsam, dann plötzlich überall.',
  Italian: 'Il mattino comincia in silenzio. Dopo una breve pausa, la città si sveglia — lentamente, poi tutta insieme.',
  Portuguese: 'A manhã começa em silêncio. Depois de uma breve pausa, a cidade acorda — devagar, e depois por inteiro.',
  Spanish: 'La mañana comienza en silencio. Después de una breve pausa, la ciudad despierta — despacio, y luego de golpe.',
})
const voiceSampleUrl = (appId, model) => (
  `/app-assets/by-id/${encodeURIComponent(String(appId))}/voice-samples/${model.id}.mp3`
)

const CSS = `
/* mobius-ui:Root v1 — keep in sync; library candidate. Diverge below the marker only. */
.vc-root {
  position: relative; display: flex; flex-direction: column; height: 100%; width: 100%; max-width: 100%;
  overflow: hidden; background: var(--bg); color: var(--text); font-family: var(--font, 'Inter Fallback', system-ui, -apple-system, sans-serif);
  -webkit-font-smoothing: antialiased;
}
.vc-scroll {
  flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden;
  padding: 18px 16px max(30px, env(safe-area-inset-bottom)); word-break: break-word; overflow-wrap: anywhere;
}
/* /mobius-ui:Root */

/* mobius-ui:Header v1 — keep in sync; library candidate. Diverge below the marker only. */
.vc-header {
  flex: 0 0 auto; min-height: 48px; background: var(--bg);
}
.vc-header-inner { position: relative; width: 100%; max-width: 760px; margin-inline: auto; display: flex; align-items: center;
  justify-content: space-between; gap: 12px; padding: max(12px, env(safe-area-inset-top)) 16px 12px; }
.vc-header-inner::after { content: ''; position: absolute; inset-inline: 16px; bottom: 0; height: 1px; background: var(--border); }
.vc-brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.vc-mark {
  flex: 0 0 auto; width: 34px; height: 34px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  overflow: hidden;
}
.vc-mark img { width: 100%; height: 100%; object-fit: contain; }
.vc-brand-text { min-width: 0; line-height: 1.15; }
.vc-title { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.015em; }
.vc-header-right { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
/* /mobius-ui:Header */

.vc-page { width: 100%; max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
.vc-library-head { display: flex; align-items: end; justify-content: space-between; gap: 16px; padding: 2px 2px 4px; }
.vc-library-head h2 { margin: 2px 0 0; font-size: 24px; line-height: 1.1; letter-spacing: -.025em; }
.vc-count { flex: 0 0 auto; color: var(--muted); font-size: 12px; font-weight: 600; }
.vc-languages { display: flex; gap: 7px; overflow-x: auto; margin: -5px 0; padding: 5px 4px; margin-inline: -4px; scrollbar-width: none; }
.vc-languages::-webkit-scrollbar { display: none; }
.vc-language {
  position: relative; flex: 0 0 auto; min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: 999px;
  background: transparent; color: var(--muted); font: 600 14px/1 var(--font); cursor: pointer;
}
@media (any-pointer: coarse) { .vc-language::after { content: ''; position: absolute; inset: -5px 0; } }
.vc-language[aria-pressed="true"] { background: var(--text); border-color: var(--text); color: var(--bg); }
.vc-language:disabled { cursor: default; opacity: .58; }
.vc-language:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.vc-step { display: flex; flex-direction: column; gap: 8px; }
.vc-step-head { display: flex; align-items: center; gap: 9px; padding: 2px 2px 0; }
.vc-step-number {
  flex: 0 0 auto; width: 23px; height: 23px; display: grid; place-items: center; border-radius: 50%;
  background: var(--surface-2, var(--surface)); color: var(--text); font-size: 12px; font-weight: 750;
}
.vc-step-copy { min-width: 0; }
.vc-step-title { margin: 0; font-size: 15px; font-weight: 720; line-height: 1.25; }
.vc-step-sub { margin: 1px 0 0; color: var(--muted); font-size: 13px; line-height: 1.4; }
.vc-voice-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 24px; }
/* Plain rows split by hairlines; only the voice in use has a fill. */
.vc-voice-option {
  position: relative; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  min-height: 60px; padding: 5px 4px; border-radius: 10px; color: var(--text);
}
.vc-voice-option::before { content: ''; position: absolute; inset: 0 4px auto; border-top: 1px solid var(--border); }
.vc-voice-option.is-selected { background: var(--sel-fill, var(--surface-2)); }
.vc-voice-choice {
  flex: 1; min-width: 0; align-self: stretch; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 5px 4px 5px 6px; border: 0; background: transparent; color: inherit; text-align: left; font: inherit; cursor: pointer;
}
.vc-voice-choice:focus-visible, .vc-sample-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.vc-voice-choice:disabled, .vc-sample-btn:disabled { cursor: default; opacity: .58; }
/* The voice in use cannot be chosen again, but it is not unavailable. */
.vc-voice-option.is-selected .vc-voice-choice:disabled { opacity: 1; }
.vc-voice-option.is-selected::before, .vc-voice-option.is-selected + .vc-voice-option::before { border-color: transparent; }
.vc-voice-name { display: block; font-size: 14px; font-weight: 720; }
.vc-voice-meta { display: block; margin-top: 3px; color: var(--muted); font-size: 12px; }
.vc-voice-action { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 5px; color: var(--text); font-size: 13px; font-weight: 600; }
.vc-voice-action svg { width: 15px; height: 15px; }
.vc-sample-btn {
  flex: 0 0 44px; width: 44px; height: 44px; display: grid; place-items: center;
  border: 0; border-radius: 50%; background: transparent; color: var(--text); cursor: pointer;
}
.vc-sample-btn svg { width: 20px; height: 20px; }
@media (hover: hover) { .vc-sample-btn:hover:not(:disabled) { background: var(--hover-wash, color-mix(in srgb, var(--text) 6%, transparent)); } }
.vc-voice-controls { flex: 0 0 auto; display: flex; align-items: center; }
.vc-remove-btn { color: var(--muted); }
@media (hover: hover) { .vc-remove-btn:hover:not(:disabled) { color: var(--danger-text, var(--danger)); } }

/* mobius-ui:Card v1 — keep in sync; library candidate. Diverge below the marker only. */
.vc-card {
  display: flex; align-items: center; gap: 14px; width: 100%; min-height: 44px; padding: 16px;
  background: var(--surface); color: var(--text); border-radius: 12px;
}
.vc-card-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.vc-card-title { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
.vc-card-sub { font-size: 13px; font-weight: 400; line-height: 1.45; color: var(--muted); }
/* /mobius-ui:Card */

.vc-model { align-items: flex-start; }
.vc-model-icon {
  flex: 0 0 auto; width: 42px; height: 42px; display: grid; place-items: center; border-radius: 12px;
  background: var(--surface-2, var(--bg)); color: var(--text);
}
.vc-model-icon svg { width: 21px; height: 21px; }
.vc-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.vc-progress { height: 5px; margin-top: 12px; overflow: hidden; border-radius: 99px; background: var(--surface-2); }
.vc-progress span { display: block; height: 100%; border-radius: inherit; background: var(--accent); transition: width .2s ease; }
.vc-error { padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--danger) 55%, var(--border)); border-radius: 10px; color: var(--danger-text, var(--danger)); font-size: 13px; line-height: 1.45; cursor: text; user-select: text; -webkit-user-select: text; }

.vc-preview { align-items: stretch; flex-direction: column; }
.vc-preview-head { display: flex; align-items: center; gap: 10px; }
.vc-preview-copy { flex: 1; }
.vc-preview-copy strong { display: block; font-size: 15px; }
.vc-preview-copy > span { display: block; margin-top: 2px; color: var(--muted); font-size: 12px; }

/* mobius-ui:Input v1 — keep in sync; library candidate. Diverge below the marker only. */
.vc-input, .vc-textarea {
  display: block; width: 100%; box-sizing: border-box; min-height: 44px; padding: 11px 12px;
  background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; outline: none;
  font-family: inherit; font-size: 16px; line-height: 1.5; transition: border-color .15s ease, box-shadow .15s ease;
}
.vc-input::placeholder, .vc-textarea::placeholder { color: var(--muted); }
.vc-input:focus, .vc-textarea:focus { border-color: var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border))); box-shadow: 0 0 0 1px var(--focus-edge, color-mix(in srgb, var(--text) 40%, var(--border))); }
.vc-textarea { min-height: 106px; resize: vertical; }
/* /mobius-ui:Input */

/* mobius-ui:Button v1 — keep in sync; library candidate. Diverge below the marker only. */
.vc-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; position: relative;
  min-height: var(--card-action-height, 36px); padding: 0 var(--card-action-pad, 16px); border-radius: var(--card-action-radius, 9px);
  border: 1px solid transparent; background: var(--surface-2, var(--surface)); color: var(--text);
  font-family: inherit; font-size: var(--card-action-font, 14px); font-weight: 600; cursor: pointer; white-space: nowrap;
  transition: background .14s ease, transform .1s ease;
}
.vc-btn svg { width: 16px; height: 16px; }
/* Drawn 36px tall like Möbius's question block, with a 44px touch area. */
@media (any-pointer: coarse) { .vc-btn::after { content: ''; position: absolute; inset: -5px 0; } }
.vc-btn:active { transform: scale(.97); }
.vc-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.vc-btn:disabled { opacity: .5; cursor: default; transform: none; }
.vc-btn-primary {
  background: var(--btn-fill, var(--surface-2));
  border-color: var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent));
}
.vc-btn-secondary { background: transparent; border-color: var(--border); }
@media (hover: hover) {
  .vc-btn-primary:hover:not(:disabled) { background: var(--btn-fill-hover, color-mix(in srgb, var(--surface-2) 88%, var(--text))); }
  .vc-btn-secondary:hover:not(:disabled) { background: var(--hover-wash, color-mix(in srgb, var(--text) 6%, transparent)); }
}
.vc-btn-danger { background: transparent; border-color: color-mix(in srgb, var(--danger) 55%, var(--border)); color: var(--danger-text, var(--danger)); }
/* /mobius-ui:Button */

.vc-note { margin: 6px 2px 0; color: var(--muted); font-size: 13px; line-height: 1.5; }
.vc-credit { color: inherit; font-size: 11px; text-decoration: none; }
.vc-credit:hover, .vc-credit:focus-visible { text-decoration: underline; }

${COPY_CSS}
/* mobius-ui:ReducedMotion v1 — keep in sync; library candidate. Diverge below the marker only. */
@media (prefers-reduced-motion: reduce) {
  .vc-btn, .vc-progress span { transition: none; }
  .vc-btn:active { transform: none; }
}
/* /mobius-ui:ReducedMotion */
@media (max-width: 520px) {
  .vc-voice-grid { grid-template-columns: 1fr; }
}

/* mobius-ui:CenteredRail v1 */
@media (min-width: 900px) {
  .vc-root {

  }
  .vc-header { width: min(100%, 760px); margin-inline: auto; }

}
/* /mobius-ui:CenteredRail */
`

function capabilities() {
  return globalThis.window?.mobius?.capabilities || globalThis.mobius?.capabilities
}

function bytesLabel(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`
  return `${Math.round(value / 1024 / 1024)} MB`
}

// Accents are heard in English only, so the list there says them.
const ENGLISH_ACCENTS = Object.freeze({
  George: 'American', Jane: 'American', Michael: 'American', Anna: 'British', Paul: 'British', Vera: 'British',
})

function modelStatus(model, activeModelId, engineReady) {
  if (!engineReady && model.profileState === 'ready') return 'Voice saved · language needed'
  // The row's own action already says Selected or Download.
  if (model.profileState === 'ready' && model.id === activeModelId) return ''
  if (model.profileState === 'ready') return 'Downloaded'
  if (model.profileState === 'partial') return 'Resume'
  return ''
}

function engineStatus(engine) {
  if (engine.state === 'ready') return 'Downloaded'
  if (engine.state === 'partial') return 'Resume'
  return 'Not downloaded'
}

// What a preview is doing before its first sound, or the idle text. Only the
// stage is live, so a screen reader hears each stage once rather than every
// percent of the download.
function PreviewStage({ stage, idle }) {
  return <>
    <span aria-live="polite">{stage ? stage.label : idle}</span>
    {stage?.percent != null && ` · ${stage.percent}%`}
  </>
}

// One voice: choose it, hear it, remove it.
function VoiceRow({ name, meta, selected, action, label, disabled, onChoose, remove, hear }) {
  return (
    <div role="listitem" className={`vc-voice-option${selected ? ' is-selected' : ''}`}>
      <button type="button" className="vc-voice-choice" disabled={disabled} onClick={onChoose} aria-label={label}>
        <span>
          <span className="vc-voice-name">{name}</span>
          <span className="vc-voice-meta">{meta}</span>
        </span>
        {action && <span className="vc-voice-action">{selected && <Check aria-hidden="true" />}{action}</span>}
      </button>
      <span className="vc-voice-controls">
        {remove && <button type="button" className="vc-sample-btn vc-remove-btn" disabled={remove.disabled} onClick={remove.onClick} aria-label={remove.label} title={remove.title}><Trash /></button>}
        {hear && <button type="button" className="vc-sample-btn" disabled={hear.disabled} onClick={hear.onClick} aria-label={hear.playing ? `Stop ${name}` : `Hear ${name}`} title={hear.playing ? 'Stop' : 'Hear it'}>
          {hear.playing ? <Stop /> : <Play />}
        </button>}
      </span>
    </div>
  )
}

// Voice draws its own Listen control in a chat reply that has one (voice.md,
// "Spoken chat replies") or that the owner pressed Listen on; everywhere else
// it is the app below.
export const appBlockSessions = true

export default function Voice({ appId, blockSession }) {
  if (!blockSession?.features.includes('component-v1')) return <VoiceApp appId={appId} />
  return <ListenView
    session={blockSession}
    capabilities={capabilities}
    sampleUrl={(voice) => voiceSampleUrl(appId, voice)}
    onOpenVoice={() => window.parent.postMessage({ type: 'moebius:open-app', appId: String(appId) }, window.location.origin)}
  />
}

function VoiceApp({ appId }) {
  const [catalog, setCatalog] = useState({
    activeModelId: '', engines: [], models: [],
  })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [language, setLanguage] = useState('English')
  const [previews, setPreviews] = useState(() => ({ ...PREVIEW_TEXT }))
  const [speaking, setSpeaking] = useState('')
  // What a preview is doing before its first sound. Loading the language model
  // and preparing a voice can take tens of seconds on a phone; without this
  // the Stop button is the only sign anything is happening.
  const [previewStage, setPreviewStage] = useState(null)
  // The copied voices on this Möbius, whether or not this device has them yet.
  const [copies, setCopies] = useState([])
  const [recorderOpen, setRecorderOpen] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const speechSessionRef = useRef(null)
  const copySessionRef = useRef(null)
  const errorRef = useRef(null)
  const sampleAudioRef = useRef(null)
  const audioContextRef = useRef(null)
  const sourcesRef = useRef(new Set())
  const nextAtRef = useRef(0)

  const refresh = useCallback(async () => {
    try {
      let value = await capabilities().invoke(SPEECH_MODELS, { operation: 'catalog' })
      // An older Möbius may still have a voice copied the old way chosen on this
      // device. Voice no longer speaks in those: drop this device's copy so the
      // normal voice reads again. The recording itself stays.
      const copied = value.models?.find((model) => model.cloned && model.id === value.activeModelId)
      if (copied && !value.copying) {
        await capabilities().invoke(SPEECH_MODELS, { operation: 'remove', modelId: copied.id }).catch(() => {})
        value = await capabilities().invoke(SPEECH_MODELS, { operation: 'catalog' })
      }
      setCatalog(value)
      setError('')
      return value
    } catch (caught) {
      setError(caught?.message || 'Voice is unavailable in this version of Möbius.')
      return null
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    async function open() {
      const value = await refresh()
      if (!value?.copying) return
      try {
        const saved = await listCopies()
        setCopies(saved.copies)
        const invoke = (input) => capabilities().invoke(SPEECH_MODELS, input)
        const { changed, failure } = await matchDevice(invoke, value, saved)
        if (changed) await refresh()
        if (failure) throw failure
      } catch (caught) {
        setError(caught?.message || 'Your copied voices could not be loaded.')
      }
    }
    open()
  }, [refresh])

  const stopPreview = useCallback(() => {
    speechSessionRef.current?.cancel()
    speechSessionRef.current = null
    const sample = sampleAudioRef.current
    sampleAudioRef.current = null
    if (sample) {
      sample.pause()
      sample.removeAttribute('src')
      sample.load()
    }
    for (const source of sourcesRef.current) {
      try { source.stop() } catch {}
    }
    sourcesRef.current.clear()
    const context = audioContextRef.current
    audioContextRef.current = null
    if (context && context.state !== 'closed') context.close().catch(() => {})
    try { if (globalThis.navigator?.audioSession) globalThis.navigator.audioSession.type = 'auto' } catch {}
    nextAtRef.current = 0
    setSpeaking('')
    setPreviewStage(null)
  }, [])

  useEffect(() => () => stopPreview(), [stopPreview])
  // It stands above the voices, which may be scrolled past it.
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: 'nearest' }) }, [error])
  // Only this screen can save a finished copy for the other devices.
  useEffect(() => () => copySessionRef.current?.cancel(), [])

  // The shell's cancellation on hide can reach this frame just before the hide
  // itself; leaving the screen still ends that preview quietly.
  useEffect(() => globalThis.mobius?.onVisibilityChange?.((visible) => {
    if (!visible) setError((current) => (current === PREVIEW_INTERRUPTED ? '' : current))
  }), [])

  const download = async ({ busyId, input, totalBytes, errorMessage }) => {
    setBusy(busyId)
    setProgress(0)
    setError('')
    const session = capabilities().open(SPEECH_MODELS, input)
    const unsubscribe = session.on('progress', (value) => {
      const downloaded = Number(value?.downloadedBytes) || 0
      const total = Number(value?.totalBytes) || totalBytes
      setProgress(Math.max(1, Math.min(100, Math.round(downloaded / total * 100))))
    })
    try {
      await session.result
      await refresh()
      return true
    } catch (caught) {
      setError(caught?.message || errorMessage)
      return false
    } finally {
      unsubscribe()
      setBusy('')
      setProgress(0)
    }
  }

  const installEngine = (engine) => download({
    busyId: engine.id,
    input: { operation: 'install-engine', engineId: engine.id },
    totalBytes: engine.storedBytes,
    errorMessage: 'The speech model could not be downloaded on this device.',
  })

  const installProfile = async (model, { selectAfter = true } = {}) => {
    const installed = await download({
      busyId: model.id,
      input: { operation: 'install-profile', modelId: model.id },
      totalBytes: model.profileBytes,
      errorMessage: 'The voice could not be downloaded on this device.',
    })
    if (installed && selectAfter) await select(model)
    return installed
  }

  const select = async (model) => {
    setBusy(model.id)
    setError('')
    try {
      await capabilities().invoke(SPEECH_MODELS, { operation: 'select', modelId: model.id })
      await refresh()
    } catch (caught) {
      setError(caught?.message || 'The voice could not be selected.')
    } finally { setBusy('') }
  }

  // Synthesis runs in this frame rather than through the shell: an app frame's
  // policy permits WebAssembly, and the shell's has not always done so. Same
  // worker, same downloaded model — only the frame differs.
  const runSynthesis = async ({ speakingId, sampleRate = 24_000, makeSession }) => {
    stopPreview()
    const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!AudioContext) {
      setError('This browser cannot play generated speech.')
      return
    }
    const context = new AudioContext()
    audioContextRef.current = context
    try {
      await context.resume()
      if (context.state !== 'running') {
        throw new Error('This browser did not allow audio playback to start.')
      }
    } catch (caught) {
      if (audioContextRef.current === context) stopPreview()
      setError(caught?.message || 'This browser did not allow audio playback to start.')
      return
    }
    // Use the native Web Audio output directly. A detached MediaStream feeding
    // a hidden <audio> element adds a second autoplay gate and can leave a
    // successful synthesis with no audible destination.
    try { if (globalThis.navigator?.audioSession) globalThis.navigator.audioSession.type = 'playback' } catch {}
    const output = context.destination
    nextAtRef.current = context.currentTime + .12
    setSpeaking(speakingId)
    setPreviewStage({ label: 'Loading voice', percent: 0 })
    const showProgress = (value) => {
      if (audioContextRef.current !== context) return
      if (value?.stage === 'loading') setPreviewStage({ label: 'Loading voice', percent: Math.round(value.percent || 0) })
      else if (value?.stage === 'preparing') setPreviewStage({ label: 'Preparing voice…' })
      else if (value?.stage === 'generating') setPreviewStage({ label: 'Starting to speak…' })
    }
    const queueSamples = (samples) => {
      if (!(samples instanceof Float32Array) || !samples.length || audioContextRef.current !== context) return
      setPreviewStage(null)
      const buffer = context.createBuffer(1, samples.length, sampleRate)
      buffer.copyToChannel(samples, 0)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(output)
      sourcesRef.current.add(source)
      source.onended = () => sourcesRef.current.delete(source)
      const startAt = Math.max(nextAtRef.current, context.currentTime + .08)
      nextAtRef.current = startAt + buffer.duration
      source.start(startAt)
    }
    if (audioContextRef.current !== context) return
    let session
    try {
      session = await makeSession(queueSamples, showProgress)
    } catch (caught) {
      if (audioContextRef.current === context) stopPreview()
      setError(caught?.message || 'The voice preview could not start.')
      return
    }
    if (audioContextRef.current !== context) {
      session?.cancel?.()
      return
    }
    speechSessionRef.current = session
    setError('')
    try {
      await session.result
      const remaining = Math.max(0, nextAtRef.current - context.currentTime) * 1000
      await new Promise((resolve) => setTimeout(resolve, remaining + 40))
    } catch (caught) {
      const message = previewFailureMessage(caught, {
        current: speechSessionRef.current === session,
        visible: globalThis.mobius?.visible !== false,
      })
      if (message) setError(message)
    } finally {
      if (speechSessionRef.current === session) stopPreview()
    }
  }

  const startPreview = (model, text = preview) => runSynthesis({
    speakingId: model.id,
    sampleRate: model.sampleRate || 24_000,
    makeSession: (onAudio, onProgress) => synthesizeLocally({
      capabilities, modelId: model.id, text, onAudio, onProgress,
    }),
  })

  const startVoiceSample = async (model) => {
    if (speaking === model.id) {
      stopPreview()
      return
    }
    stopPreview()
    const sample = new Audio(voiceSampleUrl(appId, model))
    sampleAudioRef.current = sample
    sample.onended = () => {
      if (sampleAudioRef.current === sample) stopPreview()
    }
    sample.onerror = () => {
      if (sampleAudioRef.current !== sample) return
      stopPreview()
      setError('This voice sample could not be played.')
    }
    setSpeaking(model.id)
    setError('')
    try {
      await sample.play()
    } catch (caught) {
      if (sampleAudioRef.current === sample) {
        stopPreview()
        setError(caught?.message || 'This browser blocked the voice sample.')
      }
    }
  }

  const chooseModel = async (model) => {
    if (model.profileState === 'ready') await select(model)
    else await installProfile(model)
  }

  // Turns a saved recording into a voice, here and for this Möbius's other
  // devices. Failing leaves the recording in the list to try again.
  const makeCopy = async (copy, samples) => {
    setBusy(copy.id)
    setProgress(0)
    setError('')
    const session = capabilities().open(SPEECH_MODELS, {
      operation: 'copy-voice', id: copy.id, name: copy.name, samples,
    })
    copySessionRef.current = session
    const unsubscribe = session.on('progress', (value) => {
      setPreviewStage(value.stage === 'copying'
        ? { label: 'Copying the voice', percent: value.percent }
        : { label: 'Downloading', percent: Math.round(value.downloadedBytes / value.totalBytes * 100) })
    })
    try {
      const { print } = await session.result
      await savePrint(copy.id, print)
      const value = await refresh()
      setCopies((await listCopies()).copies)
      const model = value?.models.find((item) => item.copyId === copy.id && item.language === language)
      if (model?.state === 'ready') await select(model)
    } catch (caught) {
      setError(caught?.message || 'The voice could not be copied.')
    } finally {
      unsubscribe()
      copySessionRef.current = null
      setPreviewStage(null)
      setBusy('')
    }
  }

  const copyRecording = async (recording) => {
    stopPreview()
    const copy = await saveRecording(recording)
    setCopies((current) => [copy, ...current])
    setRecorderOpen(false)
    await makeCopy(copy, recording.samples)
  }

  const copyAgain = async (copy) => {
    try { await makeCopy(copy, await loadRecording(copy.id)) } catch (caught) {
      setError(caught?.message || 'That recording could not be loaded.')
    }
  }

  const deleteCopy = async (copy) => {
    stopPreview()
    setDeleting(null)
    setBusy(copy.id)
    setError('')
    try {
      await removeCopy(copy.id)
      setCopies((current) => current.filter((item) => item.id !== copy.id))
      const model = catalog.models.find((item) => item.copyId === copy.id)
      if (model) await capabilities().invoke(SPEECH_MODELS, { operation: 'remove', modelId: model.id })
      await refresh()
    } catch (caught) {
      setError(caught?.message || 'The copied voice could not be deleted.')
    } finally { setBusy('') }
  }

  const removeModel = async (model) => {
    stopPreview()
    setBusy(model.id)
    setError('')
    try {
      await capabilities().invoke(SPEECH_MODELS, { operation: 'remove', modelId: model.id })
      await refresh()
    } catch (caught) {
      setError(caught?.message || 'The voice download could not be removed.')
    } finally { setBusy('') }
  }

  const removeEngine = async (item) => {
    stopPreview()
    setBusy(item.id)
    setError('')
    try {
      await capabilities().invoke(SPEECH_MODELS, { operation: 'remove-engine', engineId: item.id })
      await refresh()
    } catch (caught) {
      setError(caught?.message || 'The language download could not be removed.')
    } finally { setBusy('') }
  }

  const voices = offeredVoices(catalog)
  const engines = voiceEngines(catalog)
  const active = voices.find((model) => model.id === catalog.activeModelId && model.state === 'ready')
  // One download per language carries all of its voices.
  const engine = engines.find((item) => item.languages.includes(language)) || null
  const engineReady = engine?.state === 'ready'
  // English leads, wherever the shell lists its download.
  const order = Object.keys(PREVIEW_TEXT)
  const rank = (label) => (order.includes(label) ? order.indexOf(label) : order.length)
  const languages = [...new Set(engines.map((item) => item.languages[0]))]
    .sort((a, b) => rank(a) - rank(b))
  const languageModels = voices.filter((model) => model.language === language && model.engineId === engine?.id)
  const downloadedCount = voices.filter((model) => !model.cloned && model.profileState === 'ready').length
  const preview = previews[language] || ''
  const setPreview = (value) => setPreviews((current) => ({ ...current, [language]: value }))

  const rowState = (model) => {
    const isActive = model.state === 'ready' && model.id === catalog.activeModelId
    const downloaded = model.profileState === 'ready'
    let action = downloaded ? 'Select' : 'Download'
    if (busy === model.id) action = downloaded ? 'Selecting…' : `${progress || 0}%`
    else if (isActive) action = 'Selected'
    else if (!engineReady) action = 'Download first'
    return { isActive, action, disabled: Boolean(busy) || isActive || !engineReady }
  }

  const chooseLanguage = (next) => {
    stopPreview()
    setLanguage(next)
  }

  return (
    <div className="vc-root">
      <style>{CSS}</style>
      <header className="vc-header">
        <div className="vc-header-inner">
          <div className="vc-brand">
            <span className="vc-mark"><img src={VOICE_ICON_DATA_URL} alt="" width="38" height="38" /></span>
            <div className="vc-brand-text">
              <h1 className="vc-title">Voice</h1>
            </div>
          </div>
          <div className="vc-header-right" />
        </div>
      </header>
      <div className="vc-scroll">
        <main className="vc-page">
          <section className="vc-library-head">
            <h2>Choose your voice</h2>
            {downloadedCount > 0 && <span className="vc-count">{downloadedCount} downloaded</span>}
          </section>

          <div className="vc-languages" aria-label="Language">
            {languages.map((label) => (
              <button className="vc-language" type="button" aria-pressed={label === language} disabled={Boolean(busy)} key={label} onClick={() => chooseLanguage(label)}>{label}</button>
            ))}
          </div>

          {error && <div className="vc-error" role="alert" ref={errorRef}>{error}</div>}
          {loading ? (
            <div className="vc-card"><div className="vc-card-main"><div className="vc-card-title">Checking this device…</div><div className="vc-card-sub">Looking for downloaded voices.</div></div></div>
          ) : <>
            <section className="vc-step" aria-labelledby="vc-step-language">
              <div className="vc-step-head">
                <span className="vc-step-number" aria-hidden="true">1</span>
                <div className="vc-step-copy"><h3 className="vc-step-title" id="vc-step-language">{engineReady ? language : `Download ${language}`}</h3><p className="vc-step-sub">One download, shared by all its voices.</p></div>
              </div>
            {engine && (() => {
              const isBusy = busy === engine.id
              return (
                <section className="vc-card vc-model">
                  <span className="vc-model-icon" aria-hidden="true"><TextToSpeech /></span>
                  <div className="vc-card-main">
                    <div className="vc-card-title">{language}</div>
                    <div className="vc-card-sub">{bytesLabel(engine.storedBytes)} · {engineStatus(engine)}</div>
                    {engine.state !== 'ready' && (
                      <div className="vc-actions">
                        <button
                          className="vc-btn vc-btn-primary"
                          type="button"
                          aria-label={`${engine.state === 'partial' ? 'Resume' : 'Download'} ${language}, ${bytesLabel(engine.storedBytes)}`}
                          onClick={() => installEngine(engine)}
                          disabled={Boolean(busy)}
                        >
                          <Download /> {isBusy ? `Downloading ${progress || 0}%` : engine.state === 'partial' ? 'Resume' : 'Download'}
                        </button>
                      </div>
                    )}
                    {engineReady && (
                      <div className="vc-actions">
                        <button className="vc-btn vc-btn-secondary" type="button" aria-label={`Remove ${language} download`} onClick={() => removeEngine(engine)} disabled={Boolean(busy)}>
                          <Trash /> Remove download
                        </button>
                      </div>
                    )}
                    {isBusy && progress > 0 && <div className="vc-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>}
                  </div>
                </section>
              )
            })()}
            </section>

            <section className="vc-step" aria-labelledby="vc-step-voice">
                <div className="vc-step-head">
                  <span className="vc-step-number" aria-hidden="true">2</span>
                  <div className="vc-step-copy"><h3 className="vc-step-title" id="vc-step-voice">Choose a voice</h3><p className="vc-step-sub">{engineReady ? 'Hear any voice before downloading it.' : `Hear any voice now. Download ${language} to use one.`}</p></div>
                </div>
                <div className="vc-voice-grid" role="list" aria-label={`${language} voices`}>
                  {languageModels.filter((model) => !model.cloned).map((model) => {
                    const { isActive, action, disabled } = rowState(model)
                    return <VoiceRow
                      key={model.id}
                      name={model.voice}
                      meta={[model.language === 'English' && ENGLISH_ACCENTS[model.voice], bytesLabel(model.profileBytes), modelStatus(model, catalog.activeModelId, engineReady)].filter(Boolean).join(' · ')}
                      selected={isActive && busy !== model.id}
                      action={(engineReady || isActive || busy === model.id) && action}
                      label={`${action}: ${model.voice}, ${bytesLabel(model.profileBytes)}`}
                      disabled={disabled}
                      onChoose={() => chooseModel(model)}
                      remove={model.profileState === 'ready' && {
                        label: `Remove ${model.voice} download`, title: 'Remove download', disabled: Boolean(busy), onClick: () => removeModel(model),
                      }}
                      // An older Möbius lists voices Voice has no samples of.
                      hear={catalog.copying && { playing: speaking === model.id, disabled: Boolean(busy), onClick: () => startVoiceSample(model) }}
                    />
                  })}
                  {catalog.copying && copies.map((copy) => {
                    // Without a print there is no voice yet, only its recording.
                    const model = languageModels.find((item) => item.copyId === copy.id)
                    const { isActive, action, disabled } = model ? rowState(model) : { action: 'Copy', disabled: Boolean(busy) }
                    const stage = (busy === copy.id || speaking === model?.id) && previewStage
                    const idle = !model ? 'Recorded, not copied yet'
                      : copy.noisy ? 'Copied voice · background noise' : 'Copied voice'
                    return <VoiceRow
                      key={copy.id}
                      name={copy.name}
                      meta={<PreviewStage stage={stage} idle={idle} />}
                      selected={isActive && !stage}
                      action={busy !== copy.id && (engineReady || !model) && action}
                      label={`${action}: ${copy.name}`}
                      disabled={disabled}
                      onChoose={() => (model ? chooseModel(model) : copyAgain(copy))}
                      remove={{ label: `Delete ${copy.name}`, title: 'Delete', disabled: Boolean(busy), onClick: () => setDeleting(copy) }}
                      hear={model && {
                        playing: speaking === model.id,
                        disabled: Boolean(busy) || model.state !== 'ready' || !preview.trim(),
                        onClick: () => (speaking === model.id ? stopPreview() : startPreview(model)),
                      }}
                    />
                  })}
                  {catalog.copying && !recorderOpen && <VoiceRow
                    name="Copy a voice"
                    meta={copies.length < MAX_COPIES ? 'Record 8 seconds, speaks every language' : 'Delete a copied voice first'}
                    action={copies.length < MAX_COPIES && <><Mic aria-hidden="true" /> Record</>}
                    label="Copy a voice from a recording"
                    disabled={Boolean(busy) || copies.length >= MAX_COPIES}
                    onChoose={() => { stopPreview(); setRecorderOpen(true) }}
                  />}
                </div>
                {deleting && <section className="vc-card vc-model" role="group" aria-labelledby="vc-delete-title">
                  <div className="vc-card-main">
                    <div className="vc-card-title" id="vc-delete-title">Delete {deleting.name}?</div>
                    <div className="vc-card-sub">This deletes the recording and the voice on all your devices. It can't be undone.</div>
                    <div className="vc-actions">
                      <button className="vc-btn vc-btn-danger" type="button" onClick={() => deleteCopy(deleting)}><Trash /> Delete</button>
                      <button className="vc-btn vc-btn-secondary" type="button" onClick={() => setDeleting(null)}>Keep</button>
                    </div>
                  </div>
                </section>}
                {recorderOpen && <CopyVoice
                  language={language}
                  microphone={(maxDurationMs) => capabilities().open(MICROPHONE, { maxDurationMs })}
                  download={catalog.copying.state === 'ready' ? '' : bytesLabel(catalog.copying.storedBytes)}
                  onRecorded={copyRecording}
                  onClose={() => setRecorderOpen(false)}
                />}
              </section>
          </>}

          {engineReady && (
            <section className="vc-step" aria-labelledby="vc-step-example">
              <div className="vc-step-head">
                <span className="vc-step-number" aria-hidden="true">3</span>
                <div className="vc-step-copy"><h3 className="vc-step-title" id="vc-step-example">Try {language}</h3><p className="vc-step-sub">Edit the example, then hear it in the selected voice.</p></div>
              </div>
              <section className="vc-card vc-preview">
                <div className="vc-preview-head">
                  <div className="vc-preview-copy"><strong>Example</strong><span><PreviewStage stage={speaking === active?.id && previewStage} idle={active?.language === language ? active.voice : 'Select a voice above'} /></span></div>
                  <button
                    className={`vc-btn ${speaking === active?.id ? 'vc-btn-secondary' : 'vc-btn-primary'}`}
                    type="button"
                    aria-label={speaking === active?.id ? 'Stop voice example' : `Speak ${language} example`}
                    onClick={() => speaking === active?.id ? stopPreview() : startPreview(active)}
                    disabled={!active || active.language !== language || !preview.trim()}
                  >
                    {speaking === active?.id ? <><Stop /> Stop</> : <><Play /> Speak</>}
                  </button>
                </div>
                <textarea className="vc-textarea" value={preview} maxLength={5000} onChange={(event) => setPreview(event.target.value)} aria-label={`${language} example text`} />
              </section>
            </section>
          )}

          <p className="vc-note">Everything runs on this device. Your text and audio stay here.<br /><a className="vc-credit" href="https://github.com/mobius-os/app-voice/releases/tag/models-v3" target="_blank" rel="noopener noreferrer">Voices: Kyutai</a></p>
        </main>
      </div>
    </div>
  )
}
