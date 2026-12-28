import { useState } from 'react'
import { framePixels, type Pixels, type Sheet } from '../formats/pixels.ts'
import type { HudOrb } from '../formats/hud.ts'
import { spriteCanvas } from '../ui/hud.ts'

// Keep incomplete numbers local while typing. In particular, entering "42"
// should never replace the first digit with the minimum center coordinate.
export function HudNumber({
  label,
  value,
  min = 0,
  max,
  change,
}: {
  label: string
  value: number
  min?: number
  max: number
  change: (value: number) => void
}) {
  const [typing, edit] = useState<string>()
  return (
    <label>
      {label}
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        value={typing ?? value}
        onChange={(e) => {
          const n = e.target.valueAsNumber
          edit(e.target.value)
          if (n !== value && Number.isInteger(n) && n >= min && n <= max) change(n)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const n = Math.max(min, Math.min(max, Math.round(e.target.valueAsNumber)))
          if (typing !== undefined && Number.isFinite(n) && n !== value) change(n)
          edit(undefined)
        }}
      />
    </label>
  )
}

export type Sheets = Map<string, Sheet>
export function frame(sheets: Sheets, orb: HudOrb) {
  if (!orb.icon) return
  const sheet = sheets.get(orb.icon.symbol)
  if (
    sheet &&
    !sheet.reason &&
    sheet.layout.width <= 64 &&
    sheet.layout.height <= 64 &&
    orb.icon.frame >= 0 &&
    orb.icon.frame < sheet.layout.count
  )
    return framePixels(sheet.image, sheet.layout, orb.icon.frame)
}

export function paintFrame(canvas: HTMLCanvasElement | null, part?: Pixels) {
  if (!canvas || !part) return
  canvas.width = part.width
  canvas.height = part.height
  canvas.getContext('2d')!.drawImage(spriteCanvas(part), 0, 0)
}
