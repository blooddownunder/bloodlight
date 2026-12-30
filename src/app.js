import './style.css'
import { $, all, active, el, icon, button, on, show, dialog, askName, notify, toggleDisclosure, paint, exif } from './ui.js'
import { openCatalog, record } from './catalog.js'
import { settings } from './settings.js'
import { keys, presets, initialEdit, geometry, rotate, addHistory, newNode } from './edits.js'
import { run } from './worker.js'
import { acceptPhotos, bloodRevision, importSources, legacyDecoder, matchesSequence, rawView } from './formats.js'
import { initControls, syncControls } from './controls.js'
import { drawHistogram, drawScopes } from './plots.js'
import { about, applyPreferences, preferences, information, exportDialog } from './dialogs.js'
import * as viewport from './viewport.js'

let library, photos = [], current, edit = initialEdit(), index = 0, clipboard
let ready = false, version = 0, rendering = false, pending, importing = false
let channel = 0, histogram, clipping = false, tab = 'strip'
const node = () => edit.nodes[index]
const custom = JSON.parse(settings.get('presets') || '[]')
const persist = () => library.save(current).catch(() => notify('Edits could not be saved. Check local storage.'))

function setModule(inLibrary) {
  if (!current && !inLibrary) { $('files').click(); return }
  document.body.classList.remove('open-left', 'open-right')
  if (!inLibrary && matchMedia('(max-width: 600px) and (orientation: portrait)').matches) {
    document.body.classList.add('open-right')
  }
  show('catalog', inLibrary)
  show('workspace', !inLibrary)
  active($('library'), inLibrary)
  active($('develop'), !inLibrary)
  document.title = `BloodLight · ${inLibrary ? 'Library' : 'Develop'}`
  if (inLibrary) refreshGrid()
  else refreshStrip()
}

function updateMetadata() {
  $('filename').textContent = current.name
  $('filename').title = current.name
  $('count').textContent = `${photos.indexOf(current) + 1} / ${photos.length}`
  $('prev').disabled = current === photos[0]
  $('next').disabled = current === photos.at(-1)
  const flag = $('flag')
  flag.replaceChildren(icon(current.flag < 0 ? 'FlagOff' : 'Flag'))
  flag.classList.toggle('rejected', current.flag === -1)
  active(flag, current.flag === 1)
  for (const [i, star] of [...$('rating').children].entries()) active(star, i < current.rating)
  $('exif').textContent = exif(current.meta).slice(-4).join('    ')
  $('info').disabled = $('export').disabled = !ready
}

function refresh() {
  index = Math.min(index, edit.nodes.length - 1)
  syncControls(edit, index)
  $('undo').disabled = current.cursor === 0
  $('redo').disabled = current.cursor === current.history.length - 1
  $('history').replaceChildren(...current.history.map(({ label }, i) => {
    const item = button(label, i ? 'SlidersHorizontal' : 'Image', () => goTo(i), label)
    active(item, i === current.cursor)
    if (i > current.cursor) item.classList.add('future')
    return item
  }).reverse())
  $('snapshots').replaceChildren(...current.snapshots.map((s, i) => {
    const row = el('div', 'group')
    row.append(button(s.name, 'Camera', () => { edit = structuredClone(s.edit); commit(s.name) }, s.name),
      button('Remove snapshot', 'X', () => { current.snapshots.splice(i, 1); persist(); refresh() }))
    return row
  }))
  if (!current.snapshots.length) $('snapshots').append(el('p', '', 'No snapshots yet'))
  for (const card of all('[data-preset]')) active(card, card.dataset.preset === node().preset)
  refreshNodes()
}

function commit(label) {
  if (!ready) return
  if (addHistory(current, label, edit)) persist()
  refresh()
  render()
}

function goTo(cursor) {
  if (!ready || cursor < 0 || cursor >= current.history.length) return
  if (viewport.cropping()) viewport.resetView()
  current.cursor = cursor
  edit = structuredClone(current.history[cursor].edit)
  persist()
  refresh()
  render()
}

