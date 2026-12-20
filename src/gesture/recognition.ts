import type { HandTracking, Hand } from '../handTracking'
import { metrics } from '../analytics/metrics'
import type { openModel } from './runtime'
import { labels, Window30 } from './features'
import schema from './schema.json'

export type Report = {
  bestEpoch: number
  parameters?: number
  run: string
  schema: typeof schema
  pilot: boolean
  sizes: { train: number; validation: number; test: number }
  history: Record<string, number>[]
  test: {
    accuracy: number
    confusion: number[][]
    mostConfused: string[]
    perClass: Record<
      string,
      { precision: number; recall: number; f1: number; support: number }
    >
  }
}
export type Decision = { label: string; confidence: number; latency: number }
type Snapshot = {
  status: string
  report: Report | null
  prediction: Decision | null
  history: Decision[]
  frames: number
  manual: boolean
  stable: string | null
}
type Action = (label: string | null, hand?: Hand) => void
export class Gate {
  candidate = ''
  streak = 0
  latched = ''
  last = -Infinity
  reset() {
    this.candidate = this.latched = ''
    this.streak = 0
  }
  check(label: string, confidence: number, now: number) {
    if (confidence < 0.75) {
      this.candidate = ''
      this.streak = 0
      return false
    }
    this.streak = this.candidate === label ? this.streak + 1 : 1
    this.candidate = label
    if (this.streak < 3 || label === this.latched) return false
    if (label !== 'neutral' && label !== 'open_palm' && now - this.last < 850)
      return false
    this.latched = label
    if (label !== 'neutral') this.last = now
    return true
  }
}

export class Recognition {
  private state: Snapshot = {
    status: 'Loading',
    report: null,
    prediction: null,
    history: [],
    frames: 0,
    manual: true,
    stable: null,
  }
  private listeners = new Set<() => void>()
  action: Action = () => {}
  snapshot = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private update(p: Partial<Snapshot>) {
    this.state = { ...this.state, ...p }
    this.listeners.forEach((fn) => fn())
  }
  private gate = new Gate()
  setManual = (manual: boolean) => {
    this.action(null)
    this.gate.reset()
    this.update({ manual, stable: null })
  }
  connect(tracker: HandTracking) {
    const controller = new AbortController()
    const { signal } = controller
    const window30 = new Window30()
    let session: Awaited<ReturnType<typeof openModel>> | undefined
    let generation = 0,
      busy = false,
      last = -Infinity,
      timeout = 0
    const reset = (keepFirst = false) => {
      window.clearTimeout(timeout)
      generation++
      this.gate.reset()
      if (!keepFirst) window30.clear()
      this.action(null)
      if (this.state.frames || this.state.prediction)
        this.update({ frames: 0, prediction: null, stable: null })
    }
    const load = async () => {
      try {
        const result = await fetch('/gesture-model/manifest.json', {
          cache: 'no-store',
          signal,
        })
        if (
          result.status === 404 ||
          result.headers.get('content-type')?.includes('text/html')
        ) {
          if (!signal.aborted) this.update({ status: 'Model not loaded' })
          return
        }
        if (!result.ok) throw Error('Manifest unavailable')
        const report: Report = await result.json()
        if (
          JSON.stringify(report.schema) !== JSON.stringify(schema) ||
          !/^\d+T\d+Z$/.test(report.run)
        )
          throw Error('Incompatible model')
        const { openModel } = await import('./runtime')
        const response = await fetch('/gesture-model/' + report.run + '.onnx', {
          signal,
        })
        if (!response.ok) throw Error('Model unavailable')
        session = await openModel(await response.arrayBuffer())
        if (signal.aborted) {
          void session.release()
          return
        }
        this.update({
          report,
          status: report.pilot ? 'Pilot model' : 'Model ready',
        })
      } catch {
        if (!signal.aborted) this.update({ status: 'Model load failed' })
      }
    }
    void load()
    const off = tracker.onFrame(async (frame) => {
      if (!session) return
      const count = window30.push(frame)
      if (!count) {
        reset()
        return
      }
      if (count === 1) reset(true)
      clearTimeout(timeout)
      timeout = window.setTimeout(reset, schema.maxGapMs)
      if (count !== this.state.frames) this.update({ frames: count })
      const now = performance.now()
      if (count < 30 || busy || now - last < 100) return
      last = now
      const token = generation
      busy = true
      try {
        const { scores, latency } = await session.predict(window30.matrix())
        if (token !== generation || signal.aborted) return
        const confidence = Math.max(...scores)
        const label = labels[scores.indexOf(confidence)]
        const prediction = {
          label,
          confidence,
          latency,
        }
        const trigger = this.gate.check(label, confidence, now)
        metrics.prediction(prediction)
        this.update({
          prediction,
          history: [prediction, ...this.state.history].slice(0, 6),
          stable: this.gate.streak >= 3 ? this.gate.candidate : null,
        })
        if (trigger && !this.state.manual && label !== 'neutral')
          this.action(label, frame.hands[0])
      } catch {
        if (!signal.aborted) {
          reset()
          void session?.release()
          session = undefined
          this.update({ status: 'Inference failed', manual: true })
        }
      } finally {
        busy = false
      }
    })
    const status = tracker.subscribe(() => {
      if (!tracker.latest) reset()
    })
    const hide = () => {
      if (document.hidden) reset()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      controller.abort()
      off()
      status()
      reset()
      document.removeEventListener('visibilitychange', hide)
      void session?.release()
    }
  }
}
