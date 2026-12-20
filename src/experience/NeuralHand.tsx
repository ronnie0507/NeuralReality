import { Canvas, useFrame } from '@react-three/fiber'
import { memo, useMemo, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import * as THREE from 'three'
import { Metrics, SceneErrorBoundary } from '../Scene'

type Knot = [number, number, number, number, number?]
// Palm, thumb and four fingers. Radii follow the hand from wrist to fingertips.
const paths: Knot[][] = [
  [
    [0.27, -4.8, -0.4, 1.14, 0.73],
    [0.12, -2.6, -0.1, 0.81, 0.55],
    [0.08, -1.45, 0, 0.72, 0.48],
    [0, -0.88, 0, 0.99, 0.44],
    [0, -0.22, 0, 1.13, 0.43],
    [0, 0.62, -0.04, 1.14, 0.36],
    [-0.05, 1.02, -0.04, 1.04, 0.28],
    [-0.14, 1.19, -0.06, 0.85, 0.15],
  ],
  [
    [-0.55, -0.72, 0.13, 0.49],
    [-0.86, -0.25, 0.22, 0.44],
    [-1.21, 0.19, 0.35, 0.32],
    [-1.63, 0.49, 0.49, 0.25],
    [-1.95, 0.87, 0.68, 0.23],
    [-2.11, 1.09, 0.78, 0.17],
  ],
  [
    [-0.82, 0.8, 0.02, 0.32],
    [-0.94, 1.39, 0.02, 0.266],
    [-1.13, 2.24, 0.05, 0.227],
    [-1.25, 2.9, 0.16, 0.192],
    [-1.28, 3.22, 0.29, 0.175],
  ],
  [
    [-0.3, 1.02, -0.12, 0.296],
    [-0.29, 1.58, -0.11, 0.259],
    [-0.27, 2.61, -0.06, 0.232],
    [-0.25, 3.27, 0.09, 0.204],
    [-0.25, 3.65, 0.24, 0.176],
  ],
  [
    [0.29, 0.95, -0.1, 0.297],
    [0.36, 1.46, -0.11, 0.25],
    [0.57, 2.39, -0.05, 0.217],
    [0.68, 2.99, 0.08, 0.194],
    [0.71, 3.33, 0.28, 0.164],
  ],
  [
    [0.82, 0.69, 0.03, 0.302],
    [1, 1.15, 0.05, 0.232],
    [1.33, 1.86, 0.16, 0.19],
    [1.5, 2.3, 0.34, 0.161],
    [1.56, 2.52, 0.53, 0.139],
  ],
]
const tau = Math.PI * 2
const vertex = `
 attribute float energy;
 uniform float clock;
 uniform float scale;
 varying vec3 tint;
 varying float power;
 void main(){
   float shade=smoothstep(-1.6,1.6,position.x-position.y*.2+sin(position.y*2.+clock*.45)*.18);
   tint=mix(vec3(.035,.92,1.),vec3(.1,.34,1.),smoothstep(.02,.58,shade));
   tint=mix(tint,vec3(.71,.25,1.),smoothstep(.48,1.,shade));
   float pulse=pow(max(0.,cos(position.y*1.9-clock*1.6)),9.);
   power=energy*(.83+.22*sin(clock*1.2+position.x*22.)+.46*pulse);
   vec4 mv=modelViewMatrix*vec4(position,1.);
   gl_Position=projectionMatrix*mv;
   gl_PointSize=max(1.,scale*(energy>4.?energy*1.6:1.35+energy)*12./-mv.z);
 }`
const sprite = `
 varying vec3 tint;
 varying float power;
 void main(){
   float d=length(gl_PointCoord-.5)*2.;
   if(d>1.)discard;
   float halo=power>3.?pow(1.-d,2.5)*.6:0.;
   float core=pow(max(0.,1.-d*(power>3.?2.2:1.)),2.);
   gl_FragColor=vec4(tint+core*.45,halo+core*min(1.,power));
 }`
const thread = `
 varying vec3 tint;
 varying float power;
 void main(){gl_FragColor=vec4(tint,power);}`

// Build one static point buffer and one line buffer. Only uniforms and the
// group transform change each frame, including the light travelling up the hand.
function weave() {
  let seed = 394
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const dots: number[] = [],
    strength: number[] = [],
    edges: number[] = [],
    alpha: number[] = []
  const add = (p: THREE.Vector3, w: number) => {
    dots.push(p.x, p.y, p.z)
    strength.push(w)
  }
  const edge = (p: THREE.Vector3, q: THREE.Vector3, w: number) => {
    edges.push(p.x, p.y, p.z, q.x, q.y, q.z)
    alpha.push(w, w)
  }
  const nodes: THREE.Vector3[] = []
  const palm = new THREE.Vector3(0.08, -1.05, 0.14)
  add(palm, 15)
  paths.forEach((path, n) => {
    const end = path[path.length - 1]
    const curve = new THREE.CatmullRomCurve3(
      path.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    )
    const steps = n === 0 ? 185 : 100
    let prev: THREE.Vector3 | undefined
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const p = curve.getPoint(t),
        dir = curve.getTangent(t)
      const side = new THREE.Vector3(dir.y, -dir.x, 0).normalize()
      const front = side.clone().cross(dir).normalize()
      const j = Math.min(path.length - 2, Math.floor(t * (path.length - 1)))
      const a = path[j],
        b = path[j + 1],
        f = t * (path.length - 1) - j
      const radius = THREE.MathUtils.lerp(a[3], b[3], f)
      const depth = THREE.MathUtils.lerp(a[4] ?? a[3], b[4] ?? b[3], f)
      const fade = n ? 1 : Math.min(1, (p.y + 4.8) / 2.75)
      const cap =
        n && t > 0.94 ? Math.sqrt(Math.max(0, 1 - ((t - 0.94) / 0.06) ** 2)) : 1
      for (let k = 0; k < (n ? 45 : 106); k++) {
        const h =
          (k / (n ? 45 : 106) + t * (n ? 0.17 : 0.32) + random() * 0.007) * tau
        const scale = cap * (0.97 + random() * 0.06)
        const point = p
          .clone()
          .addScaledVector(side, Math.cos(h) * radius * scale)
          .addScaledVector(front, Math.sin(h) * depth * scale)
        const w =
          (0.18 + random() * 0.62 + Math.pow(Math.abs(Math.cos(h)), 8) * 0.49) *
          fade
        if (random() < fade) add(point, w)
        if (random() < 0.048 * fade) nodes.push(point)
        if (random() < 0.025 * fade)
          add(
            point.clone().addScaledVector(side, (random() - 0.5) * 0.9),
            random() * 1.7,
          )
      }
      if (prev) edge(prev, p, 0.34 * fade)
      prev = p
    }
    if (n) {
      const [x, y, z] = path[1]
      edge(palm, new THREE.Vector3(x, y, z), 0.62)
      path.slice(1).forEach(([x, y, z], i) => {
        const point = new THREE.Vector3(x, y, z)
        add(point, i === path.length - 2 ? 22 : 14)
        add(point, 2.4)
      })
      const tip = new THREE.Vector3(end[0], end[1], end[2])
      for (let i = 0; i < 52; i++)
        add(
          tip
            .clone()
            .add(
              new THREE.Vector3(
                (random() - 0.5) * 0.51,
                (random() - 0.5) * 0.51,
                random() * 0.25,
              ),
            ),
          random() * 1.3,
        )
    }
  })
  // A spatial hash bounds neighbour searches for the triangular mesh.
  const cells = new Map<string, THREE.Vector3[]>()
  for (const p of nodes) {
    const [x, y, z] = p.toArray().map((k) => Math.floor(k * 3))
    const nearby: THREE.Vector3[] = []
    for (let a = x - 1; a <= x + 1; a++)
      for (let b = y - 1; b <= y + 1; b++)
        for (let c = z - 1; c <= z + 1; c++) {
          const group = cells.get([a, b, c].join())
          if (group)
            for (const q of group)
              if (q.distanceToSquared(p) < 0.136) nearby.push(q)
        }
    nearby.sort((a, b) => a.distanceToSquared(p) - b.distanceToSquared(p))
    for (const q of nearby.slice(0, 4)) edge(p, q, 0.14 + random() * 0.28)
    const key = [x, y, z].join()
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key)!.push(p)
    add(p, random() < 0.036 ? 6 : 1.7)
  }
  for (let i = 0; i < 1800; i++) {
    const p = new THREE.Vector3(
      (random() - 0.5) * 13,
      (random() - 0.5) * 10,
      (random() - 0.5) * 5,
    )
    add(p, random() ** 3 * 1.5)
  }
  // Loose threads extend the wrist into the surrounding space.
  for (let i = 0; i < 52; i++) {
    const phase = random() * tau
    let prev: THREE.Vector3 | undefined
    for (let j = 0; j < 120; j++) {
      const t = j / 119
      const p = new THREE.Vector3(
        Math.cos(phase + 3 * t) * (0.69 + t) + t * t * 3,
        -1.1 - t * 5 + Math.sin(t * 4 + phase) * t,
        0.45 * Math.sin(phase + 5 * t),
      )
      if (prev) edge(p, prev, 0.2 * (1 - t))
      if (random() > 0.5) add(p, random())
      prev = p
    }
  }
  return [
    {
      positions: new Float32Array(edges),
      weights: new Float32Array(alpha),
      fragment: thread,
    },
    {
      positions: new Float32Array(dots),
      weights: new Float32Array(strength),
      fragment: sprite,
    },
  ]
}
function Sculpture({ still }: { still: boolean }) {
  const group = useRef<THREE.Group>(null)
  const buffers = useMemo(weave, [])
  const uniforms = useMemo(
    () => ({ clock: { value: 0 }, scale: { value: 1 } }),
    [],
  )
  useFrame(({ clock, viewport, pointer, size }, dt) => {
    const g = group.current
    if (!g) return
    const t = still ? 0 : clock.elapsedTime
    const fit = Math.min(viewport.width * 0.155, viewport.height * 0.134)
    g.scale.setScalar(fit)
    g.position.set(0, -0.45 * fit, 0)
    g.rotation.z = 0.41 + Math.sin(t * 0.43) * 0.027
    g.rotation.y = THREE.MathUtils.damp(
      g.rotation.y,
      -0.22 + Math.sin(t * 0.42) * 0.24 + (still ? 0 : pointer.x * 0.27),
      4,
      dt,
    )
    g.rotation.x = THREE.MathUtils.damp(
      g.rotation.x,
      0.08 + (still ? 0 : pointer.y * 0.17),
      4,
      dt,
    )
    uniforms.clock.value = t
    uniforms.scale.value =
      viewport.dpr * Math.min(1.45, Math.max(0.8, size.height / 550))
  })
  const parts = buffers.map(({ positions, weights, fragment }) => (
    <>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-energy" args={[weights, 1]} />
      </bufferGeometry>
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertex}
        fragmentShader={fragment}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </>
  ))
  return (
    <group ref={group}>
      <lineSegments>{parts[0]}</lineSegments>
      <points>{parts[1]}</points>
    </group>
  )
}
export const NeuralHand = memo(function NeuralHand({
  onFps,
  onError,
}: {
  onFps: (fps: number) => void
  onError: () => void
}) {
  const still = !!useReducedMotion()
  return (
    <div className="neural-art" aria-hidden="true">
      <SceneErrorBoundary onError={onError}>
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [0, 0, 12], fov: 38 }}
          frameloop={still ? 'demand' : 'always'}
          gl={{ alpha: true, antialias: true }}
        >
          <Sculpture still={still} />
          {!still && <Metrics onFps={onFps} />}
        </Canvas>
      </SceneErrorBoundary>
    </div>
  )
})
