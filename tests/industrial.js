// Single-frame sensor transfers, independent of the native test generators.
// The middle and right thirds are green and blue, regardless of CFA phase.
export const industrial = [
  ['Bayer.JAI', 'JAI SDK (Bayer)', 643, 481, 'BGGR', 12, 4],
  ['Mono.jai', 'JAI SDK (monochrome)', 641, 479, 'mono', 10, 6],
  ['Grasshopper.raw', 'Point Grey GRAS-50S5C', 2440, 2048, 'GBRG', 14, 2],
  ['SVS.raw', 'SVS SVS625CL', 2448, 2050, 'RGGB', 12, 0],
  ['Grab.raw', 'JAI BB-500CL', 2448, 2058, 'RGGB', 14, 0],
  ['SDK.raw', 'JAI BB-500CL / BB-500GE', 2456, 2058, 'RGGB', 10, 6],
  ['Snap.RAW12', 'apertus AXIOM (CMV12000)', 4096, 3072, 'GBRG', 12, 0],
  ['Alpha.raw16', 'apertus AXIOM (CMV12000)', 4096, 3072, 'RGGB', 12, 4],
  ['Daylight.raw16', 'apertus AXIOM (CMV12000)', 4096, 3072, 'GBRG', 12, 4],
  ['Frame.raw12', 'apertus AXIOM Beta (HDMI)', 3840, 2160, 'GBRG', 12, 0],
]

export function industrialBars([name, , w, h, pattern, bits, shift]) {
  const sdk = /\.jai$/i.test(name), monochrome = pattern === 'mono'
  const registered = name === 'Snap.RAW12', packed = /\.raw12$/i.test(name)
  const start = sdk ? 56 : 0, end = start + w * h * (packed ? 1.5 : 2)
  const daylight = name === 'Daylight.raw16'
  const b = Buffer.alloc(end + (registered || daylight ? 256 : 0))
  if (sdk) {
    b.write('JAI_RAW')
    b.writeUInt32LE(47, 8)
    b.writeUInt32LE(monochrome ? 0x01100003 : 0x01100013, 16)
    b.writeUInt32LE(w, 24)
    b.writeUInt32LE(h, 28)
    b.writeUInt32LE(5, 32)
    b.writeUInt32LE(7, 36)
    b.writeUInt32LE(end - start, 48)
  }
  if (registered || daylight) {
    const offset = daylight ? 1824 : 2047
    for (const [i, value] of [[1, 3072], [67, 1], [68, daylight ? 9 : 0], [69, 2], [71, 1046], [79, 1],
      [82, daylight ? 3122 : 1822], [85, 257], [87, offset], [88, offset], [89, daylight ? 2730 : 35477], [94, 7], [117, 1]]) {
      b.writeUInt16LE(value, end + 2 * i)
    }
  }
  const cfa = Array.from(pattern, letter => 'RGB'.indexOf(letter))
  const black = w >= 3840 ? 128 : 0
  for (let y = 0; y < h; y++) {
    const level = (2 ** bits - 1 - black) * (0.22 + 0.69 * y / h + 0.06 * Math.sin(y / 13))
    const codes = [black + Math.round(level * 0.22), black + Math.round(level)]
    const row = start + w * (registered ? y ^ 1 : y) * (packed ? 1.5 : 2)
    for (let x = 0; x < w; x++) {
      const band = Math.floor(x * 3 / w), channel = cfa[2 * (y % 2) + x % 2]
      const code = registered && (x < 8 || x >= w - 8) ? black : codes[monochrome || channel === band ? 1 : 0]
      if (packed) {
        const i = row + Math.floor(3 * x / 2)
        if (x % 2) {
          b[i] |= code >> 8
          b[i + 1] = code
        } else {
          b[i] = code >> 4
          b[i + 1] = code << 4
        }
      } else b.writeUInt16LE(code << shift, row + x * 2)
    }
  }
  if (w === 3840) {
    const stride = 3 * w / 2
    for (const y of [0, 1, h - 2, h - 1]) {
      for (const x of [0, stride - 3]) b.set([126 + y % 2, 9, y % 2 ? 170 : 85], y * stride + x)
    }
  }
  return b
}
