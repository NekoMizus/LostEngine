import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { applySpawn, pendingName, previewSpawn, removeSpawn, set, useStudio } from '../core/store.ts'
import type { SpawnDraft, SpawnFields } from '../core/spawns.ts'
import { label } from '../formats/definitions.ts'
import { origin } from '../formats/map.ts'
import { SearchBar } from '../ui/widgets.tsx'

export function SpawnInspector({ draft }: { draft: SpawnDraft }) {
  const { row, fields } = draft
  const { project, related } = useStudio()
  const [query, search] = useState('')
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (root.current?.parentElement) root.current.parentElement.scrollTop = 0
  }, [row])
  const kind = row.type === 'NPC' ? 'npc' : 'obj'
  const choices = useMemo(() => {
    const options = new Map<number, string>()
    for (const d of project!.catalog[kind] ?? []) {
      if (d.kind === kind && d.id >= 0 && d.id <= 65535)
        options.set(d.id, d.id + ' · ' + label(d) + ' · ' + d.symbol)
    }
    if (kind === 'npc')
      for (const { allocate } of related)
        if (allocate)
          options.set(allocate.id, allocate.id + ' · ' + pendingName(allocate.id) + ' · ' + allocate.symbol)
    return options
  }, [project, related, kind])
  const matches = useMemo(() => {
    const q = query.toLowerCase().trim()
    if (q && choices.has(+q) && +q !== fields.id) return [[+q, choices.get(+q)!] as const]
    return [...choices].filter(([id, text]) => id !== fields.id && text.toLowerCase().includes(q))
  }, [choices, fields.id, query])
  const { error, changed } = previewSpawn(draft)
  const o = origin(draft.map)
  function update(values: Partial<SpawnFields>) {
    set({ spawnDraft: { ...draft, fields: { ...fields, ...values } } })
  }
  function number(field: 'x' | 'z' | 'count', name: string, min: number, max: number) {
    return (
      <label className="numeric">
        <b>{name}</b>
        <input
          aria-label={name}
          type="number"
          min={min}
          max={max}
          value={Number.isNaN(fields[field]) ? '' : fields[field]}
          onChange={(e) => update({ [field]: e.currentTarget.valueAsNumber })}
        />
      </label>
    )
  }
  return (
    <div className="spawnFields sectionBody" ref={root} role="group" aria-label="Spawn properties">
      <SearchBar
        hint={kind === 'npc' ? 'Find NPC by name, symbol or ID' : 'Find item by name, symbol or ID'}
        value={query}
        change={search}
      />
      <select
        aria-label="Spawn asset"
        title={choices.get(fields.id)}
        value={fields.id}
        onChange={(e) => {
          update({ id: +e.target.value })
          search('')
        }}
      >
        <option value={fields.id}>{choices.get(fields.id) ?? 'Unknown · ' + fields.id}</option>
        {matches.slice(0, 100).map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
        {matches.length > 100 && <option disabled>Search to narrow results</option>}
      </select>
      {query && !matches.length && <small>No other matching assets</small>}
      <div className="pair">
        {number('x', 'X', o.x, o.x + 63)}
        {number('z', 'Z', o.z, o.z + 63)}
      </div>
      <label className="field">
        Plane
        <select value={fields.level} onChange={(e) => update({ level: +e.target.value })}>
          {[0, 1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {n || '0 · Ground'}
            </option>
          ))}
        </select>
      </label>
      {kind === 'obj' && number('count', 'Quantity', row.count === 0 ? 0 : 1, 255)}
      {error && <small role="alert">{error}</small>}
      <div className="pair">
        <button className="primary" disabled={!changed || !!error} onClick={() => applySpawn(draft)}>
          Apply
        </button>
        <button onClick={() => set({ spawnDraft: undefined })}>Cancel</button>
      </div>
      <button className="removeSpawn" onClick={() => removeSpawn(draft)}>
        <Trash2 />
        Remove spawn
      </button>
    </div>
  )
}
