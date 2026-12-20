import { useCallback, useEffect, useRef, useState } from 'react'
import { Home } from './experience/Home'
import {
  Systems,
  HandFocus,
  Feedback,
  SignalStrip,
  type Signal,
} from './experience/Systems'
import {
  Activity,
  Box,
  SlidersHorizontal,
  MonitorPlay,
  Minimize2,
  PanelRight,
  CircleHelp,
  Crosshair,
  Expand,
  Grid3X3,
  LayoutDashboard,
  Maximize2,
  MousePointer2,
  Orbit,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  WandSparkles,
} from 'lucide-react'
import { CameraPanel, Telemetry } from './CameraPanel'
import { HandTracking } from './handTracking'
import SceneCanvas from './Scene'
import { GestureLab } from './gesture/GestureLab'
import { VoicePanel } from './voice/VoicePanel'
import { metrics } from './analytics/metrics'
import { Analytics, LivePerformance } from './analytics/Analytics'
import { Arena } from './arena/Arena'
import { navigation, type Intent } from './voice/commands'
import { Recognition } from './gesture/recognition'
import { Prediction } from './gesture/Prediction'
import { Transport, Inspector, Parameters } from './PhysicsPanel'
import {
  initialObjects,
  impulse,
  defaults,
  resetBody,
  spawnObject,
  type Shape,
  type Phase,
  type SceneObject,
} from './physics'

const nav = [
  { page: 'Home', label: 'Home', icon: LayoutDashboard },
  { page: '3D Playground', label: 'Playground', icon: Orbit },
  { page: 'Gesture Lab', label: 'Gesture Studio', icon: WandSparkles },
  { page: 'Game Arena', label: 'Neural Strike', icon: Crosshair },
  { page: 'AI Analytics', label: 'AI Analytics', icon: Activity },
]
const MAX_OBJECTS = 24
const shapeNames: Record<Shape, string> = {
  cube: 'Cube',
  sphere: 'Sphere',
  torus: 'Torus',
}

