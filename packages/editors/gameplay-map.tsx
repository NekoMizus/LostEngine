import { useContext, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Crosshair, Grid2x2, MapPin } from 'lucide-react'
import { Viewport } from '../renderer/scene.ts'
import { directScene, markGameplay } from '../renderer/gameplay.ts'
import { AssetContext, IconButton } from '../ui/widgets.tsx'
import { gameplayMaps, home, sceneFrame, type Gameplay, type Leg } from '../core/gameplay.ts'
import { report, type Layer } from '../core/store.ts'
import type { Region } from '../core/api.ts'
import type { Point } from '../formats/map.ts'

export function GameplayMap({
  g,
  active,
  legs,
  region,
  load,
  focus,
  move,
  pick,
  time,
  hint,
}: {
  g: Gameplay
  active: number
  legs: Leg[]
  region: Region
  load: Dispatch<SetStateAction<Region>>
  focus: Point
  move: (p: Point) => void
  pick: (p: Point) => void
  time?: number
  hint: string
}) {
  const assets = useContext(AssetContext)
  const maps = assets.project.maps
  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const view = useRef<Viewport>(null)
  const cursor = useRef<HTMLSpanElement>(null)
  const down = useRef<{ x: number; y: number } | undefined>(undefined)
  const [at, edit] = useState(focus)
  const [grid, toggle] = useState(true)
  const [wanted, request] = useState<string[]>([])
  const playing = time !== undefined && g.kind === 'cutscene'
  const frame = playing ? sceneFrame(g, time) : undefined
  const latest = useRef({ g, active, legs, playing })
  useEffect(() => {
    latest.current = { g, active, legs, playing }
    view.current?.draw()
  }, [g, active, legs, playing])
  useEffect(() => {
    const v = new Viewport(
      canvas.current!,
      assets,
      () => {
        const { g, active, legs, playing } = latest.current
        if (!playing && overlay.current) markGameplay(overlay.current, v, g, active, legs)
      },
      maps,
      (names) => request((prev) => (prev.join() === names.join() ? prev : names)),
    )
    view.current = v
    v.highlight.visible = false
    return () => v.dispose()
  }, [assets, maps])
  const designMaps = useMemo(
    () => (g.kind === 'patrol' ? gameplayMaps(g, assets.project.catalog.loc) : g.points.map(home)),
    [g.points, g.kind, assets],
  )
  useEffect(() => {
    const needed = new Set([...wanted, ...designMaps, home(focus)])
    const missing = [...needed].filter((name) => !region[name] && maps.includes(name)).slice(0, 4)
    if (!missing.length) return
    let stopped = false
    window.studio.squares(missing).then(
      (result) => {
        if (!stopped)
          load((prev) => ({
            ...Object.fromEntries(Object.entries(prev).filter(([k]) => needed.has(k))),
            ...result,
          }))
      },
      (e) => {
        if (!stopped) report(e)
      },
    )
    return () => {
      stopped = true
    }
  }, [wanted, region, designMaps, focus, load, maps])
  const layers = useMemo(() => {
    const layers = new Set<Layer>(['Terrain', 'Scenery'])
    if (!playing) {
      layers.add('NPC spawns')
      if (grid) layers.add('Grid')
    }
    return layers
  }, [playing, grid])
  useEffect(() => {
    view.current!.update(region, layers, focus)
  }, [region, layers, focus])
  useEffect(() => {
    edit(focus)
    view.current!.focus(focus)
    if (cursor.current) cursor.current.textContent = ''
  }, [focus, region[home(focus)]])
  useEffect(() => {
    if (!playing) return
    const v = view.current!
    v.hover([])
    v.controls.saveState()
    v.controls.enabled = false
    return () => {
      v.controls.enabled = true
      v.controls.reset()
      v.cameraChanged()
    }
  }, [playing])
  useEffect(() => {
    if (!playing) return
    if (frame) directScene(view.current!, g, frame)
    else view.current!.controls.reset()
  }, [g, time, playing, region])
  function go(place: boolean) {
    if (!Number.isInteger(at.x) || !Number.isInteger(at.z) || !maps.includes(home(at)))
      return report('Choose a tile on an existing square.')
    move({ ...at })
    if (place) pick(at)
  }
  return (
    <div className="designMap">
      <form
        className="designCoords"
        onSubmit={(e) => {
          e.preventDefault()
          go(false)
        }}
      >
        <fieldset disabled={playing}>
          {(['x', 'z'] as const).map((k) => (
            <label key={k}>
              {k.toUpperCase()}
              <input
                type="number"
                min={0}
                max={16383}
                required
                aria-label={'World ' + k.toUpperCase()}
                value={Number.isNaN(at[k]) ? '' : at[k]}
                onChange={(e) => edit({ ...at, [k]: e.target.valueAsNumber })}
              />
            </label>
          ))}
          <select
            aria-label="Map plane"
            value={at.level}
            onChange={(e) => {
              const level = +e.target.value
              move({ ...(maps.includes(home(at)) ? at : focus), level })
            }}
          >
            {[0, 1, 2, 3].map((i) => (
              <option key={i} value={i}>
                Plane {i}
              </option>
            ))}
          </select>
          <button>Go</button>
          <button type="button" disabled={!hint} onClick={() => go(true)}>
            <MapPin />
            Set tile
          </button>
        </fieldset>
        <div className="right" />
        <IconButton disabled={playing} title="Show grid" active={grid} click={() => toggle(!grid)}>
          <Grid2x2 />
        </IconButton>
        <IconButton
          disabled={playing}
          title="View from above"
          click={() => view.current!.focus(focus, false, true)}
        >
          <Crosshair />
        </IconButton>
      </form>
      <div className="viewport">
        <canvas
          ref={canvas}
          aria-label="Gameplay map"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (!e.button) down.current = { x: e.clientX, y: e.clientY }
          }}
          onPointerMove={(e) => {
            if (e.buttons || playing) return
            const v = view.current!
            const p = v.pickPlane(e.clientX, e.clientY)
            if (cursor.current) cursor.current.textContent = p ? home(p) + ' · ' + p.x + ', ' + p.z : ''
            v.hover(p ? [p] : [])
          }}
          onPointerLeave={() => view.current!.hover([])}
          onPointerUp={(e) => {
            const start = down.current
            down.current = undefined
            if (e.button || !start || playing || Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 4)
              return
            const v = view.current!
            const p =
              g.kind === 'patrol' && active === 0
                ? v.pickContext(e.clientX, e.clientY)?.point
                : v.pickPlane(e.clientX, e.clientY)
            if (!p) return
            edit(p)
            pick(p)
          }}
        />
        <canvas hidden={playing} aria-hidden ref={overlay} />
        <div className="mapName glass">
          {playing
            ? (frame ? 'Shot ' + (frame.index + 1) : 'Delay') + ' · Orthographic preview'
            : hint
              ? 'Pick ' + hint
              : 'Select a row to move a target'}
        </div>
        {playing && frame?.line && (
          <div className="sceneLine glass">
            {g.name} · {frame.line}
          </div>
        )}
      </div>
      <div className="designCoords">
        <span>
          {playing
            ? 'Client perspective and easing will differ.'
            : 'Drag to pan · Right-drag to orbit · Scroll to zoom'}
        </span>
        <span className="right mono" ref={cursor} />
      </div>
    </div>
  )
}
