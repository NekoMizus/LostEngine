import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Box, Image, Layers, Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react'
import * as T from 'three'
import type { Project } from '../../core/api.ts'
import type { AssetView } from '../../core/import/api.ts'
import { decodeModel } from '../../formats/model.ts'
import { Assets } from '../../renderer/assets.ts'
import { lighting } from '../../renderer/scene.ts'
import { drawScene } from '../../ui/widgets.tsx'
import { Audition } from '../audio.tsx'
import { size } from './format.ts'

type Mesh = NonNullable<AssetView['mesh']>
type Position = { yaw: number; pitch: number; zoom: number }
const initial = { yaw: -0.55, pitch: 0.26, zoom: 1 }
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
type Turn = Dispatch<SetStateAction<Position>>
function zoomBy(turn: Turn, factor: number) {
  turn((p) => ({ ...p, zoom: clamp(p.zoom * factor, 0.15, 8) }))
}
function Scene({
  mesh,
  pos,
  turn,
  step,
  clip,
  variant,
}: {
  mesh: Mesh
  pos: Position
  turn: Turn
  step: number
  clip: number
  variant: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [err, error] = useState('')
  const [version, refresh] = useState(0)
  const assets = useMemo(() => {
    const project: Project = {
      root: '',
      files: [],
      maps: [],
      labels: [],
      revision: mesh.revision,
      nextIds: {},
      diagnostics: [],
      catalog: {
        loc: [],
        flo: [],
        texture: mesh.textures.map((t) => ({
          ...t,
          name: t.symbol,
          kind: 'texture',
          file: '',
          line: 0,
          fields: {},
        })),
      },
      models: mesh.models,
      animations: {},
      animationIds: new Map(),
      textures: Object.fromEntries(mesh.textures.map((t) => [t.symbol, t.bytes])),
    }
    const assets = new Assets(project)
    for (const [name, subunits] of Object.entries(mesh.fractions ?? {}))
      assets.models.set(name, decodeModel(mesh.models[name], subunits))
    return assets
  }, [mesh])
  useEffect(() => {
    let live = true
    const repaint = () => {
      if (live) refresh((n) => n + 1)
    }
    const resize = new ResizeObserver(repaint)
    resize.observe(canvas.current!)
    assets.ready.then(repaint, () => {
      if (live) error('Texture preview unavailable')
    })
    return () => {
      live = false
      resize.disconnect()
      assets.dispose()
    }
  }, [assets])
  useEffect(() => {
    const el = canvas.current!
    if (!el.clientWidth || !el.clientHeight) return
    const width = (el.width = Math.round(el.clientWidth * devicePixelRatio))
    const height = (el.height = Math.round(el.clientHeight * devicePixelRatio))
    const group = mesh.variants[variant] ?? mesh.variants[0]
    const fields = { ...mesh.actor.fields }
    group?.parts.forEach((part, i) => (fields['model' + (i + 1)] = part))
    const actor = { ...mesh.actor, fields, line: variant }
    const seq = mesh.clips[clip]
    const frame = seq?.frames[step % seq.frames.length]
    try {
      const base = assets.geometry(actor, 10)
      if (!base) {
        error('No renderable geometry')
        return
      }
      const geo = frame ? (assets.geometry(actor, 10, frame, true) ?? base) : base
      try {
        const scene = new T.Scene()
        lighting(scene)
        const subject = new T.Mesh(geo.geometry, geo.materials)
        const rest = new T.Mesh(base.geometry, base.materials)
        const scale = (v?: string) => (Number(v) || 128) / 128
        const mirror = fields.mirror === 'yes' || fields.mirror === 'true'
        rest.scale.set(
          scale(fields.resizex ?? fields.resizeh),
          scale(fields.resizey ?? fields.resizev),
          scale(fields.resizez ?? fields.resizeh) * (mirror ? -1 : 1),
        )
        rest.rotation.y = T.MathUtils.degToRad(Number(fields.angle) || 0)
        subject.scale.copy(rest.scale)
        subject.rotation.copy(rest.rotation)
        const bounds = new T.Box3().setFromObject(rest)
        subject.position.sub(bounds.getCenter(new T.Vector3()))
        scene.add(subject)
        const dim = bounds.getSize(new T.Vector3()),
          aspect = width / height
        const radius = (Math.max(dim.x, dim.z, dim.y, 0.05) * 0.67) / (pos.zoom * Math.min(1, aspect))
        const camera = new T.OrthographicCamera(
          -radius * aspect,
          radius * aspect,
          radius,
          -radius,
          0.01,
          Math.max(500, 100 * radius),
        )
        camera.position
          .set(
            Math.sin(pos.yaw) * Math.cos(pos.pitch),
            Math.sin(pos.pitch),
            Math.cos(pos.yaw) * Math.cos(pos.pitch),
          )
          .multiplyScalar(Math.max(25, radius * 20))
        camera.lookAt(0, 0, 0)
        drawScene(el, scene, camera)
        error('')
      } finally {
        if (geo !== base) geo.geometry.dispose()
      }
    } catch {
      error('Could not render this model.')
    }
  }, [mesh, assets, pos, step, clip, variant, version])
  const drag = useRef<{ x: number; y: number } | undefined>(undefined)
  function rotate(x: number, y: number) {
    turn((p) => ({ ...p, yaw: p.yaw - x, pitch: clamp(p.pitch + y, -1.5, 1.5) }))
  }
  return (
    <>
      <canvas
        ref={canvas}
        className="libModel"
        tabIndex={0}
        aria-label={'Rotate ' + mesh.actor.name + ' with arrow keys or drag'}
        onKeyDown={(e) => {
          if (['ArrowUp', 'ArrowRight', 'ArrowLeft', 'ArrowDown'].includes(e.key)) {
            e.preventDefault()
            rotate(
              e.key === 'ArrowLeft' ? -0.2 : e.key === 'ArrowRight' ? 0.2 : 0,
              e.key === 'ArrowUp' ? 0.2 : e.key === 'ArrowDown' ? -0.2 : 0,
            )
          }
        }}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onLostPointerCapture={() => (drag.current = undefined)}
        onPointerMove={(e) => {
          const prev = drag.current
          if (prev) {
            rotate((e.clientX - prev.x) * 0.012, (e.clientY - prev.y) * 0.012)
            drag.current = { x: e.clientX, y: e.clientY }
          }
        }}
        onWheel={(e) => zoomBy(turn, Math.exp(-e.deltaY * 0.001))}
      />
      {err && <small className="libOverlay">{err}</small>}
    </>
  )
}

function Sprite({
  image,
  step,
  zoom,
  sheet,
  choose,
}: {
  image: NonNullable<AssetView['graphic']>
  step: number
  zoom: number
  sheet: boolean
  choose: (index: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width: w, height: h, count, data } = image
  const columns = sheet ? clamp(Math.round(Math.sqrt((count * h) / w)), 1, count) : 1
  const width = columns * w,
    height = sheet ? Math.ceil(count / columns) * h : h
  useEffect(() => {
    const context = canvas.current!.getContext('2d')!
    context.clearRect(0, 0, width, height)
    for (let i = 0; i < (sheet ? count : 1); i++) {
      const start = (sheet ? i : step % count) * w * h * 4
      const pixels = new Uint8ClampedArray(data.subarray(start, start + w * h * 4))
      context.putImageData(new ImageData(pixels, w, h), (i % columns) * w, Math.floor(i / columns) * h)
    }
  }, [step, sheet, data, columns, count, height, width, h, w])
  return (
    <canvas
      ref={canvas}
      className="libSprite"
      width={width}
      height={height}
      style={{
        width: width * clamp((sheet ? 320 : 210) / Math.max(width, height), 0.02, 8) * zoom,
        cursor: sheet ? 'zoom-in' : 'auto',
      }}
      aria-label={sheet ? 'Sprite sheet' : 'Graphic frame ' + ((step % count) + 1)}
      onClick={(e) => {
        if (!sheet) return
        const r = e.currentTarget.getBoundingClientRect()
        const x = Math.floor(((e.clientX - r.x) * columns) / r.width)
        const y = Math.floor(((e.clientY - r.y) * height) / (h * r.height))
        const index = y * columns + x
        if (index >= 0 && index < count) choose(index)
      }}
    />
  )
}

type MapData = NonNullable<AssetView['map']>
function Square({ data, plane, layer }: { data: MapData; plane: number; layer: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [tile, inspect] = useState('')
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    ctx.clearRect(0, 0, 256, 256)
    for (let x = 0; x < 64; x++)
      for (let z = 0; z < 64; z++) {
        const k = plane * 4096 + x * 64 + z,
          y = 63 - z
        const rgb = data.colors[k] || 0x262c34
        ctx.fillStyle = '#' + rgb.toString(16).padStart(6, '0')
        ctx.fillRect(x * 4, y * 4, 4, 4)
        if (layer === 'Height') {
          const level = data.tiles[k] >>> 24
          ctx.fillStyle = 'hsl(209 35% ' + (12 + level / 3) + '%)'
          ctx.fillRect(x * 4, y * 4, 4, 4)
        }
        if (layer === 'Scenery' || layer === 'All layers' || layer === 'Differences') {
          for (const { shape, angle } of data.locs.get(k) ?? []) {
            ctx.fillStyle = '#20191bcc'
            if (shape === 0 || shape === 2) {
              for (let edge = angle; edge <= angle + Number(shape === 2); edge++) {
                const dir = edge % 4
                ctx.fillRect(
                  x * 4 + (dir === 2 ? 3 : 0),
                  y * 4 + (dir === 3 ? 3 : 0),
                  dir % 2 ? 4 : 1,
                  dir % 2 ? 1 : 4,
                )
              }
            } else if (shape !== 22 || layer === 'Scenery') {
              const size = shape >= 9 && shape !== 22 ? 2 : 1
              ctx.fillRect(x * 4 + 1, y * 4 + 1, size, size)
            }
          }
        }
        if (layer === 'Spawns' || layer === 'All layers') {
          for (const spawn of data.spawns.get(k) ?? []) {
            ctx.fillStyle = spawn.kind === 'npc' ? '#ffe488' : '#79faff'
            ctx.fillRect(x * 4, y * 4, 4, 4)
          }
        }
        if (layer === 'Differences' && data.differences?.[k]) {
          ctx.fillStyle = '#ff8a4460'
          ctx.fillRect(x * 4, y * 4, 4, 4)
          ctx.fillStyle = '#ffae70'
          ctx.fillRect(x * 4 + 1, y * 4 + 1, 1, 1)
        }
      }
  }, [data, plane, layer])
  return (
    <>
      <canvas
        className="libMap"
        width={256}
        height={256}
        ref={canvas}
        aria-label={'Map plane ' + plane}
        onMouseLeave={() => inspect('')}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const x = Math.floor(((e.clientX - rect.left) * 64) / rect.width),
            z = 63 - Math.floor(((e.clientY - rect.top) * 64) / rect.height)
          const k = plane * 4096 + x * 64 + z
          const info = ['X ' + x, 'Z ' + z, 'Height ' + (data.tiles[k] >>> 24)]
          if (layer === 'Terrain') {
            const u = data.floors[k] >>> 16,
              o = data.floors[k] & 65535
            if (u) info.push('Underlay ' + (u - 1))
            if (o)
              info.push(
                'Overlay ' +
                  (o - 1) +
                  ' shape ' +
                  ((data.tiles[k] >>> 16) & 255) +
                  ' turn ' +
                  ((data.tiles[k] >>> 8) & 255),
              )
            info.push('Flags ' + (data.tiles[k] & 255))
          }
          if (layer === 'Differences') {
            const bits = data.differences?.[k] ?? 0
            info.push(
              bits
                ? 'Changed ' + ['terrain', 'scenery', 'spawns'].filter((_, i) => bits & (1 << i)).join(', ')
                : 'Unchanged',
            )
          }
          if (layer === 'Scenery' || layer === 'All layers')
            for (const p of data.locs.get(k)?.slice(0, 5) ?? [])
              info.push('Loc ' + p.id + ' shape ' + p.shape + ' turn ' + p.angle)
          if (layer === 'Spawns' || layer === 'All layers')
            for (const p of data.spawns.get(k)?.slice(0, 5) ?? [])
              info.push((p.kind === 'npc' ? 'NPC ' : 'Item ') + p.id + (p.count > 1 ? ' × ' + p.count : ''))
          inspect(info.join(' · '))
        }}
      />
      {tile && <small className="libOverlay">{tile}</small>}
    </>
  )
}

