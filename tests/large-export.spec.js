import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { initialEdit, newNode, pack, geometry } from '../src/edits.js'

test.beforeEach(async ({ page }) => {
  const sources = new Map(await Promise.all(['draw.js', 'large-export.js'].map(async name =>
    [name, await readFile(`src/${name}`, 'utf8')])))
  await page.route('**/__bands/*', route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1)
    return name === 'test'
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Export test</title>' })
      : route.fulfill({ contentType: 'text/javascript', body: sources.get(name) })
  })
  await page.goto('/__bands/test')
})

// Use the production WASM with an intentionally small tile. This makes
// strip boundaries, partial JPEG blocks and rotations cheap to check in
// every build, without needing a private 407 MP photograph.
test('streamed PNG and JPEG preserve mask, grain and vignette coordinates through cropped quarter turns', async ({ page }) => {
  const root = { width: 263, height: 197 }
  const edit = initialEdit('Alpine')
  edit.grain = 29
  edit.vignette = 46
  edit.nodes.push({ ...newNode(), mask: 1, exposure: .6, centerX: 36, centerY: 59, radius: 36, feather: 51, angle: 33 })
  edit.nodes.push({ ...newNode(), mask: 2, invert: true, saturation: -54, temperature: -9, centerX: 72, centerY: 23 })
  const nodes = edit.nodes.map(n => ({ values: pack(n), mask: n.mask &&
    [n.mask, n.centerX, n.centerY, n.radius, n.feather, n.angle, +n.invert] }))
  const cases = [0, 1, 2, 3].flatMap(rotation => {
    const shot = { ...edit, rotation, crop: [.041, .083, .849, .786] }
    return [Infinity, 173].map(edge => ({ edit: shot, dims: geometry(root, shot, edge) }))
  })
  const results = await page.evaluate(async ({ root, nodes, cases }) => {
    const { exportBands } = await import('./large-export.js')
    const { instance } = await WebAssembly.instantiateStreaming(fetch('/grading.wasm'))
    const wasm = instance.exports
    wasm.__wasm_call_ctors()
    const allocate = n => wasm.blood_alloc(n, 16) >>> 0
    const p = allocate(root.width * root.height * 4)
    const params = allocate(84), mask = allocate(28)
    const pixels = new Uint8Array(wasm.memory.buffer, p, root.width * root.height * 4)
    const source = new ImageData(root.width, root.height)
    for (let i = 0; i < pixels.length; i += 4) {
      const x = (i / 4) % root.width, y = Math.floor(i / 4 / root.width)
      source.data.set([(x + 11 * y) & 255, (97 + 7 * x + y) & 255, (x ^ y) & 255, 255], i)
    }
    const image = new OffscreenCanvas(root.width, root.height)
    image.getContext('2d').putImageData(source, 0, 0)
    const grade = (data, shot, w, h, offset) => {
      pixels.set(data)
      for (const n of nodes) {
        new Float32Array(wasm.memory.buffer, params, 21).set(n.values)
        if (n.mask) new Float32Array(wasm.memory.buffer, mask, 7).set(n.mask)
        const ok = n.mask ? wasm.masked_grade(p, data.length, params, 21, mask, 7, w, h, offset)
          : wasm.grade(p, data.length, params, 21)
        if (!ok) throw new Error('Grade failed')
      }
      if (!wasm.finish(p, data.length, w, h, offset, shot.vignette, shot.grain)) throw new Error('Finish failed')
      return pixels.subarray(0, data.length)
    }
    const results = []
    for (const { edit, dims } of cases) {
      const { width, height, cw, ch } = dims
      // Compute source coordinates directly; the oracle uses neither
      // the production canvas transform nor its row/column clipping.
      const input = new Uint8Array(width * height * 4)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const total = [0, 0, 0, 0]
        const left = x * cw, top = y * ch
        for (let j = Math.floor(top / height); j * height < top + ch; j++) {
          const dy = Math.min(top + ch, (j + 1) * height) - Math.max(top, j * height)
          for (let i = Math.floor(left / width); i * width < left + cw; i++) {
            const dx = Math.min(left + cw, (i + 1) * width) - Math.max(left, i * width)
            const u = i + dims.x, v = j + dims.y
            const sx = [u, v, root.width - 1 - u, root.width - 1 - v][edit.rotation]
            const sy = [v, root.height - 1 - u, root.height - 1 - v, u][edit.rotation]
            const p = 4 * (sy * root.width + sx)
            for (let k = 0; k < 4; k++) total[k] += dx * dy * source.data[p + k]
          }
        }
        input.set(total.map(value => Math.round(value / (cw * ch))), 4 * (y * width + x))
      }
      const reference = grade(input, edit, width, height, 0).slice()
      const buffer = pixels.subarray(0, 512 + 8 * width * 4 + 2 + 1152 * Math.ceil(width / 8))
      for (const vertical of [false, true]) {
        const slabs = []
        for (let i = 0; i < (vertical ? root.width : root.height); i += 37) {
          const x = vertical ? i : 0, y = vertical ? 0 : i
          const w = vertical ? Math.min(37, root.width - x) : root.width
          const h = vertical ? root.height : Math.min(37, root.height - y)
          slabs.push({ x, y, image: await createImageBitmap(image, x, y, w, h) })
        }
        for (const type of ['image/png', 'image/jpeg']) {
          let start = 0, strips = 0
          const apply = (data, edit, w, h, offset) => {
            if (w !== width || h !== height || start !== offset || data.length > buffer.length) {
              throw new Error('Incorrect strip coordinates or size')
            }
            start += data.length / 4
            strips++
            return grade(data, edit, w, h, offset)
          }
          const file = await exportBands({ ...root, slabs }, edit, dims, type, 1, buffer, wasm, apply)
          const bitmap = await createImageBitmap(file)
          if (file.type !== type || bitmap.width !== width || bitmap.height !== height || start !== width * height) {
            throw new Error('Incomplete export')
          }
          const ctx = new OffscreenCanvas(width, height).getContext('2d')
          ctx.drawImage(bitmap, 0, 0)
          bitmap.close()
          const decoded = ctx.getImageData(0, 0, width, height).data
          let max = 0, total = 0
          for (let i = 0; i < decoded.length; i++) {
            const delta = Math.abs(decoded[i] - reference[i])
            max = Math.max(max, delta)
            total += delta
          }
          results.push({ type, rotation: edit.rotation, width, vertical, strips, max, mean: total / decoded.length })
        }
        for (const { image } of slabs) image.close()
      }
    }
    return results
  }, { root, nodes, cases })
  expect(results).toHaveLength(32)
  for (const result of results) {
    const label = JSON.stringify(result)
    expect(result.strips, label).toBeGreaterThan(2)
    if (result.type === 'image/png') expect(result.max, label).toBe(0)
    else {
      expect(result.max, label).toBeLessThanOrEqual(5)
      expect(result.mean, label).toBeLessThan(.8)
    }
  }
})

