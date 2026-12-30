function context(width, height) {
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error(`Could not create a ${width} × ${height} canvas. Try a smaller image size.`)
  return ctx
}

function paint(ctx, bitmap, rotation, { w, h, x, y }, row, scaleX, scaleY) {
  ctx.translate(0, -row)
  ctx.scale(scaleX, scaleY)
  ctx.translate(w / 2 - x, h / 2 - y)
  ctx.rotate(rotation * Math.PI / 2)
  if (bitmap.slabs) {
    ctx.imageSmoothingEnabled = false
    for (const slab of bitmap.slabs) {
      ctx.drawImage(slab.image, slab.x - bitmap.width / 2, slab.y - bitmap.height / 2)
    }
  } else ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  ctx.resetTransform()
}

// Interpolating each bitmap separately clamps the filter to the slab edges.
// Assemble unscaled, oriented scanlines and integrate in crop coordinates.
// A partial output pixel can span any number of these input strips. Keep
// only one row of 64-bit sums, the input and its output in the grading tile.
function reduce(ctx, bitmap, rotation, dims, pixels, wasm, row, rows) {
  const { width, height, cw, ch } = dims
  let sy = Math.floor(row * ch / height), dy = row
  const end = Math.ceil((row + rows) * ch / height)
  const source = width * 32
  const capacity = Math.min(end - sy, Math.floor((pixels.length - source) / (4 * (cw + width))))
  if (capacity < 1) throw new Error('Insufficient memory to resize this image')
  const dest = source + capacity * cw * 4
  const base = pixels.byteOffset
  const strip = context(cw, capacity)
  try {
    while (sy < end) {
      const n = Math.min(end - sy, capacity)
      const next = Math.floor((sy + n) * height / ch)
      strip.clearRect(0, 0, cw, n)
      paint(strip, bitmap, rotation, dims, sy, 1, 1)
      const frame = strip.getImageData(0, 0, cw, n)
      pixels.set(frame.data, source)
      const length = (next - dy) * width * 4
      if (strip.isContextLost?.() || !wasm.area_rows(base + source, frame.data.length, base + dest, length,
        base, width * 4, cw, ch, width, height, sy, dy)) throw new Error('Could not resize this image')
      if (length) {
        const data = new Uint8ClampedArray(pixels.buffer, base + dest, length)
        ctx.putImageData(new ImageData(data, width, next - dy), 0, dy - row)
      }
      sy += n
      dy = next
    }
  } finally { strip.canvas.width = strip.canvas.height = 0 }
}

// Preview, thumbnail and export use the same crop and rotation. A partial
// canvas draws only the requested rows of the final, oriented photograph.
export function draw(bitmap, edit, dims, pixels, wasm, row = 0, rows = dims.height) {
  const { width, height, cw, ch } = dims
  const ctx = context(width, rows)
  if (bitmap.slabs && (cw !== width || ch !== height)) {
    reduce(ctx, bitmap, edit.rotation, dims, pixels, wasm, row, rows)
  } else {
    ctx.imageSmoothingQuality = 'high'
    paint(ctx, bitmap, edit.rotation, dims, row, width / cw, height / ch)
  }
  return ctx
}

// Integer area weights commute with quarter turns. Match the actual source
// rectangle and output grid: rotating a fractional crop can round an edge
// to a different site. Browser interpolation has no such symmetry guarantee.
function previewKey(segmented, rotation, { x, y, w, h, cw, ch, width, height }) {
  if (!segmented) return [rotation, x, y, cw, ch, width, height].join()
  for (let i = 0; i < rotation; i++) {
    [x, y, w, h, cw, ch, width, height] = [y, w - x - cw, h, w, ch, cw, height, width]
  }
  return [x, y, cw, ch, width, height].join()
}

// Move whole RGBA words without another round trip through premultiplied
// canvas colours. Grading, masks and effects run on the new grid afterwards.
function turn(frame, turns) {
  const { width: w, height: h, data } = frame
  const result = turns === 2 ? new ImageData(w, h) : new ImageData(h, w)
  const input = new Uint32Array(data.buffer, data.byteOffset, w * h)
  const output = new Uint32Array(result.data.buffer)
  const [start, dx, dy] = turns === 1 ? [(h - 1) * w, -w, 1]
    : turns === 2 ? [w * h - 1, -1, -w] : [w - 1, w, -1]
  let p = 0
  for (let y = 0; y < result.height; y++) {
    let i = start + y * dy
    for (let x = 0; x < result.width; x++, i += dx) output[p++] = input[i]
  }
  return result
}

export function previewFrame(cache, bitmap, edit, dims, pixels, wasm) {
  const { rotation } = edit
  const key = previewKey(bitmap.slabs, rotation, dims)
  const saved = cache.get(key)
  if (saved?.rotation === rotation) return saved.frame
  let frame
  if (saved) {
    frame = turn(saved.frame, (rotation - saved.rotation + 4) % 4)
  } else {
    const ctx = draw(bitmap, edit, dims, pixels, wasm)
    frame = ctx.getImageData(0, 0, dims.width, dims.height)
    if (cache.size >= 3) cache.delete(cache.keys().next().value)
  }
  cache.set(key, { rotation, frame })
  return frame
}
