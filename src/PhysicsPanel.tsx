import { useEffect, useState } from 'react'
import { Euler, Quaternion } from 'three'
import { ArrowUp, Move, Pause, Play, RotateCcw, X } from 'lucide-react'
import {
  impulse,
  type defaults,
  type Phase,
  type SceneObject,
  type Vector,
} from './physics'

export function Transport({
  phase,
  disabled,
  toggle,
  reset,
}: {
  phase: Phase
  disabled: boolean
  toggle: () => void
  reset: () => void
}) {
  return (
    <div className="transport">
      <button onClick={toggle} disabled={disabled}>
        {phase === 'running' ? <Pause size={14} /> : <Play size={14} />}
        {{ ready: 'Start', running: 'Pause', paused: 'Resume' }[phase]}{' '}
        simulation
      </button>
      <button onClick={reset}>
        <RotateCcw size={14} /> Reset
      </button>
    </div>
  )
}

function Slider({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.05,
  unit = '',
  change,
}: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  change: (value: number) => void
}) {
  return (
    <label className="slider">
      {label}
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
      <output>
        {Number(value.toFixed(2))}
        {unit}
      </output>
    </label>
  )
}
export function Parameters({
  settings,
  change,
}: {
  settings: typeof defaults
  change: (key: keyof typeof defaults, value: number) => void
}) {
  return (
    <div className="control-section physics">
      <div className="section-title">
        <span>02</span> WORLD PHYSICS
      </div>
      <Slider
        label="Gravity"
        max={25}
        step={0.01}
        unit=" m/s²"
        value={settings.gravity}
        change={(v) => change('gravity', v)}
      />
      <Slider
        label="Speed"
        min={0.25}
        max={2}
        step={0.25}
        unit="×"
        value={settings.speed}
        change={(v) => change('speed', v)}
      />
      <Slider
        label="Friction"
        value={settings.friction}
        change={(v) => change('friction', v)}
      />
      <Slider
        label="Restitution"
        value={settings.restitution}
        change={(v) => change('restitution', v)}
      />
      <p>Material changes apply to the floor and all objects.</p>
    </div>
  )
}

function Readout({ object }: { object: SceneObject }) {
  const [values, setValues] = useState<string[]>(() => Array(6).fill('—'))
  useEffect(() => {
    function update() {
      const rb = object.body.current
      if (!rb?.isValid()) return
      const p = rb.translation(),
        q = rb.rotation()
      const e = new Euler().setFromQuaternion(
        new Quaternion(q.x, q.y, q.z, q.w),
      )
      const next = [p.x, p.y, p.z]
        .map((n) => n.toFixed(2))
        .concat(
          [e.x, e.y, e.z].map((n) => Math.round((n * 180) / Math.PI) + '°'),
        )
      setValues((prev) => (next.every((v, i) => v === prev[i]) ? prev : next))
    }
    update()
    const timer = setInterval(update, 100)
    return () => clearInterval(timer)
  }, [object.body])
  return (
    <div className="coordinates">
      <span />
      <span>X</span>
      <span>Y</span>
      <span>Z</span>
      <span>Position (m)</span>
      {values.slice(0, 3).map((v, i) => (
        <span key={'p' + i}>{v}</span>
      ))}
      <span>Rotation</span>
      {values.slice(3).map((v, i) => (
        <span key={'r' + i}>{v}</span>
      ))}
    </div>
  )
}

const directions: Record<string, Vector> = {
  '+X': [1, 0, 0],
  '-X': [-1, 0, 0],
  '+Z': [0, 0, 1],
  '-Z': [0, 0, -1],
}
export function Inspector({
  object,
  edit,
  deselect,
  reset,
  run,
  feedback,
}: {
  object: SceneObject
  edit: (key: 'mass' | 'friction' | 'restitution', value: number) => void
  deselect: () => void
  reset: () => void
  feedback: (result: string) => void
  run: () => void
}) {
  const [direction, setDirection] = useState('+X')
  function apply(vector: Vector, action: string) {
    if (impulse(object, vector, run))
      feedback(object.shape + ' #' + object.id + ' · ' + action)
    else feedback('Release the object first')
  }
  return (
    <div className="selected-card">
      <div className="selected-card-top">
        <strong style={{ color: object.color }}>
          {object.shape} #{String(object.id).padStart(2, '0')}
        </strong>
        <button onClick={deselect} aria-label="Deselect">
          <X size={15} />
        </button>
      </div>
      <Readout object={object} />
      <Slider
        label="Mass"
        min={0.5}
        max={5}
        step={0.1}
        unit=" kg"
        value={object.mass}
        change={(v) => edit('mass', v)}
      />
      <Slider
        label="Friction"
        value={object.friction}
        change={(v) => edit('friction', v)}
      />
      <Slider
        label="Restitution"
        value={object.restitution}
        change={(v) => edit('restitution', v)}
      />
      <div className="impulses">
        <button onClick={() => apply([0, 1, 0], 'launched')}>
          <ArrowUp size={13} />
          Launch
        </button>
        <select
          aria-label="Push direction"
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
        >
          {Object.keys(directions).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <button
          onClick={() => apply(directions[direction], 'pushed ' + direction)}
        >
          <Move size={12} />
          Push
        </button>
      </div>
      <button className="reset-position" onClick={reset}>
        <RotateCcw size={12} />
        Reset position
      </button>
    </div>
  )
}
