import exifr from 'exifr'
import { bloodRevision, isAvi, isBraw, isCanonSequence, isCine, isClip, isCraw, isCrm, isDxo, isFits, isMlv, isMotionArchive, isMotionCam, isMov, isMraw, isMxf, isNefx, isNev,
  isR6m, isRawName, isRed, isSer, isX3i, konicaTransfer, magicLanternParts, maxFrames, photronPair, rawFormat, rawUsbPair } from './formats.js'

const maxRawSize = 512 * 1024 ** 2
const chunkSize = 8 * 1024 ** 2
const burstPrefix = 2 * 1024 ** 2
// An R6 Mark III Standard clip can place the end of its mdat header
// exactly at 4 MiB, after the movie, UUID and padding boxes.
const clipPrefix = 4 * 1024 ** 2
const tooLarge = 'RAW file exceeds the 512 MiB limit for ordinary files'
const invalidSer = 'Unsupported or incomplete SER recording'
const invalidFits = 'Unsupported or damaged FITS image'
const invalidCfhd = 'Unsupported or incomplete CineForm RAW recording'
const invalidMov = 'Select a supported ProRes RAW MOV or CineForm RAW MOV recording'
const invalidMotion = file => isMotionArchive(file)
  ? 'Select a complete MotionCam ZIP stack or recording' : 'Unsupported or incomplete MotionCam clip'

// RAWM has one logical address space; even a single photosite can span
// two files. Only join the slices touched by this read (at most 8 MiB).
// The library keeps the original Files, never this transient view.
function rawmStream({ name, parts }) {
  let size = 0
  for (const part of parts) {
    if (!Number.isSafeInteger(part.size) || part.size < 1 || part.size > 512 * 1024 ** 3 - size) {
      throw new Error('Invalid Magic Lantern RAW recording size')
    }
    size += part.size
  }
  return { name, size, slice(start, end) {
    const slices = []
    let base = 0
    for (const part of parts) {
      if (base >= end) break
      if (base + part.size > start) {
        slices.push(part.slice(Math.max(0, start - base), Math.min(part.size, end - base)))
      }
      base += part.size
    }
    return slices.length === 1 ? slices[0] : new Blob(slices)
  } }
}

// Keep the bitmap owner independent of the short-lived WASM instance.
function segmented(width, height) {
  const slabs = []
  return { width, height, slabs, close() {
    for (const slab of slabs) slab.image.close()
    slabs.length = 0
  } }
}

// IFD0 in these camera TIFFs contains a small, browser-readable preview.
// A failed RAW import must never open that preview as a finished image.
async function cameraTiff(file) {
  if (/\.(dcr|dcs)$/i.test(file.name)) return 'Kodak DCS'
  if (!/\.tiff?$/i.test(file.name)) return null
  const prefix = await file.slice(0, 106).arrayBuffer()
  const magic = new DataView(prefix).getUint32(0)
  const text = new TextDecoder('latin1').decode(prefix)
  if (magic === 0x49492a00 && text.startsWith('IIIICwaR', 8)) return 'Phase One IIQ'
  if ((magic === 0x49492a00 && /^KODAK {11}(EOS)?DCS/.test(text.slice(16))) ||
      (magic === 0x4d4d002a && text.startsWith('This image file was created by a Kodak DCS', 64))) return 'Kodak DCS'
  return null
}

