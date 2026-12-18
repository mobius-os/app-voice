import test from 'node:test'
import assert from 'node:assert/strict'
import { PREVIEW_INTERRUPTED, previewFailureMessage, synthesizeLocally } from '../local-speech.js'

const tick = () => new Promise(resolve => setImmediate(resolve))
// How the capability runtime rejects a read the shell aborted.
const hostAbort = message => Object.assign(new Error(message), { name: 'AbortError', code: 'aborted' })

function fixture(t, post) {
  const events = {}
  const log = { workers: 0, terminated: 0, cancelled: 0 }
  let finish
  let fail
  const abort = (message = 'Stopped') => fail(hostAbort(message))
  const stream = {
    result: new Promise((resolve, reject) => { finish = resolve; fail = reject }),
    on(name, fn) { events[name] = fn },
    cancel() { log.cancelled++; abort() },
  }
  const standIns = {
    location: { href: 'https://example.test/' },
    fetch: async () => ({ ok: true, text: async () => '' }),
    Worker: class {
      constructor() { log.workers++; events.message = data => this.onmessage({ data }) }
      postMessage(data) {
        if (post) post(data)
        else throw new Error('transfer failed')
      }
      terminate() { log.terminated++ }
    },
  }
  for (const [key, value] of Object.entries(standIns)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
  }
  function start(open = () => stream) {
    const handle = synthesizeLocally({ capabilities: () => ({ open }), modelId: 'fixture', text: 'test' })
    t.after(() => handle.cancel())
    return handle
  }
  return { start, log, events, abort, finish }
}

test('failed transfers reject promptly and release worker and stream', async t => {
  const { start, events, log } = fixture(t)
  const handle = start()
  const outcome = handle.result.catch(error => error.message)
  events.manifest({ assetBytes: 123 })
  assert.equal(await Promise.race([outcome, tick()]), 'transfer failed')
  assert.deepEqual(log, { workers: 1, terminated: 1, cancelled: 1 })
})

test('a host-aborted stream rejects promptly with the host reason intact', async t => {
  const { start, abort, log } = fixture(t)
  const handle = start()
  const outcome = handle.result.catch(({ name, code, message }) => ({ name, code, message }))
  await tick()
  abort('The app capability contract changed.')
  assert.deepEqual(await Promise.race([outcome, tick()]), {
    name: 'AbortError', code: 'aborted', message: 'The app capability contract changed.',
  })
  assert.equal(log.terminated, 1)
})

test('explicit cancellation still settles once and stops startup', async t => {
  const { start, log } = fixture(t)
  const handle = start()
  handle.cancel()
  assert.deepEqual(await handle.result, { ok: false, cancelled: true })
  await tick()
  assert.deepEqual(log, { workers: 0, terminated: 0, cancelled: 1 })
})

test('a synchronous stream setup failure leaves no timer or worker behind', async t => {
  const { start, log } = fixture(t)
  const timer = t.mock.method(globalThis, 'setTimeout', () => 1)
  assert.throws(() => start(() => { throw new Error('unavailable') }), /unavailable/)
  await tick()
  assert.equal(log.workers, 0)
  assert.equal(timer.mock.callCount(), 0)
})

test('normal worker completion still succeeds when teardown cancels the stream', async t => {
  const messages = []
  const { start, log, events, finish } = fixture(t, message => messages.push(message.type))
  const handle = start()
  events.manifest({ assetBytes: 123 })
  finish()
  await tick()
  assert.deepEqual(messages, ['load-start', 'load-finish'])
  events.message({ type: 'load-complete' })
  await tick()
  assert.deepEqual(messages, ['load-start', 'load-finish', 'generate'])
  events.message({ type: 'generate-complete' })
  assert.deepEqual(await handle.result, { ok: true })
  assert.deepEqual(log, { workers: 1, terminated: 1, cancelled: 1 })
})

test('a host abort of the preview on screen tells the listener it was interrupted', () => {
  const abort = hostAbort('The app capability contract changed.')
  assert.equal(previewFailureMessage(abort, { current: true, visible: true }), PREVIEW_INTERRUPTED)
})

test('a preview ended by leaving the screen or by being replaced stays quiet', () => {
  const abort = hostAbort('Speech-model operation stopped.')
  assert.equal(previewFailureMessage(abort, { current: true, visible: false }), '')
  assert.equal(previewFailureMessage(abort, { current: false, visible: true }), '')
})

test('other synthesis failures keep their own message', () => {
  assert.equal(previewFailureMessage(new Error('transfer failed'), { current: false, visible: false }), 'transfer failed')
  assert.equal(previewFailureMessage(undefined, { current: true, visible: true }), 'The voice preview stopped.')
})
