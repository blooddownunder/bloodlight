import { initialEdit } from './edits.js'
import { settings } from './settings.js'

const sampleNames = ['Braies', 'Lakeside', 'Portrait', 'Tide', 'Highlands', 'Nightfall',
  'Banksia', 'RedEarth', 'Boats', 'Pines', 'Kingfisher', 'Summit']
const samplePrefix = 'studio:'

export function record(id, name, thumb, sampleIndex = null) {
  const sample = sampleIndex !== null
  const history = [{ label: sample ? 'Original' : 'Imported', edit: initialEdit() }]
  if (id === `${samplePrefix}Braies`) history.push({ label: 'Alpine', edit: initialEdit('Alpine') })
  return { id, name, sample, thumb, rating: 0, flag: 0, history, cursor: history.length - 1,
    added: sample ? -sampleIndex : Date.now(), snapshots: [] }
}

function samples() {
  return sampleNames.map((name, i) => record(samplePrefix + name, `${name}.jpg`, `/thumbs/${name}.jpg`, i))
}

function transaction(db, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['photos', 'files'], mode)
    let request
    try {
      request = action(tx.objectStore('photos'), tx.objectStore('files'))
    } catch (error) {
      // A synchronous error while queuing a later write must roll back any
      // earlier writes (in particular, the original file for a new copy).
      tx.abort()
      reject(error)
      return
    }
    tx.oncomplete = () => resolve(request?.result)
    tx.onabort = () => reject(tx.error ?? new Error('Library write cancelled'))
    // Writes are all queued synchronously. Commit now so an immediate reload
    // doesn't cancel the last rating or flag while waiting for another task.
    if (mode === 'readwrite') tx.commit?.()
  })
}

function connect() {
  return new Promise((resolve, reject) => {
    // Keep the original database identifier so pre-rename libraries still open.
    const request = indexedDB.open('lightflow-blood', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('photos', { keyPath: 'id' })
      request.result.createObjectStore('files')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function loadPhotos(db) {
  const rows = await transaction(db, 'readonly', photos => photos.getAll())
  // Old sample originals have changed, even where filenames match. Keep their
  // histories in IndexedDB without applying edits or thumbnails to new images.
  const current = rows.filter(p => !p.sample || p.id.startsWith(samplePrefix))
  const initialized = settings.get('catalog-initialized')
  const upgrading = rows.length !== current.length && initialized !== samplePrefix && !current.some(p => p.sample)
  if ((!rows.length && !initialized) || upgrading) {
    const initial = samples()
    await transaction(db, 'readwrite', photos => { for (const p of initial) photos.put(p) })
    settings.set('catalog-initialized', samplePrefix)
    current.push(...initial)
  }
  return current.sort((a, b) => b.added - a.added)
}

export async function openCatalog() {
  const connection = connect()
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Library timed out')), 4000)
  })
  try {
    const db = await Promise.race([connection, timeout])
    const photos = await Promise.race([loadPhotos(db), timeout])
    return catalog(photos, db)
  } catch {
    // A late connection must never replace or persist a temporary session.
    connection.then(db => db.close(), () => {})
    return catalog(samples(), null)
  } finally {
    clearTimeout(timer)
  }
}

function catalog(photos, db) {
  // The editor already holds each photo's metadata and edits in memory.
  const originals = db ? null : new Map()
  return {
    photos,
    temporary: !db,
    async save(photo, file) {
      if (!db) {
        if (file) originals.set(photo.id, file)
        return
      }
      return transaction(db, 'readwrite', (photos, files) => {
        if (file) files.put(file, photo.id)
        photos.put(photo)
      })
    },
    async remove(id) {
      if (!db) return originals.delete(id)
      return transaction(db, 'readwrite', (photos, files) => {
        files.delete(id)
        photos.delete(id)
      })
    },
    source(photo) {
      if (photo.sample) return `/samples/${photo.name}`
      if (!db) return originals.get(photo.id)
      return transaction(db, 'readonly', (_, files) => files.get(photo.id))
    },
  }
}
