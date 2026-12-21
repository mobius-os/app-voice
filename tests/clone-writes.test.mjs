import test from 'node:test'
import assert from 'node:assert/strict'
import { saveClone, setActiveClone } from '../clones.js'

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
