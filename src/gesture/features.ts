import type { TrackingFrame, Hand } from '../handTracking'
import schema from './schema.json'

export const labels = schema.labels
export const title = (label: string) =>
  label.replaceAll('_', ' ').replace(/^./, (s) => s.toUpperCase())
export type Sample = {
  id: string
  session: string
  recordedAt: string
  label: string
  hand: Hand['handedness']
  timestamps: number[]
  features: number[][]
}

// Use selfie space regardless of how the preview is displayed. MediaPipe image z
// is measured relative to the wrist. Palm length is the 3D wrist-to-middle MCP norm.
export function features(frame: TrackingFrame) {
  if (frame.hands.length !== 1) return null
  const { image, handedness } = frame.hands[0]
  if (image.length !== 21 || !handedness || !Number.isFinite(frame.timestamp))
    return null
  const w = image[0],
    p = image[9]
  const scale = Math.hypot(w.x - p.x, w.y - p.y, w.z - p.z)
  if (scale < 0.01) return null
  const values = image.flatMap((q) => [
    (w.x - q.x) / scale,
    (q.y - w.y) / scale,
    (q.z - w.z) / scale,
  ])
  values.push(1 - w.x, w.y)
  return values.every(Number.isFinite)
    ? { values, hand: handedness, time: frame.timestamp }
    : null
}
export class GestureWindow {
  constructor(readonly length = schema.frames) {}
  rows: NonNullable<ReturnType<typeof features>>[] = []
  clear() {
    this.rows = []
  }
  push(frame: TrackingFrame) {
    const row = features(frame),
      prev = this.rows.at(-1)
    if (
      !row ||
      (prev &&
        (prev.hand !== row.hand ||
          row.time <= prev.time ||
          row.time - prev.time > schema.maxGapMs))
    )
      this.clear()
    if (row) this.rows.push(row)
    if (this.rows.length > this.length) this.rows.shift()
    return this.rows.length
  }
  matrix(yScale = 1) {
    return this.rows.map(({ values }, i) => {
      const last = this.rows[Math.max(0, i - 1)].values
      const row = [...values, values[63] - last[63], values[64] - last[64]]
      if (yScale !== 1) {
        for (let i = 1; i < 63; i += 3) row[i] *= yScale
      }
      return row.map(Math.fround)
    })
  }
}
