/// <reference types="vite/client" />
import type {
  Landmark,
  NormalizedLandmark,
  HandLandmarker,
} from '@mediapipe/tasks-vision'
import bundle from '../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs?url'
import simdLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url'
import simdBinary from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url'
import scalarLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url'
import scalarBinary from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url'
import { drawHands } from './handOverlay'

export type Hand = {
  // Native MediaPipe ordering, from wrist (0) to little fingertip (20).
  image: NormalizedLandmark[]
  world: Landmark[]
  handedness: 'Left' | 'Right' | null
  confidence: number | null
}
export type TrackingFrame = {
  aspect?: number
  timestamp: number
  hands: Hand[]
  latency: number
  delegate: 'GPU' | 'CPU'
}
type Status = {
  permission: string
  camera: 'Off' | 'Starting' | 'Live' | 'Error'
  tracking: 'Off' | 'Loading' | 'Searching' | 'Tracking' | 'Error'
  resolution: string
  fps: number | null
  frame: TrackingFrame | null
  error: string
}
const idle: Status = {
  permission: 'Not requested',
  camera: 'Off',
  tracking: 'Off',
  resolution: 'N/A',
  fps: null,
  frame: null,
  error: '',
}
const messages: Record<string, string> = {
  NotAllowedError:
    'Camera permission denied. Allow camera access in site settings and try again.',
  SecurityError: 'Camera access is blocked by your browser or system settings.',
  NotFoundError: 'No camera found. Connect a webcam and try again.',
  NotReadableError:
    'Camera unavailable. Close other apps using it and try again.',
  AbortError: 'Camera startup was interrupted. Try again.',
}
const interrupted =
  'The camera stream was interrupted. Reconnect the camera and restart.'
const modelError =
  'Hand tracking could not start. Check the model and WASM files, then restart.'
const absolute = (path: string) => new URL(path, document.baseURI).href

