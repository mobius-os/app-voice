import assert from 'node:assert/strict'
import test from 'node:test'
import { listClones } from './clones.js'

function useStorage(t, storage) {
  const previous = globalThis.mobius
  t.after(() => {
    if (previous === undefined) delete globalThis.mobius
    else globalThis.mobius = previous
  })
  globalThis.mobius = { storage }
}

function cloneRecord(path) {
  const id = path.slice('clones/'.length, -'.json'.length)
  return { id, language: 'English', createdAt: Number(id), pcm16Base64: 'unused' }
}

// A model of the Möbius storage runtime with every recording already cached:
// get() answers from the cache and downloads the full record in the background,
// getWithVersion() waits for that download, and each download stays open until
// the test releases it.
function warmCacheStorage(paths, { pending = [], failing = [] } = {}) {
  const held = []
  const state = { downloads: 0, open: 0, peak: 0, versionedReads: 0 }
  const download = (path) => {
    state.downloads++
    state.open++
    state.peak = Math.max(state.peak, state.open)
    return new Promise((resolve, reject) => {
      held.push(() => {
        state.open--
        if (failing.includes(path)) reject(new Error('HTTP 503'))
        else resolve(cloneRecord(path))
      })
    })
  }
  const pendingRecords = new Map(pending.map(path => [path, cloneRecord(path)]))
  const storage = {
    async list() { return ['clones/active.json', ...paths, ...pendingRecords.keys()] },
    async pendingCount() { return pendingRecords.size },
    async get(path) {
      if (pendingRecords.has(path)) return pendingRecords.get(path)
      download(path).catch(() => {})
      return cloneRecord(path)
    },
    async getWithVersion(path) {
      state.versionedReads++
      return { value: await download(path), version: '"v1"' }
    },
  }
  const releaseUntil = async (done) => {
    let finished = false
    done.then(() => { finished = true }, () => { finished = true })
    while (!finished || held.length) {
      await new Promise(resolve => setTimeout(resolve, 0))
      held.splice(0).forEach(release => release())
    }
    return done
  }
  return { storage, state, releaseUntil }
}

test('listing a warm cache downloads at most four recordings at once', async t => {
  const paths = Array.from({ length: 25 }, (_, i) => `clones/${i}.json`)
  const { storage, state, releaseUntil } = warmCacheStorage(paths)
  useStorage(t, storage)

  const items = await releaseUntil(listClones())
  assert.equal(state.downloads, 25)
  assert.ok(state.peak <= 4, `downloaded ${state.peak} recordings at once`)
  assert.deepEqual(items.map(item => item.id), paths.map((_, i) => String(i)).reverse())
  assert.ok(items.every(item => !('pcm16Base64' in item)))
})

test('a queued clone stays listed while a local write waits to sync', async t => {
  const { storage, state, releaseUntil } = warmCacheStorage(
    ['clones/1.json', 'clones/2.json'],
    { pending: ['clones/3.json'] },
  )
  useStorage(t, storage)

  const items = await releaseUntil(listClones())
  assert.equal(state.versionedReads, 0)
  assert.deepEqual(items.map(item => item.id), ['3', '2', '1'])
})

test('a failed download keeps the cached clone listed', async t => {
  const { storage, releaseUntil } = warmCacheStorage(
    ['clones/1.json', 'clones/2.json'],
    { failing: ['clones/2.json'] },
  )
  useStorage(t, storage)

  const items = await releaseUntil(listClones())
  assert.deepEqual(items.map(item => item.id), ['2', '1'])
})

test('without versioned reads, recordings are still read in bounded batches', async t => {
  let active = 0
  let peak = 0
  const files = Array.from({ length: 25 }, (_, i) => ({ path: `clones/${i}.json` }))
  const reads = []
  useStorage(t, {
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
  assert.ok(peak <= 4, `read ${peak} recordings at once`)
  assert.ok(!reads.includes('clones/active.json'))
  assert.deepEqual(items.map(item => item.id), files.map((_, i) => String(i)).reverse())
  assert.ok(items.every(item => !('pcm16Base64' in item)))
})
