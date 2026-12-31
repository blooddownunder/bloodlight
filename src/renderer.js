import { cameraPreview, decode } from './decode.js'
import { draw, previewFrame } from './draw.js'
import { bloodRevision, legacyDecoder, matchesSequence, maxFrames, rawView, sameView } from './formats.js'
import { initialEdit, presets, geometry, pack } from './edits.js'
import { createGPU } from './gpu.js'
import { exportBands } from './large-export.js'

let wasm, compiled, pixelPtr, binPtr, controlsPtr, maskPtr, pixels, bins, controls, mask

// One bounded scratch buffer handles both previews and full-size exports.
const tileSize = 2048 * 2048 * 4
function initializeGrader() {
  const grader = new WebAssembly.Instance(compiled).exports
  grader.__wasm_call_ctors()
  function allocate(bytes) {
    const p = grader.blood_alloc(bytes, 16) >>> 0
    if (!p) throw new Error('Insufficient memory for rendering')
    return p
  }
  pixelPtr = allocate(tileSize)
  binPtr = allocate(1024 * 4)
  controlsPtr = allocate(21 * 4)
  maskPtr = allocate(7 * 4)
  const { buffer } = grader.memory
  pixels = new Uint8Array(buffer, pixelPtr, tileSize)
  bins = new Uint32Array(buffer, binPtr, 1024)
  controls = new Float32Array(buffer, controlsPtr, 21)
  mask = new Float32Array(buffer, maskPtr, 7)
  wasm = grader
}
const cubeEdge = 33, quickEdge = 900
const cubeSize = cubeEdge ** 3 * 4
let gpu
createGPU(cubeEdge, quickEdge).then(renderer => { gpu = renderer }).catch(() => { gpu = null })

function grade(n, edit, width, height, start) {
  for (const node of edit.nodes) {
    if (!node.enabled || !node.opacity) continue
    controls.set(pack(node))
    if (node.mask) {
      mask.set([node.mask, node.centerX, node.centerY, node.radius, node.feather, node.angle, Number(node.invert)])
      if (!wasm.masked_grade(pixelPtr, n, controlsPtr, 21, maskPtr, 7, width, height, start)) throw new Error('Invalid mask')
    } else if (!wasm.grade(pixelPtr, n, controlsPtr, 21)) throw new Error('Invalid grade')
  }
}

function finish(n, edit, width, height, start) {
  if ((edit.vignette || edit.grain) &&
      !wasm.finish(pixelPtr, n, width, height, start, edit.vignette, edit.grain)) {
    throw new Error('Invalid effect region')
  }
  return pixels.subarray(0, n)
}

function apply(data, edit, width, height, start = 0) {
  pixels.set(data)
  grade(data.length, edit, width, height, start)
  return finish(data.length, edit, width, height, start)
}

function measure(n) {
  if (!wasm.histogram(pixelPtr, n, binPtr, 1024)) throw new Error('Invalid histogram')
  return bins.slice()
}

let original, openedId, staged
const cache = new Map()
function preview(edit, maxEdge) {
  return previewFrame(cache, original, edit, geometry(original, edit, maxEdge), pixels, wasm)
}

async function render({ edit, fast, before, clipping }) {
  const frame = preview(edit, fast ? quickEdge : 1920)
  const { width, height, data } = frame
  let output, backend = 'Blood'
  if (fast && gpu && !edit.nodes.some(node => node.mask) && wasm.cube(pixelPtr, cubeSize, cubeEdge)) {
    grade(cubeSize, edit)
    try { await gpu(data, pixels.subarray(0, cubeSize), pixels) } catch { gpu = null }
    if (gpu) {
      output = finish(data.length, edit, width, height, 0)
      backend = 'WebGPU'
    }
  }
  if (!output) output = apply(data, edit, width, height)
  const histogram = measure(output.length)
  if (clipping) {
    for (let i = 0; i < output.length; i += 4) {
      const r = output[i], g = output[i + 1], b = output[i + 2]
      if (Math.max(r, g, b) === 255) { output[i] = 255; output[i + 1] = output[i + 2] = 0 }
      if (Math.max(r, g, b) === 0) output[i + 2] = 255
    }
  }
  const result = new ImageData(new Uint8ClampedArray(output), width, height)
  const bitmap = await createImageBitmap(result)
  const unedited = before ? await createImageBitmap(frame) : null
  return { bitmap, unedited, histogram, backend }
}

async function exportPhoto({ edit, type, quality, maxEdge }) {
  const dims = geometry(original, edit, maxEdge)
  const { width, height } = dims
  if (type === 'image/webp' && Math.max(width, height) > 16383) {
    throw new Error('WebP supports up to 16383 pixels per side. Choose JPEG, PNG or a smaller size.')
  }
  if (original.slabs && type !== 'image/webp' && width * height > 32000000) {
    const blob = await exportBands(original, edit, dims, type, quality, pixels, wasm, apply)
    return { blob }
  }
  const ctx = draw(original, edit, dims, pixels, wasm)
  const rows = Math.floor(tileSize / (width * 4))
  // WebKit can draw and encode an OffscreenCanvas without exposing isContextLost.
  if (!rows || ctx.isContextLost?.()) throw new Error('Image too large. Reduce the output size.')
  for (let y = 0; y < height; y += rows) {
    const frame = ctx.getImageData(0, y, width, Math.min(rows, height - y))
    frame.data.set(apply(frame.data, edit, width, height, y * width))
    ctx.putImageData(frame, 0, y)
  }
  const blob = await ctx.canvas.convertToBlob({ type, quality })
  if (blob.type !== type) throw new Error('Format unsupported in this browser')
  return { blob }
}

