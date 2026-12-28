import {
  meterRatio,
  numbered,
  orbBounds,
  type HudImage,
  type OrbView,
  type OrbState,
} from '../formats/hud.ts'
import { transparent, type Pixels } from '../formats/pixels.ts'

// Cache the unscaled frame, shared by preview and player. The art editor uses
// magenta for transparent pixels, including the margins around tiled icons.
const cache = new WeakMap<HudImage | Pixels, HTMLCanvasElement>()
export function spriteCanvas(image: HudImage | Pixels) {
  const cached = cache.get(image)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d')!
  const data = context.createImageData(image.width, image.height)
  image.pixels.forEach((c, i) => {
    if (c === transparent) return
    const offset = i * 4
    data.data[offset] = c >> 16
    data.data[offset + 1] = (c >> 8) & 255
    data.data[offset + 2] = c & 255
    data.data[offset + 3] = 255
  })
  context.putImageData(data, 0, 0)
  cache.set(image, canvas)
  return canvas
}

function compact(n: number) {
  if (Math.abs(n) < 1000) return String(n)
  for (const [factor, suffix] of [
    [1e9, 'b'],
    [1e6, 'm'],
    [1e3, 'k'],
  ] as const)
    if (Math.abs(n) >= factor) return Math.trunc(n / factor) + suffix
  return String(n)
}
export function orbNumber(orb: OrbView, state: OrbState) {
  if (!numbered(orb)) return ''
  if (orb.number === 'value') return compact(state.value)
  if (state.maximum <= 0) return '–'
  // Multiply integer metrics first so 29 out of 100 cannot round down to 28%.
  return Math.max(0, Math.min(100, Math.floor((100 * state.value) / state.maximum))) + '%'
}
export function orbText(orb: OrbView, state: OrbState) {
  const metric = orb.metric ? ' · ' + state.value + ' / ' + state.maximum : ''
  const action = orb.actions.find((a) => a.id === state.primary)
  const hint = action ? ' · ' + action.label : orb.actions.length ? ' · Right-click for options' : ''
  return (orb.tooltip || orb.name) + metric + hint + (state.active ? ' (on)' : '')
}

// Hit test the same silhouette we draw. Transparent corners must still reach the minimap.
export function orbClip(orb: OrbView) {
  const { center: x, width, height } = orbBounds(orb)
  const r = height / 2
  let path =
    'M' + x + ' 0a' + r + ' ' + r + ' 0 0 1 0 ' + height + 'a' + r + ' ' + r + ' 0 0 1 0 -' + height + 'z'
  if (numbered(orb)) {
    const l = x === r ? x : 0,
      w = x === r ? width - x : x
    path += 'M' + l + ' ' + (r - 9) + 'h' + w + 'v18h-' + w + 'z'
  }
  return 'path("' + path + '")'
}

export function paintOrb(
  canvas: HTMLCanvasElement,
  orb: OrbView,
  state: OrbState,
  icon?: HudImage | Pixels,
  hover = false,
) {
  const { width, height, center: x } = orbBounds(orb)
  const r = height / 2
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  const ratio = meterRatio(state.value, state.maximum)
  const low =
    orb.metric && orb.low > 0 && (state.maximum <= 0 || state.value * 100 <= orb.low * state.maximum)
  const rim = state.active ? orb.active : orb.border
  const text = orbNumber(orb, state)
  if (text) {
    const left = x !== r
    const start = left ? 0 : x
    const w = left ? x : width - x
    for (const [i, color] of ['#100e0c', rim, orb.background].entries()) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.roundRect(start + i, r - 9 + i, w - 2 * i, 18 - 2 * i, 6 - i)
      ctx.fill()
    }
    const tx = left ? (x - r + 2) / 2 : x + r + (width - x - r - 2) / 2
    ctx.font = 'bold 11px Arial'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = low ? '#ff6559' : ratio < 0.5 ? '#ffcc52' : '#b7f67a'
    ctx.fillText(text, tx, r + 1, w - r - 2)
  }
  function disk(radius: number, color: string | CanvasGradient) {
    ctx.beginPath()
    ctx.arc(x, r, radius, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
  }
  disk(r, '#100e0c')
  disk(r - 1, rim)
  const shade = ctx.createLinearGradient(0, 0, 0, height)
  shade.addColorStop(0, '#ffffff88')
  shade.addColorStop(0.45, '#ffffff00')
  shade.addColorStop(1, '#000000b0')
  disk(r - 1, shade)
  disk(r - 3, '#120f0c')
  disk(r - 4, orb.background)
  ctx.clip()
  if (orb.meter && orb.metric) {
    const h = (height - 8) * ratio
    ctx.fillStyle = orb.fill
    ctx.fillRect(x - r, height - 4 - h, height, h)
    if (ratio > 0 && ratio < 1) {
      ctx.fillStyle = '#ffffff47'
      ctx.fillRect(x - r, height - 4 - h, height, 1)
    }
  }
  const shine = ctx.createRadialGradient(x - r * 0.25, r * 0.5, 0, x, r, r - 3)
  shine.addColorStop(0, '#ffffff40')
  shine.addColorStop(0.6, '#ffffff00')
  shine.addColorStop(1, '#00000090')
  disk(r - 4, shine)
  if (icon) {
    const scale = (height - 9) / Math.max(icon.width, icon.height)
    const w = Math.max(1, Math.round(icon.width * scale)),
      h = Math.max(1, Math.round(icon.height * scale))
    ctx.drawImage(spriteCanvas(icon), Math.round(x - w / 2), Math.round(r - h / 2), w, h)
  }
  if (hover) disk(r - 4, '#ffffff32')
  if (state.active) {
    ctx.lineWidth = 1.5
    ctx.strokeStyle = orb.active
    ctx.beginPath()
    ctx.arc(x, r, r - 5, 0, Math.PI * 2)
    ctx.stroke()
  }
}
