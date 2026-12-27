import { Vector3 } from 'three'
import type { Point } from '../formats/map.ts'
import type { sceneFrame, Gameplay, Leg } from '../core/gameplay.ts'
import type { Viewport } from './scene.ts'

export function directScene(
  v: Viewport,
  g: Extract<Gameplay, { kind: 'cutscene' }>,
  frame: NonNullable<ReturnType<typeof sceneFrame>>,
) {
  function position(i: number, eye: boolean) {
    const p = g.points[2 * i + (eye ? 1 : 2)]
    const height = eye ? g.shots[i].height : g.shots[i].aim
    return new Vector3(p.x + 0.5, v.land.center(p) + height / 128, -p.z - 0.5)
  }
  function blend(eye: boolean) {
    return position(frame.from, eye).lerp(position(frame.index, eye), frame.progress)
  }
  const target = blend(false)
  const shift = blend(true).sub(target)
  // Preserve the editor's orthographic projection and coverage depth.
  v.camera.zoom = Math.min(5, Math.max(0.6, 20 / Math.max(1, shift.length())))
  v.camera.updateProjectionMatrix()
  v.controls.target.copy(target)
  v.camera.position.copy(target).add(shift.setLength(600))
  v.controls.update()
  v.cameraChanged()
}

// Draw over the viewport in CSS pixels so numbers and arrows stay legible at every zoom.
export function markGameplay(
  canvas: HTMLCanvasElement,
  v: Viewport,
  g: Gameplay,
  active: number,
  legs: Leg[],
) {
  const w = v.canvas.clientWidth,
    h = v.canvas.clientHeight
  const ratio = Math.min(2, devicePixelRatio)
  canvas.width = Math.round(w * ratio)
  canvas.height = Math.round(h * ratio)
  const ctx = canvas.getContext('2d')!
  ctx.scale(ratio, ratio)
  function screen(p: Point) {
    const c = new Vector3(p.x + 0.5, v.land.center(p) + 0.1, -p.z - 0.5).project(v.camera)
    return { x: ((1 + c.x) * w) / 2, y: ((1 - c.y) * h) / 2 }
  }
  function line(points: Point[], color: string, reverse = false) {
    if (points.length < 2 || points.some((p) => p.level !== v.level)) return
    const path = points.map(screen)
    ctx.beginPath()
    for (const p of path) ctx.lineTo(p.x, p.y)
    ctx.lineJoin = 'round'
    ctx.lineWidth = 5
    ctx.strokeStyle = '#0d1d28'
    ctx.stroke()
    ctx.lineWidth = 2.5
    ctx.strokeStyle = color
    ctx.stroke()
    const mid = Math.floor(path.length / 2)
    const a = path[mid - 1],
      b = path[mid],
      c = path.length % 2 ? path[mid + 1] : b
    const x = c === b ? (a.x + b.x) / 2 : b.x
    const y = c === b ? (a.y + b.y) / 2 : b.y
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(Math.atan2(c.y - a.y, c.x - a.x))
    for (const sign of reverse ? [1, -1] : [1]) {
      ctx.beginPath()
      ctx.moveTo(sign * (reverse ? 10 : 6), 0)
      ctx.lineTo(sign * (reverse ? 1 : -5), -6)
      ctx.lineTo(sign * (reverse ? 1 : -5), 6)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }
    ctx.restore()
  }
  const pts = g.points
  const cyan = '#71e5f7',
    gold = '#ffb363'
  if (g.kind === 'patrol') {
    for (const leg of legs)
      if (g.mode !== 'reverse' || leg.from < leg.to)
        line(leg.path, leg.error ? '#ff7366' : cyan, g.mode === 'reverse')
  } else if (g.kind === 'course') {
    for (let i = 1; i < Math.min(pts.length, g.checkpoints + 2); i++) line([pts[i - 1], pts[i]], cyan)
  } else {
    for (let i = g.kind === 'travel' ? 0 : 1; i + 1 < pts.length; i += 2) line([pts[i], pts[i + 1]], cyan)
  }
  ctx.font = 'bold 12px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  pts.forEach((p, i) => {
    if (p.level !== v.level) return
    const { x, y } = screen(p)
    const text =
      g.kind === 'travel'
        ? ['A', 'a', 'B', 'b'][i]
        : g.kind === 'cutscene'
          ? i === 0
            ? 'N'
            : (i % 2 ? 'C' : 'L') + Math.ceil(i / 2)
          : g.kind === 'course'
            ? i === 0
              ? 'S'
              : i <= g.checkpoints
                ? i + ''
                : i === g.checkpoints + 1
                  ? 'F'
                  : 'R'
            : String(i + 1)
    ctx.beginPath()
    ctx.arc(x, y, text.length === 1 ? 10 : 12, 0, 2 * Math.PI)
    ctx.fillStyle = '#11232f'
    ctx.fill()
    ctx.strokeStyle = ctx.fillStyle = i === active ? gold : cyan
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillText(text, x, y + 1)
  })
}
