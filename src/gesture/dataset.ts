import type { Sample } from './features'
import schema from './schema.json'

export function recordings(
  operation: 'read' | 'add' | 'delete',
  sample?: Sample,
) {
  return new Promise<Sample[]>((resolve, reject) => {
    const request = indexedDB.open('neural-gestures', 1)
    request.onupgradeneeded = () =>
      request.result.createObjectStore('samples', { keyPath: 'id' })
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction(
        'samples',
        operation === 'read' ? 'readonly' : 'readwrite',
      )
      const store = tx.objectStore('samples')
      if (operation === 'add') store.add(sample)
      if (operation === 'delete') store.delete(sample!.id)
      const result = operation === 'read' ? store.getAll() : null
      tx.oncomplete = () => {
        db.close()
        resolve(result?.result ?? [])
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}
export function exportData(samples: Sample[]) {
  const a = document.createElement('a')
  const data = JSON.stringify({
    schema,
    exportedAt: new Date().toISOString(),
    samples,
  })
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
  a.download = 'neural-gestures-' + Date.now() + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