function Panel({ components }: { components: NonNullable<AssetView['components']> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    ctx.clearRect(0, 0, 512, 334)
    const names = new Map(components.map((c) => [c.name, c.fields]))
    for (const { fields: f } of components.slice(0, 2000)) {
      let x = +f.x || 0,
        y = +f.y || 0,
        layer = f.layer
      for (let i = 0; layer && i < 64; i++) {
        const parent = names.get(layer)
        if (!parent) break
        x += +parent.x || 0
        y += +parent.y || 0
        layer = parent.layer
      }
      ctx.strokeStyle = '#7d8999'
      ctx.fillStyle = f.colour ? '#' + (+f.colour & 0xffffff).toString(16).padStart(6, '0') : '#8896ae'
      if (f.fill === 'yes') ctx.fillRect(x, y, +f.width, +f.height)
      else ctx.strokeRect(x, y, +f.width, +f.height)
      if (f.text) ctx.fillText(f.text, x + 1, y + 11, +f.width)
    }
  }, [components])
  return <canvas className="libMap" width={512} height={334} ref={canvas} aria-label="Component layout" />
}

export function Preview({
  views,
  labels,
  comparing,
  paused,
}: {
  views: AssetView[]
  labels?: string[]
  comparing: boolean
  paused: boolean
}) {
  const source = views.at(-1)!
  const [pos, turn] = useState(initial)
  const [step, seek] = useState(0),
    [clip, pick] = useState(-1),
    [variant, shape] = useState(0)
  const [sheet, showSheet] = useState(source.kind === 'font')
  const [playing, play] = useState(false),
    [plane, level] = useState(0),
    [layer, select] = useState('All layers')
  const geo = source.mesh ?? views[0].mesh
  const graphic = source.graphic ?? views[0].graphic
  const animation = geo?.clips[clip]
  const length = animation?.frames.length ?? graphic?.count ?? 1
  useEffect(() => {
    if (paused || !playing || length < 2) return
    const delay = animation ? (animation.frames[step % length]?.delay || 1) * 20 : 140
    const timer = setTimeout(() => seek((i) => (i + 1) % length), Math.max(20, delay))
    return () => clearTimeout(timer)
  }, [step, animation, length, playing, paused])
  useEffect(() => {
    seek(0)
    play(false)
    showSheet(source.kind === 'font')
    pick(['animset', 'seq'].includes(source.kind) && geo?.clips.length ? 0 : -1)
  }, [source.id, source.kind, geo?.clips.length, labels?.at(-1)])
  const zoom = !!(geo || graphic)
  return (
    <div className="libPreview">
      <div className="libCompare">
        {views.map((v, i) => {
          const current = views.length > 1 && !i
          const mesh = v.mesh
          const color = v.materialColour ?? (v.kind === 'flo' ? v.fields?.colour : undefined)
          const visual = !!(mesh || v.graphic || v.map || v.components || v.audio || color !== undefined)
          return (
            <div className="libView" key={v.kind + v.id + i}>
              <div>
                <b>{labels?.[i] ?? (current ? 'Current' : comparing ? 'Incoming' : 'Preview')}</b>
                <span title={v.title}>{v.title}</span>
              </div>
              {visual && (
                <div className={'libCanvas' + (v.graphic ? ' transparent' : '')}>
                  {mesh ? (
                    <Scene {...{ mesh, pos, turn, step, clip, variant }} />
                  ) : v.graphic ? (
                    <Sprite
                      image={v.graphic}
                      step={step}
                      zoom={pos.zoom}
                      sheet={sheet && length > 1}
                      choose={(i) => {
                        showSheet(false)
                        seek(i)
                      }}
                    />
                  ) : v.audio ? (
                    <Audition file={v.audio} reviewing={paused} />
                  ) : v.map ? (
                    <Square data={v.map} plane={plane} layer={layer} />
                  ) : v.components ? (
                    <Panel components={v.components} />
                  ) : color !== undefined ? (
                    <div
                      className="libSwatch"
                      style={{ backgroundColor: '#' + (+color & 0xffffff).toString(16).padStart(6, '0') }}
                    />
                  ) : null}
                </div>
              )}
              {v.warning && <div className="libWarn">{v.warning}</div>}
              <small>
                {v.size ? size(v.size) + ' · ' : ''}
                {v.materialColour !== undefined ? (
                  'Average material colour'
                ) : v.graphic ? (
                  <>
                    <Image />
                    {v.graphic.width} × {v.graphic.height} · {v.graphic.count}{' '}
                    {v.graphic.count === 1 ? 'frame' : 'frames'}
                  </>
                ) : v.mesh ? (
                  <>
                    <Box />
                    {v.stats?.Faces
                      ? v.stats.Faces + ' faces · ' + v.stats.Vertices + ' vertices'
                      : v.mesh.actor.name}
                  </>
                ) : v.map ? (
                  <>
                    <Layers />
                    Plane {plane} · {v.stats?.MAP ?? 'No terrain'}
                  </>
                ) : v.components ? (
                  'Layout preview'
                ) : (
                  (v.file ?? v.kind)
                )}
              </small>
            </div>
          )
        })}
      </div>
      {(zoom || source.map) && (
        <div className="libControls">
          {zoom && (
            <>
              <button aria-label="Zoom out" onClick={() => zoomBy(turn, 0.8)}>
                <Minus />
              </button>
              <small>{Math.round(pos.zoom * 100)}%</small>
              <button aria-label="Zoom in" onClick={() => zoomBy(turn, 1.25)}>
                <Plus />
              </button>
              <button aria-label="Reset view" onClick={() => turn(initial)}>
                <RotateCcw />
              </button>
            </>
          )}
          {geo && geo.variants.length > 1 && (
            <select aria-label="Model variant" value={variant} onChange={(e) => shape(+e.target.value)}>
              {geo.variants.map((v, i) => (
                <option value={i} key={i}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
          {!!geo?.clips.length && (
            <select
              aria-label="Preview sequence"
              value={clip}
              onChange={(e) => {
                pick(+e.target.value)
                play(false)
                seek(0)
              }}
            >
              <option value={-1}>Rest pose</option>
              {geo.clips.map((c, i) => (
                <option value={i} key={i}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {graphic && length > 1 && (
            <button
              onClick={() => {
                play(false)
                showSheet(!sheet)
              }}
            >
              {sheet ? 'Single frame' : 'Show sheet'}
            </button>
          )}
          {length > 1 && !sheet && (
            <>
              <button
                aria-label={playing ? 'Pause animation' : 'Play animation'}
                onClick={() => play(!playing)}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <input
                aria-label="Preview frame"
                type="range"
                min={0}
                max={length - 1}
                value={step % length}
                onChange={(e) => {
                  play(false)
                  seek(+e.target.value)
                }}
              />
              <small>
                {(step % length) + 1} / {length}
              </small>
            </>
          )}
          {source.map && (
            <>
              <select aria-label="Map plane" value={plane} onChange={(e) => level(+e.target.value)}>
                {[0, 1, 2, 3].map((i) => (
                  <option key={i} value={i}>
                    Plane {i}
                  </option>
                ))}
              </select>
              <select aria-label="Map layer" value={layer} onChange={(e) => select(e.target.value)}>
                {[
                  'All layers',
                  'Terrain',
                  'Height',
                  'Scenery',
                  'Spawns',
                  ...(source.map.differences ? ['Differences'] : []),
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              {layer === 'Differences' && source.map.differences && (
                <small>
                  {source.map.differences
                    .subarray(plane * 4096, (plane + 1) * 4096)
                    .filter(Boolean)
                    .length.toLocaleString()}{' '}
                  / 4,096 tiles changed
                </small>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
