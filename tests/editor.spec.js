import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const errors = new WeakMap()
test.beforeEach(async ({ page }, testInfo) => {
  errors.set(page, [])
  page.on('pageerror', error => errors.get(page).push(error.message))
  if (testInfo.title.includes('slow engine')) {
    await page.route('**/grading.wasm', async route => {
      await page.waitForSelector('#filename:not(:empty)')
      await route.continue()
    })
  }
  await page.goto('/')
  await expect(page.locator('#preview')).toHaveAttribute('width', '1920')
})
test.afterEach(({ page }) => { expect(errors.get(page)).toEqual([]) })

test('BloodLight identity, app icons and accent preferences', async ({ page, request }) => {
  await expect(page).toHaveTitle('BloodLight · Develop')
  await page.getByRole('button', { name: 'About BloodLight' }).click()
  await expect(page.locator('dialog')).toContainText('Blood Down Under')
  await page.keyboard.press('Escape')
  const manifest = await (await request.get('/site.webmanifest')).json()
  expect(manifest.name).toBe('BloodLight')
  for (const icon of manifest.icons) {
    const resource = await request.get(icon.src)
    expect(resource.ok()).toBeTruthy()
    expect(resource.headers()['content-type']).toContain(icon.type)
  }
  await page.click('#settings')
  await expect(page.locator('#accent')).toHaveValue('#ff4258')
  await page.locator('#accent').fill('#0461e4')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '1920')
  await page.click('#settings')
  await expect(page.locator('#accent')).toHaveValue('#0461e4')
  await page.click('#default-accent')
  await expect(page.locator('#accent')).toHaveValue('#ff4258')
  await page.keyboard.press('Escape')
  await page.click('#library')
  await expect(page).toHaveTitle('BloodLight · Library')
})

async function goOffline(page, context) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    }
  })
  await context.setOffline(true)
}

test('offline notices identify the components in the installed build', { tag: '@smoke' }, async ({ page, context }) => {
  await goOffline(page, context)
  await page.getByRole('button', { name: 'About BloodLight' }).click()
  await expect(page.locator('dialog')).toContainText('© 2026 Upcastr')
  await expect(page.getByRole('link', { name: 'Source code' })).toHaveAttribute('href', 'https://github.com/blooddownunder/bloodlight')
  async function openNotice(name, url) {
    const link = page.getByRole('link', { name })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', url)
    const opened = context.waitForEvent('page')
    await link.click()
    const tab = await opened
    try {
      await tab.waitForLoadState('domcontentloaded')
      expect(await tab.evaluate(() => document.contentType)).toBe('text/plain')
      return (await tab.locator('body').textContent()).trim()
    } finally {
      await tab.close()
    }
  }
  const licence = await openNotice('MIT licence', '/LICENSE.txt')
  expect(licence).toBe((await readFile('LICENSE', 'utf8')).trim())
  expect(licence).toContain('MIT License\n\nCopyright (c) 2026 Upcastr')
  expect(licence).toContain('Permission is hereby granted, free of charge')
  const assets = await openNotice('Asset terms', '/ASSETS.txt')
  expect(assets).toBe((await readFile('ASSETS.txt', 'utf8')).trim())
  expect(assets).toContain('mark.svg')
  expect(assets).toContain('Practice images')
  const notices = await openNotice('Third-party notices', '/THIRD-PARTY-NOTICES.txt')
  for (const name of ['https://github.com/blooddownunder/bloodraw', 'Copyright (c) 2026 Upcastr',
    'TicoRAW', 'ProRes RAW', 'Anomaly', 'musl', 'Sun Microsystems', 'exifr', 'Mike Kovařík', 'Lucide', 'Cole Bemis',
    'Copyright 2016 The Inter Project Authors', 'Copyright 2020 The Inter Project Authors',
    'The Anton Project Authors', 'OpenMono',
    'Vite contributors', 'rolldown', 'github.com/rollup/rollup', 'Evan Wallace',
    'This product includes DNG technology under license by Adobe.']) expect(notices).toContain(name)
  for (const name of ['LibRaw', 'Little CMS', 'Independent JPEG Group', 'CDDL']) {
    expect(notices.includes(name)).toBe(process.env.BLOODLIGHT_COMPAT === '1')
  }
})

