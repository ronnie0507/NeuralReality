import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
  type PointerEvent,
} from 'react'
import {
  Crosshair,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  Play,
  Hand,
} from 'lucide-react'
import { CameraPanel } from '../CameraPanel'
import { metrics } from '../analytics/metrics'
import type { Recognition } from '../gesture/recognition'
import type { HandTracking } from '../handTracking'
import type { Intent } from '../voice/commands'
import { palm, smooth } from './tuning'
import { Field } from './Field'
import {
  Match,
  levels,
  values,
  colors,
  type Difficulty,
  type Kind,
} from './match'
import './arena.css'

type Props = {
  engine: Recognition
  tracker: HandTracking
  commands: RefObject<((intent: Intent) => string) | null>
  exit: () => void
  input: (source: string) => void
  onPhase: (phase: string) => void
  onFps: (n: number) => void
}
export function Arena({
  engine,
  tracker,
  commands,
  exit,
  input,
  onPhase,
  onFps,
}: Props) {
  const [game] = useState(() => new Match())
  const s = useSyncExternalStore(game.subscribe, game.snapshot)
  const model = useSyncExternalStore(engine.subscribe, engine.snapshot)
  const [sound, audio] = useState(true)
  const [ready, setReady] = useState(false)
  const [error, fail] = useState(false)
  useEffect(
    () =>
      onPhase(
        error
          ? 'Unavailable'
          : !ready
            ? 'Loading'
            : s.phase.replace('_', ' ').toLowerCase(),
      ),
    [onPhase, error, ready, s.phase],
  )
  const [hands, enable] = useState(false)
  const [camera, expand] = useState(false)
  const cursor = useRef<HTMLDivElement>(null)
  const aim = useRef({ x: 0, y: 0 })
  const failed = useCallback(() => {
    game.pause()
    enable(false)
    expand(false)
    fail(true)
  }, [game])
  const loaded = useCallback(() => setReady(true), [])
  const playing = s.phase === 'PLAYING',
    paused = s.phase === 'PAUSED',
    intro = s.phase === 'READY'
  const available = !!model.report && model.status !== 'Inference failed'
  function toggleHands() {
    enable(!hands)
    expand(!hands)
  }
  function move(x: number, y: number) {
    x = Math.max(-1, Math.min(1, x))
    y = Math.max(-1, Math.min(1, y))
    aim.current = { x, y }
    if (cursor.current) {
      cursor.current.style.left = (x + 1) * 50 + '%'
      cursor.current.style.top = (1 - y) * 50 + '%'
    }
  }
  function point(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    move(
      (2 * (e.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (e.clientY - rect.top)) / rect.height,
    )
  }
  function launch(offset = 0) {
    const { x, y } = aim.current
    return game.fire(Math.max(-1, Math.min(1, x + offset)), y)
  }
  useEffect(() => {
    game.onComplete = (result) => metrics.complete(result)
    return () => {
      game.onComplete = undefined
      game.dispose()
    }
  }, [game])
  useEffect(() => {
    function command(intent: Intent) {
      switch (intent) {
        case 'Start game':
          return game.snapshot().phase === 'READY' ||
            game.snapshot().phase === 'GAME_OVER'
            ? game.start()
            : 'Game already active'
        case 'Pause game':
          return game.pause()
        case 'Resume game':
          return game.resume()
        case 'Restart game':
          return game.start()
        case 'Exit game':
          exit()
          return 'Game closed'
        default:
          return 'Unknown game command'
      }
    }
    commands.current = command
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        document.querySelector('.voice-confirm')
      )
        return
      if ((e.target as HTMLElement).matches('input,textarea,select')) return
      const phase = game.snapshot().phase
      if (e.code === 'KeyR') game.start()
      else if (e.code === 'Escape') {
        if (phase === 'PLAYING') game.pause()
        else exit()
      } else if (
        e.code === 'KeyP' ||
        (e.code === 'Space' && !(e.target as HTMLElement).closest('button'))
      ) {
        if (phase === 'PAUSED') game.resume()
        else game.pause()
      } else return
      input('Keyboard')
      e.preventDefault()
    }
    const hidden = () => {
      if (document.hidden) game.pause()
    }
    window.addEventListener('keydown', key)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      commands.current = null
      window.removeEventListener('keydown', key)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [game, commands, exit, input])
  useEffect(() => {
    if (!hands || !available) return
    engine.setManual(false, true)
    let target: { x: number; y: number } | null = null
    let last = 0,
      animation = 0
    // Interpolate between camera frames. Use the displayed position for hit tests.
    function follow(now: number) {
      animation = 0
      if (!target) return
      const dt = (now - last) / 1000
      last = now
      const next = smooth(
        aim.current,
        target,
        dt,
        engine.profile?.radius ?? 0.004,
      )
      if (
        next === aim.current ||
        (Math.hypot(next.x - aim.current.x, next.y - aim.current.y) < 0.0001 &&
          dt > 0)
      )
        return
      move(next.x, next.y)
      animation = requestAnimationFrame(follow)
    }
    const off = tracker.onFrame((frame) => {
      if (frame.hands.length !== 1 || !playing) {
        target = null
        return
      }
      // The index fingertip folds during a pinch. Anchor aim to the knuckles.
      const { x, y } = palm(frame.hands[0].image)
      const clamp = (v: number) => Math.max(-1, Math.min(1, v))
      target = {
        x: clamp((x - 0.5) * (tracker.mirror ? -3.4 : 3.4)),
        y: clamp((0.5 - y) * 3.2),
      }
      if (!animation) {
        last = performance.now()
        animation = requestAnimationFrame(follow)
      }
    })
    engine.action = (label) => {
      if (!label || game.snapshot().phase !== 'PLAYING') {
        game.armed = false
        cursor.current?.classList.remove('armed')
        return
      }
      if (label === 'pinch') game.armed = true
      else if (label === 'open_palm' && game.armed) {
        launch()
        game.armed = false
      } else if (label === 'swipe_left' || label === 'swipe_right') {
        launch(label === 'swipe_left' ? -0.15 : 0.15)
        game.armed = false
      } else return
      cursor.current?.classList.toggle('armed', game.armed)
      input('Gesture')
    }
    return () => {
      off()
      cancelAnimationFrame(animation)
      engine.setManual(true)
      engine.action = () => {}
    }
  }, [tracker, engine, hands, game, input, available, playing])
  useEffect(() => {
    if (playing) expand(false)
    else cursor.current?.classList.remove('armed')
  }, [playing])
  const result = s.result
  return (
    <main className="arena">
      <header className="arena-bar">
        <div className="strike-brand">
          <Crosshair size={21} /> NEURAL <span>STRIKE</span>
        </div>
        <span className="difficulty">{s.difficulty}</span>
        <div className="arena-tools">
          <button
            title={sound ? 'Mute sounds' : 'Enable sounds'}
            aria-label={sound ? 'Mute sounds' : 'Enable sounds'}
            onClick={() => {
              game.sound = !sound
              audio(!sound)
              game.enableAudio()
            }}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            disabled={!playing && !paused}
            aria-label={paused ? 'Resume game' : 'Pause game'}
            title="Pause / resume (P)"
            onClick={() => (paused ? game.resume() : game.pause())}
          >
            {paused ? <Play /> : <Pause />}
          </button>
          <button
            disabled={!ready || intro}
            aria-label="Restart game"
            title="Restart (R)"
            onClick={() => game.start()}
          >
            <RotateCcw />
          </button>
          <button aria-label="Exit game" title="Exit" onClick={exit}>
            <X />
          </button>
        </div>
      </header>
      <div className="range">
        <Field game={game} loaded={loaded} failed={failed} onFps={onFps} />
        {!intro && !result && (
          <div className="match-stats">
            <div>
              Score
              <strong key={s.score}>{s.score.toLocaleString('en-US')}</strong>
            </div>
            <div>
              Combo<strong>{s.combo}×</strong>
            </div>
            <div className={s.time <= 10 ? 'urgent' : ''}>
              Time
              <strong>
                {s.time === 60
                  ? '1:00'
                  : '0:' + String(s.time).padStart(2, '0')}
              </strong>
            </div>
            <div>
              Targets left<strong>{s.targets.length}</strong>
            </div>
            <div>
              Hits / shots
              <strong>
                {s.hits} / {s.shots}
              </strong>
            </div>
          </div>
        )}
        <div
          className="aim-zone"
          hidden={!playing || error}
          onPointerMove={(e) => {
            if (!hands || tracker.latest?.hands.length !== 1) point(e)
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            point(e)
            if (launch()) input('Mouse')
          }}
        >
          <div ref={cursor} className="reticle">
            <Crosshair size={32} />
          </div>
        </div>
        {intro && !error && (
          <section className="brief">
            <div className="eyebrow">GAME ARENA / 60 SECOND CHALLENGE</div>
            <h1>
              NEURAL
              <br />
              <em>STRIKE</em>
            </h1>
            <p>
              {hands
                ? 'Move one hand to aim. Touch thumb to index in an OK sign with three fingers up. When the crosshair turns gold, open your palm to fire.'
                : 'Aim with your mouse and click to fire. Lead moving targets slightly. Each hit raises your multiplier up to 5×. A missed shot resets it.'}
            </p>
            <div className="target-key">
              {(Object.keys(values) as Kind[]).map((k) => (
                <span key={k} style={{ color: colors[k] }}>
                  ◉ {k} +{values[k]}
                </span>
              ))}
            </div>
            <div className="levels">
              {(Object.keys(levels) as Difficulty[]).map((d) => (
                <button
                  key={d}
                  aria-pressed={s.difficulty === d}
                  onClick={() => game.choose(d)}
                >
                  {d}
                </button>
              ))}
            </div>
            <button
              className="play"
              disabled={!ready}
              onClick={() => game.start()}
            >
              <Play size={16} />
              {ready ? 'Start game' : 'Loading arena…'}
            </button>
            {available && (
              <button className="hand-start" onClick={toggleHands}>
                <Hand size={16} />
                {hands ? 'Switch to mouse' : 'Enable hand controls'}
              </button>
            )}
            {model.report?.starter && available && (
              <a href="/?calibrate" className="tune-link">
                {engine.profile
                  ? 'Personal tuning active · Retune'
                  : 'Calibrate aim & shooting'}
              </a>
            )}
          </section>
        )}
        {s.phase === 'COUNTDOWN' && (
          <div className="countdown" key={s.countdown}>
            {s.countdown}
          </div>
        )}
        {error && (
          <div className="end-screen">
            <div>
              <h2>Arena interrupted</h2>
              <p>Hand controls are off. Your tuning is saved separately.</p>
              <button
                className="play"
                onClick={() => location.assign('/?strike')}
              >
                Reload arena
              </button>
            </div>
          </div>
        )}
        {paused && !error && (
          <div className="end-screen">
            <div>
              <small>NEURAL STRIKE</small>
              <h2>Paused</h2>
              <button className="play" onClick={() => game.resume()}>
                Continue
              </button>
            </div>
          </div>
        )}
        {result && (
          <div className="end-screen">
            <div>
              <small>ROUND COMPLETE · {result.duration}s</small>
              <h2>{result.score.toLocaleString('en-US')} pts</h2>
              <div className="results">
                {Object.entries({
                  'Targets destroyed': result.hits,
                  'Missed targets': result.expired,
                  Shots: result.shots,
                  'Missed shots': result.misses,
                  'Hit accuracy': result.accuracy.toFixed(1) + '%',
                  'Best combo': result.best + '×',
                }).map(([key, value]) => (
                  <span key={key}>
                    {key}
                    <b>{value}</b>
                  </span>
                ))}
              </div>
              <button className="play" onClick={() => game.start()}>
                Play again
              </button>
              <button onClick={exit}>Exit</button>
            </div>
          </div>
        )}
      </div>
      <footer className="arena-foot">
        <span>
          {hands ? 'Pinch · Arm　 Open · Fire' : 'Click · Fire'}　 P · Pause　 R
          · Restart　 Esc · Pause / exit
        </span>
        {available && !error ? (
          <button aria-pressed={hands} onClick={toggleHands}>
            <Hand size={14} />
            {hands
              ? 'Gestures · ' +
                (model.stable?.replaceAll('_', ' ') ?? 'Waiting')
              : 'Use gestures'}
          </button>
        ) : (
          <span>
            {error
              ? 'Round interrupted'
              : 'Mouse mode · Gestures unavailable (' + model.status + ')'}
          </span>
        )}
        {hands && available && (
          <button onClick={() => expand(!camera)}>Camera</button>
        )}
      </footer>
      {hands && available && (
        <aside className="arena-camera" hidden={!camera}>
          <p>
            Move your hand to aim. Pinch to arm, then open your palm to fire.
            {!model.report?.starter && ' Swipe for a directional shot.'}
          </p>
          <CameraPanel tracker={tracker} active autoStart />
          <button onClick={() => expand(false)}>Hide panel</button>
        </aside>
      )}
    </main>
  )
}
