import assert from 'node:assert/strict'
import test from 'node:test'
import { listClones } from '../clones.js'

function installStorage(t, storage) {
  const previous = globalThis.mobius
  globalThis.mobius = { storage }
  t.after(() => {
    if (previous === undefined) delete globalThis.mobius
    else globalThis.mobius = previous
  })
}

function cloneRecord(path) {
  const id = path.slice('clones/'.length, -'.json'.length)
  return { id, language: 'English', createdAt: Number(id), pcm16Base64: 'unused' }
}

const clonePaths = (count) => Array.from({ length: count }, (_, i) => `clones/${i}.json`)
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

// Storage whose reads stay open until the test releases them by path. Like the
// Möbius runtime, get() applies queued deletes when it returns a value and
// getWithVersion() reports the server's copy regardless.
function heldStorage(paths) {
  const held = new Map()
  const deleted = new Set()
  const read = (path) => new Promise(resolve => held.set(path, resolve))
  return {
    held,
    deleted,
    async release(...released) {
      for (const path of released) {
        held.get(path)()
        held.delete(path)
      }
      await settle()
    },
    storage: {
      async list() { return ['clones/active.json', ...paths] },
      async pendingCount() { return deleted.size },
      async get(path) {
        await read(path)
        return deleted.has(path) ? null : cloneRecord(path)
      },
      async getWithVersion(path) {
        await read(path)
        return { value: cloneRecord(path), version: '"v1"' }
      },
    },
  }
}

test('large libraries read at most four recordings at once and return only metadata', async t => {
  let active = 0
  let peak = 0
  const files = clonePaths(25).map(path => ({ path }))
  const reads = []
  installStorage(t, {
    async list() { return ['clones/active.json', ...files, 'clones/missing.json'] },
    async get(path) {
      reads.push(path)
      active++
      peak = Math.max(peak, active)
      await Promise.resolve()
      active--
      if (path === 'clones/missing.json') throw new Error('gone')
      return cloneRecord(path)
    },
  })

  const items = await listClones()
  assert.equal(peak, 4)
  assert.equal(reads.length, 26)
  assert.ok(!reads.includes('clones/active.json'))
  assert.deepEqual(items.map(item => item.id), files.map((_, i) => String(i)).reverse())
  assert.ok(items.every(item => !('pcm16Base64' in item)))
})

test('one slow recording does not hold back the other saved voices', async t => {
  const paths = clonePaths(9)
  const { storage, held, release } = heldStorage(paths)
  installStorage(t, storage)
  const shown = []

  const listing = listClones(clone => shown.push(clone.id))
  await settle()
  for (const path of paths.slice(1)) await release(path)
  assert.deepEqual([...held.keys()], ['clones/0.json'])
  assert.deepEqual(shown, ['1', '2', '3', '4', '5', '6', '7', '8'])

  await release('clones/0.json')
  assert.equal((await listing).length, 9)
})

test('a recording deleted while the list is loading is not listed again', async t => {
  const paths = clonePaths(6)
  const { storage, deleted, release } = heldStorage(paths)
  installStorage(t, storage)
  const shown = []

  const listing = listClones(clone => shown.push(clone.id))
  await settle()
  deleted.add('clones/5.json')
  await release(...paths.slice(0, 4))
  await release(...paths.slice(4))

  assert.deepEqual((await listing).map(item => item.id), ['4', '3', '2', '1', '0'])
  assert.ok(!shown.includes('5'))
})
