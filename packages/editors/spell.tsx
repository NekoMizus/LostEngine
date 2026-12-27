import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { editEffect, parameters, type Phase, type Point, type Spell } from '../formats/spell.ts'
import type { Definition } from '../formats/definitions.ts'
import { spellScene } from '../renderer/spell.ts'
import { AssetContext, drawScene, IconButton, Numeric } from '../ui/widgets.tsx'
import { LinkedSource } from './linked-source.tsx'
import { report } from '../core/store.ts'

function Playback({ view }: { view: ReturnType<typeof spellScene> }) {
  const { duration, flight, notes } = view
  const ref = useRef<HTMLCanvasElement>(null)
  // Open on the flight so symbol swaps are easy to compare. First playback starts at the cast.
  const [cycle, seek] = useState<number>()
  const time = cycle ?? Math.floor(((flight.delay ?? flight.impact) + flight.impact) / 2)
  const [playing, play] = useState(false)
  useEffect(() => {
    seek(undefined)
    play(false)
  }, [view])
  useEffect(() => {
    if (!playing) return
    const start = performance.now() - time * 20
    const id = setInterval(() => {
      const t = Math.floor((performance.now() - start) / 20)
      seek(Math.min(duration - 1, t))
      if (t >= duration) play(false)
    }, 20)
    return () => clearInterval(id)
  }, [playing, duration])
  useEffect(() => {
    const canvas = ref.current!
    function draw() {
      view.update(time)
      return drawScene(canvas, view.scene, view.camera)
    }
    const gl = draw()
    canvas.addEventListener('contextrestored', draw)
    gl.addEventListener('webglcontextrestored', draw)
    return () => {
      canvas.removeEventListener('contextrestored', draw)
      gl.removeEventListener('webglcontextrestored', draw)
    }
  }, [view, time])
  const phase = time >= flight.impact ? 'Impact' : time >= (flight.delay ?? Infinity) ? 'Flight' : 'Cast'
  return (
    <>
      <canvas ref={ref} width={800} height={400} aria-label="Spell preview" />
      <div className="spellControls">
        <IconButton
          title={playing ? 'Pause spell' : 'Play spell'}
          click={() => {
            if (cycle === undefined || time >= duration - 1) seek(0)
            play(!playing)
          }}
        >
          {playing ? <Pause /> : <Play />}
        </IconButton>
        <IconButton
          title="Restart spell"
          click={() => {
            play(false)
            seek(0)
          }}
        >
          <RotateCcw />
        </IconButton>
        <input
          aria-label="Spell cycle"
          type="range"
          min={0}
          max={duration - 1}
          value={time}
          onChange={(e) => {
            play(false)
            seek(+e.target.value)
          }}
        />
        <span>
          {flight.warning ? 'Cycle' : phase} · {time}
        </span>
      </div>
      <div className="spellTiming">
        {flight.range} tiles{' '}
        {!flight.warning && (
          <>
            · Launch {flight.delay ?? '—'} · Impact {flight.impact} ({flight.impact * 20} ms)
          </>
        )}
      </div>
      {notes.map((n) => (
        <small key={n}>{n}</small>
      ))}
    </>
  )
}

