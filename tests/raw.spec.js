import { test, expect } from '@playwright/test'
import { open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { catalog, putIfd } from './raw-helpers.js'

const bloodOnly = process.env.BLOODLIGHT_COMPAT !== '1'

// A linear sRGB sensor with two flat colour patches. The two discontiguous
// strips have unequal heights, so row indexing must restart at the second.
function dng({ illuminant = 21, bits = 16, preview = false, profile = false, scale, coverage = false, scan,
  separate = false, third } = {}) {
  const [w, h] = scan === 'wide' ? [21250, 256] : scan === 'tall' ? [256, 21250] : [128, 96]
  const rows = scan ? h / 2 + 1 : 62
  const stride = w * bits / 8
  const gap = scan ? 0 : 32
  const planeSize = stride * h + gap
  const end = 1024 + planeSize * (separate ? 3 : 1)
  const buffer = Buffer.alloc(end + (coverage ? w * h : 0))
  buffer.write('II')
  buffer.writeUInt16LE(42, 2)
  buffer.writeUInt32LE(8, 4)
  const fields = [
    [254, 4, 1, 0], [256, 4, 1, w], [257, 4, 1, h], [258, 3, 1, bits], [259, 3, 1, 1],
    [262, 3, 1, 32803], [271, 2, 11, 368], [272, 2, 10, 384], [273, 4, 2, 400],
    [274, 3, 1, scan === 'tall' ? 8 : 6], [277, 3, 1, 1], [278, 4, 1, rows], [279, 4, 2, 408],
    [284, 3, 1, 1], [33421, 3, 2, scan ? 0x00010004 : 0x00020002], [33422, 1, 4, scan ? 0x01020100 : 0x02010100],
    [50706, 1, 4, 0x00000401], [50707, 1, 4, 0x00000101], [50708, 2, 10, 384],
    [50714, 3, 1, 256], [50717, 4, 1, 2304], [50721, 10, 9, 416],
    [50728, 5, 3, 488], [50778, 3, 1, illuminant],
  ]
  if (separate) {
    // A LinearRaw SubIFD with strips in B, R, G order on disk. Both
    // discontiguous strips in each component are addressed independently.
    for (const [tag, count, value] of [[258, 3, 704], [262, 1, 34892], [273, 6, 712], [277, 1, 3],
      [279, 6, 736], [284, 1, 2]]) {
      fields.find(f => f[0] === tag).splice(2, 2, count, value)
    }
    fields.splice(fields.findIndex(f => f[0] === 33421), 2)
    for (const c of [0, 1, 2]) {
      const start = 1024 + ((c + 1) % 3) * planeSize
      buffer.writeUInt16LE(bits, 704 + 2 * c)
      buffer.writeUInt32LE(start, 712 + 8 * c)
      buffer.writeUInt32LE(start + rows * stride + gap, 716 + 8 * c)
      buffer.writeUInt32LE(rows * stride, 736 + 8 * c)
      buffer.writeUInt32LE((h - rows) * stride, 740 + 8 * c)
    }
  }
  if (profile) {
    // A one-stop reduction and identity tone curve. Old development ignored
    // these optional display instructions, so the selected revision is visible.
    fields.push([50730, 10, 1, 912], [50940, 11, 4, 920])
    buffer.writeInt32LE(-1, 912)
    buffer.writeInt32LE(1, 916)
    buffer.writeFloatLE(1, 928)
    buffer.writeFloatLE(1, 932)
  }
  if (third) {
    // Keep the three calibrations in IFD0, with the CFA in a SubIFD.
    // The recorded white is between the three calibration points.
    fields.find(f => f[0] === 50706)[3] = 0x00000601
    fields.find(f => f[0] === 50728).splice(0, 4, 50729, 5, 2, 488)
    fields.push([50722, 10, 9, 712], [50779, 3, 1, 21], [52529, 3, 1, 255], [52531, 10, 9, 784],
      [52535, 7, third === 'xy' ? 18 : 38, 856])
  }
  if (scale) {
    fields.push([50718, 5, 2, 944])
    scale.forEach((v, i) => buffer.writeUInt32LE(v, 944 + 4 * i))
  }
  if (coverage) {
    putIfd(buffer, 776, [[254, 4, 1, 4], [256, 4, 1, w], [257, 4, 1, h], [258, 3, 1, 8],
      [259, 3, 1, 1], [262, 3, 1, 4], [273, 4, 1, end], [279, 4, 1, w * h]])
    for (let y = 0; y < h; y++) {
      buffer.fill(y < 16 ? 0 : y < 48 ? 128 : 255, end + y * w, end + (y + 1) * w)
    }
    if (preview) {
      buffer.writeUInt32LE(512, 960)
      buffer.writeUInt32LE(776, 964)
    } else fields.push([330, 4, 1, 776])
  }
  fields.sort((a, b) => a[0] - b[0])
  if (preview) {
    const rootTags = [271, 272, 274, 50706, 50707, 50708, 50721, 50722, 50728, 50729, 50730, 50778, 50779, 50940,
      52529, 52531, 52535]
    const inRoot = ([tag]) => rootTags.includes(tag)
    const root = [[254, 4, 1, 1], [256, 4, 1, 1], [257, 4, 1, 1], [258, 3, 1, 8],
      [259, 3, 1, 1], [262, 3, 1, 1], [273, 4, 1, 900], [278, 4, 1, 1],
      [279, 4, 1, 1], coverage ? [330, 4, 2, 960] : [330, 4, 1, 512], ...fields.filter(inRoot)]
    putIfd(buffer, 8, root.sort((a, b) => a[0] - b[0]))
    putIfd(buffer, 512, fields.filter(f => !inRoot(f)))
  } else {
    putIfd(buffer, 8, fields)
  }
  buffer.write('BloodLight', 368)
  buffer.write('Synthetic', 384)
  buffer.writeUInt32LE(1024, 400)
  buffer.writeUInt32LE(1024 + rows * stride + gap, 404)
  buffer.writeUInt32LE(rows * stride, 408)
  buffer.writeUInt32LE((h - rows) * stride, 412)
  const matrix = [32404542, -15371385, -4985314, -9692660, 18760108, 415560, 556434, -2040259, 10572252]
  matrix.forEach((v, i) => {
    buffer.writeInt32LE(v, 416 + 8 * i)
    buffer.writeInt32LE(10000000, 420 + 8 * i)
  })
  for (let i = 0; i < 3; i++) {
    buffer.writeUInt32LE(1, 488 + 8 * i)
    buffer.writeUInt32LE(i === 0 ? 2 : 1, 492 + 8 * i)
  }
  if (third) {
    for (const [offset, change] of [[712, { 2: 3000000, 3: -1800000, 7: 2200000 }],
      [784, { 0: -5500000, 5: 3400000, 7: -1200000 }]]) {
      matrix.forEach((v, i) => {
        buffer.writeInt32LE(v + (change[i] ?? 0), offset + 8 * i)
        buffer.writeInt32LE(10000000, offset + 8 * i + 4)
      })
    }
    const write = (pos, words) => words.forEach((v, i) => buffer.writeUInt32LE(v, pos + 4 * i))
    write(488, [375, 1000, 36, 100])
    if (third === 'xy') write(858, [356, 1000, 387, 1000])
    else {
      buffer.writeUInt16LE(1, 856)
      write(858, [2, 1091, 2, 113, 2, 80, 1, 200, 1])
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const channel = scan ? [0, 1, 2, 1][y % 4] : y % 2 + x % 2
      const red = scan === 'tall' ? y < h / 2 : x < w / 2
      const levels = red ? [1024, 512, 0] : [0, 0, 2048]
      const offset = 1024 + y * stride + (y >= rows ? gap : 0)
      if (separate) {
        for (let c = 0; c < 3; c++) {
          buffer.writeUInt16LE(256 + levels[c], offset + ((c + 1) % 3) * planeSize + x * 2)
        }
        continue
      }
      const level = 256 + levels[channel]
      if (bits === 16) buffer.writeUInt16LE(level, offset + x * 2)
      else for (let bit = 0; bit < bits; bit++) {
        const pos = x * bits + bit
        if (level & (1 << (bits - bit - 1))) buffer[offset + (pos >> 3)] |= 128 >> (pos % 8)
      }
    }
  }
  return { name: 'Sensor.dng', mimeType: 'image/x-adobe-dng', buffer }
}

async function decoder(page, name) {
  await page.click('#info')
  await expect(page.locator('dialog dt:has-text("RAW decoder") + dd')).toHaveText(name)
  await page.keyboard.press('Escape')
}

async function importRaw(page, fixture = dng()) {
  await page.goto('/')
  await page.setInputFiles('#files', fixture)
  await expect(page.locator('#preview')).toHaveAttribute('width', '96')
}

function patchPixel(page) {
  return page.locator('#preview').evaluate(c => [...c.getContext('2d').getImageData(10, 15, 1, 1).data])
}

if (process.env.RAW_DJI_FIXTURES) {
  for (const [file, width, height, label, mean, eoi] of [
    ['DJI_A00308_C002_20160104_000000.dng', 3840, 2160, 'DJI M43RAW · ƒ/8 · 1/50 s · ISO 100', [136, 132, 123], 7697634],
    ['DJI_A594FC_C003_20160104_000530.dng', 3840, 2160, 'DJI M43RAW · ƒ/2.8 · 1/60 s · ISO 400', [83, 98, 118], 7744394],
    ['A006C0032_230328_4U1Q_000001.DNG', 3840, 2160, 'FC4280 · 35 mm · ƒ/2.8 · 1/40 s · ISO 4000', [36, 52, 83], 8131429],
    ['Y507C0006_230216_0129_000379.DNG', 8192, 4320, 'FC4280 · 50 mm · ƒ/11 · 1/50 s · ISO 4000', [94, 97, 110], 42747297],
    ['G009C0011_220919_0048_000735.DNG', 8192, 4320, 'FC4280 · 50 mm · ƒ/3.5 · 1/50 s · ISO 200', [116, 95, 75], 34282988],
    ['A003C0004_230215_EYBX_001793.DNG', 7680, 4320, 'FC4280 · 50 mm · ƒ/2.8 · 1/50 s · ISO 4000', [14, 14, 19], 29945386],
  ]) {
    test(`DJI CinemaDNG keeps both halves, optical corrections and edits offline (${file})`, async ({ page }) => {
      test.setTimeout(150000)
      const wait = { timeout: 60000 }
      const path = join(process.env.RAW_DJI_FIXTURES, file)
      await page.goto('/')
      await page.evaluate(async () => { await navigator.serviceWorker.ready })
      await page.context().setOffline(true)
      await page.setInputFiles('#files', path)
      const ready = async () => {
        await expect(page.locator('#filename')).toHaveText(file, wait)
        await expect(page.locator('#frame')).toBeVisible(wait)
        await expect(page.locator('#frame')).toHaveAttribute('aria-busy', 'false', wait)
        await expect(page.locator('#dimensions')).toHaveText(`${width} × ${height}`)
      }
      await ready()
      const rgb = await page.locator('#preview').evaluate(c => {
        const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        const sum = [0, 0, 0]
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] !== 255) throw new Error('Incomplete DJI raster')
          for (let k = 0; k < 3; k++) sum[k] += pixels[i + k]
        }
        return sum.map(v => v / (c.width * c.height))
      })
      mean.forEach((n, i) => expect(Math.abs(n - rgb[i])).toBeLessThan(2))
      await page.click('#info')
      await expect(page.locator('dialog')).toContainText(label)
      await expect(page.locator('dialog')).toContainText('Blood 2')
      await page.keyboard.press('Escape')
      await page.click('[data-preset=Mono]')
      await expect(page.locator('#frame')).toHaveAttribute('aria-busy', 'false')
      await page.reload()
      await ready()
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#export')
      await expect(page.locator('#output-size')).toHaveText(`${width} × ${height} px`)
      await page.selectOption('#size', '1200')
      await page.selectOption('#format', 'PNG')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      const png = await readFile(await (await pending).path())
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, Math.round(1200*height/width)])
      const row = await catalog(page)
      const input = await page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file' }))
      await input.setInputFiles(path)
      // Last tile's actual EOI, before the sector remainder or X5R trailer.
      await input.evaluate((el, end) => {
        const src = el.files[0]
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([src.slice(0, end-1), new Uint8Array(1), src.slice(end)], 'damage.dng'))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
      }, eoi)
      await input.dispose()
      await expect(page.locator('#toast')).toContainText('Damaged DJI CinemaDNG sensor data', wait)
      await expect(page.locator('#filename')).toHaveText(file)
      expect((await catalog(page)).sources).toEqual(row.sources)
    })
  }
}

