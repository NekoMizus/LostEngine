import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowUp, ArrowDown, Plus, Trash2, Play, Pause, RotateCcw } from 'lucide-react'
import type { GameplayReview, Project, Patch, Region } from '../core/api.ts'
import { createGameplay, discardGameplay, get, report, set, task } from '../core/store.ts'
import {
  activities,
  gameplayError,
  gameSymbol,
  home,
  newGameplay,
  newShot,
  patrolConflict,
  patrolLegs,
  pointLabels,
  sceneLength,
  stationaryNpc,
  tile,
  type Gameplay,
  type Activity,
  type Shot,
} from '../core/gameplay.ts'
import { key, origin, type Point, type SpawnRow } from '../formats/map.ts'
import { AssetContext, IconButton } from '../ui/widgets.tsx'
import { GameplayMap } from './gameplay-map.tsx'

const help: Record<Activity, string> = {
  travel: 'Place a Travel NPC and an adjacent arrival at each end. The fare applies in both directions.',
  patrol:
    'Select a stationary NPC from the list or pick a green spawn marker. Click more tiles to add stops.',
  cutscene: 'Place a Watch NPC, then a camera and look target for each shot. Heights use 128 units per tile.',
  course:
    'Tag Start, the numbered pillars in order, then Finish. Use Abandon on any pillar to stop. The return tile stays clear.',
}

function NumberInput({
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
  change: (n: number) => void
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        value={Number.isNaN(value) ? '' : value}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
    </label>
  )
}

