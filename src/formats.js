// The original set matters for library rows that predate decoder tracking.
// TIFF and JPEG, including early Raspberry Pi files, used browser decoding.
const legacy = 'arw cr2 cr3 crw dng nef nrw raf orf ori pef rw2 srw iiq 3fr fff rwl raw dcr erf mos kdc mrw x3f'.split(' ')
const extensions = new Set([...legacy, 'sr2', 'arq', 'x3i', 'tif', 'tiff', 'sti', 'ia', 'cs1', 'mef', 'mdc', 'gpr',
  'ari', 'arx', 'mxf', 'lri', 'cam', 'bay', 'qtk', 'k25', 'dc2', 'dcs', 'crm', 'r6m', 'cine', 'r3d', 'nefx',
  'nev', 'mov', 'avi', 'braw', 'mlv', 'mraw', 'ser', 'fit', 'fits', 'fts', 'mcraw', 'container', 'zip', 'craw',
  'lfp', 'lfr', 'lfx', 'st6', 'st7', 'sbig', 'rdc', 'pxn', 'jai', 'raw12', 'raw16', 'eip', 'dxo'])

// A missing revision on a previously saved Blood edit means revision 1.
// Only new photos and explicitly requested copies use the latest rendering.
export const bloodRevision = 2

// Keep the exact interpretation of ambiguous source data with each edit.
// FITS declarations can change between images; start a different image at
// its own defaults. SER has one word order for the entire recording.
export function rawView({ frame: saved, ser, fits } = {}, frame = saved) {
  if (ser) return { serOrder: ser.order }
  if (!fits) return {}
  return (frame ?? 0) === (saved ?? 0) ? { fitsOrder: fits.order, fitsBand: fits.band } : { fitsOrder: 0, fitsBand: 0 }
}

export function sameView(a, b) {
  return a.serOrder === b.serOrder && a.fitsOrder === b.fitsOrder && a.fitsBand === b.fitsBand
}

// Old single-view edits have no sequence information. Once the library
// knows a module inventory, match every entry (including the reference)
// before previewing, copying or reopening any selection.
export function matchesSequence(previous = {}, decoded, frame, view = rawView(previous, frame)) {
  const { frames, parts, modules, ser, fits, cfhd, frame: saved } = previous
  if (parts !== decoded.parts || (frames !== undefined && (frames !== decoded.frames || frame !== decoded.frame))) return false
  if (!sameView(view, rawView(decoded))) return false
  if (cfhd !== undefined || decoded.cfhd !== undefined) {
    // A scanner may record a different Bayer alignment for the next scan.
    const now = decoded.cfhd
    const delta = (frame ?? 0) - (saved ?? 0)
    if (!cfhd || !now || frames !== decoded.frames || cfhd.type !== now.type || cfhd.bits !== now.bits ||
        cfhd.curve !== now.curve || cfhd.flags !== now.flags || cfhd.sourceFrame + delta !== now.sourceFrame ||
        ((!delta || cfhd.curve !== 4) && cfhd.phase !== now.phase)) return false
  }
  if (ser !== undefined || decoded.ser !== undefined) {
    // A SER frame can have two valid word orders. Only an explicit new
    // selection may change the order, and it must fit the selected data.
    const now = decoded.ser
    if (!ser || !now || frames !== decoded.frames ||
        ser.bits !== now.bits || ser.colour !== now.colour || ser.flag !== now.flag ||
        ((frame ?? 0) === (saved ?? 0) && (ser.utc !== now.utc || ser.orders !== now.orders))) return false
  }
  if (fits !== undefined || decoded.fits !== undefined) {
    // Images in different FITS extensions can have different sizes,
    // sample representations, display orientations and camera settings.
    if (!fits || !decoded.fits || frames !== decoded.frames) return false
    if ((frame ?? 0) === (saved ?? 0) &&
        Object.keys(decoded.fits).some(key => key !== 'order' && key !== 'band' && fits[key] !== decoded.fits[key])) return false
  }
  if (modules === undefined) return decoded.modules === undefined || (frames === undefined && frame === undefined)
  return Array.isArray(modules) && modules.length > 0 && modules.length === decoded.modules?.length &&
    frames === decoded.frames && decoded.modules.every((m, i) =>
      m.name === modules[i]?.name && m.monochrome === modules[i]?.monochrome)
}

