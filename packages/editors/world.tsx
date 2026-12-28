import type { RouteResult } from '../core/route.ts'
import { usePlay } from '../core/play-session.ts'
import { neighbor, type CollisionIndex } from '../core/collision.ts'
import type { RoomPlan } from '../core/room.ts'
import { savePrefab } from './prefabs.tsx'
import { layerLabels as labels } from '../core/prefabs.ts'
import { modes, sculptFootprint, type Corner, type SculptMode } from '../core/sculpt.ts'
import {
  arrange,
  biomeMaps,
  stroke,
  type BrushCell,
  type BrushShape,
  captureArea,
  projectArea,
  type Area,
  type AreaLayers,
} from '../core/tools.ts'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, MapPin, Orbit, PanelTop, LocateFixed } from 'lucide-react'
import { AssetContext, IconButton } from '../ui/widgets.tsx'
import { ContextMenu, menuAt } from './context.tsx'
import {
  inspectEdge,
  group,
  placeArea,
  captureStamp,
  pasteArea,
  togglePlacement,
  activeLayer,
  mapStream,
  sculptStroke,
  projectSculpt,
  startSculpt,
  startDungeon,
  startBiome,
  choose,
  paintTiles,
  placeScenery,
  cancelPending,
  get,
  set,
  useStudio,
  world,
  go,
  local,
  selected,
  rotate,
  previewSpawn,
  previewPlacement,
  placeSpawn,
  report,
  notice,
} from '../core/store.ts'
import { Viewport } from '../renderer/scene.ts'
import { key, type Placement, squareName, type Point } from '../formats/map.ts'
import { shapes } from '../formats/definitions.ts'

