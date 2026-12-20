import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Download, Trash2, Plus, Circle, Square, ListVideo } from 'lucide-react'
import { CameraPanel } from '../CameraPanel'
import type { HandTracking } from '../handTracking'
import { labels, title, GestureWindow, type Sample } from './features'
import { recordings, exportData } from './dataset'
import './lab.css'
import { Prediction, Evaluation } from './Prediction'
import type { Recognition } from './recognition'

const cues = [
  'Face your palm toward the camera with fingers spread.',
  'Close your fingers into a fist. Keep your wrist visible.',
  'Touch thumb and index fingertips. Curl the other fingers loosely.',
  'Extend only your index finger.',
  'Start on your right. Sweep left once during recording.',
  'Start on your left. Sweep right once during recording.',
  'Rest your hand in view with fingers relaxed and slightly bent.',
]
export function GestureLab({
  tracker,
  engine,
}: {
  tracker: HandTracking
  engine: Recognition
}) {
  const [samples, setSamples] = useState<Sample[]>([])
  const [session, setSession] = useState(() => crypto.randomUUID())
  const [index, choose] = useState(0)
  const [take, record] = useState<{ guided: boolean; count: number } | null>(
    null,
  )
  const [frames, setFrames] = useState(0)
  const [message, info] = useState(
    'Use one hand. Each clip needs 30 consecutive detections.',
  )
  const [available, setAvailable] = useState(false)
  const [saving, setSaving] = useState(false)
  const live = useSyncExternalStore(tracker.subscribe, tracker.getSnapshot)
  const ready = live.frame !== null
  const mounted = useRef(false)
  const busy = !!take || saving
  useEffect(() => {
    mounted.current = true
    let cancelled = false
    recordings('read')
      .then((rows) => {
        if (cancelled) return
        setSamples(
          rows.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
        )
        setAvailable(true)
      })
      .catch(() =>
        info('Browser storage unavailable. Allow site storage to record.'),
      )
    return () => {
      mounted.current = false
      cancelled = true
    }
  }, [])
  useEffect(() => {
    if (!take) return
    if (!ready) {
      record(null)
      setFrames(0)
      info('Camera stopped. Incomplete clip discarded.')
      return
    }
    if (take.count) {
      const timer = setTimeout(
        () => record({ ...take, count: take.count - 1 }),
        1000,
      )
      return () => clearTimeout(timer)
    }
    const sequence = new GestureWindow()
    let finished = false
    return tracker.onFrame((frame) => {
      if (finished) return
      const n = sequence.push(frame)
      setFrames(n)
      if (n === 0) info('Show one hand. Waiting for 30 uninterrupted frames.')
      else if (n === 1) info('Recording • Keep the same hand in view.')
      if (n !== 30) return
      finished = true
      const sample: Sample = {
        id: crypto.randomUUID(),
        session,
        label: labels[index],
        recordedAt: new Date().toISOString(),
        hand: sequence.rows[0].hand,
        timestamps: sequence.rows.map((r) => r.time),
        features: sequence.matrix(),
      }
      setSaving(true)
      record(null)
      setFrames(0)
      recordings('add', sample)
        .then(() => {
          if (!mounted.current) return
          setSamples((prev) => [sample, ...prev])
          if (take.guided && index < 6 && tracker.latest) {
            choose(index + 1)
            record({ guided: true, count: 3 })
            info('Get ready for the next gesture.')
          } else
            info(
              take.guided
                ? 'Set saved. Change position or lighting and start a new session.'
                : title(sample.label) + ' saved on this device.',
            )
        })
        .catch(() =>
          info('Could not save. Export existing clips and check storage.'),
        )
        .finally(() => setSaving(false))
    })
  }, [take, ready, tracker, index, session])
  const counts = labels.map(
    (label) => samples.filter((s) => s.label === label).length,
  )
  const total = counts.reduce((a, b) => a + Math.min(b, 50), 0)
  const sessions = new Set(samples.map((s) => s.session))
  function begin(guided: boolean) {
    if (guided) choose(0)
    info('Get ready. Move when the countdown ends.')
    record({ guided, count: 3 })
  }
  async function remove(s: Sample) {
    try {
      await recordings('delete', s)
      setSamples((all) => all.filter((row) => row.id !== s.id))
      info('Recording deleted.')
    } catch {
      info('Could not delete this recording.')
    }
  }
  return (
    <main className="lab">
      <header>
        <div>
          <div className="eyebrow">SINGLE HAND · 30 FRAMES</div>
          <h1>Gesture Studio</h1>
        </div>
        <button
          disabled={!samples.length || busy}
          onClick={() => exportData(samples)}
        >
          <Download size={15} /> Export dataset ({samples.length})
        </button>
      </header>
      <div className="lab-grid">
        <section className="capture">
          <div className="lab-cue">
            <div>
              <small>
                {take
                  ? take.count
                    ? 'GET READY'
                    : 'RECORDING'
                  : 'CURRENT GESTURE'}
              </small>
              <h2>{title(labels[index])}</h2>
            </div>
            <strong>{take?.count || frames + ' / 30'}</strong>
          </div>
          <progress max={30} value={frames} />
          <p>{cues[index]}</p>
          <CameraPanel tracker={tracker} active lab />
          <p role="status">{message}</p>
          <div className="take-buttons">
            {take ? (
              <button
                className="stop"
                onClick={() => {
                  record(null)
                  setFrames(0)
                  info('Recording stopped. Incomplete clip discarded.')
                }}
              >
                <Square size={14} /> Stop recording
              </button>
            ) : (
              <>
                <button
                  className="primary"
                  disabled={!available || !ready || busy}
                  onClick={() => begin(false)}
                >
                  <Circle size={13} /> Start recording
                </button>
                <button
                  disabled={!available || !ready || busy}
                  onClick={() => begin(true)}
                >
                  <ListVideo size={15} /> Guided set · 7
                </button>
              </>
            )}
          </div>
        </section>
        <section className="dataset">
          <div className="lab-row">
            <h2>Training samples</h2>
            <small>{total} / 350</small>
          </div>
          <progress max={350} value={total} />
          {labels.map((label, i) => (
            <button
              key={label}
              aria-pressed={index === i}
              disabled={busy}
              onClick={() => choose(i)}
            >
              <span>0{i + 1}</span>
              {title(label)}
              <b>{counts[i]} / 50</b>
            </button>
          ))}
          <div className="lab-row">
            <small>
              SESSION {sessions.size + Number(!sessions.has(session))} · CLIPS{' '}
              {samples.filter((s) => s.session === session).length}
            </small>
            <button
              disabled={busy || !sessions.has(session)}
              onClick={() => {
                setSession(crypto.randomUUID())
                info('New session. Vary lighting, distance, speed or angle.')
              }}
            >
              <Plus size={13} /> New session
            </button>
          </div>
          <p>
            Record every gesture in at least three separate sessions. Vary
            distance, angle, speed and lighting. Aim for 50–100 clips per
            gesture.
          </p>
        </section>
      </div>
      <section>
        <h2>Live recognition</h2>
        <Prediction engine={engine} lab />
      </section>
      <section>
        <h2>Recordings · {samples.length}</h2>
        <p>
          Saved in this browser on this device. Export before clearing site
          data. Only landmarks and recording details are saved.
        </p>
        <div className="clips">
          {samples.map((s) => (
            <div className="lab-row" key={s.id}>
              <b>{title(s.label)}</b>
              <span>
                {s.hand} · {s.session.slice(0, 6)}
              </span>
              <time>{new Date(s.recordedAt).toLocaleString()}</time>
              <button
                disabled={busy}
                aria-label={'Delete ' + s.label + ' ' + s.id}
                onClick={() => remove(s)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </section>
      <Evaluation engine={engine} />
    </main>
  )
}
