import test from 'node:test'
import assert from 'node:assert/strict'
import { loadCloneSamples, saveClone, setActiveClone } from '../clones.js'

function installStorage(t, storage) {
  const previous = globalThis.mobius
  globalThis.mobius = { storage }
  t.after(() => {
    if (previous === undefined) delete globalThis.mobius
    else globalThis.mobius = previous
  })
}

const recording = {
  language: 'English',
  sampleRate: 24000,
  samples: Float32Array.from({ length: 72000 }, (_, i) => i % 2 ? 0.1 : -0.1),
}

test('a refused recording does not report a saved replacement', async t => {
  const refused = new Error('recording refused')
  installStorage(t, {
    async set() { return { synced: true } },
    async durableWrite() { throw refused },
  })
  await assert.rejects(saveClone(recording), refused)
})

test('a refused active voice change is not retried as a blind write', async t => {
  const refused = new Error('selection refused')
  let writes = 0
  installStorage(t, {
    async set() { assert.fail('unexpected fallback') },
    async durableWrite(path, value) {
      writes++
      assert.equal(path, 'clones/active.json')
      assert.equal(value.id, 'sample')
      throw refused
    },
  })
  await assert.rejects(setActiveClone('sample'), refused)
  assert.equal(writes, 1)
})

test('a queued recording keeps its identity and active selection still supports older stores', async t => {
  const storage = {
    async set() { assert.fail('use the durable queue') },
    async durableWrite(path, value) {
      assert.equal(path, 'clones/' + value.id + '.json')
      assert.ok(value.pcm16Base64.length)
      return { durability: 'queued' }
    },
  }
  installStorage(t, storage)
  const saved = await saveClone(recording)
  assert.equal(saved.language, 'English')
  assert.ok(saved.id)
  delete storage.durableWrite
  let selected
  storage.set = async (path, value) => { selected = [path, value.id] }
  await setActiveClone(saved.id)
  assert.deepEqual(selected, ['clones/active.json', saved.id])
})

test('removes long initial silence without shortening a valid recording below the minimum', async t => {
  let saved
  installStorage(t, {
    async durableWrite(path, value) { saved = value; return { synced: true } },
  })
  const samples = Float32Array.from({ length: 24000 * 4 }, (_, i) =>
    i < 24000 ? 0 : (i % 2 ? 0.1 : -0.1))
  await saveClone({ language: 'English', sampleRate: 24000, samples })
  const bytes = Buffer.from(saved.pcm16Base64, 'base64')
  assert.ok(bytes.length < samples.length * 2)
  assert.ok(bytes.length >= 24000 * 3 * 2)
})

test('saveClone trims non-zero room-tone lead-in, preserves min duration, and rejects leading NaN', async () => {
  const stored = new Map()
  globalThis.mobius = {
    storage: {
      async get(path) { return stored.get(path) ?? null },
      async set(path, value) { stored.set(path, value) },
      async list() { return [] },
      async remove(path) { stored.delete(path) },
    },
  }
  // 2s quiet room tone (-45 dB ~= 0.0056) followed by 4s speech (0.4)
  const roomAndSpeech = new Float32Array(24000 * 6)
  for (let i = 0; i < 24000 * 2; i++) roomAndSpeech[i] = 0.005 * Math.sin(i * 0.05)
  for (let i = 24000 * 2; i < roomAndSpeech.length; i++) roomAndSpeech[i] = 0.4 * Math.sin(i * 0.1)
  const saved = await saveClone({ name: 'Room', language: 'English', sampleRate: 24000, samples: roomAndSpeech })
  const loaded = await loadCloneSamples(saved.id)
  assert.ok(loaded.length < roomAndSpeech.length - 24000, 'room-tone lead-in should be trimmed')
  assert.ok(loaded.length >= 24000 * 4, 'speech body should be preserved')

  // 2s silence + 2s speech (4s total): trimming 2s would drop below 3s min, so keep untrimmed
  const shortAfterTrim = new Float32Array(24000 * 4)
  for (let i = 24000 * 2; i < shortAfterTrim.length; i++) shortAfterTrim[i] = 0.4 * Math.sin(i * 0.1)
  const savedShort = await saveClone({ name: 'Short', language: 'English', sampleRate: 24000, samples: shortAfterTrim })
  const loadedShort = await loadCloneSamples(savedShort.id)
  assert.equal(loadedShort.length, shortAfterTrim.length, 'must not trim below minimum clone duration')

  // Leading NaN followed by silence + speech must be rejected before trimming
  const withNan = Float32Array.from(roomAndSpeech)
  withNan[0] = Number.NaN
  await assert.rejects(() => saveClone({ name: 'Bad', language: 'English', sampleRate: 24000, samples: withNan }))
})