export function nearest(p: Point) {
  const draftLabel = get().related.find((p) => p.file === 'maps/labels.txt')
  if (draftLabel) {
    const [name, x, z] = draftLabel.after.slice(draftLabel.before.length).trim().slice(1).split(',')
    if (squareName(+x, +z) === squareName(p.x, p.z)) return name
  }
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
function extendBrush(cells: Map<string, BrushCell>, from: Point, to: Point) {
  const s = get()
  if (s.tool !== 'Sculpt') return stroke(cells, from, to, s.size)
  stroke(
    cells,
    from,
    to,
    s.size,
    s.sculptShape,
    s.sculptFalloff && (s.sculptMode === 'Raise' || s.sculptMode === 'Lower'),
  )
}
function preview(
  view: Viewport,
  stream: ReturnType<typeof mapStream>,
  p: Point | null,
  drag?: BrushCell[],
  start?: Point,
) {
  const { tool, collisionMode, routeOptions, spawnDraft } = get()
  if (spawnDraft) {
    const { point, asset, error, names } = previewSpawn(spawnDraft)
    stream.preview(names)
    return view.hover(point ? [point] : [], [], !!error, asset, 0x65cfff)
  }
  stream.preview([])
  if (tool === 'Collision' && collisionMode === 'Route') {
    const points: Point[] = []
    if (p)
      for (let x = p.x; x < p.x + routeOptions.size; x++)
        for (let z = p.z; z < p.z + routeOptions.size; z++) points.push({ x, z, level: p.level })
    return view.hover(points, [], false, undefined, 0x6beaff)
  }
  if (!p) return view.hover([])
  const s = get()
  if (s.tool === 'Place' && (s.brush?.kind === 'npc' || s.brush?.kind === 'obj')) {
    const { error, names } = previewPlacement(p, s.brush, s)
    stream.preview(names)
    view.hover([p], [], !!error, s.brush)
    return
  }
  let points: BrushCell[] = []
  let placements: Placement[] = []
  if (
    s.tool === 'Sculpt' ||
    s.tool === 'Collision' ||
    s.tool === 'Paint' ||
    (s.tool === 'Place' && s.brush?.kind === 'loc')
  ) {
    if (drag) points = drag
    else {
      const cells = new Map<string, BrushCell>()
      extendBrush(cells, p, p)
      points = [...cells.values()]
    }
    if (s.tool === 'Sculpt') {
      const brush = sculptFootprint(points, start ?? p, s.sculptMode, s.strength, view.maps)
      stream.preview(brush.names)
      let invalid = brush.names.some((n) => !view.maps.has(n)) || p.level !== 0
      const loading = brush.names.some((n) => !s.region[n])
      let protectedCorners = new Set<Corner>()
      if (!invalid && !loading) {
        try {
          protectedCorners = projectSculpt(brush).protectedCorners
        } catch {
          // Release reports the specific validation error through editBatch.
          invalid = true
        }
      }
      const tint = invalid ? 0xff3322 : loading ? 0x65cfff : brushTint()
      view.hover(points, [], invalid, undefined, tint)
      view.sculptCorners(brush.corners, protectedCorners, s.strength, tint)
      return
    }
    if (s.tool === 'Place' && !drag) {
      const [template] = locations(view, p)
      placements = points.map((q) => ({ ...template, ...q }))
      points = []
    }
  } else {
    placements = locations(view, p)
    if (!placements.length) return view.hover([p])
  }
  const cells = placements.length ? placements : points
  const names = [...new Set(cells.map((q) => squareName(q.x, q.z)))]
  stream.preview(names)
  const invalid = new Set(
    cells.filter((q) => !view.maps.has(squareName(q.x, q.z)) || q.level < 0 || q.level > 3),
  )
  const loading = names.some((n) => !s.region[n])
  view.hover(
    points,
    placements,
    invalid,
    undefined,
    invalid.size ? 0xffd781 : loading ? 0x65cfff : brushTint(),
  )
}

function commitBrush(view: Viewport, cells: BrushCell[], start: Point = cells[0], end = start) {
  const s = get()
  if (!cells.length) return
  if (s.tool === 'Sculpt') return sculptStroke(cells, start)
  if (s.tool === 'Collision') paintTiles(cells, { block: s.collisionMode === 'Block' }, end)
  else if (s.tool === 'Paint' && s.brush?.kind === 'flo') {
    paintTiles(cells, { field: s.brush.fields.overlay === 'yes' ? 'o' : 'u', value: s.brush.id + 1 }, end)
  } else if (s.tool === 'Place' && s.brush?.kind === 'loc') {
    const [template] = locations(view, start)
    placeScenery(cells.map((at) => ({ ...template, ...at })))
  }
}

export function interact(view: Viewport, x: number, y: number, alt: boolean, shift = false) {
  const s = get(),
    brush = s.brush
  if (s.pending) return
  const action = s.tool
  const hit =
    action === 'Rotate' && !alt
      ? (view.pickContext(x, y)?.scenery[0] ?? view.pickPlane(x, y))
      : activeLayer(s)
        ? view.pickPlane(x, y, action === 'Move' || action === 'Paste')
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
    if (shift && action === 'Select') {
      togglePlacement(hit.loc, hit.map)
      return
    }
    if (action === 'Rotate') {
      const before = { ...hit.loc, ...world(hit.loc, hit.map) }
      placeScenery([{ ...before, angle: (before.angle + 1) % 4 }], [before])
    } else void go(world(hit.loc, hit.map), false)
    return
  }
  const name = squareName(hit.x, hit.z)
  if (action === 'Select' || action === 'Rotate' || alt) {
    void go(hit, false)
    return
  }
  if (action === 'Paste') return placeScenery(locations(view, hit))
  if (action === 'Move') {
    if (!selected(s)) return notice('Select scenery to move first.')
    return placeScenery(locations(view, hit), group())
  }
  if (!brush) {
    notice(action === 'Paint' ? 'Pick a floor from Assets.' : 'Pick scenery, an NPC or an item from Assets.')
    return
  }
  if ((brush.kind === 'loc' && action === 'Place') || (brush.kind === 'flo' && action === 'Paint'))
    commitBrush(view, [hit])
  else if (['npc', 'obj'].includes(brush.kind) && action === 'Place') {
    if (name !== s.map) return report('Select this neighboring square before editing it.')
    placeSpawn(hit, brush)
  } else notice('Choose a compatible asset from the browser.')
}
function AreaOptions({ area, warning }: { area?: Area; warning: string }) {
  const { areaPreview, areaLayers, areaClipboard, angle, rectangle } = useStudio()
  const choices = areaPreview?.layers ?? areaLayers
  const canCapture = !!rectangle && Object.values(choices).some(Boolean)
  const count = (k: 'npcs' | 'items') =>
    areaPreview && !choices[k] ? 0 : area?.cells.reduce((sum, c) => sum + c[k].length, 0)
  return (
    <div className="toolOptions areaOptions glass" role="group" aria-label="Area options">
      <div>
        <strong>{areaPreview ? (areaPreview.move ? 'Move' : 'Paste') : 'Area'}</strong>
        {area ? (
          <span>
            {angle % 2 && areaPreview ? area.length + '×' + area.width : area.width + '×' + area.length} ·{' '}
            {area.cells.length} tiles · {areaPreview && !choices.scenery ? 0 : area.locs.length} scenery ·{' '}
            {count('npcs')} NPCs · {count('items')} items
          </span>
        ) : (
          'Drag from the anchor to the opposite corner'
        )}
      </div>
      <div>
        {(Object.keys(labels) as (keyof AreaLayers)[]).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={choices[k]}
              disabled={!!areaPreview}
              onChange={(e) => set({ areaLayers: { ...choices, [k]: e.target.checked } })}
            />
            {labels[k]}
          </label>
        ))}
      </div>
      <div>
        {areaPreview ? (
          <>
            <button title="Rotate left ([)" onClick={() => rotate(-1)}>
              ↶
            </button>
            {angle * 90}°
            <button title="Rotate right (])" onClick={() => rotate()}>
              ↷
            </button>
            <button onClick={() => set({ areaPreview: undefined, angle: 0, error: '' })}>Back</button>
            <span>Click to {areaPreview.move ? 'move' : 'paste'} · Esc to finish</span>
          </>
        ) : (
          <>
            <button disabled={!canCapture} onClick={() => captureStamp()}>
              Copy
            </button>
            <button disabled={!areaClipboard} onClick={pasteArea}>
              Paste
            </button>
            <button disabled={!canCapture} onClick={() => captureStamp(true)}>
              Move
            </button>
            <button disabled={!canCapture} onClick={savePrefab}>
              Save prefab
            </button>
            <button disabled={!rectangle} onClick={startDungeon}>
              Generate Dungeon
            </button>
            <button disabled={!rectangle} onClick={startBiome}>
              Generate Biome
            </button>
          </>
        )}
      </div>
      {warning && <strong aria-live="polite">{warning}</strong>}
    </div>
  )
}

