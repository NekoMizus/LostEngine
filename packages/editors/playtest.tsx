import { useEffect, useMemo, useState } from 'react'
import {
  Bug,
  Crosshair,
  Gamepad2,
  Heart,
  PackagePlus,
  Play,
  Plus,
  RefreshCw,
  SkipForward,
  Square,
  X,
} from 'lucide-react'
import type { Point } from '../formats/map.ts'
import {
  cookStages,
  maxClients,
  type LiveEntity,
  type PlayRequest,
  type PlayStatus,
  type QuestState,
} from '../core/playtest.ts'
import { control, showPlay, usePlay } from '../core/play-session.ts'
import { dirty, get, notice, play, playDraft, report, set, source, task, useStudio } from '../core/store.ts'
import { IconButton, SearchBar } from '../ui/widgets.tsx'

const position = (p: Point) => [p.x, p.z].join(', ') + ' · P' + p.level
const label = (s: PlayStatus) => (s.draft ? 'Draft ' + s.id : s.debug ? 'Debug' : 'Saved build')
function action(id: number, request: PlayRequest) {
  void control(id, request).catch(report)
}
export function reloadScripts(id: number) {
  return task('Compiling saved scripts', async () => {
    const result = await control(id, { kind: 'reload' })
    notice(result.message!)
  })
}

export function TestButton() {
  const open = usePlay((s) => s.open)
  const status = usePlay((s) => s.status)
  return (
    <button
      aria-label="Playtest tools"
      title="Playtest tools"
      aria-pressed={open}
      className={'testButton' + (open ? ' active' : '')}
      onClick={() => showPlay({ open: !open })}
    >
      <Gamepad2 />
      {status && <span>{status.clients.length}</span>}
    </button>
  )
}

export function SourcePlay({
  file,
  text,
  changed,
  line,
  onDraft,
  disabled,
}: {
  file: string
  text: string
  changed: boolean
  line?: number
  onDraft: () => void
  disabled: boolean
}) {
  const status = usePlay((s) => s.status)
  const rs = file.endsWith('.rs2')
  const active = status?.breakpoints.some((p) => p.file === file && p.line === line)
  return (
    <div className="sourcePlay">
      {status && (
        <>
          <span className="worldLabel">{label(status)}</span>
          <button onClick={() => action(status.id, { kind: 'stop' })}>
            <Square />
            Stop all
          </button>
        </>
      )}
      {rs && status?.debug && line !== undefined && (
        <button
          disabled={changed}
          className={active ? 'active' : ''}
          title="Toggle a breakpoint at the cursor in the running build"
          onClick={() => action(status.id, { kind: 'break', point: { file, line }, source: text })}
        >
          <span className="breakDot" />
          {active ? 'Remove breakpoint' : 'Breakpoint'} · {line}
        </button>
      )}
      {rs && !changed && !status?.debug && (
        <button
          title="Start a muted debugger with the saved project"
          disabled={disabled}
          onClick={() => play(true, undefined, true)}
        >
          <Bug />
          Debug script
        </button>
      )}
      {changed && (
        <button title="Test the current draft muted, without saving" onClick={onDraft} disabled={disabled}>
          <Play />
          Play draft
        </button>
      )}
      {rs && status?.debug && changed && <small>Save and restart to bind edits.</small>}
      {status?.debug && status.warning && <small role="alert">{status.warning}</small>}
    </div>
  )
}

function PauseTimeout({ remaining }: { remaining: number }) {
  const [seconds, update] = useState(Math.ceil(remaining / 1000))
  useEffect(() => {
    const end = performance.now() + remaining
    const timer = setInterval(() => update(Math.max(0, Math.ceil((end - performance.now()) / 1000))), 250)
    return () => clearInterval(timer)
  }, [remaining])
  return <small>All players paused. Auto-resume in {seconds} s to avoid a client timeout.</small>
}

