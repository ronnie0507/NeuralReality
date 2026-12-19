import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, OrbitControls, Stars, ContactShadows } from '@react-three/drei'
import { Component, Suspense, useRef } from 'react'
import type { ReactNode } from 'react'
import * as THREE from 'three'

export type Shape = 'cube' | 'sphere' | 'torus'
export type SceneObject = { id: number; shape: Shape; position: [number, number, number]; color: string; scale: number }

const palette = { cube: '#64dcff', sphere: '#a18aff', torus: '#6ef2c8' }
export const initialObjects: SceneObject[] = [
  { id: 1, shape: 'cube', position: [-2.25, 1.45, 0], color: palette.cube, scale: 1 },
  { id: 2, shape: 'sphere', position: [0, 1.85, -0.75], color: palette.sphere, scale: 1.2 },
  { id: 3, shape: 'torus', position: [2.3, 1.55, 0.25], color: palette.torus, scale: 1 },
]
export const shapeColor = (shape: Shape) => palette[shape]

function InteractiveObject({ object, selected, onSelect, rotating }: { object: SceneObject; selected: boolean; onSelect: (id: number) => void; rotating: boolean }) {
  const ref = useRef<THREE.Mesh>(null)
  useFrame((state, delta) => {
    if (!ref.current) return
    if (rotating) {
      ref.current.rotation.y += delta * (object.shape === 'torus' ? .42 : .26)
      ref.current.rotation.x += delta * .09
    }
    ref.current.position.y = object.position[1] + Math.sin(state.clock.elapsedTime * .8 + object.id * 1.7) * .13
  })
  return <mesh ref={ref} position={object.position} scale={object.scale} castShadow receiveShadow onClick={e => { e.stopPropagation(); onSelect(object.id) }}>
    {object.shape === 'cube' && <boxGeometry args={[1.28, 1.28, 1.28]} />}
    {object.shape === 'sphere' && <icosahedronGeometry args={[.78, 2]} />}
    {object.shape === 'torus' && <torusGeometry args={[.8, .25, 16, 64]} />}
    <meshStandardMaterial color={object.color} metalness={.65} roughness={.23} emissive={object.color} emissiveIntensity={selected ? .48 : .16} />
    {selected && <mesh scale={1.13}><sphereGeometry args={[1.05, 20, 12]} /><meshBasicMaterial color="#7beaff" wireframe transparent opacity={.22} depthWrite={false} /></mesh>}
  </mesh>
}

function Metrics({ onFps }: { onFps: (fps: number) => void }) {
  const frames = useRef(0)
  const time = useRef(0)
  useFrame((_, delta) => { frames.current++; time.current += delta; if (time.current >= 1) { onFps(Math.round(frames.current / time.current)); frames.current = 0; time.current = 0 } })
  return null
}

function SceneContents({ objects, selectedId, onSelect, rotating, grid, onFps }: SceneProps) {
  const { gl } = useThree()
  gl.setClearColor('#080d1c')
  return <>
    <color attach="background" args={['#080d1c']} />
    <fog attach="fog" args={['#080d1c', 11, 28]} />
    <ambientLight intensity={.7} color="#8299d9" />
    <hemisphereLight intensity={1.4} color="#a6dcff" groundColor="#191a3d" />
    <directionalLight position={[4, 9, 5]} intensity={2.5} color="#e0f5ff" castShadow shadow-mapSize={[1024, 1024]} />
    <pointLight position={[-4, 3, 2]} intensity={28} color="#2bd8ff" distance={9} />
    <pointLight position={[4, 3, -2]} intensity={25} color="#8c66ff" distance={9} />
    <Stars radius={35} depth={24} count={500} factor={1.6} saturation={0} fade speed={.35} />
    {grid && <Grid position={[0, -.22, 0]} args={[25, 25]} cellSize={.7} cellThickness={.6} cellColor="#245a77" sectionSize={3.5} sectionThickness={1} sectionColor="#327492" fadeDistance={23} fadeStrength={1.8} infiniteGrid />}
    <ContactShadows position={[0, -.18, 0]} opacity={.45} scale={12} blur={2.4} far={5} color="#070a14" />
    <mesh position={[0, -.26, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow onClick={() => onSelect(null)}><planeGeometry args={[200, 200]} /><shadowMaterial transparent opacity={.13} /></mesh>
    {objects.map(object => <InteractiveObject key={object.id} object={object} selected={selectedId === object.id} onSelect={onSelect} rotating={rotating} />)}
    <OrbitControls makeDefault enableDamping dampingFactor={.06} minDistance={4} maxDistance={16} maxPolarAngle={Math.PI / 2.05} target={[0, 1.1, 0]} />
    <Metrics onFps={onFps} />
  </>
}

type SceneProps = { objects: SceneObject[]; selectedId: number | null; onSelect: (id: number | null) => void; rotating: boolean; grid: boolean; onFps: (fps: number) => void }

class SceneErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onError() }
  render() { return this.state.failed ? <div className="scene-fallback"><strong>3D rendering unavailable</strong><span>Enable WebGL or try another browser.</span></div> : this.props.children }
}

export default function SceneCanvas(props: SceneProps & { onError: () => void }) {
  return <SceneErrorBoundary onError={props.onError}><Canvas shadows dpr={[1, 1.75]} camera={{ position: [5.7, 4.2, 7.5], fov: 43 }} gl={{ antialias: true, powerPreference: 'high-performance' }} fallback={<div className="scene-fallback">WebGL is unavailable in this browser.</div>}>
    <Suspense fallback={null}><SceneContents {...props} /></Suspense>
  </Canvas></SceneErrorBoundary>
}
