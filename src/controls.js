import { $, all, el, active } from './ui.js'
import { drawCurve } from './plots.js'
import { neutral } from './edits.js'

const labels = {
  exposure: 'Exposure', contrast: 'Contrast', highlights: 'Highlights', shadows: 'Shadows',
  whites: 'Whites', blacks: 'Blacks', temperature: 'Temperature', tint: 'Tint',
  vibrance: 'Vibrance', saturation: 'Saturation', shadowHue: 'Shadow hue', shadowAmount: 'Shadow intensity',
  highlightHue: 'Highlight hue', highlightAmount: 'Highlight intensity', fade: 'Fade', grain: 'Grain',
  vignette: 'Vignette', opacity: 'Node opacity',
  centerX: 'Center X', centerY: 'Center Y', radius: 'Radius', feather: 'Feather', angle: 'Angle',
}
const entries = []

function slider(parent, key, min = -100, max = 100, step = 1, label = labels[key]) {
  const row = el('label', 'slider')
  const range = el('input', key)
  range.id = key
  range.type = 'range'
  range.min = min
  range.max = max
  range.step = step
  range.ariaLabel = label
  const value = el('output')
  const title = el('span', '', label)
  row.append(title, value, range)
  row.title = `Double-click to reset ${label.toLowerCase()}`
  $(parent).append(row)
  entries.push({ key, range, value, label, min, max, row })
}

function read(edit, node, key) {
  if (key.startsWith('point')) return node.curve[+key.at(-1)] * 100
  if (key === 'vignette' || key === 'grain') return edit[key]
  return node[key] ?? neutral[key]
}
function display(entry, number) {
  const { value, range, key, min, max } = entry
  const n = key === 'exposure' ? number.toFixed(2) : Math.round(number)
  value.textContent = (number > 0 && min < 0 ? '+' : '') + n + (key.endsWith('Hue') ? '°' : '')
  range.value = number
  const pos = 100 * (number - min) / (max - min)
  const center = min < 0 ? 50 : 0
  range.style.setProperty('--from', `${Math.min(center, pos)}%`)
  range.style.setProperty('--to', `${Math.max(center, pos)}%`)
}

export function syncControls(edit, index) {
  const node = edit.nodes[index]
  for (const entry of entries) display(entry, read(edit, node, entry.key))
  $('mask').value = node.mask || 0
  $('invert').checked = !!node.invert
  $('mask-controls').hidden = $('invert-row').hidden = !node.mask
  $('angle').parentNode.hidden = node.mask !== 1
  $('radius').parentNode.hidden = node.mask !== 2
  drawCurve(node.curve)
}

export function initControls(getEdit, getNode, input, commit) {
  slider('light-controls', 'exposure', -5, 5, .05)
  for (const key of ['contrast', 'highlights', 'shadows', 'whites', 'blacks']) slider('light-controls', key)
  for (const key of ['temperature', 'tint', 'vibrance', 'saturation']) slider('color-controls', key)
  for (const key of ['shadow', 'highlight']) {
    slider('grading-controls', key + 'Hue', 0, 360)
    slider('grading-controls', key + 'Amount', 0)
  }
  slider('grading-controls', 'opacity', 0)
  for (const key of ['centerX', 'centerY', 'radius', 'feather']) slider('mask-controls', key, key === 'radius' ? 1 : 0)
  slider('mask-controls', 'angle', 0, 360)
  $('mask').onchange = () => {
    getNode().mask = Number($('mask').value)
    commit(['Remove mask', 'Linear mask', 'Radial mask'][getNode().mask])
  }
  $('invert').onchange = () => {
    getNode().invert = $('invert').checked
    commit('Invert mask')
  }
  slider('effect-controls', 'fade', 0)
  slider('effect-controls', 'vignette')
  slider('effect-controls', 'grain', 0)
  for (let i = 0; i < 5; i++) slider('curve-controls', 'point' + i, 0, 100, 1, `Input ${i * 25}%`)
  for (const entry of entries) {
    const { key, range, row, label } = entry
    range.oninput = () => {
      const n = range.valueAsNumber
      const node = getNode()
      if (key === 'vignette' || key === 'grain') getEdit()[key] = n
      else {
        node.preset = null
        if (key.startsWith('point')) {
          node.curve[+key.at(-1)] = n / 100
          drawCurve(node.curve)
        } else node[key] = n
      }
      display(entry, n)
      input()
    }
    range.onchange = () => commit(key.startsWith('point') ? 'Tone curve' : label)
    row.ondblclick = () => {
      range.value = read({ vignette: 0, grain: 0 }, neutral, key)
      range.oninput()
      range.onchange()
    }
  }
  const curve = $('curve')
  let point
  curve.onpointerdown = e => {
    curve.setPointerCapture(e.pointerId)
    point = $('point' + Math.round(4 * e.offsetX / curve.clientWidth))
    curve.onpointermove(e)
  }
  curve.onpointermove = e => {
    if (!point) return
    point.value = 100 - 100 * e.offsetY / curve.clientHeight
    point.oninput()
  }
  curve.onlostpointercapture = () => {
    point?.onchange()
    point = null
  }
  for (const tab of all('[data-panel]')) tab.onclick = () => {
    for (const btn of all('[data-panel]')) {
      active(btn, btn === tab)
      $(btn.dataset.panel).hidden = btn !== tab
    }
  }
}
