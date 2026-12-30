import { defineConfig } from '@playwright/test'

const outDir = process.env.BLOODLIGHT_COMPAT === '1' ? 'build/compat'
  : process.env.BLOOD_ONLY === '1' ? 'build/blood-only' : 'dist'

export default defineConfig({
  testDir: './tests',
  // Some range tests write multi-gigabyte sparse recordings, and one
  // works on a damaged copy of a private fixture. Discard them after use.
  preserveOutput: 'never',
  use: { baseURL: 'http://127.0.0.1:4317', viewport: { width: 1366, height: 820 } },
  webServer: {
    command: `npm run preview -- --outDir ${outDir} --host 127.0.0.1 --port 4317 --strictPort --bypass-lock`,
    url: 'http://127.0.0.1:4317',
  },
})
