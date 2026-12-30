const worker = new Worker(new URL('./renderer.js', import.meta.url), { type: 'module' })
const requests = new Map()
let serial = 0, failed = false

worker.onmessage = ({ data: { id, error, result } }) => {
  const { resolve, reject } = requests.get(id)
  requests.delete(id)
  if (error) reject(new Error(error))
  else resolve(result)
}
worker.onerror = () => {
  failed = true
  for (const { reject } of requests.values()) reject(new Error('Image engine unavailable. Reload to retry.'))
  requests.clear()
}
export function run(name, args) {
  return new Promise((resolve, reject) => {
    if (failed) return reject(new Error('Image engine unavailable. Reload to retry.'))
    const id = ++serial
    requests.set(id, { resolve, reject })
    worker.postMessage({ id, name, args })
  })
}
