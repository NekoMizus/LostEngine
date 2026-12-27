import { useEffect, useMemo, useState, useContext } from 'react'
import { Play, Pause } from 'lucide-react'
import { openArt } from '../core/store.ts'
import { AssetContext, Preview, IconButton } from '../ui/widgets.tsx'
import type { Definition } from '../formats/definitions.ts'

export function AnimationPreview({
  def,
  transient = false,
  sequences,
}: {
  def: Definition
  transient?: boolean
  sequences?: string[]
}) {
  const assets = useContext(AssetContext)
  const { catalog } = assets.project
  const { anim, readyanim, walkanim } = def.fields
  const links = useMemo(() => {
    const symbols = new Set(sequences ?? [readyanim, ...(walkanim ?? '').split(','), anim])
    return [...symbols].flatMap((symbol) => {
      const seq = catalog.seq?.find((d) => d.symbol === symbol)
      if (!seq) return []
      const frames = assets.sequence(seq)
      return frames.length ? [{ symbol, frames }] : []
    })
  }, [anim, readyanim, walkanim, assets, sequences])
  const [choice, setSeq] = useState(''),
    [index, seek] = useState(0),
    [playing, play] = useState(false)
  // Follow the focused combat parameter when its draft value changes.
  useEffect(() => {
    if (sequences) setSeq(sequences[0] ?? '')
  }, [sequences?.[0]])
  const seq = links.find((s) => s.symbol === choice) ?? links[0]
  const frames = seq?.frames ?? []
  const frame = frames[index] ?? frames[0]
  useEffect(() => {
    seek(0)
    play(false)
    setSeq(seq?.symbol ?? '')
  }, [seq?.symbol])
  useEffect(() => {
    if (playing && frame) {
      const id = setTimeout(() => seek((index + 1) % frames.length), frame.delay * 20)
      return () => clearTimeout(id)
    }
  }, [index, playing, frame, frames.length])
  return (
    <>
      <Preview def={def} large frame={frame} transient={transient} />
      {!!frames.length && (
        <div className="animation">
          <select
            value={seq.symbol}
            aria-label="Animation sequence"
            onChange={(e) => {
              setSeq(e.target.value)
              seek(0)
            }}
          >
            {links.map((s) => (
              <option key={s.symbol}>{s.symbol}</option>
            ))}
          </select>
          <div>
            <IconButton title={playing ? 'Pause animation' : 'Play animation'} click={() => play(!playing)}>
              {playing ? <Pause /> : <Play />}
            </IconButton>
            <input
              type="range"
              aria-label="Frame"
              min={0}
              max={frames.length - 1}
              value={index}
              onChange={(e) => {
                play(false)
                seek(+e.target.value)
              }}
            />
            <small>
              {index + 1}/{frames.length}
            </small>
          </div>
          {!transient && assets.project.revision === 289 && (
            <button
              onClick={() =>
                openArt({ tool: 'motion', symbol: seq.symbol, actor: def.kind + ':' + def.symbol })
              }
            >
              Edit animation
            </button>
          )}
        </div>
      )}
    </>
  )
}
