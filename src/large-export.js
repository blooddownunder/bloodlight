import { draw } from './draw.js'

// A 407 MP photograph exceeds the maximum area of a Chromium canvas.
// Keep only a few scanlines live while encoding, with grading coordinates
// relative to the final photograph even after a crop or quarter turn.
export function exportBands(original, edit, dims, type, quality, pixels, wasm, apply) {
  const { width, height } = dims
  const band = (y, rows) => {
    const ctx = draw(original, edit, dims, pixels, wasm, y, rows)
    try {
      const frame = ctx.getImageData(0, 0, width, rows)
      if (ctx.isContextLost?.() || frame.data[3] !== 255) throw new Error('Image too large. Reduce the output size.')
      return apply(frame.data, edit, width, height, width * y)
    } finally { ctx.canvas.width = ctx.canvas.height = 0 }
  }
  return type === 'image/jpeg' ? jpegBands(width, height, quality, pixels, wasm.jpeg_band, band)
    : pngBands(width, height, pixels.length, band)
}

export function jpegBands(width, height, quality, pixels, encode, render) {
  // The input and output reuse disjoint parts of the grading tile. Blood
  // bounds the header and each restart interval even with byte stuffing.
  const bytes = 8 * width * 4 + 2 + 1152 * Math.ceil(width / 8)
  const rows = 8 * Math.floor((pixels.length - 512) / bytes)
  if (rows < 8) throw new Error('Image too wide for JPEG export')
  const parts = []
  for (let y = 0; y < height; y += rows) {
    const n = render(y, Math.min(rows, height - y)).length
    const size = encode(pixels.byteOffset, n, pixels.byteOffset + n, pixels.length - n,
      width, height, y, Math.round(quality * 100))
    if (!size) throw new Error('Could not encode the JPEG')
    parts.push(new Blob([pixels.subarray(n, n + size)]))
  }
  return new Blob(parts, { type: 'image/jpeg' })
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})

function chunk(type, data) {
  const head = new Uint8Array(8), tail = new Uint8Array(4)
  new DataView(head.buffer).setUint32(0, data.length)
  let crc = 0xffffffff
  for (let i = 0; i < 4; i++) {
    head[4 + i] = type.charCodeAt(i)
    crc = (crc >>> 8) ^ crcTable[(crc ^ head[4 + i]) & 255]
  }
  for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ data[i]) & 255]
  new DataView(tail.buffer).setUint32(0, ~crc)
  return new Blob([head, data, tail])
}

// Sub filtering restarts at each row. PNG uses one zlib stream, even
// when the browser splits the compressed bytes across many IDAT chunks.
export async function pngBands(width, height, capacity, render) {
  if (typeof CompressionStream !== 'function') throw new Error('This browser cannot stream PNG. Choose JPEG or a smaller size.')
  const ihdr = new Uint8Array(13)
  const header = new DataView(ihdr.buffer)
  header.setUint32(0, width)
  header.setUint32(4, height)
  ihdr.set([8, 6], 8)
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)]
  const stride = 4 * width
  const rows = Math.floor(capacity / stride)
  if (!rows) throw new Error('Image too wide for PNG export')
  let row = 0
  const input = new ReadableStream({
    pull(controller) {
      if (row === height) return controller.close()
      const count = Math.min(height - row, rows)
      const pixels = render(row, count)
      const filtered = new Uint8Array(count * (stride + 1))
      for (let j = 0; j < count; j++) {
        const start = j * stride
        filtered[start + j] = 1
        filtered.set(pixels.subarray(start, start + 4), start + j + 1)
        for (let i = start + 4; i < start + stride; i++) filtered[i + j + 1] = pixels[i] - pixels[i - 4]
      }
      row += count
      controller.enqueue(filtered)
    },
  })
  // Browsers may return very small deflate fragments. Coalesce them
  // before creating immutable Blob parts for a multi-hundred-MB PNG.
  const pending = new Uint8Array(1024 ** 2)
  let used = 0
  await input.pipeThrough(new CompressionStream('deflate')).pipeTo(new WritableStream({
    write(bytes) {
      for (let i = 0; i < bytes.length;) {
        const n = Math.min(pending.length - used, bytes.length - i)
        pending.set(bytes.subarray(i, i + n), used)
        used += n
        i += n
        if (used === pending.length) {
          parts.push(chunk('IDAT', pending))
          used = 0
        }
      }
    },
  }))
  if (used) parts.push(chunk('IDAT', pending.subarray(0, used)))
  parts.push(chunk('IEND', new Uint8Array()))
  return new Blob(parts, { type: 'image/png' })
}
