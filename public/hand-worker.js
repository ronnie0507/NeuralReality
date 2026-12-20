// Classic worker: the Tasks Vision WASM loader uses importScripts.
// Local model: https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
let task
let stopped = false
let delegate
let createTask

async function initialize({ bundle, model, simd, scalar, cpuOnly }) {
  const { FilesetResolver, HandLandmarker } = await import(bundle)
  const files = (await FilesetResolver.isSimdSupported()) ? simd : scalar
  const response = await fetch(model)
  if (!response.ok) throw Error('Model unavailable')
  const bytes = new Uint8Array(await response.arrayBuffer())
  createTask = async (device) => {
    delegate = device
    task = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: bytes, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })
    if (stopped) task.close()
  }
  if (cpuOnly) {
    await createTask('CPU')
  } else {
    try {
      const gpu = new OffscreenCanvas(1, 1).getContext('webgl2', {
        failIfMajorPerformanceCaveat: true,
      })
      if (!gpu) throw Error('WebGL 2 unavailable')
      gpu.getExtension('WEBGL_lose_context')?.loseContext()
      await createTask('GPU')
    } catch {
      if (!stopped) await createTask('CPU')
    }
  }
  if (!stopped)
    postMessage({
      type: 'ready',
      delegate,
      connections: HandLandmarker.HAND_CONNECTIONS,
    })
}

self.onmessage = async ({ data }) => {
  const { bitmap, timestamp } = data
  try {
    if (data.type === 'stop') {
      stopped = true
      task?.close()
      self.close()
      return
    }
    if (data.type === 'init') return await initialize(data)
    if (stopped) return
    let start = performance.now()
    let result
    try {
      result = task.detectForVideo(bitmap, timestamp)
    } catch (error) {
      if (delegate === 'CPU') throw error
      task.close()
      await createTask('CPU')
      if (stopped) return
      start = performance.now()
      result = task.detectForVideo(bitmap, timestamp)
    }
    const latency = performance.now() - start
    const hands = result.landmarks.map((image, i) => ({
      image,
      world: result.worldLandmarks[i],
      handedness: result.handedness[i]?.[0]?.categoryName ?? null,
      confidence: result.handedness[i]?.[0]?.score ?? null,
    }))
    postMessage({ type: 'frame', timestamp, hands, latency, delegate })
  } catch (error) {
    if (!stopped)
      postMessage({
        type: 'error',
        stage: bitmap ? 'frame' : 'model',
        detail: String(error),
      })
  } finally {
    bitmap?.close()
  }
}
