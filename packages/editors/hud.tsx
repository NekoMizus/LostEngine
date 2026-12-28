import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Layers,
  Plus,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  VolumeX,
} from 'lucide-react'
import type { Patch, Project } from '../core/api.ts'
import type { HudDraft, HudReview, HudSource } from '../core/hud.ts'
import { get, loadProject, notice, play, report, set, source, task } from '../core/store.ts'
import { hasPrayers, maxOrbs, positionOrb, starterHud, validateHud, type HudOrb } from '../formats/hud.ts'
import { framePixels, transparent } from '../formats/pixels.ts'
import { IconButton } from '../ui/widgets.tsx'
import { HudPreview, OrbThumbnail } from './hud-preview.tsx'
import type { Sheets } from './hud-controls.tsx'
import { HudFields } from './hud-fields.tsx'
import '../ui/hud.css'

function discard() {
  set({ panel: null, hudDraft: undefined, error: '' })
}

function Editor({
  info,
  project,
  diff,
}: {
  info: HudSource
  project: Project
  diff: (p: Patch[]) => ReactNode
}) {
  const [starter] = useState(() => {
    const design = starterHud()
    design.orbs = design.orbs.filter((o) =>
      o.actions.every((a) => a.kind === 'script' || !info.issues[a.kind]),
    )
    for (const orb of design.orbs) if (orb.icon && !info.sprites.includes(orb.icon.symbol)) orb.icon = null
    return design
  })
  const [draft, update] = useState<HudDraft>(
    () => get().hudDraft ?? { design: info.design ?? starter, base: info.base, starters: [] },
  )
  const { design, starters } = draft
  const { orbs } = design
  const [id, select] = useState(orbs[0]?.id ?? '')
  const selected = orbs.find((o) => o.id === id) ?? orbs[0]
  const index = orbs.indexOf(selected)
  const [undo, back] = useState<HudDraft[]>([])
  const [redo, forward] = useState<HudDraft[]>([])
  const [review, show] = useState<HudReview>()
  const [sheets, load] = useState<Sheets>(new Map())
  const [errors, fail] = useState(new Map<string, string>())
  const [preset, choose] = useState('custom')
  const symbols = [
    ...new Set([
      'back',
      'mapback',
      'compass',
      ...orbs.flatMap((o) => (o.icon ? [o.icon.symbol] : [])),
      ...(orbs.some(hasPrayers) ? ['prayeron'] : []),
    ]),
  ]
    .sort()
    .join(',')
  useEffect(() => {
    let active = true
    const names = symbols.split(',').filter((s) => !sheets.has(s) && !errors.has(s))
    if (names.length)
      void Promise.allSettled(names.map((s) => window.studio.sheet('sprite', s))).then((results) => {
        if (!active) return
        const next = new Map(sheets),
          issues = new Map(errors)
        results.forEach((result, i) => {
          if (result.status === 'fulfilled') next.set(names[i], result.value)
          else issues.set(names[i], result.reason.message)
        })
        load(next)
        fail(issues)
      })
    return () => {
      active = false
    }
  }, [symbols])
  function apply(next: HudDraft) {
    update(next)
    set({ hudDraft: next, error: '' })
  }
  function edit(orbs: HudOrb[], starter?: string) {
    const used = new Set(
      orbs.flatMap((o) => o.actions.flatMap((a) => (a.kind === 'script' ? [a.procedure] : []))),
    )
    const next = {
      ...draft,
      design: { ...design, orbs },
      starters: [...starters, ...(starter ? [starter] : [])].filter((s) => used.has(s)),
    }
    back([...undo.slice(-79), draft])
    forward([])
    apply(next)
  }
  function history(revert: boolean) {
    const stack = revert ? undo : redo
    if (!stack.length) return
    const previous = stack.at(-1)!
    back(revert ? undo.slice(0, -1) : [...undo, draft])
    forward(revert ? [...redo, draft] : redo.slice(0, -1))
    apply(previous)
  }
  function replace(orb: HudOrb, starter?: string) {
    edit(
      orbs.map((o) => (o.id === orb.id ? orb : o)),
      starter,
    )
  }
  function change(patch: Partial<HudOrb>, starter?: string) {
    const next = { ...selected, ...patch }
    replace(positionOrb(next, next.x, next.y), starter)
  }
  function order(to: number) {
    const list = orbs.slice()
    list.splice(to, 0, ...list.splice(index, 1))
    edit(list)
  }
  function add(copy?: HudOrb) {
    const presetOrbs = starter.orbs
    const base = copy ??
      presetOrbs.find((o) => o.id === preset) ?? {
        ...presetOrbs[0],
        name: 'New orb',
        metric: presetOrbs[0].icon ? null : presetOrbs[0].metric,
        icon: presetOrbs[0].icon ? { symbol: 'staticons', frame: 1 } : null,
        fill: '#538bc2',
      }
    const orb = {
      ...base,
      id: 'orb_' + crypto.randomUUID().replaceAll('-', '').slice(0, 12),
      name: copy ? copy.name.slice(0, 27) + ' copy' : base.name,
    }
    const positions = [
      base,
      ...[42, 74, 106, 138, 15].flatMap((y) => [207, 43, 168, 80, 130].map((x) => ({ x, y }))),
    ]
    const free = positions
      .map(({ x, y }) => positionOrb(orb, x, y))
      .find((p) => orbs.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > (p.size + o.size) / 2))
    edit([...orbs, free ?? positionOrb(orb, base.x + 12, base.y + 12)])
    select(orb.id)
  }
  function problem() {
    if (draft.base !== info.base) return 'The saved layout changed. Discard this draft to reopen it.'
    try {
      validateHud(design)
    } catch (error) {
      return (error as Error).message
    }
    if (orbs.some(hasPrayers)) {
      const sheet = sheets.get('prayeron')
      if (!sheet) return info.issues.prayers ?? errors.get('prayeron') ?? 'Loading prayer icons…'
      if (sheet.reason || sheet.layout.count < info.prayers.length)
        return 'Check the prayeron sheet and frame count.'
    }
    for (const orb of orbs) {
      for (const metric of [orb.metric, orb.metric && orb.maximum]) {
        if (typeof metric !== 'string') continue
        const [kind, name] = metric.split(':')
        if (kind === 'special' && !info.varps.includes('sa_energy'))
          return orb.name + ' · Missing special energy variable sa_energy.'
        if (
          (kind === 'varp' && !info.varps.includes(name)) ||
          (kind === 'varbit' && !info.varbits.includes(name))
        )
          return orb.name + ' · Missing ' + kind + ' ' + name + '.'
      }
      for (const action of orb.actions) {
        if (
          action.kind === 'script' &&
          !starters.includes(action.procedure) &&
          !info.procedures.some((p) => p.name === action.procedure)
        )
          return orb.name + ' · Missing HUD procedure ' + action.procedure + '.'
        if (action.kind !== 'script' && info.issues[action.kind])
          return orb.name + ' · ' + info.issues[action.kind]
      }
      if (!orb.icon) continue
      const { symbol, frame } = orb.icon
      const sheet = sheets.get(symbol)
      if (!sheet) return errors.get(symbol) ?? 'Loading ' + symbol + '…'
      if (sheet.reason || sheet.layout.width > 64 || sheet.layout.height > 64 || frame >= sheet.layout.count)
        return orb.name + ' · Choose a valid icon frame up to 64 × 64.'
      if (framePixels(sheet.image, sheet.layout, frame).pixels.every((pixel) => pixel === transparent))
        return orb.name + ' · This icon frame is empty. Choose a different frame.'
    }
    return ''
  }
  const issue = problem()
  function preview() {
    if (issue) return
    void task('Reviewing HUD', async () => {
      const review = await window.studio.previewHud(draft)
      show(review)
    })
  }
  function save(open?: string) {
    if (!review) return
    const { reviewId } = review
    void task('Saving HUD', async () => {
      try {
        const file = await window.studio.saveHud(reviewId)
        set({ hudDraft: undefined, panel: null })
        try {
          await loadProject('reload')
          if (open) source(open)
          notice('Saved ' + file + (project.canPlay ? ' · Restart Play to see the HUD.' : ''))
        } catch (e) {
          report('Saved the HUD. Reload the project. ' + (e as Error).message)
        }
      } finally {
        show(undefined)
      }
    })
  }
  if (review) {
    const first = review.patches.find((p) => p.create && p.file.endsWith('.rs2'))
    return (
      <>
        <strong>
          {orbs.length} orbs · {review.patches.length} changed files
        </strong>
        <p>
          Check the layout, player settings and any new procedures.{' '}
          {project.canPlay
            ? 'Draft playtests use a private copy.'
            : 'Play unavailable · ' + (project.playReason ?? 'No matching runtime.')}
        </p>
        {review.warnings.length > 0 && (
          <div className="gameWarnings">
            {review.warnings.map((warning, i) => (
              <div key={i}>{warning}</div>
            ))}
          </div>
        )}
        {review.patches.length ? diff(review.patches) : <p>This layout matches the saved HUD.</p>}
        <footer>
          <button onClick={() => show(undefined)}>Back to design</button>
          <button
            className="right"
            disabled={!project.canPlay}
            title={project.playReason}
            onClick={() => void play(true, { hudReviewId: review.reviewId })}
          >
            <VolumeX />
            Play HUD draft
          </button>
          {first && <button onClick={() => save(first.file)}>Save & edit procedure</button>}
          <button className="primary" disabled={!review.patches.length} onClick={() => save()}>
            Save HUD
          </button>
        </footer>
      </>
    )
  }
  return (
    <>
      <div
        className="hudDesign"
        onKeyDown={(e) => {
          if (!(e.ctrlKey || e.metaKey)) return
          const k = e.key.toLowerCase()
          if (k === 's') {
            e.preventDefault()
            preview()
          }
          if (e.target instanceof HTMLInputElement) return
          if (k === 'z' || k === 'y') {
            e.preventDefault()
            history(k === 'z' && !e.shiftKey)
          }
        }}
      >
        <aside className="hudList">
          <div className="hudRow">
            <Layers />
            <strong>Orbs</strong>
            <small>{orbs.length}</small>
            <div className="hudRow right">
              <IconButton title="Undo HUD edit" disabled={!undo.length} click={() => history(true)}>
                <Undo2 />
              </IconButton>
              <IconButton title="Redo HUD edit" disabled={!redo.length} click={() => history(false)}>
                <Redo2 />
              </IconButton>
            </div>
          </div>
          <div className="hudLayers">
            {orbs.map((o) => (
              <button
                key={o.id}
                aria-pressed={o === selected}
                className={o === selected ? 'active' : ''}
                onClick={() => select(o.id)}
              >
                <OrbThumbnail orb={o} sheets={sheets} />
                <span className="ellipsis">
                  {o.name || 'Unnamed orb'}
                  <small className="ellipsis">
                    {o.actions.find((a) => a.id === o.primary)?.label ??
                      (o.actions.length ? 'Menu only' : 'Display only')}
                  </small>
                </span>
              </button>
            ))}
            {!orbs.length && <p>No orbs. Add one below or save to turn off the HUD.</p>}
          </div>
          <div className="hudRow hudTools">
            <IconButton title="Move orb up" disabled={index <= 0} click={() => order(index - 1)}>
              <ArrowUp />
            </IconButton>
            <IconButton
              title="Move orb down"
              disabled={index === orbs.length - 1}
              click={() => order(index + 1)}
            >
              <ArrowDown />
            </IconButton>
            <IconButton
              title="Duplicate orb"
              disabled={!selected || orbs.length >= maxOrbs}
              click={() => add(selected)}
            >
              <Copy />
            </IconButton>
            <IconButton
              title="Delete orb"
              disabled={!selected}
              click={() => {
                edit(orbs.filter((o) => o !== selected))
                select((orbs[index + 1] ?? orbs[index - 1])?.id ?? '')
              }}
            >
              <Trash2 />
            </IconButton>
          </div>
          <select aria-label="Orb preset" value={preset} onChange={(e) => choose(e.target.value)}>
            <option value="custom">Custom orb</option>
            {starter.orbs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button className="hudAdd" onClick={() => add()} disabled={orbs.length >= maxOrbs}>
            <Plus />
            Add orb
          </button>
          <button
            onClick={() => {
              edit(starter.orbs)
              select('hp')
            }}
          >
            <RotateCcw />
            Reset layout
          </button>
        </aside>
        <HudPreview
          design={design}
          info={info}
          sheets={sheets}
          selected={selected}
          select={select}
          change={replace}
        />
        {selected ? (
          <HudFields orb={selected} info={info} sheets={sheets} change={change} starters={starters} />
        ) : (
          <p>Select an orb to edit its properties.</p>
        )}
      </div>
      <footer>
        <button className="danger" onClick={discard}>
          Discard design
        </button>
        <button onClick={() => set({ panel: null, hudDraft: draft, error: '' })}>Keep draft</button>
        <small role="status" className={'right ' + (issue ? 'gameWarnings' : '')}>
          {issue || 'Sample values only · Revision ' + project.revision}
        </small>
        <button className="primary" disabled={!!issue} onClick={preview}>
          Review files
        </button>
      </footer>
    </>
  )
}

export default function HudDesigner({
  project,
  diff,
}: {
  project: Project
  diff: (p: Patch[]) => ReactNode
}) {
  const [info, show] = useState<HudSource>()
  const [error, fail] = useState('')
  useEffect(() => {
    let active = true
    window.studio
      .readHud()
      .then((result) => {
        if (active) show(result)
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [project])
  if (error)
    return (
      <>
        <p className="gameWarnings" role="alert">
          {error}
        </p>
        {get().hudDraft && (
          <footer>
            <button className="danger" onClick={discard}>
              Discard design
            </button>
            <button onClick={() => set({ panel: null })}>Keep draft</button>
          </footer>
        )}
      </>
    )
  if (!info) return <p>Reading layout, variables and HUD procedures…</p>
  return <Editor info={info} project={project} diff={diff} />
}