// Use a separate instance for each development or embedded preview. Large
// allocations cannot detach the grading worker's persistent tile views.
function reader(file, compiled, frame, rawClip = false) {
  if (!Number.isInteger(frame) || frame < 0 || frame >= maxFrames(file)) throw new Error('Invalid RAW frame number')
  if (!Number.isSafeInteger(file.size)) throw new Error('Invalid RAW file size')
  if (!rawClip && !isClip(file) && !isCanonSequence(file) && file.size > 0xffffffff) {
    throw new Error('RAW file must be smaller than 4 GiB')
  }
  const raw = new WebAssembly.Instance(compiled).exports
  raw.__wasm_call_ctors()
  function allocate(size) {
    const p = raw.blood_alloc(size, 16) >>> 0
    if (!p) throw new Error('Insufficient memory to decode RAW')
    return p
  }
  async function read(start, length, target, source = file) {
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(length) || length <= 0 ||
        length > source.size - start || length > maxRawSize) throw new Error('Invalid RAW file range')
    const address = target ?? allocate(length)
    for (let p = 0; p < length; p += chunkSize) {
      const end = Math.min(length, p + chunkSize)
      const chunk = await source.slice(start + p, start + end).arrayBuffer()
      if (chunk.byteLength !== end - p) throw new Error('Incomplete read of the RAW file')
      new Uint8Array(raw.memory.buffer, address + p, end - p).set(new Uint8Array(chunk))
    }
    return [address, length]
  }
  function metadata(source, method = raw.raw_frame_metadata, size, offset = []) {
    const model = allocate(128)
    const count = method === raw.raw_braw_metadata ? 5 : 4
    const settings = allocate(count * 4)
    const fields = [model, 128, settings, count]
    const args = size === undefined ? [frame] : [size, ...offset, frame]
    if (!method(...source, ...fields, ...args)) return {}
    const text = new Uint8Array(raw.memory.buffer, model, 128)
    const camera = new TextDecoder().decode(text.subarray(0, text.indexOf(0))).trim()
    const [iso, time, aperture, focal, tStop] = new Float32Array(raw.memory.buffer, settings, count)
    const meta = { camera, iso, time, aperture, focal }
    const magic = new DataView(raw.memory.buffer, source[0], 4).getUint32(0)
    if (magic === 0x41525249 || magic === 0x43445841 || isMxf(file)) meta.arriraw = true
    if (tStop === 1) meta.tStop = true
    return meta
  }
  async function burst() {
    let limit = file.size > maxRawSize ? chunkSize : isCrm(file) ? clipPrefix : burstPrefix
    // The EOS R6 and R8 recorders reserve 16 MiB for their movie tables.
    // Check only the extended mdat header before requesting this larger
    // prefix. Blood independently checks its length and all the tables.
    const region = 16 * 1024 ** 2
    if (isCrm(file) && file.size > region) {
      const tail = new DataView(await file.slice(region - 16, region).arrayBuffer())
      if (tail.byteLength === 16 && tail.getUint32(0) === 1 && tail.getUint32(4) === 0x6d646174 &&
          tail.getBigUint64(8) === BigInt(file.size - region + 16)) limit = region
    }
    const prefix = await read(0, Math.min(limit, file.size))
    const dims = allocate(16 * 4)
    const size = BigInt(file.size)
    if (!raw.raw_cr3_ranges64(...prefix, dims, 16, size, frame)) return null
    // A chunk may cross 4 GiB between its preview, CRX and timed metadata.
    // Copy all three independently before another allocation can grow WASM.
    const [width, height, frames, , , rl, rh, rn, tl, th, tn, jl, jh, jn, pw, ph] =
      new Uint32Array(raw.memory.buffer, dims, 16)
    if (frames > maxFrames(file)) throw new Error('Invalid Canon RAW frame count')
    return { prefix, width, height, frames, rp: rh * 2 ** 32 + rl, rn, tp: th * 2 ** 32 + tl, tn,
      jp: jh * 2 ** 32 + jl, jn, pw, ph, size, develop: raw.raw_cr3_develop64, info: raw.raw_cr3_metadata64 }
  }
  // The index can address records beyond 4 GiB. Pass the original file
  // size as i64; only convert the validated offset to a File.slice number.
  async function cine() {
    const size = BigInt(file.size)
    const header = await read(0, Math.min(44, file.size))
    const length = raw.raw_cine_prefix_size(...header, size)
    if (!length) return null
    const prefix = await read(0, length)
    const dims = allocate(8 * 4)
    if (!raw.raw_cine_ranges(...prefix, dims, 8, size, frame)) return null
    const [width, height, frames, , , lo, hi, rn] = new Uint32Array(raw.memory.buffer, dims, 8)
    return { prefix, width, height, frames, rp: hi * 2 ** 32 + lo, rn, size,
      develop: raw.raw_cine_develop, info: raw.raw_cine_metadata }
  }
  async function ser(requested) {
    if (file.size < 178) return null
    const size = BigInt(file.size)
    const head = await read(0, 178)
    const n = raw.raw_ser_index_size(...head, size) - 178
    if (n < 0 || n > chunkSize) return null
    const prefix = [...head, ...(n ? await read(file.size - n, n) : [head[0], 0])]
    const dims = allocate(13 * 4)
    if (!raw.raw_ser_ranges(...prefix, dims, 13, size, frame)) return null
    const [width, height, frames, , , lo, hi, rn, colour, bits, flag, tl, th] = new Uint32Array(raw.memory.buffer, dims, 13)
    const rp = hi * 2 ** 32 + lo
    const image = await read(rp, rn)
    const orders = raw.raw_ser_orders(...prefix, ...image, size, BigInt(rp), frame)
    if (!orders) throw new Error('Damaged SER sample data')
    // When unused bits cannot disambiguate a new import, match the
    // recorder convention. Reopening a saved selection is always explicit.
    const order = requested === undefined ? (orders === 4 ? 0 : orders === 3 ? 1 + flag : orders) : requested
    if (orders === 4 ? order !== 0 : ![1, 2].includes(order) || !(orders & order)) {
      throw new Error('SER byte order does not match this frame')
    }
    // Keep all seven subsecond digits without rounding the 64-bit date.
    const ticks = (BigInt(th) << 32n) + BigInt(tl)
    const utc = ticks ? new Date(Number(ticks / 10000n) - 62135596800000).toISOString()
      .replace('Z', `${String(ticks % 10000n).padStart(4, '0')}Z`) : null
    return { prefix, image, width, height, frames, size, location: [size, BigInt(rp), order],
      ser: { colour, bits, flag, orders, order, utc }, develop: raw.raw_ser_develop, info: raw.raw_ser_metadata }
  }
  // These recordings carry an indexed sensor rectangle and repeat
  // calibration data in the selected picture. Pass the original offset
  // back to Blood for validation on every metadata and development call.
  function indexed(prefix, ranges, develop, info, recordMetadata = true) {
    const size = BigInt(file.size)
    const words = ranges === raw.raw_braw_ranges ? 10 : 8
    const dims = allocate(words * 4)
    if (!ranges(...prefix, dims, words, size, frame)) return null
    const [width, height, frames, , , lo, hi, rn, first, rows] = new Uint32Array(raw.memory.buffer, dims, words)
    const rp = hi * 2 ** 32 + lo
    return { prefix, width, height, frames, rp, rn, size, offset: [BigInt(rp)], develop, info, first, rows, recordMetadata }
  }
  async function nev(header) {
    if (file.size <= 524800) return null
    const start = header ?? await read(0, 36)
    const loc = allocate(8)
    if (!raw.raw_nev_index_ranges(start[0], 36, loc, 2, BigInt(file.size))) return null
    // The same compact ABI also covers a trailing movie directory.
    const [front, back] = new Uint32Array(raw.memory.buffer, loc, 2)
    const p = allocate(front + back)
    await read(0, front, p)
    if (back) await read(file.size - back, back, p + front)
    return indexed([p, front + back], raw.raw_nev_ranges, raw.raw_nev_develop, raw.raw_nev_metadata)
  }
  // AVI uses a trailing idx1, with additional front tables in OpenDML.
  // The measured QuickTime writers put all sample tables at the front.
  async function cineform() {
    if (file.size < 16384 || file.size > 0xffffffff) return null
    const first = await read(0, 16384)
    const desc = allocate(24)
    const size = BigInt(file.size)
    if (!raw.raw_cfhd_index_ranges(...first, desc, 2, size)) return null
    const [head, tail] = new Uint32Array(raw.memory.buffer, desc, 2)
    const front = head <= first[1] ? [first[0], head] : await read(0, head)
    const back = tail ? await read(file.size - tail, tail) : [first[0], 0]
    const plan = indexed([...front, ...back], raw.raw_cfhd_ranges, raw.raw_cfhd_develop, raw.raw_cfhd_metadata)
    if (!plan) throw new Error(invalidCfhd)
    plan.image = await read(plan.rp, plan.rn)
    if (!raw.raw_cfhd_info(...plan.prefix, ...plan.image, desc, 6, size, ...plan.offset, frame)) {
      throw new Error('Damaged or unsupported CineForm RAW frame')
    }
    const [type, bits, phase, curve, flags, sourceFrame] = new Uint32Array(raw.memory.buffer, desc, 6)
    plan.cfhd = { type, bits, phase, curve, flags, sourceFrame }
    return plan
  }
  // The supported BRAW and ProRes RAW writers put the index after the media.
  // Do not try to decode an ordinary QuickTime video as a photograph.
  async function quicktime() {
    const braw = isBraw(file)
    const bytes = braw ? 16 : 36
    if (file.size < bytes) return null
    const indexSize = braw ? raw.raw_braw_index_size : raw.raw_prores_index_size
    let head = await read(0, bytes)
    let length = indexSize(...head, BigInt(file.size))
    if (!length && !braw && file.size >= 512) {
      // DJI reserves its first sector for the movie and thumbnail offsets.
      head = await read(0, 512)
      length = indexSize(...head, BigInt(file.size))
    }
    if (!length) return null
    const prefix = [...head, ...await read(file.size - length, length)]
    return braw ? indexed(prefix, raw.raw_braw_ranges, raw.raw_braw_develop, raw.raw_braw_metadata)
      : indexed(prefix, raw.raw_prores_ranges, raw.raw_prores_develop, raw.raw_prores_metadata)
  }
  // The two extra BRAW range fields align strips to independently coded
  // RGBW tiles. Absorb a final filter margin in the last strip. No full
  // 17K RGBA raster or full-size sensor plane is allocated in WASM.
  async function brawRows({ prefix, width, height, size, offset, first, rows }, image, revision) {
    const capacity = rows + 16
    const dest = allocate(width * capacity * 4)
    const result = segmented(width, height)
    try {
      for (let y = 0; y < height;) {
        const n = height - y <= capacity ? height - y : y ? rows : first
        if (!raw.raw_braw_develop_rows(...prefix, ...image, dest, width * n * 4, size, ...offset, revision, frame, y)) {
          throw new Error('Damaged Blackmagic RAW frame')
        }
        result.slabs.push({ x: 0, y, image: await bitmap(dest, width, n) })
        y += n
      }
      return result
    } catch (error) {
      result.close()
      throw error
    }
  }
  // ARRIRAW clips may span many partitions. Blood uses the random index
  // at EOF to request just the descriptors and indexes, then a single
  // edit unit. Keep absolute file offsets independent of WASM addresses.
  async function mxf() {
    if (file.size < 16384) return null
    const size = BigInt(file.size)
    const head = await read(0, 16384)
    const tail = await read(file.size - 16384, 16384)
    const words = 1 + 1024 * 3
    const plan = allocate(words * 4)
    if (!raw.raw_mxf_index_ranges(...head, ...tail, plan, words, size)) return null
    const ranges = new Uint32Array(raw.memory.buffer, plan, words)
    const parts = ranges.slice(1, 1 + ranges[0] * 3)
    let length = 0
    for (let i = 2; i < parts.length; i += 3) length += parts[i]
    if (!length || length > 12 * 1024 ** 2) return null
    const prefix = [allocate(length), length]
    let dest = prefix[0]
    for (let i = 0; i < parts.length; i += 3) {
      await read(parts[i + 1] * 2 ** 32 + parts[i], parts[i + 2], dest)
      dest += parts[i + 2]
    }
    if (!raw.raw_mxf_ranges(...prefix, plan, 9, size, frame)) return null
    const [width, height, frames, , , lo, hi, rn] = new Uint32Array(raw.memory.buffer, plan, 9)
    const rp = hi * 2 ** 32 + lo
    return { prefix, width, height, frames, rp, rn, size, offset: [BigInt(rp)],
      develop: raw.raw_mxf_develop, info: raw.raw_mxf_metadata, recordMetadata: true }
  }
  async function mraw(header) {
    if (!header.size || header.size > 1024 ** 2) return null
    const prefix = await read(0, header.size, undefined, header)
    return indexed(prefix, raw.raw_mraw_ranges, raw.raw_mraw_develop, raw.raw_mraw_metadata, false)
  }
  async function legacyClip() {
    const tail = await read(file.size - 192, 192)
    return indexed(tail, raw.raw_rawm_ranges, raw.raw_rawm_develop, raw.raw_rawm_metadata, false)
  }
  async function zve10(header) {
    if (header ? !header.size || header.size > 1024 : file.size < 4096) return null
    const prefix = header ? await read(0, header.size, undefined, header) : await read(0, 4096)
    const plan = indexed(prefix, raw.raw_zve10_ranges, raw.raw_zve10_develop, raw.raw_zve10_metadata, false)
    if (plan && !header) plan.packed12 = new DataView(raw.memory.buffer, prefix[0], 48).getUint32(20, true) === 12
    return plan
  }
  // R6W2 records have no central directory. Keep only the encoder config
  // and fixed summaries; the selected picture carries its own piece table.
  async function r6m() {
    if (file.size < 5632 || file.size > 512 * 1024 ** 3) return null
    const size = BigInt(file.size)
    const capacity = 64 + 48 * Math.min(maxFrames(file), Math.floor(file.size / 5632))
    const headers = allocate(capacity)
    const input = allocate(4096)
    const plan = allocate(12)
    let used = 0
    for (let p = 0; p < file.size;) {
      if (file.size - p < 4096 || capacity - used < 48) return null
      await read(p, 4096, input)
      if (!raw.raw_r6m_scan(input, 4096, headers + used, capacity - used, plan, 3, size, BigInt(p))) return null
      const [lo, hi, kept] = new Uint32Array(raw.memory.buffer, plan, 3)
      const next = hi * 2 ** 32 + lo
      if (next <= p || next > file.size || kept !== (p ? 48 : 112)) return null
      p = next
      used += kept
    }
    return indexed([headers, used], raw.raw_r6m_ranges, raw.raw_r6m_develop, raw.raw_r6m_metadata)
  }
  // ZIP stacks keep the camera and shots at the end; ZIP videos put
  // the camera first. Reuse the directory read for long videos. The
  // binary containers need just a fixed probe before reading the index.
  async function motionCam() {
    if (file.size < 128) return null
    const size = BigInt(file.size)
    const archive = isMotionArchive(file)
    const first = await read(0, archive ? 40 : 16)
    let last = await read(file.size - 24, 24)
    if (archive) {
      const bytes = raw.raw_mcraw_zip_directory(...first, ...last, size)
      if (!bytes) return null
      last = await read(file.size - bytes, bytes)
    }
    const plan = allocate(9 * 4)
    if (!raw.raw_mcraw_index_ranges(...first, ...last, plan, 2, size)) return null
    const [head, tail] = new Uint32Array(raw.memory.buffer, plan, 2)
    const prefix = [...(head === first[1] ? first : await read(0, head)),
      ...(tail === last[1] ? last : await read(file.size - tail, tail))]
    if (!raw.raw_mcraw_ranges(...prefix, plan, 4, size, frame)) return null
    const [lo, hi, length, count] = new Uint32Array(raw.memory.buffer, plan, 4)
    const start = hi * 2 ** 32 + lo
    const image = await read(start, length)
    const offset = [BigInt(start)]
    if (!raw.raw_mcraw_info(...prefix, ...image, plan, 9, size, ...offset, frame)) return null
    const [width, height, frames, , , version, codec, bits, flags] = new Uint32Array(raw.memory.buffer, plan, 9)
    if (frames !== count) return null
    return { prefix, width, height, frames, image, size, offset, burst: !!(flags & 4), motion: { version, codec, bits, flags },
      develop: raw.raw_mcraw_develop, info: raw.raw_mcraw_metadata, recordMetadata: true }
  }
  // A crashed CRAW has no usable trailer. Scan only when Blood identifies
  // a candidate. The rebuilt table addresses the intact original prefix;
  // neither the File nor the saved copy is rewritten.
  async function crawDirectory(plan) {
    if (file.size < 113) return null
    const size = BigInt(file.size)
    const first = await read(0, 32), last = await read(file.size - 16, 16)
    if (raw.raw_craw_index_ranges(...first, ...last, plan, 2, size)) {
      const [head, tail] = new Uint32Array(raw.memory.buffer, plan, 2)
      return { prefix: [...await read(0, head), ...await read(file.size - tail, tail)], size }
    }
    if (!raw.raw_craw_recover_ranges(...first, ...last, plan, 2, size)) return null
    const [n, capacity] = new Uint32Array(raw.memory.buffer, plan, 2)
    const head = await read(0, n)
    const input = allocate(Math.min(file.size - n, chunkSize))
    const table = allocate(capacity), cursor = allocate(56)
    new BigUint64Array(raw.memory.buffer, cursor, 7).fill(0n)
    for (let p = n; p < file.size;) {
      const data = await read(p, Math.min(file.size - p, chunkSize), input)
      if (!raw.raw_craw_recover(...head, ...last, ...data, table, capacity, cursor, 7, size)) return null
      const state = new BigUint64Array(raw.memory.buffer, cursor, 7)
      const next = Number(state[0]), length = Number(state[6])
      if (next < n || next > file.size || length > capacity) return null
      if (length) return { prefix: [...head, table, length], size: state[0] + state[6], recovered: true }
      if (next <= p) return null
      p = next
    }
    return null
  }
  // CRAW indexes both pictures and ancillary tracks. For a closed take
  // only read META, INDX, the selected FRAM and its latest shading map.
  async function craw() {
    const plan = allocate(9 * 4)
    const directory = await crawDirectory(plan)
    if (!directory) return null
    const { prefix, size, recovered } = directory
    if (!raw.raw_craw_ranges(...prefix, plan, 7, size, frame)) return null
    const [lo, hi, length, count, mapLo, mapHi, bytes] = new Uint32Array(raw.memory.buffer, plan, 7)
    const start = hi * 2 ** 32 + lo, map = mapHi * 2 ** 32 + mapLo
    const image = await read(start, length)
    const shading = bytes ? await read(map, bytes) : [prefix[0], 0]
    const offset = [BigInt(start), BigInt(map)]
    if (!raw.raw_craw_info(...prefix, ...shading, ...image, plan, 9, size, ...offset, frame)) {
      if (raw.raw_craw_is_lite(...prefix, ...image, size, offset[0], frame)) {
        throw new Error('RAW Lite uses HEVC. Convert it to standard CRAW before importing.')
      }
      return null
    }
    const [width, height, frames, , , channels, bits, codec, burst] = new Uint32Array(raw.memory.buffer, plan, 9)
    if (frames !== count) return null
    return { prefix: [...prefix, ...shading], width, height, frames, image, size, offset, burst,
      craw: { channels, bits, codec, recovered }, develop: raw.raw_craw_develop, info: raw.raw_craw_metadata, recordMetadata: true }
  }
  // All SuperRAW calibration, including the lookup table for the last
  // three exposures, precedes the two JPEGs. Read just one sensor strip.
  async function dxo() {
    if (file.size < 65536) return null
    const prefix = await read(0, 65536)
    const dims = allocate(7 * 4)
    if (!raw.raw_dxo_ranges(...prefix, dims, 7, file.size, frame)) return null
    const [width, height, frames, , , rp, rn] = new Uint32Array(raw.memory.buffer, dims, 7)
    return { prefix, width, height, frames, rp, rn, size: file.size, offset: [rp],
      develop: raw.raw_dxo_develop, info: raw.raw_dxo_metadata }
  }
  // L16 sensor images precede the descriptors that locate them. Collect
  // just the LELR headers and messages, then read one camera's raster.
  async function light() {
    if (file.size > maxRawSize) throw new Error(tooLarge)
    const capacity = Math.min(file.size, 8 * 1024 ** 2 + 64 * 32)
    const start = allocate(capacity)
    const plan = allocate(40)
    let used = 0, offset = 0
    for (let block = 0; offset < file.size; block++) {
      if (block >= 64 || offset + 32 > file.size || used + 32 > capacity) return null
      const header = await read(offset, 32, start + used)
      if (!raw.raw_lri_block(...header, plan, 3, file.size, offset)) return null
      const [next, pos, length] = new Uint32Array(raw.memory.buffer, plan, 3)
      if (next <= offset || next > file.size || used + 32 + length > capacity) return null
      if (length) await read(pos, length, start + used + 32)
      used += 32 + length
      offset = next
    }
    const prefix = [start, used]
    if (!raw.raw_lri_ranges(...prefix, plan, 10, file.size, frame)) return null
    const [width, height, frames, , , rp, rn, reference, present, mono] = new Uint32Array(raw.memory.buffer, plan, 10)
    const modules = []
    for (let id = 0; id < 16; id++) {
      if (!(present & (1 << id))) continue
      const name = id < 5 ? `A${id + 1}` : id < 10 ? `B${id - 4}` : `C${id - 9}`
      const item = { name, monochrome: !!(mono & (1 << id)) }
      if (id === reference) modules.unshift(item)
      else modules.push(item)
    }
    if (modules.length !== frames || !modules[frame]) return null
    return { prefix, width, height, frames, rp, rn, modules, size: file.size, offset: [rp],
      develop: raw.raw_lri_develop, info: raw.raw_lri_metadata }
  }
  // SFD records are complete X3Fs. Let Blood check the outer directory
  // before reading the single exposure that owns the sensor and CAMF.
  async function x3i() {
    const size = file.size
    if (size < 1440 + 65536) return null
    const prefix = [...await read(0, 1440), ...await read(size - 65536, 65536)]
    const plan = allocate(6 * 4)
    if (!raw.raw_x3i_ranges(...prefix, plan, 3, size, frame)) return null
    const [start, length, count] = new Uint32Array(raw.memory.buffer, plan, 3)
    const image = await read(start, length)
    if (!raw.raw_x3i_info(...prefix, ...image, plan, 6, size, start, frame)) return null
    const [width, height, frames] = new Uint32Array(raw.memory.buffer, plan, 3)
    if (frames !== count || frames !== maxFrames(file)) return null
    return { prefix, width, height, frames, image, size, offset: [start],
      develop: raw.raw_x3i_develop, info: raw.raw_x3i_metadata, recordMetadata: true }
  }
  // Nikon and RED both use .r3d. Only RED ONE uses the RED1 header
  // and four trailing tables. Keep a recognized, incomplete recording
  // out of the ordinary still and compatibility decoders.
  async function red() {
    const head = await read(0, Math.min(file.size, 324))
    const tag = new DataView(raw.memory.buffer, ...head)
    if (head[1] >= 12 && tag.getUint32(4) === 0x66747970 && tag.getUint32(8) === 0x6e696b6f) {
      const plan = await nev(head)
      if (!plan) throw new Error('Unsupported or incomplete Nikon R3D NE clip')
      return plan
    }
    if (file.size > 0xffffffff) throw new Error('RED ONE file must be smaller than 4 GiB')
    const early = head[1] >= 12 && tag.getUint32(4) === 0x52454431 &&
      [0x03035231, 0x03045231].includes(tag.getUint32(8))
    const invalid = () => {
      if (early) throw new Error('Unsupported or incomplete RED ONE clip')
      return null
    }
    if (file.size < 324 + 2104) return invalid()
    const tail = await read(file.size - 2104, 2104)
    const dims = allocate(7 * 4)
    if (!raw.raw_red_ranges(...head, ...tail, dims, 7, file.size, frame)) return invalid()
    const [width, height, frames, , , rp, rn] = new Uint32Array(raw.memory.buffer, dims, 7)
    return { prefix: [...head, ...tail], width, height, frames, rp, rn, size: file.size,
      develop: raw.raw_red_develop, info: raw.raw_red_metadata, recordMetadata: true }
  }
  // Magic Lantern has no central frame table. Blood walks the block
  // headers of each part and skips over the payloads. A record is always
  // read from exactly one original, even for a take spanning two cards.
  async function mlv(parts = [file]) {
    const sizes = allocate(parts.length * 8)
    const lengths = new BigUint64Array(raw.memory.buffer, sizes, parts.length)
    let total = 0
    for (const [i, part] of parts.entries()) {
      if (!Number.isSafeInteger(part.size) || part.size < 68 || part.size > 512 * 1024 ** 3 - total) return null
      lengths[i] = BigInt(part.size)
      total += part.size
    }
    const capacity = Math.min(total, 12 * 1024 ** 2)
    const headers = allocate(capacity)
    const window = allocate(131088)
    const dims = allocate(9 * 4)
    let used = 0
    for (const part of parts) {
      const size = BigInt(part.size)
      let position = 0
      while (position < part.size) {
        // Most blocks are individual VIDFs. A short window is sufficient
        // for the largest header, avoiding a gigabyte of incidental reads
        // on long recordings. Keep the full window for the preamble.
        const bytes = position && total > maxRawSize ? 512 : 8192
        let data = await read(position, Math.min(bytes, part.size - position), window, part)
        // Converted MLV clips share a 65536-entry CURV table. Only this
        // block needs a wider window; never size a read from its length.
        if (data[1] >= 16 && new DataView(raw.memory.buffer, window, 4).getUint32(0) === 0x43555256) {
          if (part.size - position < 131088) return null
          data = await read(position, 131088, window, part)
        }
        if (!raw.raw_mlv_scan64(...data, headers + used, capacity - used, dims, 3, size, BigInt(position))) return null
        const [lo, hi, copied] = new Uint32Array(raw.memory.buffer, dims, 3)
        const next = hi * 2 ** 32 + lo
        if (next <= position || next > part.size || !copied || copied > capacity - used) return null
        position = next
        used += copied
      }
    }
    const prefix = [headers, used, sizes, parts.length]
    if (!raw.raw_mlv_ranges64(...prefix, dims, 9, frame)) return null
    const [width, height, frames, , , part, lo, hi, rn] = new Uint32Array(raw.memory.buffer, dims, 9)
    if (part >= parts.length) return null
    const rp = hi * 2 ** 32 + lo
    return { prefix, width, height, frames, rp, rn, source: parts[part], location: [part, BigInt(rp)],
      develop: raw.raw_mlv_develop64, info: raw.raw_mlv_metadata64 }
  }
  async function meterRows(start, stride, first, interval, count, capacity = 0) {
    const length = count * stride
    const meter = allocate(Math.max(length, capacity))
    for (let i = 0; i < count; i++) {
      await read(start + (first + interval * i) * stride, stride, meter + i * stride)
    }
    return [meter, length]
  }
  // Large RGB composites use one strip buffer and a common set of metering
  // rows. The band boundaries have no effect on exposure or white balance.
  async function composite(revision, ixpress = false) {
    const name = ixpress ? 'Imacon Ixpress' : 'Nikon NEFX'
    const ranges = ixpress ? raw.raw_ixpress_ranges : raw.raw_nefx_ranges
    const develop = ixpress ? raw.raw_ixpress_develop : raw.raw_nefx_develop
    const prefix = await read(0, Math.min(4 * 1024 ** 2, file.size))
    const dims = allocate(24)
    if (!ranges(...prefix, dims, 6, file.size)) {
      if (ixpress) return null
      throw new Error('Unsupported Nikon NEFX layout')
    }
    if (frame) throw new Error('RAW frame unavailable')
    const [width, height, start, stride, first, interval] = new Uint32Array(raw.memory.buffer, dims, 6)
    const meter = await meterRows(start, stride, first, interval, Math.ceil((height - first) / interval))
    const rows = Math.floor(chunkSize / stride)
    const packed = allocate(stride * rows)
    const dest = allocate(width * rows * 4)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error(`Insufficient memory for the ${name} image`)
    for (let y = 0; y < height; y += rows) {
      const n = Math.min(rows, height - y)
      const data = await read(start + y * stride, n * stride, packed)
      const length = width * n * 4
      if (!develop(...prefix, ...meter, ...data, dest, length, file.size, revision, y)) {
        throw new Error(`Could not develop this ${name} image`)
      }
      const pixels = new Uint8ClampedArray(raw.memory.buffer, dest, length)
      ctx.putImageData(new ImageData(pixels, width, n), 0, y)
      if (ctx.isContextLost?.()) throw new Error(`Insufficient memory for the ${name} image`)
    }
    const info = ixpress ? metadata(prefix, raw.raw_ixpress_metadata, file.size) : metadata(prefix)
    return { bitmap: canvas.transferToImageBitmap(), meta: { decoder: 'Blood', revision, ...info } }
  }
  // Each half of a Sony composite tile row fits in 8 MiB. Reuse the
  // metering buffer for the compressed blocks after exposure is fixed.
  async function shift(revision, prefix, dims, pairs) {
    const [width, height, , , count, offset, length, bytes] = new Uint32Array(raw.memory.buffer, dims, 8)
    const exif = await read(offset, length)
    const info = metadata([...prefix, ...exif], raw.raw_shift_metadata, file.size)
    if (!info.camera) throw new Error('Invalid Sony pixel-shift DNG directory')
    const meta = { decoder: 'Blood', revision, ...info }
    const packed = allocate(Math.max(bytes, chunkSize))
    const ranges = new Uint32Array(raw.memory.buffer, pairs, 512)
    let dest = packed
    for (let i = 0; i < ranges.length; i += 2) {
      await read(ranges[i], ranges[i + 1], dest)
      dest += ranges[i + 1]
    }
    const meter = raw.raw_shift_meter(...prefix, packed, bytes, file.size)
    if (!meter) throw new Error('Damaged Sony pixel-shift DNG metering tiles')
    return rectangles(width, height, count, meta, packed, i => {
      if (!raw.raw_shift_band(...prefix, dims, 10, file.size, i)) throw new Error('Invalid Sony pixel-shift DNG block')
      const [pos, n, , , , , x, y, w, h] = new Uint32Array(raw.memory.buffer, dims, 10)
      return [pos, n, x, y, w, h]
    }, (input, out, n, i) => raw.raw_shift_develop(...prefix, ...input, out, n, file.size, revision, i, meter))
  }
  // GFX 100 combines 16 exposures into 407 MP. Skip the embedded RAF,
  // reuse six unpacked tile rows for the lens correction, and retain
  // the full-resolution image in slabs that fit a browser canvas.
  async function gfx(revision, prefix, dims, pairs) {
    const [start, length] = new Uint32Array(raw.memory.buffer, dims, 2)
    const index = [allocate(16384 + length), 16384 + length]
    new Uint8Array(raw.memory.buffer).copyWithin(index[0], prefix[0], prefix[0] + 16384)
    await read(start, length, index[0] + 16384)
    if (!raw.raw_gfx_ranges(...index, dims, 9, pairs, 512, file.size)) {
      throw new Error('Invalid Fujifilm pixel-shift DNG directory')
    }
    const [width, height, sw, , count, rows, slots, maximum, total] = new Uint32Array(raw.memory.buffer, dims, 9)
    const meta = { decoder: 'Blood', revision, ...metadata(index, raw.raw_gfx_metadata, file.size) }
    const packed = allocate(Math.max(maximum, total))
    const ranges = new Uint32Array(raw.memory.buffer, pairs, 512)
    let pos = packed
    for (let j = 0; j < ranges.length; j += 2) {
      await read(ranges[j], ranges[j + 1], pos)
      pos += ranges[j + 1]
    }
    const meter = raw.raw_gfx_meter(...index, packed, total, file.size)
    if (!meter) throw new Error('Damaged Fujifilm pixel-shift DNG metering tiles')
    const samples = sw * rows * 3
    const ring = allocate(samples * slots * 2)
    const n = sw * rows * 4
    const dest = allocate(n)
    const band = i => {
      if (!raw.raw_gfx_band(...index, dims, 8, file.size, i)) throw new Error('Invalid Fujifilm pixel-shift DNG band')
      return new Uint32Array(raw.memory.buffer, dims, 8)
    }
    const bitmap = segmented(width, height)
    // 182 tile rows make 14 equal slabs, in either orientation. Keep
    // only one writable canvas; release completed bitmaps on any error.
    const step = 13
    const canvas = new OffscreenCanvas(width === sw ? sw : rows * step, height === sw ? sw : rows * step)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const memoryError = 'Insufficient memory for the Fujifilm pixel-shift photograph'
    if (!ctx) throw new Error(memoryError)
    try {
      let loaded = 0
      for (let i = 0; i < count; i++) {
        const [, , x, y, w, h, first, end] = band(i)
        if (first > i || end <= i || end - first > slots || end < loaded) throw new Error('Invalid lens correction range')
        while (loaded < end) {
          const [offset, bytes] = band(loaded)
          if (bytes > maximum) throw new Error('Invalid Fujifilm pixel-shift DNG range')
          const input = await read(offset, bytes, packed)
          const slot = ring + (loaded % slots) * samples * 2
          if (!raw.raw_gfx_unpack(...index, ...input, slot, samples, file.size, loaded)) {
            throw new Error('Damaged Fujifilm pixel-shift DNG tile')
          }
          loaded++
        }
        if (!raw.raw_gfx_develop(...index, ring, slots * samples, dest, n, file.size, revision, i, meter)) {
          throw new Error('Could not develop the Fujifilm pixel-shift DNG')
        }
        const left = x % canvas.width, top = y % canvas.height
        ctx.putImageData(new ImageData(new Uint8ClampedArray(raw.memory.buffer, dest, n), w, h), left, top)
        if ((i + 1) % step === 0) {
          if (ctx.isContextLost?.() || ctx.getImageData(0, 0, 1, 1).data[3] !== 255) throw new Error(memoryError)
          bitmap.slabs.push({ x: x - left, y: y - top, image: canvas.transferToImageBitmap() })
        }
      }
      return { bitmap, meta }
    } catch (error) {
      bitmap.close()
      throw error
    } finally { canvas.width = canvas.height = 0 }
  }
  // ARQ retains both greens. A related RGB DNG has already discarded the
  // margins and one green. Both can use the same bounded row reader.
  async function arq(revision, prefix, dims) {
    const [width, height, , , start, stride, first, interval, count, lines] = new Uint32Array(raw.memory.buffer, dims, 11)
    const meta = { decoder: 'Blood', revision, ...metadata(prefix, raw.raw_arq_metadata, file.size) }
    const meter = await meterRows(start, stride, first, interval, count, chunkSize)
    const bin = raw.raw_arq_meter(...prefix, ...meter, file.size)
    if (!bin) throw new Error('Damaged Sony pixel-shift metering rows')
    return bands(width, height, lines, Math.floor(chunkSize / stride), meta, prefix, raw.raw_arq_band,
      (input, dest, length, row) => raw.raw_arq_develop(...prefix, ...input,
        dest, length, file.size, revision, row, bin), meter[0])
  }
  // Pixel-shift mosaics and long DNG scans share a contiguous row index.
  // RGB composites instead have independently compressed rectangles.
  async function highres(revision) {
    const prefix = await read(0, 262144)
    if (!raw.raw_highres_candidate(...prefix)) return null
    if (frame) throw new Error('RAW frame unavailable')
    const dims = allocate(52)
    if (raw.raw_arq_ranges(...prefix, dims, 11, file.size)) return arq(revision, prefix, dims)
    const pairs = allocate(512 * 4)
    if (raw.raw_gfx_index_ranges(...prefix, dims, 2, file.size)) return gfx(revision, prefix, dims, pairs)
    if (raw.raw_shift_ranges(...prefix, dims, 8, pairs, 512, file.size)) return shift(revision, prefix, dims, pairs)
    if (!raw.raw_highres_ranges(...prefix, dims, 13, file.size)) {
      throw new Error('Unsupported or incomplete high-resolution RAW')
    }
    const [width, height, , , start, stride, first, interval, count, offset, size, cropWidth, lines] =
      new Uint32Array(raw.memory.buffer, dims, 13)
    const exif = size ? await read(offset, size) : [prefix[0], 0]
    const meta = { decoder: 'Blood', revision, ...metadata([...prefix, ...exif], raw.raw_highres_metadata, file.size) }
    const meter = await meterRows(start, stride, first, interval, count)
    const rows = Math.min(Math.floor(chunkSize / (4 * cropWidth)), Math.floor(chunkSize / stride) - 20)
    return bands(width, height, lines, rows, meta, prefix, raw.raw_highres_band,
      (input, dest, length, row) => raw.raw_highres_develop(...prefix, ...meter, ...input,
        dest, length, file.size, revision, row))
  }
  // Blood locates the two directories, even when a large preview or
  // the raster separates them. Keep their combined index within 2 MiB.
  async function iiq(revision) {
    const plan = allocate(40)
    const header = await read(0, 20)
    if (!raw.raw_iiq_index_ranges(...header, plan, 4, file.size)) return null
    const [start, length, tail, remaining] = new Uint32Array(raw.memory.buffer, plan, 4)
    const index = [allocate(20 + length + remaining), 20 + length + remaining]
    new Uint8Array(raw.memory.buffer).copyWithin(index[0], header[0], header[0] + 20)
    if (length) await read(start, length, index[0] + 20)
    await read(tail, remaining, index[0] + 20 + length)
    const offsets = allocate(16384 * 8)
    if (!raw.raw_iiq_ranges(...index, plan, 10, offsets, 32768, file.size)) return null
    if (frame) throw new Error('RAW frame unavailable')
    const [width, height, , sh, , lines, top, interval, bytes, rows] = new Uint32Array(raw.memory.buffer, plan, 10)
    const meta = { decoder: 'Blood', revision, ...metadata(index, raw.raw_iiq_metadata, file.size) }
    const meter = allocate(bytes)
    const positions = new Uint32Array(raw.memory.buffer, offsets, 2 * sh)
    let p = 0
    for (let r = top; r < top + lines; r += interval) {
      const n = positions[2 * r + 1]
      await read(positions[2 * r], n, meter + p)
      p += n
    }
    const bin = raw.raw_iiq_meter(...index, meter, bytes, file.size, revision)
    if (!bin) throw new Error('Damaged Phase One IIQ metering rows')
    return bands(width, height, lines, rows, meta, index, raw.raw_iiq_band,
      (input, dest, length, row) => raw.raw_iiq_develop(...index, ...input,
        dest, length, file.size, revision, row, bin))
  }
  async function bands(width, height, lines, rows, meta, index, band, develop, buffer) {
    if (rows <= 0) throw new Error('Invalid high-resolution RAW band size')
    const dims = allocate(24)
    return rectangles(width, height, Math.ceil(lines / rows), meta, buffer ?? allocate(chunkSize), i => {
      const row = i * rows
      if (!band(...index, dims, 6, file.size, row, Math.min(rows, lines - row))) {
        throw new Error('Invalid high-resolution RAW band')
      }
      return new Uint32Array(raw.memory.buffer, dims, 6)
    }, (input, dest, length, i) => develop(input, dest, length, i * rows))
  }
  async function rectangles(width, height, count, meta, packed, rectangle, develop) {
    const dest = allocate(chunkSize)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Insufficient memory for the high-resolution RAW')
    for (let i = 0; i < count; i++) {
      const [pos, bytes, x, y, w, h] = rectangle(i)
      const length = w * h * 4
      if (bytes > chunkSize || length > chunkSize) throw new Error('Invalid high-resolution RAW band')
      const input = await read(pos, bytes, packed)
      if (!develop(input, dest, length, i)) {
        throw new Error('Could not develop this high-resolution RAW')
      }
      ctx.putImageData(new ImageData(new Uint8ClampedArray(raw.memory.buffer, dest, length), w, h), x, y)
      if (ctx.isContextLost?.()) throw new Error('Insufficient memory for the high-resolution RAW')
    }
    return { bitmap: canvas.transferToImageBitmap(), meta }
  }
  // The H6D exposes each photosite six times before moving to the next.
  // Keep one plane, slide the unconsumed words to the front of a single
  // read buffer, then reuse that buffer for oriented output bands.
  async function fff(revision) {
    const prefix = await read(0, Math.min(262144, file.size))
    const dims = allocate(32)
    if (!raw.raw_h6d_ranges(...prefix, dims, 8, file.size, frame)) {
      // An older Imacon FFF can hold one Bayer plane or an assembled
      // RGB image. Only the latter has independently developable rows.
      const ixpress = raw.raw_ixpress_candidate(...prefix)
      if (ixpress || file.size > maxRawSize) {
        const rgb = await composite(revision, true)
        if (rgb) return rgb
      }
      if (file.size > maxRawSize) throw new Error(ixpress
        ? 'Unsupported or incomplete Imacon Ixpress FFF' : 'Unsupported or incomplete Hasselblad multi-shot FFF')
      return null
    }
    const [width, height, frames, sw, sh, start, headerSize, length] = new Uint32Array(raw.memory.buffer, dims, 8)
    const scan = await read(start, headerSize)
    const cursor = allocate(12)
    new Uint32Array(raw.memory.buffer, cursor, 3).fill(0)
    const window = allocate(chunkSize)
    const plane = allocate(sw * sh * 2)
    let offset = 0, kept = 0
    for (let y = 0; y < sh; y += 32) {
      const rows = Math.min(32, sh - y)
      const available = Math.min(chunkSize, length - offset)
      if (available > kept) await read(start + headerSize + offset + kept, available - kept, window + kept)
      if (!raw.raw_h6d_unpack(...prefix, ...scan, window, available, cursor, 3,
        plane + y * sw * 2, sw * rows, file.size, frame)) {
        throw new Error('Damaged Hasselblad multi-shot FFF data')
      }
      const [row, next] = new Uint32Array(raw.memory.buffer, cursor, 3)
      if (row !== y + rows || next <= offset || next > offset + available) throw new Error('Invalid FFF strip position')
      if (y + rows < sh) new Uint8Array(raw.memory.buffer, window, available).copyWithin(0, next - offset)
      kept = available - (next - offset)
      offset = next
    }
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Insufficient memory for the Hasselblad image')
    const rows = Math.floor(chunkSize / (4 * width))
    for (let y = 0; y < height; y += rows) {
      const n = Math.min(rows, height - y)
      const bytes = width * n * 4
      if (!raw.raw_h6d_develop(...prefix, plane, sw * sh, window, bytes, file.size, revision, frame, y)) {
        throw new Error('Could not develop this Hasselblad exposure')
      }
      ctx.putImageData(new ImageData(new Uint8ClampedArray(raw.memory.buffer, window, bytes), width, n), 0, y)
      if (ctx.isContextLost?.()) throw new Error('Insufficient memory for the Hasselblad image')
    }
    const meta = { decoder: 'Blood', revision, frame, frames, sequence: 'Multi-shot', ...metadata(prefix, raw.raw_metadata) }
    return { bitmap: canvas.transferToImageBitmap(), meta }
  }
  function bitmap(dest, width, height) {
    const pixels = new Uint8ClampedArray(raw.memory.buffer, dest, width * height * 4)
    return createImageBitmap(new ImageData(pixels, width, height))
  }
  return { raw, allocate, read, metadata, burst, cine, ser, nev, cineform, quicktime, brawRows, mxf, red, mlv, r6m, legacyClip, zve10, mraw, motionCam, craw, dxo, x3i,
    composite, highres, iiq, fff, light, bitmap }
}