test('all twelve sample JPEGs and their thumbnails are available offline', async ({ page, context }) => {
  await goOffline(page, context)
  await page.click('#info')
  await expect(page.locator('dialog')).toContainText('AI-generated sample')
  await page.keyboard.press('Escape')
  await page.click('#library')
  const names = await page.locator('article strong').allTextContents()
  expect(names).toHaveLength(12)
  expect(new Set(names).size).toBe(12)
  const sizes = await page.evaluate(async names => {
    const sizes = []
    for (const name of names) {
      for (const folder of ['samples', 'thumbs']) {
        const response = await fetch(`/${folder}/${name}`)
        const image = await createImageBitmap(await response.blob())
        sizes.push([image.width, image.height])
        image.close()
      }
    }
    return sizes
  }, names)
  expect(sizes).toEqual(names.flatMap(() => [[3840, 2560], [420, 280]]))
})

async function setValue(page, selector, value, commit = true) {
  await page.locator(selector).evaluate((input, args) => {
    input.value = args.value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    if (args.commit) input.dispatchEvent(new Event('change', { bubbles: true }))
  }, { value, commit })
}

function sample(page, selector = '#preview') {
  return page.locator(selector).evaluate(canvas => {
    const pixel = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1)
    return [...pixel.data]
  })
}

async function download(page) {
  const download = page.waitForEvent('download')
  await page.click('#download')
  const file = await download
  const bytes = await readFile(await file.path())
  return { bytes, name: file.suggestedFilename() }
}

test('export works without the optional canvas context-loss API', async ({ page }) => {
  // Reproduce WebKit's 2D canvas API inside the actual image worker.
  const [renderer] = page.workers()
  await renderer.evaluate(() => {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')
    Object.defineProperty(Object.getPrototypeOf(ctx), 'isContextLost', { value: undefined })
  })
  await page.click('#export')
  const { name, bytes } = await download(page)
  expect(name).toBe('Braies-edit.jpg')
  expect(bytes.readUInt16BE(0)).toBe(0xffd8)
})

test('a trapped Blood grader is replaced before the next edit', { tag: '@smoke' }, async ({ page }) => {
  const original = await sample(page)
  const [renderer] = page.workers()
  await renderer.evaluate(() => {
    // Simulate a trap on the grading controls. Every subsequent use of
    // the retired instance's memory must fail too.
    const set = Float32Array.prototype.set
    let retired
    Float32Array.prototype.set = function (...args) {
      if (this.length === 21) {
        retired ??= this.buffer
        if (this.buffer === retired) throw new WebAssembly.RuntimeError('Grader trapped')
      }
      return set.apply(this, args)
    }
  })
  await page.click('#clip')
  await expect(page.locator('#toast')).toContainText('Grader trapped')
  await setValue(page, '#exposure', -2)
  await expect.poll(() => sample(page)).not.toEqual(original)
  await expect(page.locator('#filename')).toHaveText('Braies.jpg')
})

test('slow engine startup, nondestructive edits and offline reload', async ({ page, context }) => {
  const original = await sample(page)
  await setValue(page, '#exposure', -2)
  await expect.poll(() => sample(page)).not.toEqual(original)
  await page.click('#compare')
  await expect(page.locator('#original')).toHaveAttribute('width', '1920')
  const before = await sample(page, '#original')
  await page.click('#undo')
  await expect.poll(() => sample(page)).toEqual(original)
  await page.click('#redo')
  await expect.poll(() => sample(page)).not.toEqual(original)
  await expect.poll(() => sample(page, '#original')).toEqual(before)
  await page.keyboard.press('5')
  await page.keyboard.press('p')
  await goOffline(page, context)
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '1920')
  await expect(page.locator('#exposure')).toHaveValue('-2')
  await expect(page.locator('#rating .active')).toHaveCount(5)
  await expect(page.locator('#flag')).toHaveAttribute('aria-pressed', 'true')
  await page.click('#next')
  await expect(page.locator('#filename')).toHaveText('Lakeside.jpg')
  await expect(page.locator('#exposure')).toHaveValue('0')
  await expect(page.locator('#frame')).toBeVisible()
})

