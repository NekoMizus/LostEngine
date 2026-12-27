import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Undo2 } from 'lucide-react'
import {
  componentAtLine,
  dragBounds,
  interfaceLayout,
  layoutAt,
  layoutEdit,
  shown,
  type Bounds,
  type Component,
  type InterfaceLayout,
} from '../formats/interface.ts'
import { framePixels, graphic } from '../formats/pixels.ts'
import { pixels } from './pixel-view.tsx'
import { Numeric } from '../ui/widgets.tsx'
import { report } from '../core/store.ts'

type Graphics = Map<string, OffscreenCanvas>
function useGraphics(layout: InterfaceLayout) {
  const [images, update] = useState<Graphics>(new Map())
  const names = [
    ...new Set(
      layout.components
        .flatMap(({ definition: { fields } }) => [fields.graphic, fields.activegraphic])
        .filter(Boolean),
    ),
  ]
    .sort()
    .join('\n')
  useEffect(() => {
    let live = true
    const groups = new Map<string, Map<string, number>>()
    for (const value of names.split('\n')) {
      const g = graphic(value)
      if (!g) continue
      if (!groups.has(g.symbol)) groups.set(g.symbol, new Map())
      groups.get(g.symbol)!.set(value, g.frame)
    }
    const result: Graphics = new Map()
    async function load() {
      for (const [symbol, frames] of groups) {
        if (!live) return
        try {
          const sheet = await window.studio.sheet('sprite', symbol)
          if (!live) return
          if (sheet.reason) continue
          for (const [key, frame] of frames) {
            if (frame >= sheet.layout.count) continue
            const data = framePixels(sheet.image, sheet.layout, frame)
            const canvas = new OffscreenCanvas(data.width, data.height)
            canvas.getContext('2d')!.putImageData(pixels(data), 0, 0)
            result.set(key, canvas)
          }
        } catch {
          /* Missing and unsupported graphics use a labeled outline. */
        }
      }
      if (live) update(result)
    }
    void load().catch(report)
    return () => {
      live = false
    }
  }, [names])
  return images
}

function sprite(c: Component, active: boolean) {
  const f = c.definition.fields
  return active && f.activegraphic ? f.activegraphic : f.graphic
}

function fallback(c: Component, images: Graphics, active: boolean) {
  const f = c.definition.fields
  const key = sprite(c, active)
  if (f.type === 'graphic') return images.has(key) ? '' : 'Missing ' + (key ?? 'graphic')
  if (f.type === 'text') return !f.text || /%[1-5]/.test(f.text) ? 'Runtime text' : ''
  if (c.stride)
    return (f.type === 'inv' ? 'Inventory' : 'Item text') + ' · ' + c.local.width + ' × ' + c.local.height
  if (['rect', 'layer', 'overlay'].includes(f.type)) return ''
  return (f.type || 'Unknown') + ' · ' + c.definition.symbol
}

function draw(ctx: CanvasRenderingContext2D, c: Component, images: Graphics, active: boolean) {
  const { x, y, width, height } = c.bounds
  const { fields: f } = c.definition
  ctx.save()
  ctx.beginPath()
  ctx.rect(c.clip.x, c.clip.y, c.clip.width, c.clip.height)
  ctx.clip()
  const placeholder = fallback(c, images, active)
  const color = '#' + ((Number(f.colour) || 0) & 0xffffff).toString(16).padStart(6, '0')
  if (placeholder) {
    ctx.strokeStyle = ctx.fillStyle = '#cfb6ef'
    ctx.setLineDash([3, 2])
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1)
    ctx.font = '10px sans-serif'
    ctx.fillText(placeholder, x + 2, y + 11)
  } else if (f.type === 'graphic') {
    ctx.drawImage(images.get(sprite(c, active))!, x, y)
  } else if (f.type === 'text') {
    const size = f.font === 'p11_full' ? 11 : 12
    ctx.font = (f.font === 'b12_full' ? 'bold ' : '') + size + 'px sans-serif'
    const centered = f.center === 'yes'
    ctx.textAlign = centered ? 'center' : 'left'
    ctx.fillStyle = color
    if (f.shadowed === 'yes') {
      ctx.shadowColor = '#000'
      ctx.shadowOffsetX = 1
      ctx.shadowOffsetY = 1
    }
    f.text
      .replace(/@\w{3}@/g, '')
      .split('\\n')
      .forEach((s, i) => ctx.fillText(s, x + (centered ? width / 2 : 0), y + (i + 1) * size))
  } else if (f.type === 'rect') {
    ctx.fillStyle = ctx.strokeStyle = color
    ctx.globalAlpha = 1 - (Number(f.trans) || 0) / 256
    if (f.fill === 'yes') ctx.fillRect(x, y, width, height)
    else ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1)
  } else {
    ctx.strokeStyle = '#8797a878'
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1)
  }
  ctx.restore()
}

