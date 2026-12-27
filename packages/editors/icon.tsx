import { useContext, useMemo, useRef, useState } from 'react'
import { Contrast, Move, Rotate3d, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react'
import { frameItem, framing, resolved } from '../formats/item.ts'
import type { Field } from '../formats/records.ts'
import { iconSettings, inventoryIcon } from '../renderer/icon.ts'
import { AssetContext, IconButton } from '../ui/widgets.tsx'
import { PixelView } from './pixel-view.tsx'

function useIcon(rows: Field[]) {
  const { project } = useContext(AssetContext)
  return useMemo(() => {
    const fields = Object.fromEntries(rows.map((f) => [f.name, resolved(f.value, project.itemIndex!)]))
    try {
      return { ...inventoryIcon(project.models, fields), settings: iconSettings(fields) }
    } catch (e) {
      return {
        error: (e as Error).message,
        settings: undefined,
        image: undefined,
        clipped: false,
        empty: false,
      }
    }
  }, [project, rows])
}

type Props = {
  text: string
  line: number
  fields: Field[]
  baseline: Field[]
  change: (s: string) => void
  focus: () => void
}
export function IconComposer({ text, line, fields, baseline, change, focus }: Props) {
  const before = useIcon(baseline),
    after = useIcon(fields)
  const [light, swap] = useState(false),
    [pan, mode] = useState(false)
  const drag = useRef<{
    x: number
    y: number
    start: string
    pan: boolean
    settings: ReturnType<typeof iconSettings>
  } | null>(null)
  const { settings } = after
  function zoom(factor: number) {
    if (!settings) return
    change(
      frameItem(text, line, {
        '2dzoom': String(Math.max(1, Math.min(65535, Math.round(settings.zoom * factor)))),
      }),
    )
  }
  function reset() {
    const original = Object.fromEntries(
      framing.map((key) => [key, baseline.findLast((f) => f.name === key)?.value]),
    )
    change(frameItem(text, line, original))
  }
  const preview = (icon: ReturnType<typeof useIcon>, label: string) => (
    <div className="iconPair">
      <b>{label}</b>
      {icon.image ? (
        <>
          <PixelView image={icon.image} name={label + ' enlarged'} />
          <PixelView image={icon.image} name={label + ' at 32 pixels'} />
        </>
      ) : (
        <small className="npcWarning">{icon.error}</small>
      )}
      {icon.empty ? (
        <small className="npcWarning">Outside slot or empty</small>
      ) : (
        icon.clipped && <small className="npcWarning">Clipped by slot</small>
      )}
    </div>
  )
  return (
    <div className={'iconComposer' + (light ? ' light' : '')}>
      <div className="iconTools">
        <button onClick={focus}>Edit icon values</button>
        <IconButton title="Swap light and dark backgrounds" click={() => swap(!light)}>
          <Contrast />
        </IconButton>
      </div>
      <div className="iconCompare">
        {preview(before, 'Before')}
        <div
          className={pan ? 'iconPan' : 'iconTurn'}
          onPointerDown={(e) => {
            if (!settings || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, start: text, pan: pan || e.shiftKey, settings }
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d) return
            const dx = e.clientX - d.x,
              dy = e.clientY - d.y
            const { pitch, yaw, x, y, zoom } = d.settings
            const updates: Record<string, string> = {}
            if (d.pan) {
              const scale = zoom / (16 * e.currentTarget.clientWidth)
              const shift = (v: number, n: number) =>
                String(Math.max(-32768, Math.min(32767, v + Math.round(n * scale))))
              if (dx) updates['2dxof'] = shift(x, dx)
              if (dy) updates['2dyof'] = shift(y, dy)
            } else {
              if (dx) updates['2dyan'] = String((yaw + Math.round(dx * 4)) & 2047)
              if (dy) updates['2dxan'] = String((pitch + Math.round(dy * 4)) & 2047)
            }
            change(frameItem(d.start, line, updates))
          }}
        >
          {preview(after, 'After')}
        </div>
      </div>
      <div className="iconTools">
        <button className={!pan ? 'active' : ''} aria-pressed={!pan} onClick={() => mode(false)}>
          <Rotate3d />
          Rotate
        </button>
        <button className={pan ? 'active' : ''} aria-pressed={pan} onClick={() => mode(true)}>
          <Move />
          Pan
        </button>
        <IconButton title="Zoom in" disabled={!settings} click={() => zoom(0.9)}>
          <ZoomIn />
        </IconButton>
        <IconButton title="Zoom out" disabled={!settings} click={() => zoom(1 / 0.9)}>
          <ZoomOut />
        </IconButton>
        <IconButton title="Reset icon framing" click={reset}>
          <RotateCcw />
        </IconButton>
      </div>
      <small>Drag After to {pan ? 'pan' : 'turn'} · Shift-drag to pan</small>
      <small>
        32 × 32 preview · approximate shading and face order. Check textures, transparency, certificates and
        stack variants in Play.
      </small>
    </div>
  )
}
