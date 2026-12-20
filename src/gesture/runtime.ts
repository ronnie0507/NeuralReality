import * as ort from 'onnxruntime-web/wasm'
import binary from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import schema from './schema.json'

export async function openModel(buffer: ArrayBuffer, frames = schema.frames) {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmPaths = { wasm: new URL(binary, document.baseURI).href }
  const session = await ort.InferenceSession.create(buffer, {
    executionProviders: ['wasm'],
  })
  return {
    release: () => session.release(),
    async predict(matrix: number[][]) {
      const input = new ort.Tensor(
        'float32',
        Float32Array.from(matrix.flat()),
        [1, frames, schema.features],
      )
      const start = performance.now()
      const output = await session.run({ frames: input })
      const latency = performance.now() - start
      const scores = Array.from(output.probabilities.data as Float32Array)
      if (
        scores.length !== schema.labels.length ||
        !scores.every((x) => Number.isFinite(x) && x >= 0 && x <= 1) ||
        Math.abs(scores.reduce((a, b) => a + b, 0) - 1) > 0.001
      )
        throw Error('Invalid probabilities')
      const embedding = output.embedding
        ? Array.from(output.embedding.data as Float32Array)
        : undefined
      return { scores, latency, embedding }
    },
  }
}
