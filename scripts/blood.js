import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { bloodVersion as version, engineLicenceFiles } from './notices.js'

const local = resolve(`.tools/blood-${version}/blood`)
const linker = resolve('.tools/bin/wasm-ld')
const env = { ...process.env }
process.umask(0o022)
if (!env.BLOOD && existsSync(local)) env.XDG_CACHE_HOME = resolve('.tools/cache')
if (!env.BLOOD_WASM_LD && existsSync(linker)) env.BLOOD_WASM_LD = linker
const compiler = env.BLOOD || (existsSync(local) ? local : 'blood')
let args = process.argv.slice(2)
const native = args[0] === 'native'
const building = native || args[0] === 'build'
const notices = building ? engineLicenceFiles() : null
if (building) {
  // An explicit BLOOD_TOOLCHAIN override can bypass package.blood's pin.
  const check = spawnSync(compiler, ['--version'], { cwd: 'engine', env, encoding: 'utf8' })
  if (check.status !== 0 || check.stdout.match(/^blood (\S+)/)?.[1] !== version) {
    console.error(`Blood ${version} required. Check BLOOD and BLOOD_TOOLCHAIN.`)
    console.error(check.error?.message || check.stderr?.trim() || check.stdout?.trim())
    process.exit(1)
  }
}
if (native) {
  mkdirSync('build', { recursive: true })
  const extension = { win32: 'dll', darwin: 'dylib' }[process.platform] ?? 'so'
  args = ['build', 'grading', '--release', '--emit', 'cdylib', '--emit-header', '../build/grading.h',
    '-o', `../build/libgrading.${extension}`]
}
const result = spawnSync(compiler, args, { cwd: 'engine', env, stdio: 'inherit' })
if (result.error) console.error(`Could not run ${compiler}. Install Blood ${version} or set BLOOD to its absolute path.`)
if (native && result.status === 0) {
  for (const [name, text] of Object.entries(notices)) writeFileSync(`build/${name}`, text)
}
process.exitCode = result.status ?? 1