function Stage({ spell }: { spell: Spell }) {
  const assets = useContext(AssetContext)
  const [from, setFrom] = useState({ x: 0, z: 0 })
  const [to, setTo] = useState({ x: 4, z: 0 })
  const [staff, setStaff] = useState(false)
  const [splash, setSplash] = useState(false)
  const view = useMemo(
    () => spellScene(assets, spell, from, to, staff, splash),
    [assets, spell, from, to, staff, splash],
  )
  useEffect(() => () => view.dispose(), [view])
  function point(name: string, p: Point, set: (p: Point) => void) {
    return (
      <div className="spellPoint">
        <span>{name}</span>
        {(['x', 'z'] as const).map((axis) => (
          <Numeric
            key={axis}
            label={name + ' ' + axis.toUpperCase()}
            value={p[axis]}
            min={0}
            max={10}
            change={(v) => set({ ...p, [axis]: v })}
          />
        ))}
      </div>
    )
  }
  return (
    <div>
      <div className="spellControls">
        <strong>Preview</strong>
        <label className="right">
          <input
            type="checkbox"
            disabled={!spell.effects.staffanim || spell.npc}
            checked={staff}
            onChange={(e) => setStaff(e.target.checked)}
          />{' '}
          Staff
        </label>
        <label>
          <input type="checkbox" checked={splash} onChange={(e) => setSplash(e.target.checked)} /> Splash
        </label>
      </div>
      <Playback view={view} />
      {point('Caster', from, setFrom)}
      {point('Target', to, setTo)}
      <small>Tile coordinates 0–10 · 128 units per tile · 20 ms per cycle</small>
      <small>
        Silent preview · {spell.npc ? 'NPC cast without overrides' : 'Player cast'}
        {splash ? ' · failedspell_impact at 92 units' : ''}
      </small>
    </div>
  )
}

export function SpellEditor({
  spell,
  text,
  change,
}: {
  spell: Spell
  text: string
  change: (text: string) => void
}) {
  const { catalog, models } = useContext(AssetContext).project
  const [link, inspect] = useState<Definition>()
  if (link) return <LinkedSource handler={link} close={() => inspect(undefined)} back="Effects" />
  function field(key: Phase, label: string, absent?: string) {
    const effect = spell.effects[key]
    if (!effect)
      return (
        <small>
          {label} · {absent ?? 'None'}
        </small>
      )
    const { values, asset, kind, errors } = effect
    const seq = kind === 'spotanim' && catalog.seq?.find((d) => d.symbol === asset?.fields.anim)
    const list = 'effects-' + key
    function update(i: number, value: string) {
      try {
        change(editEffect(text, effect!, i, value.trim()))
      } catch (e) {
        report(e)
      }
    }
    const options = catalog[kind]
      ?.filter((d) => d.id >= 0 && d.symbol.toLowerCase().includes(values[0].toLowerCase()))
      .slice(0, 80)
    return (
      <div className="spellField">
        <label>
          {label}
          <input
            aria-label={label}
            spellCheck={false}
            list={list}
            value={values[0]}
            onChange={(e) => update(0, e.target.value)}
          />
        </label>
        <datalist id={list}>
          {options?.map((d) => (
            <option key={d.symbol} value={d.symbol} />
          ))}
        </datalist>
        {asset && (
          <div>
            <button title={asset.file + ' · ' + asset.line} onClick={() => inspect(asset)}>
              {kind} #{asset.id}
            </button>
            {seq && <button onClick={() => inspect(seq)}>{seq.symbol}</button>}
            {kind === 'spotanim' && !seq && (
              <small role="alert">Missing animation · {asset.fields.anim ?? 'None'}</small>
            )}
            {asset.fields.model && (
              <small>
                {Object.hasOwn(models, asset.fields.model) ? 'Model' : 'Missing model'} · {asset.fields.model}
              </small>
            )}
            {asset.fields.path && <small>{asset.fields.path}</small>}
          </div>
        )}
        {errors.map((e) => (
          <small role="alert" key={e}>
            {e}
          </small>
        ))}
        <div className="spellArgs">
          {parameters(key).map(([name, unit], i) => (
            <label key={i}>
              {name} · {unit}
              <input
                aria-label={name}
                value={values[i + 1]}
                onChange={(e) => update(i + 1, e.target.value)}
              />
            </label>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div className="spellEditor">
      <div>
        <strong>{spell.row.name || spell.row.symbol}</strong>
        {field('anim', 'Cast sequence')}
        {field('staffanim', 'Staff sequence', 'Uses cast sequence')}
        {field('spotanim_origin', 'Origin effect · 92 units')}
        {field('spotanim_proj', 'Projectile')}
        {field('spotanim_target', 'Target effect')}
        {field('sound_success', 'Success sound')}
        {field('sound_fail', 'Failure sound', 'Uses success sound')}
      </div>
      <Stage spell={spell} />
    </div>
  )
}
