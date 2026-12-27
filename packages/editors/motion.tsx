import { useMemo, useState, useEffect } from 'react'
import { ArrowLeft, ArrowRight, Copy, Trash2, Play, Pause } from 'lucide-react'
import { IconButton, Numeric } from '../ui/widgets.tsx'
import { modelNames, type Definition } from '../formats/definitions.ts'
import { decodeModel } from '../formats/model.ts'
import { playback } from '../formats/animation.ts'
import { changeChannel, keyframe, moveKey, timeline, type Key, type Timeline } from '../formats/timeline.ts'
import { ArtList, ReviewButton, SymbolInput, proposedSymbol, useDraft, type ArtProps } from './art-shared.tsx'
import { ArtStage } from './art-stage.tsx'
import { AnimationPreview } from './animation.tsx'
import { leaveArt } from '../core/store.ts'

function links(d: Definition) {
  const { anim, readyanim, walkanim, param } = d.fields
  return [
    anim,
    readyanim,
    ...(walkanim ?? '').split(','),
    ...(param ?? '')
      .split('\n')
      .filter((s) => /^\w+_anim,/.test(s))
      .map((s) => s.split(',')[1]),
  ]
}

function actorKey(d: Definition) {
  return d.kind + ':' + d.symbol
}

export function MotionEditor(props: ArtProps) {
  const { project, selection } = props
  const { catalog } = project
  const sequences = catalog.seq ?? []
  const [seq, choose] = useState(
    () => sequences.find((d) => d.symbol === (selection.symbol ?? 'chicken_ready')) ?? sequences[0],
  )
  const [name, select] = useState(selection.actor ?? '')
  const result = useMemo(() => {
    if (!seq) return {}
    try {
      return { motion: timeline(seq, project.animations, project.animationIds) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [project, seq])
  const actors = useMemo(() => {
    const candidates = [...(catalog.npc ?? []), ...(catalog.loc ?? []), ...(catalog.spotanim ?? [])]
    const names = new Set(Object.keys(project.models))
    return candidates.filter((d) => d.id >= 0 && modelNames(d, 10, names).length)
  }, [project])
  const linked = useMemo(() => actors.filter((d) => links(d).includes(seq?.symbol)), [actors, seq])
  const actor = actors.find((d) => actorKey(d) === name) ?? linked[0]
  const [query, search] = useState('')
  const more = query
    ? actors.filter((d) => actorKey(d).toLowerCase().includes(query.toLowerCase())).slice(0, 60)
    : []
  const choices = [...new Set([...(actor ? [actor] : []), ...linked, ...more])]
  return (
    <div className="artColumns">
      <ArtList
        title="sequences"
        items={sequences}
        active={seq}
        select={(d) => {
          choose(d)
          select('')
          search('')
        }}
        describe={(d) => d.symbol + ' ' + d.id}
        render={(d) => (
          <>
            <span className="ellipsis">{d.symbol}</span>
            <small>Sequence {d.id}</small>
          </>
        )}
      />
      <div className="artMotion">
        <div className="artRow">
          <input
            placeholder="Find a model…"
            aria-label="Find actor"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Preview actor"
            value={actor ? actorKey(actor) : ''}
            onChange={(e) => {
              if (leaveArt()) select(e.target.value)
            }}
          >
            {!actor && <option value="">Choose a model</option>}
            {choices.map((d) => (
              <option key={actorKey(d)} value={actorKey(d)}>
                {actorKey(d)}
                {linked.includes(d) ? ' · linked' : ''}
              </option>
            ))}
          </select>
        </div>
        {!actor && <p>Find an NPC or scenery model with vertex labels for this set.</p>}
        {result.error && (
          <div className="artEmpty">
            <p className="danger">{result.error}</p>
            {actor && <AnimationPreview def={actor} transient sequences={[seq.symbol]} />}
          </div>
        )}
        {actor && result.motion && (
          <TimelineEditor
            key={seq.symbol + actorKey(actor)}
            {...props}
            motion={result.motion}
            actor={actor}
            sequence={seq.symbol}
          />
        )}
      </div>
    </div>
  )
}

function TimelineEditor({
  project,
  reviewing,
  motion,
  actor,
  sequence,
}: ArtProps & { motion: Timeline; actor: Definition; sequence: string }) {
  const { set } = motion
  const [keys, edit] = useState(motion.keys),
    [index, seek] = useState(0),
    [playing, play] = useState(false)
  const [symbol, rename] = useState(proposedSymbol(sequence.slice(0, 35) + '_copy'))
  const [highlight, mark] = useState(true)
  const [label, isolate] = useState(-1)
  const labels = useMemo(() => {
    const values = new Set<number>()
    for (const name of modelNames(actor, 10, new Set(Object.keys(project.models)))) {
      try {
        for (const label of decodeModel(project.models[name]).labels) values.add(label)
      } catch {
        continue
      }
    }
    return values
  }, [project, actor])
  const groups = set.skeleton
    .map((bone, group) => ({ ...bone, group }))
    .filter((b) => b.type && b.labels.some((l) => labels.has(l)))
  const [id, select] = useState(groups[0]?.group)
  const group = groups.find((b) => b.group === id)
  const marked = !highlight || !group ? new Uint8Array() : label < 0 ? group.labels : Uint8Array.of(label)
  const key = keys[index]
  const current = keyframe(set, key, labels)
  const frame = playback(set.skeleton, current)
  const delay = key.override || key.delay || 1
  const cycles = delay + Number(actor.kind !== 'loc')
  useDraft(keys !== motion.keys || symbol !== proposedSymbol(sequence.slice(0, 35) + '_copy'))
  useEffect(() => {
    if (!playing || reviewing) return
    const timer = setTimeout(() => seek((index + 1) % keys.length), cycles * 20)
    return () => clearTimeout(timer)
  }, [playing, reviewing, index, keys.length, cycles])
  function update(next: Key) {
    play(false)
    edit(keys.map((k, i) => (index === i ? next : k)))
  }
  function move(action: Parameters<typeof moveKey>[2]) {
    play(false)
    const next = moveKey(keys, index, action)
    edit(next)
    seek(
      action === 'delete' ? Math.min(next.length - 1, index) : action === 'previous' ? index - 1 : index + 1,
    )
  }
  return (
    <>
      <div className="motionBody">
        <ArtStage subject={{ actor, frame, labels: marked }} />
        <div className="artRow">
          <IconButton title={playing ? 'Pause timeline' : 'Play timeline'} click={() => play(!playing)}>
            {playing ? <Pause /> : <Play />}
          </IconButton>
          <input
            type="range"
            min={0}
            max={keys.length - 1}
            value={index}
            aria-label="Scrub frames"
            onChange={(e) => {
              play(false)
              seek(+e.target.value)
            }}
          />
          <small>
            {index + 1} / {keys.length}
          </small>
        </div>
        <div className="artRow">
          <IconButton title="Move frame earlier" disabled={!index} click={() => move('previous')}>
            <ArrowLeft />
          </IconButton>
          <IconButton
            title="Move frame later"
            disabled={index === keys.length - 1}
            click={() => move('next')}
          >
            <ArrowRight />
          </IconButton>
          <button disabled={keys.length >= 255} onClick={() => move('duplicate')}>
            <Copy />
            Duplicate frame
          </button>
          <IconButton title="Delete frame" disabled={keys.length === 1} click={() => move('delete')}>
            <Trash2 />
          </IconButton>
          <button
            className="right"
            disabled={keys === motion.keys}
            onClick={() => {
              edit(motion.keys)
              seek(0)
              play(false)
            }}
          >
            Reset
          </button>
        </div>
        <div className="artFrames">
          {keys.map((k, i) => (
            <button
              key={i}
              className={i === index ? 'active' : ''}
              onClick={() => {
                seek(i)
                play(false)
              }}
            >
              #{i + 1}
              <small>
                {(k.override || k.delay || 1) === 1 ? '1 tick' : (k.override || k.delay) + ' ticks'}
              </small>
            </button>
          ))}
        </div>
      </div>
      <div className="artFields">
        <strong>{sequence}</strong>
        <small>
          Pose {index + 1} · {motion.name}
        </small>
        <div className="artRow">
          <Numeric
            label="Frame delay"
            value={key.delay}
            min={0}
            max={255}
            change={(delay) => update({ ...key, delay })}
          />
          <Numeric
            label="Override"
            value={key.override}
            min={0}
            max={32767}
            change={(override) => update({ ...key, override })}
          />
        </div>
        <small>
          Delay {delay} · {cycles * 20} ms in preview. Zero uses the frame delay, then 1.{' '}
          {actor.kind !== 'loc' && 'Includes the client’s extra idle tick.'}
        </small>
        {!group ? (
          <p className="danger">No matching vertex labels. Choose another model.</p>
        ) : (
          <>
            <label className="artField">
              Transform
              <select
                value={id}
                onChange={(e) => {
                  select(+e.target.value)
                  isolate(-1)
                }}
              >
                {groups.map((b) => (
                  <option key={b.group} value={b.group}>
                    #{b.group} · {['Pivot', 'Translate', 'Rotate', 'Scale'][b.type]} · {b.labels.join(', ')}
                  </option>
                ))}
              </select>
            </label>
            <div className="artRow">
              <label className="artRow">
                <input type="checkbox" checked={highlight} onChange={(e) => mark(e.target.checked)} />
                Highlight
              </label>
              <select
                aria-label="Highlight labels"
                disabled={!highlight}
                value={label}
                onChange={(e) => isolate(+e.target.value)}
              >
                <option value={-1}>All labels</option>
                {[...new Set(group.labels)].map((n) => (
                  <option key={n} value={n} disabled={!labels.has(n)}>
                    Label {n}
                  </option>
                ))}
              </select>
            </div>
            {highlight && label >= 0 && <small>Edits affect the entire transform group.</small>}
            <div className="artRow">
              {['X', 'Y', 'Z'].map((axis, i) => (
                <Numeric
                  key={axis}
                  label={axis}
                  min={-16384}
                  max={16383}
                  value={current.values[id]?.[i] ?? (group.type === 3 ? 128 : 0)}
                  change={(value) => update(changeChannel(key, { group: id, axis: i, value }))}
                />
              ))}
            </div>
            <small>
              {
                ['', 'Legacy units · positive Y points down', '256 steps per turn', '128 is original size'][
                  group.type
                ]
              }{' '}
              · Enter to apply
            </small>
            <button
              className="artAction"
              disabled={!key.changes.length}
              onClick={() => update({ ...key, changes: [] })}
            >
              Reset pose
            </button>
          </>
        )}
        <SymbolInput value={symbol} change={rename} />
        <small>Creates a separate sequence on this skeleton. Only poses and timing are copied.</small>
        <ReviewButton
          draft={
            group
              ? { kind: 'motion', symbol, sequence, keys, target: { kind: actor.kind, symbol: actor.symbol } }
              : undefined
          }
          onReview={() => play(false)}
        />
      </div>
    </>
  )
}
