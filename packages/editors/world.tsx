import { arrange, stroke } from '../core/tools.ts'
import { group, togglePlacement } from '../core/store.ts'
import { useContext, useEffect, useRef, useState } from 'react'
import { Minus, Plus, MapPin, Orbit, PanelTop, LocateFixed } from 'lucide-react'
import { AssetContext, IconButton } from '../ui/widgets.tsx'
import {
  get,
  set,
  useStudio,
  world,
  go,
  local,
  selected,
  transform,
  rotate,
  edit,
  toggle,
  report,
  notice,
} from '../core/store.ts'
import { Viewport } from '../renderer/scene.ts'
import { key, origin, type Placement, squareName, type Point } from '../formats/map.ts'
import { shapes } from '../formats/definitions.ts'
import { emptyTile } from '../renderer/terrain.ts'

export function nearest(p: Point) {
  const labels = get().project?.labels ?? []
  let dist = Infinity,
    name = squareName(p.x, p.z)
  for (const l of labels) {
    const d = Math.hypot(l.x - p.x, l.z - p.z)
    if (d < dist && d < 58) {
      dist = d
      name = l.name
    }
  }
  return name
}

function locations(view: Viewport, at: Point) {
  const s = get()
  if (s.tool === 'Paste') return arrange(s.clipboard, at, s.angle)
  if (s.tool === 'Move') return arrange(group(), at, s.angle)
  if (s.tool === 'Place' && s.brush?.kind === 'loc') {
    return [
      {
        ...at,
        id: s.brush.id,
        shape: s.sampledShape ?? shapes(s.brush, view.assets.names)[0] ?? 10,
        angle: s.angle,
        line: 0,
      },
    ]
  }
  return []
}

function preview(view: Viewport, p: Point | null) {
  if (!p) {
    view.hover([])
    return
  }
  const s = get()
  const at = local(p)
  const invalid = squareName(p.x, p.z) !== s.map
  if (s.tool === 'Place' && (s.brush?.kind === 'npc' || s.brush?.kind === 'obj')) {
    view.hover([p], [], invalid, s.brush)
    return
  }
  if (s.tool === 'Paint' || (s.tool === 'Place' && s.brush?.kind === 'loc')) {
    const points = new Map<number, Point>()
    stroke(points, at, at, s.size)
    const cells = Array.from(points.values())
    if (s.tool === 'Paint') {
      view.hover(
        cells.map((q) => ({ ...q, x: q.x + p.x - at.x, z: q.z + p.z - at.z })),
        [],
        invalid,
      )
      return
    }
    const [template] = locations(view, at)
    const placements = cells.map((q) => ({ ...template, ...q }))
    view.hover(
      [],
      placements.map((l) => worldLoc(l, p)),
      invalid,
    )
    return
  }
  const placements = locations(view, at)
  view.hover(
    placements.length ? [] : [p],
    placements.map((l) => worldLoc(l, p)),
    (invalid && s.tool !== 'Select') ||
      placements.some((l) => l.x < 0 || l.x > 63 || l.z < 0 || l.z > 63 || l.level < 0 || l.level > 3),
  )
}
function worldLoc(l: Placement, p: Point) {
  return { ...l, x: l.x + p.x - local(p).x, z: l.z + p.z - local(p).z }
}

function commitBrush(view: Viewport, cells: Point[]) {
  const s = get()
  if (!cells.length) return
  if (s.tool === 'Paint' && s.brush?.kind === 'flo') {
    const brush = s.brush
    const field = brush.fields.overlay === 'yes' ? 'o' : 'u'
    const at = cells.at(-1)!
    edit(
      cells.map((at) => {
        const tile = s.region[s.map].land.get(key(at)) ?? emptyTile
        return { kind: 'tile', at, tile: { ...tile, [field]: brush.id + 1 } }
      }),
      worldLocPoint(at, s.map),
    )
  } else if (s.tool === 'Place' && s.brush?.kind === 'loc') {
    const [template] = locations(view, cells[0])
    edit(cells.map((at) => ({ kind: 'loc', after: { ...template, ...at } })))
  }
}
function worldLocPoint(at: Point, map: string) {
  const o = origin(map)
  return { ...at, x: at.x + o.x, z: at.z + o.z }
}

