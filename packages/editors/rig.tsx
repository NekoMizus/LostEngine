import { useMemo, useState } from 'react'
import { Crosshair, Undo2, X } from 'lucide-react'
import type { Project } from '../core/api.ts'
import { report } from '../core/store.ts'
import { playback, pose } from '../formats/animation.ts'
import { rigMesh } from '../formats/mesh.ts'
import { hasVertexLabels, rigCoverage, rigParts, rigSet } from '../formats/rig.ts'
import { IconButton, Preview } from '../ui/widgets.tsx'
import { ArtList, ReviewButton, SymbolInput, proposedSymbol, useDraft, type ArtProps } from './art-shared.tsx'
import { ArtStage, labelColor } from './art-stage.tsx'

function sets(project: Project) {
  const names = new Map<number, string[]>()
  for (const d of project.catalog.seq ?? []) {
    const id = project.animationIds.get(d.fields.frame1)
    if (id !== undefined) names.set(id, [...(names.get(id) ?? []), d.symbol])
  }
  return (project.catalog.animset ?? []).map(({ symbol }) => {
    try {
      const set = rigSet(project.animations[symbol])
      const links = set.frames.flatMap((f) => names.get(f.id) ?? [])
      return { symbol, set, description: [symbol, ...links].join(' · ') }
    } catch (e) {
      return { symbol, description: symbol + ' · ' + (e as Error).message }
    }
  })
}