export function DebugStop() {
  const status = usePlay((s) => s.status)
  const stop = status?.pause
  if (!stop || !status) return null
  const [frame] = stop.frames
  return (
    <section key={stop.token} role="dialog" aria-label="Paused RuneScript" className="debugStop">
      <header>
        <Bug /> Paused · {frame.name}
        <button className="right" onClick={() => action(status.id, { kind: 'step', token: stop.token })}>
          <SkipForward />
          Step
        </button>
        <button
          className="primary"
          onClick={() => action(status.id, { kind: 'continue', token: stop.token })}
        >
          <Play />
          Continue
        </button>
      </header>
      <div className="debugCode">
        <code>
          {frame.file} · PC {frame.pc}
        </code>
        {!stop.source.length && <small>No source line is available at this instruction.</small>}
        {stop.source.map((row) => (
          <pre key={row.line} className={row.line === frame.line ? 'current' : ''}>
            {row.line} {row.text}
          </pre>
        ))}
      </div>
      <div className="debugInfo">
        <div>
          <strong>Call stack</strong>
          {stop.frames.map((f, i) => (
            <code key={i} title={f.file}>
              {f.name} · {f.line}
            </code>
          ))}
        </div>
        <div>
          <strong>Locals · read only</strong>
          {stop.integers.map((v, i) => (
            <code key={i}>
              int {i} = {v}
            </code>
          ))}
          {stop.strings.map((v, i) => (
            <code key={'s' + i}>
              string {i} = {JSON.stringify(v)}
            </code>
          ))}
          {!stop.strings.length && !stop.integers.length && <p>No locals in this frame.</p>}
        </div>
      </div>
      <PauseTimeout remaining={stop.remaining} />
    </section>
  )
}