export function interact(view: Viewport, x: number, y: number, alt: boolean, shift = false) {
  const s = get(),
    brush = s.brush
  const action = s.tool
  const hit = view.pick(
    x,
    y,
    alt || action === 'Paste' || action === 'Move' || action === 'Place' || action === 'Paint',
  )
  if (!hit) return
  if (action === 'Sample') {
    if ('loc' in hit) {
      const d = view.assets.definitions.get(hit.loc.id)
      if (d)
        set({
          tool: 'Place',
          brush: d,
          selected: d,
          angle: hit.loc.angle,
          sampledShape: hit.loc.shape,
          size: 1,
        })
    } else {
      const tile = s.region[squareName(hit.x, hit.z)]?.land.get(key(local(hit)))
      const d = tile && view.assets.floors.get(tile.o || tile.u)
      if (d) set({ brush: d, selected: d, tool: 'Paint', size: 1, angle: 0, sampledShape: undefined })
      else notice('No floor here to sample.')
    }
    return
  }
  if ('loc' in hit) {
    if (shift && action === 'Select' && hit.map === s.map) {
      togglePlacement(hit.loc)
      return
    }
    if (action === 'Rotate' && hit.map === s.map) {
      const before = hit.loc
      edit({ kind: 'loc', before, after: { ...before, angle: (before.angle + 1) % 4 } })
    } else void go(world(hit.loc, hit.map), false)
    return
  }
  const name = squareName(hit.x, hit.z)
  if (action === 'Select' || action === 'Rotate' || alt) {
    void go(hit, false)
    return
  }
  if (name !== s.map) {
    report('Select this neighboring square before editing it.')
    return
  }
  const at = local(hit)
  if (action === 'Paste') {
    edit(locations(view, at).map((after) => ({ kind: 'loc', after })))
    return
  }
  if (action === 'Move') {
    if (!selected(s)) {
      notice('Select scenery to move first.')
      return
    }
    transform(at, s.angle)
    set({ tool: 'Select' })
    return
  }
  if (!brush) {
    notice(action === 'Paint' ? 'Pick a floor from Assets.' : 'Pick scenery, an NPC or an item from Assets.')
    return
  }
  if ((brush.kind === 'loc' && action === 'Place') || (brush.kind === 'flo' && action === 'Paint'))
    commitBrush(view, [at])
  else if (['npc', 'obj'].includes(brush.kind) && action === 'Place') {
    const npc = brush.kind === 'npc'
    const layer = npc ? 'NPC spawns' : 'Ground items'
    if (!s.layers.has(layer)) toggle(layer)
    edit({ kind: 'spawn', at, type: npc ? 'NPC' : 'OBJ', id: brush.id, count: 1 }, hit)
  } else notice('Choose a compatible asset from the browser.')
}
export function World() {
  const assets = useContext(AssetContext)
  const { region, selection, layers, focus, tool, map, brush, angle, size, clipboard, panel, busy } =
    useStudio()
  const canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<Viewport | null>(null)
  const bearing = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null)
  const [center, setCenter] = useState<Point>(focus)
  const painting = (tool === 'Paint' && brush?.kind === 'flo') || (tool === 'Place' && brush?.kind === 'loc')
  const drag = useRef<{ points: Map<number, Point>; last: Point; id: number } | null>(null)
  const hover = useRef<Point | null>(null)
  function extend(x: number, y: number) {
    const d = drag.current,
      v = view.current!
    if (!d) return
    const hit = v.pick(x, y, true)
    if (!hit || 'loc' in hit || squareName(hit.x, hit.z) !== map) return
    const at = local(hit)
    if (d.points.size && key(at) === key(d.last)) return
    stroke(d.points, d.last, at, size)
    d.last = at
    v.hover(Array.from(d.points.values(), (p) => worldLocPoint(p, map)))
  }
  const down = useRef([0, 0])
  useEffect(() => {
    const v = (view.current = new Viewport(
      canvas.current!,
      assets,
      (angle) => {
        if (bearing.current) bearing.current.style.transform = 'rotate(' + angle + 'rad)'
      },
      (p) => {
        const name = squareName(p.x, p.z)
        if (get().map !== name && get().project?.maps.includes(name)) void go(p)
        else if (get().region[name]) setCenter(p)
      },
    ))
    return () => v.dispose()
  }, [assets])
  useEffect(() => {
    setCenter(focus)
  }, [focus])
  useEffect(() => {
    view.current!.update(region, layers, center, selection)
  }, [region, layers, center, selection.level])
  useEffect(() => {
    view.current!.select(selection)
  }, [selection])
  useEffect(() => {
    view.current!.focus(focus, focus.reset)
  }, [focus])
  useEffect(() => {
    drag.current = null
    if (view.current) preview(view.current, hover.current)
  }, [angle, tool, size, brush, map, selection, region, panel, busy])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        get().panel ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.ctrlKey ||
        e.metaKey
      )
        return
      const v = view.current!
      if (e.key === 'f' || e.key === 'F') set({ focus: { ...get().selection } })
      const dir: { [k: string]: [number, number] } = { w: [0, 1], a: [-1, 0], s: [0, -1], d: [1, 0] }
      const step = dir[e.key.toLowerCase()]
      if (step) {
        const shift = e.shiftKey ? 4 : 1,
          a = v.controls.getAzimuthalAngle()
        const dx = shift * (Math.cos(a) * step[0] - Math.sin(a) * step[1]),
          dz = shift * (Math.sin(a) * step[0] + Math.cos(a) * step[1])
        v.controls.target.x += dx
        v.controls.target.z -= dz
        v.camera.position.x += dx
        v.camera.position.z -= dz
        v.controls.update()
      }
    }
    const done = (e: KeyboardEvent) => {
      if ('wasd'.includes(e.key.toLowerCase())) view.current?.panEnd()
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('keyup', done)
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('keyup', done)
    }
  }, [])
  return (
    <main className="viewport">
      <canvas
        ref={canvas}
        aria-label="3D world"
        className={tool}
        onPointerDownCapture={(e) => {
          if (!painting || e.altKey || e.button !== 0) return
          e.stopPropagation()
          const hit = view.current!.pick(e.clientX, e.clientY, true)
          if (!hit || 'loc' in hit || squareName(hit.x, hit.z) !== map) {
            report('Paint inside the active square.')
            return
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { points: new Map(), last: local(hit), id: e.pointerId }
          extend(e.clientX, e.clientY)
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
          view.current?.hover([])
        }}
        onPointerDown={(e) => (down.current = [e.clientX, e.clientY])}
        onPointerUp={(e) => {
          if (drag.current?.id === e.pointerId && e.button === 0) {
            extend(e.clientX, e.clientY)
            const cells = Array.from(drag.current.points.values())
            drag.current = null
            hover.current = null
            view.current!.hover([])
            commitBrush(view.current!, cells)
            return
          }
          if (painting && !e.altKey) return
          if (!e.button && Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) < 4)
            interact(view.current!, e.clientX, e.clientY, e.altKey, e.shiftKey)
        }}
        onPointerLeave={() => {
          hover.current = null
          view.current?.hover([])
        }}
        onPointerMove={(e) => {
          if (drag.current) {
            extend(e.clientX, e.clientY)
            return
          }
          if (e.buttons) return
          const v = view.current!,
            pt = v.pick(e.clientX, e.clientY, true)
          if (pt && !('loc' in pt)) {
            const last = hover.current
            if (last && last.x === pt.x && last.z === pt.z && last.level === pt.level) return
            if (cursor.current) cursor.current.textContent = pt.x + ', ' + pt.z
            hover.current = pt
            preview(v, pt)
          } else {
            if (!hover.current) return
            hover.current = null
            v.hover([])
          }
        }}
      />
      {(painting ||
        tool === 'Paste' ||
        tool === 'Move' ||
        tool === 'Sample' ||
        !!selection.extras?.length) && (
        <div className="toolOptions glass">
          {painting && (
            <>
              Brush
              {[1, 3, 5].map((n) => (
                <button
                  key={n}
                  aria-pressed={size === n}
                  className={size === n ? 'active' : ''}
                  onClick={() => set({ size: n })}
                >
                  {n}×{n}
                </button>
              ))}
            </>
          )}
          {tool === 'Sample'
            ? 'Click scenery or Alt+click a floor'
            : tool === 'Paste'
              ? 'Paste ' + clipboard.length
              : tool === 'Move'
                ? 'Move ' + group().length
                : !painting
                  ? group().length + ' selected'
                  : ''}
          {(tool === 'Move' || tool === 'Paste' || (painting && tool === 'Place')) && (
            <button onClick={() => rotate()} title="Rotate preview (R)">
              ↻ {angle * 90}°
            </button>
          )}
        </div>
      )}
      <div className="mapName glass">
        <MapPin />
        {nearest(focus)}
        <small>{map}</small>
      </div>
      <div
        className="compass"
        title="Reset camera"
        onClick={() => set({ focus: { ...selection, reset: true } })}
      >
        <div ref={bearing}>
          <b>N</b>
          <span />
        </div>
      </div>
      <div className="zoom glass">
        <IconButton title="Zoom in" click={() => view.current?.zoom(1.25)}>
          <Plus />
        </IconButton>
        <IconButton title="Zoom out" click={() => view.current?.zoom(0.8)}>
          <Minus />
        </IconButton>
        <IconButton title="Frame selection (F)" click={() => set({ focus: { ...selection } })}>
          <LocateFixed />
        </IconButton>
        <IconButton title="Overhead view" click={() => view.current?.focus(selection, false, true)}>
          <PanelTop />
        </IconButton>
        <IconButton title="Reset perspective" click={() => set({ focus: { ...selection, reset: true } })}>
          <Orbit />
        </IconButton>
      </div>
      <div className="hints glass">
        <span>{painting ? 'Drag to apply' : 'Drag to pan'}</span>
        <span>Right drag to orbit</span>
        <span>Scroll to zoom</span>
      </div>
      <div className="cursor glass" ref={cursor}>
        {selection.x}, {selection.z}
      </div>
    </main>
  )
}
