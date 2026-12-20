export const levels = {
  Easy: { speed: 0.6, size: 1.22, period: 1.55, life: 9, limit: 5 },
  Normal: { speed: 1, size: 1, period: 1.12, life: 7, limit: 6 },
  Hard: { speed: 1.55, size: 0.8, period: 0.76, life: 5, limit: 8 },
}
export const values = { normal: 100, fast: 200, bonus: 300 }
export const colors = { normal: '#3fe7ff', fast: '#bd86ff', bonus: '#ffc45a' }
export type Difficulty = keyof typeof levels
export type Kind = keyof typeof values
type Phase = 'READY' | 'COUNTDOWN' | 'PLAYING' | 'PAUSED' | 'GAME_OVER'
export type Target = {
  id: number
  kind: Kind
  slot: number
  born: number
  until: number
}
export type Shot = { id: number; x: number; y: number; born: number }
type Burst = Shot & { kind: Kind; points: number; combo: number }
export type GameResult = {
  at: number
  difficulty: Difficulty
  score: number
  hits: number
  shots: number
  misses: number
  expired: number
  best: number
  duration: number
  accuracy: number
}
const initial = (difficulty: Difficulty) => ({
  phase: 'READY' as Phase,
  difficulty,
  time: 60,
  countdown: 3,
  score: 0,
  combo: 0,
  best: 0,
  shots: 0,
  hits: 0,
  misses: 0,
  expired: 0,
  targets: [] as Target[],
  balls: [] as (Shot & { slot: number })[],
  bursts: [] as Burst[],
  result: null as GameResult | null,
})
export function position(t: Target, elapsed: number, difficulty: Difficulty) {
  const speed = levels[difficulty].speed * (t.kind === 'fast' ? 2.1 : 1)
  const angle = (elapsed - t.born) * speed + t.id * 2.4
  return {
    x: ((t.slot % 4) - 1.5) * 0.445 + 0.076 * Math.sin(angle),
    y: (1 - Math.floor(t.slot / 4)) * 0.535 + 0.096 * Math.cos(angle * 1.3),
  }
}
export class Match {
  private data = initial('Normal')
  snapshot = () => this.data
  private listeners = new Set<() => void>()
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private patch(next: Partial<typeof this.data>) {
    this.data = { ...this.data, ...next }
    this.listeners.forEach((fn) => fn())
  }
  elapsed = 0
  private serial = 0
  private wave = 0
  private nextSpawn = 0
  private lastShot = -1
  private lastTime = 0
  private countTime = 0
  private ctx?: AudioContext
  sound = true
  ready = false
  armed = false
  onComplete?: (result: GameResult) => void
  choose(difficulty: Difficulty) {
    if (this.data.phase === 'READY') this.patch({ difficulty })
  }
  enableAudio() {
    if (!this.sound || !window.AudioContext) return
    this.ctx ??= new AudioContext()
    void this.ctx.resume().catch(() => {})
  }
  dispose() {
    void this.ctx?.close()
    this.ctx = undefined
  }
  private tone(frequency: number, end: number, length = 0.1) {
    const ctx = this.ctx
    if (!this.sound || ctx?.state !== 'running') return
    const osc = ctx.createOscillator(),
      gain = ctx.createGain(),
      now = ctx.currentTime
    osc.frequency.setValueAtTime(frequency, now)
    osc.frequency.exponentialRampToValueAtTime(end, now + length)
    gain.gain.setValueAtTime(0.045, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + length)
  }
  start() {
    if (!this.ready) return 'Loading arena'
    this.enableAudio()
    this.elapsed = this.countTime = this.wave = 0
    this.lastShot = -1
    this.armed = false
    this.lastTime = performance.now()
    this.patch({ ...initial(this.data.difficulty), phase: 'COUNTDOWN' })
    this.tone(440, 400)
    return 'Countdown started'
  }
  pause() {
    if (this.data.phase !== 'PLAYING') return 'Game is not running'
    this.armed = false
    this.patch({ phase: 'PAUSED' })
    return 'Game paused'
  }
  resume() {
    if (this.data.phase !== 'PAUSED') return 'Game is not paused'
    this.lastTime = performance.now()
    this.patch({ phase: 'PLAYING' })
    return 'Game resumed'
  }
  fire(x: number, y: number) {
    const s = this.data
    if (s.phase !== 'PLAYING' || this.elapsed - this.lastShot < 0.23)
      return false
    this.lastShot = this.elapsed
    // Shots live for 430 ms with a 230 ms cooldown. Two bodies suffice.
    const slot = s.balls.some((b) => b.slot === 0) ? 1 : 0
    const ball = { id: ++this.serial, x, y, born: this.elapsed, slot }
    this.patch({ balls: [...s.balls, ball], shots: s.shots + 1 })
    this.tone(330, 74)
    return true
  }
  private spawn() {
    const { difficulty, targets } = this.data
    const level = levels[difficulty]
    this.nextSpawn = this.elapsed + level.period
    if (targets.length >= level.limit) return
    const slots = Array.from({ length: 12 }, (_, i) => i).filter(
      (i) => !targets.some((t) => t.slot === i),
    )
    const slot = slots[Math.floor(Math.random() * slots.length)]
    const kind: Kind =
      this.wave % 5 === 4 ? 'bonus' : this.wave % 3 === 2 ? 'fast' : 'normal'
    this.wave++
    const life = level.life * (kind === 'bonus' ? 0.55 : 1)
    this.patch({
      targets: [
        ...targets,
        {
          id: ++this.serial,
          slot,
          kind,
          born: this.elapsed,
          until: this.elapsed + life,
        },
      ],
    })
  }
  // Only Rapier's collision callback supplies these two live IDs.
  hit(targetId: number, shotId: number) {
    const s = this.data,
      t = s.targets.find((o) => o.id === targetId)
    if (s.phase !== 'PLAYING' || !t || !s.balls.some((o) => o.id === shotId))
      return
    const combo = s.combo + 1,
      points = values[t.kind] * Math.min(5, combo)
    const burst = {
      id: ++this.serial,
      kind: t.kind,
      born: this.elapsed,
      points,
      combo,
      ...position(t, this.elapsed, s.difficulty),
    }
    this.patch({
      hits: s.hits + 1,
      score: s.score + points,
      combo,
      best: Math.max(s.best, combo),
      targets: s.targets.filter((o) => o !== t),
      balls: s.balls.filter((o) => o.id !== shotId),
      bursts: [...s.bursts, burst],
    })
    this.tone(500 + combo * 30, 1150, 0.16)
  }
  tick() {
    const now = performance.now(),
      dt = (now - this.lastTime) / 1000
    this.lastTime = now
    const s = this.data
    if (s.phase === 'COUNTDOWN') {
      this.countTime += dt
      const countdown = Math.ceil(3 - this.countTime)
      if (countdown <= 0) {
        this.patch({ phase: 'PLAYING' })
        this.spawn()
        this.spawn()
        this.spawn()
        this.tone(620, 950, 0.22)
      } else if (countdown !== s.countdown) {
        this.patch({ countdown })
        this.tone(440, 400)
      }
      return
    }
    if (s.phase !== 'PLAYING') return
    this.elapsed += dt
    if (this.elapsed >= 60) {
      this.elapsed = 60
      const result = {
        at: Date.now(),
        difficulty: s.difficulty,
        score: s.score,
        hits: s.hits,
        shots: s.shots,
        misses: s.shots - s.hits,
        expired: s.expired,
        best: s.best,
        duration: 60,
        accuracy: s.shots ? (s.hits / s.shots) * 100 : 0,
      }
      this.armed = false
      this.patch({
        phase: 'GAME_OVER',
        time: 0,
        misses: result.misses,
        targets: [],
        balls: [],
        bursts: [],
        result,
      })
      this.tone(670, 180, 0.55)
      this.onComplete?.(result)
      return
    }
    const time = Math.ceil(60 - this.elapsed)
    const miss = s.balls.some((o) => this.elapsed - o.born > 0.43)
    if (
      time !== s.time ||
      miss ||
      s.targets.some((o) => o.until <= this.elapsed) ||
      s.bursts.some((o) => this.elapsed - o.born > 0.55)
    ) {
      const balls = s.balls.filter((o) => this.elapsed - o.born <= 0.43)
      const targets = s.targets.filter((o) => o.until > this.elapsed)
      this.patch({
        time,
        balls,
        targets,
        combo: miss ? 0 : s.combo,
        misses: s.misses + s.balls.length - balls.length,
        expired: s.expired + s.targets.length - targets.length,
        bursts: s.bursts.filter((o) => this.elapsed - o.born <= 0.55),
      })
      if (time !== s.time && time <= 5) this.tone(725, 680)
    }
    if (this.elapsed >= this.nextSpawn) this.spawn()
  }
}
