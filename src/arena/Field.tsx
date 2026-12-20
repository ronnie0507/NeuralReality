import {
  memo,
  Suspense,
  useCallback,
  useRef,
  useSyncExternalStore,
} from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  BallCollider,
  Physics,
  RigidBody,
  interactionGroups,
  type RapierRigidBody,
  useBeforePhysicsStep,
} from '@react-three/rapier'
import { Grid, Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { Environment, Clock, SceneErrorBoundary, Metrics } from '../Scene'
import {
  colors,
  levels,
  position,
  type Match,
  type Target,
  type Kind,
  type Shot,
} from './match'

const lane = Array.from({ length: 7 }, (_, i) => i)
function Hangar() {
  return (
    <>
      <Environment grid={false} />
      <Grid
        position={[0, -4.6, 0]}
        args={[45, 45]}
        cellSize={1}
        sectionSize={5}
        cellColor="#245072"
        sectionColor="#4960a6"
        fadeDistance={35}
        infiniteGrid
      />
      {lane.map((i) => (
        <group key={i} position={[0, 0, 4 - i * 3]}>
          {[-1, 1].map((sign) => (
            <group key={sign}>
              <Line
                points={[
                  [sign * 5.8, -4.6, 0],
                  [sign * 8.9, -1.6, 0],
                  [sign * 8.9, 2.2, 0],
                  [sign * 6, 5.1, 0],
                  [sign * 4.7, 5.1, 0],
                ]}
                color={sign < 0 ? '#3265ae' : '#6047ba'}
                transparent
                opacity={0.52}
                lineWidth={2}
              />
              <Line
                points={[
                  [sign * 6.1, -4.31, 0],
                  [sign * 7.15, -3.29, 0],
                ]}
                color="#79eaff"
                lineWidth={3}
                transparent
                opacity={0.8}
              />
            </group>
          ))}
        </group>
      ))}
      {[-1, 1].map((i) => (
        <Line
          key={i}
          points={[
            [i * 4, -4.55, 10],
            [i * 4, -4.55, -18],
          ]}
          color="#438bce"
          lineWidth={2}
        />
      ))}
      <group position={[0, 0, -11]}>
        {[3.8, 4, 5.7, 6].map((r) => (
          <mesh key={r}>
            <ringGeometry args={[r, r + 0.032, 96]} />
            <meshBasicMaterial color="#26385e" />
          </mesh>
        ))}
      </group>
    </>
  )
}
function Beacon({
  radius: r,
  kind,
  game,
}: {
  radius: number
  kind: Kind
  game?: Match
}) {
  const color = colors[kind],
    spin = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (spin.current && (!game || game.snapshot().phase === 'PLAYING'))
      spin.current.rotation.z += dt * (kind === 'fast' ? -1.7 : 0.7)
  })
  return (
    <group scale={r}>
      <mesh>
        <sphereGeometry args={[1, 32, 16]} />
        <meshStandardMaterial
          color="#162548"
          metalness={0.6}
          roughness={0.28}
          emissive={color}
          emissiveIntensity={0.16}
        />
      </mesh>
      <mesh position-z={0.65}>
        <torusGeometry args={[0.76, 0.07, 10, 52]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position-z={0.94}>
        <ringGeometry args={[0.28, 0.34, 48]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position-z={1}>
        <circleGeometry args={[0.16, 32]} />
        <meshBasicMaterial color="white" />
      </mesh>
      <group ref={spin}>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} rotation-z={(i * Math.PI) / 2}>
            <ringGeometry args={[1.08, 1.15, 22, 1, 0.11, 1.3]} />
            <meshBasicMaterial color={color} transparent opacity={0.85} />
          </mesh>
        ))}
        {kind === 'bonus' && (
          <mesh rotation-z={Math.PI / 4}>
            <ringGeometry args={[1.41, 1.5, 4]} />
            <meshBasicMaterial color={color} />
          </mesh>
        )}
      </group>
      <mesh>
        <ringGeometry args={[1, 1.38, 48]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.09}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}
