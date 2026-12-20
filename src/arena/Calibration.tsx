import { useState, useRef, useEffect, useSyncExternalStore } from 'react'
import { HandTracking } from '../handTracking'
import { GestureWindow } from '../gesture/features'
import { Gate } from '../gesture/recognition'
import type { openModel } from '../gesture/runtime'
import {
  adapt,
  aperture,
  fit,
  inputs,
  median,
  palm,
  profileKey,
  readProfile,
  smooth,
  type Pose,
  type Profile,
} from './tuning'
import './calibration.css'

const trainHolds = 6,
  total = 11
type Network = Awaited<ReturnType<typeof openModel>>
export function Calibration() {
  const [tracker] = useState(() => new HandTracking())
  const status = useSyncExternalStore(tracker.subscribe, tracker.getSnapshot)
  const video = useRef<HTMLVideoElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const network = useRef<Network | null>(null)
  const [run, ready] = useState('')
  const [active, setActive] = useState(false)
  const [index, setIndex] = useState(0)
  const [progress, setProgress] = useState(0)
  const [hint, say] = useState('')
  const [result, finish] = useState('')
  const [saved, save] = useState(false)
  const [shots, count] = useState(0)
  const open = index % 2 === 0
  useEffect(() => {
    const ctrl = new AbortController()
    const signal = ctrl.signal
    async function load() {
      const report = await (
        await fetch('/strike-model/manifest.json', {
          signal,
          cache: 'no-store',
        })
      ).json()
      if (
        !report.starter ||
        report.window !== 3 ||
        !/^\d+T\d+Z$/.test(report.run)
      )
        throw Error()
      const model = await fetch(
        '/strike-model/' + report.run + '.onnx?head=1',
        { signal },
      )
      const { openModel } = await import('../gesture/runtime')
      const session = await openModel(await model.arrayBuffer(), 3)
      if (signal.aborted) {
        void session.release()
        return
      }
      network.current = session
      ready(report.run)
      save(!!readProfile(report.run))
    }
    void load().catch(() => {
      if (!signal.aborted)
        finish('Could not load the shooting model. Reload this page to retry.')
    })
    return () => {
      ctrl.abort()
      tracker.stop()
      void network.current?.release()
    }
  }, [tracker])
  useEffect(() => {
    if (!active) return
    let stopped = false,
      busy = false,
      step = 0,
      previous = -Infinity,
      armed = false,
      shotCount = 0,
      firstOpen = 0
    const sequence = new GestureWindow(3)
    const holds: Pose[][] = []
    let hold: Pose[] = []
    let tuned: Profile | undefined
    const gate = new Gate()
    const delays: number[] = []
    function stop(message: string) {
      stopped = true
      tracker.stop()
      setActive(false)
      finish(message)
    }
    function reset() {
      sequence.clear()
      hold = []
      setProgress(0)
      gate.reset()
      firstOpen = 0
      armed = false
    }
    const off = tracker.onFrame(async (frame) => {
      if (stopped || busy) return
      if (frame.timestamp - previous < 28) return
      previous = frame.timestamp
      const n = sequence.push(frame)
      if (!n) {
        reset()
        say('Show one hand, with your wrist and fingertips in view.')
        return
      }
      if (n === 1) {
        hold = []
        gate.reset()
        armed = false
        firstOpen = 0
        setProgress(0)
      }
      if (n < 3) return
      busy = true
      try {
        const aspect = frame.aspect ?? 16 / 9
        const { scores, embedding } = await network.current!.predict(
          sequence.matrix(16 / 9 / aspect),
        )
        if (stopped) return
        if (!embedding || embedding.length !== 32) throw Error()
        const p = frame.hands[0].image
        const gap = aperture(p, aspect)
        const input = inputs(embedding, gap)
        const t = performance.now()
        const isOpen = step % 2 === 0
        const matches = isOpen ? gap > 0.74 : gap < 0.36
        if (tuned) {
          const adjusted = adapt(scores, input, tuned.weights)
          const confidence = Math.max(...adjusted)
          const winner = adjusted.indexOf(confidence)
          const label =
            winner === 0 ? 'open_palm' : winner === 2 ? 'pinch' : 'other'
          if (isOpen && armed && matches && !firstOpen) firstOpen = t
          if (gate.check(label, confidence, t, true, gap)) {
            if (label === 'pinch' && !isOpen) armed = true
            if (label === 'open_palm' && armed && isOpen) {
              if (firstOpen) delays.push(t - firstOpen)
              firstOpen = 0
              armed = false
              shotCount++
              count(shotCount)
            }
          }
        }
        if (!matches) {
          hold = []
          setProgress(0)
          say(
            isOpen
              ? 'Spread all five fingers.'
              : 'Bring your thumb and index tips together.',
          )
          return
        }
        hold.push({ scores, input, gap, t, ...palm(p) })
        const elapsed = t - hold[0].t
        say('Hold steady…')
        setProgress(
          Math.min(100, (100 * elapsed) / 1200, (100 * hold.length) / 10),
        )
        if (elapsed < 1200 || hold.length < 10) return
        // Skip motion at the start of each prompt and never train on the final five holds.
        holds.push(hold.filter((row) => row.t - hold[0].t >= 350))
        hold = []
        step++
        if (step === trainHolds) tuned = fit(run, holds)
        if (step < total) {
          setIndex(step)
          setProgress(0)
          say('')
          return
        }
        const profile = tuned!
        const checks = holds.slice(trainHolds)
        const correct = (custom: boolean) =>
          checks.filter(
            (rows, k) =>
              median(
                rows.map(
                  (r) =>
                    (custom
                      ? adapt(r.scores, r.input, profile.weights)
                      : r.scores)[k % 2 === 0 ? 0 : 2],
                ),
              ) >= 0.75,
          ).length
        const before = correct(false),
          after = correct(true)
        if (after !== 5 || shotCount !== 2) {
          stop(
            'Detected ' +
              shotCount +
              ' of 2 releases and ' +
              after +
              ' of 5 check poses. No changes saved. Try again with your palm facing the camera.',
          )
          return
        }
        const jitter: number[] = [],
          filtered: number[] = []
        for (const rows of checks) {
          let a = { x: rows[0].x * 3.4, y: rows[0].y * 3.2 }
          for (let i = 1; i < rows.length; i++) {
            const row = rows[i],
              prev = rows[i - 1]
            const b = smooth(
              a,
              { x: row.x * 3.4, y: row.y * 3.2 },
              (row.t - prev.t) / 1000,
              profile.radius,
            )
            jitter.push(
              Math.hypot((row.x - prev.x) * 3.4, (row.y - prev.y) * 3.2),
            )
            filtered.push(Math.hypot(b.x - a.x, b.y - a.y))
            a = b
          }
        }
        try {
          localStorage.setItem(profileKey, JSON.stringify(profile))
        } catch {
          stop('Browser storage unavailable. Could not save tuning.')
          return
        }
        save(true)
        const width = (v: number[]) => (median(v) * 50).toFixed(2) + '%'
        const timing =
          delays.length === 2
            ? ' Release recognition after finger separation averaged ' +
              Math.round((delays[0] + delays[1]) / 2) +
              ' ms.'
            : ''
        stop(
          'Saved in this browser. ' +
            shotCount +
            '/2 shots · Check poses ' +
            before +
            '/5 before, ' +
            after +
            '/5 after. Median frame movement in a replay of your holds changed from ' +
            width(jitter) +
            ' to ' +
            width(filtered) +
            ' of the aim range.' +
            timing,
        )
      } catch {
        stop('Inference failed. Reload to retry.')
      } finally {
        busy = false
      }
    })
    const hidden = () => {
      if (document.hidden)
        stop('Camera stopped while this tab was hidden. Restart when ready.')
    }
    document.addEventListener('visibilitychange', hidden)
    const timeout = setTimeout(
      () => stop('Session timed out. Start again when ready.'),
      120000,
    )
    void tracker.start(video.current!, canvas.current!)
    const unsubscribe = tracker.subscribe(() => {
      const error = tracker.getSnapshot().error
      if (error) stop(error)
    })
    return () => {
      stopped = true
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', hidden)
      unsubscribe()
      off()
      tracker.stop()
    }
  }, [active, run, tracker])
  return (
    <main className="tuning">
      <section>
        <div className="eyebrow">
          NEURAL STRIKE　 /　{' '}
          {active
            ? (index < trainHolds ? 'TRAINING' : 'SHOT TEST') +
              '　 ' +
              (index + 1) +
              ' / ' +
              total
            : 'HAND CONTROLS'}
        </div>
        <h1 aria-live="polite">
          {active
            ? open
              ? 'Open your palm'
              : 'Make an OK sign'
            : saved
              ? 'Personal tuning ready'
              : 'Tune your aim'}
        </h1>
        <p>
          {active
            ? open
              ? 'Spread your fingers and face your palm toward the camera.'
              : 'Touch thumb to index finger. Keep the other three fingers up.'
            : 'Hold one hand comfortably near the center. Follow the prompts for about 25 seconds. The last five poses test two shots.'}
        </p>
        <div className="camera-feed mirror" hidden={!active}>
          <video muted playsInline ref={video} />
          <canvas ref={canvas} />
        </div>
        {active && (
          <>
            <progress max={100} value={progress} />
            <p>
              {status.error || hint || 'Keep one hand in frame.'}　
              {status.tracking} · {shots} shots
            </p>
          </>
        )}
        {!active && result && <p role="status">{result}</p>}
        {!active && (
          <p className="privacy">
            Only your model adjustments and aim settings are saved in this
            browser. No video or hand samples are saved.
          </p>
        )}
        <div className="tune-actions">
          {active ? (
            <button
              onClick={() => {
                setActive(false)
                finish('Test stopped. No changes saved.')
              }}
            >
              Stop camera
            </button>
          ) : (
            <>
              <button
                disabled={!run}
                onClick={() => {
                  setActive(true)
                  setIndex(0)
                  setProgress(0)
                  count(0)
                  finish('')
                  say('')
                }}
              >
                {!run
                  ? 'Loading model…'
                  : saved
                    ? 'Retune'
                    : 'Start webcam test'}
              </button>
              <a href="/?strike">Open Neural Strike</a>
              {saved && (
                <button
                  onClick={() => {
                    localStorage.removeItem(profileKey)
                    save(false)
                    finish('Restored starter controls.')
                  }}
                >
                  Reset tuning
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  )
}