function Entities({ status, visible }: { status: PlayStatus; visible: boolean }) {
  const tracking = usePlay((s) => s.tracking)
  const entities = usePlay((s) => s.markers)
  const { selection, project } = useStudio()
  const [query, search] = useState('')
  const [lost, missing] = useState('')
  const [error, fail] = useState('')
  const [target, choose] = useState<LiveEntity>()
  const [follow, lock] = useState(false)
  const current = entities.find((e) => e.handle === tracking)
  const selected = current ?? target
  const npc = selected?.kind === 'npc' && project?.catalog.npc?.find((d) => d.id === selected.type)
  useEffect(() => {
    if (!visible) return
    let live = true,
      timer: ReturnType<typeof setTimeout>
    async function sample() {
      try {
        const { x, z, level } = get().selection
        const track = usePlay.getState().tracking
        const r = await control(status.id, { kind: 'sample', center: { x, z, level }, track })
        if (!live) return
        fail('')
        if (track === usePlay.getState().tracking) {
          showPlay({ markers: r.entities ?? [] })
        }
        if (r.lost && track === usePlay.getState().tracking) {
          missing(
            r.lost === 'reused' ? 'Index reused · select the new entity.' : 'Despawned or disconnected.',
          )
          lock(false)
          showPlay({ tracking: undefined })
        }
      } catch (e) {
        if (live && usePlay.getState().status?.id === status.id) fail((e as Error).message)
      }
      if (live) timer = setTimeout(sample, 800)
    }
    void sample()
    return () => {
      live = false
      clearTimeout(timer)
      showPlay({ markers: [] })
    }
  }, [status.id, visible])
  useEffect(() => {
    if (follow && current && visible && !get().busy) {
      const { x, z, level } = current
      const focus = get().focus
      if (focus.x !== x || focus.z !== z || focus.level !== level) set({ focus: { x, z, level } })
    }
  }, [follow, current, visible])
  useEffect(() => () => showPlay({ tracking: undefined }), [])
  const nearby = entities
    .filter((e) => (e.name + ' ' + e.kind + ' ' + e.index).toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(b.kind === 'player') - Number(a.kind === 'player') || a.index - b.index)
  return (
    <>
      <p>
        {tracking ? 'Tracking within 24 tiles of the entity.' : 'Within 24 tiles of your selection.'} Live
        rings are separate from saved spawns.
      </p>
      <SearchBar hint="Find player, NPC or index" value={query} change={search} />
      {error && (
        <p className="testError" role="alert">
          {error}
        </p>
      )}
      {selected && (
        <div className="liveDetail">
          <strong>
            {selected.name} · #{selected.index}
          </strong>
          {lost ? (
            <p role="status">{lost}</p>
          ) : (
            <>
              <div>
                {position(selected)} · {selected.moving ? 'Moving' : 'Still'}
              </div>
              <div>
                HP {selected.health} / {selected.maxHealth}
              </div>
              {target && <small>First seen at {position(target)}</small>}
              {selected.spawn && (
                <button
                  className="testLink"
                  title="Center on the NPC's starting tile"
                  onClick={() => {
                    lock(false)
                    set({ focus: { ...selected.spawn! } })
                  }}
                >
                  Spawn · {position(selected.spawn)}
                </button>
              )}
              {selection.level !== selected.level && (
                <small>Switch to plane {selected.level} for markers.</small>
              )}
              <div className="testActions">
                <button
                  disabled={!current}
                  onClick={() => set({ focus: { x: selected.x, z: selected.z, level: selected.level } })}
                >
                  <Crosshair />
                  Center
                </button>
                <button
                  aria-pressed={follow}
                  className={follow ? 'active' : ''}
                  onClick={() => lock(!follow)}
                >
                  {follow ? 'Following' : 'Follow'}
                </button>
              </div>
              {npc && (
                <button className="testLink" onClick={() => source(npc.file, npc.line)}>
                  Definition · {npc.symbol}
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="liveList">
        {nearby.map((e) => (
          <button
            key={e.handle}
            aria-pressed={e.handle === tracking}
            className={e.handle === tracking ? 'active' : ''}
            onClick={() => {
              missing('')
              lock(false)
              choose(e.handle === tracking ? undefined : e)
              showPlay({ tracking: e.handle === tracking ? undefined : e.handle })
            }}
          >
            <span className={'liveKind ' + e.kind}>{e.kind === 'npc' ? 'NPC' : 'Player'}</span>
            <span>
              {e.name} <small>#{e.index}</small>
              <small>{position(e)}</small>
            </span>
          </button>
        ))}
        {!nearby.length && <p>{lost || 'No matches nearby.'}</p>}
      </div>
    </>
  )
}

function PlayerTools({ status, visible, quest }: { status: PlayStatus; visible: boolean; quest: boolean }) {
  const player = usePlay((s) => s.player)
  const history = usePlay((s) => s.history)
  const [list, players] = useState<LiveEntity[]>([])
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [state, read] = useState<QuestState>()
  const [value, stage] = useState(1)
  const [item, input] = useState('coins')
  const [count, amount] = useState('1')
  const { selection, project } = useStudio()
  const items = project!.catalog.obj
  const available = useMemo(
    () =>
      items
        .filter(
          (d) => d.id >= 0 && (d.symbol.includes(item) || d.name.toLowerCase().includes(item.toLowerCase())),
        )
        .slice(0, 60),
    [items, item],
  )
  const selected = list.find((p) => p.handle === player)
  useEffect(() => {
    if (!visible || !status.controls) return
    let live = true,
      timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const reply = await control(status.id, { kind: 'players' })
        if (!live) return
        players(reply.entities ?? [])
        const handle = usePlay.getState().player
        if (handle && !reply.entities?.some((p) => p.handle === handle)) {
          showPlay({ player: undefined })
          read(undefined)
          fail('Player disconnected. Select another player.')
        }
      } catch (e) {
        if (live) fail((e as Error).message)
      }
      if (live) timer = setTimeout(refresh, 1400)
    }
    void refresh()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [status.id, status.controls, visible])
  async function run(request: PlayRequest) {
    if (busy || !selected) return
    wait(true)
    fail('')
    try {
      const reply = await control(status.id, request)
      if (reply.quest && player === usePlay.getState().player) read(reply.quest)
      if (reply.message)
        showPlay((s) => ({ history: [selected!.name + ' · ' + reply.message, ...s.history].slice(0, 8) }))
    } catch (e) {
      fail((e as Error).message)
      read(undefined)
    } finally {
      wait(false)
    }
  }
  const handle = selected?.handle
  useEffect(() => {
    read(undefined)
    if (quest && handle) void run({ kind: 'quest', player: handle })
  }, [handle, quest])
  if (!status.controls)
    return <p>Test controls are off. Stop this world and enable them before launching another test.</p>
  return (
    <>
      <label>
        Test player
        <select
          disabled={busy}
          value={player ?? ''}
          onChange={(e) => {
            showPlay({ player: e.target.value || undefined })
            fail('')
            read(undefined)
          }}
        >
          <option value="">{list.length ? 'Select player' : 'Sign in to a client'}</option>
          {list.map((p) => (
            <option value={p.handle} key={p.handle}>
              {p.name} · #{p.index}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <small>
          {position(selected)} · HP {selected.health} / {selected.maxHealth}
        </small>
      )}
      {error && (
        <p className="testError" role="alert">
          {error}
        </p>
      )}
      {quest ? (
        <>
          <h3>Cook’s Assistant</h3>
          <p>
            Persistent variable <code>%cookquest</code>
          </p>
          <label>
            Proposed stage
            <select value={value} onChange={(e) => stage(+e.target.value)}>
              {cookStages.map((name, i) => (
                <option key={i} value={i}>
                  {i} · {name}
                </option>
              ))}
            </select>
          </label>
          {state && (
            <div className="liveDetail">
              <strong>
                {selected?.name} · {state.current} → {value}
              </strong>
              <div>
                {cookStages[state.current]} → {cookStages[value]}
              </div>
              {state.original !== undefined && (
                <small>
                  Restore point · {state.original} · {cookStages[state.original]}
                </small>
              )}
            </div>
          )}
          <div className="testActions">
            <button disabled={!handle || busy} onClick={() => run({ kind: 'quest', player: handle! })}>
              Refresh
            </button>
            <button
              disabled={!handle || !state || state.current === value || busy}
              className="primary"
              onClick={() => run({ kind: 'stage', player: handle!, expected: state!.current, value })}
            >
              Apply stage
            </button>
            <button
              disabled={!handle || state?.original === undefined || state.current === state.original || busy}
              onClick={() =>
                run({ kind: 'stage', player: handle!, expected: state!.current, value: 'restore' })
              }
            >
              Restore original
            </button>
          </div>
          <p>
            Reopen the journal and start a new conversation. Reconnect to refresh the quest list. Items, XP
            and other world effects stay as they are. Restore before disconnecting.
          </p>
        </>
      ) : (
        <>
          <button
            disabled={!selected || busy}
            onClick={() =>
              run({
                kind: 'teleport',
                player: player!,
                tile: { x: selection.x, z: selection.z, level: selection.level },
              })
            }
          >
            <Crosshair />
            Teleport · {position(selection)}
          </button>
          <button disabled={!selected || busy} onClick={() => run({ kind: 'heal', player: player! })}>
            <Heart />
            Restore health
          </button>
          <label>
            Item symbol
            <input value={item} list="testItems" onChange={(e) => input(e.target.value)} />
          </label>
          <datalist id="testItems">
            {available.map((d) => (
              <option key={d.symbol} value={d.symbol}>
                {d.name}
              </option>
            ))}
          </datalist>
          <label>
            Quantity
            <input
              type="number"
              value={count}
              min="1"
              max="1000000"
              onChange={(e) => amount(e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={
              !selected ||
              busy ||
              !items.some((d) => d.symbol === item && d.id >= 0) ||
              !/^\d+$/.test(count) ||
              +count < 1 ||
              +count > 1000000
            }
            onClick={() => run({ kind: 'give', player: player!, item, count: +count })}
          >
            <PackagePlus />
            Give item
          </button>
          <details>
            <summary>Console help</summary>
            <p>
              Select a signed-in player. Click a walkable tile on the map to choose a teleport destination.
              Use an exact item symbol and a whole quantity up to 1,000,000. A stack must fit in full. Restore
              health refills a living player's hitpoints.
            </p>
          </details>
        </>
      )}
      <small>Actions can persist in this build’s player save.</small>
      <div role="status" className="testHistory">
        {history.map((m, i) => (
          <div key={i}>{m}</div>
        ))}
      </div>
    </>
  )
}

export function PlayPanel() {
  const { status, controls, tab } = usePlay()
  const { panel, project, pending } = useStudio()
  const changed = useStudio(dirty)
  const [hidden, hide] = useState(document.hidden)
  useEffect(() => {
    const refresh = () => hide(document.hidden)
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])
  const visible = !hidden && !panel && !status?.pause
  return (
    <aside className="inspector playPanel">
      <div className="panelTitle">
        <Gamepad2 />
        Playtest tools
        <IconButton title="Hide playtest tools" click={() => showPlay({ open: false })}>
          <X />
        </IconButton>
      </div>
      <div className="panelScroll">
        {!status ? (
          <div className="testGroup">
            <h3>Local world · 289</h3>
            <p>
              Use disposable players. The console and quest controls can change their saves in this build.
            </p>
            <label className="testCheck">
              <input
                type="checkbox"
                checked={controls}
                onChange={(e) => showPlay({ controls: e.target.checked })}
              />
              Enable test controls
            </label>
            <button
              className="primary"
              disabled={!project?.canPlay || !!pending}
              onClick={() => (changed ? playDraft() : play(true))}
            >
              <Play />
              {changed ? 'Play draft' : 'Start muted'}
            </button>
            <small>
              {changed
                ? 'Temporary · includes all pending maps and linked edits.'
                : 'Open a saved RuneScript to start debugging.'}
            </small>
          </div>
        ) : (
          <>
            <div className="testGroup">
              <div className="testHeading">
                <span className="dot" />
                <strong>{label(status)}</strong> · {status.muted ? 'Muted' : 'Sound on'}
              </div>
              <small>
                Clients {status.clients.join(', ')} · Scripts v{status.scripts}
              </small>
              <div className="testActions">
                <button
                  disabled={status.clients.length >= maxClients}
                  onClick={() => action(status.id, { kind: 'add' })}
                >
                  <Plus />
                  Add test client
                </button>
                <button className="danger" onClick={() => action(status.id, { kind: 'stop' })}>
                  Stop all
                </button>
              </div>
              {status.unavailable ? (
                <p role="alert">{status.unavailable}</p>
              ) : status.debug ? (
                <>
                  <small>Breakpoints · {status.breakpoints.length} / 32</small>
                  {status.breakpoints.map((p) => (
                    <button
                      key={p.file + p.line}
                      title={p.file}
                      className="testLink"
                      onClick={() => source(p.file, p.line)}
                    >
                      {p.file.split('/').at(-1)} · {p.line}
                    </button>
                  ))}
                  {status.warning && (
                    <p role="alert" className="testError">
                      {status.warning}
                    </p>
                  )}
                </>
              ) : status.draft ? (
                <small>Closing the last client deletes this build and its saves.</small>
              ) : (
                <button onClick={() => reloadScripts(status.id)}>
                  <RefreshCw />
                  Reload scripts
                </button>
              )}
            </div>
            {!status.unavailable && (
              <>
                <div className="testTabs">
                  {(['Entities', 'Console', 'Quest'] as const).map((t) => (
                    <button
                      className={tab === t ? 'active' : ''}
                      aria-pressed={t === tab}
                      key={t}
                      onClick={() => showPlay({ tab: t })}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="testGroup" key={status.id}>
                  {tab === 'Entities' ? (
                    <Entities status={status} visible={visible} />
                  ) : (
                    <PlayerTools status={status} visible={visible} quest={tab === 'Quest'} />
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
