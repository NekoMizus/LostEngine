import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, FileUp, Undo2, Pencil, PaintBucket, Pipette } from 'lucide-react'
import { leaveArt, task } from '../core/store.ts'
import { IconButton } from '../ui/widgets.tsx'
import {
  transparent,
  replaceFrame,
  framePixels,
  flood,
  pencil,
  matchPalette,
  type PalettePreview,
  type Sheet,
  type Pixels,
} from '../formats/pixels.ts'
import { ArtList, ReviewButton, References, useAsset, useDraft, type ArtProps } from './art-shared.tsx'
import { PixelView, Surface } from './pixel-view.tsx'

const tools = [
  ['Pencil', Pencil],
  ['Fill', PaintBucket],
  ['Eyedropper', Pipette],
] as const
function hex(c: number) {
  return '#' + c.toString(16).padStart(6, '0')
}

export function PixelEditor({ project, selection }: ArtProps) {
  const kind = selection.tool === 'sprite' ? 'sprite' : 'texture'
  const sprites = useAsset(kind === 'sprite' ? 'sprites' : '', () => window.studio.spriteList())
  const entries = useMemo(
    () =>
      kind === 'texture'
        ? project.catalog.texture.map((d) => ({ symbol: d.symbol, file: d.file, reason: 'ID ' + d.id }))
        : (sprites.value ?? []),
    [kind, project, sprites.value],
  )
  const [symbol, choose] = useState(selection.symbol ?? (kind === 'sprite' ? 'tradebacking' : 'planks'))
  const selected = entries.find((d) => d.symbol === symbol) ?? entries[0]
  const sheet = useAsset(selected?.symbol ?? '', () => window.studio.sheet(kind, selected.symbol))
  return (
    <div className="artColumns">
      <ArtList
        title={kind + 's'}
        items={entries}
        active={selected}
        select={(d) => choose(d.symbol)}
        describe={(d) => d.symbol + ' ' + d.reason}
        render={(d) => (
          <>
            <span className="ellipsis">{d.symbol}</span>
            <small>{d.reason || d.file}</small>
          </>
        )}
      />
      {sheet.value ? (
        <Painter
          key={selected.symbol}
          sheet={sheet.value}
          initial={selection.symbol === selected.symbol ? selection.frame : 0}
        />
      ) : (
        <p>
          {sheet.error ||
            sprites.error ||
            (!entries.length && sprites.value ? 'No images.' : 'Loading image…')}
        </p>
      )}
    </div>
  )
}

