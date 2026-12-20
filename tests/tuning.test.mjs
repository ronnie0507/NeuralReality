import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adapt, fit, inputs, smooth, readProfile } from '../src/arena/tuning.ts'

test('aim ignores small tremors but follows fast motion without overshooting', () => {
  const center = { x: 0, y: 0 }
  assert.equal(smooth(center, { x: 0.003, y: 0.002 }, 1 / 60, 0.006), center)
  const fast = smooth(center, { x: 0.8, y: -0.6 }, 1 / 60, 0.006)
  assert.ok(fast.x > 0.45 && fast.x < 0.8 && fast.y < 0 && fast.y > -0.6)
  assert.equal(smooth(center, center, 0, 0.006), center)
})

test('shot tuning preserves masked classes and learns opposite release and pinch corrections', () => {
  const scores = [0.44, 0.04, 0.44, 0.04, 0, 0, 0.04]
  const hold = (gap) => [
    {
      scores,
      input: inputs(Array(32).fill(1), gap),
      x: 0.5,
      y: 0.5,
      t: 0,
      gap,
    },
  ]
  const open = hold(1.3),
    pinch = hold(0.1)
  const { weights, radius } = fit('test', [open, pinch])
  assert.equal(radius, 0.004)
  for (const [sample, index] of [
    [open, 0],
    [pinch, 2],
  ]) {
    const p = adapt(scores, sample[0].input, weights)
    assert.ok(p[index] > 0.75)
    assert.ok(Math.abs(p.reduce((a, b) => a + b) - 1) < 1e-6)
    assert.equal(p[4] + p[5], 0)
  }
})

test('profiles are ignored for stale versions and malformed data', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  let data = '{'
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => data },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  assert.equal(readProfile('test'), null)
  data = JSON.stringify({
    run: 'test',
    weights: Array(34).fill(0.1),
    radius: 0.008,
  })
  assert.equal(readProfile('old'), null)
  assert.equal(readProfile('test').radius, 0.008)
})
