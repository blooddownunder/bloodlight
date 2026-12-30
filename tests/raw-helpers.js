import { expect } from '@playwright/test'

// Little-endian classic TIFF. The caller supplies the file offsets of
// values larger than four bytes and leaves space for the next-IFD link.
export function putIfd(buffer, offset, tags) {
  buffer.writeUInt16LE(tags.length, offset)
  tags.forEach(([tag, type, count, value], i) => {
    const p = offset + 2 + 12 * i
    buffer.writeUInt16LE(tag, p)
    buffer.writeUInt16LE(type, p + 2)
    buffer.writeUInt32LE(count, p + 4)
    buffer.writeUInt32LE(value, p + 8)
  })
}

// Read persisted rows and source digests, independently of the active worker.
// Optionally simulate a library from an earlier version before reloading.
export async function catalog(page, change) {
  // Let the preview's thumbnail transaction start before modifying its row.
  if (change) await expect(page.locator('#frame')).not.toHaveAttribute('aria-busy', 'true')
  return page.evaluate(async change => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('lightflow-blood')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const selected = localStorage.getItem('selected')
    const tx = db.transaction(['photos', 'files'], change ? 'readwrite' : 'readonly')
    const photos = tx.objectStore('photos'), files = tx.objectStore('files')
    const rows = photos.getAll(), ids = files.getAllKeys(), originals = files.getAll()
    await new Promise((resolve, reject) => {
      if (change) rows.onsuccess = () => {
        const row = rows.result.find(row => row.id === selected)
        row.meta = { ...row.meta, ...change }
        if (change.revision === null) delete row.meta.revision
        if (change.decoder === null) delete row.meta.decoder
        photos.put(row)
      }
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
    })
    db.close()
    const sources = {}
    for (const [i, file] of originals.result.entries()) {
      sources[ids.result[i]] = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))]
    }
    return { selected, rows: rows.result.filter(row => !row.sample), sources }
  }, change)
}