async function bloodRaw(file, compiled, revision, frame, companion, format = 'raw', view = {}) {
  if (!Number.isInteger(revision) || revision < 1 || revision > bloodRevision) {
    throw new Error('Unknown Blood RAW development version. Update BloodLight to reopen this edit.')
  }
  const rawm = format === 'rawm'
  const sony = format === 'zcr1' || format === 'rawusb'
  const { raw, allocate, read, metadata, burst, cine, ser, nev, cineform, quicktime, brawRows, mxf, red, mlv, r6m, legacyClip, zve10, mraw, motionCam, craw, dxo, x3i,
    composite, highres, iiq, fff, light, bitmap } = reader(file, compiled, frame, rawm || sony)
  let plan
  if (sony) {
    plan = await zve10(companion)
    if (!plan) throw new Error(companion ? 'Unsupported Sony RawUSB header or mismatched frames.raw'
      : 'Unsupported or incomplete Sony ZCR1 recording')
  } else if (rawm) {
    plan = await legacyClip()
    if (!plan) throw new Error('Unsupported or incomplete Magic Lantern RAW recording')
  } else if (format === 'light') {
    // The whole-file ABI supplies a count but no physical module IDs.
    plan = await light()
    if (!plan) throw new Error('Unsupported or incomplete Light L16 capture')
  } else if (isDxo(file)) {
    plan = await dxo()
    if (!plan) throw new Error('Unsupported or incomplete DxO ONE SuperRAW')
  } else if (isX3i(file)) {
    plan = await x3i()
    if (!plan) throw new Error('Unsupported or incomplete Sigma X3I')
  } else if (isMxf(file)) {
    plan = await mxf()
    if (!plan) throw new Error('Unsupported or incomplete ARRIRAW MXF clip')
  } else if (isNev(file)) {
    plan = await nev()
    if (!plan) throw new Error('Unsupported or incomplete Nikon N-RAW clip')
  } else if (isAvi(file)) {
    plan = await cineform()
    if (!plan) throw new Error(invalidCfhd)
  } else if (isBraw(file) || isMov(file)) {
    plan = await quicktime()
    if (!plan && isBraw(file)) throw new Error('Unsupported or incomplete Blackmagic RAW clip')
    if (!plan) plan = await cineform()
    if (!plan) throw new Error(invalidMov)
  } else if (isMraw(file)) {
    plan = await mraw(companion)
    if (!plan) throw new Error('Unsupported Photron header or mismatched MRAW recording')
  } else if (isSer(file)) {
    plan = await ser(view.serOrder)
    if (!plan) throw new Error(invalidSer)
  } else if (isMotionCam(file)) {
    plan = await motionCam()
    if (!plan) throw new Error(invalidMotion(file))
  } else if (isCraw(file)) {
    plan = await craw()
    if (!plan) throw new Error('Unsupported or incomplete CRAW recording')
  } else if (isMlv(file)) {
    plan = await mlv(companion)
    if (!plan) throw new Error('Unsupported or incomplete Magic Lantern clip')
  } else if (isR6m(file)) {
    plan = await r6m()
    if (!plan) throw new Error('Unsupported or incomplete Canon R6M recording')
  } else if (isCine(file) || isRed(file)) {
    plan = isCine(file) ? await cine() : await red()
    if (!plan && frame) throw new Error('RAW frame unavailable')
  } else if (isFits(file)) {
    if (file.size > maxRawSize) throw new Error(tooLarge)
    if (file.size < 5760 || file.size % 2880) throw new Error(invalidFits)
  } else if (isNefx(file)) return composite(revision)
  else if (isCanonSequence(file)) plan = await burst()
  else {
    if (/\.(iiq|tiff?)$/i.test(file.name) && file.size > 2 * 1024 ** 2 + 20 && file.size <= maxRawSize) {
      const result = await iiq(revision)
      if (result) return result
    }
    if (file.size >= 262144 && ((file.size >= 220000000 && file.size <= maxRawSize) || /\.(arq|dng|tiff?)$/i.test(file.name))) {
      const result = await highres(revision)
      if (result) return result
    }
    if (/\.fff$/i.test(file.name) && file.size >= 262144) {
      const result = await fff(revision)
      if (result) return result
    }
    if (file.size > maxRawSize) plan = await burst()
  }
  const meta = { decoder: 'Blood', revision }
  if (plan) {
    const { prefix, width, height, frames, rp, rn, tp, tn, offset = [] } = plan
    const timed = tn ? await read(tp, tn) : []
    const image = plan.image ?? await read(rp, rn, undefined, plan.source)
    const size = width * height * 4
    const dest = plan.rows ? 0 : allocate(size)
    const location = plan.location ?? [plan.size, ...offset]
    if (!plan.rows && !plan.develop(...prefix, ...image, ...timed, dest, size, ...location, revision, frame)) {
      if (sony) throw new Error('Damaged or unsupported Sony ZV-E10 frame')
      if (isDxo(file)) throw new Error('Damaged DxO ONE SuperRAW exposure')
      if (isX3i(file)) throw new Error('Damaged Sigma X3I exposure')
      if (plan.modules) throw new Error('Damaged Light L16 sensor data')
      if (isMxf(file)) throw new Error('Damaged ARRIRAW MXF frame')
      if (isMotionCam(file)) throw new Error('Damaged MotionCam frame')
      if (isSer(file)) throw new Error('Damaged SER frame')
      if (isCraw(file)) throw new Error('Damaged CRAW frame')
      if (isBraw(file)) throw new Error('Damaged Blackmagic RAW frame')
      if (plan.cfhd) throw new Error('Damaged CineForm RAW frame')
      if (isMov(file)) throw new Error('Damaged ProRes RAW frame')
      if (isMlv(file)) throw new Error('Damaged Magic Lantern frame')
      if (isR6m(file)) throw new Error('Damaged Canon R6M frame')
      if (isRed(file) && plan.develop === raw.raw_nev_develop) throw new Error('Damaged Nikon R3D NE frame')
      if (isRed(file)) throw new Error('Damaged RED ONE frame')
      throw new Error('Could not develop this RAW frame')
    }
    if ((isMlv(file) || rawm) && companion) meta.parts = companion.length
    if (sony && companion) {
      meta.parts = 2
      // Every movie crop has a height divisible by four. Only the
      // separately validated Mode 1 wire raster has 574 rows.
      if (height === 574) meta.sonyMode1 = true
    }
    if (plan.packed12) meta.zcr1Packed = true
    if (plan.craw) meta.craw = plan.craw
    if (plan.motion) meta.motion = plan.motion
    if (plan.cfhd) meta.cfhd = plan.cfhd
    if (plan.ser) meta.ser = plan.ser
    if (plan.modules) meta.modules = plan.modules
    if (frames > 1) {
      if (isClip(file) || rawm || sony) meta.sequence = plan.burst ? 'Burst' : 'Clip'
      if (isDxo(file)) meta.sequence = 'SuperRAW'
      if (isX3i(file)) meta.sequence = 'SFD'
      if (plan.modules) meta.sequence = 'Module'
      Object.assign(meta, { frame, frames })
    }
    const fields = plan.recordMetadata ? image : timed
    Object.assign(meta, metadata([...prefix, ...fields], plan.info, plan.size, plan.recordMetadata ? offset : []))
    return { bitmap: plan.rows ? await brawRows(plan, image, revision) : await bitmap(dest, width, height), meta }
  }
  if (file.size > maxRawSize) throw new Error(tooLarge)
  const source = await read(0, file.size)
  const signature = new DataView(raw.memory.buffer, source[0], source[1])
  const magic = signature.getUint32(0)
  if (isFits(file) || magic === 0x53494d50 && signature.getUint32(4) === 0x4c452020) {
    const plan = allocate(14 * 4)
    const scaling = allocate(16)
    if (!raw.raw_fits_info(...source, plan, 14, scaling, 2, frame)) throw new Error(invalidFits)
    const [width, height, frames, channels, bits, flags, cfa, unit, plane, depth, type, role, blankLow, blankHigh] =
      new Uint32Array(raw.memory.buffer, plan, 14)
    const [scale, zero] = new Float64Array(raw.memory.buffer, scaling, 2)
    if (frames > maxFrames(file)) throw new Error(invalidFits)
    const { fitsOrder: order = 0, fitsBand: band = 0 } = view
    if (![0, 1, 2].includes(order) || ![0, 1, 2, 3].includes(band) || (order && !(flags & 4)) || (band && !(flags & 8))) {
      throw new Error('Invalid saved FITS interpretation')
    }
    const size = width * height * 4
    const dest = allocate(size)
    if (!raw.raw_fits_develop(...source, dest, size, revision, frame, order, band)) throw new Error('No usable FITS image data')
    meta.fits = { width, height, channels, bits, flags, cfa, unit, plane, depth, type, role, blankLow, blankHigh, scale, zero, order, band }
    if (frames > 1) Object.assign(meta, { frame, frames, sequence: 'FITS' })
    Object.assign(meta, metadata(source))
    return { bitmap: await bitmap(dest, width, height), meta }
  }
  if (/\.arx$/i.test(file.name) && magic !== 0x43445841) throw new Error('Unsupported or incomplete Codex ARX')
  const eip = magic === 0x504b0304
  const cinemaRaw = isCrm(file) || (file.size >= 72 && signature.getUint32(8) === 0x63727820 &&
    signature.getUint32(60) === 0x434e4356 && signature.getUint32(64) === 0x43616e6f &&
    signature.getUint32(68) === 0x6e43524d)
  // Read the label before any WASM allocations can detach this view.
  // It is used only after Blood has validated the member and manifests.
  const packagedRaf = eip && signature.byteLength >= 35 &&
    new TextDecoder().decode(new Uint8Array(signature.buffer, signature.byteOffset + 30, 5)).toLowerCase() === '0.raf'
  if (/\.eip$/i.test(file.name) && (!eip || signature.byteLength < 35 || signature.getUint16(26, true) !== 5)) {
    throw new Error('Unsupported or incomplete Capture One EIP')
  }
  const lytro = magic === 0x894c4650
  const sinar = magic === 0x50574144
  const sbig = magic === 0x53542d36 || magic === 0x53542d37
  const pixtura = magic === 0x50584e00
  const dc2 = (magic >>> 16 === 0x0120 || magic >>> 16 === 0x0125) && /\.dc2$/i.test(file.name)
  const rollei = magic === 0x4453432d && signature.getUint32(4) === 0x496d6167
  const smal = magic === 0xff100610 ? 'SMaL eyeplate'
    : (magic >>> 8 === 0xc80009 || magic >>> 8 === 0x9c0009)
      ? (file.size >= 50 && [6, 7].includes(signature.getUint8(49)) ? 'SMaL FlatFoto' : 'SMaL PV2')
      : null
  const flextight = magic === 0x4d4d002a && file.size >= 61 && signature.getUint32(8) === 49 &&
    signature.getUint16(50) === 0x4658
  const contax = file.size >= 32 && signature.getUint32(12) === 0x4c415449 &&
    signature.getUint32(16) === 0x47494420 && signature.getUint32(28) === 0x434f594b
  const dims = allocate(12)
  // A length-only guess in a second decoder could override a failed
  // spatial check. Saved LibRaw edits bypass this new-import path.
  function fallback() {
    if (magic === 0x43525831) throw new Error('Unsupported or damaged Canon CRX1 picture')
    if (raw.raw_dump_candidate(...source)) throw new Error('Invalid or unrecognized RAW sensor dump')
    // Some decoders can recover the first picture of a truncated Cinema
    // RAW Light clip. Do not silently import it as an ordinary still.
    if (cinemaRaw) throw new Error('Unsupported or incomplete Cinema RAW Light clip')
    if (/\.(dng|tiff?)$/i.test(file.name)) {
      // Some DNGs contain full-size previews. A bad sensor
      // directory or strip must never select that preview for editing.
      const live = raw.raw_dng_live_camera(...source)
      if (live) throw new Error(`Damaged Canon EOS ${live === 1 ? 'R' : 'M50'} LiveView DNG`)
      const cinema = raw.raw_dng_cinema_camera(...source)
      if (cinema === 3) throw new Error('Unsupported or damaged Silicon Imaging DNG')
      if (cinema) throw new Error(`Unsupported or damaged ${cinema === 1 ? 'Digital Bolex D16' : 'Ikonoskop A-Cam dII'} CinemaDNG`)
      if (raw.raw_dng_dji_candidate(...source)) throw new Error('Damaged DJI CinemaDNG sensor data')
      if (raw.raw_dng_oppo_candidate(...source)) throw new Error('Damaged OPPO Find X6 Pro sensor data')
      const mavic = raw.raw_dng_mavic_camera(...source)
      if (mavic) throw new Error(`Damaged ${mavic === 1 ? 'L2D-20c' : 'FC4382'} sensor data`)
      const camera = metadata(source).camera
      const leica = /^LEICA (M11(?:-P| Monochrom)?|M EV1|M10 MONOCHROM|SL3|Q2 MONO|Q3(?: 43| MONO)?)$/.exec(camera)
      if (leica) {
        const model = leica[1].replace(/-P$/, '').replace(/ MONO(?:CHROM)?$/, ' Monochrom')
        throw new Error(`Damaged Leica ${model} sensor data`)
      }
      if (camera === 'Sigma BF' || camera === 'Sigma FP2') throw new Error(`Damaged ${camera} sensor data`)
      if (raw.raw_dng_planar_candidate(...source)) throw new Error('Unsupported or incomplete separate-plane DNG')
    }
    return null
  }
  if (!raw.raw_development_info(...source, dims, 3, revision, frame)) {
    if (frame) throw new Error('RAW frame unavailable')
    if (magic === 0x43445841) throw new Error('Unsupported or incomplete Codex ARX')
    if (magic === 0x464f5669) throw new Error('Unsupported or incomplete Sigma X3I')
    if (magic === 0x41525249) throw new Error('Unsupported or incomplete ARRIRAW image')
    if (eip) throw new Error('Unsupported or incomplete Capture One EIP')
    if (raw.raw_ixpress_candidate(...source)) throw new Error('Unsupported or incomplete Imacon Ixpress FFF')
    if (raw.raw_highres_candidate(...source)) throw new Error('Unsupported or incomplete high-resolution RAW')
    if (magic === 0x4a41495f || /\.jai$/i.test(file.name)) throw new Error('Unsupported or incomplete JAI capture')
    if (/\.raw1[26]$/i.test(file.name)) throw new Error('Unsupported or incomplete AXIOM capture')
    if (sinar || /\.ia$/i.test(file.name)) throw new Error('Unsupported or incomplete Sinar IA capture')
    if (lytro) throw new Error('Select an original Lytro RAW capture. Processed focus stacks and incomplete files cannot be opened.')
    if (flextight) throw new Error('Unsupported or incomplete Flextight 3F scan')
    if (smal) throw new Error(`Incomplete ${smal} capture`)
    if (contax) throw new Error('Invalid or incomplete Contax N Digital RAW')
    if (sbig) throw new Error('Unsupported or incomplete SBIG image')
    if (rollei) throw new Error('Unsupported or incomplete Rollei RDC image')
    if (pixtura) throw new Error('Unsupported or incomplete FotoMan Pixtura image')
    if (dc2) throw new Error('Invalid or incomplete Kodak DC2 transfer')
    if (magic === 0x004d524d) throw new Error('Unsupported or incomplete Minolta MRW image')
    if (magic === 0xffd8ffe1 && await konicaTransfer(file)) {
      throw new Error('Invalid or incomplete Konica/Minolta CCD transfer')
    }
    return fallback()
  }
  const [width, height, frames] = new Uint32Array(raw.memory.buffer, dims, 3)
  if (!width || !height || width > 16384 || height > 16384 || width * height > 180000000) return null
  const size = width * height * 4
  const dest = allocate(size)
  if (!raw.raw_develop_frame(...source, dest, size, revision, frame)) {
    if (magic === 0x43445841 || magic === 0x41525249) throw new Error('Damaged ARRIRAW sensor data')
    if (magic === 0x464f5669) throw new Error('Damaged Sigma X3I exposure')
    if (eip) throw new Error('Damaged Capture One EIP original')
    if (lytro) throw new Error('Damaged Lytro sensor or calibration data')
    if (sinar) throw new Error('Damaged Sinar IA sensor data')
    if (smal) throw new Error(`Damaged ${smal} sensor data`)
    if (sbig) throw new Error('Damaged SBIG sensor data')
    if (pixtura) throw new Error('Damaged FotoMan Pixtura sensor data')
    const camera = await cameraTiff(file)
    if (camera) throw new Error(`Damaged ${camera} sensor data`)
    if (/\.kdc$/i.test(file.name) && width === 756 && height === 504) throw new Error('Damaged Kodak KDC sensor data')
    return fallback()
  }
  Object.assign(meta, metadata(source))
  if (frames > 1) {
    Object.assign(meta, { frame, frames })
    if (magic === 0x46554a49 || packagedRaf) meta.sequence = 'Sensor'
    else if (magic === 0x464f5669) meta.sequence = 'SFD'
    else if (meta.camera === 'DxO ONE') meta.sequence = 'SuperRAW'
    else if (meta.camera === 'Hasselblad H6D-100cMS') meta.sequence = 'Multi-shot'
    else if (meta.camera?.startsWith('PENTAX ')) meta.sequence = frames === 4 ? 'Pixel Shift' : 'HDR'
    else if (isClip(file)) meta.sequence = 'Clip'
  }
  return { bitmap: await bitmap(dest, width, height), meta }
}

