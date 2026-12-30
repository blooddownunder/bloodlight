import { $, el, on, dialog, notify, exif, show, button, paint } from './ui.js'
import { geometry } from './edits.js'
import { run } from './worker.js'
import { settings } from './settings.js'
import { isMraw, rawView, sameView } from './formats.js'

export function about() {
  dialog('About BloodLight', `
    <div class="about">
      <img src="/mark.svg" width="106" height="106" alt="A red floodlight with a drop of blood in its lens">
      <strong>BloodLight</strong>
      <p>A darkroom with a floodlight.</p>
      <div>Blood Down Under <b>№ 02</b></div>
      <small>© 2026 Upcastr</small>
      <section aria-label="Project and licences">
        <a href="https://github.com/blooddownunder/bloodlight" target="_blank" rel="noreferrer">Source code</a>
        <a href="/LICENSE.txt" target="_blank" rel="noopener">MIT licence</a>
        <a href="/ASSETS.txt" target="_blank" rel="noopener">Asset terms</a>
        <a href="/THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener">Third-party notices</a>
      </section>
    </div>`)
}

export function preferences() {
  dialog('Preferences', `
    <label>Workspace<select id="theme"><option value="dark">Dark</option><option value="darkest">Darkest</option>
    <option value="medium">Medium</option><option value="light">Light</option></select></label>
    <div class="accent-row"><label for="accent">Accent color</label><div class="group accent-picker"><button id="default-accent">Reset</button><input type="color" id="accent"></div></div>
    <h3>Keyboard shortcuts</h3>
    <dl><dt>Library / Develop</dt><dd>G / D</dd><dt>Previous / Next photo</dt><dd>← / →</dd>
    <dt>Rate / Clear rating</dt><dd>1–5 / 0</dd><dt>Pick / Reject / Clear</dt><dd>P / X / U</dd>
    <dt>Before / Compare</dt><dd>\\ / Y</dd><dt>Crop / Clipping</dt><dd>R / J</dd>
    <dt>Zoom / Focus view</dt><dd>Z / F</dd><dt>Copy / Paste edits</dt><dd>Ctrl ⇧ C / V</dd>
    <dt>Undo / Redo</dt><dd>Ctrl Z / Ctrl ⇧ Z</dd><dt>Export</dt><dd>Ctrl ⇧ E</dd></dl>
    <p>${$('temporary').hidden
      ? 'Original files and edits are stored in this browser. Export your photos before clearing site data.'
      : 'The saved library is unavailable. Photos and edits in this temporary library last only until you reload or close this tab.'}</p>`)
  $('theme').value = document.body.dataset.theme
  const defaultAccent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  $('accent').value = settings.get('accent') || defaultAccent
  on('default-accent', () => {
    settings.set('accent', null)
    $('accent').value = defaultAccent
    applyPreferences()
  })
  $('theme').onchange = () => {
    settings.set('theme', $('theme').value)
    applyPreferences()
  }
  $('accent').oninput = () => {
    settings.set('accent', $('accent').value)
    applyPreferences()
  }
}