// Coalesce pointer events: keep at most one preview in flight and the newest
// request pending. A late result must never replace a more recent selection.
async function render(fast = false) {
  if (!ready) return
  const target = viewport.cropping() ? { ...edit, crop: viewport.uncropped } : edit
  const dims = geometry(current, target)
  $('dimensions').textContent = `${dims.width} × ${dims.height}`
  viewport.setDimensions(dims)
  pending = { dims, edit: target, fast, before: viewport.comparing(), clipping }
  if (rendering) return
  rendering = true
  $('frame').setAttribute('aria-busy', 'true')
  try {
    while (pending) {
      // Rotation or a new crop can change the aspect ratio while a
      // previous preview is rendering. Size the thumbnail for this edit.
      const { dims, ...request } = pending, ticket = version
      pending = null
      const result = await run('render', request)
      if (ticket !== version || (pending && !pending.fast)) {
        result.bitmap.close()
        result.unedited?.close()
        continue
      }
      paint($('preview'), result.bitmap)
      $('preview').dataset.backend = result.backend
      if (result.unedited) paint($('original'), result.unedited)
      histogram = result.histogram
      drawHistogram(histogram, channel)
      drawScopes()
      show('loading', false)
      show('frame', true)
      if (!request.fast && !request.clipping && !viewport.cropping() && !pending) {
        const canvas = el('canvas')
        const s = Math.min(1, 400 / Math.max(dims.width, dims.height))
        canvas.width = Math.max(1, Math.round(dims.width * s))
        canvas.height = Math.max(1, Math.round(dims.height * s))
        canvas.getContext('2d').drawImage($('preview'), 0, 0, canvas.width, canvas.height)
        current.thumb = canvas.toDataURL('image/jpeg', .85)
        const img = $('strip').querySelector('.active img')
        if (img) img.src = current.thumb
        persist()
      }
    }
  } catch (error) {
    show('loading', false)
    notify(error.message)
  } finally {
    rendering = false
    // A new selection can still be loading after its predecessor's last
    // render finishes. Keep the frame busy through that handoff.
    if (ready) $('frame').setAttribute('aria-busy', 'false')
  }
}

async function select(photo, develop = true) {
  if (!photo) return
  if (photo === current && ready) { setModule(false); return }
  const ticket = ++version
  current = photo
  pending = null
  ready = false
  index = 0
  edit = structuredClone(photo.history[photo.cursor].edit)
  if (!library.temporary) settings.set('selected', photo.id)
  viewport.resetView()
  show('frame', false)
  $('frame').setAttribute('aria-busy', 'true')
  show('legacy-raw', false)
  show('loading', true)
  $('loading').textContent = 'Developing photo…'
  $('dimensions').textContent = ''
  $('left').inert = $('right').inert = $('tools').inert = true
  updateMetadata()
  if (develop) setModule(false)
  else refreshGrid()
  refresh()
  try {
    const file = await library.source(photo)
    if (version !== ticket) return
    const { width, height, meta, looks } = await run('open', {
      file, photoId: photo.id, decoder: photo.meta?.decoder, revision: photo.meta?.revision,
      frame: photo.meta?.frame, frames: photo.meta?.frames, parts: photo.meta?.parts,
      modules: photo.meta?.modules, ser: photo.meta?.ser, fits: photo.meta?.fits, cfhd: photo.meta?.cfhd,
    })
    if (version !== ticket) { looks.forEach(b => b.close()); return }
    Object.assign(photo, { width, height, meta })
    ready = true
    $('left').inert = $('right').inert = $('tools').inert = false
    for (const [i, canvas] of [...all('[data-preset] canvas')].entries()) paint(canvas, looks[i])
    updateMetadata()
    render()
  } catch (error) {
    if (version !== ticket) return
    $('frame').setAttribute('aria-busy', 'false')
    $('loading').textContent = 'Photo unavailable'
    if (!photo.sample && (photo.meta?.decoder ?? legacyDecoder(photo)) === 'LibRaw') {
      show('loading', false)
      show('legacy-raw', true)
      $('legacy-raw').querySelector('img').src = photo.thumb
      $('legacy-raw').querySelector('strong').textContent = error.message
      $('copy-raw').disabled = importing
    }
    notify(error.message)
  }
}

