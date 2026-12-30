import { $, on, show, active, icon } from './ui.js'

let dimensions, zoom = 0, offset = [0, 0], fit = 1
let mode = '', split = .5, box, gesture
const stage = $('stage')
const frame = $('frame')
export const comparing = () => !!mode
export const cropping = () => !!box
export const uncropped = [0, 0, 1, 1]

export function layout() {
  if (!dimensions || !stage.clientWidth) return
  const pad = stage.clientWidth > 600 ? 40 : 20
  const { width, height } = dimensions
  fit = Math.max(.001, Math.min((stage.clientWidth - pad) / width, (stage.clientHeight - pad) / height, 1))
  const w = width * (zoom || fit), h = height * (zoom || fit)
  const dx = Math.max(0, (w - stage.clientWidth) / 2)
  const dy = Math.max(0, (h - stage.clientHeight) / 2)
  offset = [clamp(offset[0], -dx, dx), clamp(offset[1], -dy, dy)]
  Object.assign(frame.style, { width: `${w}px`, height: `${h}px`,
    transform: `translate(${offset[0]}px,${offset[1]}px)` })
  $('zoom').textContent = zoom ? `${Math.round(zoom * 100)}%` : 'Fit'
  stage.classList.toggle('zoomed', !!zoom)
}
function clamp(n, low, high) { return Math.min(high, Math.max(low, n)) }
export function setDimensions(dims) {
  dimensions = dims
  layout()
}
export function resetView() {
  zoom = 0
  offset = [0, 0]
  mode = ''
  box = null
  show('crop-box', false)
  show('crop-tools', false)
  show('tools', true)
  updateSplit()
  layout()
}
function updateSplit() {
  show('original', !!mode)
  show('wipe', mode === 'compare')
  show('after-tag', mode === 'compare')
  show('before-tag', !!mode)
  $('original').style.clipPath = mode === 'compare' ? `inset(0 ${100 - split * 100}% 0 0)` : ''
  $('wipe').style.left = split * 100 + '%'
  active($('compare'), mode === 'compare')
  active($('before'), mode === 'before')
}

function paintBox() {
  const [x, y, w, h] = box
  Object.assign($('crop-box').style, {
    left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`,
  })
}
function ratio() {
  return Number($('aspect').value) * dimensions.height / dimensions.width
}

export function initViewport(getEdit, render, commit) {
  new ResizeObserver(layout).observe(stage)
  for (const id of ['compare', 'before']) on(id, () => {
    mode = mode === id ? '' : id
    updateSplit()
    render()
  })
  const scale = factor => {
    if (box) return
    zoom = clamp((zoom || fit) * factor, Math.min(fit, .05), 5)
    if (zoom <= fit) zoom = 0
    layout()
  }
  on('plus', () => scale(1.3))
  on('minus', () => scale(1 / 1.3))
  on('zoom', () => { zoom = zoom ? 0 : 1; layout() })
  stage.ondblclick = () => { if (!box) $('zoom').click() }
  stage.onwheel = e => { e.preventDefault(); scale(e.deltaY < 0 ? 1.15 : 1 / 1.15) }
  on('crop', () => {
    resetView()
    box = [...getEdit().crop]
    $('aspect').value = '0'
    show('tools', false)
    show('crop-tools', true)
    show('crop-box', true)
    paintBox()
    render()
  })
  on('uncrop', () => {
    box = [...uncropped]
    $('aspect').value = '0'
    paintBox()
  })
  $('aspect').onchange = () => {
    const k = ratio()
    if (!k) return
    const w = Math.min(1, k), h = Math.min(1, 1 / k)
    box = [(1 - w) / 2, (1 - h) / 2, w, h]
    paintBox()
  }
  on('cancel-crop', () => { resetView(); render() })
  on('apply-crop', () => {
    getEdit().crop = box
    resetView()
    commit('Crop')
  })
  frame.onpointerdown = e => {
    const action = e.target.dataset.corner || (box ? 'move' : e.target.closest('#wipe') ? 'wipe' : 'pan')
    gesture = { action, x: e.clientX, y: e.clientY, offset, box }
    frame.setPointerCapture(e.pointerId)
  }
  frame.onlostpointercapture = () => { gesture = null }
  frame.onpointermove = e => {
    if (!gesture) return
    const { action } = gesture
    let dx = e.clientX - gesture.x, dy = e.clientY - gesture.y
    if (action === 'pan') {
      offset = [gesture.offset[0] + dx, gesture.offset[1] + dy]
      layout()
    } else if (action === 'wipe') {
      split = clamp((e.clientX - frame.getBoundingClientRect().left) / frame.clientWidth, .02, .98)
      updateSplit()
    } else if (box) {
      dx /= frame.clientWidth
      dy /= frame.clientHeight
      const [x, y, w, h] = gesture.box
      if (action === 'move') {
        box = [clamp(x + dx, 0, 1 - w), clamp(y + dy, 0, 1 - h), w, h]
      } else {
        const left = action.includes('w'), top = action.includes('n')
        const maxW = left ? x + w : 1 - x, maxH = top ? y + h : 1 - y
        let nw = clamp(w + (left ? -dx : dx), .05, maxW)
        let nh = clamp(h + (top ? -dy : dy), .05, maxH)
        const k = ratio()
        if (k) {
          nw = Math.min(maxH * k, maxW, Math.abs(dx) > Math.abs(dy) ? nw : nh * k)
          nh = nw / k
        }
        box = [left ? x + w - nw : x, top ? y + h - nh : y, nw, nh]
      }
      paintBox()
    }
  }
  for (const side of ['left', 'right']) on('toggle-' + side, () => {
    if (matchMedia('(max-width: 850px)').matches) {
      const key = 'open-' + side
      const open = !document.body.classList.contains(key)
      document.body.classList.remove('open-right', 'open-left')
      document.body.classList.toggle(key, open)
    } else $('workspace').classList.toggle('hide-' + side)
  })
  stage.addEventListener('pointerdown', () => {
    if (!matchMedia('(max-width: 600px) and (orientation: portrait)').matches) {
      document.body.classList.remove('open-right', 'open-left')
    }
  })
  on('maximize', () => {
    const focus = $('workspace').classList.toggle('focus')
    $('maximize').replaceChildren(icon(focus ? 'Minimize' : 'Maximize'))
  })
}
