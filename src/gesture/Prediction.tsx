import { useState, useSyncExternalStore } from 'react'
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
        <span>
          {state.frames}/{report?.starter ? report.window : 30}
        </span>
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
          releases it.{!report?.starter && ' Swipe to push it.'}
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
  const [hover, setHover] = useState<number | null>(null)
  const index = hover ?? (report.bestEpoch || report.history.length) - 1
  const value = report.history[index]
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
      <svg
        viewBox="0 0 320 132"
        role="img"
        aria-label={metric + ' by epoch'}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const f = Math.min(
            1,
            Math.max(
              0,
              (((e.clientX - rect.left) / rect.width) * 320 - 36) / 274,
            ),
          )
          setHover(Math.round(f * (report.history.length - 1)))
        }}
        onPointerLeave={() => setHover(null)}
      >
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
      {value && (
        <p>
          Epoch {index + 1} · Train{' '}
          {metric === 'Accuracy'
            ? pct(value.trainAccuracy)
            : value.trainLoss.toFixed(4)}{' '}
          · Validation{' '}
          {metric === 'Accuracy'
            ? pct(value.validationAccuracy)
            : value.validationLoss.toFixed(4)}
        </p>
      )}
    </div>
  )
}

// A missing or partial report should never turn into an evaluation chart.
function hasEvaluation({ history, test, sizes }: Report) {
  if (
    !sizes?.test ||
    !Array.isArray(history) ||
    !history.length ||
    !history.every((h) =>
      [
        'trainLoss',
        'validationLoss',
        'trainAccuracy',
        'validationAccuracy',
      ].every((k) => Number.isFinite(h?.[k])),
    )
  )
    return false
  if (
    !Array.isArray(test?.mostConfused) ||
    !Array.isArray(test.confusion) ||
    test.confusion.length !== labels.length
  )
    return false
  let total = 0,
    correct = 0
  for (const [i, label] of labels.entries()) {
    const row = test.confusion[i],
      m = test.perClass?.[label]
    if (
      !Array.isArray(row) ||
      row.length !== labels.length ||
      !row.every((v) => Number.isInteger(v) && v >= 0)
    )
      return false
    if (
      !m ||
      ![m.precision, m.recall, m.f1].every(
        (v) => Number.isFinite(v) && v >= 0 && v <= 1,
      ) ||
      m.support !== row.reduce((a, b) => a + b, 0)
    )
      return false
    total += m.support
    correct += row[i]
  }
  return (
    total === sizes.test && Math.abs(correct / total - test.accuracy) < 1e-6
  )
}

export function Evaluation({ engine }: Props) {
  const { report } = useSyncExternalStore(engine.subscribe, engine.snapshot)
  if (report?.starter) {
    const total = (counts: Record<string, number>) =>
      Object.values(counts).reduce((a, b) => a + b, 0)
    return (
      <section>
        <h2>Starter LSTM · public landmarks</h2>
        <p>
          Trained on {total(report.trainingImages).toLocaleString()} individual
          hand poses and {total(report.trainingWindows)} short motion windows.
          No independent webcam test score is available. Swipe controls require
          personal training.
        </p>
        <p>
          Use Guided set to collect all seven gestures. Your verified personal
          model takes priority after training and reload.
        </p>
      </section>
    )
  }
  if (!report || !hasEvaluation(report))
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
              {labels.map((l) => (
                <th key={l} title={l}>
                  {title(l)}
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
