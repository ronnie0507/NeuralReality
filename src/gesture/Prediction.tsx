import { useSyncExternalStore } from 'react'
import { labels, title } from './features'
import type { Recognition, Report } from './recognition'
const pct = (x: number) => (x * 100).toFixed(1) + '%'
type Props = { engine: Recognition }

export function Prediction({ engine, lab = false }: Props & { lab?: boolean }) {
  const state = useSyncExternalStore(engine.subscribe, engine.snapshot)
  const { prediction: p, report } = state
  return (
    <div className="gesture-mode">
      <div className="lab-row">
        <strong>{state.status}</strong>
        <span>{state.frames}/30</span>
      </div>
      {!lab && (
        <div className="take-buttons">
          <button
            aria-pressed={state.manual}
            onClick={() => engine.setManual(true)}
          >
            Manual
          </button>
          <button
            disabled={!report || state.status === 'Inference failed'}
            aria-pressed={!state.manual}
            onClick={() => engine.setManual(false)}
          >
            Gestures
          </button>
        </div>
      )}
      {!report && lab && (
        <p>
          Export your recordings and train locally. Reload after training to
          load the verified model.
        </p>
      )}
      {(report || lab) && (
        <>
          <div className="prediction-line">
            <b>{p ? title(p.label) : 'Waiting for one hand'}</b>
            <span>{p ? pct(p.confidence) : '—'}</span>
            <span>{p ? p.latency.toFixed(1) + ' ms' : '— ms'}</span>
          </div>
          <p>Stable gesture · {state.stable ? title(state.stable) : '—'}</p>
          <p>
            Recent ·{' '}
            {state.history.map((h) => title(h.label)).join(' › ') ||
              'No predictions'}
          </p>
        </>
      )}
      {!lab && !state.manual && (
        <p>
          Point or pinch near an object to select. Fist holds it, an open palm
          releases it, and swipes push it.
        </p>
      )}
    </div>
  )
}

function Chart({
  report,
  metric,
}: {
  report: Report
  metric: 'Loss' | 'Accuracy'
}) {
  const max =
    metric === 'Accuracy'
      ? 1
      : Math.max(
          0.001,
          ...report.history.flatMap((h) => [h.trainLoss, h.validationLoss]),
        )
  return (
    <div>
      <b>{metric}</b>
      <svg viewBox="0 0 320 132" role="img" aria-label={metric + ' by epoch'}>
        <path d="M36 8 V110 H310" stroke="#435570" fill="none" />
        <g fill="#99b7d1" fontSize={10}>
          <text x="2" y="14">
            {max.toFixed(2)}
          </text>
          <text x="20" y="110">
            0
          </text>
          <text x="130" y="126">
            Epoch 1–{report.history.length}
          </text>
        </g>
        {['train', 'validation'].map((split, i) => (
          <polyline
            key={split}
            stroke={i ? '#bc9aff' : '#67e5ff'}
            fill="none"
            strokeWidth="2"
            points={report.history
              .map((h, k) =>
                [
                  36 + (274 * k) / Math.max(1, report.history.length - 1),
                  110 - (h[split + metric] / max) * 102,
                ].join(','),
              )
              .join(' ')}
          />
        ))}
      </svg>
    </div>
  )
}

export function Evaluation({ engine }: Props) {
  const { report } = useSyncExternalStore(engine.subscribe, engine.snapshot)
  if (!report)
    return (
      <section>
        <h2>Model evaluation</h2>
        <p>No verified model or held-out results available.</p>
      </section>
    )
  const { test, sizes } = report
  return (
    <section className="evaluation">
      <h2>Held-out accuracy · {pct(test.accuracy)}</h2>
      <p>
        {report.pilot && 'Small pilot. Accuracy is not reliable. '}
        {sizes.train} training · {sizes.validation} validation · {sizes.test}{' '}
        test clips
      </p>
      <p>
        <span style={{ color: '#67e5ff' }}>Training</span> /{' '}
        <span style={{ color: '#bc9aff' }}>Validation</span>
      </p>
      <div className="lab-grid">
        <Chart report={report} metric="Loss" />
        <Chart report={report} metric="Accuracy" />
      </div>
      <h2>Confusion matrix</h2>
      <p>
        Rows are actual gestures. Columns are predictions. Most frequent errors
        · {test.mostConfused.join(', ') || 'None in this split'}
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Gesture</th>
              {labels.map((l, i) => (
                <th key={l} title={l}>
                  {i + 1}
                </th>
              ))}
              <th>Precision</th>
              <th>Recall</th>
              <th>F1</th>
              <th>Clips</th>
            </tr>
          </thead>
          <tbody>
            {labels.map((l, i) => {
              const m = test.perClass[l]
              return (
                <tr key={l}>
                  <th>
                    {i + 1} · {title(l)}
                  </th>
                  {test.confusion[i].map((v, j) => (
                    <td
                      key={j}
                      style={{ color: i === j ? '#75e5ff' : undefined }}
                    >
                      {v}
                    </td>
                  ))}
                  <td>{pct(m.precision)}</td>
                  <td>{pct(m.recall)}</td>
                  <td>{pct(m.f1)}</td>
                  <td>{m.support}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