test('import, rate, filter, rotate, crop and export actual PNG pixels', { tag: '@smoke' }, async ({ page }) => {
  const buffer = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 200
    c.height = 100
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, 200, 100)
    return c.toDataURL().split(',')[1]
  })
  await page.setInputFiles('#files', { name: 'Gray test.png', mimeType: 'image/png', buffer: Buffer.from(buffer, 'base64') })
  await expect(page.locator('#preview')).toHaveAttribute('width', '200')
  expect(await sample(page)).toEqual([128, 128, 128, 255])
  await page.keyboard.press('4')
  await page.click('#library')
  await page.selectOption('#filter', '4')
  await page.fill('#search', 'gray')
  await expect(page.locator('article')).toHaveCount(1)
  await page.click('article > button')
  await setValue(page, '#exposure', 1)
  await expect.poll(() => sample(page)).toEqual([176, 176, 176, 255])
  await page.click('#rotate')
  await expect(page.locator('#dimensions')).toHaveText('100 × 200')
  await page.click('#crop')
  await page.selectOption('#aspect', '1')
  await page.click('#apply-crop')
  await expect(page.locator('#dimensions')).toHaveText('100 × 100')
  await page.click('#export')
  await page.selectOption('#format', 'PNG')
  const file = await download(page)
  expect(file.name).toBe('Gray test-edit.png')
  expect(file.bytes.readUInt32BE(16)).toBe(100)
  expect(file.bytes.readUInt32BE(20)).toBe(100)
  await page.setInputFiles('#files', { name: file.name, mimeType: 'image/png', buffer: file.bytes })
  await expect(page.locator('#filename')).toHaveText(file.name)
  await expect(page.locator('#frame')).toBeVisible()
  expect(await sample(page)).toEqual([176, 176, 176, 255])
  await page.click('#info')
  await page.click('#delete')
  await page.click('#remove')
  await expect(page.locator('#filename')).toHaveText('Gray test.png')
})

test('bypass, snapshots, presets, curve, scopes, and resize', async ({ page }) => {
  const start = await sample(page)
  await page.click('[data-tab=nodes]')
  await page.getByText('Add node', { exact: true }).click()
  await page.click('[data-preset=Mono]')
  await expect.poll(() => sample(page)).not.toEqual(start)
  const gray = await sample(page)
  expect(gray[0]).toBe(gray[2])
  await page.locator('#nodes [title="Bypass node"]').last().click()
  await expect.poll(() => sample(page)).toEqual(start)
  await page.click('#snapshot')
  await page.fill('#name', 'First grade')
  await page.click('dialog .primary')
  await page.click('#reset')
  await expect(page.locator('.node')).toHaveCount(1)
  await page.click('#snapshots button:first-child')
  await expect(page.locator('.node')).toHaveCount(2)
  await page.click('#nodes [title="Enable node"]')
  await page.click('[data-panel=Curve]')
  await setValue(page, '#point2', 25)
  await page.click('[data-tab=scopes]')
  await expect(page.locator('#scopes canvas')).toHaveCount(3)
  await page.click('#export')
  await page.selectOption('#size', 'custom')
  await page.fill('#long-edge', '600')
  await expect(page.locator('#output-size')).toHaveText('600 × 400 px')
  const file = await download(page)
  expect(file.bytes.readUInt16BE(0)).toBe(0xffd8)
  const dimensions = await page.evaluate(async bytes => {
    const result = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
    return [result.width, result.height]
  }, [...file.bytes])
  expect(dimensions).toEqual([600, 400])
})

test('invalid image leaves the current photo usable', async ({ page }) => {
  await page.setInputFiles('#files', { name: 'broken.jpeg', mimeType: 'image/jpeg', buffer: Buffer.from('invalid') })
  await expect(page.locator('#toast')).toContainText('failed')
  await expect(page.locator('#filename')).toHaveText('Braies.jpg')
  await page.click('#auto')
  await expect(page.locator('#history button').first()).toHaveText('Auto light')
  await page.click('#auto-wb')
  await expect(page.locator('#history button').first()).toHaveText('Auto white balance')
})