// Camera JPEGs are for choosing frames only. The editor, thumbnails and
// exports always use the selected sensor data with its saved development.
export async function cameraPreview(file, compiled, frame, frames) {
  const { raw, allocate, read, metadata, burst, bitmap } = reader(file, compiled, frame)
  const plan = await burst()
  if (!plan || frames !== plan.frames || !plan.jn) return {}
  const { prefix, jp, jn, pw, ph, tp, tn } = plan
  const jpeg = await read(jp, jn)
  const timed = await read(tp, tn)
  const size = pw * ph * 4
  const dest = allocate(size)
  if (!raw.raw_cr3_preview64(...prefix, ...jpeg, dest, size, plan.size, frame)) return {}
  const meta = metadata([...prefix, ...timed], plan.info, plan.size)
  return { bitmap: await bitmap(dest, pw, ph), meta }
}

async function browserImage(file) {
  const bitmap = await createImageBitmap(file)
  const tags = await exifr.parse(file, ['Model', 'ISO', 'ExposureTime', 'FNumber', 'FocalLength']).catch(() => null)
  return { bitmap, meta: { decoder: 'Browser', camera: tags?.Model, iso: tags?.ISO, time: tags?.ExposureTime,
    aperture: tags?.FNumber, focal: tags?.FocalLength } }
}