test('segmented previews match across slab edges, scratch sizes and out-of-order export bands', async ({ page }) => {
  const root = { width: 1181, height: 769 }
  const cases = [0, 1, 2, 3].flatMap(rotation => [1001, 756, 151, 40, 1].map(edge => {
    const edit = { rotation, crop: [.103, .055, .864, .893] }
    return { edit, dims: geometry(root, edit, edge) }
  }))
  const result = await page.evaluate(async ({ root, cases }) => {
    const { draw } = await import('./draw.js')
    const { instance } = await WebAssembly.instantiateStreaming(fetch('/grading.wasm'))
    const wasm = instance.exports
    wasm.__wasm_call_ctors()
    const bytes = 8 * 1024 * 1024
    const p = wasm.blood_alloc(bytes, 16) >>> 0
    const tile = new Uint8Array(wasm.memory.buffer, p, bytes)
    const image = new OffscreenCanvas(root.width, root.height)
    const source = new ImageData(root.width, root.height)
    for (let y = 0; y < root.height; y++) for (let x = 0; x < root.width; x++) {
      source.data.set([(x * 43 + y * 197) & 255, (x ^ y) & 255, (x + y) % 2 ? 255 : 0, 255],
        (y * root.width + x) * 4)
    }
    image.getContext('2d').putImageData(source, 0, 0)
    const parts = [[], []]
    for (let x = 0; x < root.width; x += 137) {
      parts[0].push({ x, y: 0, image: await createImageBitmap(image, x, 0, Math.min(137, root.width - x), root.height) })
    }
    for (let y = 0; y < root.height; y += 137) {
      parts[1].push({ x: 0, y, image: await createImageBitmap(image, 0, y, root.width, Math.min(137, root.height - y)) })
    }
    let pixels = 0
    for (const { edit, dims } of cases) {
      const { width, height, cw } = dims
      const render = (slabs, scratch, first = 0, n = height) => {
        const ctx = draw({ ...root, slabs }, edit, dims, scratch, wasm, first, n)
        const data = ctx.getImageData(0, 0, width, n).data
        ctx.canvas.width = 0
        return data
      }
      const expected = render([{ x: 0, y: 0, image }], tile)
      // A 40px preview and the one-pixel export both need multiple input
      // strips per output row with this deliberately limited scratch space.
      const scratch = tile.subarray(0, 32 * width + 4 * (cw + width) * 17)
      for (const slabs of parts) {
        for (let end = height; end > 0; end -= 31) {
          const first = Math.max(0, end - 31)
          const data = render(slabs, scratch, first, end - first)
          for (let i = 0; i < data.length; i++) {
            if (data[i] !== expected[4 * first * width + i] || (i % 4 === 3 && data[i] !== 255)) {
              throw new Error(`Seam at ${width}x${height}, turn ${edit.rotation}, band ${first}, byte ${i}`)
            }
          }
          pixels += data.length / 4
        }
      }
    }
    for (const slab of parts.flat()) slab.image.close()
    return pixels
  }, { root, cases })
  expect(result).toBe(cases.reduce((sum, { dims }) => sum + 2 * dims.width * dims.height, 0))
})

