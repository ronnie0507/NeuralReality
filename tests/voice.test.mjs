import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { intents, parseCommand, spokenCommand } from '../src/voice/commands.ts'

test('every spoken example resolves to one allowed command', () => {
  for (const intent of intents) {
    const phrase = spokenCommand(intent)
    assert.equal(parseCommand(phrase), intent)
    assert.equal(parseCommand('do not ' + phrase), null)
    assert.equal(parseCommand(phrase + ' [unk]'), null)
  }
  assert.equal(parseCommand('open a i analytics'), 'AI Analytics')
  assert.equal(parseCommand('create a ring'), 'Spawn torus')
})

test('the microphone worklet sends contiguous mono blocks without echo', async () => {
  let Capture
  const chunks = []
  const script = await readFile(
    new URL('../public/voice-capture.js', import.meta.url),
    'utf8',
  )
  runInNewContext(script, {
    AudioWorkletProcessor: class {
      port = { postMessage: (buf) => chunks.push(buf) }
    },
    registerProcessor: (name, ctor) => {
      assert.equal(name, 'voice-capture')
      Capture = ctor
    },
  })
  const node = new Capture()
  const silence = new Float32Array(128)
  assert.equal(node.process([[]], [[silence]]), true)
  for (let i = 0; i < 25; i++) {
    const input = Float32Array.from({ length: 128 }, (_, j) => i * 128 + j)
    node.process([[input]], [[silence]])
  }
  assert.equal(chunks.length, 2)
  assert.equal(chunks[0].length, 1600)
  assert.deepEqual(
    chunks.flatMap((c) => Array.from(c)),
    Array.from({ length: 3200 }, (_, i) => i),
  )
  assert.ok(silence.every((v) => v === 0))
})
