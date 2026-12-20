import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  ChartNoAxesCombined,
  Crosshair,
  ScanLine,
  MonitorPlay,
  Hand,
} from 'lucide-react'
import { NeuralHand } from './NeuralHand'
import { useCallback, useState } from 'react'
const modules = [
  {
    name: 'Gesture Studio',
    icon: Hand,
    page: 'Gesture Lab',
    detail: 'Track and train hand gestures',
    tone: 'cyan',
  },
  {
    name: 'Voice Control',
    icon: AudioLines,
    page: 'Voice',
    detail: 'Control the scene with speech',
    tone: 'purple',
  },
  {
    name: 'Neural Strike',
    icon: Crosshair,
    page: 'Game Arena',
    detail: 'Play a 60-second target challenge',
    tone: 'blue',
  },
  {
    name: 'AI Analytics',
    icon: ChartNoAxesCombined,
    page: 'AI Analytics',
    detail: 'Inspect performance and results',
    tone: 'mint',
  },
]
export function Home({
  go,
  present,
  onFps,
}: {
  go: (name: string) => void
  present: () => void
  onFps: (fps: number) => void
}) {
  const [failed, fail] = useState(false)
  const onError = useCallback(() => fail(true), [])
  return (
    <main className="home-screen">
      <div className="home-inner">
        <section className="intro">
          <div className="intro-copy">
            <div className="kicker">
              <span /> Spatial AI experience
            </div>
            <h1>
              Neural
              <br />
              <span>Reality</span>
            </h1>
            <p>Your Hands. Your Voice. Your Virtual World.</p>
            <div className="launch">
              <button onClick={() => go('3D Playground')}>
                Enter playground <ArrowRight size={18} />
              </button>
              <button onClick={present}>
                <MonitorPlay size={18} />
                Presentation mode
              </button>
            </div>
          </div>
          <NeuralHand onFps={onFps} onError={onError} />
          {!failed && (
            <div className="art-label">
              <ScanLine size={15} /> Hand landmark mesh
            </div>
          )}
        </section>
        <section className="modules">
          <div className="module-heading">
            <h2>Explore</h2>
            <span />
          </div>
          <div className="tiles">
            {modules.map(({ name, page, icon: Icon, detail, tone }) => (
              <button key={page} className={tone} onClick={() => go(page)}>
                <span className="module-icon">
                  <Icon size={23} strokeWidth={1.65} />
                </span>
                <ArrowUpRight size={18} className="jump" />
                <strong>{name}</strong>
                <span>{detail}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
