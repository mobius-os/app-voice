// Voices copied from a recording. Each is one file in Voice's own storage on
// this Möbius (`clones/<id>.json`): the recording, and the print Möbius made
// from it, which is all a device needs to speak in that voice. So one recording
// serves every device and every language, and never leaves this Möbius.

const FOLDER = 'clones/'
const MAX_READS = 4
export const VOICE_SAMPLE_RATE = 24_000
export const MAX_RECORDING_SECONDS = 8
// As many as Möbius keeps on one device.
export const MAX_COPIES = 12
const MIN_RECORDING_SECONDS = 3
const MIN_SPEECH_SECONDS = 2
const MIN_SIGNAL_RMS = 0.001
const MIN_SIGNAL_RANGE = 0.005
// Speech in a usable sample stands well clear of the room: a quiet room sits
// 40 dB or more below the voice. A copy reproduces whatever the sample sounds
// like, so below this margin it audibly carries the background.
const NOISY_MARGIN_DB = 30
const LEAD_IN_SECONDS = 0.15
const LEVEL_FRAME = VOICE_SAMPLE_RATE / 50

const copyPath = (id) => `${FOLDER}${id}.json`

function recordingError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

// OfflineAudioContext is the browser's own anti-aliased resampler. A plain
// linear one turns every "s" harsh, and the copy with it, so there is no
// fallback that could quietly do that.
async function resampled(samples, sourceRate) {
  if (sourceRate === VOICE_SAMPLE_RATE) return new Float32Array(samples)
  const frames = Math.max(1, Math.round(samples.length * VOICE_SAMPLE_RATE / sourceRate))
  const context = new OfflineAudioContext(1, frames, VOICE_SAMPLE_RATE)
  const buffer = context.createBuffer(1, samples.length, sourceRate)
  buffer.copyToChannel(samples, 0)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
  // Resampling can overshoot full scale a little.
  return Float32Array.from((await context.startRendering()).getChannelData(0), (value) => Math.max(-1, Math.min(1, value)))
}

function encodePcm16(samples) {
  const pcm = Int16Array.from(samples, (value) => Math.max(-32_768, Math.min(32_767, Math.round(value * 32_767))))
  const bytes = new Uint8Array(pcm.buffer)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32_768))
  }
  return btoa(binary)
}

function decodePcm16(base64) {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
  return Float32Array.from(new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2)), (value) => value / 32_768)
}

function assertHeard(samples) {
  let total = 0
  let min = Infinity
  let max = -Infinity
  for (const sample of samples) {
    total += sample
    min = Math.min(min, sample)
    max = Math.max(max, sample)
  }
  const mean = total / samples.length
  const spread = Math.sqrt(samples.reduce((sum, sample) => sum + (sample - mean) ** 2, 0) / samples.length)
  // Written so that a recording of anything but numbers fails too.
  if (!(max - min >= MIN_SIGNAL_RANGE) || !(spread >= MIN_SIGNAL_RMS)) {
    throw recordingError('silent_recording', 'No clear speech in that recording. Check your microphone and record again.')
  }
}

function frameLevels(samples) {
  return Array.from({ length: Math.floor(samples.length / LEVEL_FRAME) }, (_, frame) => {
    let energy = 0
    for (let at = frame * LEVEL_FRAME; at < (frame + 1) * LEVEL_FRAME; at += 1) energy += samples[at] ** 2
    return 10 * Math.log10(energy / LEVEL_FRAME + 1e-24)
  })
}

/** The recording's audible 20 ms frames by level, leaving out digital silence before the microphone opened. */
const audibleLevels = (levels) => levels.filter((level) => level > -120).sort((a, b) => a - b)
const percentile = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]

/**
 * Whether the room is loud enough that the copy will reproduce it: the voice's
 * typical level against the room's (low, since steady reading leaves few pauses).
 */
export function recordingIsNoisy(samples) {
  const levels = audibleLevels(frameLevels(samples))
  return levels.length > 0 && percentile(levels, 0.9) - percentile(levels, 0.05) < NOISY_MARGIN_DB
}

/** The first and last 20 ms frames someone speaks in; the whole recording if none stands out. */
function spokenFrames(samples) {
  const levels = frameLevels(samples)
  const audible = audibleLevels(levels)
  const loud = audible.length ? percentile(audible, 0.9) - 20 : -Infinity
  const speaking = (level) => level > loud
  return [levels.findIndex(speaking), levels.findLastIndex(speaking)]
}

