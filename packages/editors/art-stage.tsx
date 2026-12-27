import { useContext, useEffect, useRef, useState, type PointerEvent } from 'react'
import { Eye, EyeOff, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { AssetContext, drawScene, IconButton } from '../ui/widgets.tsx'
import { artScene, type Subject } from '../renderer/art-scene.ts'
import { report } from '../core/store.ts'

const initial = { yaw: 0.62, pitch: 0.38, zoom: 1 }
export function labelColor(label: number) {
  return 'hsl(' + ((label * 137 + 172) % 360) + ' 85% 65%)'
}

type Point = { x: number; y: number }
function position(e: PointerEvent<HTMLCanvasElement>) {
  const b = e.currentTarget.getBoundingClientRect()
  const { width, height } = e.currentTarget
  const scale = Math.min(b.width / width, b.height / height)
  return {
    x: width / 2 + (e.clientX - b.left - b.width / 2) / scale,
    y: height / 2 + (e.clientY - b.top - b.height / 2) / scale,
  }
}

export function ArtStage({
  subject,
  select,
  selectMany,
}: {
  subject: Subject
  select?: (index: number) => void
  selectMany?: (indices: number[], toggle: boolean) => void
}) {
  const assets = useContext(AssetContext)
  const ref = useRef<HTMLCanvasElement>(null)
  const [view, move] = useState(initial)
  const [orbit, setOrbit] = useState(false)
  const [markers, showMarkers] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; view: typeof initial; start?: Point; toggle: boolean }>(null)
  const pick = useRef<(point: Point, start?: Point, toggle?: boolean) => void>(null)
  function endDrag() {
    drag.current = null
    if (box.current) box.current.hidden = true
  }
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
      if ('rig' in subject) {
        const { hidden, labels, selected } = subject.rig
        // Draw selections last so a coincident point cannot cover the ring.
        if (markers)
          for (const marked of [false, true])
            points.forEach(({ x, y }, i) => {
              if (hidden.has(i) || selected.has(i) !== marked) return
              const id = labels[i]
              ctx.beginPath()
              if (id === null) ctx.rect(x - 4, y - 4, 8, 8)
              else ctx.arc(x, y, 5, 0, Math.PI * 2)
              ctx.fillStyle = id === null ? '#212530' : labelColor(id)
              ctx.fill()
              ctx.strokeStyle = id === null ? '#e1e5ed' : '#151d25'
              ctx.lineWidth = 2
              ctx.stroke()
              if (marked) {
                ctx.beginPath()
                ctx.arc(x, y, 9, 0, Math.PI * 2)
                ctx.strokeStyle = '#ffb15c'
                ctx.lineWidth = 3
                ctx.stroke()
              }
            })
        if (stage.pivot) {
          const x = ((stage.pivot.x + 1) * width) / 2
          const y = ((1 - stage.pivot.y) * height) / 2
          ctx.beginPath()
          ctx.arc(x, y, 13, 0, 2 * Math.PI)
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            ctx.moveTo(x + dx * 6, y + dy * 6)
            ctx.lineTo(x + dx * 22, y + dy * 22)
          }
          ctx.lineWidth = 6
          ctx.strokeStyle = '#11161c'
          ctx.stroke()
          ctx.lineWidth = 3
          ctx.strokeStyle = '#fafcff'
          ctx.stroke()
        }
      } else if (selection?.kind === 'vertex' || 'actor' in subject) {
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
    pick.current = ({ x, y }, start, toggle = false) => {
      const rig = 'rig' in subject ? subject.rig : undefined
      if (selection?.kind === 'face') {
        const face = stage.face((2 * x) / width - 1, 1 - (2 * y) / height)
        if (face != null) select?.(face)
      }
      if (rig && start) {
        const hits = points.flatMap((p, i) =>
          !rig.hidden.has(i) &&
          p.x >= Math.min(x, start.x) &&
          p.x <= Math.max(x, start.x) &&
          p.y >= Math.min(y, start.y) &&
          p.y <= Math.max(y, start.y)
            ? [i]
            : [],
        )
        selectMany?.(hits, toggle)
      } else if (selection?.kind === 'vertex' || rig) {
        let nearest = 22,
          depth = Infinity,
          chosen = -1
        points.forEach((p, i) => {
          if (rig?.hidden.has(i)) return
          const distance = Math.hypot(p.x - x, p.y - y)
          if (distance < nearest || (distance === nearest && p.z < depth)) {
            nearest = distance
            depth = p.z
            chosen = i
          }
        })
        if (rig) selectMany?.(chosen === -1 ? [] : [chosen], toggle)
        else if (chosen !== -1) select?.(chosen)
      }
    }
    return () => {
      live = false
      pick.current = null
      canvas.removeEventListener('contextrestored', redraw)
      gl?.removeEventListener('webglcontextrestored', redraw)
      stage.dispose()
    }
  }, [assets, view, subject, select, selectMany, markers])
  return (
    <div className="artStage">
      <canvas
        aria-label="Tile preview"
        ref={ref}
        width={800}
        height={650}
        onWheel={(e) => zoom(e.deltaY > 0 ? 0.88 : 1 / 0.88)}
        className={selectMany && markers && !orbit ? 'boxSelect' : undefined}
        onContextMenu={selectMany ? (e) => e.preventDefault() : undefined}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            view,
            toggle: e.shiftKey,
            start: selectMany && markers && !orbit && e.button === 0 ? position(e) : undefined,
          }
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (!start) return
          const dx = e.clientX - start.x,
            dy = e.clientY - start.y
          if (start.start && box.current) {
            const b = box.current.parentElement!.getBoundingClientRect()
            box.current.hidden = false
            Object.assign(box.current.style, {
              left: Math.min(start.x, e.clientX) - b.left + 'px',
              top: Math.min(start.y, e.clientY) - b.top + 'px',
              width: Math.abs(dx) + 'px',
              height: Math.abs(dy) + 'px',
            })
          } else if (Math.hypot(dx, dy) > 3)
            move({
              ...start.view,
              yaw: start.view.yaw - dx * 0.014,
              pitch: Math.min(1.55, Math.max(-1.55, start.view.pitch + dy * 0.014)),
            })
        }}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onPointerUp={(e) => {
          const start = drag.current
          endDrag()
          if (!start || e.button !== 0 || !markers) return
          const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > 3
          if (moved && !start.start) return
          pick.current?.(position(e), moved ? start.start : undefined, start.toggle)
        }}
      />
      {selectMany && <div className="rigBox" hidden ref={box} />}
      <div className="artRow">
        {selectMany ? (
          <>
            <button
              aria-pressed={orbit || !markers}
              disabled={!markers}
              className={orbit ? 'active' : ''}
              onClick={() => setOrbit(!orbit)}
            >
              Orbit
            </button>
            <small>
              {orbit || !markers ? 'Drag to orbit' : 'Drag a box · Shift toggles · Right-drag orbits'}
            </small>
          </>
        ) : (
          <small>Drag to orbit · 128 units per tile</small>
        )}
        <span className="right" />
        {selectMany && (
          <IconButton
            title={markers ? 'Hide vertex markers' : 'Show vertex markers'}
            click={() => showMarkers(!markers)}
          >
            {markers ? <Eye /> : <EyeOff />}
          </IconButton>
        )}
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
