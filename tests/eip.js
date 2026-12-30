import { crc32 } from 'node:zlib'

// Model Capture One's manifest editing reserve and alignment bytes.
// Use the supplied local camera file unmodified.
export function packEip(raw, name) {
  const xml = Buffer.from(`<Manifest>\n<File><RawPath>${name}</RawPath></File>\n</Manifest>`)
  const members = [[name, raw], ['manifest70.xml', Buffer.concat([xml, Buffer.alloc(16384)])], ['manifest.xml', xml],
    [`CaptureOne/Settings50/${name}.cos`, Buffer.from('<RawPath>ignored.IIQ</RawPath>')]]
  let offset = 0
  const records = [], directory = []
  for (const [key, bytes] of members) {
    if (key === 'manifest.xml') {
      const gap = (4 - offset % 4) % 4
      records.push(Buffer.alloc(gap, 0x50))
      offset += gap
    }
    const extra = Buffer.alloc(4)
    if (key.startsWith('manifest')) extra.writeUInt32LE(xml.length)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt32LE(crc32(bytes), 14)
    header.writeUInt32LE(bytes.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(key.length, 26)
    header.writeUInt16LE(4, 28)
    const index = Buffer.alloc(46)
    index.writeUInt32LE(0x02014b50)
    index.writeUInt16LE(20, 4)
    header.copy(index, 6, 4, 30)
    index.writeUInt32LE(offset, 42)
    directory.push(index, Buffer.from(key), extra)
    records.push(header, Buffer.from(key), extra, bytes)
    offset += 34 + key.length + bytes.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(members.length, 8)
  end.writeUInt16LE(members.length, 10)
  end.writeUInt32LE(directory.reduce((size, b) => size + b.length, 0), 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...records, ...directory, end])
}
