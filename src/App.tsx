import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Activity,
  Box,
  ChevronDown,
  CircleHelp,
  Compass,
  Expand,
  Grid3X3,
  Hexagon,
  LayoutDashboard,
  Maximize2,
  MousePointer2,
  Orbit,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  WandSparkles,
} from 'lucide-react'
import SceneCanvas from './Scene'
import { Transport, Inspector, Parameters } from './PhysicsPanel'
import {
  initialObjects,
  defaults,
  resetBody,
  spawnObject,
  type Shape,
  type Phase,
  type SceneObject,
} from './physics'

const nav = [
  { label: 'Dashboard', icon: LayoutDashboard },
  { label: '3D Playground', icon: Orbit },
  { label: 'Gesture Lab', icon: WandSparkles },
  { label: 'Game Arena', icon: Hexagon },
  { label: 'AI Analytics', icon: Activity },
  { label: 'Settings', icon: Settings },
]
const MAX_OBJECTS = 24
const shapeNames: Record<Shape, string> = {
  cube: 'Cube',
  sphere: 'Sphere',
  torus: 'Torus',
}

export default function App() {
  const [page, setPage] = useState('3D Playground')
  const [objects, setObjects] = useState<SceneObject[]>(initialObjects)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const active = page === '3D Playground'
  const [phase, setPhase] = useState<Phase>('ready')
  const [settings, setSettings] = useState(defaults)
  const [generation, setGeneration] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const ready = useCallback(() => setLoaded(true), [])
  const [rotating, setRotating] = useState(true)
  const [grid, setGrid] = useState(true)
  const [fps, setFps] = useState<number | null>(null)
  const [sceneError, setSceneError] = useState(false)
  const [envOpen, setEnvOpen] = useState(false)
  const [environment, setEnvironment] = useState('The Void')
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
      setObjects((current) => current.filter((o) => o.id !== selectedId))
      setSelectedId(null)
    }
  }
  const reset = () => {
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
    if (document.fullscreenElement) await document.exitFullscreen()
    else await shellRef.current?.requestFullscreen()
  }

  return (
    <div className="app-shell" ref={shellRef}>
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <Hexagon size={24} strokeWidth={1.8} />
            <span />
          </div>
          <div>
            <strong>
              NEURAL<span>REALITY</span>
            </strong>
            <small>SPATIAL WORKSPACE</small>
          </div>
        </div>
        <div className="sidebar-section-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          {nav.map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`nav-item ${page === label ? 'active' : ''}`}
              onClick={() => {
                setPage(label)
                setMobileNav(false)
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
              {page === label && <i />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <Sparkles size={19} />
            <strong>Explore what’s possible</strong>
            <span>Your spatial canvas is ready to shape.</span>
            <button onClick={() => setPage('3D Playground')}>
              Open playground <span>↗</span>
            </button>
          </div>
          <div className="sidebar-foot">
            <span className="online-dot" /> ALL SYSTEMS READY <span>v 0.1</span>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <button
          className="nav-backdrop"
          onClick={() => setMobileNav(false)}
          aria-label="Close navigation"
        />
      )}
      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu icon-button"
              onClick={() => setMobileNav(true)}
              aria-label="Open navigation"
            >
              <Grid3X3 size={19} />
            </button>
            <span className="breadcrumb-muted">WORKSPACE</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{page}</strong>
          </div>
          <div className="topbar-actions">
            <div className="env-select-wrap">
              <button
                className="environment-select"
                onClick={() => setEnvOpen(!envOpen)}
                aria-expanded={envOpen}
              >
                <span className="env-icon">
                  <Compass size={16} />
                </span>
                {environment}
                <ChevronDown size={15} />
              </button>
              {envOpen && (
                <div className="env-menu">
                  <button
                    onClick={() => {
                      setEnvironment('The Void')
                      setEnvOpen(false)
                      setPage('3D Playground')
                    }}
                  >
                    The Void <span>ACTIVE</span>
                  </button>
                  <button disabled>
                    Orbital Lab <span>SOON</span>
                  </button>
                  <button disabled>
                    Cyber Grid <span>SOON</span>
                  </button>
                </div>
              )}
            </div>
            <span className="top-status">
              <span className="online-dot" /> SYSTEM ONLINE
            </span>
            <button
              className="icon-button"
              onClick={fullscreen}
              title="Toggle fullscreen"
              aria-label="Toggle fullscreen"
            >
              <Maximize2 size={18} />
            </button>
            <button
              className="icon-button"
              onClick={() => setPage('Settings')}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={18} />
            </button>
          </div>
        </header>
        <main
          className="workspace"
          style={active ? undefined : { display: 'none' }}
        >
          <section className="viewport-section">
            <div className="viewport-heading">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" /> LIVE ENVIRONMENT{' '}
                  <span className="version-pill">01 / 03</span>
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
                <span>ENV / 001</span>
              </div>
              {!loaded && !sceneError && (
                <div className="scene-message">Loading physics…</div>
              )}
              {phase === 'paused' && !sceneError && (
                <div className="scene-message paused">Simulation paused</div>
              )}
              <SceneCanvas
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
                onError={() => setSceneError(true)}
              />
              <div className="scene-corner tl" />
              <div className="scene-corner tr" />
              <div className="scene-corner bl" />
              <div className="scene-corner br" />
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
                      onClick={() => spawn(shape)}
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
                {selected ? (
                  <Inspector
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
                    reset={() => resetBody(objects, selected)}
                  />
                ) : (
                  <div className="nothing-selected">No object selected</div>
                )}
                <div className="object-actions">
                  <button onClick={removeSelected} disabled={!selected}>
                    <Trash2 size={15} /> Remove
                  </button>
                  <button
                    onClick={() => {
                      setObjects([])
                      setSelectedId(null)
                    }}
                    disabled={!objects.length}
                  >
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
                  <strong className={sceneError ? 'disconnected' : 'connected'}>
                    {sceneError ? 'UNAVAILABLE' : loaded ? 'ACTIVE' : 'LOADING'}
                  </strong>
                </div>
                <div className="system-row">
                  <span>
                    <span className="status-icon violet">
                      <WandSparkles size={16} />
                    </span>{' '}
                    Gesture tracking
                  </span>
                  <strong className="disconnected">NOT CONNECTED</strong>
                </div>
                <div className="system-row">
                  <span>
                    <span className="status-icon blue">
                      <Shield size={16} />
                    </span>{' '}
                    AI inference
                  </span>
                  <strong className="disconnected">NOT CONNECTED</strong>
                </div>
                <div className="system-row">
                  <span>
                    <span className="status-icon grey">
                      <Compass size={16} />
                    </span>{' '}
                    Camera
                  </span>
                  <strong className="disconnected">NOT CONNECTED</strong>
                </div>
              </div>
            </div>
          </aside>
        </main>
        {!active && (
          <main className="placeholder-page">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="placeholder-content"
            >
              <div className="placeholder-icon">
                {(() => {
                  const Icon = nav.find((n) => n.label === page)?.icon || Box
                  return <Icon size={32} />
                })()}
              </div>
              <div className="eyebrow">NEURAL REALITY / WORKSPACE</div>
              <h1>{page}</h1>
              <p>
                This space is being prepared for the next phase of Neural
                Reality.
              </p>
              <span className="milestone-badge">COMING IN NEXT MILESTONE</span>
              <button onClick={() => setPage('3D Playground')}>
                Return to 3D Playground <span>↗</span>
              </button>
            </motion.div>
          </main>
        )}
        <footer className="statusbar">
          <div>
            <span className={`status-square ${sceneError ? 'error' : ''}`} />
            <span>
              {sceneError
                ? 'RENDER UNAVAILABLE'
                : !active
                  ? 'STANDBY'
                  : !loaded
                    ? 'LOADING'
                    : 'RENDERING'}
            </span>
            <i />
            <span>
              {!active || sceneError || fps === null ? 'FPS —' : `${fps} FPS`}
            </span>
            <i />
            <span>{objects.length} OBJECTS</span>
            <i />
            <span>{environment.toUpperCase()}</span>
          </div>
          <div>
            NEURAL REALITY <span>© 2026</span>
          </div>
        </footer>
      </div>
    </div>
  )
}
