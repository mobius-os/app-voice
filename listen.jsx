// The Listen control Voice draws in a chat reply that asks to be read aloud, or
// under one the owner pressed Listen on, and the voice setup it opens on a
// device that has no voice yet.
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { PauseSm, PlaySm, StopSm, X } from '@openai/apps-sdk-ui/components/Icon'
import { createListenPlayer } from './listen-player.js'
import { documentFromItem } from './spoken-text.js'
import { remainingBytes, unspokenLanguage, voiceLanguage } from './voice-choice.js'

const SPOKEN_CHARS_PER_SECOND = 15

const CSS = `
.vl-root { box-sizing: border-box; padding: 2px 0 4px; margin: 0; color: var(--text); font-size: 14px; line-height: 20px; }
.vl-root:focus { outline: none; }
.vl-root * { box-sizing: border-box; }
.vl-root button { font: inherit; -webkit-tap-highlight-color: transparent; }
.vl-root p { margin: 0; }
/* In line with the prose, which insets itself 8px. */
.vl-row { display: inline-flex; align-items: center; max-width: calc(100% - 16px); min-height: 44px; margin-left: 8px; border-radius: 22px;
  background: var(--btn-fill, var(--surface-2)); box-shadow: inset 0 0 0 1px var(--btn-edge, color-mix(in srgb, var(--text) 12%, transparent)); }
.vl-main { display: inline-flex; align-items: center; gap: 8px; min-width: 0; min-height: 44px; padding: 0 16px 0 6px; border: 0; border-radius: 22px;
  background: transparent; color: var(--text); text-align: left; cursor: pointer; }
.vl-icon { display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 50%; background: color-mix(in srgb, var(--text) 10%, transparent); }
.vl-label { font-weight: 600; }
.vl-detail { min-width: 0; overflow: hidden; color: var(--muted); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.vl-stop { display: grid; place-items: center; flex: 0 0 44px; height: 44px; margin-left: -8px; padding: 0; border: 0; border-radius: 50%;
  background: transparent; color: var(--muted); cursor: pointer; }
.vl-main:focus-visible, .vl-stop:focus-visible, .vl-sample:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.vl-error { margin: 6px 8px 0; font-size: 13px; line-height: 18px; }
.vl-spinner { width: 16px; height: 16px; border: 2px solid color-mix(in srgb, var(--text) 22%, transparent); border-top-color: var(--text); border-radius: 50%; animation: vl-spin .8s linear infinite; }
.vl-bars { display: inline-flex; align-items: center; gap: 2px; height: 14px; }
.vl-bars i { width: 2px; height: 100%; border-radius: 1px; background: currentColor; transform: scaleY(.35); animation: vl-bar .9s ease-in-out infinite alternate; }
.vl-bars i:nth-child(2) { animation-delay: -.35s; }
.vl-bars i:nth-child(3) { animation-delay: -.6s; }
@keyframes vl-bar { to { transform: scaleY(1); } }
@keyframes vl-spin { to { transform: rotate(360deg); } }

.vl-setup { width: 100%; max-width: 440px; padding: 14px 16px; border: 1px solid var(--border-light, var(--border)); border-radius: 14px; background: var(--surface, var(--bg)); }
.vl-root .vl-title { display: flex; justify-content: space-between; gap: 12px; font-size: 15px; font-weight: 600; }
.vl-percent { color: var(--muted); font-weight: 400; font-variant-numeric: tabular-nums; }
.vl-root .vl-note { margin-top: 2px; color: var(--muted); font-size: 13px; line-height: 18px; }
.vl-voices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-top: 12px; }
.vl-voice { display: flex; min-width: 0; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--border); }
.vl-voice:has(input:checked) { background: var(--sel-fill, var(--surface-2)); box-shadow: inset 0 0 0 1.5px var(--text); }
.vl-voice:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.vl-choice { display: flex; flex: 1; align-items: center; min-width: 0; min-height: 44px; padding-left: 14px; font-weight: 500; cursor: pointer; }
.vl-choice input { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; }
.vl-choice span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vl-sample { display: grid; place-items: center; flex: 0 0 44px; height: 44px; padding: 0; border: 0; border-radius: 10px; background: transparent; color: var(--text); cursor: pointer; }
.vl-root .vl-setup-error { margin-top: 12px; font-size: 13px; line-height: 18px; }
.vl-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.vl-actions > .vl-note { flex: 1 1 10rem; }
.vl-nothing { margin: 0 8px; }
.vl-more { min-height: 44px; margin: -4px auto -4px 0; padding: 0; border: 0; background: none; color: var(--muted); font-size: 13px; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.vl-btn { min-height: 44px; padding: 0 16px; border: 0; border-radius: 12px; background: var(--strong-fill, var(--text)); color: var(--strong-fg, var(--bg)); font-weight: 600; cursor: pointer; }
.vl-btn--quiet { background: transparent; color: var(--text); }
.vl-btn:focus-visible, .vl-more:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.vl-progress { display: block; width: 100%; height: 6px; margin-top: 12px; border: 0; border-radius: 3px; overflow: hidden; appearance: none; background: color-mix(in srgb, var(--text) 12%, transparent); }
.vl-progress::-webkit-progress-bar { background: transparent; }
.vl-progress::-webkit-progress-value { border-radius: 3px; background: var(--accent); transition: width .3s ease; }
.vl-progress::-moz-progress-bar { border-radius: 3px; background: var(--accent); }
@media (hover: hover) {
  .vl-main:hover, .vl-sample:hover, .vl-btn--quiet:hover { background: color-mix(in srgb, var(--text) 6%, transparent); }
  .vl-stop:hover { color: var(--text); }
}
@media (prefers-reduced-motion: reduce) {
  .vl-bars i { animation: none; transform: scaleY(.7); }
  .vl-spinner { animation-duration: 2.4s; }
}
`

