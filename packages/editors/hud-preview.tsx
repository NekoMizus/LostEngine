import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Crosshair, MousePointerClick, Move } from 'lucide-react'
import { get } from '../core/store.ts'
import type { HudSource } from '../core/hud.ts'
import {
  hudPanel,
  hasPrayers,
  iconKey,
  orbBounds,
  orbLimits,
  positionOrb,
  type HudDesign,
  type HudOrb,
  type HudRequest,
  type OrbState,
  type PackedHud,
} from '../formats/hud.ts'
import { key, origin, squareName } from '../formats/map.ts'
import { framePixels } from '../formats/pixels.ts'
import { orbClip, orbText, paintOrb, spriteCanvas } from '../ui/hud.ts'
import { overlay } from '../ui/hud-overlay.ts'
import { HudNumber, frame, type Sheets } from './hud-controls.tsx'

function sample(orb: HudOrb): OrbState {
  const maximum = typeof orb.maximum === 'number' ? orb.maximum : 99
  const fraction =
    orb.metric === 'run' ? 0.68 : orb.metric === 'special' ? 1 : orb.metric === 'stat:prayer' ? 0.54 : 0.82
  return { value: Math.round(maximum * fraction), maximum, primary: orb.primary, prayers: 0, active: false }
}
export function OrbThumbnail({ orb, sheets }: { orb: HudOrb; sheets: Sheets }) {
  const thumb = { ...orb, number: 'hidden' as const, size: 28 }
  return (
    <canvas
      aria-hidden
      ref={(el) => {
        if (el) paintOrb(el, thumb, sample(orb), frame(sheets, orb))
      }}
    />
  )
}

// A north-up sample around the editor cursor. Use the project's frame and floor
// colors without relying on a running Engine or the client's dynamic map buffer.
function paintMap(canvas: HTMLCanvasElement, sheets: Sheets) {
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  const { region, selection, project } = get()
  const floors = new Map(project!.catalog.flo?.map((d) => [d.id + 1, Number(d.fields.colour)]))
  const { cx, cy, width, height } = hudPanel
  ctx.fillStyle = '#2c251e'
  ctx.fillRect(0, 0, width, height)
  const back = sheets.get('back'),
    mask = sheets.get('mapback'),
    compass = sheets.get('compass')
  if (back) ctx.drawImage(spriteCanvas(back.image), -hudPanel.left, 0)
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(cx, cy, 73, 75, 0, 0, 2 * Math.PI)
  ctx.clip()
  for (let i = -19; i <= 19; i++)
    for (let j = -19; j <= 19; j++) {
      const x = selection.x + i,
        z = selection.z + j
      const tile = region[squareName(x, z)]?.land.get(key({ x: x & 63, z: z & 63, level: selection.level }))
      const color = tile && floors.get(tile.o || tile.u)
      const c = color && color !== 0xff00ff ? color : 0x526036
      const shade = 1.15 + ((x * 59 + z * 27 + x * z) % 13) * 0.01
      ctx.fillStyle =
        'rgb(' +
        [c >> 16, (c >> 8) & 255, c & 255].map((v) => Math.min(255, Math.round(v * shade))).join(',') +
        ')'
      ctx.fillRect(cx + i * 4 - 2, cy - j * 4 - 2, 4, 4)
    }
  for (const [name, square] of Object.entries(region)) {
    const offset = origin(name)
    for (const item of [...square.locs, ...square.spawns]) {
      if (item.level !== selection.level) continue
      const x = cx + (item.x + offset.x - selection.x) * 4 - 2,
        y = cy - (item.z + offset.z - selection.z) * 4 - 2
      if (x < cx - 78 || x > cx + 78 || y < cy - 78 || y > cy + 78) continue
      if ('type' in item) {
        ctx.fillStyle = item.type === 'NPC' ? '#ffff00' : '#eb4535'
        ctx.fillRect(x + 1, y + 1, 2, 2)
      } else if (item.shape <= 3) {
        ctx.fillStyle = '#ddd2ba'
        ctx.fillRect(
          x + (item.angle === 2 ? 3 : 0),
          y + (item.angle === 3 ? 3 : 0),
          item.angle % 2 ? 4 : 1,
          item.angle % 2 ? 1 : 4,
        )
      } else if (item.shape === 10) {
        ctx.fillStyle = '#141b1670'
        ctx.fillRect(x, y, 4, 4)
      }
    }
  }
  ctx.fillStyle = 'white'
  ctx.fillRect(cx - 1, cy - 1, 3, 3)
  ctx.restore()
  if (compass) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(50, 20, 16.5, 0, 2 * Math.PI)
    ctx.clip()
    ctx.drawImage(spriteCanvas(compass.image), 25, -5)
    ctx.restore()
  }
  if (mask) ctx.drawImage(spriteCanvas(mask.image), 34, 4)
}