test('a local grade affects only the masked side, including after rotation', async ({ page }) => {
  const colors = () => page.locator('#preview').evaluate(c => {
    const ctx = c.getContext('2d')
    const read = (x, y) => [...ctx.getImageData(x * c.width, y * c.height, 1, 1).data]
    return [read(.5, .15), read(.5, .85)]
  })
  const before = await colors()
  await page.click('[data-tab=nodes]')
  await page.getByText('Add node', { exact: true }).click()
  await page.click('[data-panel=Mask]')
  await page.selectOption('#mask', '1')
  await page.click('[data-preset=Mono]')
  await expect.poll(colors).not.toEqual(before)
  const after = await colors()
  expect(after[0][0]).toBe(after[0][2])
  expect(after[1]).toEqual(before[1])
  await page.check('#invert')
  await expect.poll(async () => (await colors())[0]).toEqual(before[0])
  await page.click('#rotate')
  await expect(page.locator('#angle')).toHaveValue('90')
  await expect(page.locator('#preview')).toHaveAttribute('width', '1280')
  await page.selectOption('#mask', '2')
  await expect(page.locator('#radius')).toBeVisible()
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test('Photos offers the edited image for long press without Web Share', async ({ page }) => {
    await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }))
    const downloads = []
    page.on('download', file => downloads.push(file))
    await page.tap('#rotate')
    await page.tap('#export')
    await page.getByRole('button', { name: 'Save to Photos' }).tap()
    const image = page.locator('#export-image')
    await expect(image).toBeInViewport()
    await expect(image).toHaveCSS('pointer-events', 'auto')
    await expect(page.locator('.save-hint')).toContainText('Touch and hold')
    const dimensions = await image.evaluate(async img => {
      await img.decode()
      return [img.naturalWidth, img.naturalHeight]
    })
    expect(dimensions).toEqual([2560, 3840])
    expect(downloads).toHaveLength(0)
    const result = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Save to Files' }).tap()
    expect((await result).suggestedFilename()).toBe('Braies-edit.jpg')
    await page.getByRole('button', { name: 'Done' }).tap()
    await expect(page.locator('dialog')).toBeHidden()
  })

  test('Share passes a single finished file on a fresh tap and handles cancellation', async ({ page }) => {
    await page.evaluate(() => {
      window.shares = []
      navigator.canShare = data => data.files?.[0] instanceof File
      navigator.share = async data => {
        const [file] = data.files
        window.shares.push([Object.keys(data), data.files.length, file.name, file.type, navigator.userActivation.isActive])
        if (window.shares.length === 1) throw new DOMException('Cancelled', 'AbortError')
        throw new DOMException('Blocked', 'NotAllowedError')
      }
    })
    await page.tap('#export')
    await page.fill('#output-name', 'Lake')
    await page.selectOption('#format', 'PNG')
    await page.selectOption('#size', '1200')
    await page.tap('#photos')
    const share = page.getByRole('button', { name: 'Share', exact: true })
    await expect(share).toBeVisible()
    expect(await page.evaluate(() => window.shares)).toEqual([])
    await share.tap()
    expect(await page.evaluate(() => window.shares)).toEqual([[['files'], 1, 'Lake.png', 'image/png', true]])
    await share.tap()
    await expect(page.locator('.save-hint')).toContainText('Touch and hold')
    await expect(page.locator('#export-image')).toHaveJSProperty('naturalWidth', 1200)
  })

  test('adjustments and presets are reachable without covering the preview', async ({ page }) => {
    await expect(page.locator('#exposure')).toBeInViewport()
    const photo = await page.locator('#preview').boundingBox()
    const controls = await page.locator('#right').boundingBox()
    expect(photo.y + photo.height).toBeLessThan(controls.y)
    await page.tap('#toggle-left')
    await page.tap('[data-preset=Mono]')
    await page.tap('#toggle-right')
    await expect(page.locator('#saturation')).toHaveValue('-100')
    await page.tap('#undo')
    await expect(page.locator('#saturation')).toHaveValue('4')
  })
})

test('Sony ARW full-resolution round trip', async ({ page }) => {
  test.skip(!process.env.SONY_ARW, 'Set SONY_ARW to the LibRaw example-sony.ARW fixture')
  await page.setInputFiles('#files', process.env.SONY_ARW)
  await expect(page.locator('#dimensions')).toHaveText('6240 × 4168', { timeout: 20000 })
  await expect(page.locator('#frame')).toBeVisible()
  await page.click('#info')
  await expect(page.locator('dialog')).toContainText('ILME-FX30')
  await expect(page.locator('dialog dt:has-text("RAW decoder") + dd')).toHaveText('Blood')
  await page.keyboard.press('Escape')
  // Check the garden fixture before grading. A black or blank image can
  // otherwise pass both the dimension and final monochrome assertions.
  const scene = await page.locator('#preview').evaluate(c => {
    const reduced = new OffscreenCanvas(3, 3).getContext('2d')
    reduced.imageSmoothingQuality = 'high'
    reduced.drawImage(c, 0, 0, 3, 3)
    return [...reduced.getImageData(0, 0, 3, 3).data]
  })
  expect(scene[1]).toBeGreaterThan(scene[2] + 30)
  expect(scene[1]).toBeGreaterThan(scene[33] + 25)
  await page.click('[data-preset=Mono]')
  await page.click('#export')
  const file = await download(page)
  await page.setInputFiles('#files', { name: file.name, mimeType: 'image/jpeg', buffer: file.bytes })
  await expect(page.locator('#filename')).toHaveText(file.name)
  await expect(page.locator('#frame')).toBeVisible()
  await expect(page.locator('#dimensions')).toHaveText('6240 × 4168')
  const gray = await sample(page)
  expect(gray[0]).toBe(gray[1])
  expect(gray[0]).toBe(gray[2])
})
