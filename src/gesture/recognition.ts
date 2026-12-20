import {
  adapt,
  inputs,
  aperture,
  readProfile,
  type Profile,
} from '../arena/tuning'
import type { HandTracking, Hand } from '../handTracking'
import { metrics } from '../analytics/metrics'
import type { openModel } from './runtime'
import { labels, GestureWindow } from './features'
import schema from './schema.json'

export type Report = {
  starter?: false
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
type StarterReport = Pick<Report, 'run' | 'schema' | 'pilot' | 'parameters'> & {
  starter: true
  window: 3
  trainingImages: Record<string, number>
  trainingWindows: Record<string, number>
}
export type Decision = { label: string; confidence: number; latency: number }
type Snapshot = {
  status: string
  report: Report | StarterReport | null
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
    this.last = -Infinity
    this.candidate = this.latched = ''
    this.streak = 0
  }
  check(
    label: string,
    confidence: number,
    now: number,
    arena = false,
    gap?: number,
  ) {
    if (confidence < 0.75) {
      this.candidate = ''
      this.streak = 0
      return false
    }
    this.streak = this.candidate === label ? this.streak + 1 : 1
    this.candidate = label
    // A latched pinch plus confidently separated fingers can release immediately.
    const release =
      arena &&
      this.latched === 'pinch' &&
      label === 'open_palm' &&
      confidence >= 0.98 &&
      gap !== undefined &&
      gap > 0.74
    if ((!release && this.streak < (arena ? 2 : 3)) || label === this.latched)
      return false
    if (
      label !== 'neutral' &&
      label !== 'open_palm' &&
      now - this.last < (arena ? 210 : 850)
    )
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
  profile: Profile | null = null
  private arena = false
  setManual = (manual: boolean, arena = false) => {
    this.arena = arena
    this.action(null)
    this.gate.reset()
    this.update({ manual, stable: null })
  }
  connect(tracker: HandTracking) {
    const controller = new AbortController()
    const { signal } = controller
    let sequence = new GestureWindow()
    let session: Awaited<ReturnType<typeof openModel>> | undefined
    let generation = 0,
      busy = false,
      last = -Infinity,
      timeout = 0
    const reset = (keepFirst = false) => {
      window.clearTimeout(timeout)
      generation++
      this.gate.reset()
      if (!keepFirst) sequence.clear()
      this.action(null)
      if (this.state.frames || this.state.prediction)
        this.update({ frames: 0, prediction: null, stable: null })
    }
    const load = async (directory: 'gesture-model' | 'strike-model') => {
      try {
        const result = await fetch('/' + directory + '/manifest.json', {
          cache: 'no-store',
          signal,
        })
        if (
          !result.ok ||
          result.headers.get('content-type')?.includes('text/html')
        )
          throw Error('Manifest unavailable')
        const report: Report | StarterReport = await result.json()
        if (
          JSON.stringify(report.schema) !== JSON.stringify(schema) ||
          (report.starter
            ? report.window !== 3 || directory !== 'strike-model'
            : directory !== 'gesture-model') ||
          !/^\d+T\d+Z$/.test(report.run)
        )
          throw Error('Incompatible model')
        const { openModel } = await import('./runtime')
        const response = await fetch(
          '/' +
            directory +
            '/' +
            report.run +
            '.onnx' +
            (report.starter ? '?head=1' : ''),
          {
            signal,
          },
        )
        if (!response.ok) throw Error('Model unavailable')
        sequence = new GestureWindow(
          report.starter ? report.window : schema.frames,
        )
        session = await openModel(await response.arrayBuffer(), sequence.length)
        if (signal.aborted) {
          void session.release()
          return
        }
        this.profile = report.starter ? readProfile(report.run) : null
        this.update({
          report,
          status: report.starter
            ? 'Starter model ready'
            : report.pilot
              ? 'Pilot model'
              : 'Model ready',
        })
      } catch {
        if (signal.aborted) return
        if (directory === 'gesture-model') {
          void load('strike-model')
        } else this.update({ status: 'Model load failed' })
      }
    }
    void load('gesture-model')
    const off = tracker.onFrame(async (frame) => {
      if (!session) return
      const count = sequence.push(frame)
      if (!count) {
        reset()
        return
      }
      if (count === 1) reset(true)
      clearTimeout(timeout)
      timeout = window.setTimeout(reset, schema.maxGapMs)
      if (count !== this.state.frames) this.update({ frames: count })
      const now = performance.now()
      if (
        count < sequence.length ||
        busy ||
        now - last < (this.arena ? 28 : 100)
      )
        return
      last = now
      const token = generation
      busy = true
      try {
        // The starter graph expects a 16:9 frame. Preserve the recording
        // schema for personal models, even on 4:3 and portrait cameras.
        const yScale =
          this.state.report?.starter && frame.aspect ? 16 / 9 / frame.aspect : 1
        const {
          scores: base,
          latency,
          embedding,
        } = await session.predict(sequence.matrix(yScale))
        if (token !== generation || signal.aborted) return
        const gap =
          this.arena && this.profile
            ? aperture(frame.hands[0].image, frame.aspect)
            : undefined
        const scores =
          gap !== undefined && this.profile && embedding
            ? adapt(base, inputs(embedding, gap), this.profile.weights)
            : base
        const confidence = Math.max(...scores)
        const label = labels[scores.indexOf(confidence)]
        const prediction = {
          label,
          confidence,
          latency,
        }
        const trigger = this.gate.check(label, confidence, now, this.arena, gap)
        metrics.prediction(prediction)
        this.update({
          prediction,
          history: [prediction, ...this.state.history].slice(0, 6),
          stable:
            trigger || this.gate.streak >= (this.arena ? 2 : 3)
              ? this.gate.candidate
              : null,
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