for (const [folder, camera, examples] of [
  [process.env.RAW_M11_FIXTURES, 'M11', [
    ['L1000062.DNG', 'LEICA M11-P · 35 mm · 1/360 s · ISO 2500', 81.36, 18713534 + 65254400 - 939, 9528, 6328],
    ['L1000105.DNG', 'LEICA M11 · 50 mm · ƒ/2.8 · 1/250 s · ISO 12500', 101.69, 8591294 + 82460672 - 783, 9528, 6328],
  ]],
  [process.env.RAW_FOTOPOLIS, 'M11 Monochrom', [
    ['L1007523.DNG', 'LEICA M11 Monochrom · 35 mm · ƒ/4.8 · 1/2000 s · ISO 125', 141.65, 102430248, 9528, 6328],
    ['L1377013.DNG', 'LEICA M11 Monochrom · 35 mm · ƒ/8 · 1/90 s · ISO 200000', 86.30, 120561281, 9528, 6328],
    ['L1377032.DNG', 'LEICA M11 Monochrom · 35 mm · ƒ/5.6 · 1/320 s · ISO 125', 46.78, 68386104, 6328, 9528],
  ]],
  [process.env.RAW_FOTOPOLIS, 'Sigma BF', [
    ['BF_00021.DNG', 'Sigma BF · 50 mm · ƒ/2 · 1/250 s · ISO 100', 117.44, 21777080, 6016, 4012],
    ['BF_00111.DNG', 'Sigma BF · 35 mm · ƒ/2 · 1/16000 s · ISO 102400', 72.42, 34447950, 6016, 4012],
  ]],
  [process.env.RAW_FOTOPOLIS, 'Sigma FP2', [
    ['FP_01567.DNG', 'Sigma FP2 · 20 mm · ƒ/4 · 1/60 s · ISO 400', 87.96, 21955198, 6016, 4012],
    ['FP_01576.DNG', 'Sigma FP2 · 20 mm · ƒ/4 · 1/12800 s · ISO 102400', 74.81, 34112487, 6016, 4012],
  ]],
  [process.env.RAW_SL3_FIXTURES, 'SL3', [
    ['L1000008.DNG', 'LEICA SL3 · 24 mm · ƒ/2.8 · 1/1600 s · ISO 100', 105.87, 14445502 + 69388618, 9520, 6336],
    ['L1020023.DNG', 'LEICA SL3 · 24 mm · ƒ/2.8 · 1/50 s · ISO 6400', 59.48, 15905726 + 71064318, 6336, 9520],
  ]],
  [process.env.RAW_LEICA_FIXTURES, 'M EV1', [
    ['leica_m_ev1_01.dng', 'LEICA M EV1 · 35 mm · ƒ/4.8 · 1/125 s · ISO 250', 64.43, 74145385, 6328, 9528],
    ['leica_m_ev1_04.dng', 'LEICA M EV1 · 35 mm · ƒ/8 · 1/160 s · ISO 400', 73.25, 71494380, 9528, 6328],
  ]],
  [process.env.RAW_LEICA_FIXTURES, 'M10 Monochrom', [
    ['leica_m10_monochrom_01.dng', 'LEICA M10 MONOCHROM · 28 mm · ƒ/2.8 · 1/12 s · ISO 3200', 95.72, 55634002, 7864, 5200],
    ['leica_m10_monochrom_02.dng', 'LEICA M10 MONOCHROM · 28 mm · ƒ/4 · 1/500 s · ISO 160', 69.89, 49205541, 7864, 5200],
  ]],
  [process.env.RAW_LEICA_FIXTURES, 'Q3', [
    ['leica_q3_01.dng', 'LEICA Q3 · 28 mm · ƒ/8 · 1/50 s · ISO 100', 74.91, 90079398, 6336, 9520],
    ['leica_q3_05.dng', 'LEICA Q3 · 28 mm · ƒ/16 · 1/50 s · ISO 500', 97.27, 95038204, 6336, 9520],
  ]],
  [process.env.RAW_LEICA_FIXTURES, 'Q3 43', [
    ['leica_q3_43_02.dng', 'LEICA Q3 43 · 43 mm · ƒ/8 · 1/80 s · ISO 160', 105.93, 91075698, 6336, 9520],
    ['leica_q3_43_06.dng', 'LEICA Q3 43 · 43 mm · ƒ/5.6 · 1/1000 s · ISO 100', 152.50, 89030718, 6336, 9520],
  ]],
  [process.env.RAW_LEICA_FIXTURES, 'Q3 Monochrom', [
    ['leica_q3_monochrom_01.dng', 'LEICA Q3 MONO · 28 mm · ƒ/5.6 · 1/125 s · ISO 200', 92.65, 93785366, 9520, 6336],
    ['leica_q3_monochrom_04.dng', 'LEICA Q3 MONO · 28 mm · ƒ/1.7 · 1/500 s · ISO 200', 116.15, 73990797, 9520, 6336],
  ]],
]) {
  if (!folder) continue
  const sigma = camera.startsWith('Sigma ')
  const model = sigma ? camera : `Leica ${camera}`
  for (const [file, exposure, green, end, w, h] of examples) {
    test(`${model}: lossless ${sigma ? 'tiles' : 'strip'}, original, edit and export (${file})`, async ({ page }) => {
      test.setTimeout(150000)
      const wait = { timeout: 60000 }
      await page.goto('/')
      await page.evaluate(async () => { await navigator.serviceWorker.ready })
      await page.context().setOffline(true)
      await page.setInputFiles('#files', join(folder, file))
      const ready = async (name = file) => {
        await expect(page.locator('#filename')).toHaveText(name, wait)
        await expect(page.locator('#frame')).toBeVisible(wait)
        await expect(page.locator('#frame')).toHaveAttribute('aria-busy', 'false', wait)
        await expect(page.locator('#dimensions')).toHaveText(`${w} × ${h}`)
      }
      await ready()
      const mean = await page.locator('#preview').evaluate((c, mono) => {
        const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let sum = 0
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] !== 255) throw new Error('Incomplete preview')
          if (mono && (pixels[i] !== pixels[i + 1] || pixels[i + 1] !== pixels[i + 2])) throw new Error('Monochrome tint')
          sum += pixels[i + 1]
        }
        return sum / (c.width * c.height)
      }, camera.endsWith('Monochrom'))
      expect(Math.abs(mean - green)).toBeLessThan(2)
      await page.click('#info')
      await expect(page.locator('dialog')).toContainText(exposure)
      await expect(page.locator('dialog')).toContainText('Blood 2')
      await page.keyboard.press('Escape')
      await page.click('[data-preset=Mono]')
      await expect(page.locator('#frame')).toHaveAttribute('aria-busy', 'false')
      await page.reload()
      await ready()
      await expect(page.locator('#saturation')).toHaveValue('-100')
      await page.click('#export')
      await page.selectOption('#size', '1200')
      await page.selectOption('#format', 'PNG')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      const png = await readFile(await (await pending).path())
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([w, h].map(n => Math.round(1200*n/Math.max(w, h))))
      const row = await catalog(page)
      if (folder === process.env.RAW_FOTOPOLIS) {
        const manifest = await readFile(new URL('gallery-corpus.jsonl', import.meta.url), 'utf8')
        const source = manifest.trim().split('\n').map(JSON.parse).find(r => r.file === file)
        expect(Buffer.from(row.sources[row.selected]).toString('hex')).toBe(source.sha256)
        expect(row.rows[0].meta).toMatchObject({ decoder: 'Blood', revision: 2 })
      }
      const input = await page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file' }))
      await input.setInputFiles(join(folder, file))
      await input.evaluate((el, end) => {
        const source = el.files[0]
        const parts = [source.slice(0, end - 1), new Uint8Array([0]), source.slice(end)]
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File(parts, 'damage.dng'))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
      }, end)
      await input.dispose()
      await expect(page.locator('#toast')).toContainText(`Damaged ${model} sensor data`, wait)
      await expect(page.locator('#filename')).toHaveText(file)
      expect((await catalog(page)).sources).toEqual(row.sources)
      if (file === 'FP_01576.DNG' || file === 'L1377013.DNG') {
        await catalog(page, { revision: null })
        await page.reload()
        await ready()
        await page.click('#info')
        await page.getByRole('button', { name: 'Create Blood copy' }).click()
        const copy = file.replace('.DNG', ' (Blood).DNG')
        await ready(copy)
        await page.click('[data-preset=Alpine]')
        await ready(copy)
        await page.reload()
        await ready(copy)
        await expect(page.locator('#saturation')).toHaveValue('4')
        const after = await catalog(page)
        expect(after.rows).toHaveLength(2)
        expect(after.rows.find(r => r.id === row.selected).meta.revision).toBe(1)
        expect(after.rows.find(r => r.id === after.selected).meta.revision).toBe(2)
        expect(after.sources[after.selected]).toEqual(row.sources[row.selected])
        await page.locator('#strip').getByRole('button', { name: file, exact: true }).click()
        await ready()
        await expect(page.locator('#saturation')).toHaveValue('-100')
      }
    })
  }
}