async function decodeRaw(file, compiled, decoder, revision, frame, format, view) {
  if (format === 'crx1' && (file.size < 372 || file.size > 32 * 1024 * 1024)) {
    throw new Error('Unsupported or damaged Canon CRX1 picture')
  }
  if (decoder === 'LibRaw' && file.size > maxRawSize) throw new Error(tooLarge)
  if (decoder !== 'LibRaw' && file.size < 8) {
    if (isDxo(file)) throw new Error('Unsupported or incomplete DxO ONE SuperRAW')
    if (isX3i(file)) throw new Error('Unsupported or incomplete Sigma X3I')
    if (format === 'light') throw new Error('Unsupported or incomplete Light L16 capture')
    if (isMlv(file)) throw new Error('Unsupported or incomplete Magic Lantern clip')
    if (isR6m(file)) throw new Error('Unsupported or incomplete Canon R6M recording')
    if (isMotionCam(file)) throw new Error(invalidMotion(file))
    if (isSer(file)) throw new Error(invalidSer)
    if (isFits(file)) throw new Error(invalidFits)
    if (isCraw(file)) throw new Error('Unsupported or incomplete CRAW recording')
    if (isBraw(file)) throw new Error('Unsupported or incomplete Blackmagic RAW clip')
    if (isAvi(file)) throw new Error(invalidCfhd)
    if (isMov(file)) throw new Error(invalidMov)
    if (isCrm(file)) throw new Error('Unsupported or incomplete Cinema RAW Light clip')
    if (isMxf(file)) throw new Error('Unsupported or incomplete ARRIRAW MXF clip')
    if (/\.arx$/i.test(file.name)) throw new Error('Unsupported or incomplete Codex ARX')
    if (isNev(file)) throw new Error('Unsupported or incomplete Nikon N-RAW clip')
    if (/\.eip$/i.test(file.name)) throw new Error('Unsupported or incomplete Capture One EIP')
    if (/\.jai$/i.test(file.name)) throw new Error('Unsupported or incomplete JAI capture')
    if (/\.raw1[26]$/i.test(file.name)) throw new Error('Unsupported or incomplete AXIOM capture')
    if (/\.ia$/i.test(file.name)) throw new Error('Unsupported or incomplete Sinar IA capture')
    if (/\.rdc$/i.test(file.name)) throw new Error('Unsupported or incomplete Rollei RDC image')
    if (/\.pxn$/i.test(file.name)) throw new Error('Unsupported or incomplete FotoMan Pixtura image')
    if (/\.dc2$/i.test(file.name)) throw new Error('Invalid or incomplete Kodak DC2 transfer')
  }
  if (decoder !== 'LibRaw' && file.size >= 8) {
    const result = await bloodRaw(file, compiled, decoder === 'Blood' ? revision ?? 1 : bloodRevision, frame, undefined, format, view)
    if (result) return result
    const camera = await cameraTiff(file)
    if (camera) {
      if (decoder === 'Blood' || import.meta.env.MODE !== 'compat') throw new Error(`Unsupported or incomplete ${camera} image`)
    } else if (!decoder && /\.(jpe?g|tiff?)$/i.test(file.name)) {
      const native = await browserImage(file).catch(() => null)
      if (native) return native
    }
  }
  if (decoder === 'Blood') throw new Error('Cannot reopen this RAW with Blood')
  if (import.meta.env.MODE === 'compat') {
    const { decodeLibRaw } = await import('../compat/libraw.js')
    return decodeLibRaw(new Uint8Array(await file.arrayBuffer()))
  }
  throw new Error(decoder === 'LibRaw' ? 'This saved edit requires the LibRaw compatibility build' : 'Unsupported RAW format')
}

