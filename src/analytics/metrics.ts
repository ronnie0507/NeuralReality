import type { GameResult } from '../arena/match'
import type { Decision } from '../gesture/recognition'
import type { Intent } from '../voice/commands'

const key = 'nr.metrics.v1'
const measurement = () => ({ n: 0, total: 0, max: 0, value: 0, at: 0 })
const fresh = () => ({
  started: Date.now(),
  updated: Date.now(),
  predictions: 0,
  confidence: 0,
  uncertain: 0,
  classes: {} as Record<string, number>,
  voice: 0,
  successful: 0,
  unknown: 0,
  commands: {} as Record<string, number>,
  games: 0,
  readings: {
    fps: measurement(),
    physics: measurement(),
    tracking: measurement(),
    inference: measurement(),
  },
})
type Session = ReturnType<typeof fresh>
type VoiceEvent = { at: number; intent: Intent | null; ok: boolean }
type PredictionEvent = Decision & { at: number; session: number }
type Archive = {
  sessions: Session[]
  games: GameResult[]
  commands: VoiceEvent[]
  timeline: PredictionEvent[]
}
const empty = (): Archive => ({
  sessions: [],
  games: [],
  commands: [],
  timeline: [],
})
class MetricsStore {
  session = fresh()
  history = empty()
  storageError = false
  dirty = false
  physicsObjects = 0
  physicsAt = 0
  constructor() {
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const saved = JSON.parse(raw)
        if (!Object.keys(this.history).every((k) => Array.isArray(saved[k])))
          throw Error()
        this.history = saved
      }
    } catch {
      this.storageError = true
    }
  }
  attach() {
    const flush = () => this.save()
    window.addEventListener('pagehide', flush)
    const id = window.setInterval(flush, 5000)
    return () => {
      window.removeEventListener('pagehide', flush)
      clearInterval(id)
      flush()
    }
  }
  save() {
    if (!this.dirty) return
    this.session.updated = Date.now()
    try {
      const sessions = [this.session, ...this.history.sessions].slice(0, 30)
      localStorage.setItem(key, JSON.stringify({ ...this.history, sessions }))
      this.dirty = false
      this.storageError = false
    } catch {
      this.storageError = true
    }
  }
  reset() {
    this.session = fresh()
    this.history = empty()
    this.dirty = false
    this.physicsAt = 0
    try {
      localStorage.removeItem(key)
      this.storageError = false
    } catch {
      this.storageError = true
    }
  }
  measure(name: keyof Session['readings'], value: number) {
    if (!Number.isFinite(value) || value < 0) return
    const r = this.session.readings[name]
    r.value = value
    r.total += value
    r.max = Math.max(r.max, value)
    r.n++
    r.at = Date.now()
    this.dirty = true
  }
  physics(ms: number, objects: number) {
    this.measure('physics', ms)
    this.physicsAt = Date.now()
    this.physicsObjects = objects
  }
  prediction(p: Decision) {
    const s = this.session
    s.predictions++
    s.confidence += p.confidence
    if (p.confidence < 0.75) s.uncertain++
    s.classes[p.label] = (s.classes[p.label] ?? 0) + 1
    this.measure('inference', p.latency)
    this.history.timeline.unshift({ ...p, at: Date.now(), session: s.started })
    if (this.history.timeline.length > 180) this.history.timeline.pop()
  }
  command(intent: Intent | null, ok: boolean) {
    const s = this.session
    if (intent) {
      s.voice++
      if (ok) s.successful++
      s.commands[intent] = (s.commands[intent] ?? 0) + 1
    } else s.unknown++
    this.history.commands.unshift({ at: Date.now(), intent, ok })
    if (this.history.commands.length > 60) this.history.commands.pop()
    this.dirty = true
    this.save()
  }
  complete(result: GameResult) {
    this.session.games++
    this.history.games.unshift(result)
    if (this.history.games.length > 100) this.history.games.pop()
    this.dirty = true
    this.save()
  }
}
export const metrics = new MetricsStore()
