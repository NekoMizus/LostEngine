import { modes, type SculptMode } from '../core/sculpt.ts'
import { arrange, stroke } from '../core/tools.ts'
import { group, togglePlacement } from '../core/store.ts'
import { useContext, useEffect, useRef, useState } from 'react'
import { Minus, Plus, MapPin, Orbit, PanelTop, LocateFixed } from 'lucide-react'
import { AssetContext, IconButton } from '../ui/widgets.tsx'
import { ContextMenu, menuAt } from './context.tsx'
import {
  activeLayer,
  sculptStroke,
  startSculpt,
  choose,
  paintCollision,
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
  report,
  notice,
} from '../core/store.ts'
import { Viewport } from '../renderer/scene.ts'
import { emptyTile, key, origin, type Placement, squareName, type Point } from '../formats/map.ts'
import { shapes } from '../formats/definitions.ts'

export function nearest(p: Point) {
  const draftLabel = get().related.find((p) => p.file === 'maps/labels.txt')
  if (draftLabel) return draftLabel.after.slice(draftLabel.before.length).trim().slice(1).split(',')[0]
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

function brushTint() {
  const s = get()
  if (s.tool === 'Sculpt')
    return s.sculptMode === 'Water' ? 0x78ceff : s.sculptMode === 'Land' ? 0x92ed98 : undefined
  if (s.tool === 'Collision') return s.collisionMode === 'Block' ? 0xff5058 : 0x4cffd3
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
  if (
    s.tool === 'Sculpt' ||
    s.tool === 'Collision' ||
    s.tool === 'Paint' ||
    (s.tool === 'Place' && s.brush?.kind === 'loc')
  ) {
    const points = new Map<number, Point>()
    stroke(points, at, at, s.size)
    const cells = Array.from(points.values())
    if (s.tool !== 'Place') {
      view.hover(
        cells.map((q) => ({ ...q, x: q.x + p.x - at.x, z: q.z + p.z - at.z })),
        [],
        invalid,
        undefined,
        brushTint(),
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

function commitBrush(view: Viewport, cells: Point[], start = cells[0]) {
  const s = get()
  if (!cells.length) return
  if (s.tool === 'Sculpt') return sculptStroke(cells, start)
  if (s.tool === 'Collision') {
    paintCollision(
      cells.map((p) => worldLocPoint(p, s.map)),
      s.collisionMode === 'Block',
    )
  } else if (s.tool === 'Paint' && s.brush?.kind === 'flo') {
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
  const hit =
    action === 'Rotate' && !alt
      ? (view.pickContext(x, y)?.scenery[0] ?? view.pickPlane(x, y))
      : activeLayer(s)
        ? view.pickPlane(x, y)
        : view.pick(x, y, alt)
  if (!hit) return
  if (action === 'Sample') {
    if ('loc' in hit) {
      const d = view.assets.definitions.get(hit.loc.id)
      if (d) choose(d, hit.loc)
    } else {
      const tile = s.region[squareName(hit.x, hit.z)]?.land.get(key(local(hit)))
      const d = tile && view.assets.floors.get(tile.o || tile.u)
      if (d) choose(d)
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
    edit({ kind: 'spawn', at, type: npc ? 'NPC' : 'OBJ', id: brush.id, count: 1 }, hit)
  } else notice('Choose a compatible asset from the browser.')
}
export function World() {
  const assets = useContext(AssetContext)
  const {
    region,
    selection,
    layers,
    focus,
    tool,
    map,
    brush,
    angle,
    size,
    clipboard,
    panel,
    busy,
    collisionMode,
    sculptMode,
    strength,
  } = useStudio()
  const needsBrush = !brush && (tool === 'Place' || tool === 'Paint')
  const [menu, showMenu] = useState<ReturnType<typeof menuAt>>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<Viewport | null>(null)
  const bearing = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null)
  const [center, setCenter] = useState<Point>(focus)
  const painting =
    tool === 'Sculpt' ||
    tool === 'Collision' ||
    (tool === 'Paint' && brush?.kind === 'flo') ||
    (tool === 'Place' && brush?.kind === 'loc')
  const drag = useRef<{ points: Map<number, Point>; last: Point; start: Point; id: number } | null>(null)
  const hover = useRef<Point | null>(null)
  function extend(x: number, y: number) {
    const d = drag.current,
      v = view.current!
    if (!d) return
    const hit = v.pickPlane(x, y)
    if (!hit || squareName(hit.x, hit.z) !== map) return
    const at = local(hit)
    if (d.points.size && key(at) === key(d.last)) return
    stroke(d.points, d.last, at, size)
    d.last = at
    v.hover(
      Array.from(d.points.values(), (p) => worldLocPoint(p, map)),
      [],
      false,
      undefined,
      brushTint(),
    )
  }
  const down = useRef<{ x: number; y: number; button: number; id: number } | null>(null)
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
    view.current!.focus(focus, focus.reset, focus.overhead)
  }, [focus])
  useEffect(() => {
    drag.current = null
    down.current = null
    showMenu(null)
    if (hover.current?.level !== selection.level) hover.current = null
    if (view.current) preview(view.current, hover.current)
  }, [
    angle,
    tool,
    size,
    brush,
    map,
    selection,
    region,
    panel,
    busy,
    layers,
    collisionMode,
    sculptMode,
    strength,
    focus,
  ])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        get().panel ||
        (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') ||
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
        tabIndex={0}
        className={tool}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDownCapture={(e) => {
          if (!painting || e.altKey || e.button !== 0) return
          e.stopPropagation()
          const hit = view.current!.pickPlane(e.clientX, e.clientY)
          if (!hit || squareName(hit.x, hit.z) !== map) {
            report('Paint inside the active square.')
            return
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { points: new Map(), last: local(hit), start: local(hit), id: e.pointerId }
          extend(e.clientX, e.clientY)
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
          down.current = null
          view.current?.hover([])
        }}
        onPointerDown={(e) => {
          down.current = { x: e.clientX, y: e.clientY, button: e.button, id: e.pointerId }
        }}
        onPointerMoveCapture={(e) => {
          const start = down.current
          if (start?.button !== 2 || start.id !== e.pointerId) return
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 4) down.current = null
          else e.stopPropagation()
        }}
        onPointerUp={(e) => {
          const start = down.current
          down.current = null
          if (drag.current?.id === e.pointerId && e.button === 0) {
            extend(e.clientX, e.clientY)
            const start = drag.current.start
            const cells = Array.from(drag.current.points.values())
            drag.current = null
            hover.current = null
            view.current!.hover([])
            commitBrush(view.current!, cells, start)
            return
          }
          if (
            !start ||
            start.id !== e.pointerId ||
            start.button !== e.button ||
            Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 4
          )
            return
          if (e.button === 2 && !busy && !panel) {
            const hit = view.current!.pickContext(e.clientX, e.clientY)
            if (!hit) return
            const rect = e.currentTarget.getBoundingClientRect()
            hover.current = null
            view.current!.hover([])
            showMenu(menuAt(hit, assets, e.clientX - rect.left, e.clientY - rect.top))
          } else if (!e.button && (!painting || e.altKey))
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
            pt = activeLayer() ? v.pickPlane(e.clientX, e.clientY) : v.pick(e.clientX, e.clientY, true)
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
      {menu && (
        <ContextMenu
          menu={menu}
          close={() => {
            showMenu(null)
            canvas.current?.focus({ preventScroll: true })
          }}
        />
      )}
      {layers.has('Collision') && (
        <div className="collisionLegend glass">
          <span>Terrain block</span>
          <span>Scenery block</span>
        </div>
      )}
      {(needsBrush ||
        painting ||
        tool === 'Paste' ||
        tool === 'Move' ||
        tool === 'Sample' ||
        !!selection.extras?.length) && (
        <div className="toolOptions glass">
          {tool === 'Paint' && <button onClick={startSculpt}>Sculpt</button>}
          {tool === 'Sculpt' && (
            <>
              <select
                aria-label="Sculpt mode"
                value={sculptMode}
                onChange={(e) => set({ sculptMode: e.target.value as SculptMode })}
              >
                {modes.map((mode) => (
                  <option key={mode}>{mode}</option>
                ))}
              </select>
              {['Raise', 'Lower', 'Smooth'].includes(sculptMode) && (
                <label>
                  Strength
                  <input
                    type="range"
                    min="1"
                    max="16"
                    value={strength}
                    onChange={(e) => set({ strength: +e.target.value })}
                  />
                  {strength}
                </label>
              )}
            </>
          )}
          {tool === 'Collision' &&
            (['Block', 'Clear'] as const).map((mode) => (
              <button
                key={mode}
                aria-pressed={collisionMode === mode}
                className={collisionMode === mode ? 'active' : ''}
                onClick={() => set({ collisionMode: mode })}
              >
                {mode}
              </button>
            ))}
          {painting && (
            <>
              {tool !== 'Collision' && tool !== 'Sculpt' && 'Brush'}
              {(tool === 'Sculpt' ? [1, 3, 5, 9] : [1, 3, 5]).map((n) => (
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
          {needsBrush
            ? 'Choose an asset below'
            : tool === 'Sample'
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
        <span>Right-click for actions</span>
        <span>Right drag to orbit</span>
        <span>Scroll to zoom</span>
      </div>
      <div className="cursor glass" ref={cursor}>
        {selection.x}, {selection.z}
      </div>
    </main>
  )
}