// The take starts when the microphone opens, not at the first word. That
// lead-in is only room sound, which the copy would learn as part of the voice.
function withoutLeadIn(samples) {
  const [onset] = spokenFrames(samples)
  const start = Math.max(0, onset * LEVEL_FRAME - Math.round(LEAD_IN_SECONDS * VOICE_SAMPLE_RATE))
  const trimmed = samples.subarray(start)
  return trimmed.length >= VOICE_SAMPLE_RATE * MIN_RECORDING_SECONDS ? trimmed : samples
}

/** A microphone take as the 24 kHz speech a voice is copied from. */
export async function prepareRecording(samples, sampleRate) {
  const speech = await resampled(samples.subarray(0, Math.round(sampleRate * MAX_RECORDING_SECONDS)), sampleRate)
  if (speech.length < VOICE_SAMPLE_RATE * MIN_RECORDING_SECONDS) {
    throw recordingError('too_short', `Record at least ${MIN_RECORDING_SECONDS} seconds of clear speech.`)
  }
  assertHeard(speech)
  const [first, last] = spokenFrames(speech)
  if ((last - first) * LEVEL_FRAME < MIN_SPEECH_SECONDS * VOICE_SAMPLE_RATE) {
    throw recordingError('too_short', 'Not enough speech in that recording. Read the whole line, then finish.')
  }
  return withoutLeadIn(speech)
}

const storage = () => globalThis.mobius.storage

const listed = (record) => ({
  id: record.id,
  name: record.name || 'My voice',
  createdAt: record.createdAt || 0,
  print: record.print || '',
  noisy: Boolean(record.noisy),
})

/** Saves a prepared recording, still without its print. */
export async function saveRecording({ name, samples }) {
  const record = {
    id: globalThis.crypto.randomUUID(),
    name: name.trim().slice(0, 40) || 'My voice',
    sampleRate: VOICE_SAMPLE_RATE,
    pcm16Base64: encodePcm16(samples),
    createdAt: Date.now(),
  }
  await storage().durableWrite(copyPath(record.id), record)
  return listed(record)
}

/** The recording of a copy that has no print yet, ready to copy from. */
export async function loadRecording(id) {
  const record = await storage().get(copyPath(id))
  if (!record?.pcm16Base64) throw recordingError('missing', 'That recording could not be loaded.')
  const samples = decodePcm16(record.pcm16Base64)
  assertHeard(samples)
  return withoutLeadIn(samples)
}

export async function savePrint(id, print) {
  const record = await storage().get(copyPath(id))
  const noisy = recordingIsNoisy(decodePcm16(record.pcm16Base64))
  await storage().durableWrite(copyPath(id), { ...record, print, noisy })
}

export const removeCopy = (id) => storage().remove(copyPath(id))

/**
 * Every copied voice on this Möbius, newest first, without its recording.
 * `complete` says the list came from this Möbius rather than from what this
 * device last saw. Reading one downloads its recording, so only a few at once.
 */
export async function listCopies() {
  const { entries, complete } = await storage().listWithStatus(FOLDER)
  const paths = entries.map((entry) => entry.path || entry)
    .filter((path) => path.endsWith('.json') && !path.endsWith('/active.json'))
  const unread = paths.values()
  const copies = []
  async function readUntilDone() {
    for (const path of unread) {
      const record = await storage().get(path).catch(() => null)
      if (record?.id) copies.push(listed(record))
    }
  }
  await Promise.all(Array.from({ length: MAX_READS }, readUntilDone))
  return {
    copies: copies.sort((a, b) => b.createdAt - a.createdAt),
    ids: paths.map((path) => path.slice(path.lastIndexOf('/') + 1, -'.json'.length)),
    complete,
  }
}

/**
 * Makes this device's copied voices match the ones on this Möbius: a voice
 * recorded on another device speaks here too, and one deleted there is gone.
 * One that fails does not hold up the others. Resolves to whether anything
 * changed, and the first `failure`.
 */
export async function matchDevice(invoke, catalog, { copies, ids, complete }) {
  const here = new Map(catalog.models.filter((model) => model.copyId).map((model) => [model.copyId, model.id]))
  const changes = [
    // Removed ones first, to make room.
    ...[...here].filter(([id]) => complete && !ids.includes(id))
      .map(([, modelId]) => ({ operation: 'remove', modelId })),
    ...copies.filter((copy) => copy.print && !here.has(copy.id))
      .map(({ id, name, print }) => ({ operation: 'add-copied-voice', id, name, print })),
  ]
  let changed = false
  let failure = null
  for (const change of changes) {
    try {
      await invoke(change)
      changed = true
    } catch (error) { failure ??= error }
  }
  return { changed, failure }
}