if (process.env.RAW_Q2M_FIXTURES) {
  for (const [file, size, aperture, shutter, iso, mean] of [
    ['L1000463.dng', '8368 × 5584', '2.2', 50, 200, 80.01],
    ['L1000546.dng', '5584 × 8368', '1.7', 50, 3200, 114.43],
    ['L1000357.DNG', '8368 × 5584', '5.6', 200, 200, 115.75],
  ]) {
    test(`Leica Q2 Monochrom: required defect correction, lens warp and orientation (${file})`, async ({ page }) => {
      test.setTimeout(90000)
      await page.goto('/')
      await page.evaluate(async () => { await navigator.serviceWorker.ready })
      await page.context().setOffline(true)
      await page.setInputFiles('#files', join(process.env.RAW_Q2M_FIXTURES, file))
      await expect(page.locator('#filename')).toHaveText(file, { timeout: 30000 })
      const check = async expected => {
        await expect(page.locator('#frame')).toHaveAttribute('aria-busy', 'false', { timeout: 30000 })
        await expect(page.locator('#dimensions')).toHaveText(size)
        const level = await page.locator('#preview').evaluate(c => {
          const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
          let sum = 0
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i] !== pixels[i + 1] || pixels[i] !== pixels[i + 2] || pixels[i + 3] !== 255) return -1
            sum += pixels[i]
          }
          return sum / (c.width * c.height)
        })
        expect(Math.abs(level - expected)).toBeLessThan(1.5)
      }
      await check(mean)
      await page.click('#info')
      await expect(page.locator('dialog')).toContainText(`LEICA Q2 MONO · 28 mm · ƒ/${aperture} · 1/${shutter} s · ISO ${iso}`)
      await expect(page.locator('dialog')).toContainText('Blood 2')
      await page.keyboard.press('Escape')
      await page.reload()
      await expect(page.locator('#filename')).toHaveText(file, { timeout: 30000 })
      await check(mean)
      await page.click('#export')
      await expect(page.locator('#output-size')).toHaveText(`${size} px`)
      await page.selectOption('#size', '1200')
      await page.selectOption('#format', 'PNG')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      const png = await readFile(await (await pending).path())
      const wh = size.split(' × ').map(Number)
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(wh.map(n => Math.round(1200 * n / 8368)))
    })
  }
}