test('quarter turns reuse a segmented preview only for the identical pixel footprint', async ({ page }) => {
  const root = { width: 313, height: 207 }
  const crops = [[0, 0, 1, 1], [31, 14, 259, 163].map((n, i) => n / (i % 2 ? root.height : root.width))]
  const cases = []
  for (let [x, y, w, h] of crops) {
    const angles = []
    for (let rotation = 0; rotation < 4; rotation++) {
      const edit = { rotation, crop: [x, y, w, h] }
      angles.push({ edit, dims: geometry(root, edit, 101) })
      ;[x, y, w, h] = [1 - y - h, x, h, w]
    }
    for (const [i, angle] of [0, 1, 3, 2, 0, 3, 1, 2].entries()) {
      cases.push({ ...angles[angle], miss: i === 0 })
    }
  }
  // Moving the left edge just one source pixel must invalidate the match,
  // even with identical output dimensions.
  const last = cases.at(-1)
  cases.push({ ...last, dims: { ...last.dims, x: last.dims.x + 1 }, miss: true })
  const result = await page.evaluate(async ({ root, cases }) => {
    const { draw, previewFrame } = await import('./draw.js')
    const { instance } = await WebAssembly.instantiateStreaming(fetch('/grading.wasm'))
    const wasm = instance.exports
    wasm.__wasm_call_ctors()
    const bytes = 256 * 1024
    const ptr = wasm.blood_alloc(bytes, 16) >>> 0
    const tile = new Uint8Array(wasm.memory.buffer, ptr, bytes)
    const image = new OffscreenCanvas(root.width, root.height)
    const source = new ImageData(root.width, root.height)
    for (let i = 0; i < source.data.length; i += 4) {
      source.data.set([i % 251, i % 73, i % 167, 255], i)
    }
    image.getContext('2d').putImageData(source, 0, 0)
    const photo = { ...root, slabs: [{ x: 0, y: 0, image }] }
    const cache = new Map()
    const noRead = { area_rows() { throw new Error('Unexpected resampling on a cache hit') } }
    for (const { edit, dims, miss } of cases) {
      const { width, height } = dims
      const expected = draw(photo, edit, dims, tile, wasm).getImageData(0, 0, width, height)
      const frame = previewFrame(cache, photo, edit, dims, tile, miss ? wasm : noRead)
      if (frame.width !== width || frame.height !== height || frame.data.some((v, i) => v !== expected.data[i])) {
        throw new Error(`Incorrect preview for ${JSON.stringify(dims)} at ${edit.rotation}`)
      }
      if (previewFrame(cache, photo, edit, dims, tile, noRead) !== frame) throw new Error('Repeated read')
    }
    return cache.size
  }, { root, cases })
  expect(result).toBe(3)
})