const megabytes = (bytes) => `${Math.max(1, Math.round(bytes / 1_048_576))} MB`

/** The Speech Document an agent wrote for this reply, or null. Only its outline
 *  is checked here; media.speech validates it fully before it is read. */
export function spokenDocument(data) {
  return data?.version === 1 && Array.isArray(data.segments)
    && data.segments.some((segment) => typeof segment?.text === 'string' && segment.text.trim())
    ? data : null
}

function spokenLength(document) {
  const chars = document.segments.reduce((total, segment) => total + (segment?.text?.length || 0), 0)
  const seconds = Math.max(5, Math.round(chars / SPOKEN_CHARS_PER_SECOND / 5) * 5)
  return seconds < 60 ? `About ${seconds} seconds` : `About ${Math.round(seconds / 60)} min`
}

/** One short recording at a time, so voices can be compared before any
 *  download. */
function useVoiceSample(sampleUrl) {
  const audio = useRef(null)
  const [playing, setPlaying] = useState('')
  const stop = () => {
    audio.current?.pause()
    audio.current = null
    setPlaying('')
  }
  useEffect(() => () => audio.current?.pause(), [])
  const toggle = (voice) => {
    stop()
    if (playing === voice.id) return
    const next = new Audio(sampleUrl(voice))
    const ended = () => { if (audio.current === next) stop() }
    audio.current = next
    next.onended = ended
    next.onerror = ended
    setPlaying(voice.id)
    next.play().catch(ended)
  }
  return { playing, toggle, stop }
}

function VoiceSetup({ speech, player, locale, sampleUrl, onOpenVoice }) {
  const titleId = useId()
  const [chosenId, setChosenId] = useState(speech.picked)
  const sample = useVoiceSample(sampleUrl)
  const { offers, fallback, error } = speech
  const chosen = offers.find((voice) => voice.id === chosenId) || offers[0]
  const missing = unspokenLanguage(locale)
  const language = voiceLanguage(locale)
  const remaining = remainingBytes(chosen)
  return <div className="vl-setup" role="group" aria-labelledby={titleId}>
    <p className="vl-title" id={titleId}>{fallback && language ? `Choose a ${language} voice` : 'Choose a voice'}</p>
    <p className="vl-note">
      {missing ? `There is no ${missing} voice yet, so an English one will read this. ` : ''}
      It downloads once, then reads right on this device.
    </p>
    <div className="vl-voices" role="radiogroup" aria-labelledby={titleId}>
      {offers.map((voice) => <div className="vl-voice" key={voice.id}>
        <label className="vl-choice">
          <input type="radio" name={titleId} value={voice.id} checked={voice.id === chosen?.id}
            onChange={() => setChosenId(voice.id)} />
          <span>{voice.name}</span>
        </label>
        {voice.clone ? null : <button type="button" className="vl-sample" onClick={() => sample.toggle(voice)}
          aria-label={sample.playing === voice.id ? `Stop ${voice.name}` : `Hear ${voice.name}`}>
          {sample.playing === voice.id ? <StopSm width={20} height={20} /> : <PlaySm width={20} height={20} />}
        </button>}
      </div>)}
    </div>
    {error ? <p className="vl-setup-error" role="alert">{error}</p> : null}
    <div className="vl-actions">
      <button type="button" className="vl-more" onClick={onOpenVoice}>More in Voice</button>
      <button type="button" className="vl-btn vl-btn--quiet" onClick={player.stop}>Not now</button>
      {fallback
        ? <button type="button" className="vl-btn vl-btn--quiet" onClick={() => { sample.stop(); player.listen(fallback) }}>Use {fallback.name}</button> : null}
      <button type="button" className="vl-btn" disabled={!chosen} onClick={() => { sample.stop(); player.downloadAndListen(chosen) }}>
        {remaining ? `${chosen?.cachedBytes > 0 ? 'Continue' : 'Download'} · ${megabytes(remaining)}` : `Use ${chosen?.name || 'voice'}`}
      </button>
    </div>
  </div>
}

