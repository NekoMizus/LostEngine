import type { Frame } from '../formats/animation.ts'
import { useState, useEffect, useRef, createContext, useContext, type ReactNode } from 'react'
import * as T from 'three'
import { Search, X, Box, ChevronDown } from 'lucide-react'
import type { Assets } from '../renderer/assets.ts'
import { lighting } from '../renderer/scene.ts'
import type { Definition } from '../formats/definitions.ts'

export function IconButton({
  title,
  children,
  click,
  active,
  disabled,
}: {
  title: string
  children: ReactNode
  click: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      className={'icon ' + (active ? 'active' : '')}
      aria-label={title}
      title={title}
      disabled={disabled}
      onClick={click}
    >
      {children}
    </button>
  )
}
export function SearchBar({
  value,
  change,
  hint,
}: {
  value: string
  change: (s: string) => void
  hint: string
}) {
  return (
    <div className="search">
      <Search />
      <input aria-label={hint} placeholder={hint} value={value} onChange={(e) => change(e.target.value)} />
      {value && (
        <button aria-label="Clear search" onClick={() => change('')}>
          <X />
        </button>
      )}
    </div>
  )
}
export function Section({
  name,
  children,
  initial = true,
}: {
  name: string
  children: ReactNode
  initial?: boolean
}) {
  const [opened, set] = useState(initial)
  return (
    <section>
      <button className="sectionHeader" aria-expanded={opened} onClick={() => set(!opened)}>
        <ChevronDown className={opened ? '' : 'collapsed'} />
        {name}
      </button>
      {opened && <div className="sectionBody">{children}</div>}
    </section>
  )
}
export function Numeric({
  label,
  value,
  change,
  min,
  max,
}: {
  label: string
  value: number
  change: (n: number) => void
  min: number
  max: number
}) {
  const [draft, setDraft] = useState('' + value)
  useEffect(() => setDraft('' + value), [value])
  return (
    <label className="numeric">
      <b>{label}</b>
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={() => {
          if (draft && Number.isInteger(+draft) && +draft >= min && +draft <= max && +draft !== value)
            change(+draft)
          else setDraft('' + value)
        }}
      />
    </label>
  )
}
export const AssetContext = createContext<Assets>(null!)
let preview: T.WebGLRenderer
export function drawScene(canvas: HTMLCanvasElement, scene: T.Scene, camera: T.Camera) {
  preview ??= new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  preview.setSize(canvas.width, canvas.height)
  preview.render(scene, camera)
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(preview.domElement, 0, 0)
  return preview.domElement
}
function paint(
  canvas: HTMLCanvasElement,
  assets: Assets,
  d: Definition,
  yaw: number,
  frame?: Frame,
  transient = false,
) {
  const ctx = canvas.getContext('2d')!
  const w = canvas.width,
    h = canvas.height
  ctx.clearRect(0, 0, w, h)
  if (d.kind === 'texture' || d.kind === 'flo') {
    const id = d.kind === 'texture' ? d.id : assets.textureIds.get(d.fields.texture)
    const tex = id === undefined ? undefined : assets.textures.get(id)
    if (tex) {
      const pixels: ImageData = tex.image
      const source = new OffscreenCanvas(pixels.width, pixels.height)
      source.getContext('2d')!.putImageData(pixels, 0, 0)
      ctx.drawImage(source, (w - h) / 2, 0, h, h)
    } else if (d.kind === 'flo') {
      ctx.fillStyle =
        '#' +
        Number(d.fields.colour ?? 0)
          .toString(16)
          .padStart(6, '0')
      ctx.fillRect((w - h) / 2, 0, h, h)
    }
    return true
  }
  const geo = assets.geometry(d, undefined, frame, transient)
  if (!geo) return false
  const scene = new T.Scene()
  lighting(scene)
  const obj = new T.Mesh(geo.geometry, geo.materials)
  const bounds = new T.Box3().setFromObject(obj)
  obj.position.sub(bounds.getCenter(new T.Vector3()))
  scene.add(obj)
  const dim = bounds.getSize(new T.Vector3())
  const r = Math.max(dim.x, dim.y, dim.z, 0.01) * 0.71
  const camera = new T.OrthographicCamera((-r * w) / h, (r * w) / h, r, -r, 0.01, 500)
  camera.position.set(70 * Math.sin(yaw), 34, 70 * Math.cos(yaw))
  camera.lookAt(0, 0, 0)
  drawScene(canvas, scene, camera)
  if (frame || transient) geo.geometry.dispose()
  return true
}
export function Preview({
  def,
  large = false,
  frame,
  transient = false,
}: {
  def: Definition
  large?: boolean
  frame?: Frame
  transient?: boolean
}) {
  const assets = useContext(AssetContext),
    ref = useRef<HTMLCanvasElement>(null)
  const [yaw, setYaw] = useState(0.65)
  const [empty, setEmpty] = useState(false)
  useEffect(() => {
    const canvas = ref.current!
    const redraw = () => setEmpty(!paint(canvas, assets, def, yaw, frame, transient))
    let live = true
    assets.ready.then(() => {
      if (!live) return
      redraw()
      canvas.addEventListener('contextrestored', redraw)
      preview?.domElement.addEventListener('webglcontextrestored', redraw)
    })
    return () => {
      live = false
      canvas.removeEventListener('contextrestored', redraw)
      preview?.domElement.removeEventListener('webglcontextrestored', redraw)
    }
  }, [def, assets, yaw, frame, transient])
  return (
    <div className={'preview ' + (large ? 'large' : '')} title={large ? 'Drag to orbit' : ''}>
      <canvas
        width={large ? 420 : 160}
        height={transient ? 420 : large ? 224 : 120}
        ref={ref}
        onPointerDown={(e) => {
          if (large) e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (large && e.buttons === 1) setYaw((y) => y + e.movementX * 0.025)
        }}
      />
      {empty && <Box />}
    </div>
  )
}