for (const scan of ['wide', 'tall']) {
  test(`long DNG scan: ${scan} sensor, rotated bands, edit, reload and full-size export`, async ({ page }) => {
    test.setTimeout(60000)
    const file = dng({ scan, preview: scan === 'tall' })
    const [w, h] = scan === 'tall' ? [21250, 256] : [256, 21250]
    await page.goto('/')
    await page.setInputFiles('#files', file)
    await expect(page.locator('#dimensions')).toHaveText(`${w} × ${h}`)
    await expect(page.locator('#frame')).toBeVisible()
    await decoder(page, 'Blood')
    const colours = () => page.locator('#preview').evaluate(c => {
      const horizontal = c.width > c.height
      return [.25, .75].map(t => [...c.getContext('2d')
        .getImageData(c.width * (horizontal ? t : .5), c.height * (horizontal ? .5 : t), 1, 1).data])
    })
    const [red, blue] = await colours()
    // Metering the measured green (512 above black) places it at 90%
    // linear light, or 243 in sRGB. The other two primaries clip.
    expect(red).toEqual([255, 243, 0, 255])
    expect(blue).toEqual([0, 0, 255, 255])
    await page.click('[data-preset=Mono]')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#saturation')).toHaveValue('-100')
    const [light, dark] = await colours()
    for (const [r, g, b, a] of [light, dark]) expect([r, g, b, a]).toEqual([g, g, g, 255])
    expect(light[0]).toBeGreaterThan(dark[0] + 120)
    await page.click('#export')
    await page.selectOption('#format', 'PNG')
    const pending = page.waitForEvent('download')
    await page.click('#download')
    const png = await readFile(await (await pending).path())
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([w, h])
    await page.setInputFiles('#files', { ...file, name: 'truncated.dng', buffer: file.buffer.subarray(0, -1) })
    await expect(page.locator('#toast')).toContainText('Unsupported or incomplete high-resolution RAW')
    await expect(page.locator('#filename')).toHaveText(file.name)
  })
}

test('DNG transparency survives orientation, grading, reload and PNG export', async ({ page }) => {
  await importRaw(page, dng({ coverage: true, preview: true, profile: true }))
  const alpha = () => page.locator('#preview').evaluate(c => [12, 64, 90].map(x =>
    c.getContext('2d').getImageData(x, 15, 1, 1).data[3]))
  await decoder(page, 'Blood')
  await expect.poll(alpha).toEqual([255, 128, 0])
  await page.click('[data-preset=Mono]')
  await page.reload()
  await expect(page.locator('#saturation')).toHaveValue('-100')
  await expect.poll(alpha).toEqual([255, 128, 0])
  await page.click('#export')
  await page.selectOption('#format', 'PNG')
  const pending = page.waitForEvent('download')
  await page.click('#download')
  const download = await pending
  await page.setInputFiles('#files', { name: download.suggestedFilename(), mimeType: 'image/png',
    buffer: await readFile(await download.path()) })
  await expect(page.locator('#filename')).toHaveText(download.suggestedFilename())
  await expect(page.locator('#frame')).toBeVisible()
  await expect.poll(alpha).toEqual([255, 128, 0])
  const [r, g, b] = await patchPixel(page)
  expect(r).toBe(g)
  expect(g).toBe(b)
  expect(g).toBeGreaterThan(20)
})

test('a QuickTake 100 file opens from the file picker without a camera download', async ({ page }) => {
  const w = 320, h = 240, length = w * h * 3 / 8
  const buffer = Buffer.alloc(738 + length)
  for (const offset of [0, 726]) buffer.write('qktk', offset)
  for (const offset of [14, 734]) buffer.writeUInt32BE(length, offset)
  buffer.writeUInt16BE(w, 18)
  buffer.writeUInt16BE(h, 20)
  buffer.writeUInt16BE(h, 544)
  buffer.writeUInt16BE(w, 546)
  buffer.writeUInt16BE(1, 730)
  buffer.fill(0x88, 738, 738 + w * h / 4)
  buffer.fill(0x99, 738 + w * h / 4)
  await page.goto('/')
  await expect(page.locator('#files')).toHaveAttribute('accept', /\.qtk\b/)
  await page.setInputFiles('#files', { name: 'Camera.QTK', mimeType: 'application/octet-stream', buffer })
  await expect(page.locator('#dimensions')).toHaveText('320 × 240')
  await decoder(page, 'Blood')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Camera.QTK')
  await decoder(page, 'Blood')
})

test('a headerless Casio BAY opens at the camera crop and reopens with Blood', async ({ page }) => {
  const w = 1632, h = 1211
  const buffer = Buffer.alloc(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const value = 18 + (2 * x + 3 * y) % 215
      buffer[y * w + x] = x % 2 === y % 2 ? value >> 1 : value
    }
  }
  await page.goto('/')
  await expect(page.locator('#files')).toHaveAttribute('accept', /\.bay\b/)
  await page.setInputFiles('#files', { name: 'NOCOMP.BAY', mimeType: 'application/octet-stream', buffer })
  await expect(page.locator('#dimensions')).toHaveText('1632 × 1208')
  await page.click('#info')
  await expect(page.locator('dialog')).toContainText('Casio QV-2000UX')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('NOCOMP.BAY')
  await decoder(page, 'Blood')
})

test('Blood imports the sensor mosaic offline, applies WB and orientation and reopens it', { tag: '@smoke' }, async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    }
  })
  await context.setOffline(true)
  await page.setInputFiles('#files', dng())
  await expect(page.locator('#dimensions')).toHaveText('96 × 128')
  await expect(page.locator('#preview')).toHaveAttribute('width', '96')
  await decoder(page, 'Blood')
  const pixels = () => page.locator('#preview').evaluate(canvas => {
    const ctx = canvas.getContext('2d')
    return [[10, 15], [70, 15], [10, 110], [70, 110]].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
  })
  const before = await pixels()
  expect(before).toEqual([[255, 137, 0, 255], [255, 137, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255]])
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '96')
  await decoder(page, 'Blood')
  expect(await pixels()).toEqual(before)
  await page.click('[data-preset=Mono]')
  await expect.poll(async () => (await pixels())[0][2]).toBeGreaterThan(0)
})

for (const bits of [12, 14]) {
  test(`Blood reads the ${bits}-bit sensor SubIFD instead of the embedded preview`, async ({ page }) => {
    await page.goto('/')
    await page.setInputFiles('#files', dng({ bits, preview: true }))
    await expect(page.locator('#preview')).toHaveAttribute('width', '96')
    await decoder(page, 'Blood')
    const rgb = await page.locator('#preview').evaluate(c => [...c.getContext('2d').getImageData(12, 11, 1, 1).data])
    expect(rgb).toEqual([255, 137, 0, 255])
  })
}

for (const [illuminant, light] of [[17, 'standard A'], [2, 'fluorescent'], [24, 'studio tungsten'], [11, 'shade']]) {
  test(`a single ${light} DNG profile is developed by Blood`, async ({ page }) => {
    await importRaw(page, dng({ illuminant }))
    await decoder(page, 'Blood')
  })
}