export function applyPreferences() {
  document.body.dataset.theme = settings.get('theme') || 'dark'
  const custom = settings.get('accent')
  document.body.style.setProperty('--accent', /^#[0-9a-f]{6}$/i.test(custom) ? custom : '')
  const theme = getComputedStyle(document.body)
  const accent = theme.getPropertyValue('--accent').trim()
  const [r, g, b] = accent.match(/[\da-f]{2}/gi).map(hex => {
    const value = parseInt(hex, 16) / 255
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
  })
  const luminance = .2126 * r + .7152 * g + .0722 * b
  document.body.style.setProperty('--stamp-ink', luminance < .185 ? '#fff' : '#0a0a0a')
  document.querySelector('meta[name="theme-color"]').content = theme.getPropertyValue('--chrome').trim()
}

function frameDescription(photo, sequence) {
  if (photo.meta.motion?.flags & 4) return 'Exposures are in capture order. Each copy develops one exposure and keeps the complete stack.'
  if (photo.meta.parts > 1) return `Save this frame with a copy of your edits and all ${photo.meta.parts} files in the recording.`
  if (isMraw(photo)) return 'Save this frame with a copy of your edits, the complete MRAW recording and its camera header.'
  if (sequence === 'Sensor') return 'The camera recorded two sensor readouts for this photo. Save the selected one with your edits and the complete original file.'
  if (sequence === 'Multi-shot') return 'Choose one of six 100 MP exposures. Each copy keeps your edits and the complete multi-shot file.'
  if (sequence === 'SuperRAW') return 'Choose one of four separate exposures. A copy keeps your edits and the complete SuperRAW file.'
  if (sequence === 'SFD') return 'Choose one of seven Super Fine Detail exposures. Frame 1 is the reference. Each copy keeps your edits and the complete X3I file.'
  if (sequence === 'FITS') return 'Choose an image or plane in file order. A copy keeps your edits and the complete FITS file. Check the crop when dimensions change.'
  if (sequence === 'Module') return 'Each camera module has its own viewpoint. The first is the reference. A copy keeps your edits and the complete LRI file.'
  return `Save this frame with a copy of your edits and the ${sequence === 'Burst' ? 'original burst file' : 'complete original file'}.`
}

function moduleLabel({ name, monochrome }, index) {
  return [name, !index && 'Reference', monochrome && 'Monochrome'].filter(Boolean).join(' · ')
}

function fitsControls(panel, change) {
  function field(name) {
    const label = el('label', '', name)
    const select = el('select')
    label.append(select)
    panel.append(label)
    label.hidden = true
    return select
  }
  const rows = field('Row order')
  const bands = field('Image planes')
  for (const name of ['RGB (assumed)', 'Plane 1', 'Plane 2', 'Plane 3']) bands.add(new Option(name, bands.length))
  bands.onchange = () => change({ fitsBand: Number(bands.value) })
  rows.onchange = () => change({ fitsOrder: Number(rows.value) })
  return fits => {
    rows.parentNode.hidden = !(fits?.flags & 4)
    bands.parentNode.hidden = !(fits?.flags & 8)
    if (!fits) return
    if (fits.flags & 4) {
      const bottom = fits.flags & 2
      rows.replaceChildren(new Option(bottom ? 'Bottom-up (assumed)' : 'Top-down (assumed)', 0),
        new Option(bottom ? 'Top-down' : 'Bottom-up', bottom ? 1 : 2))
      rows.value = fits.order
    }
    bands.value = fits.band
  }
}

function framePicker(box, photo, copyFrame, loadPreview) {
  const { frame = 0, frames = 1, modules, ser, fits, sequence = 'Burst' } = photo.meta
  const item = i => modules ? `module ${modules[i].name}` : `frame ${i + 1}`
  const panel = el('div', 'burst-picker')
  // Long high-speed recordings can contain hundreds of thousands of
  // stills. Let the user jump to a one-based number without building a
  // separate option element for each one.
  const numbered = frames > 1024
  const select = el(numbered ? 'input' : 'select')
  select.ariaLabel = modules ? 'Camera module' : `${sequence} frame`
  const field = el('div', 'frame-number')
  if (numbered) {
    Object.assign(select, { type: 'number', min: 1, max: frames, step: 1, required: true, inputMode: 'numeric' })
    field.append(select, el('span', '', `of ${frames}`))
  } else {
    for (let i = 0; i < frames; i++) {
      select.add(new Option(modules ? `${i + 1}. ${moduleLabel(modules[i], i)}` : `Frame ${i + 1} of ${frames}`, i))
    }
  }
  let selected = frame, view = rawView(photo.meta)
  const label = ['HDR', 'SFD', 'SuperRAW', 'FITS'].includes(sequence) ? sequence : sequence.toLowerCase()
  const subject = modules ? 'camera module' : `${label} frame`
  const prev = button(`Previous ${subject}`, 'ChevronLeft', () => choose(selected - 1))
  const next = button(`Next ${subject}`, 'ChevronRight', () => choose(selected + 1))
  const controls = el('div', 'burst-controls')
  controls.append(prev, numbered ? field : select, next)
  const canvas = el('canvas')
  canvas.setAttribute('role', 'img')
  const status = el('p')
  status.setAttribute('role', 'status')
  const action = el('button', 'outlined', modules ? 'Create module copy' : frames === 1 ? 'Create Blood copy' : 'Create frame copy')
  action.onclick = () => { box.close(); copyFrame(photo, selected, view) }
  panel.append(canvas, status)
  if (frames > 1) panel.append(controls)
  if (ser?.bits > 8) {
    const field = el('label', '', 'Byte order')
    const words = el('select')
    words.add(new Option('Little-endian', '1'))
    words.add(new Option('Big-endian', '2'))
    words.value = view.serOrder
    words.onchange = () => { view = { serOrder: Number(words.value) }; choose(selected) }
    field.append(words)
    panel.append(field, el('p', '', 'SER recorders use two byte-order conventions. If the preview looks noisy, try the other order. Your copy keeps the selected order.'))
  }
  const updateFits = fits && fitsControls(panel, choice => {
    view = { ...view, ...choice }
    choose(selected)
  })
  if (frames > 1) panel.append(el('p', '', frameDescription(photo, sequence)))
  panel.append(action)
  box.querySelector('.buttons').before(panel)
  box.addEventListener('close', () => { canvas.width = canvas.height = 0 }, { once: true })

  // At most one preview is in flight. Drop stale results if the user
  // scrubs, closes the dialog or opens a different photo.
  let loading = false
  const visible = () => box.open && panel.isConnected
  async function choose(index) {
    canvas.style.visibility = 'hidden'
    canvas.removeAttribute('aria-label')
    if (fits && selected !== index) {
      view = rawView(photo.meta, index)
      updateFits(null)
    }
    if (!Number.isInteger(index) || index < 0 || index >= frames) {
      selected = null
      prev.disabled = next.disabled = action.disabled = true
      status.textContent = `Enter a frame number from 1 to ${frames}.`
      return
    }
    selected = index
    select.value = numbered ? index + 1 : index
    prev.disabled = selected === 0
    next.disabled = selected === frames - 1
    action.disabled = Boolean(ser || fits || photo.meta.cfhd) || selected === frame
    status.textContent = `Loading ${item(selected)}…`
    if (loading) return
    loading = true
    while (visible() && selected !== null) {
      const i = selected, requested = view
      const { bitmap, meta, source, error } = await loadPreview(photo, i, requested).catch(e => ({ error: e.message }))
      if (!visible() || i !== selected || requested !== view) { bitmap?.close(); continue }
      if (bitmap) {
        paint(canvas, bitmap)
        canvas.ariaLabel = `${source} preview of ${item(i)}`
        canvas.style.visibility = ''
        action.disabled = i === frame && sameView(requested, rawView(photo.meta))
        if (fits) updateFits(meta.fits)
        const label = modules ? moduleLabel(modules[i], i) : `Frame ${i + 1}`
        const role = meta?.fits ? fitsLocation(meta.fits) : meta?.cfhd ? cineformPhase(meta.cfhd) : motionRole(meta?.motion?.flags)
        status.textContent = [`${source} preview`, label, role, meta?.ser?.utc, ...exif({ ...meta, camera: null })].filter(Boolean).join(' · ')
      } else {
        status.textContent = ser && error?.startsWith('SER byte order') ? error : `Preview unavailable for ${item(i)}.`
      }
      break
    }
    loading = false
  }
  if (numbered) select.oninput = () => choose(select.valueAsNumber - 1)
  else select.onchange = () => choose(Number(select.value))
  choose(frame)
}

function serDescription({ colour, bits, order }) {
  const names = { 0: 'Monochrome', 8: 'RGGB', 9: 'GRBG', 10: 'GBRG', 11: 'BGGR',
    16: 'CYYM', 17: 'YCMY', 18: 'YMCY', 19: 'MYYC', 100: 'RGB', 101: 'BGR' }
  const layout = names[colour] + (colour >= 16 && colour <= 19 ? ' (approximate color)' : '')
  return [`${bits}-bit ${layout}`, ['', 'Little-endian', 'Big-endian'][order]].filter(Boolean).join(' · ')
}

function fitsLocation({ unit, role, channels, plane, depth, band }) {
  const names = ['', 'Science', 'Error', 'Data quality', 'Sample count', 'Integration time', 'Weight', 'Variance', 'Mask']
  return [unit ? `Extension ${unit}` : 'Primary image', names[role],
    (band || (channels === 1 && depth > 1)) && `Plane ${band || plane + 1} of ${depth}`].filter(Boolean).join(' · ')
}

function fitsDescription(fits) {
  const { bits, channels, cfa, flags, band, order } = fits
  const layout = channels === 3 && !band ? (flags & 8 ? 'RGB (assumed)' : 'RGB')
    : ['Monochrome', 'RGGB', 'GRBG', 'GBRG', 'BGGR'][cfa]
  const rows = (order ? order === 2 : flags & 2) ? 'Bottom-up' : 'Top-down'
  return [fitsLocation(fits), `${bits}-bit ${flags & 1 ? 'float ' : ''}${layout}`,
    rows + (order ? ' (selected)' : flags & 4 ? ' (assumed)' : ''), flags & 48 && 'Checksum verified',
    'Automatic display stretch', cfa && 'Uncalibrated color'].filter(Boolean).join(' · ')
}

function crawDescription({ channels, bits, codec }) {
  const names = ['', 'Balanced', 'Live v1', 'Live', 'Compact', 'Dense', 'Live VL (lossy)']
  return `${names[codec]} · ${bits}-bit ${channels === 3 ? 'linear RGB' : 'Bayer'}`
}

function cineformPhase({ bits, phase, flags }) {
  const bayer = ['RGGB', 'GRBG', 'GBRG', 'BGGR'][phase]
  return `${bits}-bit ${bayer}${flags & 4 ? ' (inferred)' : ''}`
}

function cineformDescription(info) {
  const { type, flags } = info
  const response = flags & 1 ? 'Encoding preset already applied'
    : flags & 16 ? 'Base-90 log (assumed)' : 'Base-90 log'
  const details = [cineformPhase(info), response,
    flags & 2 ? 'Estimated white balance' : 'AVI white balance']
  if (type === 2) details.push('Paired exposures')
  if (flags & 8) details.push('Dimensions from AVI')
  return details.join(' · ')
}

function motionRole(flags) {
  return [flags & 16 && 'Reference exposure', flags & 32 && 'HDR exposure'].filter(Boolean).join(' · ')
}

function motionDescription({ version, codec, bits, flags }) {
  const names = [`RAW${bits}`, `Zstandard RAW${bits}`, 'V8', 'P4', 'BITNZPACK', 'BITNZPACK 2', 'Block compression (6)', 'Tile compression (7)']
  const details = [version ? `v${version}` : 'ZIP', names[codec]]
  if (flags & 4) details.push(flags & 8 ? 'HDR stack' : 'Photo stack', motionRole(flags))
  if (flags & 1) details.push('Binned')
  if (flags & 2) details.push('The recorder labelled this P4 frame as V8.')
  if (flags & 64) details.push('The recorder labelled this RAW16 frame as RAW10.')
  if (flags & 128) details.push('This recorder did not label individual HDR exposures.')
  if ((version === 1 && codec < 2) || (!version && !(flags & 4))) {
    details.push('Blood preserves the recorded values. Early recorders could lose detail when cropping or binning.')
  }
  return details.filter(Boolean).join(' · ')
}

export function information(photo, remove, copy, copyFrame, loadPreview) {
  const box = dialog('Photo information', '<strong id="photo-name"></strong><dl></dl><div class="buttons"><button id="delete" class="danger">Remove from library</button></div>')
  $('photo-name').textContent = photo.name
  const { frame, frames, modules } = photo.meta || {}
  const values = {
    Source: photo.sample ? 'AI-generated sample' : 'Local import',
    Dimensions: `${photo.width} × ${photo.height}`,
    'RAW decoder': photo.meta?.decoder === 'Browser' ? null : photo.meta?.decoder,
    'Development version': photo.meta?.decoder === 'Blood' ? `Blood ${photo.meta.revision}` : null,
    'Recording files': photo.meta?.parts,
    'Packed RAW': photo.meta?.zcr1Packed ? '12-bit · The recorder omits the bit shift. Blood uses levels 0–4095.' : null,
    RawUSB: photo.meta?.sonyMode1 ? 'Mode 1 · The recorder labels this 2016 × 574 frame as 4K. Blood uses the active 1996 columns and the recorded 12-bit values in bits 2–13.' : null,
    CRAW: photo.meta?.craw ? crawDescription(photo.meta.craw) : null,
    'CineForm RAW': photo.meta?.cfhd ? cineformDescription(photo.meta.cfhd) : null,
    MotionCam: photo.meta?.motion ? motionDescription(photo.meta.motion) : null,
    SER: photo.meta?.ser ? serDescription(photo.meta.ser) : null,
    FITS: photo.meta?.fits ? fitsDescription(photo.meta.fits) : null,
    'Frame time (UTC)': photo.meta?.ser?.utc,
    Recovery: photo.meta?.craw?.recovered ? 'Interrupted recording. Only complete frames before the break are available.' : null,
    'Camera module': modules ? moduleLabel(modules[frame ?? 0], frame ?? 0) : null,
    [`${photo.meta?.sequence ?? 'Burst'} frame`]: frames > 1 && !modules ? `${frame + 1} of ${frames}` : null,
    Camera: exif(photo.meta).join(' · '),
    Rating: photo.rating ? `${photo.rating} / 5` : 'Unrated',
    Flag: photo.flag === 1 ? 'Pick' : photo.flag === -1 ? 'Rejected' : 'None',
  }
  for (const [key, value] of Object.entries(values)) {
    if (value) box.querySelector('dl').append(el('dt', '', key), el('dd', '', value))
  }
  if (copy) {
    const action = el('button', 'outlined', 'Create Blood copy')
    action.onclick = () => { box.close(); copy(photo) }
    box.querySelector('dl').after(el('p', '', 'Try the latest Blood rendering on a separate copy with your history and snapshots. Color and framing may change.'), action)
  }
  if (frames > 1 || photo.meta?.ser?.orders === 3 || (photo.meta?.fits?.flags & 12)) framePicker(box, photo, copyFrame, loadPreview)
  on('delete', () => remove(photo))
}

function download(file) {
  const link = el('a')
  link.download = file.name
  link.href = URL.createObjectURL(file)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  notify(`Exported ${file.name}`)
}

function showExportImage(box, file, touch) {
  // A real image exposes the browser's press-and-hold menu on LAN HTTP.
  // Use the finished export at the requested resolution.
  const image = el('img')
  image.id = 'export-image'
  image.alt = file.name
  const url = URL.createObjectURL(file)
  image.src = url
  const hint = el('p', 'save-hint')
  const actions = el('div', 'buttons destinations')
  const save = el('button', 'outlined', touch ? 'Save to Files' : 'Download')
  save.onclick = () => download(file)
  const action = el('button', 'primary')
  actions.append(save, action)
  box.querySelector('.dialog-body').replaceChildren(image, hint, actions)
  box.addEventListener('close', () => {
    URL.revokeObjectURL(url)
    image.removeAttribute('src')
    save.onclick = action.onclick = null
  }, { once: true })

  function imageMenu() {
    hint.textContent = touch
      ? 'Touch and hold the photo, then choose Save to Photos or Save Image.'
      : 'Right-click the image to save it, or download the file.'
    action.textContent = 'Done'
    action.onclick = () => box.close()
  }
  const data = { files: [file] }
  try {
    if (!navigator.share || !navigator.canShare?.(data)) return imageMenu()
  } catch { return imageMenu() }

  // Rendering can outlast the initial tap's user activation. Share from
  // a fresh tap, with only the image file so iOS can offer Save Image.
  hint.textContent = touch
    ? 'Tap Share and choose Save Image, or touch and hold the photo.'
    : 'Choose Share to open the system sharing menu.'
  action.textContent = 'Share'
  action.onclick = async () => {
    try {
      await navigator.share(data)
    } catch (error) {
      if (error.name !== 'AbortError') imageMenu()
    }
  }
}

export function exportDialog(photo, edit) {
  const touch = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches
  const offerImage = touch || (typeof navigator.share === 'function' && typeof navigator.canShare === 'function')
  const dialogEl = dialog('Export photo', `
    <div class="export-preview"><img alt=""><div><strong></strong><p id="output-size"></p></div></div>
    <form id="output"><label>File name<input id="output-name" maxlength="120" required></label>
    <label>Format<select id="format"><option>JPEG</option><option>PNG</option><option>WebP</option></select></label>
    <label id="quality-row">Quality<input id="quality" type="range" min="1" max="100"><output id="percent"></output></label>
    <label>Size<select id="size"><option value="0">Full resolution</option><option value="3840">3840 px long edge</option>
      <option value="2048">2048 px long edge</option><option value="1200">1200 px long edge</option>
      <option value="custom">Custom long edge</option></select></label>
    <label id="custom-row" hidden>Long edge (px)<input id="long-edge" type="number" min="1" value="1080" disabled></label>
    <p>sRGB · 8-bit · No metadata</p>
    <p id="format-limit" role="status" hidden>WebP supports up to 16383 pixels per side. Choose JPEG, PNG or a smaller size.</p>
    ${offerImage ? `<div class="buttons destinations">
      <button id="download" class="outlined">${touch ? 'Save to Files' : 'Download'}</button>
      <button id="photos" class="primary">${touch ? 'Save to Photos' : 'Share image'}</button></div>`
      : '<div class="buttons"><button type="button" id="cancel">Cancel</button><button id="download" class="primary">Export photo</button></div>'}
    </form>`)
  dialogEl.querySelector('img').src = photo.thumb
  dialogEl.querySelector('strong').textContent = photo.name
  $('output-name').value = photo.name.replace(/\.[^.]+$/, '') + '-edit'
  $('format').value = settings.get('format') || 'JPEG'
  $('quality').value = settings.get('quality') || 92
  const maxEdge = () => ($('size').value === 'custom' ? +$('long-edge').value : +$('size').value) || Infinity
  function update() {
    const custom = $('size').value === 'custom'
    show('quality-row', $('format').value !== 'PNG')
    show('custom-row', custom)
    $('long-edge').disabled = !custom
    $('percent').textContent = $('quality').value + '%'
    const dims = geometry(photo, edit, maxEdge())
    $('output-size').textContent = `${dims.width} × ${dims.height} px`
    const tooWide = $('format').value === 'WebP' && Math.max(dims.width, dims.height) > 16383
    show('format-limit', tooWide)
    $('download').disabled = tooWide
    if (offerImage) $('photos').disabled = tooWide
  }
  $('output').oninput = update
  update()
  if (!offerImage) on('cancel', () => dialogEl.close())
  $('output').onsubmit = async event => {
    event.preventDefault()
    const format = $('format').value.toLowerCase()
    const name = $('output-name').value.trim().replace(/[\\/:*?"<>|]/g, '_')
    const quality = +$('quality').value
    if (!name) return notify('Enter a file name')
    settings.set('format', $('format').value)
    settings.set('quality', quality)
    const filename = `${name}.${format === 'jpeg' ? 'jpg' : format}`
    const job = run('exportPhoto', { edit, type: 'image/' + format, quality: quality / 100, maxEdge: maxEdge() })
    let status
    if (event.submitter?.id === 'photos') {
      dialog(event.submitter.textContent, '<p role="status">Preparing photo…</p>')
      status = dialogEl.querySelector('[role=status]')
    } else {
      dialogEl.close()
      notify('Exporting photo…', 0)
    }
    try {
      const { blob } = await job
      if (status && (!dialogEl.open || !status.isConnected)) return
      const file = new File([blob], filename, { type: blob.type })
      if (status) showExportImage(dialogEl, file, touch)
      else download(file)
    } catch (error) {
      if (status) status.textContent = error.message
      else notify(error.message)
    }
  }
}