// One instance per playground. Frame readers run at inference speed, UI subscribers at most 5 Hz.
export class HandTracking {
  toggle?: () => string
  latest: TrackingFrame | null = null
  connections: typeof HandLandmarker.HAND_CONNECTIONS = []
  preview = true
  skeleton = true
  mirror = true
  show3D = false
  private status = idle
  private listeners = new Set<() => void>()
  private frames = new Set<(frame: TrackingFrame) => void>()
  private session?: AbortController
  getSnapshot = () => this.status
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  onFrame = (fn: (frame: TrackingFrame) => void) => {
    this.frames.add(fn)
    return () => {
      this.frames.delete(fn)
    }
  }
  private update(next: Partial<Status>) {
    this.status = { ...this.status, ...next }
    this.listeners.forEach((fn) => fn())
  }
  stop = () => {
    this.session?.abort()
    this.session = undefined
    this.latest = null
    this.connections = []
    this.update({
      ...idle,
      permission:
        this.status.permission === 'Requesting'
          ? 'N/A'
          : this.status.permission,
    })
  }
  async start(video: HTMLVideoElement, overlay: HTMLCanvasElement) {
    if (this.status.camera === 'Starting') return
    this.stop()
    if (
      !navigator.mediaDevices?.getUserMedia ||
      !window.Worker ||
      !window.createImageBitmap ||
      !window.OffscreenCanvas
    ) {
      this.update({
        camera: 'Error',
        error:
          'Use a current browser with camera and worker support on HTTPS or localhost.',
      })
      return
    }
    const session = (this.session = new AbortController())
    const { signal } = session
    const fail = (
      error: string,
      tracking = false,
      permission = this.status.permission,
    ) => {
      if (signal.aborted) return
      this.stop()
      this.update({
        camera: tracking ? 'Off' : 'Error',
        tracking: tracking ? 'Error' : 'Off',
        error,
        permission,
      })
    }
    window.addEventListener('pagehide', this.stop, { signal })
    this.update({ camera: 'Starting', permission: 'Requesting' })
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 960 },
          height: { ideal: 540 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      })
      const release = () => stream.getTracks().forEach((t) => t.stop())
      if (signal.aborted) {
        release()
        return
      }
      signal.addEventListener('abort', () => {
        release()
        video.srcObject = null
        overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height)
      })
      this.update({ permission: 'Granted' })
      const track = stream.getVideoTracks()[0]
      track.addEventListener('ended', () => fail(interrupted), { signal })
      video.addEventListener('error', () => fail(interrupted), { signal })
      let lastVideo = performance.now(),
        lastResult = lastVideo
      let fps: number | null = null,
        frameCount = 0,
        baseTime = 0,
        baseCount = 0
      document.addEventListener(
        'visibilitychange',
        () => {
          // A background tab may suspend frame callbacks for an arbitrary time.
          lastVideo = lastResult = performance.now()
          baseCount = 0
          fps = null
        },
        { signal },
      )
      let gpu = false,
        slowFrames = 0
      const watchdog = window.setInterval(() => {
        const now = performance.now()
        if (document.hidden) return
        if (track.readyState === 'ended' || now - lastVideo > 8000)
          fail(interrupted)
        else if (gpu && ready && busy && now - lastResult > 10000) fallback()
        else if (now - lastResult > 30000) fail(modelError, true)
      }, 1000)
      signal.addEventListener('abort', () => clearInterval(watchdog))

      video.srcObject = stream
      await video.play()
      if (signal.aborted) return
      this.update({
        camera: 'Live',
        tracking: 'Loading',
        resolution: video.videoWidth + ' × ' + video.videoHeight,
      })
      const workerURL = new URL('hand-worker.js', document.baseURI)
      let worker = new Worker(workerURL)
      let ready = false,
        busy = false,
        callback = 0,
        previous = -1,
        lastPublish = -Infinity
      const useVideoFrames =
        typeof video.requestVideoFrameCallback === 'function'
      signal.addEventListener('abort', () => {
        if (useVideoFrames) video.cancelVideoFrameCallback(callback)
        else cancelAnimationFrame(callback)
        worker.onmessage = null
        worker.onerror = null
        worker.postMessage({ type: 'stop' })
        window.setTimeout(() => worker.terminate(), 500)
      })
      // A blocked GPU call cannot process messages. Replace just the worker,
      // preserving the camera stream and allowing at most one CPU retry.
      const fallback = () => {
        if (!gpu || signal.aborted) return
        gpu = ready = busy = false
        lastResult = performance.now()
        this.latest = null
        this.update({ frame: null, tracking: 'Loading' })
        worker.onmessage = null
        worker.onerror = null
        worker.terminate()
        try {
          worker = new Worker(workerURL)
          initialize(true)
        } catch {
          fail(modelError, true)
        }
      }
      const initialize = (cpuOnly: boolean) => {
        worker.onerror = (e) => {
          e.preventDefault()
          fail(modelError, true)
        }
        worker.onmessage = ({ data }) => {
          if (signal.aborted) return
          if (data.type === 'error') {
            console.warn('Hand Landmarker:', data.detail)
            fail(
              data.stage === 'model'
                ? modelError
                : 'Hand tracking was interrupted. Restart the camera.',
              true,
            )
            return
          }
          lastResult = performance.now()
          if (data.type === 'ready') {
            gpu = data.delegate === 'GPU'
            ready = true
            this.connections = data.connections
            return
          }
          busy = false
          const frame: TrackingFrame = data
          gpu = frame.delegate === 'GPU'
          // Ignore isolated shader warm-up spikes. Five consecutive slow
          // detections put sustained throughput below 12 samples per second.
          slowFrames = gpu && frame.latency > 90 ? slowFrames + 1 : 0
          frame.aspect = overlay.width / overlay.height
          this.latest = frame
          if (!overlay.closest('[hidden]')) drawHands(overlay, this)
          this.frames.forEach((fn) => fn(frame))
          if (lastResult - lastPublish >= 200) {
            lastPublish = lastResult
            this.update({
              frame,
              fps,
              tracking: frame.hands.length ? 'Tracking' : 'Searching',
              resolution: video.videoWidth + ' × ' + video.videoHeight,
            })
          }
          if (slowFrames >= 5) fallback()
        }
        worker.postMessage({
          type: 'init',
          cpuOnly,
          bundle: absolute(bundle),
          model: absolute('hand_landmarker.task'),
          simd: {
            wasmLoaderPath: absolute(simdLoader),
            wasmBinaryPath: absolute(simdBinary),
          },
          scalar: {
            wasmLoaderPath: absolute(scalarLoader),
            wasmBinaryPath: absolute(scalarBinary),
          },
        })
      }
      initialize(false)
      function schedule() {
        callback = useVideoFrames
          ? video.requestVideoFrameCallback(tick)
          : requestAnimationFrame(tick)
      }
      function tick(now: number, meta?: VideoFrameCallbackMetadata) {
        if (signal.aborted) return
        schedule()
        const timestamp = (meta?.mediaTime ?? video.currentTime) * 1000
        if (document.hidden || timestamp <= previous || video.readyState < 2)
          return
        previous = timestamp
        lastVideo = performance.now()
        frameCount = meta?.presentedFrames ?? frameCount + 1
        if (baseCount === 0 || now - baseTime >= 1000) {
          if (baseCount > 0)
            fps = ((frameCount - baseCount) * 1000) / (now - baseTime)
          baseCount = frameCount
          baseTime = now
        }
        if (!ready || busy) return
        busy = true
        const destination = worker
        if (
          overlay.width !== video.videoWidth ||
          overlay.height !== video.videoHeight
        ) {
          overlay.width = video.videoWidth
          overlay.height = video.videoHeight
        }
        createImageBitmap(video)
          .then((bitmap) => {
            if (signal.aborted || destination !== worker) {
              bitmap.close()
              return
            }
            worker.postMessage({ bitmap, timestamp }, [bitmap])
          })
          .catch(() => {
            if (destination === worker) fail(interrupted)
          })
      }
      schedule()
    } catch (e) {
      if (signal.aborted) return
      const name = e instanceof Error ? e.name : ''
      if (this.status.camera === 'Live') fail(modelError, true)
      else
        fail(
          messages[name] ??
            'Camera startup failed. Check the device and try again.',
          false,
          name === 'NotAllowedError'
            ? 'Denied'
            : this.status.permission === 'Granted'
              ? 'Granted'
              : 'N/A',
        )
    }
  }
}