for (const [third, rgb] of [['xy', [142, 117, 31]], ['spectrum', [143, 127, 0]]]) {
  test(`DNG: three illuminants including a custom ${third} survive reload and PNG export`, async ({ page }) => {
    const fixture = dng({ illuminant: 17, third, preview: true, profile: true })
    await importRaw(page, fixture)
    await decoder(page, 'Blood')
    const before = await catalog(page)
    // Independent Bradford adaptation and linear ProPhoto to sRGB.
    expect(await patchPixel(page)).toEqual([...rgb, 255])
    await page.reload()
    await expect(page.locator('#preview')).toHaveAttribute('width', '96')
    expect(await patchPixel(page)).toEqual([...rgb, 255])
    await page.click('#export')
    await page.selectOption('#format', 'PNG')
    const pending = page.waitForEvent('download')
    await page.click('#download')
    const image = await pending
    try {
      const png = await readFile(await image.path())
      const pixel = await page.evaluate(async bytes => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)]))
        const ctx = new OffscreenCanvas(96, 128).getContext('2d')
        ctx.drawImage(bitmap, 0, 0)
        bitmap.close()
        return [...ctx.getImageData(10, 15, 1, 1).data]
      }, [...png])
      expect(pixel).toEqual([...rgb, 255])
    } finally { await image.delete() }
    if (!bloodOnly) return
    await page.keyboard.press('Escape')
    fixture.buffer.writeUInt32LE(0, third === 'xy' ? 870 : 890)
    await page.setInputFiles('#files', { ...fixture, name: 'Invalid.dng' })
    await expect(page.locator('#toast')).toContainText('Unsupported RAW format')
    expect((await catalog(page)).sources).toEqual(before.sources)
    expect(await patchPixel(page)).toEqual([...rgb, 255])
  })
}

test('separate LinearRaw planes preserve colour, coverage and rotation across edits and reload', async ({ page }) => {
  const file = dng({ preview: true, separate: true, coverage: true })
  await importRaw(page, file)
  const pixels = async () => {
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#frame')).toHaveAttribute('aria-busy', 'false')
    await expect(page.locator('#dimensions')).toHaveText('96 × 128')
    return page.locator('#preview').evaluate(c => {
      const ctx = c.getContext('2d')
      return [[10, 15], [10, 110], [64, 110], [90, 15]].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
    })
  }
  await decoder(page, 'Blood')
  // LinearRaw meters the brightest covered green patch to 90% linear light.
  const green = Math.round(255 * (1.055 * 0.9 ** (1 / 2.4) - 0.055))
  expect(await pixels()).toEqual([[255, green, 0, 255], [0, 0, 255, 255], [0, 0, 255, 128], [0, 0, 0, 0]])
  const saved = await catalog(page)
  await page.click('[data-preset=Mono]')
  await expect.poll(async () => (await pixels())[0][2]).toBeGreaterThan(0)
  const graded = await pixels()
  expect(graded.map(p => p[3])).toEqual([255, 255, 128, 0])
  await page.reload()
  await expect(page.locator('#filename')).toHaveText(file.name)
  expect(await pixels()).toEqual(graded)
  expect((await catalog(page)).sources).toEqual(saved.sources)
})

test('separate LinearRaw with overlapping components cannot import a preview or replace an edit', async ({ page }) => {
  const file = dng({ preview: true, separate: true })
  await importRaw(page, file)
  await page.click('[data-preset=Mono]')
  await expect(page.locator('#saturation')).toHaveValue('-100')
  const before = await catalog(page)
  const { buffer } = file
  buffer.writeUInt32LE(buffer.readUInt32LE(712), 728)
  for (const name of ['overlap.dng', 'overlap.tiff']) {
    await page.setInputFiles('#files', { ...file, name })
    await expect(page.locator('#toast')).toContainText(`${name}: Unsupported or incomplete separate-plane DNG`)
    await expect(page.locator('#filename')).toHaveText(file.name)
    await expect(page.locator('#saturation')).toHaveValue('-100')
    expect((await catalog(page)).sources).toEqual(before.sources)
  }
})

test('DNG non-square pixels use the saved development dimensions across orientation and reload', async ({ page }) => {
  await page.goto('/')
  await page.setInputFiles('#files', dng({ preview: true, scale: [3, 2, 3, 4] }))
  await expect(page.locator('#dimensions')).toHaveText('72 × 192')
  await expect(page.locator('#preview')).toHaveAttribute('width', '72')
  expect(await patchPixel(page)).toEqual([255, 137, 0, 255])
  await catalog(page, { revision: null })
  await page.reload()
  await expect(page.locator('#dimensions')).toHaveText('96 × 128')
  await page.click('#info')
  await page.getByRole('button', { name: 'Create Blood copy' }).click()
  await expect(page.locator('#filename')).toHaveText('Sensor (Blood).dng')
  await expect(page.locator('#dimensions')).toHaveText('72 × 192')
  await page.reload()
  await expect(page.locator('#dimensions')).toHaveText('72 × 192')
  expect(await patchPixel(page)).toEqual([255, 137, 0, 255])
})

test('unsupported DNG profiles use the configured fallback', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#frame')).toBeVisible()
  await page.setInputFiles('#files', dng({ illuminant: 99 }))
  if (bloodOnly) {
    await expect(page.locator('#toast')).toContainText('Unsupported RAW format')
    await expect(page.locator('#filename')).toHaveText('Braies.jpg')
  } else {
    await expect(page.locator('#filename')).toHaveText('Sensor.dng')
    await expect(page.locator('#frame')).toBeVisible()
    await decoder(page, 'LibRaw')
  }
})

test('diagnostic file lengths still permit a recognized camera container to use its configured fallback', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#frame')).toBeVisible()
  const fixture = dng({ illuminant: 99 })
  // A TIFF-based DNG can be the same length as the 644 × 484 STV680 dump.
  fixture.buffer = Buffer.concat([fixture.buffer, Buffer.alloc(311696 - fixture.buffer.length)])
  await page.setInputFiles('#files', fixture)
  if (bloodOnly) {
    await expect(page.locator('#toast')).toContainText('Unsupported RAW format')
    await expect(page.locator('#filename')).toHaveText('Braies.jpg')
  } else {
    await expect(page.locator('#filename')).toHaveText('Sensor.dng')
    await decoder(page, 'LibRaw')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible()
    await decoder(page, 'LibRaw')
  }
})

test('a JPEG named .dng stays a browser image when reopened', async ({ page, request }) => {
  const buffer = await (await request.get('/thumbs/Braies.jpg')).body()
  await page.goto('/')
  await page.setInputFiles('#files', { name: 'Label.DNG', mimeType: 'image/x-adobe-dng', buffer })
  await expect(page.locator('#dimensions')).toHaveText('420 × 280')
  await page.click('[data-preset=Mono]')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Label.DNG')
  await expect(page.locator('#dimensions')).toHaveText('420 × 280')
  await expect(page.locator('#saturation')).toHaveValue('-100')
  await page.click('#info')
  await expect(page.locator('dialog dt:has-text("RAW decoder")')).toHaveCount(0)
})

test('the picker and drag-and-drop support camera TIFFs', async ({ page }) => {
  await page.goto('/')
  const types = (await page.locator('#files').getAttribute('accept')).split(',')
  expect(types).toEqual(expect.arrayContaining(['image/*', '.arw', '.sr2', '.arq', '.cr3', '.crm', '.dng',
    '.tif', '.tiff', '.mdc', '.mef', '.sti', '.cam', '.gpr', '.ari', '.lri', '.ori', '.raw', '.fff',
    '.nefx', '.nev', '.nrw', '.cine', '.r3d', '.mlv', '.dcs', '.dcr', '.eip', '.arx', '.mxf']))
  const { buffer } = dng()
  await expect(page.locator('#frame')).toBeVisible()
  await page.evaluate(bytes => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([new Uint8Array(bytes)], 'Sensor.TIFF', { type: 'image/tiff' }))
    window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
  }, [...buffer])
  await expect(page.locator('#dimensions')).toHaveText('96 × 128')
  await decoder(page, 'Blood')
  await page.reload()
  await expect(page.locator('#dimensions')).toHaveText('96 × 128')
  await decoder(page, 'Blood')
})

test('an older RAW edit keeps its original decoder on reload', { tag: '@smoke' }, async ({ page }) => {
  await importRaw(page)
  await catalog(page, { decoder: null, revision: null })
  await page.reload()
  if (bloodOnly) {
    await expect(page.locator('#toast')).toContainText('saved edit requires the LibRaw compatibility build')
    await expect(page.locator('#export')).toBeDisabled()
  } else {
    await expect(page.locator('#frame')).toBeVisible()
    await decoder(page, 'LibRaw')
  }
})

