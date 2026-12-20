import { Vector3, type Camera } from 'three'
import type { RapierRigidBody } from '@react-three/rapier'
import type { SceneObject } from '../physics'
import type { Hand } from '../handTracking'

export function target(
  objects: SceneObject[],
  camera: Camera,
  hand: Hand,
  mirror: boolean,
  pinch: boolean,
) {
  const index = hand.image[8],
    thumb = hand.image[4]
  const x = pinch ? (index.x + thumb.x) / 2 : index.x
  const y = pinch ? (index.y + thumb.y) / 2 : index.y
  const cursor = new Vector3((mirror ? 1 - x : x) * 2 - 1, 1 - y * 2, 0)
  let best: number | null = null,
    distance = 0.36
  for (const object of objects) {
    const body = object.body.current
    if (!body?.isValid()) continue
    const p = new Vector3().copy(body.translation()).project(camera)
    if (Math.abs(p.z) > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue
    const d = Math.hypot(cursor.x - p.x, cursor.y - p.y)
    if (d < distance) {
      best = object.id
      distance = d
    }
  }
  return best
}

export class GestureActions {
  held: RapierRigidBody | null = null
  release() {
    if (this.held?.isValid()) this.held.setBodyType(0, true) // Rapier Dynamic
    this.held = null
  }
  apply(
    label: string | null,
    selection: SceneObject | undefined,
    nearest: number | null,
    select: (id: number | null) => void,
    camera: Camera,
    run: () => void,
  ) {
    if (label === null || label === 'open_palm') {
      this.release()
      if (label) select(null)
    } else if (label === 'point' || label === 'pinch') {
      if (nearest !== null) {
        this.release()
        select(nearest)
      }
    } else if (label === 'fist') {
      const body = selection?.body.current
      if (!body?.isValid()) return
      this.release()
      body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      body.setBodyType(1, true) // Rapier Fixed
      this.held = body
    } else if (label === 'swipe_left' || label === 'swipe_right') {
      const body = selection?.body.current
      if (!body?.isValid()) return
      this.release()
      const impulse = new Vector3(1, 0, 0)
        .applyQuaternion(camera.quaternion)
        .multiplyScalar(label === 'swipe_left' ? -4 : 4)
      body.applyImpulse(impulse, true)
      run()
    }
  }
}