function presetList() {
  $('presets').replaceChildren()
  for (const name of Object.keys(presets)) {
    const item = button(name, null, () => {
      const { mask, centerX, centerY, radius, feather, angle, invert, enabled, opacity } = node()
      edit.nodes[index] = { ...newNode(node().name, name), mask, centerX, centerY, radius, feather, angle, invert, enabled, opacity }
      commit(name)
    }, name)
    item.dataset.preset = name
    item.prepend(el('canvas'))
    $('presets').append(item)
  }
  customPresets()
}
function customPresets() {
  all('.user-preset').forEach(row => row.remove())
  custom.forEach((preset, i) => {
    const row = el('div', 'group user-preset')
    row.append(button(preset.name, 'SlidersHorizontal', () => {
      edit.nodes[index] = { ...structuredClone(preset.node), name: node().name }
      commit(preset.name)
    }, preset.name), button('Remove preset', 'X', () => {
      custom.splice(i, 1)
      settings.set('presets', JSON.stringify(custom))
      customPresets()
    }))
    $('presets').append(row)
  })
}

on('save-preset', () => askName('Save preset', `Preset ${custom.length + 1}`, name => {
  custom.push({ name, node: structuredClone(node()) })
  settings.set('presets', JSON.stringify(custom))
  toggleDisclosure($('save-preset').previousElementSibling, true)
  customPresets()
}))
on('snapshot', () => askName('Create snapshot', `Snapshot ${current.snapshots.length + 1}`, name => {
  current.snapshots.unshift({ name, edit: structuredClone(edit) })
  persist()
  toggleDisclosure($('snapshot').previousElementSibling, true)
  refresh()
}))

function refreshNodes() {
  const container = $('nodes')
  container.replaceChildren()
  edit.nodes.forEach((item, i) => {
    if (i) container.append(icon('ArrowRight'))
    const card = el('div', 'node')
    card.classList.toggle('active', i === index)
    card.classList.toggle('bypassed', !item.enabled)
    card.append(button(item.name, i ? 'SlidersHorizontal' : 'Image', () => {
      index = i
      refresh()
    }, item.name), button(item.enabled ? 'Bypass node' : 'Enable node', item.enabled ? 'Eye' : 'EyeOff', () => {
      item.enabled = !item.enabled
      commit(item.enabled ? 'Enable node' : 'Bypass node')
    }))
    if (i) card.append(button('Delete node', 'X', () => {
      edit.nodes.splice(i, 1)
      if (index >= i) index--
      commit('Remove node')
    }))
    container.append(card)
  })
  if (edit.nodes.length < 12) container.append(button('Add serial node', 'Plus', () => {
    index = edit.nodes.length
    edit.nodes.push(newNode(`Grade ${index}`))
    commit('Add node')
    container.scrollLeft = container.scrollWidth
  }, 'Add node'))
  show('current-node', edit.nodes.length > 1 || !node().enabled)
  $('current-node').replaceChildren(button('Show nodes', 'Workflow', () => dock('nodes'),
    `${node().name}${node().enabled ? '' : ' · Bypassed'}`))
}

function refreshStrip() {
  $('strip').replaceChildren(...photos.map(p => {
    const item = button(p.name, null, () => select(p))
    active(item, current === p)
    const img = el('img')
    img.src = p.thumb
    img.alt = ''
    item.append(img)
    if (p.flag) item.append(icon(p.flag > 0 ? 'Flag' : 'FlagOff'))
    if (p.rating) item.append(el('span', '', '★'.repeat(p.rating)))
    return item
  }))
  $('strip').querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function dock(next) {
  tab = next
  show('dock', true)
  $('collapse').classList.remove('flipped')
  for (const item of all('[data-tab]')) {
    active(item, item.dataset.tab === next)
    show(item.dataset.tab, item.dataset.tab === next)
  }
  if (next === 'strip') refreshStrip()
  drawScopes()
}

for (const item of all('[data-tab]')) item.onclick = () => dock(item.dataset.tab)
on('collapse', () => {
  $('dock').hidden = !$('dock').hidden
  $('collapse').classList.toggle('flipped', $('dock').hidden)
  if (!$('dock').hidden) dock(tab)
})
$('strip').onwheel = e => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) $('strip').scrollLeft += e.deltaY
}
on('prev', () => select(photos[photos.indexOf(current) - 1]))
on('next', () => select(photos[photos.indexOf(current) + 1]))

