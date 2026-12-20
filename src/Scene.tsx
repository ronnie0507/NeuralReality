import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { metrics } from './analytics/metrics'
import { useBeforePhysicsStep, useAfterPhysicsStep } from '@react-three/rapier'
import type { HandTracking } from './handTracking'
import type { Recognition } from './gesture/recognition'
import { GestureActions, target } from './gesture/actions'
import { HandVisualization3D } from './HandVisualization3D'
import { Grid, OrbitControls, Stars, ContactShadows } from '@react-three/drei'
import { Component, Suspense, useRef, useEffect } from 'react'
import type { ComponentRef, ReactNode } from 'react'
import * as THREE from 'three'

import {
  Physics,
  RigidBody,
  CuboidCollider,
  BallCollider,
  CapsuleCollider,
  useRapier,
} from '@react-three/rapier'
import { floor, type defaults, type SceneObject } from './physics'

const segments = 16
const ring = Array.from({ length: segments }, (_, i) => {
  const angle = (i * Math.PI * 2) / segments
  const radius = 0.8 * Math.cos(Math.PI / segments)
  return (
    <CapsuleCollider
      key={i}
      args={[0.8 * Math.sin(Math.PI / segments), 0.25]}
      position={[radius * Math.cos(angle), radius * Math.sin(angle), 0]}
      rotation={[0, 0, angle]}
    />
  )
})

// Drive the single fixed-step world manually so speed never changes the solver timestep.
export function Clock({
  speed,
  onReady,
}: {
  speed: number
  onReady: () => void
}) {
  const { step } = useRapier()
  const start = useRef(0)
  useBeforePhysicsStep(() => {
    start.current = performance.now()
  })
  useAfterPhysicsStep((world) =>
    metrics.physics(performance.now() - start.current, world.bodies.len()),
  )
  useEffect(onReady, [onReady])
  useFrame((_, dt) => {
    // A zero step still syncs a position reset while paused.
    step(Math.min(dt, 0.2) * speed)
  })
  return null
}

function InteractiveObject({
  object,
  selected,
  onSelect,
  rotating,
  gravity,
}: {
  object: SceneObject
  selected: boolean
  onSelect: SceneProps['onSelect']
  rotating: boolean
  gravity: number
}) {
  const { body, shape, mass, friction, restitution } = object
  const material = useRef<THREE.MeshStandardMaterial>(null)
  const flash = useRef(0)
  useEffect(() => {
    const rb = body.current
    if (!rb) return
    const count = rb.numColliders()
    for (let i = 0; i < count; i++) {
      const collider = rb.collider(i)
      collider.setMass(mass / count)
      collider.setFriction(friction)
      collider.setRestitution(restitution)
    }
    rb.recomputeMassPropertiesFromColliders()
  }, [body, mass, friction, restitution])
  useEffect(() => {
    body.current?.wakeUp()
  }, [body, mass, friction, restitution, gravity])
  useEffect(() => {
    const rb = body.current
    if (!rotating) rb?.setAngvel({ x: 0, y: 0, z: 0 }, true)
    rb?.lockRotations(!rotating, true)
  }, [body, rotating])
  useFrame((_, dt) => {
    if (!material.current) return
    flash.current = Math.max(0, flash.current - dt * 2.6)
    material.current.emissiveIntensity =
      (selected ? 0.48 : 0.14) + flash.current
  })
  return (
    <RigidBody
      ref={body}
      position={object.position}
      colliders={false}
      ccd
      linearDamping={0.07}
      angularDamping={0.22}
      onCollisionEnter={() => {
        flash.current = 0.52
      }}
    >
      {shape === 'cube' ? (
        <CuboidCollider args={[0.64, 0.64, 0.64]} />
      ) : shape === 'sphere' ? (
        <BallCollider args={[0.9]} />
      ) : (
        ring
      )}
      <mesh
        castShadow
        receiveShadow
        onClick={(e) => {
          e.stopPropagation()
          if (e.button === 0 && e.delta <= 4) onSelect(object.id)
        }}
      >
        {shape === 'cube' && <boxGeometry args={[1.28, 1.28, 1.28]} />}
        {shape === 'sphere' && <icosahedronGeometry args={[0.9, 3]} />}
        {shape === 'torus' && <torusGeometry args={[0.8, 0.25, 20, 80]} />}
        <meshStandardMaterial
          ref={material}
          color={object.color}
          metalness={0.52}
          roughness={0.27}
          flatShading={shape === 'sphere'}
          emissive={object.color}
        />
        {selected && (
          <mesh scale={1.12} raycast={() => null}>
            <sphereGeometry args={[shape === 'sphere' ? 0.9 : 1.04, 20, 12]} />
            <meshBasicMaterial
              color="#7beaff"
              wireframe
              transparent
              opacity={0.22}
              depthWrite={false}
            />
          </mesh>
        )}
      </mesh>
    </RigidBody>
  )
}

export function Metrics({ onFps }: { onFps: (fps: number) => void }) {
  const frames = useRef(0)
  const time = useRef(0)
  useFrame((_, delta) => {
    frames.current++
    time.current += delta
    if (time.current >= 1) {
      const fps = frames.current / time.current
      metrics.measure('fps', fps)
      onFps(Math.round(fps))
      frames.current = 0
      time.current = 0
    }
  })
  return null
}