export async function decode(file, compiled, decoder, revision, frame = 0, view) {
  if (!file) throw new Error('Original file unavailable')
  if (frame !== 0 && decoder !== 'Blood') throw new Error('This RAW frame requires Blood')
  if (typeof file === 'string') {
    const response = await fetch(file)
    if (!response.ok) throw new Error('Sample unavailable')
    file = await response.blob()
  }
  if (isMraw(file)) {
    if (!photronPair(file) || (decoder && decoder !== 'Blood')) throw new Error('Missing Photron recording or header')
    return bloodRaw(file.recording, compiled, decoder ? revision ?? 1 : bloodRevision, frame, file.header)
  }
  if (isRawName(file) && (file.recording !== undefined || file.header !== undefined)) {
    if (!rawUsbPair(file) || (decoder && decoder !== 'Blood')) throw new Error('Missing or mismatched Sony RawUSB files')
    return bloodRaw(file.recording, compiled, decoder ? revision ?? 1 : bloodRevision, frame, file.header, 'rawusb')
  }
  if ((isMlv(file) || isRawName(file)) && file.parts !== undefined) {
    if (!magicLanternParts(file) || (decoder && decoder !== 'Blood')) throw new Error('Missing or mismatched Magic Lantern parts')
    if (isMlv(file)) return bloodRaw(file.parts[0], compiled, decoder ? revision ?? 1 : bloodRevision, frame, file.parts)
  }
  if (decoder === 'Browser') return browserImage(file)
  if (decoder && decoder !== 'Blood' && decoder !== 'LibRaw') throw new Error('Unknown saved RAW decoder')
  const format = decoder === 'LibRaw' || file.parts ? 'raw' : await rawFormat(file, decoder === 'Blood')
  if (format === 'zcr1') return bloodRaw(file, compiled, decoder ? revision ?? 1 : bloodRevision, frame, undefined, format)
  if (isRawName(file) && decoder !== 'LibRaw') {
    const stream = file.parts ? rawmStream(file) : file
    if (stream.size >= 192) {
      const magic = await stream.slice(stream.size - 192, stream.size - 188).arrayBuffer()
      if (magic.byteLength === 4 && new DataView(magic).getUint32(0) === 0x5241574d) {
        return bloodRaw(stream, compiled, decoder ? revision ?? 1 : bloodRevision, frame, file.parts, 'rawm')
      }
    }
    if (file.parts) throw new Error('Missing Magic Lantern RAW footer. Select all recording files together.')
  }
  if (!format) return browserImage(file)
  return decodeRaw(file, compiled, decoder, revision, frame, format, view)
}