function tag(photo, changes) {
  Object.assign(photo, changes)
  library.save(photo).catch(() => notify('Could not save metadata'))
  if (current === photo) updateMetadata()
  if ($('catalog').hidden) refreshStrip()
  else refreshGrid()
}
for (let i = 1; i <= 5; i++) {
  $('rating').append(button(`${i} star${i > 1 ? 's' : ''}`, 'Star', () => tag(current, { rating: i === current.rating ? 0 : i })))
}
on('flag', () => tag(current, { flag: current.flag === 1 ? 0 : 1 }))

function refreshGrid() {
  if (!library) {
    $('total').textContent = 'Opening library…'
    return
  }
  const query = $('search').value.trim().toLowerCase()
  const filter = $('filter').value
  const grid = $('grid')
  const visible = photos.filter(p => p.name.toLowerCase().includes(query) && ({
    all: true, imports: !p.sample, samples: p.sample, picks: p.flag === 1, rejected: p.flag === -1,
  }[filter] ?? p.rating >= Number(filter)))
  if ($('sort').value === 'Filename') visible.sort((a, b) => a.name.localeCompare(b.name))
  if ($('sort').value === 'Rating') visible.sort((a, b) => b.rating - a.rating)
  $('total').textContent = `${visible.length} photo${visible.length === 1 ? '' : 's'}`
  grid.replaceChildren(...visible.map(photo => {
    const tile = el('article', photo === current ? 'selected' : '')
    const open = button(photo.name, null, () => select(photo))
    const img = el('img')
    img.src = photo.thumb
    img.alt = ''
    open.append(img)
    const label = el('strong', '', photo.name)
    label.title = photo.name
    const group = el('div', 'group')
    for (let i = 1; i <= 5; i++) {
      const star = button(`${i} stars`, 'Star', () => tag(photo, { rating: photo.rating === i ? 0 : i }))
      active(star, i <= photo.rating)
      group.append(star)
    }
    const flag = button('Toggle flag', photo.flag < 0 ? 'FlagOff' : 'Flag', () => tag(photo, { flag: photo.flag === 1 ? -1 : photo.flag === -1 ? 0 : 1 }))
    active(flag, photo.flag === 1)
    group.append(flag, button('Remove photo', 'Trash2', () => confirmRemove(photo)))
    tile.append(open, label, group)
    return tile
  }))
  if (!visible.length) grid.append(el('p', '', photos.length ? 'No photos match these filters.' : 'Import photos to start your library.'))
}

function confirmRemove(photo) {
  const box = dialog('Remove photo?', `<p></p><div class="buttons"><button id="cancel">Cancel</button>
    <button class="danger" id="remove">Remove</button></div>`)
  box.querySelector('p').textContent = `Remove ${photo.name} and its edits from this library? Your original file on disk will be kept.`
  on('cancel', () => box.close())
  on('remove', async () => {
    const inLibrary = !$('catalog').hidden
    box.close()
    try { await library.remove(photo.id) } catch { return notify('Could not remove photo') }
    photos.splice(photos.indexOf(photo), 1)
    if (photo === current) {
      version++
      current = null
      ready = false
      if (photos.length) select(photos[0])
      else {
        $('info').disabled = $('export').disabled = $('undo').disabled = $('redo').disabled = true
        setModule(true)
      }
    }
    if (inLibrary) setModule(true)
    else refreshStrip()
  })
}
for (const id of ['search', 'filter', 'sort']) $(id).oninput = refreshGrid
on('library', () => setModule(true))
on('develop', () => setModule(false))

function photoId() {
  // HTTP on a LAN address lacks randomUUID, but still supports getRandomValues.
  return crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
}

function thumbnailUrl(thumb) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(thumb)
  })
}

function setImporting(value) {
  importing = value
  $('import').disabled = $('copy-raw').disabled = value
}

function openImport(photo) {
  dock('strip')
  $('search').value = ''
  $('filter').value = 'all'
  select(photo)
}