export function Environment({ grid }: { grid: boolean }) {
  return (
    <>
      {' '}
      <color attach="background" args={['#080d1c']} />
      <fog attach="fog" args={['#080d1c', 11, 28]} />
      <ambientLight intensity={0.7} color="#8299d9" />
      <hemisphereLight intensity={1.4} color="#a6dcff" groundColor="#191a3d" />
      <directionalLight
        position={[4, 9, 5]}
        intensity={2.5}
        color="#e0f5ff"
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      <pointLight
        position={[-4, 3, 2]}
        intensity={28}
        color="#2bd8ff"
        distance={9}
      />
      <pointLight
        position={[4, 3, -2]}
        intensity={25}
        color="#8c66ff"
        distance={9}
      />
      <Stars
        radius={35}
        depth={24}
        count={500}
        factor={1.6}
        saturation={0}
        fade
        speed={0.35}
      />
      {grid && (
        <Grid
          position={[0, floor, 0]}
          args={[25, 25]}
          cellSize={0.7}
          cellThickness={0.6}
          cellColor="#245a77"
          sectionSize={3.5}
          sectionThickness={1}
          sectionColor="#327492"
          fadeDistance={23}
          fadeStrength={1.8}
          infiniteGrid
        />
      )}
    </>
  )
}

function SceneContents({
  active,
  gestureInput,
  engine,
  run,
  tracker,
  objects,
  selectedId,
  onSelect,
  rotating,
  grid,
  onFps,
  settings,
  running,
  onReady,
  generation,
}: SceneProps) {
  const aspect = useThree((state) => state.viewport.aspect)
  const camera = useThree((state) => state.camera)
  const actions = useRef(new GestureActions())
  useEffect(() => {
    const controller = actions.current
    return () => controller.release()
  }, [selectedId, generation])
  useEffect(() => {
    if (!active) return
    engine.action = (label, hand) => {
      if (label) gestureInput()
      const selected = objects.find((o) => o.id === selectedId)
      const nearest =
        hand && (label === 'point' || label === 'pinch')
          ? target(objects, camera, hand, tracker.mirror, label === 'pinch')
          : null
      actions.current.apply(label, selected, nearest, onSelect, camera, run)
    }
    return () => {
      engine.action = () => {}
    }
  }, [
    active,
    gestureInput,
    engine,
    objects,
    selectedId,
    onSelect,
    camera,
    run,
    tracker,
  ])
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  useEffect(() => {
    camera.position.set(5.7, 4.2, 7.5)
    controls.current?.target.set(0, 1.1, 0)
    controls.current?.update()
  }, [generation, camera])
  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = THREE.MathUtils.clamp(54 / aspect, 43, 70)
      camera.updateProjectionMatrix()
    }
  }, [aspect, camera])
  return (
    <>
      <Environment grid={grid} />
      <ContactShadows
        position={[0, floor + 0.005, 0]}
        opacity={0.45}
        scale={12}
        blur={2.4}
        far={5}
        color="#070a14"
      />
      <mesh
        position={[0, -0.26, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          if (e.button === 0 && e.delta <= 4) onSelect(null)
        }}
      >
        <planeGeometry args={[200, 200]} />
        <shadowMaterial transparent opacity={0.13} />
      </mesh>
      <Physics
        paused
        timeStep={1 / 60}
        interpolate={false}
        gravity={[0, -settings.gravity, 0]}
        colliders={false}
      >
        <Clock speed={running ? settings.speed : 0} onReady={onReady} />
        <RigidBody
          type="fixed"
          friction={settings.friction}
          restitution={settings.restitution}
        >
          <CuboidCollider position={[0, floor - 0.5, 0]} args={[10, 0.5, 10]} />
          {[-1, 1].map((sign) => (
            <group key={sign}>
              <CuboidCollider
                position={[sign * 10.25, 50, 0]}
                args={[0.25, 51, 10]}
              />
              <CuboidCollider
                position={[0, 50, sign * 10.25]}
                args={[10, 51, 0.25]}
              />
            </group>
          ))}
        </RigidBody>
        {objects.map((object) => (
          <InteractiveObject
            key={generation + '-' + object.id}
            object={object}
            selected={selectedId === object.id}
            onSelect={onSelect}
            rotating={rotating}
            gravity={settings.gravity}
          />
        ))}
      </Physics>
      <HandVisualization3D tracker={tracker} />
      <OrbitControls
        key={generation}
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.06}
        minDistance={4}
        maxDistance={16}
        maxPolarAngle={Math.PI / 2.05}
        target={[0, 1.1, 0]}
      />
      <Metrics onFps={onFps} />
    </>
  )
}

type SceneProps = {
  gestureInput: () => void
  engine: Recognition
  run: () => void
  tracker: HandTracking
  running: boolean
  active: boolean
  generation: number
  settings: typeof defaults
  onReady: () => void
  objects: SceneObject[]
  selectedId: number | null
  onSelect: (id: number | null) => void
  rotating: boolean
  grid: boolean
  onFps: (fps: number) => void
}

export class SceneErrorBoundary extends Component<
  { children: ReactNode; onError: () => void },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onError()
  }
  render() {
    return this.state.failed ? (
      <div className="scene-fallback">
        <strong>Simulation unavailable</strong>
        <span>Check WebGL support and reload the page.</span>
      </div>
    ) : (
      this.props.children
    )
  }
}

export default function SceneCanvas(
  props: SceneProps & { onError: () => void },
) {
  return (
    <SceneErrorBoundary onError={props.onError}>
      <Canvas
        frameloop={props.active ? 'always' : 'never'}
        shadows
        dpr={[1, 1.75]}
        camera={{ position: [5.7, 4.2, 7.5], fov: 43 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        fallback={
          <div className="scene-fallback">
            WebGL is unavailable in this browser.
          </div>
        }
      >
        <Suspense fallback={null}>
          <SceneContents {...props} />
        </Suspense>
      </Canvas>
    </SceneErrorBoundary>
  )
}
