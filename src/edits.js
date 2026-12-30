// The first 16 floats are followed by the five curve ordinates in grade().
export const keys = [
  'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
  'temperature', 'tint', 'vibrance', 'saturation', 'fade', 'shadowHue',
  'shadowAmount', 'highlightHue', 'highlightAmount', 'opacity',
]

export const neutral = {
  ...Object.fromEntries(keys.map(key => [key, 0])),
  shadowHue: 220, highlightHue: 40, opacity: 100,
  curve: [0, .25, .5, .75, 1], enabled: true,
  mask: 0, centerX: 50, centerY: 50, radius: 45, feather: 50, angle: 0, invert: false,
}

export const presets = {
  Original: {},
  Alpine: { exposure: .2, contrast: 14, highlights: -24, shadows: 20, whites: 6, blacks: -8, temperature: 6, vibrance: 22, saturation: 4 },
  'Golden Hour': { temperature: 38, tint: 7, exposure: .25, highlights: -26, shadows: 12, highlightAmount: 42, vibrance: 20, fade: 22 },
  'Cool Mist': { temperature: -29, shadows: 30, contrast: -12, fade: 25, saturation: -16, shadowHue: 185, shadowAmount: 40 },
  'Faded Film': { fade: 65, blacks: -8, shadows: 12, temperature: 16, tint: 9, saturation: -24, highlights: -30 },
  Mono: { saturation: -100, contrast: 30, highlights: -30, blacks: -12, exposure: .1 },
}

export function newNode(name = 'Base', preset = 'Original') {
  return { ...structuredClone(neutral), ...presets[preset], name, preset }
}

export function initialEdit(preset) {
  return { nodes: [newNode('Base', preset)], rotation: 0, crop: [0, 0, 1, 1], vignette: 0, grain: 0 }
}

export function pack(node) {
  return [...keys.map(key => node[key]), ...node.curve]
}

export function geometry({ width, height }, { rotation, crop }, maxEdge = Infinity) {
  const w = rotation % 2 ? height : width
  const h = rotation % 2 ? width : height
  const x = Math.round(w * crop[0])
  const y = Math.round(h * crop[1])
  const cw = Math.max(1, Math.min(w - x, Math.round(w * crop[2])))
  const ch = Math.max(1, Math.min(h - y, Math.round(h * crop[3])))
  const scale = Math.min(1, maxEdge / Math.max(cw, ch))
  return { x, y, w, h, cw, ch, width: Math.max(1, Math.round(cw * scale)), height: Math.max(1, Math.round(ch * scale)) }
}

export function rotate(edit) {
  const [x, y, w, h] = edit.crop
  edit.crop = [1 - y - h, x, h, w]
  edit.rotation = (edit.rotation + 1) % 4
  for (const node of edit.nodes) {
    if (!node.mask) continue
    const x = node.centerX
    node.centerX = 100 - node.centerY
    node.centerY = x
    node.angle = (node.angle + 90) % 360
  }
}

export function addHistory(photo, label, edit) {
  const history = photo.history.slice(0, photo.cursor + 1)
  if (JSON.stringify(history.at(-1).edit) === JSON.stringify(edit)) return false
  history.push({ label, edit: structuredClone(edit) })
  photo.history = history.slice(-60)
  photo.cursor = photo.history.length - 1
  return true
}