// Decode first, then commit a distinct catalog row and original file in a
// single transaction. A failed decode or quota error leaves no partial copy.
async function bloodCopy(source, frame = source.meta?.frame, view = rawView(source.meta, frame)) {
  if (importing) return notify('An import is already in progress')
  const ticket = version, id = photoId()
  const changeFrame = (frame ?? 0) !== (source.meta?.frame ?? 0)
  const changeOrder = view.serOrder !== source.meta?.ser?.order
  const moduleName = source.meta?.modules?.[frame]?.name
  const selection = moduleName ? `module ${moduleName}` : `frame ${frame + 1}`
  const label = selection[0].toUpperCase() + selection.slice(1)
  setImporting(true)
  notify(changeFrame ? `Developing ${selection}…` : 'Developing a copy in Blood…', 0)
  try {
    const file = await library.source(source)
    const { thumb, ...info } = await run('inspect', { file, stageId: id, bloodCopy: true, frame, view })
    if (!matchesSequence(source.meta ?? {}, info.meta, frame, view)) {
      throw new Error('Saved RAW sequence does not match the original file')
    }
    const url = await thumbnailUrl(thumb)
    if (!photos.includes(source)) throw new Error('The photo was removed')
    const suffix = changeOrder ? (view.serOrder === 1 ? 'LE' : 'BE') : ''
    const fits = info.meta.fits
    const band = fits?.band ? `Plane ${fits.band}` : !changeFrame && source.meta?.fits?.band ? 'RGB' : ''
    const order = fits?.order || (!changeFrame && source.meta?.fits?.order ? (fits.flags & 2 ? 2 : 1) : 0)
    const name = changeFrame || changeOrder || band || order
      ? (file.name || source.name).replace(/(\.[^.]+)?$/, ` (${[source.meta?.frames && label, suffix, band, ['', 'Top-down', 'Bottom-up'][order]].filter(Boolean).join(', ')})$1`)
      : source.name.replace(/(\.[^.]+)?$/, ' (Blood)$1')
    const copy = { ...structuredClone(source), ...info, name, id, added: Date.now(), thumb: url }
    await library.save(copy, file)
    photos.unshift(copy)
    if (version === ticket && $('catalog').hidden) openImport(copy)
    else {
      run('discard', { photoId: id }).catch(() => {})
      refreshGrid()
      refreshStrip()
      if (current) updateMetadata()
    }
    notify(changeFrame ? `${label} added to the library.` : 'Blood copy created. Check color, framing and masks.')
  } catch (error) {
    run('discard', { photoId: id }).catch(() => {})
    const detail = error.name === 'QuotaExceededError' ? 'Insufficient local storage' : error.message
    notify(`No copy created. ${detail}. Your saved edit is unchanged.`, 6000)
  } finally {
    setImporting(false)
  }
}
on('copy-raw', () => bloodCopy(current))

async function importFiles(files) {
  if (importing || !files.length) return
  setImporting(true)
  if (!library) {
    notify('Opening library…', 0)
    await libraryReady
  }
  const added = [], failures = [], sources = importSources(files)
  for (const file of sources) {
    notify(`Importing ${added.length + failures.length + 1} of ${sources.length} · ${file.name}`, 0)
    const id = photoId()
    try {
      if (file.problem) throw new Error(file.problem)
      const { thumb, ...info } = await run('inspect', { file, stageId: added.length ? null : id })
      const url = await thumbnailUrl(thumb)
      const photo = { ...record(id, file.name, url), ...info }
      await library.save(photo, file)
      added.push(photo)
    } catch (error) {
      if (!added.length) run('discard', { photoId: id }).catch(() => {})
      failures.push(`${file.name}: ${error.message}`)
    }
  }
  setImporting(false)
  photos.unshift(...added)
  if (added.length) openImport(added[0])
  const recovered = added.filter(p => p.meta?.craw?.recovered).length
  const summary = failures.length ? `${added.length} imported, ${failures.length} failed. ${failures[0]}` :
    `Imported ${added.length} photo${added.length === 1 ? '' : 's'}`
  const detail = recovered ? ` · Recovered complete frames from ${recovered} interrupted CRAW recording${recovered === 1 ? '' : 's'}.` : ''
  notify(summary + detail, failures.length || recovered ? 6000 : 2400)
}
$('files').accept = acceptPhotos
on('import', () => $('files').click())
$('files').onchange = () => { importFiles([...$('files').files]); $('files').value = '' }
window.ondragover = event => {
  if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); show('drop', true) }
}
window.ondragleave = e => { if (!e.relatedTarget) show('drop', false) }
window.ondrop = event => {
  event.preventDefault()
  show('drop', false)
  if (!$('dialog').open) importFiles([...event.dataTransfer.files])
}

