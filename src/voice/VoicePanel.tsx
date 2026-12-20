import type { Notify } from '../experience/Systems'
import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, X } from 'lucide-react'
import {
  confirmFirst,
  intents,
  parseCommand,
  spokenCommand,
  type Intent,
} from './commands'
import './voice.css'
import { localVoice, localSupported } from './local'
import { metrics } from '../analytics/metrics'

type Results = {
  resultIndex: number
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
}
interface Speech {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: () => void
  onend: () => void
  onerror: (e: { error: string }) => void
  onresult: (e: Results) => void
  start: () => void
  abort: () => void
}
type Constructor = new () => Speech
const api = window as Window & {
  SpeechRecognition?: Constructor
  webkitSpeechRecognition?: Constructor
}
const Recognizer = api.SpeechRecognition ?? api.webkitSpeechRecognition
const errors: Record<string, string> = {
  'not-allowed':
    'Microphone permission denied. Allow microphone access in site settings.',
  'service-not-allowed': 'Speech recognition is blocked by the browser.',
  'audio-capture':
    'No microphone available. Check the input device and other apps.',
  'no-speech': 'No speech detected. Start again when ready.',
  network:
    'Browser speech service unavailable. Open this app on localhost or HTTPS in a browser that supports on-device recognition.',
  'language-not-supported':
    'English speech recognition is unavailable in this browser.',
  aborted: 'Listening was interrupted.',
}
type Outcome = string | { message: string; ok: boolean }
type Props = {
  open: boolean
  show: (open: boolean) => void
  onStatus: (value: string) => void
  notify: Notify
  enabled: boolean
  page: string
  context: string
  dispatch: (intent: Intent) => Outcome
}
type Entry = { transcript: string; intent: Intent | null; result: string }