export const isCine = file => extension(file) === 'cine'
export const isRed = file => extension(file) === 'r3d'
export const isNefx = file => extension(file) === 'nefx'
export const isNev = file => extension(file) === 'nev'
export const isMov = file => extension(file) === 'mov'
export const isAvi = file => extension(file) === 'avi'
export const isBraw = file => extension(file) === 'braw'
export const isMxf = file => extension(file) === 'mxf'
export const isMlv = file => extension(file) === 'mlv'
export const isR6m = file => extension(file) === 'r6m'
// .raw is shared with many still cameras. Check the ZCR1 prefix, RAWM
// footer or a matching RawUSB pair before selecting a sequence reader.
export const isRawName = file => extension(file) === 'raw'
export const isMraw = file => extension(file) === 'mraw'
export const isSer = file => extension(file) === 'ser'
export const isFits = file => ['fit', 'fits', 'fts'].includes(extension(file))
// ZIP here means the historical MotionCam serializer. Only that reader
// gets the file, and it verifies the writer's member list before import.
export const isMotionArchive = file => extension(file) === 'zip'
export const isMotionCam = file => ['mcraw', 'container', 'zip'].includes(extension(file))
export const isCraw = file => extension(file) === 'craw'
export const isDxo = file => extension(file) === 'dxo'
export const isX3i = file => extension(file) === 'x3i'
export const isLri = file => extension(file) === 'lri'
export const isCrm = file => extension(file) === 'crm'
export const isCanonSequence = file => isCrm(file) || extension(file) === 'cr3'
export const isClip = file => isCine(file) || isRed(file) || isNev(file) || isMxf(file) || isMlv(file) || isAvi(file) ||
  isMraw(file) || isSer(file) || isCrm(file) || isR6m(file) || isMotionCam(file) || isCraw(file) || isMov(file) || isBraw(file)
export function maxFrames(file) {
  if (isDxo(file)) return 4
  if (isX3i(file)) return 7
  if (isLri(file)) return 16
  if (isMraw(file) || isSer(file)) return 1048576
  if (isCine(file) || isCrm(file) || isMotionCam(file) || isCraw(file) || isMov(file) || isAvi(file) || isBraw(file)) return 262144
  if (isMxf(file)) return 65536
  // R3D may contain a Nikon movie. The RED ONE index still limits its
  // own frame count independently in Blood.
  if (isNev(file) || isRed(file) || isFits(file)) return 32768
  if (isMlv(file) || isR6m(file) || isRawName(file)) return 131072
  return isNefx(file) ? 1 : 1024
}

const continuations = prefix => Array.from({ length: 100 }, (_, i) => `.${prefix}${String(i).padStart(2, '0')}`)
const mlvFiles = continuations('m'), rawmFiles = continuations('r')
export const acceptPhotos = ['image/*', ...Array.from(extensions, ext => `.${ext}`), '.bin', '.cih', '.cihx', '.json', ...mlvFiles, ...rawmFiles].join(',')

// A .bin extension alone says nothing about its contents. Read only
// complete candidate buffers into WASM, where the optical margins, bit
// order and spatial Bayer phases are checked before identifying a camera.
const liveBuffers = new Set([
  ...[2096 * 1164, 2096 * 838, 4368 * 2202].map(n => n * 14 / 8),
  ...[2304 * 1290, 4256 * 2214].flatMap(n => [10, 12, 14].map(b => n * b / 8))
])

function extension(file) {
  return file?.name?.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
}

const isHeader = file => ['cih', 'cihx'].includes(extension(file))
const stem = file => file.name.slice(0, file.name.lastIndexOf('.')).toLowerCase()

export function photronPair({ name, recording, header }) {
  return isMraw(recording) && name === recording.name && isHeader(header) && stem(header) === stem(recording)
}