function Simulation({
  layout,
  values,
  command,
}: {
  layout: PackedHud
  values: OrbState[]
  command: (r: HudRequest) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<ReturnType<typeof overlay> | null>(null)
  const handler = useRef(command)
  handler.current = command
  useLayoutEffect(() => {
    const host = document.createElement('div')
    host.className = 'hudSim'
    container.current!.append(host)
    view.current = overlay(host, layout, (r) => handler.current(r), true)
    return () => view.current?.dispose()
  }, [layout])
  useLayoutEffect(
    () => view.current?.update({ orbs: values, prayerLevel: 99, members: true, enabled: true }),
    [values, layout],
  )
  return <div ref={container} />
}

export function HudPreview({
  design,
  info,
  sheets,
  selected,
  select,
  change,
}: {
  design: HudDesign
  info: HudSource
  sheets: Sheets
  selected?: HudOrb
  select: (id: string) => void
  change: (o: HudOrb) => void
}) {
  const [snap, setSnap] = useState(false)
  const [testing, test] = useState(false)
  const [note, notify] = useState('')
  const [samples, simulate] = useState(new Map<string, OrbState>())
  const [controls, toggle] = useState({ run: false, special: false, prayers: 0 })
  const [hover, highlight] = useState('')
  const [moving, move] = useState<HudOrb>()
  const drag = useRef<{ orb: HudOrb; x: number; y: number } | null>(null)
  const board = useRef<HTMLDivElement>(null),
    map = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const el = board.current!
    const observer = new ResizeObserver(() =>
      el.style.setProperty('--zoom', String(el.clientWidth / hudPanel.width)),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    paintMap(map.current!, sheets)
  }, [sheets])
  const bindings = JSON.stringify(design.orbs.map((o) => [o.id, o.metric, o.maximum, o.primary, o.actions]))
  useEffect(() => {
    notify('')
    simulate(new Map())
    toggle({ run: false, special: false, prayers: 0 })
  }, [bindings])
  const layout = useMemo(() => {
    const icons: PackedHud['icons'] = {}
    const orbs = design.orbs
    const prayers = orbs.some(hasPrayers) ? info.prayers : []
    for (const o of orbs) {
      const image = frame(sheets, o)
      if (o.icon && image) icons[iconKey(o.icon)] = { ...image, pixels: Array.from(image.pixels) }
    }
    const sheet = sheets.get('prayeron')
    if (sheet)
      for (let i = 0; i < Math.min(prayers.length, sheet.layout.count); i++) {
        const image = framePixels(sheet.image, sheet.layout, i)
        icons['prayeron,' + i] = { ...image, pixels: Array.from(image.pixels) }
      }
    return { ...design, prayers, icons }
  }, [design, info, sheets])
  function value(o: HudOrb) {
    const state = samples.get(o.id) ?? sample(o)
    if (!testing) return state
    const kind = o.actions.find((a) => a.id === state.primary)?.kind
    const active =
      kind === 'prayers'
        ? !!state.prayers && controls.prayers === state.prayers
        : kind === 'run' || kind === 'special'
          ? controls[kind]
          : false
    return { ...state, active }
  }
  function adjust(o: HudOrb, patch: Partial<OrbState>) {
    simulate(new Map(samples).set(o.id, { ...(samples.get(o.id) ?? sample(o)), ...patch }))
  }
  function command(request: HudRequest) {
    const o = design.orbs.find((o) => o.id === request.orb)!
    const state = value(o)
    select(o.id)
    if (request.kind === 'prayers') {
      adjust(o, { prayers: request.mask })
      notify('Preview prayer selection saved for this orb.')
    } else if (request.kind === 'default') {
      adjust(o, { primary: request.action || o.primary, active: false })
      notify('Preview left-click action changed.')
    } else {
      const a = o.actions.find((a) => a.id === (request.action ?? state.primary))
      if (!a) return
      if (a.kind === 'prayers' && !state.prayers) return notify('Right-click and set up quick prayers first.')
      if (a.kind === 'prayers')
        toggle({ ...controls, prayers: controls.prayers === state.prayers ? 0 : state.prayers })
      if (a.kind === 'run' || a.kind === 'special') toggle({ ...controls, [a.kind]: !controls[a.kind] })
      notify(a.kind === 'script' ? 'Would call [proc,' + a.procedure + ']' : a.label + ' · simulated')
    }
  }
  function dragTo(e: PointerEvent) {
    if (!drag.current) return
    const { orb, x, y } = drag.current
    const scale = hudPanel.width / board.current!.getBoundingClientRect().width
    return positionOrb(orb, orb.x + (e.clientX - x) * scale, orb.y + (e.clientY - y) * scale, snap)
  }
  const current = moving ?? selected
  const state = current && value(current)
  const limits = current && orbLimits(current)
  const hovered = design.orbs.find((o) => o.id === hover)
  const noPrayers =
    layout.orbs.some(hasPrayers) &&
    (!layout.prayers.length || !layout.icons['prayeron,' + (layout.prayers.length - 1)])
  return (
    <section className="hudPreview">
      <div className="hudRow hudModes">
        <button className={!testing ? 'active' : ''} onClick={() => test(false)}>
          <Move />
          Arrange
        </button>
        <button
          className={testing ? 'active' : ''}
          disabled={!current || noPrayers}
          onClick={() => {
            test(true)
            notify('')
            highlight('')
          }}
        >
          <MousePointerClick />
          Try clicks
        </button>
        <button
          className={'right ' + (snap ? 'active' : '')}
          disabled={testing}
          aria-pressed={snap}
          onClick={() => setSnap(!snap)}
        >
          <Crosshair />
          Snap to arc
        </button>
      </div>
      <div className="hudStage">
        <div className="hudBoard" ref={board}>
          <div className="hudNative">
            <canvas ref={map} width={hudPanel.width} height={hudPanel.height} aria-label="Minimap sample" />
            {snap && !testing && <div className="hudArc" />}
            {testing && !noPrayers ? (
              <Simulation layout={layout} values={design.orbs.map(value)} command={command} />
            ) : (
              design.orbs.map((original) => {
                const o = moving?.id === original.id ? moving : original
                const b = orbBounds(o)
                return (
                  <div
                    className="hudObject"
                    key={o.id}
                    style={{ left: b.x, top: b.y, width: b.width, height: b.height }}
                  >
                    {o.id === selected?.id && <span />}
                    <button
                      aria-label={'Move ' + o.name}
                      style={{ clipPath: orbClip(o) }}
                      onPointerEnter={() => highlight(o.id)}
                      onPointerLeave={() => highlight('')}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return
                        select(o.id)
                        e.currentTarget.setPointerCapture(e.pointerId)
                        drag.current = { orb: o, x: e.clientX, y: e.clientY }
                      }}
                      onPointerMove={(e) => {
                        const next = dragTo(e)
                        if (next) move(next)
                      }}
                      onPointerUp={(e) => {
                        if (!drag.current) return
                        const next = dragTo(e)
                        if (next && (drag.current.x !== e.clientX || drag.current.y !== e.clientY))
                          change(next)
                        drag.current = null
                        move(undefined)
                      }}
                      onLostPointerCapture={() => {
                        drag.current = null
                        move(undefined)
                      }}
                      onFocus={() => select(o.id)}
                      onKeyDown={(e) => {
                        if (!e.key.startsWith('Arrow')) return
                        e.preventDefault()
                        const step = e.shiftKey ? 5 : 1
                        change(
                          positionOrb(
                            o,
                            o.x + step * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')),
                            o.y + step * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')),
                          ),
                        )
                      }}
                    >
                      <canvas
                        ref={(el) => {
                          if (el) paintOrb(el, o, value(o), frame(sheets, o), hover === o.id)
                        }}
                      />
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
      <p className="hudHint" aria-live="polite">
        {testing
          ? note || 'Left-click to simulate an action. Right-click to try its menu.'
          : hovered
            ? orbText(hovered, value(hovered))
            : 'Drag an orb or use the arrow keys. Hold Shift to move five pixels.'}
      </p>
      {current && state && limits && (
        <>
          <div key={current.id} className="hudRow hudPosition">
            <HudNumber
              label="Center X"
              value={current.x}
              min={limits.minX}
              max={limits.maxX}
              change={(x) => change({ ...current, x })}
            />
            <HudNumber
              label="Center Y"
              value={current.y}
              min={limits.minY}
              max={limits.maxY}
              change={(y) => change({ ...current, y })}
            />
            <HudNumber
              label="Diameter"
              min={20}
              max={48}
              value={current.size}
              change={(size) => change(positionOrb({ ...current, size }, current.x, current.y))}
            />
          </div>
          <div className="hudRow hudSample">
            <label>
              Sample{' '}
              {current.metric ? (
                <>
                  <input
                    type="range"
                    aria-label="Sample value"
                    min={0}
                    max={Math.max(1, state.maximum)}
                    value={state.value}
                    onChange={(e) => adjust(current, { value: +e.target.value })}
                  />
                  <output>
                    {state.value} / {state.maximum}
                  </output>
                </>
              ) : (
                'icon'
              )}
            </label>
            <label className="hudCheck">
              <input
                type="checkbox"
                disabled={testing}
                checked={state.active}
                onChange={(e) => adjust(current, { active: e.target.checked })}
              />
              Active
            </label>
          </div>
        </>
      )}
    </section>
  )
}
