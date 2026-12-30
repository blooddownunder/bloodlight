import { createElement, Plus, LayoutGrid, SlidersHorizontal, Undo2, Redo2, Settings, ArrowUpFromLine,
  ChevronDown, ChevronLeft, ChevronRight, History, Image, Flag, Info, ChevronsLeftRight, PanelLeft, PanelRight,
  Minus, Crop, RotateCw, Columns2, Eye, EyeOff, Maximize, Minimize, TriangleAlert, ChartSpline, Blend, Focus,
  RotateCcw, Sun, Sparkles, Droplets, GalleryHorizontal, Workflow, ChartNoAxesColumn, Star, Trash2, X,
  ArrowRight, FlagOff, Camera, CircleDashed } from 'lucide'

const icons = { Plus, LayoutGrid, SlidersHorizontal, Undo2, Redo2, Settings, ArrowUpFromLine,
  ChevronDown, ChevronLeft, ChevronRight, History, Image, Flag, Info, ChevronsLeftRight, PanelLeft, PanelRight,
  Minus, Crop, RotateCw, Columns2, Eye, EyeOff, Maximize, Minimize, TriangleAlert, ChartSpline, Blend, Focus,
  RotateCcw, Sun, Sparkles, Droplets, GalleryHorizontal, Workflow, ChartNoAxesColumn, Star, Trash2, X,
  ArrowRight, FlagOff, Camera, CircleDashed }

export const $ = id => document.getElementById(id)
export const all = selector => document.querySelectorAll(selector)
export const on = (id, click) => { $(id).onclick = click }
export const show = (id, visible) => { $(id).hidden = !visible }
export const active = (el, yes) => {
  el.classList.toggle('active', yes)
  el.setAttribute('aria-pressed', String(yes))
}
export function icon(name) {
  return createElement(icons[name], { 'aria-hidden': 'true', 'stroke-width': 1.7 })
}
export function el(tag, className = '', text = '') {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = text
  return element
}
export function button(title, symbol, click, label = '') {
  const btn = el('button')
  btn.title = title
  btn.ariaLabel = title
  btn.onclick = click
  if (symbol) btn.append(icon(symbol))
  if (label) btn.append(el('span', '', label))
  return btn
}

let toastTimer
export function notify(message, timeout = 3000) {
  clearTimeout(toastTimer)
  $('toast').textContent = message
  show('toast', true)
  if (timeout) toastTimer = setTimeout(() => show('toast', false), timeout)
}

export function dialog(title, markup) {
  const box = $('dialog')
  box.innerHTML = `<div class="dialog-head"><h2></h2></div><div class="dialog-body">${markup}</div>`
  box.querySelector('h2').textContent = title
  box.firstElementChild.append(button('Close', 'X', () => box.close()))
  box.onclick = event => { if (event.target === box) box.close() }
  if (!box.open) box.showModal()
  return box
}

export function askName(title, suggestion, callback) {
  const box = dialog(title, `<form><input id="name" aria-label="Name" required maxlength="48">
    <div class="buttons"><button class="primary">Save</button></div></form>`)
  $('name').value = suggestion
  $('name').select()
  box.querySelector('form').onsubmit = event => {
    event.preventDefault()
    if (!$('name').value.trim()) return
    box.close()
    callback($('name').value.trim())
  }
}

export function toggleDisclosure(button, open) {
  button.setAttribute('aria-expanded', open)
  button.parentNode.nextElementSibling.hidden = !open
}
for (const item of all('[data-i]')) item.replaceWith(icon(item.dataset.i))
for (const btn of all('.disclosure')) {
  btn.onclick = () => toggleDisclosure(btn, btn.getAttribute('aria-expanded') !== 'true')
}

export function paint(canvas, bitmap) {
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  bitmap.close()
}

export function exif({ camera, focal, time, aperture, iso, arriraw, tStop } = {}) {
  return [camera, focal && `${Math.round(focal)} mm`, aperture && `${arriraw || tStop ? 'T' : 'ƒ/'}${+aperture.toFixed(1)}`,
    time && (time < 1 ? `1/${Math.round(1 / time)} s` : `${time.toFixed(1)} s`),
    iso && `${arriraw ? 'EI' : 'ISO'} ${Math.round(iso)}`].filter(Boolean)
}