test('a saved Blood grade keeps its original DNG rendering until explicitly copied', { tag: '@smoke' }, async ({ page }) => {
  await importRaw(page, dng({ profile: true, preview: true }))
  const latest = await patchPixel(page)
  expect(latest[0]).toBeLessThan(230)
  expect((await catalog(page)).rows[0].meta).toMatchObject({ decoder: 'Blood', revision: 2 })
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '96')
  expect(await patchPixel(page)).toEqual(latest)
  const { selected } = await catalog(page, { revision: null })
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '96')
  expect(await patchPixel(page)).toEqual([255, 137, 0, 255])
  await page.click('#info')
  await expect(page.locator('dialog')).toContainText('Blood 1')
  await page.getByRole('button', { name: 'Create Blood copy' }).click()
  await expect(page.locator('#filename')).toHaveText('Sensor (Blood).dng')
  await expect(page.locator('#frame')).toBeVisible()
  expect(await patchPixel(page)).toEqual(latest)
  const saved = await catalog(page)
  expect(saved.rows.find(p => p.id === selected).meta.revision).toBe(1)
  expect(saved.rows.find(p => p.id === saved.selected).meta.revision).toBe(2)
  await page.click('#info')
  await expect(page.locator('dialog')).toContainText('Blood 2')
  await expect(page.locator('dialog')).not.toContainText('Create Blood copy')
  await page.click('#delete')
  await page.click('#remove')
  await page.reload()
  await expect(page.locator('#filename')).toHaveText('Sensor.dng')
  await expect(page.locator('#preview')).toHaveAttribute('width', '96')
  expect(await patchPixel(page)).toEqual([255, 137, 0, 255])
  expect(Object.keys((await catalog(page)).sources)).toEqual([selected])
})

// Physical starts measured in the camera originals, independent of Blood's
// range planner. Each case covers metering and non-photographic data.
for (const [dir, file, label, dimensions, meter, rows] of [
  [process.env.RAW_FIXTURES, '1972.iiq', 'Leaf Credo', '7320 × 5484', 60076, [5464, 33581748, 33923088]],
  [process.env.RAW_PHASE_FIXTURES, '2021.tif', 'IQ140 camera TIFF', '7320 × 5484', 41888, [512, 21791592, 22032900]],
  [process.env.RAW_PHASE_FIXTURES, '3559.iiq', 'iXM-100 split index', '11664 × 8750', 807520, [512, 63487208, 110545020]],
  [process.env.RAW_PHASE_FIXTURES, '3695.iiq', 'IQ3 paired rows', '11608 × 8708', 1706324,
    [162500, 1677712, 1751052, 132004780, 132350828]],
]) {
  if (!dir) continue
  test(`${label} rejects damage in the readout, the centre and masked lines`, async ({ page }) => {
    test.setTimeout(180000)
    await page.goto('/')
    await expect(page.locator('#frame')).toBeVisible()
    const input = await page.evaluateHandle(() => Object.assign(document.createElement('input'), { type: 'file' }))
    await input.setInputFiles(join(dir, file))
    for (const pos of [meter, ...rows]) {
      await input.evaluate((el, pos) => {
        const file = el.files[0]
        const parts = [file.slice(0, pos), new Uint8Array(4).fill(255), file.slice(pos + 4)]
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File(parts, `damaged-${pos}-${file.name}`))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
      }, pos)
      const error = pos === meter ? 'Damaged Phase One IIQ metering rows' : 'Could not develop this high-resolution RAW'
      await expect(page.locator('#toast')).toContainText(`damaged-${pos}-${file}: ${error}`, { timeout: 45000 })
      expect((await catalog(page)).rows).toEqual([])
    }
    await input.dispose()
    await page.setInputFiles('#files', join(dir, file))
    await expect(page.locator('#dimensions')).toHaveText(dimensions, { timeout: 45000 })
    await expect(page.locator('#frame')).toBeVisible()
    await decoder(page, 'Blood')
  })
}

if (process.env.RAW_ACHROMATIC_FIXTURE) {
  test('offline IQ4 Achromatic preserves native detail and the saved revision when creating a Blood copy', async ({ page, context }) => {
    test.setTimeout(210000)
    const wait = { timeout: 80000 }
    await page.goto('/')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) {
        await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
      }
    })
    await context.setOffline(true)
    await page.setInputFiles('#files', process.env.RAW_ACHROMATIC_FIXTURE)
    const preview = async () => {
      await expect(page.locator('#dimensions')).toHaveText('14204 × 10652', wait)
      await expect(page.locator('#frame')).toBeVisible(wait)
      return page.locator('#preview').evaluate(c => {
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let chromatic = 0, dark = 255, light = 0
        for (let i = 0; i < data.length; i += 4) {
          dark = Math.min(dark, data[i])
          light = Math.max(light, data[i])
          if (data[i] !== data[i+1] || data[i] !== data[i+2]) chromatic++
        }
        return { chromatic, range: light - dark }
      })
    }
    const current = await preview()
    expect(current.range).toBeGreaterThan(130)
    expect(current.chromatic).toBe(0)
    await page.click('#info')
    await expect(page.locator('dialog')).toContainText('IQ4 150MP Achromatic · 90 mm · ƒ/18 · 1/25 s · ISO 200')
    await expect(page.locator('dialog')).toContainText('Blood 2')
    await page.keyboard.press('Escape')
    // Corrupt the first compressed word of a masked row, then of the
    // first metering row. File slices keep the original and its index
    // intact without writing a second 172 MiB fixture to disk.
    const input = await page.evaluateHandle(() => {
      const el = document.createElement('input')
      el.type = 'file'
      return el
    })
    await input.setInputFiles(process.env.RAW_ACHROMATIC_FIXTURE)
    for (const [pos, message] of [[512, 'Could not develop this high-resolution RAW'],
      [1042656, 'Damaged Phase One IIQ metering rows']]) {
      await input.evaluate((el, pos) => {
        const file = el.files[0]
        const pieces = [file.slice(0, pos), new Uint8Array(4).fill(255), file.slice(pos + 4)]
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File(pieces, 'damaged.IIQ'))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer }))
      }, pos)
      await expect(page.locator('#toast')).toContainText(message, wait)
      await expect(page.locator('#filename')).toContainText('13986.IIQ')
      expect((await catalog(page)).rows).toHaveLength(1)
    }
    await input.dispose()
    const before = await catalog(page, { revision: null })
    await page.reload()
    expect((await preview()).chromatic).toBeGreaterThan(10000)
    await page.click('#info')
    await expect(page.locator('dialog')).toContainText('Blood 1')
    await page.getByRole('button', { name: 'Create Blood copy' }).click()
    await expect(page.locator('#filename')).toContainText('(Blood)', wait)
    await expect.poll(async () => (await preview()).chromatic, wait).toBe(0)
    const after = await catalog(page)
    expect(after.rows.find(row => row.id === before.selected).meta.revision).toBe(1)
    expect(after.rows.find(row => row.id === after.selected).meta.revision).toBe(2)
    expect(after.sources[after.selected]).toEqual(before.sources[before.selected])
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText('14204 × 10652 px')
    const pending = page.waitForEvent('download', wait)
    await page.click('#download')
    const download = await pending
    const jpg = await readFile(await download.path())
    const sof = jpg.indexOf(Buffer.from([0xff, 0xc0]))
    expect(sof).toBeGreaterThan(0)
    expect([jpg.readUInt16BE(sof + 7), jpg.readUInt16BE(sof + 5)]).toEqual([14204, 10652])
    await download.delete()
  })
}

