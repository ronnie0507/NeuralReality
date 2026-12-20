import {
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Video, Square, RefreshCw } from 'lucide-react'
import type { HandTracking } from './handTracking'
import { drawHands, handColor } from './handOverlay'

type Props = { tracker: HandTracking }
const options = {
  preview: 'Preview',
  skeleton: 'Skeleton',
  mirror: 'Mirror',
  show3D: '3D hands',
} as const
export function CameraPanel({
  tracker,
  active,
  lab = false,
  autoStart = false,
}: Props & { active: boolean; lab?: boolean; autoStart?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const status = useSyncExternalStore(tracker.subscribe, tracker.getSnapshot)
  const [expanded, expand] = useState(lab)
  const [, refresh] = useReducer((n) => n + 1, 0)
  const live = status.camera === 'Live',
    starting = status.camera === 'Starting'
  useEffect(() => {
    if (lab) {
      tracker.preview = true
      tracker.skeleton = true
      tracker.mirror = true
    }
    if (!active) tracker.stop()
    return tracker.stop
  }, [active, tracker, lab])
  const start = () => {
    expand(true)
    if (video.current && canvas.current)
      void tracker.start(video.current, canvas.current)
  }
  useEffect(() => {
    tracker.toggle = () => {
      if (
        tracker.getSnapshot().camera === 'Live' ||
        tracker.getSnapshot().camera === 'Starting'
      ) {
        tracker.stop()
        return 'Camera stopped'
      }
      start()
      return 'Camera requested'
    }
    const timer = autoStart ? window.setTimeout(start, 0) : undefined
    return () => {
      window.clearTimeout(timer)
      tracker.toggle = undefined
    }
  }, [tracker, autoStart])
  return (
    <section className="camera-panel">
      <div className="camera-heading">
        {lab ? (
          <span>
            {status.camera} · {status.tracking} · Hands{' '}
            {status.frame?.hands.length ?? '—'}
          </span>
        ) : (
          <button onClick={() => expand(!expanded)} aria-expanded={expanded}>
            <Video size={15} /> Hand tracking{' '}
            <span>{expanded ? '−' : '+'}</span>
          </button>
        )}
        {live || starting ? (
          <button className="camera-stop" onClick={tracker.stop}>
            <Square size={11} />
            Stop Camera
          </button>
        ) : (
          <button className="camera-start" onClick={start}>
            Enable Camera
          </button>
        )}
      </div>
      <div hidden={!expanded}>
        <div
          className={'camera-feed' + (tracker.mirror ? ' mirror' : '')}
          hidden={!live || !tracker.preview}
        >
          <video ref={video} playsInline muted />
          <canvas ref={canvas} aria-label="Hand skeleton" />
        </div>
        {!lab && (
          <div className="camera-options">
            {(Object.keys(options) as (keyof typeof options)[]).map((key) => (
              <button
                key={key}
                aria-pressed={tracker[key]}
                onClick={() => {
                  tracker[key] = !tracker[key]
                  if (canvas.current) drawHands(canvas.current, tracker)
                  refresh()
                }}
              >
                {options[key]}
              </button>
            ))}
          </div>
        )}
        <div className="camera-summary">
          <span>Permission · {status.permission}</span>
          <button
            disabled={(!live && status.permission !== 'Granted') || starting}
            onClick={start}
          >
            <RefreshCw size={11} />
            Restart Camera
          </button>
        </div>
        {status.error && <p role="alert">{status.error}</p>}
        {!lab && <Telemetry tracker={tracker} />}
      </div>
    </section>
  )
}
export function Telemetry({ tracker }: Props) {
  const { frame, camera, tracking, resolution, fps } = useSyncExternalStore(
    tracker.subscribe,
    tracker.getSnapshot,
  )
  const side = (name: 'Left' | 'Right') => {
    const hands = frame?.hands.filter((h) => h.handedness === name)
    return (
      <span style={{ color: handColor(name) }}>
        {name}{' '}
        <b>
          {!hands
            ? 'N/A'
            : hands.length
              ? hands
                  .map((h) =>
                    h.confidence === null
                      ? 'Yes'
                      : Math.round(h.confidence * 100) + '%',
                  )
                  .join(', ')
              : 'No'}
        </b>
      </span>
    )
  }
  return (
    <div className="hand-stats">
      <span>
        Camera <b>{camera}</b>
      </span>
      <span>
        Tracking <b>{tracking}</b>
      </span>
      <span>
        Hands <b>{frame?.hands.length ?? 'N/A'}</b>
      </span>
      <span>
        Detector <b>{frame?.delegate ?? 'N/A'}</b>
      </span>
      {side('Left')}
      {side('Right')}
      <span>
        Latency <b>{frame ? frame.latency.toFixed(1) + ' ms' : 'N/A'}</b>
      </span>
      <span>
        Video FPS <b>{fps === null ? 'N/A' : fps.toFixed(1)}</b>
      </span>
      <span>
        Resolution <b>{resolution}</b>
      </span>
    </div>
  )
}
