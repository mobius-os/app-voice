import assert from 'node:assert/strict'
import test from 'node:test'
import {
  listCopies, loadRecording, matchDevice, prepareRecording, recordingIsNoisy, removeCopy, savePrint, saveRecording,
} from '../copied-voices.js'

const RATE = 24_000

// Speech-like bursts over a steady room, with silence before the microphone opens.
function recording({ voice, room, pause = 0.5, seconds = 2.5 }) {
  const samples = new Float32Array(RATE * seconds)
  for (let i = RATE / 2; i < samples.length; i += 1) {
    const speaking = i % RATE < RATE * (1 - pause)
    samples[i] = (speaking ? voice * Math.sin(i / 9) : 0) + room * Math.sin(i / 3)
  }
  return samples
}

function memoryStorage({ complete = true } = {}) {
  const files = new Map()
  globalThis.mobius = {
    storage: {
      get: async (path) => structuredClone(files.get(path)) ?? null,
      durableWrite: async (path, value) => { files.set(path, structuredClone(value)) },
      remove: async (path) => { files.delete(path) },
      listWithStatus: async (prefix) => ({
        entries: [...files.keys()].filter((path) => path.startsWith(prefix)).map((path) => ({ path })), complete,
      }),
    },
  }
  return files
}

test('only a room close to the voice counts as background noise', () => {
  assert.equal(recordingIsNoisy(recording({ voice: 0.3, room: 0.001 })), false)
  assert.equal(recordingIsNoisy(recording({ voice: 0.3, room: 0.001, pause: 0.08 })), false, 'steady reading, few pauses')
  assert.equal(recordingIsNoisy(recording({ voice: 0.3, room: 0.05 })), true)
  assert.equal(recordingIsNoisy(new Float32Array(RATE)), false, 'no sound at all')
})

test('a take is cut to eight seconds and loses the wait before the first word', async () => {
  const speech = await prepareRecording(recording({ voice: 0.3, room: 0, seconds: 10 }), RATE)
  // The first word comes after one second; the last 0.15 s before it stay.
  assert.equal(speech.length, Math.round((8 - 1 + 0.15) * RATE))
  await assert.rejects(prepareRecording(recording({ voice: 0.3, room: 0 }), RATE), { code: 'too_short' })
  const oneWord = new Float32Array(RATE * 6)
  oneWord.set(recording({ voice: 0.3, room: 0 }).subarray(0, RATE * 1.5))
  await assert.rejects(prepareRecording(oneWord, RATE), { code: 'too_short' })
  await assert.rejects(prepareRecording(new Float32Array(RATE * 5), RATE), { code: 'silent_recording' })
  await assert.rejects(prepareRecording(new Float32Array(RATE * 5).fill(Number.NaN), RATE), { code: 'silent_recording' })
})

test('a recording is kept with the print made from it, and an earlier one can still get its own', async () => {
  const files = memoryStorage()
  const samples = await prepareRecording(recording({ voice: 0.3, room: 0.05, seconds: 6 }), RATE)
  const saved = await saveRecording({ name: '  Hana ', samples })
  assert.deepEqual([saved.name, saved.print, saved.noisy], ['Hana', '', false])
  assert.equal((await loadRecording(saved.id)).length, samples.length)
  await savePrint(saved.id, 'PRINT')
  files.set('clones/active.json', { id: saved.id })
  // How Voice saved a recording before it copied one voice for every language.
  files.set('clones/earlier.json', { ...files.get(`clones/${saved.id}.json`), id: 'earlier', language: 'German', createdAt: 1, print: undefined })
  const { copies, ids, complete } = await listCopies()
  assert.deepEqual(copies.map(({ id, print, noisy }) => [id, print, noisy]), [[saved.id, 'PRINT', true], ['earlier', '', true]])
  assert.equal(complete, true)
  assert.equal(ids.length, 2)
  await removeCopy('earlier')
  assert.equal((await listCopies()).copies.length, 1)
})

test('a device gets the voices made on another one, and loses the ones deleted there', async () => {
  const model = (copyId) => ({ id: `pocket-tts-english-copy-${copyId}`, copyId })
  const catalog = { models: [{ id: 'pocket-tts-english-george', copyId: '' }, model('kept'), model('deleted')] }
  const copies = [
    { id: 'kept', name: 'Kept', print: 'A' }, { id: 'new', name: 'New', print: 'B' }, { id: 'unfinished', name: 'Not yet', print: '' },
  ]
  const ids = copies.map((copy) => copy.id)
  const asked = async (complete) => {
    const calls = []
    const result = await matchDevice(async (input) => { calls.push(input) }, catalog, { copies, ids, complete })
    assert.deepEqual(result, { changed: true, failure: null })
    return calls
  }
  const added = { operation: 'add-copied-voice', id: 'new', name: 'New', print: 'B' }
  assert.deepEqual(await asked(true), [{ operation: 'remove', modelId: 'pocket-tts-english-copy-deleted' }, added])
  assert.deepEqual(await asked(false), [added], 'a list this device only remembers removes nothing')

  const full = new Error('full')
  const result = await matchDevice(async (input) => { if (input.operation === 'remove') throw full }, catalog, { copies, ids, complete: true })
  assert.deepEqual(result, { changed: true, failure: full }, 'the new voice still arrives')
})
