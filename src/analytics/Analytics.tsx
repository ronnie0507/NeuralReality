import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  Activity,
  AudioLines,
  ChartNoAxesCombined,
  Crosshair,
  History,
  ScanLine,
  Trash2,
} from 'lucide-react'
import { metrics } from './metrics'
import { labels, title } from '../gesture/features'
import { Evaluation } from '../gesture/Prediction'
import type { Recognition } from '../gesture/recognition'
import type { HandTracking } from '../handTracking'
import { CameraPanel } from '../CameraPanel'
import { levels } from '../arena/match'
import './analytics.css'

const tabs = {
  Performance: Activity,
  Gestures: ScanLine,
  Model: ChartNoAxesCombined,
  Voice: AudioLines,
  Arena: Crosshair,
  Sessions: History,
}
const time = (at: number) => new Date(at).toLocaleTimeString()
const date = (at: number) => new Date(at).toLocaleString()
const percent = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(1) + '%' : '—'
const average = (v: number[]) =>
  v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '—'
const score = (v: number) => v.toLocaleString('en-US')
function Facts({ data }: { data: Record<string, number | string> }) {
  return (
    <div className="facts">
      {Object.entries(data).map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  )
}
function Bars({ counts }: { counts: Record<string, number> }) {
  const max = Math.max(1, ...Object.values(counts))
  return (
    <div className="bars">
      {Object.entries(counts).map(([label, n]) => (
        <div key={label} title={label + ' · ' + n}>
          <span>{title(label)}</span>
          <div>
            <i style={{ width: (n * 100) / max + '%' }} />
          </div>
          <b>{n}</b>
        </div>
      ))}
    </div>
  )
}
export function LivePerformance({ tracker }: { tracker: HandTracking }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 750)
    return () => clearInterval(id)
  }, [])
  return (
    <aside className="lab analytics live-performance">
      <Performance tracker={tracker} liveScene />
    </aside>
  )
}
function Performance({
  tracker,
  liveScene = false,
}: {
  tracker: HandTracking
  liveScene?: boolean
}) {
  const { camera, resolution, frame, fps } = tracker.getSnapshot()
  const readings = metrics.session.readings
  const names = {
    fps: 'Render FPS',
    physics: 'Physics step · ms',
    tracking: 'Hand tracking · ms',
    inference: 'LSTM inference · ms',
  }
  const browser =
    navigator.userAgent.match(/Edg\/[\d]+|Firefox\/[\d]+/)?.[0] ??
    navigator.userAgent.match(/Chrome\/[\d]+|Version\/[\d]+/)?.[0] ??
    'Unavailable'
  return (
    <>
      <section>
        <h2>Performance telemetry</h2>
        <p>
          Current page session ·{' '}
          {liveScene
            ? 'Live readings expire after 1.5 seconds.'
            : 'Scenes suspend here. Click the FPS button in the playground or arena for live measurements.'}
        </p>
        <div className="scroll-table">
          <table>
            <thead>
              <tr>
                <th>Measurement</th>
                <th>Current</th>
                <th>Last</th>
                <th>Average</th>
                <th>Peak</th>
                <th>Measured</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(names) as (keyof typeof names)[]).map((key) => {
                const r = readings[key],
                  digits = key === 'physics' ? 3 : 1
                const live =
                  (key === 'tracking' || key === 'inference'
                    ? camera === 'Live'
                    : liveScene) && Date.now() - r.at < 1500
                return (
                  <tr key={key}>
                    <th>{names[key]}</th>
                    <td>{live ? r.value.toFixed(digits) : '—'}</td>
                    <td>{r.n ? r.value.toFixed(digits) : '—'}</td>
                    <td>{r.n ? (r.total / r.n).toFixed(digits) : '—'}</td>
                    <td>{r.n ? r.max.toFixed(digits) : '—'}</td>
                    <td>{r.n ? time(r.at) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Facts
          data={{
            'Physics bodies · last step': metrics.physicsAt
              ? metrics.physicsObjects
              : '—',
            'Detected hands': frame?.hands.length ?? '—',
            'Camera resolution': resolution,
            'Video FPS': fps?.toFixed(1) ?? '—',
          }}
        />
        <p>
          {browser} · {navigator.platform} ·{' '}
          {navigator.hardwareConcurrency || 'Unknown'} logical processors ·{' '}
          {window.innerWidth} × {window.innerHeight} viewport
        </p>
      </section>
    </>
  )
}
function Timeline({ filter }: { filter: string }) {
  const [hover, set] = useState<number | null>(null)
  const rows = metrics.history.timeline
    .filter((r) => !filter || r.label === filter)
    .slice(0, 90)
    .reverse()
  if (!rows.length) return <p>No matching predictions yet.</p>
  const max = Math.max(0.1, ...rows.map((r) => r.latency)),
    last = rows.length - 1
  const x = (i: number) => 42 + (i / Math.max(last, 1)) * 510
  const selected = hover === null ? last : Math.min(last, hover),
    row = rows[selected]
  return (
    <div className="trend">
      <svg
        viewBox="0 0 610 184"
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          set(
            Math.max(
              0,
              Math.round(
                ((((e.clientX - rect.left) / rect.width) * 610 - 42) * last) /
                  510,
              ),
            ),
          )
        }}
        onPointerLeave={() => set(null)}
      >
        {[0, 0.5, 1].map((k) => (
          <g key={k}>
            <line
              x1="42"
              x2="552"
              y1={18 + k * 127}
              y2={18 + k * 127}
              stroke="#293e56"
            />
            <text x="0" y={22 + k * 127}>
              {(1 - k) * 100}%
            </text>
            <text x="558" y={22 + k * 127}>
              {(max * (1 - k)).toFixed(1)} ms
            </text>
          </g>
        ))}
        {['confidence', 'latency'].map((key, i) => (
          <polyline
            key={key}
            stroke={i ? '#b794ff' : '#6ce6ff'}
            strokeWidth="2"
            fill="none"
            points={rows
              .map(
                (r, j) =>
                  x(j) +
                  ',' +
                  (145 - 127 * (i ? r.latency / max : r.confidence)),
              )
              .join(' ')}
          />
        ))}
        <line
          x1={x(selected)}
          x2={x(selected)}
          y1="12"
          y2="145"
          stroke="#e1fcff88"
        />
        <circle
          cx={x(selected)}
          cy={145 - row.confidence * 127}
          fill="#6ce6ff"
          r="4"
        />
        <text x="42" y="169">
          {time(rows[0].at)}
        </text>
        <text x="552" textAnchor="end" y="169">
          {time(rows[last].at)}
        </text>
      </svg>
      <p>
        {time(row.at)} · {title(row.label)} ·{' '}
        <b>{percent(row.confidence, 1)} confidence</b> ·{' '}
        <em>{row.latency.toFixed(2)} ms inference</em>
      </p>
    </div>
  )
}
function Gestures() {
  const [filter, change] = useState('')
  const all = [metrics.session, ...metrics.history.sessions]
  const timeline = metrics.history.timeline
  const transitions = timeline
    .slice(0, -1)
    .filter(
      (r, i) =>
        r.session === timeline[i + 1].session &&
        r.label !== timeline[i + 1].label,
    )
    .slice(0, 7)
  const total = all.reduce((n, s) => n + s.predictions, 0)
  return (
    <>
      <section>
        <h2>Gesture distribution</h2>
        <p>Recent local sessions · predictions below 75% are uncertain</p>
        <Facts
          data={{
            Predictions: total,
            'Mean confidence': percent(
              all.reduce((n, s) => n + s.confidence, 0),
              total,
            ),
            Uncertain: all.reduce((n, s) => n + s.uncertain, 0),
          }}
        />
        <Bars
          counts={Object.fromEntries(
            labels.map((l) => [
              l,
              all.reduce((n, s) => n + (s.classes[l] ?? 0), 0),
            ]),
          )}
        />
      </section>
      <section>
        <div className="lab-row">
          <h2>Prediction timeline</h2>
          <select
            aria-label="Gesture filter"
            value={filter}
            onChange={(e) => change(e.target.value)}
          >
            <option value="">All gestures</option>
            {labels.map((l) => (
              <option key={l} value={l}>
                {title(l)}
              </option>
            ))}
          </select>
        </div>
        <p>Up to 90 local predictions in sequence · hover for details</p>
        <Timeline filter={filter} />
        <h3>Recent transitions</h3>
        {transitions.length ? (
          transitions.map((r) => (
            <p key={r.at}>
              {date(r.at)} · {title(timeline[timeline.indexOf(r) + 1].label)} →{' '}
              {title(r.label)}
            </p>
          ))
        ) : (
          <p>No class changes recorded.</p>
        )}
      </section>
    </>
  )
}
function Voice() {
  const all = [metrics.session, ...metrics.history.sessions]
  const total = all.reduce((n, s) => n + s.voice, 0),
    passed = all.reduce((n, s) => n + s.successful, 0)
  const counts: Record<string, number> = {}
  for (const s of all)
    for (const [k, v] of Object.entries(s.commands))
      counts[k] = (counts[k] ?? 0) + v
  return (
    <>
      <section>
        <h2>Voice commands</h2>
        <p>
          Recent local sessions · failed includes cancelled commands. Unmatched
          speech is excluded from the success rate.
        </p>
        <Facts
          data={{
            Recognized: total,
            Successful: passed,
            Failed: total - passed,
            'Success rate': percent(passed, total),
            Unmatched: all.reduce((n, s) => n + s.unknown, 0),
          }}
        />
        <h3>Most frequent commands</h3>
        {total ? (
          <Bars
            counts={Object.fromEntries(
              Object.entries(counts)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8),
            )}
          />
        ) : (
          <p>No commands yet. Open Voice in the top bar to start.</p>
        )}
      </section>
      <section>
        <h2>Command history</h2>
        <p>Last 60 events · only command names and outcomes are saved</p>
        {metrics.history.commands.map((c, i) => (
          <div className="event-line" key={i}>
            <time>{date(c.at)}</time>
            <b>{c.intent ?? 'Unmatched'}</b>
            <span>
              {c.ok ? 'Executed' : c.intent ? 'Not executed' : 'Ignored'}
            </span>
          </div>
        ))}
      </section>
    </>
  )
}
function Games() {
  const games = metrics.history.games
  return (
    <>
      <section>
        <h2>Neural Strike</h2>
        <p>Completed rounds only · last 100 on this device</p>
        <Facts
          data={{
            Rounds: games.length,
            'Targets destroyed': games.reduce((n, g) => n + g.hits, 0),
            'Mean score': average(games.map((g) => g.score)),
            'High score': games.length
              ? score(Math.max(...games.map((g) => g.score)))
              : '—',
            'Mean accuracy': games.length
              ? average(games.map((g) => g.accuracy)) + '%'
              : '—',
            'Best combo': games.length
              ? Math.max(...games.map((g) => g.best)) + '×'
              : '—',
            'Mean duration': games.length
              ? average(games.map((g) => g.duration)) + ' s'
              : '—',
          }}
        />
        <Bars
          counts={Object.fromEntries(
            Object.keys(levels).map((d) => [
              d,
              games.filter((g) => g.difficulty === d).length,
            ]),
          )}
        />
      </section>
      <section>
        <h2>Round history</h2>
        {!games.length && (
          <p>Finish a 60-second round to see your first result.</p>
        )}
        {games.map((g) => (
          <details key={g.at}>
            <summary>
              {date(g.at)} · {g.difficulty} · {score(g.score)} pts
            </summary>
            <Facts
              data={{
                Hits: g.hits,
                Shots: g.shots,
                Misses: g.misses,
                'Expired targets': g.expired,
                Accuracy: g.accuracy.toFixed(1) + '%',
                'Best combo': g.best + '×',
                Duration: g.duration + ' s',
              }}
            />
          </details>
        ))}
      </section>
    </>
  )
}
function Sessions() {
  return (
    <section>
      <h2>Local sessions</h2>
      <p>Current page and up to 30 previous sessions · saved on this device</p>
      <div className="scroll-table">
        <table>
          <thead>
            <tr>
              <th>Started</th>
              <th>Mean FPS</th>
              <th>Gestures</th>
              <th>Commands</th>
              <th>Rounds</th>
            </tr>
          </thead>
          <tbody>
            {[metrics.session, ...metrics.history.sessions].map((s, i) => (
              <tr key={i}>
                <td>{i ? date(s.started) : 'Current · ' + time(s.started)}</td>
                <td>
                  {s.readings.fps.n
                    ? (s.readings.fps.total / s.readings.fps.n).toFixed(1)
                    : '—'}
                </td>
                <td>{s.predictions}</td>
                <td>{s.voice}</td>
                <td>{s.games}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
export function Analytics({
  engine,
  tracker,
}: {
  engine: Recognition
  tracker: HandTracking
}) {
  const [tab, select] = useState<keyof typeof tabs>('Performance')
  const [, update] = useState(0)
  const [confirm, ask] = useState(false)
  const { status, report } = useSyncExternalStore(
    engine.subscribe,
    engine.snapshot,
  )
  useEffect(() => {
    const id = setInterval(() => update((n) => n + 1), 750)
    return () => clearInterval(id)
  }, [])
  const s = metrics.session
  return (
    <main className="lab analytics">
      <header>
        <div>
          <div className="eyebrow">LOCAL SESSION · {time(s.started)}</div>
          <h1>AI Analytics</h1>
        </div>
        {confirm ? (
          <div className="reset-box">
            <p>
              Clear current and saved analytics? Your dataset and model stay
              intact.
            </p>
            <button onClick={() => ask(false)}>Cancel</button>
            <button
              onClick={() => {
                metrics.reset()
                ask(false)
              }}
            >
              Clear analytics
            </button>
          </div>
        ) : (
          <button onClick={() => ask(true)}>
            <Trash2 size={14} />
            Reset analytics
          </button>
        )}
      </header>
      {metrics.storageError && (
        <p role="alert">
          Local history unavailable. Measurements are shown for this page only.
        </p>
      )}
      <div className="overview-cards">
        {[
          [ScanLine, 'Predictions', s.predictions],
          [
            ChartNoAxesCombined,
            'Mean confidence',
            percent(s.confidence, s.predictions),
          ],
          [AudioLines, 'Voice commands', s.voice],
          [Crosshair, 'Completed games', s.games],
        ].map(([Icon, label, value]) => {
          const Symbol = Icon as typeof Activity
          return (
            <div key={String(label)}>
              <Symbol size={18} />
              <span>{String(label)}</span>
              <strong>{String(value)}</strong>
            </div>
          )
        })}
      </div>
      <nav aria-label="Analytics views">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => {
          const Icon = tabs[k]
          return (
            <button key={k} aria-pressed={tab === k} onClick={() => select(k)}>
              <Icon size={15} />
              {k}
            </button>
          )
        })}
      </nav>
      {tab === 'Performance' && <Performance tracker={tracker} />}
      {tab === 'Gestures' && <Gestures />}
      {tab === 'Voice' && <Voice />}
      {tab === 'Arena' && <Games />}
      {tab === 'Sessions' && <Sessions />}
      {tab === 'Model' && (
        <>
          <section>
            <div className="eyebrow">GESTURE LSTM · {status.toUpperCase()}</div>
            <h2>Model architecture</h2>
            <p>
              Two recurrent layers · 64 hidden units · 32-unit ReLU head ·{' '}
              {report?.starter ? 'five active classes' : 'seven classes'}
            </p>
            <Facts
              data={{
                'Input frames': report?.starter ? report.window : 30,
                'Features per frame': 67,
                'Gesture classes': report?.starter ? 5 : labels.length,
                'Trainable parameters': score(report?.parameters ?? 69639),
              }}
            />
            <p>
              {report
                ? 'Verified run ' + report.run
                : 'Architecture from ml/model.py. No verified results loaded.'}
            </p>
          </section>
          <Evaluation engine={engine} />
        </>
      )}
      <div className="analytics-camera">
        <CameraPanel tracker={tracker} active />
      </div>
    </main>
  )
}
