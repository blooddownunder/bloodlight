import { defineConfig, loadEnv } from 'vite'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { relative, resolve, sep } from 'node:path'
import { licencePlugin } from './scripts/notices.js'

const offline = {
  name: 'cache-offline-editor',
  apply: 'build',
  writeBundle({ dir }) {
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile() && f.name !== 'sw.js')
      .map(f => '/' + relative(dir, resolve(f.parentPath, f.name)).split(sep).join('/')).sort()
    const template = readFileSync('scripts/sw.js', 'utf8')
    const hash = createHash('sha256').update(template)
    for (const file of files) hash.update(file).update(readFileSync(`${dir}${file}`))
    writeFileSync(resolve(dir, 'sw.js'), template.replace('CACHE_FILES', JSON.stringify(files))
      .replace('CACHE_VERSION', hash.digest('hex').slice(0, 16)))
  },
}

export default defineConfig(({ mode }) => {
  const { BLOODLIGHT_PREVIEW_HOST: host } = loadEnv(mode, process.cwd(), 'BLOODLIGHT_')
  return {
    server: { host: '0.0.0.0' },
    preview: { host: '0.0.0.0', allowedHosts: host ? [host] : [], strictPort: true },
    optimizeDeps: { exclude: mode === 'compat' ? ['libraw-wasm-nothread'] : [] },
    worker: { format: 'es' },
    plugins: [licencePlugin(mode === 'compat'), offline],
  }
})