async function auto(wb) {
  const target = node()
  try {
    const { values } = await run('auto', { edit, index })
    if (node() !== target) return
    for (let i = wb ? 6 : 0; i < (wb ? 8 : 6); i++) {
      target[keys[i]] = i === 0 ? Math.round(values[i] * 20) / 20 : Math.round(values[i])
    }
    target.preset = null
    commit(wb ? 'Auto white balance' : 'Auto light')
  } catch (error) { notify(error.message) }
}
on('auto', () => auto(false))
on('auto-wb', () => auto(true))
on('linear', () => { node().curve = [0, .25, .5, .75, 1]; node().preset = null; commit('Linear curve') })
on('reset', () => { viewport.resetView(); edit = initialEdit(); index = 0; commit('Reset edits') })
on('rotate', () => { viewport.resetView(); rotate(edit); commit('Rotate') })
on('undo', () => goTo(current.cursor - 1))
on('redo', () => goTo(current.cursor + 1))
on('settings', () => {
  preferences()
  $('dialog').addEventListener('close', () => syncControls(edit, index), { once: true })
})
on('about', about)
on('info', () => {
  if (!ready) return
  const { decoder, revision = 1 } = current.meta
  const upgrade = decoder === 'LibRaw' || (decoder === 'Blood' && revision < bloodRevision)
  information(current, confirmRemove, upgrade ? bloodCopy : null, bloodCopy, async (photo, frame, view) => {
    const file = await library.source(photo)
    return run('framePreview', { file, photoId: photo.id, frame, meta: photo.meta, view })
  })
})
on('export', () => { if (ready) exportDialog(current, edit) })
on('clip', () => { clipping = !clipping; active($('clip'), clipping); render() })
on('channel', () => {
  channel = (channel + 1) % 5
  $('channel').firstChild.textContent = ['RGB', 'Red', 'Green', 'Blue', 'Luma'][channel]
  drawHistogram(histogram, channel)
})

window.onkeydown = event => {
  if ($('dialog').open || event.target.matches('input:not([type=range]),select,textarea')) return
  const mod = event.ctrlKey || event.metaKey, key = event.key.toLowerCase()
  if (mod && key === 'o') { event.preventDefault(); $('import').click(); return }
  if (!current || !ready || event.altKey) return
  if (event.target.matches('input[type=range]') && key.startsWith('arrow')) return
  if (mod && event.shiftKey && key === 'c') { clipboard = structuredClone(edit); notify('Edits copied'); return }
  if (mod && event.shiftKey && key === 'v' && clipboard) {
    event.preventDefault()
    edit = structuredClone(clipboard)
    commit('Paste edits')
    return
  }
  let action
  if (mod) action = ({ z: event.shiftKey ? 'redo' : 'undo', y: 'redo', e: event.shiftKey && 'export', u: event.shiftKey ? 'auto-wb' : 'auto' })[key]
  else if (viewport.cropping()) action = ({ enter: 'apply-crop', escape: 'cancel-crop', r: 'apply-crop' })[key]
  else if (!$('catalog').hidden) action = key === 'd' ? 'develop' : null
  else if (/^[0-5]$/.test(key)) tag(current, { rating: Number(key) })
  else if (['x', 'p', 'u'].includes(key)) tag(current, { flag: { x: -1, p: 1, u: 0 }[key] })
  else if (key === 'backspace' || key === 'delete') confirmRemove(current)
  else action = ({
    arrowright: 'next', arrowleft: 'prev', g: 'library', d: 'develop', r: 'crop', i: 'info',
    f: 'maximize', f6: 'collapse', f7: 'toggle-left', f8: 'toggle-right', y: 'compare',
    z: 'zoom', j: 'clip', '\\': 'before', '+': 'plus', '=': 'plus', '-': 'minus',
    escape: $('workspace').classList.contains('focus') ? 'maximize' : $('compare').classList.contains('active') ? 'compare' : viewport.comparing() ? 'before' : null,
  })[key]
  if (action) { event.preventDefault(); $(action).click() }
}

applyPreferences()
presetList()
initControls(() => edit, node, () => render(true), commit)
viewport.initViewport(() => edit, render, commit)
const libraryReady = openCatalog().then(catalog => {
  library = catalog
  photos = library.photos
  show('temporary', library.temporary)
  $('workspace').inert = false
  const selected = settings.get('selected')
  if (photos.length) select(photos.find(p => p.id === selected) || photos[0], $('catalog').hidden)
  else setModule(true)
})
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => notify('Offline access unavailable.'))
}