const tasks = {
  async framePreview({ file, photoId, frame, meta, view }) {
    if (!meta.sequence && !meta.ser && !meta.fits) {
      const preview = await cameraPreview(file, compiled, frame, meta.frames).catch(() => ({}))
      if (preview.bitmap) return { ...preview, source: 'Camera' }
    }
    // For clips and multi-image stills, show the ungraded RAW development
    // at dialog size and release its full-resolution bitmap immediately.
    const current = photoId === openedId && (frame ?? 0) === (meta.frame ?? 0) &&
      meta.revision === bloodRevision && sameView(view, rawView(meta))
    const result = current ? { bitmap: original, meta }
      : await decode(file, compiled, 'Blood', bloodRevision, frame, view)
    try {
      if (!matchesSequence(meta, result.meta, frame, view)) return {}
      const edit = initialEdit()
      const ctx = draw(result.bitmap, edit, geometry(result.bitmap, edit, 800), pixels, wasm)
      return { bitmap: await createImageBitmap(ctx.canvas), meta: result.meta, source: 'RAW' }
    } finally {
      if (!current) result.bitmap.close()
    }
  },
  async inspect({ file, stageId, bloodCopy = false, frame, view }) {
    // A copy must succeed in Blood even in a compatibility build.
    const { bitmap, meta } = bloodCopy ? await decode(file, compiled, 'Blood', bloodRevision, frame, view) : await decode(file, compiled)
    try {
      const edit = initialEdit()
      const ctx = draw(bitmap, edit, geometry(bitmap, edit, 380), pixels, wasm)
      const thumb = await ctx.canvas.convertToBlob({ type: 'image/jpeg', quality: .88 })
      if (stageId) {
        staged?.bitmap.close()
        staged = { id: stageId, bitmap, meta }
      }
      return { thumb, width: bitmap.width, height: bitmap.height, meta }
    } finally {
      if (staged?.bitmap !== bitmap) bitmap.close()
    }
  },
  async discard({ photoId }) {
    if (staged?.id === photoId) {
      staged.bitmap.close()
      staged = null
    }
    return {}
  },
  async open({ file, photoId, decoder, revision, frame, frames, parts, modules, ser, fits, cfhd }) {
    if (frames !== undefined && (!Number.isInteger(frames) || frames < 2 || frames > maxFrames(file) ||
        !Number.isInteger(frame) || frame < 0 || frame >= frames)) throw new Error('Invalid saved RAW frame')
    // Reuse the first imported image. Demosaicing a RAW twice is expensive.
    const saved = { frames, parts, modules, ser, fits, cfhd, frame }
    const { bitmap, meta } = staged?.id === photoId ? staged : await decode(file, compiled, decoder ?? legacyDecoder(file), revision, frame, rawView(saved))
    if (bitmap === staged?.bitmap) staged = null
    if (!matchesSequence(saved, meta, frame)) {
      bitmap.close()
      throw new Error('Saved RAW sequence does not match the original file')
    }
    original?.close()
    original = bitmap
    openedId = photoId
    cache.clear()
    const small = preview(initialEdit(), 240)
    const looks = []
    for (const name of Object.keys(presets)) {
      const output = apply(small.data, initialEdit(name), small.width, small.height)
      looks.push(await createImageBitmap(new ImageData(new Uint8ClampedArray(output), small.width, small.height)))
    }
    return { width: bitmap.width, height: bitmap.height, meta, looks }
  },
  auto({ edit, index }) {
    const frame = preview(edit, 900)
    const prior = { ...edit, nodes: edit.nodes.slice(0, index), vignette: 0, grain: 0 }
    apply(frame.data, prior, frame.width, frame.height)
    measure(frame.data.length)
    if (!wasm.suggest(binPtr, 1024, controlsPtr, 8)) throw new Error('No visible pixels')
    return { values: controls.slice(0, 8) }
  },
  render, exportPhoto,
}

// Serialize operations so a queued preview never reads half of a new original.
// Install the handler synchronously: messages may arrive while the wasm
// response is in flight, before a top-level await would have completed.
let initError
let queue = WebAssembly.compileStreaming(fetch('/grading.wasm'))
  .then(module => { compiled = module })
  .catch(error => { initError = error })
self.onmessage = ({ data: { id, name, args } }) => {
  queue = queue.then(async () => {
    try {
      if (initError) throw initError
      if (!wasm) initializeGrader()
      const result = await tasks[name](args)
      const transfers = result.looks || [result.bitmap, result.unedited].filter(Boolean)
      self.postMessage({ id, result }, transfers)
    } catch (error) {
      // Blood retires a trapped instance. Rebuild its buffers on the next
      // request without reloading the photo or retrying the failed edit.
      if (error instanceof WebAssembly.RuntimeError) wasm = null
      self.postMessage({ id, error: error.message || 'Could not process this image' })
    }
  })
}