const rawUsbHeader = file => file?.name?.toLowerCase() === 'meta.json'
const rawUsbData = file => file?.name?.toLowerCase() === 'frames.raw'
export function rawUsbPair({ name, recording, header, parts }) {
  return parts === undefined && rawUsbData(recording) && name === recording.name && rawUsbHeader(header)
}

const isContinuation = file => /^[mr]\d\d$/.test(extension(file))
// A card may contain Take.MLV and Take.RAW. Keep the two series separate.
const clipKey = file => `${stem(file)}.${extension(file)[0]}`

// A saved split recording retains each original File. Recheck their
// names on reload too. Only MLV has a GUID and embedded part numbers.
export function magicLanternParts({ name, parts }) {
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > 101 ||
      (!isMlv(parts[0]) && !isRawName(parts[0])) || parts[0].name !== name) return false
  const suffixes = isMlv(parts[0]) ? mlvFiles : rawmFiles
  const key = stem(parts[0])
  for (let i = 1; i < parts.length; i++) {
    if (parts[i]?.name?.toLowerCase() !== key + suffixes[i - 1]) return false
  }
  return true
}

// Never infer dimensions from an MRAW length. Pair only one-to-one
// selections in this import, retaining both original Files in one catalog
// transaction. No path from a header can cause an additional file read.
export function importSources(files) {
  const pairs = new Map(), sources = []
  const clips = new Map()
  // The generic name frames.raw may also belong to an ordinary photo
  // or a split recording. Only reserve it when meta.json was selected.
  const rawUsb = files.some(rawUsbHeader) ? {} : null
  for (const file of files) {
    if (isContinuation(file)) clips.set(clipKey(file), { name: file.name, parts: [] })
  }
  for (const file of files) {
    if ((isMlv(file) || isRawName(file) || isContinuation(file)) && clips.has(clipKey(file))) {
      const clip = clips.get(clipKey(file))
      if (!clip.parts.length) sources.push(clip)
      const i = isContinuation(file) ? 1 + Number(extension(file).slice(1)) : 0
      if (clip.parts[i]) clip.problem = 'Select only one copy of each Magic Lantern file'
      clip.parts[i] = file
      if (!i) clip.name = file.name
      continue
    }
    if (rawUsb && (rawUsbData(file) || rawUsbHeader(file))) {
      if (!rawUsb.name) {
        rawUsb.name = file.name
        sources.push(rawUsb)
      }
      const kind = rawUsbData(file) ? 'recording' : 'header'
      if (rawUsb[kind]) rawUsb.problem = 'Select only one Sony RawUSB recording at a time'
      rawUsb[kind] = file
      if (kind === 'recording') rawUsb.name = file.name
      continue
    }
    if (!isMraw(file) && !isHeader(file)) {
      sources.push(file)
      continue
    }
    const key = stem(file)
    if (!pairs.has(key)) {
      const pair = { name: file.name }
      sources.push(pair)
      pairs.set(key, pair)
    }
    const pair = pairs.get(key)
    const kind = isMraw(file) ? 'recording' : 'header'
    if (pair[kind]) pair.problem = 'Select just one MRAW recording and one matching CIH or CIHX header'
    pair[kind] = file
    if (kind === 'recording') pair.name = file.name
  }
  if (rawUsb && !rawUsbPair(rawUsb)) rawUsb.problem = 'Select frames.raw and its matching meta.json together'
  for (const pair of pairs.values()) {
    if (!photronPair(pair)) pair.problem = 'Select the MRAW recording and its matching CIH or CIHX header together'
  }
  for (const [key, clip] of clips) {
    if (!magicLanternParts(clip)) clip.problem = key.endsWith('.m')
      ? 'Select the MLV recording and all matching parts together, starting with M00'
      : 'Select the RAW recording and all matching parts together, starting with R00'
  }
  return sources
}

export function legacyDecoder(file) {
  return legacy.includes(extension(file)) ? 'LibRaw' : 'Browser'
}

async function bytes(file, offset, length) {
  return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
}

