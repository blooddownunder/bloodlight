import { test, expect } from '@playwright/test'

test.use({ launchOptions: { args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'] } })
test('interactive lookup table resolves to the Blood final pass', async ({ page }) => {
  await page.goto('/')
  test.skip(!await page.evaluate(async () => !!(await navigator.gpu?.requestAdapter())), 'No GPU adapter')
  const preview = page.locator('#preview')
  const sample = () => preview.evaluate(canvas => {
    return [...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data]
  })
  await expect(preview).toHaveAttribute('width', '1920')
  // Pipeline compilation can finish after the first Blood preview. Keep the
  // slider active until a frame actually goes through the GPU.
  const exposure = page.locator('#exposure')
  await exposure.evaluate(input => { input.value = .4 })
  await expect.poll(async () => {
    const backend = await preview.getAttribute('data-backend')
    if (backend !== 'WebGPU') await exposure.dispatchEvent('input')
    return backend
  }).toBe('WebGPU')
  const fast = await sample()
  await exposure.dispatchEvent('change')
  await expect(preview).toHaveAttribute('data-backend', 'Blood')
  const final = await sample()
  for (let i = 0; i < 3; i++) expect(Math.abs(fast[i] - final[i])).toBeLessThan(15)
})
