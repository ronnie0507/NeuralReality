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
function Drone({ target: t, game }: { target: Target; game: Match }) {
  const ref = useRef<RapierRigidBody>(null)
  const { width, height } = useThree((s) => s.viewport)
  const difficulty = game.snapshot().difficulty
  const radius =
    Math.min(0.6, width * 0.064) *
    levels[difficulty].size *
    (t.kind === 'fast' ? 0.72 : 1)
  const initial = useRef(position(t, game.elapsed, difficulty))
  useFrame(() => {
    if (game.snapshot().phase !== 'PLAYING') return
    const p = position(t, game.elapsed, difficulty)
    ref.current?.setNextKinematicTranslation({
      x: (p.x * width) / 2,
      y: (p.y * height) / 2,
      z: 0,
    })
  }, -1)
  return (
    <RigidBody
      ref={ref}
      type="kinematicPosition"
      colliders={false}
      position={[
        (initial.current.x * width) / 2,
        (initial.current.y * height) / 2,
        0,
      ]}
      onCollisionEnter={({ other }) => {
        const shot = (other.rigidBody?.userData as { shot?: number })?.shot
        // Finish draining Rapier's contact pairs before React removes either body.
        if (shot) queueMicrotask(() => game.hit(t.id, shot))
      }}
    >
      <BallCollider
        args={[radius]}
        collisionGroups={interactionGroups(1, [2])}
      />
      <Beacon radius={radius} kind={t.kind} game={game} />
    </RigidBody>
  )
}
function Bolt({ shot }: { shot: Shot }) {
  const { width, height } = useThree((s) => s.viewport)
  const origin = useRef<[number, number, number]>([
    shot.x * width * 0.04,
    shot.y * height * 0.04,
    11.04,
  ])
  const velocity = useRef<[number, number, number]>([
    (shot.x * width * 0.46) / 0.26,
    (shot.y * height * 0.46) / 0.26,
    -11.04 / 0.26,
  ])
  return (
    <RigidBody
      colliders={false}
      ccd
      position={origin.current}
      linearVelocity={velocity.current}
      userData={{ shot: shot.id }}
    >
      <BallCollider
        args={[0.115]}
        collisionGroups={interactionGroups(2, [1])}
      />
      <mesh>
        <sphereGeometry args={[0.082, 12, 12]} />
        <meshBasicMaterial color="#efffff" />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.14, 12, 12]} />
        <meshBasicMaterial color="#62eaff" transparent opacity={0.4} />
      </mesh>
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
        {s.targets.map((t) => (
          <Drone key={t.id} target={t} game={game} />
        ))}
        {s.balls.map((b) => (
          <Bolt key={b.id} shot={b} />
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
