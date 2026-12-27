// Cloned voices, stored on this Möbius instance's server rather than only in
// the browser session. Each clone is one file in Voice's own durable storage
// (`clones/<id>.json`), so recordings persist across reloads and devices, a
// named library can hold as many as you like, and a cleared browser cache no
// longer silently loses them. Synthesis stays in-frame: Voice streams the bare
// language engine and hands the worker the recording loaded from here.
//
// The recording never leaves your instance — it is saved to your own backend,
// not to any third party.

const CLONES_PREFIX = 'clones/'
const ACTIVE_PATH = 'clones/active.json'
const MAX_CLONE_READS = 4
const CLONE_SAMPLE_RATE = 24_000
const MAX_CLONE_SECONDS = 8
const MIN_CLONE_SECONDS = 3
const MIN_SOURCE_SAMPLE_RATE = 8_000
const MAX_SOURCE_SAMPLE_RATE = 384_000
const MIN_CLONE_SIGNAL_RMS = 0.001
const MIN_CLONE_SIGNAL_RANGE = 0.005
// Speech in a usable sample stands well clear of the room: a quiet room sits
// 40 dB or more below the voice. Pocket TTS reproduces whatever the sample
// sounds like, so below this margin the clone audibly carries the background.
const NOISY_MARGIN_DB = 30
const LEAD_IN_SECONDS = 0.15
const LEVEL_FRAME = CLONE_SAMPLE_RATE / 50

const LANGUAGE_ENGINE = Object.freeze({
  English: 'pocket-tts-xn-q8-english',
  German: 'pocket-tts-xn-q8-german',
  Italian: 'pocket-tts-xn-q8-italian',
  Portuguese: 'pocket-tts-xn-q8-portuguese',
  Spanish: 'pocket-tts-xn-q8-spanish',
})

export function engineIdForLanguage(language) {
  return LANGUAGE_ENGINE[language] || null
}

function clonePath(id) {
  return `${CLONES_PREFIX}${id}.json`
}

