import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as ort from 'onnxruntime-web/wasm'

test('Neural Strike ships a loadable model matching the browser contract', async () => {
  const root = new URL('../public/strike-model/', import.meta.url)
  const model = JSON.parse(
    await readFile(new URL('manifest.json', root), 'utf8'),
  )
  const schema = JSON.parse(
    await readFile(
      new URL('../src/gesture/schema.json', import.meta.url),
      'utf8',
    ),
  )
  assert.equal(model.starter, true)
  assert.match(model.run, /^\d+T\d+Z$/)
  assert.deepEqual(model.schema, schema)
  assert.equal(model.window, 3)
  for (const label of ['open_palm', 'pinch']) {
    assert.ok(model.trainingWindows[label] > 0)
    assert.ok(model.trainingImages[label] > 0)
  }
  ort.env.wasm.numThreads = 1
  const bytes = await readFile(new URL(model.run + '.onnx', root))
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
  })
  try {
    assert.deepEqual(session.inputNames, ['frames'])
    assert.deepEqual(session.inputMetadata[0].shape, [
      1,
      model.window,
      schema.features,
    ])
    assert.deepEqual(session.outputNames, ['probabilities', 'embedding'])
    assert.deepEqual(session.outputMetadata[1].shape, [1, 32])
    assert.deepEqual(session.outputMetadata[0].shape, [1, schema.labels.length])
  } finally {
    await session.release()
  }
})
