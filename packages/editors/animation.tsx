import { useEffect, useMemo, useState, useContext } from 'react'
import { Play, Pause } from 'lucide-react'
import { AssetContext, Preview, IconButton } from '../ui/widgets.tsx'
import type { Definition } from '../formats/definitions.ts'

export function AnimationPreview({ def }: { def: Definition }) {
  const assets = useContext(AssetContext)
  const { catalog } = assets.project
  const links = useMemo(() => {
    const set = new Set([def.fields.anim, def.fields.readyanim, ...(def.fields.walkanim ?? '').split(',')])
    return catalog.seq?.filter((seq) => set.has(seq.symbol)) ?? []
  }, [def, assets])
  const [seq, setSeq] = useState(links[0]),
    [index, seek] = useState(0),
    [playing, play] = useState(false)
  const frames = useMemo(() => (seq ? assets.sequence(seq) : []), [seq, assets])
  const frame = frames[index]
  useEffect(() => {
    if (playing && frame) {
      const id = setTimeout(() => seek((index + 1) % frames.length), frame.delay * 20)
      return () => clearTimeout(id)
    }
  }, [index, playing, frame])
  return (
    <>
      <Preview def={def} large frame={frame} />
      {!!frames.length && (
        <div className="animation">
          <select
            value={seq.symbol}
            aria-label="Animation sequence"
            onChange={(e) => {
              setSeq(links[e.target.selectedIndex])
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
        </div>
      )}
    </>
  )
}
