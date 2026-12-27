import assert from 'node:assert/strict'
import test from 'node:test'
import { cloneRecordingIsNoisy } from '../clones.js'

const CLONE_SAMPLE_RATE = 24_000

// Two seconds of speech-like bursts over a steady room, with silence before the mic opens.
function recording({ voice, room, pause = 0.5 }) {
  const samples = new Float32Array(CLONE_SAMPLE_RATE * 2.5)
  for (let i = CLONE_SAMPLE_RATE / 2; i < samples.length; i += 1) {
    const speaking = i % CLONE_SAMPLE_RATE < CLONE_SAMPLE_RATE * (1 - pause)
    samples[i] = (speaking ? voice * Math.sin(i / 9) : 0) + room * Math.sin(i / 3)
  }
  return samples
}

test('a voice well above a quiet room is not flagged', () => {
  assert.equal(cloneRecordingIsNoisy(recording({ voice: 0.3, room: 0.001 })), false)
})

test('steady reading with few pauses in a quiet room is not flagged', () => {
  assert.equal(cloneRecordingIsNoisy(recording({ voice: 0.3, room: 0.001, pause: 0.08 })), false)
})

test('a room close to the voice is flagged', () => {
  assert.equal(cloneRecordingIsNoisy(recording({ voice: 0.3, room: 0.05 })), true)
})

test('a recording with no sound at all has no noise to warn about', () => {
  assert.equal(cloneRecordingIsNoisy(new Float32Array(CLONE_SAMPLE_RATE)), false)
})
