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
  edit,
  toggle,
  report,
  notice,
} from '../core/store.ts'
import { Viewport } from '../renderer/scene.ts'
import { key, squareName, type Point } from '../formats/map.ts'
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

export function interact(view: Viewport, x: number, y: number, alt: boolean) {
  const s = get(),
    brush = s.brush
  const action = s.tool
  const hit = view.pick(x, y, alt || action === 'Move' || action === 'Place' || action === 'Paint')
  if (!hit) return
  if ('loc' in hit) {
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
  if (action === 'Move') {
    if (!selected(s)) {
      notice('Select scenery to move first.')
      return
    }
    transform(at)
    set({ tool: 'Select' })
    return
  }
  if (!brush) {
    notice(action === 'Paint' ? 'Pick a floor from Assets.' : 'Pick scenery, an NPC or an item from Assets.')
    return
  }
  if (brush.kind === 'loc' && action === 'Place') {
    const after = { ...at, id: brush.id, shape: shapes(brush, view.assets.names)[0] ?? 10, angle: 0, line: 0 }
    edit({ kind: 'loc', after })
  } else if (brush.kind === 'flo' && action === 'Paint') {
    const tile = s.region[name].land.get(key(at)) ?? emptyTile
    edit(
      { kind: 'tile', at, tile: { ...tile, [brush.fields.overlay === 'yes' ? 'o' : 'u']: brush.id + 1 } },
      hit,
    )
  } else if (['npc', 'obj'].includes(brush.kind) && action === 'Place') {
    const npc = brush.kind === 'npc'
    const layer = npc ? 'NPC spawns' : 'Ground items'
    if (!s.layers.has(layer)) toggle(layer)
    edit({ kind: 'spawn', at, type: npc ? 'NPC' : 'OBJ', id: brush.id, count: 1 }, hit)
  } else notice('Choose a compatible asset from the browser.')
}
export function World() {
  const assets = useContext(AssetContext)
  const { region, selection, layers, focus, tool, map } = useStudio()
  const canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<Viewport | null>(null)
  const bearing = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null)
  const [center, setCenter] = useState<Point>(focus)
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
        onPointerDown={(e) => (down.current = [e.clientX, e.clientY])}
        onPointerUp={(e) => {
          if (!e.button && Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) < 4)
            interact(view.current!, e.clientX, e.clientY, e.altKey)
        }}
        onPointerLeave={() => view.current?.hover(null)}
        onPointerMove={(e) => {
          if (e.buttons) return
          const v = view.current!,
            pt = v.pick(e.clientX, e.clientY, true)
          if (pt && !('loc' in pt)) {
            if (cursor.current) cursor.current.textContent = pt.x + ', ' + pt.z
            v.hover(pt)
          } else v.hover(null)
        }}
      />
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
        <span>Drag to pan</span>
        <span>Right drag to orbit</span>
        <span>Scroll to zoom</span>
      </div>
      <div className="cursor glass" ref={cursor}>
        {selection.x}, {selection.z}
      </div>
    </main>
  )
}
