import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Match, values } from '../src/arena/match.ts'
import { parseCommand, confirmFirst, intents } from '../src/voice/commands.ts'

test('Every advertised command maps to a specific intent', () => {
  for (const intent of intents) {
    const phrase =
      {
        'AI Analytics': 'Show analytics',
        '3D Playground': 'Enter playground',
        'Gesture Lab': 'Open gesture lab',
        'Game Arena': 'Open game arena',
      }[intent] ?? intent
    assert.equal(parseCommand('Please, ' + phrase + '.'), intent)
  }
  for (const text of [
    'Do not delete selected object',
    'clear',
    'Clear all objects and spawn cube',
    'Can you reset scene for me?',
    '',
  ])
    assert.equal(parseCommand(text), null)
  for (const text of [
    'Remove object',
    'Clear scene',
    'Reset scene',
    'Restart game',
    'Exit game',
  ])
    assert.equal(confirmFirst(parseCommand(text), '3D Playground'), true)
  assert.equal(confirmFirst(parseCommand('Show analytics'), 'Game Arena'), true)
})
function match(t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const game = new Match()
  const advance = (ms) => {
    now += ms
    game.tick()
  }
  game.ready = true
  game.sound = false
  game.start()
  assert.equal(game.snapshot().phase, 'COUNTDOWN')
  assert.equal(game.fire(0, 0), false)
  advance(3000)
  assert.equal(game.snapshot().phase, 'PLAYING')
  return { game, advance }
}
test('A collision scores once and a missed projectile breaks the combo', (t) => {
  const { game, advance } = match(t)
  let score = 0
  for (let i = 1; i <= 6; i++) {
    const target = game.snapshot().targets[0]
    assert.equal(game.fire(0, 0), true)
    assert.equal(game.fire(0, 0), false)
    const shot = game.snapshot().balls[0]
    game.hit(target.id, shot.id)
    game.hit(target.id, shot.id)
    score += values[target.kind] * Math.min(i, 5)
    assert.equal(game.snapshot().score, score)
    advance(1200)
  }
  assert.equal(game.snapshot().combo, 6)
  game.fire(0, 0)
  advance(500)
  assert.equal(game.snapshot().combo, 0)
  assert.equal(game.snapshot().misses, 1)
  assert.equal(game.snapshot().best, 6)
})
test('Pause, restart and zero-shot completion count exactly one complete round', (t) => {
  const { game, advance } = match(t)
  const results = []
  game.onComplete = (r) => results.push(r)
  game.fire(0, 0)
  game.pause()
  const frozen = game.snapshot()
  advance(61000)
  assert.equal(game.snapshot(), frozen)
  game.resume()
  advance(1200)
  assert.equal(game.snapshot().time, 59)
  game.start()
  assert.equal(game.snapshot().shots, 0)
  advance(3000)
  advance(60000)
  advance(60000)
  assert.equal(game.snapshot().phase, 'GAME_OVER')
  assert.equal(results.length, 1)
  assert.equal(results[0].accuracy, 0)
  assert.equal(game.snapshot().targets.length, 0)
})
test('Analytics stores structured events, bounds history and resets only its own key', async (t) => {
  const storage = new Map([['nr.voice', 'off']])
  const stub = {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    value: stub,
    configurable: true,
  })
  t.after(() => {
    if (descriptor)
      Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  })
  const { metrics } = await import('../src/analytics/metrics.ts')
  for (let i = 0; i < 190; i++)
    metrics.prediction({ label: 'pinch', confidence: 0.6, latency: 1 })
  for (let i = 0; i < 62; i++) metrics.command('Spawn cube', true)
  const saved = JSON.parse(storage.get('nr.metrics.v1'))
  assert.equal(saved.sessions[0].classes.pinch, 190)
  assert.equal(saved.sessions[0].uncertain, 190)
  assert.equal(saved.timeline.length, 180)
  assert.equal(saved.commands.length, 60)
  assert.deepEqual(Object.keys(saved.commands[0]).sort(), [
    'at',
    'intent',
    'ok',
  ])
  metrics.reset()
  assert.equal(storage.size, 1)
  assert.equal(storage.get('nr.voice'), 'off')
})
test('Workspace names and existing spoken aliases use the same actions', () => {
  for (const [current, original] of [
    ['Gesture Studio', 'Gesture Lab'],
    ['Neural Strike', 'Game Arena'],
  ]) {
    assert.equal(parseCommand('Open ' + current), original)
    assert.equal(parseCommand('Enter the ' + original), original)
    assert.equal(parseCommand('Never open ' + current), null)
    const intent = parseCommand('Go to ' + current)
    const other = original === 'Gesture Lab' ? 'Game Arena' : 'Gesture Lab'
    assert.equal(confirmFirst(intent, other), true)
    assert.equal(confirmFirst(intent, original), false)
  }
})