function randomId() {
  return globalThis.crypto?.randomUUID?.()
    || `clone-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// Downsample the recording to the clone rate with anti-aliasing, matching the
// reference pipeline (scipy resample_poly). OfflineAudioContext is the browser's
// high-quality, anti-aliased resampler — the same audio stack that records and
// plays the clone. A naive linear resample aliases sibilants into a harsh, "not
// me" clone, so there is deliberately no fallback that could silently reintroduce
// that; if Web Audio is somehow missing we fail loudly.
async function resampleMono(samples, sourceRate, targetRate = CLONE_SAMPLE_RATE) {
  const input = samples instanceof Float32Array ? samples : new Float32Array(samples)
  if (sourceRate === targetRate) return new Float32Array(input)
  const OfflineCtx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext
  if (!OfflineCtx) throw invalidCloneAudioError()
  const frames = Math.max(1, Math.round(input.length * targetRate / sourceRate))
  const context = new OfflineCtx(1, frames, targetRate)
  const buffer = context.createBuffer(1, input.length, sourceRate)
  buffer.copyToChannel(input, 0)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
  const rendered = await context.startRendering()
  return new Float32Array(rendered.getChannelData(0))
}

function encodePcm16(samples) {
  const pcm = new Int16Array(samples.length)
  for (let index = 0; index < samples.length; index += 1) {
    pcm[index] = Math.max(-32_768, Math.min(32_767, Math.round(samples[index] * 32_767)))
  }
  const bytes = new Uint8Array(pcm.buffer)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32_768))
  }
  return globalThis.btoa(binary)
}

function decodePcm16(base64) {
  const binary = globalThis.atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2))
  const samples = new Float32Array(pcm.length)
  for (let index = 0; index < pcm.length; index += 1) samples[index] = pcm[index] / 32_768
  return samples
}

function invalidCloneAudioError() {
  const error = new Error('That recording contains invalid audio. Record it again.')
  error.code = 'invalid_recording'
  return error
}

function silentCloneError() {
  const error = new Error('We could not hear clear speech in that recording. Check your microphone and record again.')
  error.code = 'silent_recording'
  return error
}

function assertUsableCloneSignal(samples) {
  if (!(samples instanceof Float32Array) || samples.length === 0) throw invalidCloneAudioError()
  let total = 0
  let min = Infinity
  let max = -Infinity
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]
    if (!Number.isFinite(sample) || Math.abs(sample) > 1) throw invalidCloneAudioError()
    total += sample
    min = Math.min(min, sample)
    max = Math.max(max, sample)
  }
  if (max - min < MIN_CLONE_SIGNAL_RANGE) throw silentCloneError()
  const mean = total / samples.length
  let variance = 0
  for (let index = 0; index < samples.length; index += 1) {
    const difference = samples[index] - mean
    variance += difference * difference
  }
  if (Math.sqrt(variance / samples.length) < MIN_CLONE_SIGNAL_RMS) throw silentCloneError()
}

function frameLevels(samples) {
  const frames = Math.floor(samples.length / LEVEL_FRAME)
  const levels = new Float64Array(frames)
  for (let index = 0; index < frames; index += 1) {
    let energy = 0
    for (let offset = index * LEVEL_FRAME; offset < (index + 1) * LEVEL_FRAME; offset += 1) {
      energy += samples[offset] * samples[offset]
    }
    levels[index] = 20 * Math.log10(Math.sqrt(energy / LEVEL_FRAME) + 1e-12)
  }
  return levels
}

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]
}

/** Whether the room is loud enough that the clone will reproduce it: the voice's
 * typical level (90th percentile of 20 ms frames) against the room's (5th, since
 * steady reading leaves few pauses), ignoring exact digital silence before the mic opens. */
export function cloneRecordingIsNoisy(samples) {
  const audible = Array.from(frameLevels(samples)).filter((level) => level > -120).sort((a, b) => a - b)
  return audible.length > 0 && percentile(audible, 0.9) - percentile(audible, 0.05) < NOISY_MARGIN_DB
}

// Drop the dead air before the first word. The 8-second take starts when the
// mic opens, not when you start speaking; that lead-in is only room sound,
// which the clone would otherwise learn as part of the voice.
function trimLeadIn(samples) {
  const frames = frameLevels(samples)
  const audible = Array.from(frames).filter((level) => level > -120).sort((a, b) => a - b)
  if (!audible.length) return samples
  const onsetLevel = percentile(audible, 0.9) - 20
  const onset = frames.findIndex((level) => level > onsetLevel)
  if (onset <= 0) return samples
  const start = Math.max(0, onset * LEVEL_FRAME - Math.round(LEAD_IN_SECONDS * CLONE_SAMPLE_RATE))
  const trimmed = samples.subarray(start)
  return trimmed.length >= CLONE_SAMPLE_RATE * MIN_CLONE_SECONDS ? trimmed : samples
}

function storage() {
  const store = globalThis.mobius?.storage
  if (!store) throw new Error('Voice storage is unavailable in this version of Möbius.')
  return store
}

async function cloneMetadata(entry) {
  const path = typeof entry === 'string' ? entry : entry?.path
  if (!path || !path.endsWith('.json') || path === ACTIVE_PATH) return null
  const record = await storage().get(path).catch(() => null)
  if (!record?.id || !record.language) return null
  let noisy = false
  try { noisy = cloneRecordingIsNoisy(decodePcm16(record.pcm16Base64)) } catch {}
  return {
    id: record.id,
    name: record.name || 'My voice',
    language: record.language,
    createdAt: record.createdAt || 0,
    noisy,
  }
}

/** `clones` with `clone` added or updated, newest first. */
export function withClone(clones, clone) {
  return [...clones.filter((item) => item.id !== clone.id), clone]
    .sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * The saved clones as light metadata records (no audio), newest first.
 * `onClone` receives each record as soon as it is read, so one slow recording
 * does not hold back the others.
 *
 * Reading a recording this device has not cached downloads all of it, so only a
 * few reads run at once. A cached one is answered immediately and refreshed by
 * the storage runtime in the background, outside this limit. get() also applies
 * queued writes and deletes; getWithVersion() deliberately does not.
 */
export async function listClones(onClone = () => {}) {
  const entries = await storage().list(CLONES_PREFIX).catch(() => [])
  const unread = (entries || []).values()
  let clones = []
  async function readUntilDone() {
    for (const entry of unread) {
      const clone = await cloneMetadata(entry)
      if (!clone) continue
      clones = withClone(clones, clone)
      onClone(clone)
    }
  }
  await Promise.all(Array.from({ length: MAX_CLONE_READS }, readUntilDone))
  return clones
}

/** Which clone is the active reading voice on this instance, or null. */
export async function activeClonePointer() {
  const record = await storage().get(ACTIVE_PATH).catch(() => null)
  return record?.id ? { id: record.id } : null
}

/** The recording chosen as this instance's voice, without its audio, or null. */
export async function activeClone() {
  const pointer = await activeClonePointer().catch(() => null)
  return pointer ? cloneMetadata(clonePath(pointer.id)) : null
}

/** Hold a recording on this device's shared speech engine and select it, so
 *  every app reads in it here. Returns the device's voice for it. */
export async function mirrorClone(capabilities, record) {
  const samples = await loadCloneSamples(record.id)
  const saved = await capabilities().invoke('device.speech-models', {
    operation: 'save-clone',
    language: record.language,
    name: record.name || 'My voice',
    samples,
    sampleRate: CLONE_SAMPLE_RATE,
  })
  if (!saved?.id) throw new Error('That cloned voice could not be used on this device.')
  await capabilities().invoke('device.speech-models', { operation: 'select', modelId: saved.id })
  return saved
}

// A rejected recording must not look saved: its caller retires the
// previous recording only after this write succeeds.
async function saveRecord(path, value) {
  const store = storage()
  if (typeof store.durableWrite === 'function') return store.durableWrite(path, value)
  return store.set(path, value)
}

export async function setActiveClone(id) {
  await saveRecord(ACTIVE_PATH, { id: String(id), at: Date.now() })
}

export async function clearActiveClone() {
  await storage().remove(ACTIVE_PATH)
}

/** Save a new recording as a named clone. Returns its metadata record. */
export async function saveClone({ name, language, samples, sampleRate }) {
  if (!(samples instanceof Float32Array)
    || !Number.isSafeInteger(sampleRate)
    || sampleRate < MIN_SOURCE_SAMPLE_RATE
    || sampleRate > MAX_SOURCE_SAMPLE_RATE
    || !engineIdForLanguage(language)) {
    throw new Error('That recording could not be saved.')
  }
  const bounded = samples.subarray(0, Math.round(sampleRate * MAX_CLONE_SECONDS))
  const raw = await resampleMono(bounded, sampleRate)
  if (raw.length < CLONE_SAMPLE_RATE * MIN_CLONE_SECONDS) {
    const error = new Error(`Record at least ${MIN_CLONE_SECONDS} seconds of clear speech.`)
    error.code = 'too_short'
    throw error
  }
  assertUsableCloneSignal(raw)
  const resampled = trimLeadIn(raw)
  const record = {
    id: randomId(),
    name: String(name || '').trim().slice(0, 40) || 'My voice',
    language,
    sampleRate: CLONE_SAMPLE_RATE,
    pcm16Base64: encodePcm16(resampled),
    createdAt: Date.now(),
  }
  await saveRecord(clonePath(record.id), record)
  return {
    id: record.id,
    name: record.name,
    language: record.language,
    createdAt: record.createdAt,
    noisy: cloneRecordingIsNoisy(resampled),
  }
}

/** Load one clone's recording as 24 kHz mono PCM for synthesis. */
export async function loadCloneSamples(id) {
  const record = await storage().get(clonePath(id)).catch(() => null)
  if (!record?.pcm16Base64) throw new Error('That cloned voice could not be loaded.')
  let samples
  try {
    samples = decodePcm16(record.pcm16Base64)
  } catch {
    throw new Error('That cloned voice could not be loaded.')
  }
  if (samples.length < CLONE_SAMPLE_RATE * MIN_CLONE_SECONDS
    || samples.length > CLONE_SAMPLE_RATE * MAX_CLONE_SECONDS) {
    throw new Error('That cloned voice could not be loaded.')
  }
  assertUsableCloneSignal(samples)
  return Float32Array.from(trimLeadIn(samples))
}

export async function removeClone(id) {
  await storage().remove(clonePath(id))
}
