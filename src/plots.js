import { $, all } from './ui.js'

function grid(canvas, steps) {
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, width, height)
  ctx.beginPath()
  for (let i = 1; i < steps; i++) {
    ctx.moveTo(i * width / steps, 0)
    ctx.lineTo(i * width / steps, height)
    ctx.moveTo(0, i * height / steps)
    ctx.lineTo(width, i * height / steps)
  }
  ctx.strokeStyle = '#ffffff1f'
  ctx.lineWidth = 1.5
  ctx.stroke()
  return ctx
}

const colors = ['#fc4655', '#45dc82', '#478aff', '#b8bdc6']
export function drawHistogram(bins, channel) {
  if (!bins) return
  const canvas = $('hist')
  const { width, height } = canvas
  const ctx = grid(canvas, 4)
  const levels = []
  for (let i = 0; i < 1024; i++) {
    const a = i % 256 ? bins[i - 1] : bins[i]
    const b = i % 256 === 255 ? bins[i] : bins[i + 1]
    levels.push((a + 2 * bins[i] + b) / 4)
  }
  const channels = channel === 0 ? [0, 1, 2] : [channel - 1]
  const max = Math.max(1, ...channels.map(c => Math.max(...levels.slice(c * 256 + 2, c * 256 + 254))))
  ctx.globalCompositeOperation = 'screen'
  for (const c of channels) {
    ctx.beginPath()
    ctx.moveTo(0, height)
    for (let i = 0; i < 256; i++) {
      const y = height * (1 - .95 * (levels[c * 256 + i] / max) ** .65)
      ctx.lineTo(i * width / 255, y)
    }
    ctx.lineTo(width, height)
    ctx.fillStyle = colors[c] + '90'
    ctx.fill()
    ctx.strokeStyle = colors[c]
    ctx.lineWidth = 1.8
    ctx.stroke()
  }
}

export function drawCurve(points) {
  const canvas = $('curve')
  const ctx = grid(canvas, 4)
  const size = canvas.width
  ctx.beginPath()
  points.forEach((y, i) => ctx.lineTo(i * size / 4, (1 - y) * size))
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--accent').trim()
  ctx.lineWidth = 4
  ctx.stroke()
  points.forEach((y, i) => {
    ctx.beginPath()
    ctx.arc(i * size / 4, (1 - y) * size, 9, 0, Math.PI * 2)
    ctx.fillStyle = 'white'
    ctx.fill()
  })
}

export function drawScopes() {
  if ($('scopes').hidden || $('dock').hidden) return
  const source = $('preview')
  const small = new OffscreenCanvas(360, 240)
  const ctx = small.getContext('2d')
  ctx.drawImage(source, 0, 0, 360, 240)
  const data = ctx.getImageData(0, 0, 360, 240).data
  const [wave, parade, vector] = [...all('#scopes canvas')].map(c => grid(c, 4))
  wave.fillStyle = '#dddfff2b'
  vector.fillStyle = '#83e8ff35'
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const x = (i / 4) % 360, y = data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722
    wave.fillRect(x, 129 - y * .5, 1, 1)
    vector.fillRect(180 + (data[i + 2] - y) * .48, 65 - (data[i] - y) * .34, 1, 1)
  }
  for (let c = 0; c < 3; c++) {
    parade.fillStyle = colors[c] + '1a'
    for (let i = c; i < data.length; i += 4) {
      if (!data[i - c + 3]) continue
      parade.fillRect(c * 120 + Math.floor(i / 12) % 120, 129 - data[i] * .5, 1, 1)
    }
  }
}