function Timeline({
  shots,
  disabled,
  time,
  scrub,
  playing,
  play,
}: {
  shots: Shot[]
  disabled: boolean
  time?: number
  scrub: (n?: number) => void
  playing: boolean
  play: (b: boolean) => void
}) {
  const end = sceneLength(shots)
  const total = Number.isInteger(end) && end > 0 && end <= 100 ? end : 0
  return (
    <div className="timeline">
      <div className="designRow">
        <IconButton
          title={playing ? 'Pause preview' : 'Play preview'}
          disabled={disabled}
          click={() => {
            if (time === undefined || time >= total) scrub(0)
            play(!playing)
          }}
        >
          {playing ? <Pause /> : <Play />}
        </IconButton>
        <IconButton
          title="Reset preview"
          disabled={time === undefined}
          click={() => {
            play(false)
            scrub()
          }}
        >
          <RotateCcw />
        </IconButton>
        <input
          aria-label="Scene position"
          type="range"
          min={0}
          max={total}
          step={0.05}
          disabled={disabled}
          value={time ?? 0}
          onChange={(e) => {
            play(false)
            scrub(+e.target.value)
          }}
        />
        <small>
          {Math.floor(time ?? 0)} / {total} ticks
        </small>
      </div>
      <div className="shotTrack">
        {shots.map((s, i) => (
          <button
            key={i}
            disabled={disabled}
            style={{ flex: Math.max(1, s.duration + s.delay) || 1 }}
            onClick={() => {
              play(false)
              scrub(sceneLength(shots.slice(0, i)) + s.delay)
            }}
          >
            Shot {i + 1}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function GameplayEditor({
  project,
  activity,
  diff,
}: {
  project: Project
  activity: Activity
  diff: (patches: Patch[]) => ReactNode
}) {
  const assets = useContext(AssetContext)
  const [g, change] = useState(() => get().gameDrafts[activity] ?? newGameplay(activity))
  const [review, show] = useState<GameplayReview>()
  const [region, load] = useState<Region>(() => get().region)
  const [active, select] = useState(g.points.length)
  const [focus, move] = useState<Point>(() => g.points[0] ?? tileSelection())
  const [playing, play] = useState(false)
  const [time, scrub] = useState<number>()
  const [stack, choose] = useState<{ p: Point; row: SpawnRow }[]>([])
  const labels = pointLabels(g)
  if (g.kind === 'patrol' && g.points.length > 0 && g.points.length < 16) labels.push('Next stop')
  const hint = labels[active] ?? ''
  const error = gameplayError(g)
  const legs = useMemo(
    () => (g.kind === 'patrol' ? patrolLegs(g, region, assets, project.catalog.npc ?? []) : []),
    [g.points, g.kind, g.kind === 'patrol' && g.mode, region, assets, project],
  )
  const map = home(focus)
  const square = region[map]
  const options = useMemo(() => {
    if (g.kind !== 'patrol') return []
    const npcs = new Map(project.catalog.npc?.map((d) => [d.id, d]))
    return (
      square?.spawns.flatMap((row) => {
        const d = npcs.get(row.id)
        if (row.type !== 'NPC' || row.level !== focus.level || !d || !stationaryNpc(d)) return []
        const o = origin(map)
        const conflict = project.npcHandlers?.some((h) => patrolConflict(d, h))
        return [{ d, row, conflict, p: { x: o.x + row.x, z: o.z + row.z, level: row.level } }]
      }) ?? []
    )
  }, [square, map, focus.level, project, g.kind])
  const duration = g.kind === 'cutscene' ? sceneLength(g.shots) : 0
  useEffect(() => {
    if (!playing) return
    const start = performance.now() - (time ?? 0) * 600
    const interval = setInterval(() => {
      const t = Math.min((performance.now() - start) / 600, duration)
      scrub(t)
      if (t >= duration) play(false)
    }, 33)
    return () => clearInterval(interval)
  }, [playing, duration])
  function reset() {
    play(false)
    scrub(undefined)
  }
  function update(next: Gameplay) {
    reset()
    choose([])
    change(next)
    set({ gameDrafts: { ...get().gameDrafts, [activity]: next }, error: '' })
  }
  function target(i: number) {
    reset()
    choose([])
    select(i)
    if (g.points[i]) move({ ...g.points[i] })
  }
  function place(p: Point, row?: SpawnRow) {
    const index = row ? 0 : active
    if (!row && !hint) return report('Select a target row to change its position.')
    const points = [...g.points]
    points[index] = p
    if (g.kind === 'patrol') {
      const waits = [...g.waits]
      waits[index] ??= 0
      let spawn = g.spawn
      if (!index) {
        if (!row) {
          const rows = region[home(p)]?.spawns.filter((r) => r.type === 'NPC' && key(r) === key(tile(p)))
          if (!rows?.length) return report('Pick a stationary NPC spawn or choose one from the list.')
          if (rows.length > 1) {
            choose(rows.map((row) => ({ p, row })))
            return
          }
          row = rows[0]
        }
        const { id } = row
        const d = project.catalog.npc?.find((n) => n.id === id)
        if (!d || !stationaryNpc(d))
          return report('Choose a stationary, single-tile NPC without a timer, hunt or patrol.')
        const handler = project.npcHandlers?.find((h) => patrolConflict(d, h))
        if (handler)
          return report(
            d.symbol + ' already has a conflicting ' + handler.trigger + ' handler in ' + handler.file + '.',
          )
        move(p)
        spawn = { id: d.id, line: row.line, symbol: d.symbol }
      }
      update({ ...g, points, waits, spawn })
    } else update({ ...g, points })
    select(points.length)
  }
  function reorder(i: number, j: number) {
    const points = [...g.points]
    ;[points[i], points[j]] = [points[j], points[i]]
    update({ ...g, points })
    select(points.length)
  }
  function pointRow(label: string, i: number) {
    const p = g.points[i]
    return (
      <div className="designRow" key={i}>
        <button
          className={'pointTarget' + (active === i ? ' active' : '')}
          onClick={() => target(i)}
          disabled={i > g.points.length}
          aria-label={'Pick ' + label}
        >
          <span>{label}</span>
          <small>{p ? p.x + ', ' + p.z + ' · P' + p.level : 'Pick tile'}</small>
        </button>
        {g.kind === 'patrol' && p && (
          <>
            <NumberInput
              label={'Wait ' + (i + 1)}
              value={g.waits[i]}
              max={600}
              change={(n) => update({ ...g, waits: g.waits.map((w, j) => (j === i ? n : w)) })}
            />
            <IconButton
              title={'Remove stop ' + (i + 1)}
              disabled={!i}
              click={() => {
                update({
                  ...g,
                  points: g.points.filter((_, j) => i !== j),
                  waits: g.waits.filter((_, j) => i !== j),
                })
                select(g.points.length - 1)
              }}
            >
              <Trash2 />
            </IconButton>
          </>
        )}
        {g.kind === 'course' && i > 0 && i <= g.checkpoints && (
          <>
            <IconButton
              title={'Move checkpoint ' + i + ' up'}
              disabled={!p || i === 1}
              click={() => reorder(i, i - 1)}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              title={'Move checkpoint ' + i + ' down'}
              disabled={i === g.checkpoints || !g.points[i + 1]}
              click={() => reorder(i, i + 1)}
            >
              <ArrowDown />
            </IconButton>
          </>
        )}
      </div>
    )
  }
  function shotRow(s: Shot, i: number) {
    if (g.kind !== 'cutscene') return
    const edit = (patch: Partial<Shot>) =>
      update({ ...g, shots: g.shots.map((shot, j) => (i === j ? { ...s, ...patch } : shot)) })
    return (
      <section key={i}>
        <div className="designRow">
          <strong>Shot {i + 1}</strong>
          <span className="right" />
          <IconButton
            title={'Remove shot ' + (i + 1)}
            disabled={g.shots.length === 1}
            click={() => {
              const points = g.points.filter((_, j) => j !== i * 2 + 1 && j !== i * 2 + 2)
              update({ ...g, shots: g.shots.filter((_, j) => i !== j), points })
              select(points.length)
            }}
          >
            <Trash2 />
          </IconButton>
        </div>
        {pointRow(labels[2 * i + 1], 2 * i + 1)}
        {pointRow(labels[2 * i + 2], 2 * i + 2)}
        <div className="designPair">
          <NumberInput
            label="Camera height"
            value={s.height}
            min={1}
            max={4096}
            change={(height) => edit({ height })}
          />
          <NumberInput label="Look height" value={s.aim} max={4096} change={(aim) => edit({ aim })} />
          <NumberInput label="Delay (ticks)" value={s.delay} max={50} change={(delay) => edit({ delay })} />
          <NumberInput
            label="Duration (ticks)"
            value={s.duration}
            min={1}
            max={50}
            change={(duration) => edit({ duration })}
          />
        </div>
        <label>
          Dialogue
          <input
            placeholder="Optional line"
            value={s.line}
            maxLength={80}
            onChange={(e) => edit({ line: e.target.value })}
          />
        </label>
      </section>
    )
  }
  if (review)
    return (
      <>
        <strong>
          {g.name} · {review.patches.length} files
        </strong>
        <p>{help[activity]}</p>
        {!!review.warnings.length && (
          <div className="gameWarnings">
            {review.warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
        )}
        {diff(review.patches)}
        <footer>
          <button onClick={() => show(undefined)}>Back to design</button>
          <button
            className="primary"
            onClick={() => {
              show(undefined)
              void createGameplay(review.reviewId)
            }}
          >
            Create {activities[activity].toLowerCase()}
          </button>
        </footer>
      </>
    )
  return (
    <>
      <div className="gameDesign">
        <div className="mapColumn">
          <GameplayMap
            g={g}
            active={active}
            hint={hint}
            legs={legs}
            focus={focus}
            move={move}
            pick={place}
            region={region}
            load={load}
            time={time === duration ? undefined : time}
          />
          {g.kind === 'cutscene' && (
            <Timeline
              shots={g.shots}
              disabled={!!error}
              time={time}
              scrub={scrub}
              playing={playing}
              play={play}
            />
          )}
        </div>
        <div className="designFields">
          <label>
            {activities[activity]} name
            <input
              autoFocus
              maxLength={24}
              placeholder="Choose a unique name"
              value={g.name}
              onChange={(e) => update({ ...g, name: e.target.value })}
            />
          </label>
          <small>{g.name ? gameSymbol(g) + '.rs2' : 'Revision 289 · New RuneScript'}</small>
          <p>{help[g.kind]}</p>
          {g.kind === 'travel' && (
            <div className="designPair">
              <NumberInput
                label="Coins each way"
                max={2147483647}
                value={g.coins}
                change={(coins) => update({ ...g, coins })}
              />
              <label className="members">
                <input
                  type="checkbox"
                  checked={g.members}
                  onChange={(e) => update({ ...g, members: e.target.checked })}
                />
                Members only
              </label>
            </div>
          )}
          {g.kind === 'patrol' && (
            <>
              <label>
                Stationary spawns · {map}
                <select
                  value={
                    options.find(
                      (o) =>
                        o.d.id === g.spawn?.id && o.row.line === g.spawn.line && home(g.points[0]) === map,
                    )?.row.line ?? ''
                  }
                  onChange={(e) => {
                    const o = options.find((o) => o.row.line === +e.target.value)
                    if (o) place(o.p, o.row)
                  }}
                >
                  <option disabled value="">
                    {options.some((o) => !o.conflict) ? 'Choose spawn' : 'No eligible spawns on this plane'}
                  </option>
                  {options.map(({ d, row, p, conflict }) => (
                    <option key={row.line} value={row.line} disabled={conflict}>
                      {d.symbol} · {p.x}, {p.z} · #{row.line}
                      {conflict && ' · Conflicting handler'}
                    </option>
                  ))}
                </select>
              </label>
              {!g.spawn && !options.some((o) => !o.conflict) && (
                <small>Try another square or place and save a stationary NPC such as banker1 first.</small>
              )}
              {stack.map(({ row: r, p }) => (
                <button key={r.line} onClick={() => place(p, r)}>
                  #{r.line} · {project.catalog.npc?.find((n) => n.id === r.id)?.symbol}
                </button>
              ))}
              {g.spawn && (
                <small>
                  Variant of {g.spawn.symbol} · Row {g.spawn.line}
                </small>
              )}
              <label>
                At the last stop
                <select
                  aria-label="At the last stop"
                  value={g.mode}
                  onChange={(e) => update({ ...g, mode: e.target.value === 'loop' ? 'loop' : 'reverse' })}
                >
                  <option value="loop">Loop to the first stop</option>
                  <option value="reverse">Reverse along the route</option>
                </select>
              </label>
              <small>Waits in ticks · 1 tick = 0.6 seconds</small>
            </>
          )}
          {g.kind === 'course' && (
            <>
              <div className="designPair">
                <NumberInput
                  label="Limit (ticks)"
                  min={1}
                  max={6000}
                  value={g.limit}
                  change={(limit) => update({ ...g, limit })}
                />
                <label>
                  Checkpoints
                  <select
                    value={g.checkpoints}
                    onChange={(e) => {
                      const checkpoints = +e.target.value
                      const points = g.points.slice(0, Math.min(g.checkpoints, checkpoints) + 1)
                      update({ ...g, checkpoints, points })
                      select(points.length)
                    }}
                  >
                    {Array.from({ length: 15 }, (_, i) => (
                      <option key={i}>{i + 1}</option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                {Number.isInteger(g.limit) ? (g.limit * 0.6).toFixed(1) + ' seconds' : 'Enter whole ticks'} ·
                Changing the count clears Finish and Return.
              </small>
              <label>
                Completion message
                <input
                  maxLength={80}
                  value={g.message}
                  onChange={(e) => update({ ...g, message: e.target.value })}
                />
              </label>
            </>
          )}
          {g.kind === 'cutscene' ? (
            <>
              {pointRow(labels[0], 0)}
              {g.shots.map(shotRow)}
              <button
                disabled={g.shots.length >= 8}
                onClick={() => {
                  update({ ...g, shots: [...g.shots, newShot()] })
                  select(g.points.length)
                }}
              >
                <Plus />
                Add shot
              </button>
            </>
          ) : (
            labels.map(pointRow)
          )}
          {legs.map(
            (leg, i) =>
              (leg.error || leg.warning) && (
                <div key={i} className="gameWarnings">
                  {leg.error ?? leg.warning}
                </div>
              ),
          )}
        </div>
      </div>
      <footer>
        <button className="danger" onClick={discardGameplay}>
          Discard design
        </button>
        <button onClick={() => set({ panel: null, error: '' })}>Keep draft</button>
        <small className="right">{error || 'Closing keeps this draft in the open project.'}</small>
        <button
          className="primary"
          disabled={!!error || legs.some((l) => l.error)}
          onClick={() => {
            reset()
            void task('Checking maps and scripts', async () => show(await window.studio.previewGameplay(g)))
          }}
        >
          Review files
        </button>
      </footer>
    </>
  )
}

function tileSelection() {
  const { x, z, level } = get().selection
  return { x, z, level }
}
