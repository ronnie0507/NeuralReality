import { createRef } from 'react'
import type { RapierRigidBody } from '@react-three/rapier'

export type Shape = 'cube' | 'sphere' | 'torus'
export type Phase = 'ready' | 'running' | 'paused'
export type Vector = [number, number, number]
export const defaults = {
  gravity: 9.81,
  speed: 1,
  friction: 0.55,
  restitution: 0.4,
}
export const floor = -0.22
const shapes = {
  cube: { color: '#64dcff', x: -2.25, z: 0, radius: 1.11 },
  sphere: { color: '#a18aff', x: 0, z: -0.75, radius: 0.9 },
  torus: { color: '#6ef2c8', x: 2.3, z: 0.25, radius: 1.06 },
}

function createObject(
  id: number,
  shape: Shape,
  y: number,
  settings: typeof defaults,
) {
  const { x, z, color } = shapes[shape]
  return {
    id,
    shape,
    position: [x, y, z] as Vector,
    color,
    body: createRef<RapierRigidBody>(),
    mass: 1,
    friction: settings.friction,
    restitution: settings.restitution,
  }
}
export type SceneObject = ReturnType<typeof createObject>
export function impulse(
  object: SceneObject,
  [x, y, z]: Vector,
  run: () => void,
) {
  const body = object.body.current
  if (!body?.isValid() || !body.isDynamic()) return false
  body.applyImpulse({ x: x * 4, y: y * 6, z: z * 4 }, true)
  run()
  return true
}
export const initialObjects = () => [
  createObject(1, 'cube', 1.45, defaults),
  createObject(2, 'sphere', 1.85, defaults),
  createObject(3, 'torus', 1.55, defaults),
]

// Keep each drop column aligned. Use bounding spheres so rotated bodies also clear the spawn.
function clearHeight(objects: SceneObject[], target: SceneObject) {
  const [x, start, z] = target.position
  let y = start
  for (const other of objects) {
    if (other.id === target.id) continue
    const [ox, oy, oz] = other.position
    const p = other.body.current?.translation() ?? { x: ox, y: oy, z: oz }
    const r = shapes[target.shape].radius + shapes[other.shape].radius + 0.04
    const vertical = Math.sqrt(
      Math.max(0, r * r - (x - p.x) ** 2 - (z - p.z) ** 2),
    )
    if (vertical > 0) y = Math.max(y, p.y + vertical)
  }
  return y
}
export function spawnObject(
  objects: SceneObject[],
  id: number,
  shape: Shape,
  settings: typeof defaults,
) {
  const obj = createObject(id, shape, 2.65, settings)
  obj.position[1] = clearHeight(objects, obj)
  return obj
}

export function resetBody(objects: SceneObject[], obj: SceneObject) {
  const body = obj.body.current
  if (!body) return
  const [x, y, z] = obj.position
  const occupied = objects.some((other) => {
    const p = other.body.current?.translation()
    return (
      other.id !== obj.id &&
      p &&
      Math.hypot(x - p.x, y - p.y, z - p.z) <
        shapes[obj.shape].radius + shapes[other.shape].radius
    )
  })
  body.setTranslation(
    { x, y: occupied ? clearHeight(objects, obj) : y, z },
    true,
  )
  body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
  body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  body.setAngvel({ x: 0, y: 0, z: 0 }, true)
}