if (process.env.RAW_LYTRO_FIXTURES) {
  test('offline Lytro XRAW copies keep both exposures and independent development histories', async ({ page, context }) => {
    test.setTimeout(120000)
    await page.goto('/')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) {
        await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
      }
    })
    await context.setOffline(true)
    await page.setInputFiles('#files', join(process.env.RAW_LYTRO_FIXTURES, 'img00312.lfx'))
    await expect(page.locator('#dimensions')).toHaveText('616 × 428', { timeout: 30000 })
    await expect(page.locator('#frame')).toBeVisible()
    await page.click('[data-preset=Mono]')
    await catalog(page, { revision: null })
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible({ timeout: 30000 })
    await page.click('#info')
    await expect(page.locator('dialog')).toContainText('Blood 1')
    await expect(page.locator('dialog')).toContainText('Lytro ILLUM')
    const before = await catalog(page)
    const original = before.rows[0]
    await page.getByRole('button', { name: 'Create Blood copy' }).click()
    await expect(page.locator('#filename')).toHaveText('img00312 (Blood).lfx', { timeout: 30000 })
    await expect(page.locator('#frame')).toBeVisible()
    await expect(page.locator('#saturation')).toHaveValue('-100')
    const after = await catalog(page)
    expect(after.rows).toHaveLength(2)
    expect(after.selected).not.toBe(original.id)
    expect(after.rows.find(p => p.id === after.selected)).toMatchObject({
      history: original.history, meta: { decoder: 'Blood', revision: 2 },
    })
    expect(after.sources).toEqual({ ...before.sources, [after.selected]: before.sources[original.id] })
    await page.click('#undo')
    await page.click('#rotate')
    await expect(page.locator('#dimensions')).toHaveText('428 × 616')
    expect((await catalog(page)).rows.find(p => p.id === original.id)).toEqual(original)
    await page.click('#library')
    await page.locator('article').filter({ hasText: 'img00312.lfx' }).getByRole('button', { name: 'Remove photo' }).click()
    await page.click('#remove')
    await expect(page.locator('#total')).toHaveText('13 photos')
    await page.reload()
    await expect(page.locator('#frame')).toBeVisible({ timeout: 30000 })
    await expect(page.locator('#dimensions')).toHaveText('428 × 616')
    await expect(page.locator('#saturation')).toHaveValue('0')
    expect((await catalog(page)).sources).toEqual({ [after.selected]: before.sources[original.id] })
    await page.click('#export')
    await expect(page.locator('#output-size')).toHaveText('428 × 616 px')
    const pending = page.waitForEvent('download')
    await page.click('#download')
    expect((await pending).suggestedFilename()).toBe('img00312 (Blood)-edit.jpg')
  })
}

// Average RGB values measured on the ungraded developments. The COOLPIX
// JPEG crop changes size between revisions; P7000 also rotates the photo.
const balanceCases = [
  [process.env.RAW_FIXTURES, '937.raf', 'X-E2', '4896 × 3264', '4896 × 3264',
    [128.31, 121.23, 116.24], [138.80, 121.36, 105.78]],
  [process.env.RAW_NRW_FIXTURES, 'nikon_coolpix_p6000_01.nrw', 'COOLPIX P6000 · 15 mm · ƒ/4.4 · 1/55 s · ISO 67',
    '4240 × 3174', '4224 × 3168', [122.31, 72.07, 120.78], [134.30, 121.63, 103.34]],
  [process.env.RAW_NRW_FIXTURES, 'nikon_coolpix_p6000_08.nrw', 'COOLPIX P6000 · 6 mm · ƒ/5.7 · 1/2000 s · ISO 400',
    '4240 × 3174', '4224 × 3168', [131.45, 85.79, 129.82], [126.86, 130.9, 135.28]],
  [process.env.RAW_NRW_FIXTURES, 'YDSCN0033.NRW', 'COOLPIX P6000 · 6 mm · ƒ/2.7 · 1/64 s · ISO 259',
    '4240 × 3174', '4224 × 3168', [120.48, 115.32, 111.34], [120.57, 115.3, 111.4]],
  [process.env.RAW_NRW_FIXTURES, 'YDSCN0037.NRW', 'COOLPIX P6000 · 9 mm · ƒ/4.4 · 1/123 s · ISO 64',
    '4240 × 3174', '4224 × 3168', [137.6, 137.32, 119.76], [137.45, 137.14, 119.72]],
  [process.env.RAW_NRW_FIXTURES, 'nikon_coolpix_p7000_03.nrw', 'COOLPIX P7000 · 6 mm · ƒ/3.2 · 1/31 s · ISO 201',
    '2742 × 3664', '2736 × 3648', [48.58, 75.68, 38.83], [94.65, 99.17, 100.38]],
  [process.env.RAW_NRW_FIXTURES, 'nikon_coolpix_p7100_01.nrw', 'COOLPIX P7100 · 13 mm · ƒ/3.5 · 1/125 s · ISO 100',
    '3664 × 2744', '3648 × 2736', [90.84, 101.68, 75.21], [138.88, 126.54, 116.58]],
]
for (const [folder, file, camera, legacy, latest, oldRgb, newRgb] of balanceCases) {
  if (!folder) continue
  const label = file.endsWith('.raf') ? 'Fujifilm X-E2' : camera.split(' · ')[0]
  const wb = file.startsWith('YDSCN') ? 'Nikon Transfer WB' : 'automatic WB'
  test(`${label} preserves ${wb} on old edits and as-shot WB on Blood copies and exports (${file})`, async ({ page }) => {
    test.setTimeout(120000)
    // The X-E2 records G/R/B = 302/557/485 for automatic white balance
    // and 302/613/428 for the selected preset. Check independently measured
    // channel averages with room for resizing and JPEG rounding.
    const check = async (name, revision) => {
      await expect(page.locator('#filename')).toHaveText(name, { timeout: 30000 })
      await expect(page.locator('#frame')).toBeVisible({ timeout: 30000 })
      const dimensions = revision === 1 ? legacy : latest
      await expect(page.locator('#dimensions')).toHaveText(dimensions)
      await page.click('#info')
      await expect(page.locator('dialog')).toContainText(camera)
      await expect(page.locator('dialog')).toContainText(`Blood ${revision}`)
      await page.keyboard.press('Escape')
      await page.click('#export')
      await page.selectOption('#size', '1200')
      const pending = page.waitForEvent('download')
      await page.click('#download')
      const download = await pending
      expect(download.suggestedFilename()).toBe(name.replace(/\.[^.]+$/, '-edit.jpg'))
      const jpeg = (await readFile(await download.path())).toString('base64')
      const means = await page.locator('#preview').evaluate(async (preview, data) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), s => s.charCodeAt(0))]))
        const rgb = image => {
          const { width, height } = image
          const ctx = new OffscreenCanvas(width, height).getContext('2d')
          ctx.drawImage(image, 0, 0)
          const pixels = ctx.getImageData(0, 0, width, height).data
          const sum = [0, 0, 0]
          for (let i = 0; i < pixels.length; i += 4) {
            for (let c = 0; c < 3; c++) sum[c] += pixels[i + c]
          }
          return sum.map(n => n / (width * height))
        }
        try { return { width: bitmap.width, height: bitmap.height, rgb: [rgb(preview), rgb(bitmap)] } }
        finally { bitmap.close() }
      }, jpeg)
      const wh = dimensions.split(' × ').map(Number)
      expect([means.width, means.height]).toEqual(wh.map(n => Math.round(1200 * n / Math.max(...wh))))
      const target = revision === 1 ? oldRgb : newRgb
      for (const rgb of means.rgb) {
        for (let c = 0; c < 3; c++) expect(Math.abs(rgb[c] - target[c])).toBeLessThan(2)
      }
    }
    await page.goto('/')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) {
        await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
      }
    })
    await page.context().setOffline(true)
    const copy = file.replace(/(\.[^.]+)$/, ' (Blood)$1')
    await page.setInputFiles('#files', join(folder, file))
    await check(file, 2)
    const { selected } = await catalog(page, { revision: null })
    await page.reload()
    await check(file, 1)
    await page.click('#info')
    await page.getByRole('button', { name: 'Create Blood copy' }).click()
    await expect(page.locator('#filename')).toHaveText(copy, { timeout: 30000 })
    await page.reload()
    await check(copy, 2)
    const after = await catalog(page)
    expect(after.rows.find(row => row.id === selected).meta.revision).toBe(1)
    expect(after.rows.find(row => row.id === after.selected).meta.revision).toBe(2)
    expect(after.sources[after.selected]).toEqual(after.sources[selected])
    await page.locator('#strip').getByRole('button', { name: file, exact: true }).click()
    await check(file, 1)
  })
}