function VoiceDownload({ speech, player }) {
  const label = `Downloading ${speech.voice.name}`
  return <div className="vl-setup" role="group" aria-label={label}>
    <p className="vl-title">{label}<span className="vl-percent">{speech.percent}%</span></p>
    <progress className="vl-progress" max="100" value={speech.percent} aria-label={label} />
    <div className="vl-actions">
      <p className="vl-note">Keep this chat open. It starts reading when it’s ready.</p>
      <button type="button" className="vl-btn vl-btn--quiet" onClick={player.cancelDownload}>Cancel</button>
    </div>
  </div>
}

/** The control's own row: Listen, and while it reads, Pause and Stop. */
function ListenControl({ speech, player, document, onDone }) {
  const { phase } = speech
  const speaking = phase === 'playing' || phase === 'paused'
  const waiting = phase === 'checking' || phase === 'loading'
  const label = { playing: 'Pause', paused: 'Resume', checking: 'Stop', loading: 'Stop', error: 'Try again' }[phase] || 'Listen'
  const detail = {
    playing: speech.voice?.name, paused: 'Paused', loading: `Getting ${speech.voice?.name} ready…`, checking: 'Getting ready…', error: '',
  }[phase] ?? spokenLength(document)
  return <>
    <div className="vl-row">
      <button type="button" className="vl-main"
        onClick={() => { if (speaking) player.togglePause(); else if (waiting) player.stop(); else player.listen() }}>
        <span className="vl-icon" aria-hidden="true">
          {phase === 'playing' ? <PauseSm width={20} height={20} /> : waiting ? <span className="vl-spinner" /> : <PlaySm width={20} height={20} />}
        </span>
        <span className="vl-label">{label}</span>
        {detail ? <span className="vl-detail">{detail}</span> : null}
        {phase === 'playing' ? <span className="vl-bars" aria-hidden="true"><i /><i /><i /></span> : null}
      </button>
      {speaking || (onDone && phase === 'error') ? <button type="button" className="vl-stop" onClick={speaking ? player.stop : onDone}
        aria-label={speaking ? 'Stop reading' : 'Close'}><X width={16} height={16} /></button> : null}
    </div>
    {phase === 'error' ? <p className="vl-error" role="alert">{speech.error}</p> : null}
  </>
}

/** `opened`: the owner pressed Listen, so it starts by itself and leaves once
 *  it is over. */
function Listen({ document, session, capabilities, sampleUrl, onOpenVoice, opened }) {
  const root = useRef(null)
  const [player] = useState(() => createListenPlayer({ document, capabilities }))
  useEffect(() => player.stop, [player])
  const started = useRef(false)
  useEffect(() => {
    if (!opened || started.current) return
    started.current = true
    player.listen()
  }, [opened, player])
  const speech = useSyncExternalStore(player.subscribe, player.snapshot, player.snapshot)
  const { phase } = speech
  const active = phase !== 'idle' && phase !== 'setup' && phase !== 'error'
  const over = opened && phase === 'idle' && started.current
  useLayoutEffect(() => reportSize(session, root.current, { active, done: over }), [session, active, over])
  // The button that opened setup is gone once it opens; the keyboard stays here.
  const hadFocus = root.current?.contains(globalThis.document.activeElement)
  useLayoutEffect(() => {
    if (hadFocus && !root.current.contains(globalThis.document.activeElement)) root.current.focus({ preventScroll: true })
  })
  return <div className="vl-root" ref={root} tabIndex={-1}>
    <style>{CSS}</style>
    {phase === 'setup'
      ? <VoiceSetup speech={speech} player={player} locale={document.locale} sampleUrl={sampleUrl} onOpenVoice={onOpenVoice} />
      : phase === 'downloading' ? <VoiceDownload speech={speech} player={player} />
        : <ListenControl speech={speech} player={player} document={document} onDone={opened ? player.stop : null} />}
  </div>
}

/** Tell the reply how tall the view is now, and as it changes. */
function reportSize(session, node, state) {
  const report = () => session.setState({ view: { height: Math.ceil(node.getBoundingClientRect().height), ...state } })
  report()
  const observer = new ResizeObserver(report)
  observer.observe(node)
  return () => observer.disconnect()
}

/** Under a reply it says so until it is closed; in an answer Möbius shows its
 *  ordinary card instead. */
function NothingToRead({ session, opened }) {
  const root = useRef(null)
  useLayoutEffect(() => reportSize(session, root.current, { declined: !opened }), [session, opened])
  return <div className="vl-root" ref={root}>
    <style>{CSS}</style>
    <div className="vl-actions vl-nothing">
      <p className="vl-note" role="status">There is nothing to read aloud here.</p>
      <button type="button" className="vl-btn vl-btn--quiet" onClick={() => session.setState({ view: { done: true } })}>Close</button>
    </div>
  </div>
}

export default function ListenView({ session, ...props }) {
  const { place, data } = session.data
  const opened = place !== 'reply'
  const [document] = useState(() => (opened ? documentFromItem(data.item) : spokenDocument(data)))
  return document ? <Listen document={document} session={session} opened={opened} {...props} /> : <NothingToRead session={session} opened={opened} />
}
