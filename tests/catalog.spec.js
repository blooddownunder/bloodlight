import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('refreshing the sample collection preserves imported files and their edits', async ({ page }) => {
  await page.goto('/')
  await page.setInputFiles('#files', 'public/thumbs/Boats.jpg')
  await expect(page.locator('#preview')).toHaveAttribute('width', '420')
  await page.click('#rotate')
  await expect(page.locator('#dimensions')).toHaveText('280 × 420')
  await page.keyboard.press('5')

  // Recreate the previous collection with an edited sample sharing the import's name.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('lightflow-blood')
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('photos', 'readwrite')
      const photos = tx.objectStore('photos')
      const rows = photos.getAll()
      rows.onsuccess = () => {
        for (const p of rows.result) if (p.sample) photos.delete(p.id)
        const boats = rows.result.find(p => p.sample && p.name === 'Boats.jpg')
        photos.put({ ...boats, id: 'Boats', rating: 3, thumb: '/thumbs/Old.jpg' })
        photos.put({ ...boats, id: 'Camp', name: 'Camp.jpg', thumb: '/thumbs/Camp.jpg' })
      }
      tx.oncomplete = () => {
        db.close()
        localStorage.setItem('catalog-initialized', '1')
        resolve()
      }
      tx.onabort = () => reject(tx.error)
    }
    request.onerror = () => reject(request.error)
  }))
  await page.reload()
  await expect(page.locator('#count')).toHaveText('1 / 13')
  await expect(page.locator('#dimensions')).toHaveText('280 × 420')
  await expect(page.locator('#rating .active')).toHaveCount(5)
  await page.click('#library')
  await page.selectOption('#filter', 'samples')
  await expect(page.locator('article')).toHaveCount(12)
  await expect(page.locator('article strong', { hasText: 'Camp.jpg' })).toHaveCount(0)
  await page.locator('article', { hasText: 'Boats.jpg' }).locator('button').first().click()
  await expect(page.locator('#dimensions')).toHaveText('3840 × 2560')
  await expect(page.locator('#rating .active')).toHaveCount(0)
  await page.keyboard.press('3')
  await page.reload()
  await expect(page.locator('#rating .active')).toHaveCount(3)
  await expect(page.locator('#dimensions')).toHaveText('3840 × 2560')
})

// Hold the first successful IndexedDB open until after the file picker returns.
async function delayLibrary(page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('delayed')) return
    sessionStorage.setItem('delayed', '1')
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args)
      request.addEventListener('success', event => {
        event.stopImmediatePropagation()
        window.resumeOpen = () => request.onsuccess()
      })
      return request
    }
  })
  await page.goto('/')
  await page.waitForFunction(() => window.resumeOpen !== undefined)
  await page.click('#library')
  await page.setInputFiles('#files', 'public/thumbs/Boats.jpg')
}

test('import waits for the library and survives a reload', async ({ page }) => {
  await delayLibrary(page)
  await expect(page.locator('#toast')).toContainText('Opening library')
  await page.evaluate(() => window.resumeOpen())
  await expect(page.locator('#filename')).toHaveText('Boats.jpg')
  await expect(page.locator('#preview')).toHaveAttribute('width', '420')
  await expect(page.locator('#count')).toHaveText('1 / 13')
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '420')
  await expect(page.locator('#temporary')).toBeHidden()
})

test('a late library cannot replace an import made in temporary mode', async ({ page }) => {
  await page.clock.install()
  await delayLibrary(page)
  await page.clock.fastForward(6000)
  await expect(page.locator('#preview')).toHaveAttribute('width', '420')
  await page.evaluate(() => window.resumeOpen())
  await page.click('#library')
  await expect(page.locator('#temporary')).toBeVisible()
  await page.selectOption('#filter', 'imports')
  await expect(page.locator('article strong')).toHaveText('Boats.jpg')
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '1920')
  await expect(page.locator('#temporary')).toBeHidden()
  await page.click('#library')
  await page.selectOption('#filter', 'imports')
  await expect(page.locator('article')).toHaveCount(0)
})

test('blocked preferences leave the persistent photo library usable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage disabled', 'SecurityError') },
    })
  })
  await page.goto('/')
  await page.setInputFiles('#files', 'public/thumbs/Boats.jpg')
  await expect(page.locator('#preview')).toHaveAttribute('width', '420')
  await page.click('#settings')
  await page.selectOption('#theme', 'light')
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'light')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.locator('#preview')).toHaveAttribute('width', '420')
  await expect(page.locator('#temporary')).toBeHidden()
})

for (const blockSettings of [false, true]) {
  test(`import, edit and export with ${blockSettings ? 'all storage' : 'IndexedDB'} blocked`, async ({ page }) => {
    await page.addInitScript(blockSettings => {
      const denied = () => { throw new DOMException('Storage disabled', 'SecurityError') }
      IDBFactory.prototype.open = denied
      if (blockSettings) Object.defineProperty(window, 'localStorage', { get: denied })
    }, blockSettings)
    await page.goto('/')
    await page.setInputFiles('#files', ['public/thumbs/Boats.jpg', 'public/thumbs/Tide.jpg'])
    await expect(page.locator('#toast')).toHaveText('Imported 2 photos')
    await expect(page.locator('#temporary')).toBeVisible()
    await expect(page.locator('#preview')).toHaveAttribute('width', '420')
    await page.click('#rotate')
    await page.click('#next')
    await expect(page.locator('#filename')).toHaveText('Tide.jpg')
    await expect(page.locator('#frame')).toBeVisible()
    await page.click('#prev')
    await expect(page.locator('#preview')).toHaveAttribute('height', '420')
    await page.click('#export')
    const result = page.waitForEvent('download')
    await page.click('#download')
    const file = await result
    expect(file.suggestedFilename()).toBe('Boats-edit.jpg')
    expect((await readFile(await file.path())).readUInt16BE(0)).toBe(0xffd8)
    await page.click('#library')
    await expect(page.locator('#temporary')).toBeVisible()
    await page.selectOption('#filter', 'imports')
    await page.getByRole('button', { name: 'Remove photo' }).first().click()
    await page.click('#remove')
    await expect(page.locator('article strong')).toHaveText('Tide.jpg')
  })
}