// JFIF files sometimes carry a .dng extension. Check the APP0 length,
// identifier, thumbnail extent and final EOI before trusting that signature.
async function jfif(file, b) {
  if (b.length < 20 || b[0] !== 255 || b[1] !== 216 || b[2] !== 255 || b[3] !== 224 ||
      b[6] !== 74 || b[7] !== 70 || b[8] !== 73 || b[9] !== 70 || b[10] !== 0 || b[11] !== 1) return false
  const length = 256 * b[4] + b[5]
  if (length !== 16 + 3 * b[18] * b[19] || file.size <= length + 6) return false
  const end = await bytes(file, file.size - 2, 2)
  return end[0] === 255 && end[1] === 217
}

// These cameras keep the same model and extension for a JPEG and a CCD
// transfer. The latter has no JPEG scan: APP1 leads straight into 10-bit
// words or fourteen zero bytes. Blood checks the complete TIFF and raster.
function konicaHeader(b) {
  return b[0] === 255 && b[1] === 216 && b[2] === 255 && b[3] === 225 &&
    b[6] === 69 && b[7] === 120 && b[8] === 105 && b[9] === 102 && b[10] === 0 && b[11] === 0 &&
    /(?:DiMAGE G(?:400|500|530|600)|KD-(?:400|510)Z)(?:[ \0]|$)/.test(
      new TextDecoder('latin1').decode(b.subarray(12, Math.min(768, 4 + 256 * b[4] + b[5]))))
}

export async function konicaTransfer(file, prefix) {
  if (file.size < 20 || file.size > 2848 * 2136 * 2 + 65553) return false
  const b = prefix ?? await bytes(file, 0, 768)
  if (!konicaHeader(b)) return false
  const end = 4 + 256 * b[4] + b[5]
  const next = await bytes(file, end, 2)
  // JPEG marker fill bytes are legal, but FF 00 is byte stuffing and
  // cannot start a segment. An absent marker also covers a cut-off CCD.
  return next.length < 2 || next[0] !== 255 || next[1] === 0
}

// Share the first read between the LELR, JFIF and Konica probes. A renamed
// Light capture needs the compact module index even on a saved Blood edit.
// A null result leaves new imports to the browser's image decoder.
export async function rawFormat(file, savedBlood = false) {
  const ext = extension(file)
  if (isLri(file)) return 'light'
  if (isFits(file)) return 'fits'
  if (ext === 'eip' || ext === 'nev' || ext === 'mxf' || ext === 'arx' || ext === 'dxo' ||
      ext === 'mlv' || ext === 'r6m' || isMotionCam(file) || isCraw(file) || isSer(file) || ext === 'mov' || ext === 'avi' || ext === 'braw' || ext === 'x3i') return 'raw'
  const known = extensions.has(ext)
  const jpeg = ext === 'jpg' || ext === 'jpeg' || file.type === 'image/jpeg'
  const live = ext === 'bin' && liveBuffers.has(file.size)
  const header = await bytes(file, 0, savedBlood ? 4 : known || live ? 20 : jpeg ? 768 : 4)
  if (isRawName(file) && header[0] === 90 && header[1] === 67 && header[2] === 82 && header[3] === 49) return 'zcr1'
  if (header[0] === 76 && header[1] === 69 && header[2] === 76 && header[3] === 82) return 'light'
  if (header[0] === 67 && header[1] === 82 && header[2] === 88 && header[3] === 49) return 'crx1'
  if (savedBlood) return 'raw'
  if (known || live) return await jfif(file, header) ? null : 'raw'
  if (!jpeg) return null
  if (await konicaTransfer(file, header)) return 'raw'
  // raspistill appends an allocation of one of these three sizes. This is
  // only a cheap probe. Blood validates the EXIF, module and complete layout.
  for (const size of [3264 * 1952, 4128 * 2480, 6112 * 3056]) {
    const offset = file.size - size - 32768 - 3
    if (offset < 20) continue
    const b = await bytes(file, offset, 7)
    if (b[0] === 255 && b[1] === 217 && b[2] === 64 && b[3] === 66 &&
        b[4] === 82 && b[5] === 67 && b[6] === 77) return 'raw'
  }
  return null
}
