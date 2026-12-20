import { useEffect, useRef, useSyncExternalStore } from 'react'
import {
  Activity,
  AudioLines,
  Box,
  Camera,
  Cpu,
  Hand,
  MousePointer2,
  ScanLine,
  X,
} from 'lucide-react'
import type { HandTracking } from '../handTracking'
import type { Recognition } from '../gesture/recognition'
import { title } from '../gesture/features'

export type Signal = { text: string; warning?: boolean }
export type Notify = (text: string, warning?: boolean) => void
type Sensors = { tracker: HandTracking; engine: Recognition }
export function Feedback({
  tracker,
  engine,
  notify,
}: { notify: Notify } & Sensors) {
  const { camera, error, tracking } = useSyncExternalStore(
    tracker.subscribe,
    tracker.getSnapshot,
  )
  const { stable, status } = useSyncExternalStore(
    engine.subscribe,
    engine.snapshot,
  )
  const last = useRef(camera)
  useEffect(() => {
    if (error) notify(error, true)
    else if (camera === 'Live' && last.current !== 'Live')
      notify('Webcam connected')
    else if (camera === 'Off' && last.current === 'Live')
      notify('Webcam stopped')
    last.current = camera
  }, [camera, error, notify])
  useEffect(() => {
    if (tracking === 'Tracking') notify('Hand detected')
  }, [tracking, notify])
  useEffect(() => {
    if (stable && stable !== 'neutral') notify('Gesture · ' + title(stable))
  }, [stable, notify])
  useEffect(() => {
    if (status.includes('failed')) notify(status, true)
  }, [status, notify])
  return null
}
export function SignalStrip({
  tracker,
  engine,
  presenting,
}: { presenting: boolean } & Sensors) {
  const { camera, tracking, frame, fps } = useSyncExternalStore(
    tracker.subscribe,
    tracker.getSnapshot,
  )
  const { prediction } = useSyncExternalStore(engine.subscribe, engine.snapshot)
  return (
    <span className="signal-strip">
      <span className={camera === 'Live' ? 'connected' : ''}>
        <Camera size={14} />
        {camera === 'Live' ? tracking : 'Camera ' + camera.toLowerCase()}
      </span>
      {presenting && camera === 'Live' && fps !== null && (
        <span className="camera-rate">{fps.toFixed(0)} video FPS</span>
      )}
      {(presenting || prediction) && (
        <span>
          <Hand size={14} />
          {prediction
            ? title(prediction.label) +
              ' · ' +
              Math.round(prediction.confidence * 100) +
              '%'
            : frame?.hands.length
              ? frame.hands.length === 1
                ? '1 hand'
                : frame.hands.length + ' hands'
              : 'No gesture'}
        </span>
      )}
    </span>
  )
}
export function Systems({
  tracker,
  engine,
  physics,
  voice,
  fps,
  source,
  close,
}: {
  physics: string
  voice: string
  fps: number | null
  source: string
  close: () => void
} & Sensors) {
  const { camera, tracking, frame } = useSyncExternalStore(
    tracker.subscribe,
    tracker.getSnapshot,
  )
  const { manual, status, prediction, stable, report } = useSyncExternalStore(
    engine.subscribe,
    engine.snapshot,
  )
  const rows = [
    [Camera, 'Webcam', camera],
    [ScanLine, 'Hand tracking', tracking],
    [Cpu, 'Gesture model', status],
    [AudioLines, 'Voice recognition', voice],
    [Box, 'Physics', physics],
    [
      MousePointer2,
      'Input mode',
      [manual ? 'Manual' : 'Gestures', voice === 'Listening' ? 'Voice' : '']
        .filter(Boolean)
        .join(' + '),
    ],
    [Hand, 'Last input', source || '—'],
    [Activity, 'Rendering', fps === null ? '—' : fps + ' FPS'],
  ] as const
  return (
    <aside className="systems" aria-label="AI control center">
      <header>
        <strong>AI control center</strong>
        <button
          className="icon-button"
          onClick={close}
          aria-label="Close control center"
        >
          <X size={17} />
        </button>
      </header>
      <div className="gesture-reading">
        <span>Current prediction</span>
        <strong>
          {prediction ? title(prediction.label) : 'No prediction'}{' '}
          <b>
            {prediction ? Math.round(prediction.confidence * 100) + '%' : '—'}
          </b>
        </strong>
        <div>
          <i style={{ width: (prediction?.confidence ?? 0) * 100 + '%' }} />
        </div>
        <small>
          {stable
            ? 'Stable · ' + title(stable)
            : !report
              ? 'Load a trained model to recognize gestures.'
              : 'Waiting for a stable gesture'}
        </small>
      </div>
      <dl>
        {rows.map(([Icon, label, value]) => (
          <div key={label}>
            <dt>
              <Icon size={15} />
              {label}
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="latencies">
        <div>
          Hand tracking<b>{frame ? frame.latency.toFixed(1) + ' ms' : '—'}</b>
        </div>
        <div>
          LSTM inference
          <b>{prediction ? prediction.latency.toFixed(1) + ' ms' : '—'}</b>
        </div>
      </div>
    </aside>
  )
}
export function HandFocus({ tracker, engine }: Sensors) {
  const { frame } = useSyncExternalStore(tracker.subscribe, tracker.getSnapshot)
  const { stable } = useSyncExternalStore(engine.subscribe, engine.snapshot)
  if (frame?.hands.length !== 1) return null
  const { image } = frame.hands[0]
  const index = image[8],
    thumb = image[4]
  const x = stable === 'pinch' ? (thumb.x + index.x) / 2 : index.x
  const y = stable === 'pinch' ? (thumb.y + index.y) / 2 : index.y
  return (
    <div
      className={'hand-focus' + (stable ? ' detected' : '')}
      style={{
        left: (tracker.mirror ? 1 - x : x) * 100 + '%',
        top: y * 100 + '%',
      }}
    >
      <ScanLine size={18} />
      {stable && <small>{title(stable)}</small>}
    </div>
  )
}