export function RigEditor({ project, selection }: ArtProps) {
  const models = project.catalog.model
  const choices = useMemo(() => sets(project), [project])
  const [active, select] = useState(
    () =>
      models.find((d) => d.symbol === selection.symbol) ??
      models.find((d) => {
        try {
          rigMesh(project.models[d.symbol])
          return true
        } catch {
          return false
        }
      }) ??
      models[0],
  )
  const result = useMemo(() => {
    if (!active) return {}
    try {
      return { model: rigMesh(project.models[active.symbol]).model }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [active, project])
  return (
    <div className="artColumns rigEditor">
      <ArtList
        title="models"
        items={models}
        active={active}
        select={select}
        describe={(d) => d.symbol + ' ' + d.id}
        render={(d) => (
          <>
            <span className="ellipsis">{d.symbol}</span>
            <small>Model {d.id}</small>
          </>
        )}
      />
      {active &&
        (result.model && choices.some((entry) => entry.set) ? (
          <Assignments
            key={active.symbol}
            project={project}
            from={active.symbol}
            model={result.model}
            choices={choices}
          />
        ) : (
          <>
            <div className="artEmpty">
              <Preview def={active} large />
            </div>
            <div className="artFields">
              <strong>{active.symbol}</strong>
              <p className="danger">{result.error ?? 'No compatible animation sets.'}</p>
              <p>
                {result.error
                  ? 'Choose a plain OB2 with or without vertex labels, or import a triangular OBJ.'
                  : 'Choose a project with a registered set using pivots, translation, rotation or scale.'}
              </p>
              {!result.error && choices.map((c) => <small key={c.symbol}>{c.description}</small>)}
            </div>
          </>
        ))}
    </div>
  )
}

type Edit = { labels: (number | null)[]; selected: Set<number>; hidden: Set<number> }

function Assignments({
  project,
  from,
  model,
  choices,
}: {
  project: Project
  from: string
  model: ReturnType<typeof rigMesh>['model']
  choices: ReturnType<typeof sets>
}) {
  const proposed = proposedSymbol(from.slice(0, 36) + '_rig')
  const [symbol, rename] = useState(proposed)
  const [initial] = useState(() => model.vertices.map((_, i) => model.labels[i] ?? null))
  const [edit, update] = useState<Edit>({ labels: initial, selected: new Set(), hidden: new Set() })
  const [history, remember] = useState<Edit[]>([])
  const { labels, selected, hidden } = edit
  const [choice, choose] = useState(
    () =>
      choices.find((c) => c.set && model.labels.some((n) => c.set.ids.has(n))) ?? choices.find((c) => c.set)!,
  )
  const set = choice.set!
  const [index, seek] = useState(-1)
  const [marker, mark] = useState<number>()
  const [target, chooseLabel] = useState(() => Math.min(...set.ids))
  const [vertex, enter] = useState('0')
  const [query, search] = useState('')
  const [names, changeParts] = useState<string[]>([])
  const read = (name: string) => project.models[name]
  const parts = useMemo(() => rigParts(model, from, names, read), [model, names])
  const matches = query
    ? project.catalog.model
        .filter(
          (d) =>
            d.symbol !== from &&
            !names.includes(d.symbol) &&
            hasVertexLabels(project.models[d.symbol]) &&
            d.symbol.toLowerCase().includes(query.toLowerCase()),
        )
        .slice(0, 60)
    : []
  const { frame, posed, pivots } = useMemo(() => {
    const frame = index < 0 ? undefined : playback(set.skeleton, set.frames[index])
    const pivots = new Map<number, number[]>()
    const posed = frame ? pose(parts, frame, labels, (group, xyz) => pivots.set(group, xyz)) : parts
    return { frame, posed, pivots }
  }, [set, parts, index, labels])
  const pivot = marker !== undefined ? pivots.get(marker) : undefined
  const { counts, unassigned, missing, groups, outside, merged } = useMemo(
    () => rigCoverage(set, parts, labels),
    [set, parts, labels],
  )
  const compatible = outside.length < counts.size
  const unused = groups.filter((g) => !g.used).length
  const single = selected.size === 1 ? [...selected][0] : undefined
  const ids = Array.from({ length: 256 }, (_, i) => i)
  const visible = labels.flatMap((_, i) => (hidden.has(i) ? [] : [i]))
  const active = new Map(frame?.steps.map((s) => [s.group, s]))
  useDraft(symbol !== proposed || labels.some((id, i) => id !== initial[i]))

  function select(indices: number[], toggle = false) {
    const next = new Set(toggle ? selected : [])
    for (const i of indices) {
      if (next.has(i)) next.delete(i)
      else next.add(i)
    }
    update({ ...edit, selected: next })
    if (next.size === 1) enter(String([...next][0]))
  }
  function apply(next: Edit) {
    remember([...history.slice(-99), edit])
    update(next)
  }
  function assign(id: number | null) {
    const next = labels.map((v, i) => (selected.has(i) ? id : v))
    if (next.some((v, i) => v !== labels[i])) apply({ ...edit, labels: next })
  }
  function add(name: string) {
    try {
      const next = [...names, name]
      rigParts(model, from, next, read)
      changeParts(next)
      search('')
    } catch (e) {
      report(e)
    }
  }
  return (
    <>
      <div className="motionBody">
        <div className="artRow">
          <label className="artField">
            Animation set
            <select
              aria-label="Animation set"
              value={choice.symbol}
              title={choice.description}
              onChange={(e) => {
                const next = choices.find((d) => d.symbol === e.target.value)!
                choose(next)
                chooseLabel(Math.min(...next.set!.ids))
                mark(undefined)
                seek(-1)
              }}
            >
              {choices.map((d) => (
                <option key={d.symbol} value={d.symbol} disabled={!d.set}>
                  {d.description}
                </option>
              ))}
            </select>
          </label>
          <label className="artField">
            Add preview part
            <input
              type="search"
              placeholder="Find a labeled model…"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </div>
        {query && (
          <div className="artRow">
            <select aria-label="Preview part" value="" onChange={(e) => add(e.target.value)}>
              <option value="" disabled>
                {matches.length ? 'Choose a part · preview only' : 'No other models found'}
              </option>
              {matches.map((d) => (
                <option key={d.symbol} value={d.symbol}>
                  {d.symbol} · {d.id}
                </option>
              ))}
            </select>
          </div>
        )}
        {!!names.length && (
          <div className="artRow rigParts">
            <small>Shared pivots</small>
            {names.map((name) => (
              <button
                key={name}
                title={'Remove ' + name}
                onClick={() => changeParts(names.filter((n) => n !== name))}
              >
                {name}
                <X />
              </button>
            ))}
          </div>
        )}
        <ArtStage subject={{ rig: { parts, posed, pivot, labels, hidden, selected } }} selectMany={select} />
        <div className="artRow">
          <select aria-label="Preview pose" value={index} onChange={(e) => seek(+e.target.value)}>
            <option value={-1}>Rest pose</option>
            {set.frames.map((f, i) => (
              <option key={i} value={i}>
                Frame {f.id} · {i + 1}/{set.frames.length}
              </option>
            ))}
          </select>
          <input
            type="range"
            aria-label="Scrub poses"
            min={-1}
            max={set.frames.length - 1}
            value={index}
            onChange={(e) => seek(+e.target.value)}
          />
        </div>
        <div className="artRow rigActions">
          <strong>{selected.size} selected</strong>
          <button onClick={() => select(visible)}>All visible</button>
          <button onClick={() => select(visible.filter((i) => labels[i] === null))}>
            <span className="rigEmpty" />
            Unassigned · {unassigned}
          </button>
          <span className="right" />
          <input
            type="number"
            aria-label="Vertex index"
            min={0}
            max={labels.length - 1}
            value={vertex}
            onChange={(e) => enter(e.target.value)}
          />
          <button disabled={!vertex || !visible.includes(+vertex)} onClick={() => select([+vertex])}>
            Pick vertex
          </button>
        </div>
        <div className="artRow rigActions">
          <small>
            {hidden.size} hidden · {labels.length} vertices
            {single !== undefined &&
              ' · #' + single + ' · ' + (labels[single] === null ? 'Unassigned' : 'Label ' + labels[single])}
          </small>
          <span className="right" />
          <button
            disabled={!selected.size}
            onClick={() => apply({ ...edit, hidden: new Set([...hidden, ...selected]), selected: new Set() })}
          >
            Hide
          </button>
          <button
            disabled={!selected.size || selected.size === visible.length}
            onClick={() =>
              apply({ ...edit, hidden: new Set(labels.flatMap((_, i) => (selected.has(i) ? [] : [i]))) })
            }
          >
            Isolate
          </button>
          <button disabled={!hidden.size} onClick={() => apply({ ...edit, hidden: new Set() })}>
            Show all
          </button>
        </div>
      </div>
      <div className="artFields rigFields">
        <strong className="ellipsis">{from}</strong>
        <div className="artRow">
          <span className="rigDot" style={{ background: labelColor(target) }} />
          <select aria-label="Label ID" value={target} onChange={(e) => chooseLabel(+e.target.value)}>
            {[true, false].map((used) => (
              <optgroup key={String(used)} label={used ? 'In skeleton' : 'Outside skeleton · stationary'}>
                {ids
                  .filter((id) => set.ids.has(id) === used)
                  .map((id) => (
                    <option key={id} value={id}>
                      Label {id} · {counts.get(id) === 1 ? '1 vertex' : (counts.get(id) ?? 0) + ' vertices'}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <button onClick={() => select(visible.filter((i) => labels[i] === target))}>Select label</button>
        </div>
        <div className="artRow">
          <button
            className="artAction"
            disabled={![...selected].some((i) => labels[i] !== target)}
            onClick={() => assign(target)}
          >
            Assign {target}
          </button>
          <button disabled={![...selected].some((i) => labels[i] !== null)} onClick={() => assign(null)}>
            Clear
          </button>
          <button
            className="right"
            disabled={!history.length}
            onClick={() => {
              update(history.at(-1)!)
              remember(history.slice(0, -1))
            }}
          >
            <Undo2 />
            Undo
          </button>
        </div>
        <small>Choose an ID, then click Assign. Dashed IDs have no vertices across the preview parts.</small>
        <div className="rigGroups" aria-label="Transform groups">
          {groups.map(({ type, labels: members, used, missing }, i) => {
            const step = active.get(i)
            return (
              <section key={i} className={step ? 'current' : ''}>
                <div className="artRow">
                  <strong>
                    #{i} · {['Pivot', 'Translate', 'Rotate', 'Scale'][type]}
                  </strong>
                  <small className="right">
                    {step
                      ? set.frames[index].masks[i]
                        ? step.values.join(', ')
                        : 'Inferred pivot'
                      : used
                        ? ''
                        : 'Unused in set'}
                  </small>
                  {pivots.has(i) && (
                    <IconButton
                      title={'Mark pivot #' + i}
                      active={marker === i}
                      click={() => mark(marker === i ? undefined : i)}
                    >
                      <Crosshair />
                    </IconButton>
                  )}
                </div>
                {marker === i && pivot && (
                  <small>
                    X {pivot[0]} · Y {pivot[1]} · Z {pivot[2]}
                  </small>
                )}
                <div className="rigIds">
                  {Array.from(members, (id, k) => (
                    <button
                      key={k}
                      title={'Use label ' + id}
                      className={(missing.includes(id) ? 'absent ' : '') + (target === id ? 'active' : '')}
                      onClick={() => chooseLabel(id)}
                    >
                      <span className="rigDot" style={{ background: labelColor(id) }} />
                      {id}
                    </button>
                  ))}
                  {!members.length && <small>{type === 0 ? 'Origin plus offset' : 'No labels'}</small>}
                </div>
                {!!missing.length && (
                  <small>
                    {missing.length === members.length
                      ? type === 0
                        ? 'No vertices · origin plus offset'
                        : 'No vertices to transform'
                      : 'Missing ' + missing.join(', ')}
                  </small>
                )}
              </section>
            )
          })}
        </div>
        <small>
          {missing.length} missing {missing.length === 1 ? 'label' : 'labels'} · {unused}{' '}
          {unused === 1 ? 'group' : 'groups'} unused by frames
        </small>
        {!!merged && (
          <small>Shared or unused vertices · {merged}. The first part at a joint sets its label.</small>
        )}
        {!!outside.length && <small>Stationary outside this set · {outside.join(', ')}</small>}
        <SymbolInput value={symbol} change={rename} />
        <small>
          {unassigned
            ? 'Assign every vertex before export. Zero is a real label.'
            : !compatible
              ? 'Assign at least one label from this skeleton.'
              : 'Creates a separate model. Preview parts stay unchanged.'}
        </small>
        <ReviewButton
          draft={
            !unassigned && compatible
              ? { kind: 'rig', symbol, from, set: choice.symbol, parts: names, labels }
              : undefined
          }
        />
      </div>
    </>
  )
}