// Keep the physics topology stable. Park unused bodies outside the play area
// and change their state only before Rapier starts a step. No body handles
// are destroyed while a round is running, even when several targets expire.
const slots = Array.from({ length: 12 }, (_, slot) => slot)
const parked = (slot: number) => ({ x: slot * 4, y: -80, z: 0 })
const zero = { x: 0, y: 0, z: 0 }
function Drone({
  slot,
  target: t,
  game,
}: {
  slot: number
  target?: Target
  game: Match
}) {
  const ref = useRef<RapierRigidBody>(null)
  const active = useRef<number | null>(null)
  const { width, height } = useThree((s) => s.viewport)
  const difficulty = game.snapshot().difficulty
  const radius =
    Math.min(0.6, width * 0.064) *
    levels[difficulty].size *
    (t?.kind === 'fast' ? 0.72 : 1)
  const lastRadius = useRef(0)
  useBeforePhysicsStep(() => {
    const body = ref.current
    if (!body) return
    if (!t) {
      if (active.current !== null) {
        body.setTranslation(parked(slot), true)
        body.setNextKinematicTranslation(parked(slot))
        active.current = null
      }
      return
    }
    if (lastRadius.current !== radius) {
      body.collider(0).setRadius(radius)
      lastRadius.current = radius
    }
    const p = position(t, game.elapsed, difficulty)
    const next = { x: (p.x * width) / 2, y: (p.y * height) / 2, z: 0 }
    if (active.current !== t.id) body.setTranslation(next, true)
    active.current = t.id
    body.setNextKinematicTranslation(next)
  })
  return (
    <RigidBody
      ref={ref}
      type="kinematicPosition"
      colliders={false}
      position={[slot * 4, -80, 0]}
      onCollisionEnter={({ other }) => {
        const shot = (other.rigidBody?.userData as { shot?: number })?.shot
        const targetId = active.current
        if (shot && targetId !== null)
          queueMicrotask(() => game.hit(targetId, shot))
      }}
    >
      <BallCollider args={[0.6]} collisionGroups={interactionGroups(1, [2])} />
      {t && <Beacon radius={radius} kind={t.kind} game={game} />}
    </RigidBody>
  )
}
function Bolt({ slot, shot }: { slot: number; shot?: Shot }) {
  const ref = useRef<RapierRigidBody>(null)
  const active = useRef<number | null>(null)
  const { width, height } = useThree((s) => s.viewport)
  useBeforePhysicsStep(() => {
    const body = ref.current
    if (!body || active.current === (shot?.id ?? null)) return
    active.current = shot?.id ?? null
    body.userData = shot ? { shot: shot.id } : {}
    body.setAngvel(zero, true)
    if (!shot) {
      body.setLinvel(zero, true)
      body.setTranslation(parked(12 + slot), true)
      return
    }
    const { x, y } = shot
    body.setTranslation(
      { x: x * width * 0.04, y: y * height * 0.04, z: 11.04 },
      true,
    )
    body.setLinvel(
      {
        x: (x * width * 0.46) / 0.26,
        y: (y * height * 0.46) / 0.26,
        z: -11.04 / 0.26,
      },
      true,
    )
  })
  return (
    <RigidBody
      ref={ref}
      colliders={false}
      ccd
      position={[(12 + slot) * 4, -80, 0]}
    >
      <BallCollider
        args={[0.115]}
        collisionGroups={interactionGroups(2, [1])}
      />
      <group visible={!!shot}>
        <mesh>
          <sphereGeometry args={[0.082, 12, 12]} />
          <meshBasicMaterial color="#efffff" />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.14, 12, 12]} />
          <meshBasicMaterial color="#62eaff" transparent opacity={0.4} />
        </mesh>
      </group>
    </RigidBody>
  )
}
type Burst = ReturnType<Match['snapshot']>['bursts'][number]
function Sparks({ burst: b, game }: { burst: Burst; game: Match }) {
  const { width, height } = useThree((s) => s.viewport)
  const ref = useRef<THREE.Group>(null)
  useFrame(() => {
    const age = (game.elapsed - b.born) / 0.55
    ref.current!.children.forEach((obj, i) => {
      obj.position.set(
        Math.cos(i * 2.4) * age * 1.55,
        Math.sin(i * 2.4) * age * 1.55 - age * age * 0.7,
        0.2,
      )
      obj.scale.setScalar(Math.max(0, 1 - age))
    })
  })
  return (
    <group position={[(b.x * width) / 2, (b.y * height) / 2, 0.2]}>
      <group ref={ref}>
        {Array.from({ length: 16 }, (_, i) => (
          <mesh key={i} rotation-z={i * 2.4}>
            <boxGeometry args={[0.23, 0.065, 0.05]} />
            <meshBasicMaterial color={i % 3 ? colors[b.kind] : '#ffffff'} />
          </mesh>
        ))}
      </group>
      <Html center style={{ pointerEvents: 'none' }}>
        <b className="points-pop">
          +{b.points} {b.combo > 1 ? ' · ' + b.combo + ' HIT' : ''}
        </b>
      </Html>
    </group>
  )
}
function World({ game, onReady }: { game: Match; onReady: () => void }) {
  const s = useSyncExternalStore(game.subscribe, game.snapshot)
  const { width, height } = useThree((state) => state.viewport)
  useFrame(() => game.tick(), -2)
  return (
    <>
      <Hangar />
      {s.phase === 'READY' &&
        (['normal', 'fast', 'bonus'] as Kind[]).map((kind, i) => (
          <group
            key={kind}
            position={[
              width * [0.19, 0.34, 0.24][i],
              height * [0.15, -0.01, -0.23][i],
              0,
            ]}
          >
            <Beacon
              radius={Math.min(width * 0.065, [0.92, 0.48, 0.57][i])}
              kind={kind}
            />
          </group>
        ))}
      <Physics
        paused
        timeStep={1 / 90}
        interpolate={false}
        gravity={[0, 0, 0]}
        colliders={false}
      >
        <Clock speed={s.phase === 'PLAYING' ? 1 : 0} onReady={onReady} />
        {slots.map((slot) => (
          <Drone
            key={'target' + slot}
            slot={slot}
            target={s.targets.find((t) => t.slot === slot)}
            game={game}
          />
        ))}
        {[0, 1].map((slot) => (
          <Bolt
            key={'shot' + slot}
            slot={slot}
            shot={s.balls.find((b) => b.slot === slot)}
          />
        ))}
      </Physics>
      {s.bursts.map((b) => (
        <Sparks key={b.id} burst={b} game={game} />
      ))}
    </>
  )
}
export const Field = memo(function Field({
  game,
  loaded,
  failed,
  onFps,
}: {
  game: Match
  loaded: () => void
  failed: () => void
  onFps: (n: number) => void
}) {
  const ready = useCallback(() => {
    game.ready = true
    loaded()
  }, [game, loaded])
  return (
    <SceneErrorBoundary onError={failed}>
      <Canvas
        camera={{ position: [0, 0, 12], fov: 46 }}
        dpr={[1, 1.5]}
        gl={{ antialias: true }}
      >
        <Suspense fallback={null}>
          <World game={game} onReady={ready} />
          <Metrics onFps={onFps} />
        </Suspense>
      </Canvas>
    </SceneErrorBoundary>
  )
})
