import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Match } from '../src/arena/match.ts'

test('rapid volleys reuse a free body without scoring stale contacts', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const game = new Match()
  game.ready = true
  game.sound = false
  game.start()
  now = 3000
  game.tick()
  const target = game.snapshot().targets[0].id
  assert.ok(game.fire(0, 0))
  const first = game.snapshot().balls[0]
  for (let i = 0; i < 45; i++) {
    now += 240
    game.tick()
    assert.ok(game.fire(0, 0))
    const balls = game.snapshot().balls
    assert.deepEqual(balls.map((b) => b.slot).sort(), [0, 1])
    if (i === 1) {
      game.hit(target, first.id)
      assert.equal(game.snapshot().hits, 0)
    }
  }
  assert.equal(game.snapshot().shots, 46)
  assert.equal(game.snapshot().misses, 44)
  assert.ok(game.snapshot().expired > 0)
})