test('future Blood revisions cannot accidentally open with a different rendering', async ({ page }) => {
  await importRaw(page)
  const saved = await catalog(page, { revision: 42 })
  await page.reload()
  await expect(page.locator('#toast')).toContainText('Unknown Blood RAW development version')
  await expect(page.locator('#export')).toBeDisabled()
  await expect(page.locator('#frame')).toBeHidden()
  await expect(page.locator('#copy-raw')).toBeHidden()
  expect(await catalog(page)).toEqual(saved)
})

test('bad frame numbers never reopen the first frame or change the saved edit', async ({ page }) => {
  await importRaw(page)
  await page.click('[data-preset=Mono]')
  for (const [change, message] of [
    [{ frame: 1 }, 'RAW frame unavailable'],
    [{ frame: 2 ** 32 }, 'Invalid RAW frame number'],
    [{ frames: 2, frame: 0 }, 'Saved RAW sequence does not match'],
    [{ frames: 2, frame: 0.5 }, 'Invalid saved RAW frame'],
    [{ frames: 2, frame: null }, 'Invalid saved RAW frame'],
    [{ frames: 2, frame: 2 }, 'Invalid saved RAW frame'],
  ]) {
    const saved = await catalog(page, change)
    await page.reload()
    await expect(page.locator('#toast')).toContainText(message)
    await expect(page.locator('#frame')).toBeHidden()
    await expect(page.locator('#export')).toBeDisabled()
    expect(await catalog(page)).toEqual(saved)
  }
})

test('only a validated range reader can exceed the ordinary RAW limit', async ({ page }, testInfo) => {
  await importRaw(page)
  const saved = await catalog(page)
  for (const [name, size, message] of [
    ['Large.dng', 512 * 1024 ** 2 + 1, '512 MiB limit'],
    ['Invalid.cr3', 1200000000, '512 MiB limit'],
    ['Invalid.crm', 1800000000, '512 MiB limit'],
    ['Invalid.cine', 2 ** 32 + 24, '512 MiB limit'],
    ['Invalid.R3D', 1000000000, '512 MiB limit'],
    ['Invalid.NEFX', 956575632, 'Unsupported Nikon NEFX layout'],
    ['Invalid.MLV', 1400000000, 'Unsupported or incomplete Magic Lantern clip'],
    ['Invalid wide.crm', 2 ** 32, '512 MiB limit'],
    ['Invalid wide.cr3', 2 ** 32 + 64, '512 MiB limit'],
    ['Too large.dng', 2 ** 32, 'smaller than 4 GiB'],
  ]) {
    // Sparse files exercise the actual File.slice path without keeping
    // gigabytes of data in memory or checking large fixtures into source.
    const path = testInfo.outputPath(name)
    const file = await open(path, 'w')
    try {
      await file.write(name.endsWith('dng') ? dng().buffer : Buffer.from('00000018667479706372782000000001', 'hex'))
      await file.truncate(size)
    } finally { await file.close() }
    await page.setInputFiles('#files', path)
    await expect(page.locator('#toast')).toContainText(`${name}: `)
    await expect(page.locator('#toast')).toContainText(message)
    expect(await catalog(page)).toEqual(saved)
  }
})

async function legacyCopyAction(page) {
  if (bloodOnly) {
    await expect(page.locator('#legacy-raw')).toBeVisible()
    await expect(page.locator('#export')).toBeDisabled()
  } else {
    await expect(page.locator('#frame')).toBeVisible()
    await page.click('#info')
    await expect(page.locator('dialog')).toContainText('LibRaw')
  }
  return page.getByRole('button', { name: 'Create Blood copy' })
}

test('a Blood copy preserves the LibRaw history, redo steps, snapshots, ratings and original file', { tag: '@smoke' }, async ({ page }) => {
  await importRaw(page)
  await page.click('[data-preset=Mono]')
  await page.click('#snapshot')
  await page.fill('#name', 'First print')
  await page.click('dialog .primary')
  await page.click('#rotate')
  await page.click('#undo')
  await page.keyboard.press('4')
  await page.keyboard.press('p')
  await expect.poll(async () => (await patchPixel(page))[2]).toBeGreaterThan(0)
  await catalog(page, { decoder: 'LibRaw', revision: null })
  await page.reload()
  const action = await legacyCopyAction(page)
  const before = await catalog(page)
  const source = before.rows[0]
  expect(source).toMatchObject({ rating: 4, flag: 1, cursor: 1, snapshots: [{ name: 'First print' }] })
  expect(source.history).toHaveLength(3)
  await action.click()
  await expect(page.locator('#filename')).toHaveText('Sensor (Blood).dng')
  await expect(page.locator('#frame')).toBeVisible()
  await expect(page.locator('#saturation')).toHaveValue('-100')
  await decoder(page, 'Blood')
  const after = await catalog(page)
  expect(after.rows).toHaveLength(2)
  expect(after.rows.find(row => row.id === source.id)).toEqual(source)
  const copy = after.rows.find(row => row.id === after.selected)
  expect(copy.id).not.toBe(source.id)
  expect(copy.meta).toMatchObject({ decoder: 'Blood', revision: 2 })
  for (const key of ['history', 'cursor', 'snapshots', 'rating', 'flag']) expect(copy[key]).toEqual(source[key])
  expect(after.sources).toEqual({ ...before.sources, [copy.id]: before.sources[source.id] })
  await page.click('#redo')
  await expect(page.locator('#dimensions')).toHaveText('128 × 96')
  await page.keyboard.press('x')
  expect((await catalog(page)).rows.find(row => row.id === source.id)).toEqual(source)
  await page.click('#library')
  await page.locator('article').filter({ hasText: 'Sensor.dng' }).getByRole('button', { name: 'Remove photo' }).click()
  await page.click('#remove')
  await expect(page.locator('#total')).toHaveText('13 photos')
  await page.reload()
  await expect(page.locator('#dimensions')).toHaveText('128 × 96')
  await expect(page.locator('#saturation')).toHaveValue('-100')
  expect((await catalog(page)).sources).toEqual({ [copy.id]: before.sources[source.id] })
})

test('a failed Blood copy never falls back to LibRaw or leaves a partial entry', async ({ page }) => {
  await importRaw(page)
  await catalog(page, { decoder: 'LibRaw', revision: null })
  await page.reload()
  const action = await legacyCopyAction(page)
  const before = await catalog(page)
  // A synchronous failure on the second put must roll back the first.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (row, ...args) {
      if (this.name === 'photos' && row.name === 'Sensor (Blood).dng') {
        throw new DOMException('Full', 'QuotaExceededError')
      }
      return put.call(this, row, ...args)
    }
  })
  await action.click()
  await expect(page.locator('#toast')).toContainText('Insufficient local storage')
  expect(await catalog(page)).toEqual(before)
  await expect(page.locator('#import')).toBeEnabled()
  await page.reload()
  await (await legacyCopyAction(page)).click()
  await expect(page.locator('#filename')).toHaveText('Sensor (Blood).dng')
  await expect(page.locator('#frame')).toBeVisible()
  expect((await catalog(page)).rows).toHaveLength(2)
})

test('the offline cache matches the chosen RAW build', { tag: '@smoke' }, async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text()
  if (bloodOnly) {
    expect(sw).not.toMatch(/\/assets\/(?:libraw|worker)-/)
    expect(sw.match(/[^"]+\.wasm/g)).toEqual(['/grading.wasm'])
  } else {
    expect(sw).toMatch(/\/assets\/libraw-[^"]+\.wasm/)
    expect(sw).toMatch(/\/assets\/worker-[^"]+\.js/)
  }
})