function Painter({ sheet, initial = 0 }: { sheet: Sheet; initial?: number }) {
  const { layout: l, image, symbol, id, reason } = sheet
  const [frame, seek] = useState(Math.min(initial, l.count - 1))
  const original = useMemo(() => framePixels(image, l, frame), [image, l, frame])
  const [history, update] = useState<Pixels[]>([])
  const [stroke, paint] = useState<Pixels>()
  const drawing = useRef<{ part: Pixels; last: number }>(null)
  const [color, select] = useState(0xffaf61)
  const [tool, choose] = useState<(typeof tools)[number][0]>('Pencil')
  const [grid, toggle] = useState(true)
  const [zoom, magnify] = useState(1)
  const [at, hover] = useState<number>()
  const current = stroke ?? history.at(-1) ?? original
  const changed = current !== original && current.pixels.some((c, i) => c !== original.pixels[i])
  const whole = useMemo(() => replaceFrame(image, l, frame, current), [current, image, l, frame])
  const palette = useMemo(() => new Set(whole.pixels).add(transparent), [whole])
  const originalCount = useMemo(() => new Set(image.pixels).add(transparent).size, [image])
  const refs = useAsset(id === undefined ? symbol + ',' + frame : '', () =>
    window.studio.references('sprite', symbol, frame),
  )
  useDraft(changed)
  function add(part: Pixels) {
    const limit = Math.min(50, Math.max(1, Math.floor((8 * 1024 * 1024) / part.pixels.byteLength)))
    update((h) => [...h, part].slice(-limit))
  }
  function move(i: number) {
    if (i === frame || !leaveArt()) return
    drawing.current = null
    paint(undefined)
    update([])
    seek(i)
  }
  function position(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.max(0, Math.min(l.width - 1, Math.floor(((e.clientX - rect.left) * l.width) / rect.width)))
    const y = Math.max(
      0,
      Math.min(l.height - 1, Math.floor(((e.clientY - rect.top) * l.height) / rect.height)),
    )
    return x + y * l.width
  }
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (reason || drawing.current || e.button !== 0) return
    const i = position(e)
    if (tool === 'Eyedropper' || e.altKey) {
      select(current.pixels[i])
      choose('Pencil')
      return
    }
    const part = { ...current, pixels: current.pixels.slice() }
    if (tool === 'Fill') {
      if (part.pixels[i] === color) return
      flood(part, i, color)
      add(part)
    } else {
      e.currentTarget.setPointerCapture(e.pointerId)
      drawing.current = { part, last: i }
      part.pixels[i] = color
      paint(part)
    }
  }
  function extend(e: PointerEvent<HTMLDivElement>) {
    const i = position(e)
    hover(i)
    const s = drawing.current
    if (!s || s.last === i) return
    pencil(s.part, s.last, i, color)
    s.last = i
    paint({ ...s.part })
  }
  function end(cancel = false) {
    if (drawing.current && !cancel) add({ ...drawing.current.part })
    drawing.current = null
    paint(undefined)
  }
  function replace() {
    void task('Checking PNG', async () => {
      const asset = await window.studio.pickAsset('png')
      if (asset?.kind !== 'png') return
      replaceFrame(image, l, frame, asset.part)
      add(asset.part)
    })
  }
  const kind = id === undefined ? 'sprite' : 'texture'
  return (
    <>
      <div className="artPainter">
        <div className="artRow">
          <strong className="ellipsis">{symbol}</strong>
          <small>
            {l.width} × {l.height}
          </small>
          {kind === 'sprite' && (
            <>
              <IconButton title="Previous frame" disabled={frame === 0} click={() => move(frame - 1)}>
                <ChevronLeft />
              </IconButton>
              <select aria-label="Sprite frame" value={frame} onChange={(e) => move(+e.target.value)}>
                {Array.from({ length: l.count }, (_, i) => (
                  <option key={i} value={i}>
                    Frame {i}
                  </option>
                ))}
              </select>
              <IconButton title="Next frame" disabled={frame === l.count - 1} click={() => move(frame + 1)}>
                <ChevronRight />
              </IconButton>
            </>
          )}
          <button className="right" disabled={!history.length} onClick={() => update(history.slice(0, -1))}>
            <Undo2 />
            Undo
          </button>
        </div>
        {!reason && (
          <div className="artRow">
            {tools.map(([name, Icon]) => (
              <button key={name} className={name === tool ? 'active' : ''} onClick={() => choose(name)}>
                <Icon />
                {name}
              </button>
            ))}
            <label className="artRow right">
              <input type="checkbox" checked={grid} onChange={(e) => toggle(e.target.checked)} />
              Grid
            </label>
            <select aria-label="Canvas zoom" value={zoom} onChange={(e) => magnify(+e.target.value)}>
              {[1, 2, 4, 8].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? 'Fit' : n + '×'}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="pixelSpace">
          <div
            role="img"
            aria-label="Pixel editor"
            className={'pixelTarget' + (grid && !reason ? ' hasGrid' : '')}
            style={{
              width: 'min(' + zoom * 100 + 'cqw, ' + (zoom * 100 * l.width) / l.height + 'cqh)',
              aspectRatio: l.width + '/' + l.height,
              backgroundSize: 100 / l.width + '% ' + 100 / l.height + '%',
            }}
            onPointerDown={begin}
            onPointerMove={extend}
            onPointerUp={(e) => {
              extend(e)
              end()
            }}
            onPointerCancel={() => end(true)}
            onPointerLeave={() => hover(undefined)}
          >
            <PixelView image={current} name="Edited pixels" />
          </div>
        </div>
        {reason ? (
          <p className="danger">Read only · {reason}</p>
        ) : (
          <>
            <div className="artRow">
              <input
                type="color"
                aria-label="Paint color"
                value={hex(color)}
                onChange={(e) => select(parseInt(e.target.value.slice(1), 16))}
              />
              <code>{color === transparent ? 'Clear' : hex(color)}</code>
              <button
                className={'checkerButton ' + (color === transparent ? 'active' : '')}
                onClick={() => select(transparent)}
              >
                Transparent
              </button>
              <small className="right">
                {at !== undefined
                  ? 'X ' + (at % l.width) + ' · Y ' + Math.floor(at / l.width)
                  : 'Alt + click to sample'}
              </small>
            </div>
            <div className="pixelPalette">
              {[...palette]
                .filter((c) => c !== transparent)
                .slice(0, 255)
                .map((c) => (
                  <button
                    key={c}
                    title={hex(c)}
                    aria-label={'Use ' + hex(c)}
                    style={{ backgroundColor: hex(c) }}
                    onClick={() => select(c)}
                  />
                ))}
            </div>
          </>
        )}
      </div>
      <div className="artFields">
        <strong>{id === undefined ? 'Sprite sheet' : 'Texture ID ' + id}</strong>
        <code>{sheet.file}</code>
        <div className="artCompare">
          <figure>
            <PixelView image={original} name="Before" />
            <figcaption>Before</figcaption>
          </figure>
          <figure>
            <PixelView image={current} name="After" repeat={kind === 'texture' ? 2 : 1} />
            <figcaption>{kind === 'texture' ? 'Tiled' : 'After'}</figcaption>
          </figure>
        </div>
        {id !== undefined ? (
          <Surface image={current} symbol={symbol} id={id} />
        ) : (
          <>
            <div className="sheetPreview">
              <PixelView image={whole} name="Sheet preview" />
            </div>
            <small>
              {image.width} × {image.height} · {l.count} {l.count === 1 ? 'frame' : 'frames'}
            </small>
          </>
        )}
        <small className={palette.size > 255 ? 'danger' : ''}>
          {palette.size} / 255 palette entries including transparent magenta.{' '}
          {palette.size > 255 && 'Review the packed result before saving.'}
        </small>
        {!reason && (
          <>
            <button className="artAction" onClick={replace}>
              <FileUp />
              Replace {kind === 'sprite' ? 'frame' : 'texture'} with PNG
            </button>
            {palette.size > 255 && originalCount > 1 && originalCount <= 255 && (
              <button className="artAction" onClick={() => add(matchPalette(current, image))}>
                Match original palette
              </button>
            )}
            <ReviewButton
              draft={changed ? { kind, symbol, frame, version: sheet.version, part: current } : undefined}
            />
          </>
        )}
        {refs.error && <p className="danger">{refs.error}</p>}
        {refs.value && <References key={frame} rows={refs.value} />}
      </div>
    </>
  )
}

export function PixelReview({ palette: p }: { palette: PalettePreview }) {
  return (
    <>
      <div className="artCompare">
        {(
          [
            ['Before', p.before],
            ['After', p.image],
            ['Packed', p.packed],
          ] as const
        ).map(([name, data]) => (
          <figure key={name}>
            <PixelView image={framePixels(data, p.layout, p.frame)} name={name} />
            <figcaption>{name}</figcaption>
          </figure>
        ))}
        {p.layout.count > 1 && (
          <figure>
            <PixelView image={p.packed} name="Packed sheet" />
            <figcaption>Whole sheet</figcaption>
          </figure>
        )}
      </div>
      <p className={p.colors > 255 ? 'danger' : ''}>
        Palette · {p.colors} entries → {p.packedColors} packed.{' '}
        {p.neighbors.length
          ? 'Packed colors also change in frames ' + p.neighbors.join(', ') + '.'
          : p.layout.count > 1
            ? 'Other frames are unchanged.'
            : ''}
      </p>
    </>
  )
}
