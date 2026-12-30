import { open } from 'node:fs/promises'

// Synthetic Imacon private arrays. The tiny magenta strip is an unrelated
// preview. The stored RGB rows are already turned; the CFA is still upright.
export async function ixpressChart(path, rgb, large) {
  const w = large ? 8160 : 4080, h = large ? 10880 : 5440
  const width = h - 8, height = w - 4
  const start = large ? 8 * 1024 ** 2 : 65536
  const bytes = rgb ? width * height * 6 : w * h * 2
  const b = Buffer.alloc(4096)
  b.write('MM')
  b.writeUInt16BE(42, 2)
  b.writeUInt32BE(8, 4)
  const tags = [
    [254, 4, 1, 1], [256, 4, 1, 16], [257, 4, 1, 12], [258, 3, 3, 224],
    [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, 1024], [277, 3, 1, 3], [278, 4, 1, 12],
    [279, 4, 1, 576], [0xb4c3, 1, bytes, start], [rgb ? 0xb4c7 : 0xb4c2, 1, 298, 512],
  ]
  b.writeUInt16BE(tags.length, 8)
  for (const [i, [tag, kind, n, value]] of tags.entries()) {
    const pos = 10 + i * 12
    b.writeUInt16BE(tag, pos)
    b.writeUInt16BE(kind, pos + 2)
    b.writeUInt32BE(n, pos + 4)
    if (kind === 3 && n === 1) b.writeUInt16BE(value, pos + 8)
    else b.writeUInt32BE(value, pos + 8)
  }
  for (let i = 0; i < 3; i++) b.writeUInt16BE(8, 224 + 2 * i)
  b.fill(Buffer.from([255, 0, 255]), 1024, 1600)
  b.writeUInt32BE(294, 512)
  const base = 512 + (rgb ? 78 : 40)
  for (const [i, v] of [w, h, 2, 2, 4, 4].entries()) b.writeUInt32BE(v, base + 4 * i)
  for (let i = 0; i < 3; i++) b.writeFloatBE(1, base + 76 + 4 * i)
  b.writeUInt16BE(128, base + 202)
  const out = await open(path, 'wx')
  try {
    await out.truncate(start + bytes)
    await out.write(b)
    // Only the central patch band needs nonzero codes. Keep the largest
    // generated file sparse even during the over-512 MiB browser test.
    if (rgb) {
      const row = Buffer.alloc(6 * width)
      for (let x = 0; x < width; x++) row.writeUInt16BE(36000, 6 * x + 2 * Math.floor(3 * x / width))
      const rows = Buffer.concat(Array(128).fill(row))
      await out.write(rows, 0, rows.length, start + (height / 2 - 64) * row.length)
    } else {
      const stripe = Buffer.alloc(256)
      for (let y = 0; y < h; y++) {
        const band = 2 - Math.floor(3 * y / h)
        for (let x = 0; x < 128; x++) stripe.writeUInt16BE(x % 2 + y % 2 === band ? 36000 : 0, x * 2)
        await out.write(stripe, 0, stripe.length, start + (w * y + w / 2 - 64) * 2)
      }
    }
  } finally {
    await out.close()
  }
  return { header: b, width, height }
}