type Gesture = { component: Component; before: string; resize: boolean; x: number; y: number }
export function InterfaceEditor({
  layout,
  text,
  change,
  line,
  jump,
}: {
  layout: InterfaceLayout
  text: string
  change: (s: string) => void
  line: number
  jump: (n: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    drag = useRef<Gesture>(null)
  const { components, root } = layout
  const [selected, choose] = useState(() => componentAtLine(components, line)?.definition.symbol)
  const [variant, toggle] = useState(() => /^\s*activegraphic\s*=/.test(text.split(/\r?\n/)[line - 1] ?? ''))
  const row = useRef<HTMLButtonElement>(null)
  useEffect(() => row.current?.scrollIntoView({ block: 'nearest' }), [selected])
  const [snap, step] = useState(1)
  const [undo, history] = useState<string[]>([])
  const [draft, preview] = useState<string>()
  const scene = useMemo(
    () => (draft !== undefined ? interfaceLayout(draft, components[0]?.definition.file ?? '') : layout),
    [layout, draft, components],
  )
  const active = scene.components.find((c) => c.definition.symbol === selected) ?? scene.components[0]
  const images = useGraphics(layout)
  function select(c: Component) {
    if (selected !== c.definition.symbol) toggle(false)
    choose(c.definition.symbol)
    jump(c.definition.line)
  }
  function apply(after: string) {
    if (after === text) return
    history([...undo.slice(-49), text])
    change(after)
  }
  function update(changes: Partial<Bounds>) {
    try {
      apply(layoutEdit(text, active.definition, changes))
    } catch (e) {
      report(e)
    }
  }
  function reset() {
    if (!undo.length) return
    change(undo[undo.length - 1])
    history(undo.slice(0, -1))
  }
  useEffect(() => {
    const el = ref.current
    if (!el || !active) return
    const ctx = el.getContext('2d')!
    function redraw() {
      ctx.clearRect(0, 0, 512, 334)
      for (const c of scene.components) if (shown(c, active)) draw(ctx, c, images, variant && c === active)
      const { bounds: b, parent: p } = active
      ctx.strokeStyle = '#75b9fd'
      ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.width - 1, p.height - 1)
      ctx.fillStyle = ctx.strokeStyle = active.clipped ? '#ff7f61' : '#ffba64'
      ctx.lineWidth = 2
      ctx.strokeRect(b.x, b.y, b.width, b.height)
      ctx.lineWidth = 1
      ctx.fillRect(b.x + b.width - 4, b.y + b.height - 4, 9, 9)
    }
    redraw()
    el.addEventListener('contextrestored', redraw)
    return () => el.removeEventListener('contextrestored', redraw)
  }, [active, images, scene, variant])
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.floor(((e.clientX - rect.left) * 512) / rect.width),
      y: Math.floor(((e.clientY - rect.top) * 334) / rect.height),
    }
  }
  function begin(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return
    const { x, y } = point(e)
    const b = active.bounds
    const resize = Math.abs(x - b.x - b.width) <= 6 && Math.abs(y - b.y - b.height) <= 6
    const component = resize ? active : layoutAt(components, x, y, active)
    if (!component) return
    e.currentTarget.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    select(component)
    drag.current = { component, x, y, resize, before: text }
  }
  function move(e: PointerEvent<HTMLCanvasElement>, done = false) {
    if (!drag.current) return
    const { component, before, x, y, resize } = drag.current
    const p = point(e)
    try {
      const delta = dragBounds(component.local, p.x - x, p.y - y, resize, snap, component.stride)
      const after = layoutEdit(before, component.definition, delta)
      if (done) apply(after)
      else preview(after)
    } catch (e) {
      report(e)
    }
    if (done) {
      drag.current = null
      preview(undefined)
    }
  }
  if (!active) return <p>No component sections. Use Source to edit this file.</p>
  const placeholder = fallback(active, images, variant)
  const key = sprite(active, variant)
  return (
    <div className="interfaceEditor">
      <div className="interfaceTree">
        <strong>Components · {components.length}</strong>
        <div>
          {components.map((c) => (
            <button
              key={c.definition.line}
              ref={selected === c.definition.symbol ? row : undefined}
              style={{ paddingLeft: 8 + Math.min(6, c.depth) * 11 }}
              className={selected === c.definition.symbol ? 'active' : ''}
              title={c.definition.symbol}
              onClick={() => select(c)}
            >
              <span className="ellipsis">{c.definition.symbol}</span>
              <small className="right">{c.definition.fields.type}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="interfacePreview">
        <canvas
          width={512}
          height={334}
          ref={ref}
          aria-label="Interface canvas"
          tabIndex={0}
          onPointerDown={begin}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onPointerCancel={() => {
            drag.current = null
            preview(undefined)
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
              e.preventDefault()
              reset()
              return
            }
            const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
            const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
            if (dx || dy) {
              e.preventDefault()
              const step = e.shiftKey && active.stride ? 1 : snap
              update(dragBounds(active.local, dx * step, dy * step, e.shiftKey, step))
            }
          }}
        />
        <small>
          {root.width} × {root.height} root · Drag to move or resize from the orange corner. Arrow keys nudge.
          Shift resizes.
        </small>
        <small>
          Text metrics are approximate. Graphics draw at native size. Server text and scripts stay inactive.
        </small>
      </div>
      <div className="interfaceFields">
        <strong>{active.definition.symbol}</strong>
        <code>
          {active.definition.fields.type}
          {key ? ' · ' + key : ''}
        </code>
        {active.definition.fields.activegraphic && (
          <label>
            Preview active graphic
            <input type="checkbox" checked={variant} onChange={(e) => toggle(e.target.checked)} />
          </label>
        )}
        {!!active.hiddenBy.length && <small>Previewing hidden layer · {active.hiddenBy.join(' / ')}</small>}
        <small>
          Parent · {active.definition.fields.layer ?? 'root'} ({active.parent.width} × {active.parent.height})
        </small>
        {(['x', 'y', 'width', 'height'] as const).map((k) => {
          const offset = k === 'x' || k === 'y'
          return (
            <Numeric
              key={k}
              label={k[0].toUpperCase() + k.slice(1)}
              value={active.local[k]}
              min={offset ? -32768 : 1}
              max={offset ? 32767 : 65535}
              change={(n) => update({ [k]: n })}
            />
          )
        })}
        <small>
          Client position · {active.bounds.x}, {active.bounds.y}
        </small>
        {active.stride && (
          <small>
            Width and height count slots. The grid spans {active.bounds.width} × {active.bounds.height}{' '}
            pixels.
          </small>
        )}
        <label>
          Snap
          <select aria-label="Snap" value={snap} onChange={(e) => step(+e.target.value)}>
            {[1, 2, 4, 8, 16].map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
        </label>
        <button disabled={!undo.length} onClick={reset}>
          <Undo2 />
          Undo layout
        </button>
        {active.clipped && <small className="danger">Clipped by parent bounds</small>}
        {placeholder && <small>{placeholder} · outline only</small>}
        {layout.warnings.slice(0, 4).map((s, i) => (
          <small className="danger" key={i}>
            {s}
          </small>
        ))}
      </div>
    </div>
  )
}
