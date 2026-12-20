import type { Model, KaldiRecognizer } from 'vosk-browser'
import { intents, spokenCommand } from './commands'

const rate = 16000
export const localSupported = !!(
  window.isSecureContext &&
  typeof navigator.mediaDevices?.getUserMedia === 'function' &&
  window.AudioContext &&
  window.AudioWorkletNode &&
  window.WebAssembly &&
  window.Worker
)

// Include unknown speech and negations so unrelated words need not be decoded
// as a command. The whole utterance still has to pass parseCommand.
const grammar = JSON.stringify([
  ...intents.map((i) => spokenCommand(i).toLowerCase()),
  'create a cube',
  'create a sphere',
  // The compact English vocabulary contains the homophone but lacks 'torus'.
  'create a taurus',
  'spawn taurus',
  'add a ball',
  'add a ring',
  'spawn one cube',
  'remove the selected object',
  'clear the scene',
  'reset the simulation',
  'stop simulation',
  'start simulation',
  'continue simulation',
  'raise the gravity',
  'reduce gravity',
  'lower gravity',
  'launch the object',
  'open three d playground',
  'go to the playground',
  'open gesture lab',
  'open game arena',
  'open a i analytics',
  'toggle the webcam',
  'continue game',
  'quit game',
  'leave game',
  'please',
  'no',
  'do not',
  'never',
  'and',
  'or',
  'cancel',
  '[unk]',
])

let loading: Promise<Model> | undefined
function getModel() {
  if (!loading) {
    loading = import('vosk-browser')
      .then(
        ({ Model }) =>
          new Promise<Model>((resolve, reject) => {
            const model = new Model(
              new URL('/voice-model/en-us-0.15.tar.gz', location.href).href,
              -2,
            )
            let done = false
            const timeout = window.setTimeout(() => complete(false), 60000)
            function complete(ok: boolean) {
              if (done) return
              done = true
              window.clearTimeout(timeout)
              if (ok) resolve(model)
              else {
                model.terminate()
                reject(new Error('Voice model unavailable'))
              }
            }
            model.on('load', (m) => complete(m.event === 'load' && m.result))
            model.on('error', () => complete(false))
          }),
      )
      .catch((error) => {
        loading = undefined
        throw error
      })
  }
  return loading
}

type Callbacks = {
  ready: () => void
  partial: (text: string) => void
  final: (text: string) => void
  error: (message: string) => void
}
const messages: Record<string, string> = {
  NotAllowedError:
    'Microphone permission denied. Allow microphone access for this site and try again.',
  NotFoundError: 'No microphone found. Connect an input device and try again.',
  NotReadableError:
    'Microphone busy or unavailable. Close other apps using it and try again.',
  SecurityError: 'Microphone access is blocked in this browser.',
}

export function localVoice(callbacks: Callbacks) {
  const context = new AudioContext({ sampleRate: rate })
  let stopped = false
  let mic: MediaStream | undefined
  let node: AudioWorkletNode | undefined
  let source: MediaStreamAudioSourceNode | undefined
  let decoder: KaldiRecognizer | undefined
  function abort() {
    if (stopped) return
    stopped = true
    mic?.getTracks().forEach((track) => track.stop())
    source?.disconnect()
    node?.disconnect()
    node?.port.close()
    decoder?.remove()
    void context.close().catch(() => {})
  }
  function fail(message: string) {
    if (stopped) return
    abort()
    callbacks.error(message)
  }
  async function listen() {
    let failure =
      'Could not load the local English model. Reload and try again.'
    try {
      const [model] = await Promise.all([
        getModel(),
        context.resume(),
        context.audioWorklet.addModule('/voice-capture.js'),
      ])
      if (stopped) return
      failure =
        'Could not start the microphone. Check the input device and site permission.'
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
        },
        video: false,
      })
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      mic = stream
      const track = mic.getAudioTracks()[0]
      if (!track || track.readyState !== 'live') throw Error()
      track.addEventListener(
        'ended',
        () =>
          fail(
            'Microphone disconnected. Reconnect it and start listening again.',
          ),
        { once: true },
      )
      failure =
        'Local speech recognition was interrupted. Start listening again.'
      decoder = new model.KaldiRecognizer(context.sampleRate, grammar)
      decoder.on('result', (message) => {
        if (stopped || message.event !== 'result') return
        callbacks.partial('')
        const text = message.result.text.trim().replace(/\btaurus\b/g, 'torus')
        if (text) callbacks.final(text)
      })
      decoder.on('partialresult', (message) => {
        if (!stopped && message.event === 'partialresult')
          callbacks.partial(
            message.result.partial.replace(/\btaurus\b/g, 'torus'),
          )
      })
      decoder.on('error', () => fail(failure))
      source = context.createMediaStreamSource(mic)
      node = new AudioWorkletNode(context, 'voice-capture', {
        channelCount: 1,
        channelCountMode: 'explicit',
      })
      node.onprocessorerror = () => fail(failure)
      node.port.onmessage = ({ data }) => {
        if (!stopped) decoder?.acceptWaveformFloat(data, context.sampleRate)
      }
      source.connect(node).connect(context.destination)
      callbacks.ready()
    } catch (error) {
      fail(
        error instanceof DOMException
          ? (messages[error.name] ?? failure)
          : failure,
      )
    }
  }
  void listen()
  return { abort }
}
