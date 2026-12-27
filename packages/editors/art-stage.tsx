import { useContext, useEffect, useRef, useState } from 'react'
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { AssetContext, drawScene, IconButton } from '../ui/widgets.tsx'
import { artScene, type Subject } from '../renderer/art-scene.ts'
import { report } from '../core/store.ts'

const initial = { yaw: 0.62, pitch: 0.38, zoom: 1 }
export function ArtStage({ subject, select }: { subject: Subject; select?: (index: number) => void }) {
  const assets = useContext(AssetContext)
  const ref = useRef<HTMLCanvasElement>(null)
  const [view, move] = useState(initial)
  const drag = useRef<{ x: number; y: number; view: typeof initial }>(null)
  const pick = useRef<(x: number, y: number) => void>(null)
  function zoom(factor: number) {
    move((v) => ({ ...v, zoom: Math.max(0.25, Math.min(12, v.zoom * factor)) }))
  }
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d')!
    const { width, height } = canvas
    const stage = artScene(assets, subject, view.yaw, view.pitch, view.zoom, width / height)
    if (!stage) {
      ctx.clearRect(0, 0, width, height)
      return
    }
    let live = true,
      gl: HTMLCanvasElement | undefined
    const selection = 'mesh' in subject ? subject.selection : undefined
    const points = stage.vertices.map((p) => ({
      x: ((p.x + 1) * width) / 2,
      y: ((1 - p.y) * height) / 2,
      z: p.z,
    }))
    function redraw() {
      if (!live || !stage) return
      gl = drawScene(canvas, stage.scene, stage.camera)
      if (selection?.kind === 'vertex' || 'actor' in subject) {
        points.forEach((p, i) => {
          ctx.fillStyle = !selection ? '#ffb244bb' : selection.index === i ? '#ff9b31' : '#d3e6ff99'
          ctx.beginPath()
          ctx.arc(p.x, p.y, selection?.index === i ? 8 : 3.25, 0, Math.PI * 2)
          ctx.fill()
        })
      } else if (selection?.kind === 'face' && 'mesh' in subject) {
        const { a, b, c } = subject.mesh.faces[selection.index]
        ctx.strokeStyle = '#ffaf61'
        ctx.lineWidth = 4
        ctx.beginPath()
        for (const i of [a, b, c]) ctx.lineTo(points[i].x, points[i].y)
        ctx.closePath()
        ctx.stroke()
      }
    }
    assets.ready
      .then(() => {
        if (!live) return
        redraw()
        canvas.addEventListener('contextrestored', redraw)
        gl?.addEventListener('webglcontextrestored', redraw)
      })
      .catch(report)
    pick.current = (x, y) => {
      const face = stage.face(x * 2 - 1, 1 - y * 2)
      if (selection?.kind === 'face' && face != null) select?.(face)
      if (selection?.kind === 'vertex') {
        let nearest = 22,
          depth = Infinity,
          chosen = -1
        points.forEach((p, i) => {
          const distance = Math.hypot(p.x - x * width, p.y - y * height)
          if (distance < nearest || (distance === nearest && p.z < depth)) {
            nearest = distance
            depth = p.z
            chosen = i
          }
        })
        if (chosen !== -1) select?.(chosen)
      }
    }
    return () => {
      live = false
      pick.current = null
      canvas.removeEventListener('contextrestored', redraw)
      gl?.removeEventListener('webglcontextrestored', redraw)
      stage.dispose()
    }
  }, [assets, view, subject, select])
  return (
    <div className="artStage">
      <canvas
        aria-label="Tile preview"
        ref={ref}
        width={800}
        height={650}
        onWheel={(e) => zoom(e.deltaY > 0 ? 0.88 : 1 / 0.88)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY, view }
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (!start) return
          const dx = e.clientX - start.x,
            dy = e.clientY - start.y
          if (Math.hypot(dx, dy) > 3)
            move({
              ...start.view,
              yaw: start.view.yaw - dx * 0.014,
              pitch: Math.min(1.55, Math.max(-1.55, start.view.pitch + dy * 0.014)),
            })
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerUp={(e) => {
          const start = drag.current
          drag.current = null
          if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 3) return
          const b = e.currentTarget.getBoundingClientRect()
          const { width, height } = e.currentTarget
          const scale = Math.min(b.width / width, b.height / height)
          pick.current?.(
            0.5 + (e.clientX - b.left - b.width / 2) / (width * scale),
            0.5 + (e.clientY - b.top - b.height / 2) / (height * scale),
          )
        }}
      />
      <div className="artRow">
        <small>Drag to orbit · 128 units per tile</small>
        <span className="right" />
        <IconButton title="Zoom out" click={() => zoom(0.8)}>
          <ZoomOut />
        </IconButton>
        <IconButton title="Zoom in" click={() => zoom(1.25)}>
          <ZoomIn />
        </IconButton>
        <IconButton title="Reset view" click={() => move(initial)}>
          <RotateCcw />
        </IconButton>
      </div>
    </div>
  )
}
