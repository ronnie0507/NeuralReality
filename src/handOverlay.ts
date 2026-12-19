import type { HandTracking, Hand } from './handTracking'
export function handColor(side: Hand['handedness']) {
  return side === 'Left' ? '#58eaff' : side === 'Right' ? '#c19aff' : '#ffffff'
}
export function drawHands(canvas: HTMLCanvasElement, tracking: HandTracking) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  if (!tracking.skeleton || !tracking.preview || !tracking.latest) return
  const unit = Math.max(1, width / 400)
  for (const { image, handedness } of tracking.latest.hands) {
    const color = handColor(handedness)
    ctx.strokeStyle = color
    ctx.lineWidth = unit * 1.6
    ctx.beginPath()
    for (const { start, end } of tracking.connections) {
      ctx.moveTo(image[start].x * width, image[start].y * height)
      ctx.lineTo(image[end].x * width, image[end].y * height)
    }
    ctx.stroke()
    image.forEach(({ x, y }, i) => {
      const tip = i % 4 === 0
      ctx.fillStyle = tip ? '#ffffff' : color
      ctx.strokeStyle = tip ? color : '#0a1429'
      ctx.lineWidth = tip ? unit * 1.5 : unit * 0.7
      ctx.beginPath()
      ctx.arc(
        x * width,
        y * height,
        (i === 0 ? 5 : tip ? 4 : 2.7) * unit,
        0,
        2 * Math.PI,
      )
      ctx.fill()
      ctx.stroke()
    })
  }
}
