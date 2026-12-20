// A private, versioned update to the open-palm and pinch output weights.
// Preserve the recurrent layers, unrelated classes and non-game predictions.
export const profileKey = 'nr.strike.tuning.v1'
export type Profile = { run: string; weights: number[]; radius: number }
export type Pose = {
  scores: number[]
  input: number[]
  x: number
  y: number
  t: number
  gap: number
}
export type Point = { x: number; y: number }

export const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n))
export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}
export function readProfile(run: string) {
  try {
    const p: Profile = JSON.parse(localStorage.getItem(profileKey) ?? 'null')
    if (
      p?.run === run &&
      p.weights.length === 34 &&
      p.weights.every(Number.isFinite) &&
      p.radius >= 0.004 &&
      p.radius <= 0.024
    )
      return p
  } catch {
    /* Storage can be disabled. */
  }
  return null
}
export function palm(p: Point[]) {
  return {
    x: (p[5].x + p[9].x + p[13].x + p[17].x) / 4,
    y: (p[5].y + p[9].y + p[13].y + p[17].y) / 4,
  }
}
export function aperture(p: Point[], aspect = 16 / 9) {
  const distance = (i: number, j: number) =>
    Math.hypot((p[i].x - p[j].x) * aspect, p[i].y - p[j].y)
  return distance(4, 8) / Math.max(0.001, distance(0, 9))
}
export function inputs(embedding: number[], gap: number) {
  const norm = Math.max(1, Math.hypot(...embedding))
  return [
    ...embedding.map((v) => v / norm),
    clamp((gap - 0.55) * 2, -1, 1),
    0.4,
  ]
}
export function adapt(
  scores: number[],
  input: number[],
  weights: number[],
  temperature = 1,
) {
  const shift = clamp(
    weights.reduce((s, w, i) => s + w * input[i], 0),
    -4,
    4,
  )
  const raw = scores.map((s, i) =>
    Math.pow(
      s * Math.exp(i === 0 ? shift : i === 2 ? -shift : 0),
      1 / temperature,
    ),
  )
  const sum = raw.reduce((a, b) => a + b, 0)
  return raw.map((v) => v / sum)
}
export function fit(run: string, holds: Pose[][]): Profile {
  const weights = Array(34).fill(0) as number[]
  // Equal weight per hold irrespective of camera FPS. Soften highly confident
  // logits for the training loss only, with L2 regularization toward the base.
  for (let step = 0; step < 100; step++) {
    const grad = weights.map((w) => 0.008 * w)
    holds.forEach((hold, k) => {
      for (const { scores, input } of hold) {
        const out = adapt(scores, input, weights, 3)
        const error =
          (out[0] - out[2] - (k % 2 === 0 ? 1 : -1)) /
          (3 * hold.length * holds.length)
        for (let i = 0; i < weights.length; i++) grad[i] += error * input[i]
      }
    })
    for (let i = 0; i < weights.length; i++) weights[i] -= grad[i]
  }
  const jitter = holds.map((hold) => {
    const x = median(hold.map((p) => p.x)),
      y = median(hold.map((p) => p.y))
    return median(hold.map((p) => Math.hypot((p.x - x) * 3.4, (p.y - y) * 3.2)))
  })
  return { run, weights, radius: clamp(1.5 * median(jitter), 0.004, 0.024) }
}

// Hold steady inside the measured noise radius. Blend out of the dead zone
// continuously so a deliberate change of direction remains responsive.
export function smooth(from: Point, to: Point, dt: number, radius: number) {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    d = Math.hypot(dx, dy)
  if (d <= radius) return from
  const speed = 14 + 48 * (1 - Math.exp(-(d - radius) * 7))
  const blend = (1 - Math.exp(-Math.max(dt, 0) * speed)) * (1 - radius / d)
  return { x: from.x + dx * blend, y: from.y + dy * blend }
}