export default function App() {
  const [voiceEnabled, enableVoice] = useState(() => {
    try {
      return localStorage.getItem('nr.voice') !== 'off'
    } catch {
      return true
    }
  })
  const [source, input] = useState('')
  const gameCommand = useRef<((intent: Intent) => string) | null>(null)
  const [tracker] = useState(() => new HandTracking())
  useEffect(() => metrics.attach(), [])
  useEffect(
    () =>
      tracker.onFrame((frame) => metrics.measure('tracking', frame.latency)),
    [tracker],
  )
  const [engine] = useState(() => new Recognition())
  useEffect(() => engine.connect(tracker), [engine, tracker])
  const [page, setPage] = useState(
    new URLSearchParams(location.search).has('strike') ? 'Game Arena' : 'Home',
  )
  const [voiceOpen, showVoice] = useState(false)
  const [voiceStatus, setVoiceStatus] = useState('Off')
  const [arenaPhase, arenaStatus] = useState('Loading')
  const [systems, showSystems] = useState(false)
  const [presenting, present] = useState(false)
  const [drawer, showDrawer] = useState(false)
  const [notice, message] = useState<Signal | null>(null)
  const notify = useCallback(
    (text: string, warning = false) => message({ text, warning }),
    [],
  )
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => message(null), notice.warning ? 5000 : 2400)
    return () => clearTimeout(id)
  }, [notice])
  // Retain the mounted Rapier world across navigation, but don't initialize it on Home.
  const [visited, keep] = useState(false)
  const run = useCallback(() => setPhase('running'), [])
  const gestureInput = useCallback(() => input('Gesture'), [])
  const failed = useCallback(() => {
    setSceneError(true)
    notify('The 3D scene is unavailable', true)
  }, [notify])
  const [objects, setObjects] = useState<SceneObject[]>(initialObjects)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const active = page === '3D Playground'
  const arena = page === 'Game Arena'
  const leaveGame = useCallback(() => setPage('3D Playground'), [])
  useEffect(() => {
    if (!active) engine.setManual(true)
  }, [active, engine])
  const [phase, setPhase] = useState<Phase>('ready')
  const [settings, setSettings] = useState(defaults)
  const [generation, setGeneration] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const ready = useCallback(() => setLoaded(true), [])
  const [rotating, setRotating] = useState(true)
  const [grid, setGrid] = useState(true)
  const [liveStats, toggleStats] = useState(false)
  const [fps, setFps] = useState<number | null>(null)
  const [sceneError, setSceneError] = useState(false)
  useEffect(() => {
    if (active) keep(true)
    setFps(null)
    toggleStats(false)
    showSystems(false)
    setMobileNav(false)
    showDrawer(false)
    if (!arena) arenaStatus('Loading')
  }, [page, arena, active])
  const physics = arena
    ? 'Arena · ' + arenaPhase
    : sceneError
      ? 'Unavailable'
      : !active
        ? visited
          ? 'Suspended'
          : 'Idle'
        : !loaded
          ? 'Loading'
          : phase
  const [mobileNav, setMobileNav] = useState(false)
  const shellRef = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const nextId = useRef(4)
  const selected = objects.find((o) => o.id === selectedId)
  useEffect(() => {
    if (selectedId !== null)
      panel.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [selectedId])

  const spawn = (shape: Shape) => {
    if (objects.length >= MAX_OBJECTS) return
    const id = nextId.current++
    setObjects((current) => [
      ...current,
      spawnObject(current, id, shape, settings),
    ])
    setSelectedId(id)
    setPage('3D Playground')
  }
  const removeSelected = () => {
    if (selectedId !== null) {
      notify('Object removed')
      setObjects((current) => current.filter((o) => o.id !== selectedId))
      setSelectedId(null)
    }
  }
  function clearObjects() {
    notify('Scene cleared')
    setObjects([])
    setSelectedId(null)
  }
  const reset = () => {
    notify('Scene reset')
    setObjects(initialObjects())
    setGeneration((n) => n + 1)
    setSelectedId(null)
    setGrid(true)
    setRotating(true)
    setPhase('ready')
    setSettings(defaults)
  }
  function changeSetting(key: keyof typeof defaults, value: number) {
    setSettings((current) => ({ ...current, [key]: value }))
    if (key === 'friction' || key === 'restitution')
      setObjects((current) => current.map((o) => ({ ...o, [key]: value })))
  }
  function dispatch(intent: Intent, method = 'Voice') {
    const done = (result: string) => {
      input(method)
      return { message: result, ok: true }
    }
    if (navigation.includes(intent)) {
      setPage(intent)
      setMobileNav(false)
      return done(
        'Opened ' + (nav.find((n) => n.page === intent)?.label ?? intent),
      )
    }
    if (intent === 'Toggle camera') {
      if (!tracker.toggle) return 'Open the playground or Gesture Studio first'
      return done(tracker.toggle())
    }
    if (intent.endsWith(' game')) {
      if (!gameCommand.current) return 'Open Game Arena first'
      const response = gameCommand.current(intent)
      return [
        'Game paused',
        'Game resumed',
        'Game closed',
        'Countdown started',
      ].includes(response)
        ? done(response)
        : response
    }
    if (!active) return 'Enter the playground first'
    if (!loaded || sceneError) return 'Scene is unavailable'
    switch (intent) {
      case 'Spawn cube':
      case 'Spawn sphere':
      case 'Spawn torus':
        if (objects.length >= MAX_OBJECTS) return 'Object limit reached'
        spawn(intent.slice(6) as Shape)
        return done('Object added')
      case 'Delete selected object':
        if (!selected) return 'Select an object first'
        removeSelected()
        return done('Removed ' + selected.shape + ' #' + selected.id)
      case 'Clear all objects':
        clearObjects()
        return done('Scene cleared')
      case 'Reset scene':
        reset()
        return done('Scene restored')
      case 'Pause simulation':
        setPhase('paused')
        return done('Paused')
      case 'Resume simulation':
        setPhase('running')
        return done('Running')
      case 'Increase gravity':
      case 'Decrease gravity': {
        const gravity = Math.min(
          25,
          Math.max(
            0,
            settings.gravity + (intent === 'Increase gravity' ? 1 : -1),
          ),
        )
        changeSetting('gravity', gravity)
        return done(gravity.toFixed(2) + ' m/s²')
      }
      case 'Launch selected object':
        if (!selected) return 'Select an object first'
        return impulse(selected, [0, 1, 0], () => setPhase('running'))
          ? done('Launched')
          : 'Release the held object first'
      default:
        return 'Command unavailable'
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        active &&
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(
          (e.target as HTMLElement).tagName,
        )
      )
        removeSelected()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, active])
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await shellRef.current?.requestFullscreen()
    } catch {
      notify('Fullscreen blocked by this browser', true)
    }
  }

  function go(next: string) {
    if (next === 'Voice') {
      showSystems(false)
      showVoice(true)
      return
    }
    setPage(next)
    setMobileNav(false)
  }
  function presentation() {
    if (presenting) {
      present(false)
      showDrawer(false)
      if (document.fullscreenElement) void fullscreen()
      return
    }
    if (page === 'Home' || page === 'Settings') go('3D Playground')
    present(true)
    showDrawer(false)
    showSystems(false)
    setMobileNav(false)
    if (!document.fullscreenElement) void fullscreen()
  }
  useEffect(() => {
    const changed = () => {
      if (!document.fullscreenElement) {
        showDrawer(false)
        present(false)
      }
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (systems || mobileNav || drawer || voiceOpen) {
        e.preventDefault()
        showSystems(false)
        setMobileNav(false)
        showDrawer(false)
      } else if (presenting) {
        e.preventDefault()
        present(false)
        if (document.fullscreenElement) void document.exitFullscreen()
      }
    }
    document.addEventListener('fullscreenchange', changed)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      window.removeEventListener('keydown', escape, true)
    }
  }, [systems, mobileNav, drawer, voiceOpen, presenting])
  return (
    <div
      className={
        'app-shell studio' +
        (presenting ? ' presenting' : '') +
        (drawer ? ' drawer-open' : '')
      }
      ref={shellRef}
      onClickCapture={(e) => {
        if (
          (e.target as Element).closest(
            '.workspace, .arena, .lab:not(.live-performance)',
          )
        )
          input(e.detail === 0 ? 'Keyboard' : 'Mouse')
      }}
    >
      <Feedback tracker={tracker} engine={engine} notify={notify} />
      <div className="main-column">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            onClick={() => setMobileNav(!mobileNav)}
            aria-expanded={mobileNav}
            aria-label="Open navigation"
          >
            <Grid3X3 size={18} />
          </button>
          <button
            className="wordmark"
            onClick={() => {
              if (presenting) presentation()
              go('Home')
            }}
            aria-label="Neural Reality home"
          >
            <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <defs>
                <linearGradient id="mark" x1="0" y1="0" x2="1" y2="1">
                  <stop stopColor="#5ffaff" />
                  <stop offset=".55" stopColor="#458eff" />
                  <stop offset="1" stopColor="#ae68ff" />
                </linearGradient>
              </defs>
              <path
                d="M5 29V11L12 7 28 26V12L35 8V29L28 33 12 14V25Z"
                stroke="url(#mark)"
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              <circle cx="5" cy="29" r="3" fill="#63f4ff" />
              <circle cx="35" cy="8" r="3" fill="#a795ff" />
            </svg>
            <span>
              NEURAL <b>REALITY</b>
            </span>
          </button>
          {mobileNav && (
            <button
              className="menu-dismiss"
              aria-label="Close navigation"
              onClick={() => setMobileNav(false)}
            />
          )}
          <nav
            aria-label="Main navigation"
            className={'site-nav' + (mobileNav ? ' expanded' : '')}
          >
            {nav.map(({ page: dest, label, icon: Icon }) => (
              <button
                key={dest}
                aria-current={page === dest ? 'page' : undefined}
                onClick={() => go(dest)}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </nav>
          {presenting && (
            <SignalStrip tracker={tracker} engine={engine} presenting />
          )}
          <div className="topbar-actions">
            {presenting && (
              <button
                className="icon-button game-shortcut"
                onClick={() => go(arena ? '3D Playground' : 'Game Arena')}
                aria-label={arena ? 'Playground' : 'Neural Strike'}
                title={arena ? 'Playground' : 'Neural Strike'}
              >
                {arena ? <Orbit size={19} /> : <Crosshair size={19} />}
              </button>
            )}
            {presenting && active && (
              <button
                className="icon-button"
                aria-label="Scene controls"
                aria-expanded={drawer}
                title="Scene controls"
                onClick={() => showDrawer(!drawer)}
              >
                <PanelRight size={18} />
              </button>
            )}
            <VoicePanel
              open={voiceOpen}
              show={showVoice}
              notify={notify}
              onStatus={setVoiceStatus}
              page={page}
              enabled={voiceEnabled}
              context={[
                page,
                selectedId,
                generation,
                ...objects.map((o) => o.id),
              ].join(':')}
              dispatch={dispatch}
            />
            <button
              className="icon-button center-trigger"
              title="AI control center"
              aria-label="AI control center"
              aria-expanded={systems}
              onClick={() => showSystems(!systems)}
            >
              <SlidersHorizontal size={18} />
            </button>
            <button
              className="icon-button present-button"
              title={presenting ? 'Exit presentation' : 'Presentation mode'}
              aria-label={
                presenting ? 'Exit presentation' : 'Presentation mode'
              }
              onClick={presentation}
            >
              {presenting ? <Minimize2 size={18} /> : <MonitorPlay size={19} />}
            </button>
            {!presenting && (
              <>
                <button
                  className="icon-button fullscreen-button"
                  onClick={fullscreen}
                  title="Toggle fullscreen"
                  aria-label="Toggle fullscreen"
                >
                  <Maximize2 size={17} />
                </button>
                <button
                  className="icon-button"
                  onClick={() => go('Settings')}
                  title="Settings"
                  aria-label="Settings"
                >
                  <Settings size={18} />
                </button>
              </>
            )}
          </div>
        </header>
        {systems && (
          <>
            <button
              className="dismiss-systems"
              aria-label="Dismiss control center"
              onClick={() => showSystems(false)}
            />
            <Systems
              engine={engine}
              tracker={tracker}
              physics={physics}
              voice={voiceStatus}
              source={source}
              fps={fps}
              close={() => showSystems(false)}
            />
          </>
        )}
        {notice && (
          <div
            className={'feedback' + (notice.warning ? ' warning' : '')}
            role={notice.warning ? 'alert' : 'status'}
          >
            <Activity size={16} />
            {notice.text}
          </div>
        )}
        {page === 'Home' && (
          <Home go={go} present={presentation} onFps={setFps} />
        )}
        {(active || visited) && (
          <main
            className="workspace"
            style={active ? undefined : { display: 'none' }}
          >
            <section className="viewport-section">
              <div className="viewport-heading">
                <div>
                  <div className="eyebrow">
                    <span className="eyebrow-line" /> LIVE ENVIRONMENT{' '}
                  </div>
                  <h1>3D Playground</h1>
                  <p>Shape your space. Explore every angle.</p>
                </div>
                <div className="viewport-heading-actions">
                  <span className={'live-pill ' + phase}>
                    <span className="online-dot" />{' '}
                    {sceneError
                      ? 'UNAVAILABLE'
                      : !loaded
                        ? 'LOADING'
                        : {
                            ready: 'READY',
                            paused: 'PAUSED',
                            running: 'RUNNING',
                          }[phase]}
                  </span>
                  <button
                    className="icon-button square"
                    onClick={fullscreen}
                    title="Fullscreen"
                    aria-label="Fullscreen"
                  >
                    <Expand size={17} />
                  </button>
                </div>
              </div>
              <div className="scene-card">
                <div className="scene-overlay-top">
                  <span>
                    <span className="online-dot" />{' '}
                    {sceneError
                      ? 'UNAVAILABLE'
                      : loaded
                        ? 'REALTIME RENDERING'
                        : 'INITIALIZING'}
                  </span>
                  <span>
                    {selected
                      ? shapeNames[selected.shape] +
                        ' #' +
                        selected.id +
                        ' · SELECTED'
                      : 'THE VOID'}
                  </span>
                </div>
                {!loaded && !sceneError && (
                  <div className="scene-message">Loading physics…</div>
                )}
                {phase === 'paused' && !sceneError && (
                  <div className="scene-message paused">Simulation paused</div>
                )}
                <SceneCanvas
                  gestureInput={gestureInput}
                  engine={engine}
                  run={run}
                  tracker={tracker}
                  active={active}
                  onReady={ready}
                  generation={generation}
                  settings={settings}
                  running={phase === 'running' && active}
                  objects={objects}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  rotating={rotating}
                  grid={grid}
                  onFps={setFps}
                  onError={failed}
                />
                {active && <HandFocus tracker={tracker} engine={engine} />}
                <div className="scene-overlay-bottom">
                  <div className="scene-hint">
                    <MousePointer2 size={15} /> DRAG TO ORBIT <span>·</span>{' '}
                    SCROLL TO ZOOM <span>·</span> RIGHT DRAG TO PAN
                  </div>
                  <div className="scene-coordinate">{settings.speed}×</div>
                </div>
              </div>
              <div className="viewport-footer">
                <div>
                  <span className="tiny-icon">
                    <CircleHelp size={15} />
                  </span>
                  {selected
                    ? 'Launch and Push start or resume the simulation.'
                    : 'Select a shape to inspect it. Spawn cubes to build a stack.'}
                </div>
                <span>SCENE ID: NR-001</span>
              </div>
            </section>
            <aside className="control-panel">
              <div className="panel-heading">
                <div>
                  <div className="eyebrow">CONTROL CENTER</div>
                  <h2>Scene controls</h2>
                </div>
                <button
                  className="icon-button"
                  onClick={reset}
                  title="Reset scene"
                  aria-label="Reset scene"
                >
                  <RotateCcw size={17} />
                </button>
              </div>
              <Transport
                phase={phase}
                disabled={!loaded || sceneError}
                toggle={() =>
                  setPhase(phase === 'running' ? 'paused' : 'running')
                }
                reset={reset}
              />
              <div className="panel-scroll" ref={panel}>
                {active && <CameraPanel tracker={tracker} active={active} />}
                {active && <Prediction engine={engine} />}
                <div className="control-section">
                  <div className="section-title">
                    <span>01</span> OBJECTS{' '}
                    <small>
                      {objects.length} / {MAX_OBJECTS}
                    </small>
                  </div>
                  <div className="spawn-grid">
                    {(['cube', 'sphere', 'torus'] as Shape[]).map((shape) => (
                      <button
                        key={shape}
                        disabled={
                          !loaded || sceneError || objects.length >= MAX_OBJECTS
                        }
                        onClick={() =>
                          dispatch(
                            shape === 'cube'
                              ? 'Spawn cube'
                              : shape === 'sphere'
                                ? 'Spawn sphere'
                                : 'Spawn torus',
                            'Mouse',
                          )
                        }
                      >
                        <div className={`shape-glyph ${shape}`}>
                          {shape === 'cube' ? (
                            <Box size={24} />
                          ) : shape === 'sphere' ? (
                            <span />
                          ) : (
                            <Orbit size={25} />
                          )}
                        </div>
                        <span>{shapeNames[shape]}</span>
                        <Plus size={13} />
                      </button>
                    ))}
                  </div>
                  {selected && active ? (
                    <Inspector
                      feedback={notify}
                      key={selected.id}
                      object={selected}
                      edit={(key, value) =>
                        setObjects((current) =>
                          current.map((o) =>
                            o.id === selected.id ? { ...o, [key]: value } : o,
                          ),
                        )
                      }
                      deselect={() => setSelectedId(null)}
                      run={() => setPhase('running')}
                      reset={() => {
                        resetBody(objects, selected)
                        notify('Position reset')
                      }}
                    />
                  ) : (
                    <div className="nothing-selected">No object selected</div>
                  )}
                  <div className="object-actions">
                    <button onClick={removeSelected} disabled={!selected}>
                      <Trash2 size={15} /> Remove
                    </button>
                    <button onClick={clearObjects} disabled={!objects.length}>
                      Clear all
                    </button>
                  </div>
                </div>
                <Parameters settings={settings} change={changeSetting} />
                <div className="control-section">
                  <div className="section-title">
                    <span>03</span> ENVIRONMENT
                  </div>
                  <div className="environment-preview">
                    <div className="preview-orb" />
                    <div>
                      <strong>The Void</strong>
                      <small>Default environment</small>
                    </div>
                    <span className="active-tag">ACTIVE</span>
                  </div>
                  <div className="control-row">
                    <span>
                      <Grid3X3 size={17} /> Perspective grid
                    </span>
                    <button
                      className={`toggle ${grid ? 'on' : ''}`}
                      onClick={() => setGrid(!grid)}
                      aria-label="Toggle perspective grid"
                      aria-pressed={grid}
                    >
                      <i />
                    </button>
                  </div>
                  <div className="control-row">
                    <span>
                      <Orbit size={17} /> Allow rotation
                    </span>
                    <button
                      className={`toggle ${rotating ? 'on' : ''}`}
                      onClick={() => setRotating(!rotating)}
                      aria-label="Toggle object rotation"
                      aria-pressed={rotating}
                    >
                      <i />
                    </button>
                  </div>
                </div>
                <div className="control-section status-section">
                  <div className="section-title">
                    <span>04</span> SYSTEM STATUS
                  </div>
                  <div className="system-row">
                    <span>
                      <span className="status-icon cyan">
                        <Activity size={16} />
                      </span>{' '}
                      Render engine
                    </span>
                    <strong
                      className={sceneError ? 'disconnected' : 'connected'}
                    >
                      {sceneError
                        ? 'UNAVAILABLE'
                        : loaded
                          ? 'ACTIVE'
                          : 'LOADING'}
                    </strong>
                  </div>
                  <Telemetry tracker={tracker} />
                </div>
              </div>
            </aside>
          </main>
        )}
        {page === 'Gesture Lab' && (
          <GestureLab tracker={tracker} engine={engine} />
        )}
        {page === 'Settings' && (
          <main className="placeholder-page">
            <section className="voice-settings">
              <h1>Voice control</h1>
              <p>
                Enable the microphone shortcut for English voice commands.
                Listening starts when you press Start listening. On-device
                recognition keeps audio local. Browser service mode may send
                audio to your browser’s speech provider.
              </p>
              <button
                aria-pressed={voiceEnabled}
                onClick={() => {
                  enableVoice(!voiceEnabled)
                  try {
                    localStorage.setItem(
                      'nr.voice',
                      voiceEnabled ? 'off' : 'on',
                    )
                  } catch {
                    /* Setting stays in memory when storage is disabled. */
                  }
                }}
              >
                {voiceEnabled
                  ? 'Disable voice control'
                  : 'Enable voice control'}
              </button>
            </section>
          </main>
        )}
        {arena && (
          <Arena
            tracker={tracker}
            engine={engine}
            commands={gameCommand}
            onPhase={arenaStatus}
            input={input}
            exit={leaveGame}
            onFps={setFps}
          />
        )}
        {page === 'AI Analytics' && (
          <Analytics engine={engine} tracker={tracker} />
        )}
        {liveStats && (active || arena || page === 'Home') && (
          <LivePerformance tracker={tracker} />
        )}
        <footer className="statusbar">
          <div>
            <button
              className="system-link"
              onClick={() => showSystems(!systems)}
            >
              <span
                className={sceneError ? 'status-square error' : 'online-dot'}
              />
              Control center
            </button>
            <i />
            {active || arena || page === 'Home' ? (
              <button
                className="live-toggle"
                aria-label="Live performance"
                aria-expanded={liveStats}
                onClick={() => toggleStats(!liveStats)}
              >
                <Activity size={13} />
                {fps === null ? 'FPS —' : fps + ' FPS'}
              </button>
            ) : null}
            {(active || arena) && (
              <span className="sim-status">
                {active ? objects.length + ' OBJECTS · ' : ''}
                {physics.toUpperCase()}
              </span>
            )}
          </div>
          <div>
            {!presenting && (
              <SignalStrip
                tracker={tracker}
                engine={engine}
                presenting={false}
              />
            )}
            <span className="voice-status">Voice · {voiceStatus}</span>
            {source && (
              <span className="last-input">Last input · {source}</span>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
