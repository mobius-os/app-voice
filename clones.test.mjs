import assert from 'node:assert/strict'
import test from 'node:test'
import { listClones } from './clones.js'

test('large libraries read recordings in bounded batches and return only metadata', async t => {
  const previous = globalThis.mobius
  t.after(() => {
    if (previous === undefined) delete globalThis.mobius
    else globalThis.mobius = previous
  })
  let active = 0
  let peak = 0
  const files = Array.from({ length: 25 }, (_, i) => ({ path: `clones/${i}.json` }))
  const reads = []
  globalThis.mobius = { storage: {
    async list() { return ['clones/active.json', ...files, 'clones/missing.json'] },
    async get(path) {
      reads.push(path)
      active++
      peak = Math.max(peak, active)
      await Promise.resolve()
      active--
      if (path === 'clones/missing.json') throw new Error('gone')
      const id = path.slice('clones/'.length, -'.json'.length)
      return { id, language: 'English', createdAt: Number(id), pcm16Base64: 'unused' }
    },
  } }

  const items = await listClones()
  assert.ok(peak <= 4, `read ${peak} recordings at once`)
  assert.ok(!reads.includes('clones/active.json'))
  assert.deepEqual(items.map(item => item.id), files.map((_, i) => String(i)).reverse())
  assert.ok(items.every(item => !('pcm16Base64' in item)))
})
