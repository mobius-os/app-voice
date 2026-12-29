import { useEffect, useRef, useState } from 'react'
import { Mic, Stop } from '@openai/apps-sdk-ui/components/Icon'
import { MAX_RECORDING_SECONDS, prepareRecording } from './copied-voices.js'

const MAX_MS = MAX_RECORDING_SECONDS * 1000
// About eight seconds at an easy pace, with the sounds a copy needs to hear.
const READ_ALOUD = Object.freeze({
  English: 'Today I called a good friend, walked home through the green garden, and made warm coffee for us.',
  Dutch: 'Vandaag belde ik een goede vriend, liep ik door de groene tuin naar huis en zette ik warme koffie voor ons.',
  French: 'Aujourd’hui, j’ai appelé un bon ami, je suis rentré par le jardin vert et j’ai préparé un café chaud pour nous.',
  German: 'Heute rufe ich einen guten Freund an, gehe durch den grünen Garten nach Hause und mache uns warmen Kaffee.',
  Italian: 'Oggi chiamo un buon amico, torno a casa attraverso il giardino verde e preparo un caffè caldo per noi.',
  Portuguese: 'Hoje ligo para um bom amigo, volto para casa pelo jardim verde e preparo um café quente para nós.',
  Spanish: 'Hoy llamo a un buen amigo, vuelvo a casa por el jardín verde y preparo un café caliente para los dos.',
})

// The browser's own words for these say nothing about what to do.
const MICROPHONE_ERRORS = Object.freeze({
  NotAllowedError: 'Möbius may not use the microphone. Allow it in your browser’s settings for this site, then try again.',
  NotFoundError: 'No microphone was found on this device.',
  NotReadableError: 'Another app is using the microphone. Close it, then try again.',
})

export const COPY_CSS = `
.vc-copy-name, .vc-model .vc-error { margin-top: 12px; }
.vc-copy-name label { display: block; margin-bottom: 5px; color: var(--muted); font-size: 12px; font-weight: 600; }
.vc-read { margin-top: 12px; padding: 11px 12px; border-radius: 10px; background: var(--bg); }
.vc-read strong { display: block; margin-bottom: 5px; color: var(--muted); font-size: 12px; font-weight: 600; }
.vc-read p { margin: 0; font-size: 16px; line-height: 1.5; }
.vc-level { height: 5px; margin-top: 8px; overflow: hidden; border-radius: 99px; background: var(--surface-2); }
.vc-level span { display: block; height: 100%; border-radius: inherit; background: var(--danger); transition: width .08s linear; }
@media (prefers-reduced-motion: reduce) { .vc-level span { transition: none; } }
`

/**
 * Records someone reading one line. `onRecorded({ name, samples })` gets the
 * speech, ready to copy; `microphone()` opens the recording.
 */
export default function CopyVoice({ language, microphone, download, onRecorded, onClose }) {
  const [name, setName] = useState('')
  // '' | 'waiting' for permission | 'recording'
  const [stage, setStage] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState('')
  const sessionRef = useRef(null)

  useEffect(() => () => sessionRef.current?.cancel(), [])

  // The clock starts once sound is being captured, not while the browser asks.
  useEffect(() => {
    if (stage !== 'recording') return undefined
    const startedAt = performance.now()
    const timer = setInterval(() => setElapsed(Math.min(MAX_MS, performance.now() - startedAt)), 100)
    return () => clearInterval(timer)
  }, [stage])

  const record = async () => {
    setError('')
    setElapsed(0)
    setLevel(0)
    setStage('waiting')
    let stopListening = () => {}
    try {
      const session = microphone(MAX_MS)
      sessionRef.current = session
      stopListening = session.on('level', (value) => setLevel(Math.min(1, Number(value) || 0)))
      await session.ready
      setStage('recording')
      const { samples, sampleRate } = await session.result
      await onRecorded({ name, samples: await prepareRecording(samples, sampleRate) })
    } catch (caught) {
      if (caught?.name !== 'AbortError') setError(MICROPHONE_ERRORS[caught?.name] || caught?.message || 'The recording could not be made.')
    } finally {
      stopListening()
      sessionRef.current = null
      setStage('')
    }
  }

  const recording = stage === 'recording'
  return (
    <section className="vc-card vc-model" aria-labelledby="vc-copy-title">
      <div className="vc-card-main">
        <div className="vc-card-title" id="vc-copy-title">Copy a voice</div>
        <div className="vc-card-sub">Find a quiet room, hold the phone close and read the line below in your normal voice. One recording speaks every language.</div>
        <div className="vc-copy-name">
          <label htmlFor="vc-copy-name">Name</label>
          <input className="vc-input" id="vc-copy-name" value={name} maxLength={40} placeholder="My voice" disabled={Boolean(stage)} onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="vc-read"><strong>Read this aloud</strong><p>{READ_ALOUD[language] || READ_ALOUD.English}</p></div>
        {recording && <>
          <div className="vc-progress" role="progressbar" aria-label="Recording" aria-valuemin="0" aria-valuemax={MAX_MS} aria-valuenow={Math.round(elapsed)}><span style={{ width: `${elapsed / MAX_MS * 100}%` }} /></div>
          <div className="vc-level" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(level * 100)}><span style={{ width: `${level * 100}%` }} /></div>
        </>}
        {error && <div className="vc-error" role="alert">{error}</div>}
        <div className="vc-actions">
          {recording
            ? <button className="vc-btn vc-btn-primary" type="button" onClick={() => sessionRef.current?.finish()}><Stop /> Finish · {Math.ceil((MAX_MS - elapsed) / 1000)}</button>
            : <button className="vc-btn vc-btn-primary" type="button" onClick={record} disabled={stage === 'waiting'}><Mic /> {stage === 'waiting' ? 'Allow the microphone…' : 'Record'}</button>}
          <button className="vc-btn vc-btn-secondary" type="button" onClick={onClose}>Cancel</button>
        </div>
        <p className="vc-note">Copy only your own voice, or that of someone who agreed. The recording stays on your Möbius.{download ? ` The first copy downloads ${download}.` : ''}</p>
      </div>
    </section>
  )
}