export function VoicePanel(props: Props) {
  const current = useRef(props)
  current.current = props
  const { open, show, onStatus } = props
  const [mic, state] = useState<'Off' | 'Starting' | 'Listening'>('Off')
  const [local, setLocal] = useState(localSupported)
  const supported = localSupported || !!Recognizer
  const [error, fail] = useState('')
  useEffect(
    () =>
      onStatus(
        !props.enabled
          ? 'Disabled'
          : !supported
            ? 'Unsupported'
            : error
              ? 'Error'
              : mic,
      ),
    [mic, error, onStatus, props.enabled],
  )
  const [draft, write] = useState('')
  const [history, save] = useState<Entry[]>([])
  const [pending, ask] = useState<{
    intent: Intent
    transcript: string
    context: string
  } | null>(null)
  const [processing, process] = useState(false)
  const instance = useRef<Pick<Speech, 'abort'> | null>(null)
  const locked = useRef(false)
  const timer = useRef(0)
  const panel = useRef<HTMLDivElement>(null)
  function record(transcript: string, intent: Intent | null, outcome: Outcome) {
    const result = typeof outcome === 'string' ? outcome : outcome.message
    metrics.command(intent, typeof outcome !== 'string' && outcome.ok)
    current.current.notify(
      (intent ?? 'Voice') + ' · ' + result,
      typeof outcome === 'string' || !outcome.ok,
    )
    save((old) => [{ transcript, intent, result }, ...old].slice(0, 6))
  }
  function finish(accept: boolean) {
    if (!pending) return
    const { intent, transcript, context } = pending
    const result = !accept
      ? 'Cancelled'
      : context !== current.current.context
        ? 'Selection or scene changed. Try again.'
        : current.current.dispatch(intent)
    record(transcript, intent, result)
    ask(null)
    locked.current = false
  }
  useEffect(() => {
    if (!pending) return
    const id = setTimeout(() => finish(false), 15000)
    return () => clearTimeout(id)
  }, [pending])
  function stop() {
    const rec = instance.current
    instance.current = null
    rec?.abort()
    state('Off')
    write('')
    locked.current = false
    ask(null)
  }
  useEffect(() => {
    if (!props.enabled) {
      stop()
      fail('')
    }
  }, [props.enabled])
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop()
    }
    const outside = (e: PointerEvent) => {
      if (!locked.current && !panel.current?.contains(e.target as Node))
        show(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !locked.current) show(false)
    }
    document.addEventListener('keydown', escape)
    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', hide)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', escape)
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', hide)
      document.removeEventListener('pointerdown', outside)
      clearTimeout(timer.current)
      const rec = instance.current
      instance.current = null
      rec?.abort()
    }
  }, [])
  function receive(transcript: string) {
    if (locked.current || !current.current.enabled) return
    const intent = parseCommand(transcript)
    process(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => process(false), 400)
    if (!intent) {
      record(transcript, null, 'No matching command')
      return
    }
    if (confirmFirst(intent, current.current.page)) {
      locked.current = true
      ask({ intent, transcript, context: current.current.context })
      show(true)
    } else record(transcript, intent, current.current.dispatch(intent))
  }
  function start(onDevice = local) {
    if (!supported || !current.current.enabled || instance.current) return
    fail('')
    state('Starting')
    try {
      let last = '',
        time = -Infinity
      const final = (text: string) => {
        const now = performance.now(),
          key = parseCommand(text) ?? text
        if (key === last && now - time < 800) return
        last = key
        time = now
        receive(text)
      }
      if (onDevice) {
        setLocal(true)
        instance.current = localVoice({
          ready: () => state('Listening'),
          partial: write,
          final,
          error: (message) => {
            stop()
            fail(message)
            show(true)
          },
        })
        return
      }
      if (!Recognizer) throw Error()
      const rec = new Recognizer()
      instance.current = rec
      rec.lang = 'en-US'
      rec.continuous = true
      rec.interimResults = true
      const consumed = new Set<number>()
      rec.onstart = () => {
        if (instance.current === rec) state('Listening')
      }
      rec.onend = () => {
        if (instance.current === rec) {
          instance.current = null
          state('Off')
          write('')
        }
      }
      rec.onerror = (e) => {
        if (instance.current !== rec) return
        stop()
        if (
          localSupported &&
          ['network', 'service-not-allowed', 'language-not-supported'].includes(
            e.error,
          )
        ) {
          start(true)
          return
        }
        fail(errors[e.error] ?? 'Recognition failed. Try again.')
        show(true)
      }
      rec.onresult = (e) => {
        if (instance.current !== rec) return
        let interim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i],
            text = result[0].transcript.trim()
          if (!result.isFinal) {
            interim += text + ' '
            continue
          }
          if (consumed.has(i) || !text) continue
          consumed.add(i)
          final(text)
        }
        write(interim)
      }
      rec.start()
    } catch {
      stop()
      if (!onDevice && localSupported) start(true)
      else
        fail(
          'Could not start speech recognition. Check microphone permissions.',
        )
    }
  }
  const latest = history[0]
  return (
    <div className="voice" ref={panel}>
      {!open && draft && (
        <div className="voice-draft" role="status">
          {draft}
        </div>
      )}
      <button
        className={'voice-trigger ' + (mic !== 'Off' ? 'hearing' : '')}
        aria-label="Voice control"
        title="Voice control"
        aria-expanded={open}
        onClick={() => {
          if (!pending) show(!open)
        }}
      >
        {mic === 'Off' ? <MicOff size={16} /> : <Mic size={16} />}
        <span>
          {processing ? 'Processing…' : mic === 'Off' ? 'Voice control' : mic}
        </span>
      </button>
      {open && (
        <section className="voice-panel" aria-label="Voice commands">
          <div className="voice-title">
            <strong>Voice control</strong>
            <button
              aria-label="Close voice panel"
              onClick={() => {
                finish(false)
                show(false)
              }}
            >
              <X size={16} />
            </button>
          </div>
          <p>
            Microphone · {mic} {processing ? ' · Processing…' : ''}
          </p>
          {!props.enabled ? (
            <p>Disabled in Settings.</p>
          ) : !supported ? (
            <p role="alert">
              Voice requires a supported browser on localhost or HTTPS.
            </p>
          ) : (
            <>
              {localSupported && Recognizer && (
                <div
                  className="voice-mode"
                  role="group"
                  aria-label="Speech recognition"
                >
                  <button
                    disabled={mic !== 'Off'}
                    aria-pressed={local}
                    onClick={() => {
                      setLocal(true)
                      fail('')
                    }}
                  >
                    On device
                  </button>
                  <button
                    disabled={mic !== 'Off'}
                    aria-pressed={!local}
                    onClick={() => {
                      setLocal(false)
                      fail('')
                    }}
                  >
                    Browser service
                  </button>
                </div>
              )}
              <button
                className="listen"
                onClick={mic === 'Off' ? () => start() : stop}
              >
                {mic === 'Off' ? 'Start listening' : 'Stop listening'}
              </button>
              <p>
                {local
                  ? mic === 'Starting'
                    ? 'Preparing local English recognition. Allow microphone access if prompted.'
                    : 'English commands run on this device. No audio is saved or uploaded.'
                  : 'Your browser may send audio to its speech service. If it is unavailable, recognition switches to this device when supported.'}
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          {pending && (
            <div
              className="voice-confirm"
              role="alertdialog"
              aria-label="Confirm voice action"
            >
              <b>{pending.intent}?</b>
              <p>{pending.transcript}</p>
              <button onClick={() => finish(false)}>Cancel</button>
              <button onClick={() => finish(true)}>Confirm</button>
            </div>
          )}
          <div className="voice-result" aria-live="polite">
            {draft ||
              pending?.transcript ||
              latest?.transcript ||
              (props.page === 'Game Arena'
                ? 'Say “Start game”'
                : props.page === '3D Playground'
                  ? 'Say “Create a cube”'
                  : 'Say “Enter playground”')}
            <small>
              {draft
                ? 'Hearing speech…'
                : pending
                  ? 'Awaiting confirmation'
                  : latest
                    ? (latest.intent ?? 'Unknown') + ' · ' + latest.result
                    : 'Waiting for a command'}
            </small>
          </div>
          <details>
            <summary>Available commands</summary>
            <p>{intents.map(spokenCommand).join(' · ')}</p>
          </details>
          {history.length > 0 && (
            <>
              <h4>Recent commands</h4>
              {history.map((entry, i) => (
                <div className="voice-entry" key={i}>
                  {entry.transcript}
                  <small>{entry.result}</small>
                </div>
              ))}
            </>
          )}
        </section>
      )}
    </div>
  )
}
