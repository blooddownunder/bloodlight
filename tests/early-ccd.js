// Synthetic inputs only. Transfer the four DC20 responses in CCD order.
export function dc20() {
  const w = 512, b = Buffer.alloc(w * 244)
  b.writeUInt16BE(0x0120)
  b.writeUInt16LE(2, 2)
  b.writeUInt32LE(b.length, 6)
  b.writeUInt16BE(65535, 28)
  b.set([1, 19, 182, 200, 214, 171, 110], 34)
  const phases = [[56, 125, 119], [147, 86, 67], [106, 50, 144], [72, 174, 54]]
  for (let y = 2; y < 243; y++) {
    for (let x = 0; x < w; x++) {
      const response = phases[2 * (y % 2) + x % 2][Math.floor(3 * x / w)]
      b[w * y + x] = 2 + Math.round((0.035 + 0.965 * Math.floor((y - 2) / 2) / 120) * (100 + response) / 2)
    }
    b.set([0, 255, 0, 255], (y + 1) * w - 4)
  }
  return b
}

export function rollei() {
  const w = 1316, h = 1032, start = 512 + 2 * 160 * 120
  const b = Buffer.alloc(start + w * h * 5 / 4)
  b.write('DSC-Image 1.0\r\nHDR=512\r\nX  =1316\r\nY  =1032\r\nTX=160\r\nTY=120\r\n' +
    'SPE=8.0e-3 s\r\nAPT=4.5\r\nFOCLEN=30mm\r\nBLKOFS=16\r\nORI=1\r\nCUTRECT=17 3 1280 1024\r\nEOHD\r\n')
  b.fill(255, 512, start)
  const pattern = [1, 0, 2, 1]
  function at(i) {
    const x = i % w, y = Math.floor(i / w)
    const primary = pattern[2 * (y % 2) + x % 2] === Math.floor(3 * x / w)
    return 17 + Math.round((primary ? 832 : 150) * (0.24 + 0.7 * y / h))
  }
  const split = w * h * 5 / 8
  for (let i = 0, j = split; i < split; i += 5, j += 3) {
    const high = (at(j) << 20) | (at(j + 1) << 10) | at(j + 2)
    for (let k = 0; k < 5; k++) {
      b.writeUInt16BE(at(i + k) | ((high >> (24 - k * 6)) & 63) << 10, start + 2 * (i + k))
    }
  }
  return b
}

// Each four-row RADC band has three six-bit gains, two green blocks and
// two chroma blocks. One group of 24 runs spans a pair of half-width lines.
function radc() {
  const run = '0' + '11110000'.repeat(23) + '111010000'
  const data = ('010000'.repeat(3) + run.repeat(4)).repeat(128)
  return Buffer.from(data.match(/.{8}/g).map(x => parseInt(x, 2)))
}

export function pixtura() {
  const b = Buffer.alloc(3632)
  b.write('PXN\0')
  return Buffer.concat([b, radc()])
}

export function dc40() {
  const b = Buffer.alloc(1152), scan = radc()
  b.write('MM\0*')
  b.writeUInt32BE(8, 4)
  function directory(p, fields) {
    p = b.writeUInt16BE(fields.length, p)
    for (const [tag, type, count, value] of fields) {
      p = b.writeUInt16BE(tag, p)
      p = b.writeUInt16BE(type, p)
      p = b.writeUInt32BE(count, p)
      p = b.writeUInt32BE(type === 3 && count === 1 ? value * 65536 : value, p)
    }
  }
  const make = 'Eastman Kodak Company\0'
  b.write(make, 200)
  directory(8, [[271, 2, make.length, 200], [272, 2, 3, 0x34300000], [330, 4, 1, 512]])
  directory(512, [
    [256, 3, 1, 756], [257, 3, 1, 504], [258, 3, 1, 8], [259, 3, 1, 32867],
    [262, 3, 1, 32803], [273, 4, 1, 1152], [277, 3, 1, 1], [278, 3, 1, 504],
    [279, 4, 1, scan.length], [33421, 3, 2, 0x00020002], [33422, 1, 4, 0x01000201],
  ])
  return Buffer.concat([b, scan])
}

// Two different phone drivers can transfer the same ten-bit exposure.
export function mi3(qcom) {
  const w = 1976, h = 1200, step = qcom ? 2640 : 2472
  const b = Buffer.alloc(qcom ? 3170304 : 2969600, 0xed)
  const pattern = [2, 1, 1, 0]
  for (let y = 0; y < h; y++) {
    const row = y * step
    b.fill(0, row, row + step)
    for (let x = 0; x < w; x++) {
      const primary = pattern[2 * (y % 2) + x % 2] === Math.floor(x * 3 / w)
      const code = Math.round((primary ? 945 : 304) * (0.28 + 0.59 * y / h + 0.04 * Math.sin(x / 18)))
      if (qcom) {
        const bit = (x % 6) * 10
        const base = row + Math.floor(x / 6) * 8 + Math.floor(bit / 8)
        b[base] |= code << (bit % 8)
        b[base + 1] |= code >> (8 - bit % 8)
      } else {
        const base = row + Math.floor(x / 4) * 5
        b[base + x % 4] = code >> 2
        b[base + 4] |= (code & 3) << (2 * (x % 4))
      }
    }
  }
  return b
}

// The same EXIF prefix can lead into a JPEG or full-resolution CCD words.
export function konica() {
  const w = 2336, h = 1711, start = 4018
  const b = Buffer.alloc(start + 2 * w * h)
  b.writeUInt32BE(0xffd8ffe1, 0)
  b.writeUInt16BE(start - 4, 4)
  b.write('Exif\0\0II*\0', 6)
  b.writeUInt32LE(8, 16)
  function directory(pos, entries) {
    b.writeUInt16LE(entries.length, pos)
    pos += 2
    for (const [tag, type, n, value] of entries) {
      b.writeUInt16LE(tag, pos)
      b.writeUInt16LE(type, pos + 2)
      b.writeUInt32LE(n, pos + 4)
      b.writeUInt32LE(value, pos + 8)
      pos += 12
    }
  }
  const make = 'Konica Corporation\0', model = 'Konica Digital Camera KD-400Z\0'
  directory(20, [[271, 2, make.length, 80], [272, 2, model.length, 110], [34665, 4, 1, 152]])
  b.write(make, 92)
  b.write(model, 122)
  directory(164, [[34855, 3, 1, 100], [37500, 7, 688, 782], [40962, 3, 1, 2304], [40963, 3, 1, 1704]])
  b.write('KCD2115A100A', 794)
  b.writeUInt32BE(0x01800140, 2152)
  b.writeUInt32BE(0x01000100, 2156)
  for (let y = 4; y < 1708; y++) {
    for (let x = 4; x < 2308; x++) {
      const primary = (x % 2 + y % 2) === Math.floor((x - 4) / 768)
      b.writeUInt16BE(primary ? 550 : 90, start + 2 * (y * w + x))
    }
  }
  return b
}
