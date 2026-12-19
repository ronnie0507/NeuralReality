import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { HandTracking } from './handTracking'
import { handColor } from './handOverlay'

// Image coordinates anchor the hand in the scene. World offsets describe only its local shape.
function HandModel({
  tracker,
  index,
}: {
  tracker: HandTracking
  index: number
}) {
  const group = useRef<THREE.Group>(null)
  const points = useMemo(
    () => new THREE.BufferAttribute(new Float32Array(21 * 3), 3),
    [],
  )
  const lines =
    useRef<THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>>(
      null,
    )
  const dots =
    useRef<THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>>(null)
  useFrame(() => {
    const root = group.current!,
      line = lines.current!,
      dot = dots.current!
    const hand = tracker.latest?.hands[index]
    root.visible = !!(tracker.show3D && hand?.world?.length === 21)
    if (!root.visible || !hand) return
    if (!line.geometry.index)
      line.geometry.setIndex(
        tracker.connections.flatMap(({ start, end }) => [start, end]),
      )
    const anchor = hand.image[9],
      origin = hand.world[9],
      sign = tracker.mirror ? -1 : 1
    root.position.set(
      (anchor.x - 0.5) * 6 * sign,
      0.45 + (1 - anchor.y) * 3,
      1.25,
    )
    hand.world.forEach((p, i) =>
      points.setXYZ(
        i,
        sign * (p.x - origin.x) * 6,
        (origin.y - p.y) * 6,
        (origin.z - p.z) * 6,
      ),
    )
    points.needsUpdate = true
    line.material.color.set(handColor(hand.handedness))
    dot.material.color.copy(line.material.color)
  })
  return (
    <group ref={group} visible={false}>
      <lineSegments ref={lines} frustumCulled={false} raycast={() => null}>
        <bufferGeometry>
          <primitive attach="attributes-position" object={points} />
        </bufferGeometry>
        <lineBasicMaterial transparent opacity={0.85} depthWrite={false} />
      </lineSegments>
      <points ref={dots} frustumCulled={false} raycast={() => null}>
        <bufferGeometry>
          <primitive attach="attributes-position" object={points} />
        </bufferGeometry>
        <pointsMaterial size={0.055} />
      </points>
    </group>
  )
}
export function HandVisualization3D({ tracker }: { tracker: HandTracking }) {
  return (
    <>
      <HandModel tracker={tracker} index={0} />
      <HandModel tracker={tracker} index={1} />
    </>
  )
}