export function World({
  roomPlan,
  collision,
  result,
}: {
  roomPlan?: RoomPlan
  collision?: CollisionIndex
  result?: RouteResult
}) {
  const assets = useContext(AssetContext)
  const markers = usePlay((s) => s.markers)
  const tracking = usePlay((s) => s.tracking)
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
    pending,
    collisionMode,
    route,
    direction,
    channel,
    spawnDraft,
    collisionPreview,
    routeOptions,
    sculptMode,
    sculptShape,
    sculptFalloff,
    strength,
    rectangle,
    areaPreview,
    room,
  } = useStudio()
  const needsBrush = !brush && (tool === 'Place' || tool === 'Paint')
  const [menu, showMenu] = useState<ReturnType<typeof menuAt>>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    view = useRef<Viewport | null>(null)
  const bearing = useRef<HTMLDivElement>(null),
    cursor = useRef<HTMLDivElement>(null)
  const activeSquare = region[map]
  const areaMode = tool === 'Area'
  const outlining = areaMode || !!room
  const [areaHover, setAreaHover] = useState<Point | null>(null)
  const [dragArea, setDragArea] = useState<Area>()
  const sourceArea = dragArea ?? rectangle
  const projected = useMemo(
    () => (areaPreview && areaHover ? projectArea(activeSquare, areaPreview, areaHover, angle) : undefined),
    [activeSquare, areaPreview, areaHover, angle],
  )
  const warning =
    projected?.error ||
    (projected?.overlaps
      ? projected.overlaps +
        (projected.overlaps === 1 ? ' occupied tile' : ' occupied tiles') +
        ' · Placements will stack.'
      : '')
  const inspecting = tool === 'Collision' && collisionMode === 'Inspect edges'
  const routing = tool === 'Collision' && collisionMode === 'Route'
  const painting =
    tool === 'Sculpt' ||
    (tool === 'Collision' && !inspecting && !routing) ||
    (tool === 'Paint' && brush?.kind === 'flo') ||
    (tool === 'Place' && brush?.kind === 'loc')
  const loader = useRef<ReturnType<typeof mapStream>>(null!)
  const drag = useRef<{ points: Map<string, BrushCell>; last: Point; start: Point; id: number } | null>(null)
  const hover = useRef<Point | null>(null)
  function extend(x: number, y: number) {
    const d = drag.current,
      v = view.current!
    if (!d) return
    const hit = v.pickPlane(x, y, true)
    if (outlining) {
      if (!hit || squareName(hit.x, hit.z) !== map) {
        drag.current = null
        setDragArea(undefined)
        report('Select an area inside the active square.')
        return
      }
      if (dragArea && hit.x === d.last.x && hit.z === d.last.z) return
      d.last = hit
      if (cursor.current) cursor.current.textContent = hit.x + ', ' + hit.z
      setDragArea(captureArea(activeSquare, map, d.start, hit, assets.definitions))
      return
    }
    if (!hit) {
      drag.current = null
      preview(v, loader.current, null)
      report('No editable tile here. Stroke cancelled.')
      return
    }
    if (d.points.size && hit.x === d.last.x && hit.z === d.last.z) return
    extendBrush(d.points, d.last, hit)
    d.last = hit
    if (cursor.current) cursor.current.textContent = hit.x + ', ' + hit.z
    preview(v, loader.current, hit, [...d.points.values()], d.start)
  }
  const down = useRef<{ x: number; y: number; button: number; id: number } | null>(null)
  useEffect(() => {
    const stream = mapStream()
    loader.current = stream
    const v = (view.current = new Viewport(
      canvas.current!,
      assets,
      (angle) => {
        if (bearing.current) bearing.current.style.transform = 'rotate(' + angle + 'rad)'
      },
      get().project!.maps,
      stream.request,
    ))
    return () => {
      stream.stop()
      v.dispose()
    }
  }, [assets])
  useEffect(() => {
    view.current!.update(region, layers, selection)
  }, [region, layers, selection.level, assets])
  useEffect(() => {
    view.current!.showLive(markers, tracking)
  }, [markers, tracking, region, selection.level, assets])
  useEffect(() => {
    view.current!.setCollision(collision, channel)
  }, [collision, channel, assets])
  useEffect(() => {
    view.current!.showRoute(route, routeOptions.size, result)
  }, [route, routeOptions.size, result, region, assets])
  useEffect(() => {
    view.current!.highlight.visible = !outlining && !inspecting && !routing
    view.current!.select(selection)
  }, [selection, outlining, inspecting, routing])
  useEffect(() => {
    view.current!.focus(focus, focus.reset, focus.overhead)
  }, [focus])
  // Background loads refresh the preview without interrupting the current stroke.
  const gestureInputs = [
    angle,
    tool,
    size,
    brush,
    map,
    selection,
    activeSquare,
    panel,
    busy,
    layers,
    collisionMode,
    direction,
    channel,
    spawnDraft,
    collisionPreview,
    routeOptions,
    sculptMode,
    sculptShape,
    sculptFalloff,
    strength,
    focus,
    room,
    areaPreview,
  ]
  useEffect(() => {
    drag.current = null
    down.current = null
    setDragArea(undefined)
    if (!outlining) setAreaHover(null)
    showMenu(null)
    if (hover.current?.level !== selection.level) hover.current = null
  }, gestureInputs)
  useEffect(() => {
    if (pending) return
    if (inspecting) {
      const v = view.current!
      const to = neighbor(selection, direction)
      const tiles = [selection, to]
      const placements: Placement[] = []
      if (collisionPreview) {
        const { map, change } = collisionPreview
        if (change.kind === 'loc') {
          const loc = change.after ?? change.before!
          placements.push({ ...loc, ...world(loc, map) })
        }
      }
      loader.current.preview([
        squareName(to.x, to.z),
        squareName(to.x, selection.z),
        squareName(selection.x, to.z),
      ])
      const tint = collisionPreview
        ? collisionPreview.fix.kind === 'remove'
          ? 0xff5058
          : 0x53ffad
        : 0x65cfff
      v.hover(tiles, placements, false, undefined, tint)
      v.showEdge(selection, to, 0xffffff)
      return
    }
    if (roomPlan && room?.outline) {
      const v = view.current!
      loader.current.preview([])
      const { points, walls, roof, invalid, entrance, landing } = roomPlan
      const tiles = landing && invalid.has(landing) ? [...points, landing] : points
      v.hover(tiles, room.hideRoof ? walls : [...walls, ...roof], invalid)
      if (points.length)
        v.outlineArea(
          points,
          entrance ?? room.outline.start,
          invalid.size ? 0xff3322 : entrance ? 0x53ffad : 0xffd781,
        )
      return
    }
    if (outlining) {
      const v = view.current!
      loader.current.preview(
        (panel === 'biome' || panel === 'dungeon') && rectangle ? biomeMaps(get().project!, rectangle) : [],
      )
      const points =
        sourceArea?.cells.map((c) => ({
          x: sourceArea.anchor.x + c.x,
          z: sourceArea.anchor.z + c.z,
          level: sourceArea.anchor.level,
        })) ?? []
      if (projected && areaHover) {
        v.hover(projected.points, projected.placements, !!projected.error)
        v.outlineArea(projected.points, areaHover, projected.error ? 0xff3322 : 0xffd781, projected.spawns)
      } else v.hover(points.length ? points : areaHover ? [areaHover] : [], [], false, undefined, 0x65cfff)
      if (sourceArea) v.outlineArea(points, sourceArea.anchor, 0x65cfff)
      return
    }
    const d = drag.current
    if (d) preview(view.current!, loader.current, d.last, [...d.points.values()], d.start)
    else preview(view.current!, loader.current, hover.current)
  }, [...gestureInputs, region, pending, sourceArea, projected, areaHover, roomPlan])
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
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('keydown', keys)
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
          if (e.button !== 0 || e.altKey || (!painting && !outlining)) return
          if ((areaMode && areaPreview) || room?.outline) return
          e.stopPropagation()
          if (get().pending || drag.current) return
          const hit = view.current!.pickPlane(e.clientX, e.clientY, true)
          if (outlining && (!hit || squareName(hit.x, hit.z) !== map))
            return report('Select an area inside the active square.')
          if (!hit) {
            report('No editable tile here.')
            return
          }
          e.currentTarget.focus({ preventScroll: true })
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { points: new Map(), last: hit, start: hit, id: e.pointerId }
          extend(e.clientX, e.clientY)
        }}
        onLostPointerCapture={() => {
          if (drag.current) {
            if (outlining) {
              drag.current = null
              setDragArea(undefined)
              return
            }
            drag.current = null
            hover.current = null
            preview(view.current!, loader.current, null)
          }
        }}
        onPointerCancel={() => {
          cancelPending()
          setDragArea(undefined)
          setAreaHover(null)
          loader.current.preview([])
          hover.current = null
          drag.current = null
          down.current = null
          if (!outlining && !inspecting && !spawnDraft) view.current?.hover([])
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
            if (!drag.current) return
            const { start, last } = drag.current
            if (outlining) {
              drag.current = null
              setDragArea(undefined)
              setAreaHover(last)
              if (room) {
                set({ room: { ...room, outline: { start, end: last } }, error: '', message: '' })
                return
              }
              set({
                rectangle: captureArea(activeSquare, map, start, last, assets.definitions),
                error: '',
                message: '',
              })
              return
            }
            const cells = Array.from(drag.current.points.values())
            drag.current = null
            hover.current = null
            commitBrush(view.current!, cells, start, last)
            if (!get().pending) preview(view.current!, loader.current, null)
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
            if (outlining) setAreaHover(null)
            else if (!inspecting && !spawnDraft) view.current!.hover([])
            showMenu(menuAt(hit, assets, e.clientX - rect.left, e.clientY - rect.top))
          } else if (!e.button && routing && !e.altKey) {
            if (busy || panel || pending) return
            const hit = view.current!.pickPlane(e.clientX, e.clientY, true)
            if (!hit) return
            const failed = result?.failure?.to
            if (failed && hit.x === failed.x && hit.z === failed.z) {
              set({ showFailure: true })
              return
            }
            set({ route: route && !route.end ? { ...route, end: hit } : { start: hit } })
          } else if (!e.button && inspecting && !e.altKey) {
            const hit = view.current!.pickEdge(e.clientX, e.clientY)
            if (hit) inspectEdge(hit.from, hit.direction)
          } else if (!e.button && room && !e.altKey) {
            const hit = view.current!.pickPlane(e.clientX, e.clientY, true)
            if (hit && room.outline)
              set({ room: { ...room, outline: { ...room.outline, opening: hit } }, error: '' })
          } else if (!e.button && areaMode && !e.altKey) {
            if (areaPreview) {
              const hit = view.current!.pickPlane(e.clientX, e.clientY, true)
              if (hit) {
                setAreaHover(hit)
                placeArea(hit)
              }
            }
          } else if (!e.button && (!painting || e.altKey))
            interact(view.current!, e.clientX, e.clientY, e.altKey, e.shiftKey)
        }}
        onPointerLeave={() => {
          if (get().pending || drag.current || inspecting || spawnDraft) return
          if (outlining) return setAreaHover(null)
          hover.current = null
          preview(view.current!, loader.current, null)
        }}
        onPointerMove={(e) => {
          if (drag.current) {
            if (drag.current.id !== e.pointerId) return
            extend(e.clientX, e.clientY)
            return
          }
          if (e.buttons || get().pending) return
          if (inspecting) {
            const hit = view.current!.pickEdge(e.clientX, e.clientY)
            if (hit && cursor.current) {
              const to = neighbor(hit.from, hit.direction)
              cursor.current.textContent = hit.from.x + ', ' + hit.from.z + ' → ' + to.x + ', ' + to.z
            }
            return
          }
          if (outlining) {
            const pt = view.current!.pickPlane(e.clientX, e.clientY, true)
            if (pt && cursor.current) cursor.current.textContent = pt.x + ', ' + pt.z
            if (!room?.outline && (pt?.x !== areaHover?.x || pt?.z !== areaHover?.z)) setAreaHover(pt)
            return
          }
          const v = view.current!,
            pt = activeLayer()
              ? v.pickPlane(e.clientX, e.clientY, painting || routing || tool === 'Move' || tool === 'Paste')
              : v.pick(e.clientX, e.clientY, true)
          if (pt && !('loc' in pt)) {
            const last = hover.current
            if (last && last.x === pt.x && last.z === pt.z && last.level === pt.level) return
            if (cursor.current) cursor.current.textContent = pt.x + ', ' + pt.z
            hover.current = pt
            if (!spawnDraft) preview(v, loader.current, pt)
          } else {
            if (!hover.current) return
            hover.current = null
            preview(v, loader.current, null)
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
          {channel === 'movement' && <span>Terrain</span>}
          <span className={channel}>{channel === 'movement' ? 'Scenery' : 'Projectile block'}</span>
          <span className="missingEdge">Unknown</span>
          {result && !routing && (
            <b>{result.distance === undefined ? result.status : result.distance + ' steps'}</b>
          )}
        </div>
      )}
      {room && dragArea && (
        <div className="toolOptions glass">
          {dragArea.width}×{dragArea.length}
        </div>
      )}
      {areaMode && <AreaOptions area={areaPreview?.area ?? sourceArea} warning={warning} />}
      {(needsBrush ||
        painting ||
        inspecting ||
        routing ||
        tool === 'Paste' ||
        tool === 'Move' ||
        tool === 'Sample' ||
        (!areaMode && !!selection.extras?.length)) && (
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
              <select
                aria-label="Sculpt shape"
                value={sculptShape}
                onChange={(e) => set({ sculptShape: e.target.value as BrushShape })}
              >
                <option>Square</option>
                <option>Circle</option>
              </select>
              {(sculptMode === 'Raise' || sculptMode === 'Lower') && (
                <label className="falloff">
                  <input
                    type="checkbox"
                    checked={sculptFalloff}
                    onChange={(e) => set({ sculptFalloff: e.target.checked })}
                  />
                  Linear falloff
                </label>
              )}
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
            (['Block', 'Clear', 'Inspect edges', 'Route'] as const).map((mode) => (
              <button
                key={mode}
                aria-pressed={collisionMode === mode}
                className={collisionMode === mode ? 'active' : ''}
                onClick={() =>
                  mode === 'Inspect edges'
                    ? inspectEdge(selection, direction)
                    : set({ collisionMode: mode, channel: 'movement' })
                }
              >
                {mode}
              </button>
            ))}
          {inspecting && (
            <select
              aria-label="Collision display"
              value={channel}
              onChange={(e) => set({ channel: e.target.value === 'movement' ? 'movement' : 'projectiles' })}
            >
              <option value="movement">Movement</option>
              <option value="projectiles">Projectiles</option>
            </select>
          )}
          {painting && (
            <div role="group" aria-label="Brush size" className="brushSizes">
              {tool !== 'Collision' && tool !== 'Sculpt' && 'Brush'}
              {(tool === 'Sculpt' ? [1, 3, 5, 9, 15, 31] : [1, 3, 5]).map((n) => (
                <button
                  key={n}
                  aria-pressed={size === n}
                  className={size === n ? 'active' : ''}
                  onClick={() => set({ size: n })}
                >
                  {n}×{n}
                </button>
              ))}
            </div>
          )}
          {needsBrush
            ? 'Choose an asset below'
            : tool === 'Sample'
              ? 'Click scenery or Alt+click a floor'
              : tool === 'Paste'
                ? 'Paste ' + clipboard.length
                : tool === 'Move'
                  ? 'Move ' + group().length
                  : !painting && !inspecting && !routing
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
      <div className="compass" title="Face north" onClick={() => view.current?.faceNorth()}>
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
        <span>
          {pending
            ? 'Loading squares · Esc to cancel'
            : outlining
              ? 'Middle drag to pan'
              : painting
                ? 'Drag to apply'
                : 'Drag to pan'}
        </span>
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
