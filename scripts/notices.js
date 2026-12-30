import { existsSync, readFileSync } from 'node:fs'

const fileName = 'THIRD-PARTY-NOTICES.txt'
const read = path => readFileSync(path, 'utf8').trim()

if (!existsSync('engine/package.blood')) {
  throw new Error('Missing Blood RAW. Run git submodule update --init -- engine or see README.md for source archive instructions.')
}
export const bloodVersion = read('engine/package.blood').match(/\btoolchain:\s*"([^"]+)"/)[1]

export function engineLicenceFiles() {
  const runtime = read('engine/THIRD-PARTY-NOTICES.txt')
  if (!runtime.split(/\r?\n/).includes(`https://github.com/anomalyco/blood/releases/tag/v${bloodVersion}`)) {
    throw new Error(`Review engine/THIRD-PARTY-NOTICES.txt for Blood ${bloodVersion} before building`)
  }
  const licence = read('engine/LICENSE')
  const formats = read('engine/FORMAT-NOTICES.md')
  if (!licence.includes('Copyright (c) 2026 Upcastr') ||
      !formats.includes('This product includes DNG technology under license by Adobe.')) {
    throw new Error('Check the Blood RAW licence and format notices before building')
  }
  return { LICENSE: licence + '\n', [fileName]: runtime + '\n', 'FORMAT-NOTICES.md': formats + '\n' }
}

function dependency(dir, license = read(`${dir}/LICENSE`)) {
  const { name, version } = JSON.parse(read(`${dir}/package.json`))
  return `${name} ${version}\n\n${license}`
}

// Vite inserts a module preload polyfill. Rolldown emits module helpers in
// the worker. Include their notices without bundling the build tools.
function browserHelpers() {
  const [vite] = read('node_modules/vite/LICENSE.md').split(/^# Licenses of bundled dependencies/m)
  const [rollup, esbuild] = read('node_modules/rolldown/THIRD-PARTY-LICENSE').split(/^---\s*$/m)
  if (!vite.includes('Vite contributors') || !rollup.includes('github.com/rollup/rollup') ||
      !esbuild?.includes('Evan Wallace')) {
    throw new Error('Review the installed Vite and Rolldown runtime notices')
  }
  return [
    dependency('node_modules/vite', vite.trim()),
    dependency('node_modules/rolldown'),
    'Rollup\n\n' + rollup.trim(),
    'esbuild\n\n' + esbuild.trim(),
  ]
}

// Read the exact installed notices at build time. The default build has no
// dependency on the optional compatibility installation or its licence files.
export function webNotices(compat = false) {
  const sections = [
    'BloodLight · Third-party notices',
    'Blood RAW library · https://github.com/blooddownunder/bloodraw\n\n' +
      Object.values(engineLicenceFiles()).map(text => text.trim()).join('\n\n'),
    ...browserHelpers(),
    dependency('node_modules/exifr'),
    dependency('node_modules/lucide'),
    // The bundled Latin WOFF2 and the package's OFL file carry different dates.
    dependency('node_modules/@fontsource-variable/inter',
      'Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)\n' +
      read('node_modules/@fontsource-variable/inter/LICENSE')),
    'Anton\n\n' + read('public/fonts/anton-OFL.txt'),
    'OpenMono\n\n' + read('public/fonts/OpenMono-OFL.txt'),
  ]
  if (compat) {
    sections.push(dependency('compat/node_modules/libraw-wasm-nothread'), read('compat/notices.txt'))
  }
  // Preserve contributors' names when a static host serves plain text
  // without a charset and the browser opens the document in its own tab.
  return '\uFEFF' + sections.join('\n\n' + '='.repeat(72) + '\n\n') + '\n'
}

export function webLicenceFiles(compat = false) {
  return {
    'LICENSE.txt': readFileSync('LICENSE', 'utf8'),
    'ASSETS.txt': readFileSync('ASSETS.txt', 'utf8'),
    [fileName]: webNotices(compat),
  }
}

export function licencePlugin(compat) {
  return {
    name: 'bloodlight-notices',
    configureServer(server) {
      for (const name of Object.keys(webLicenceFiles(compat))) {
        server.middlewares.use(`/${name}`, (_request, response) => {
          response.setHeader('Content-Type', 'text/plain; charset=utf-8')
          response.end(webLicenceFiles(compat)[name])
        })
      }
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(webLicenceFiles(compat))) {
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
  }
}
