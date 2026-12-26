import { useContext, useMemo, useState, type InputHTMLAttributes } from 'react'
import { Plus, X } from 'lucide-react'
import type { Definition } from '../formats/definitions.ts'
import type { Field } from '../formats/records.ts'
import { actionLinks, npcFields, npcNumberError, removeNpcFields, stats } from '../formats/npc.ts'
import { hsl, hsl15 } from '../renderer/assets.ts'
import { AssetContext, IconButton, Section } from '../ui/widgets.tsx'
import { AnimationPreview } from './animation.tsx'

const identity = ['name', 'desc', 'category', 'vislevel', 'size']
const actions = ['op1', 'op2', 'op3', 'op4', 'op5']
const fixed = [...identity, ...actions, 'readyanim', 'walkanim', ...stats, 'respawnrate']
const labels: Record<string, string> = {
  name: 'Name',
  desc: 'Description',
  category: 'Category',
  vislevel: 'Visible level',
  size: 'Size',
  readyanim: 'Idle',
  respawnrate: 'Respawn ticks',
}

// Source rows separate surrounding whitespace from the value. Hold in-progress
// spaces here until the next word makes them part of the value.
function NpcInput({
  value,
  update,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  value: string
  update: (value: string) => void
}) {
  const [typing, type] = useState<string>()
  return (
    <input
      {...props}
      value={typing ?? value}
      onBlur={() => type(undefined)}
      onChange={(e) => {
        const next = e.target.value
        type(next)
        if (next.trim() !== value) update(next.trim())
      }}
    />
  )
}

type Props = {
  original: Definition
  symbol: string
  text: string
  line: number
  fields: Field[]
  change: (text: string) => void
}

export function NpcEditor({ original, symbol, text, line, fields, change }: Props) {
  const assets = useContext(AssetContext)
  const { catalog, npcHandlers = [] } = assets.project
  const [compare, showOriginal] = useState(false)
  const [query, search] = useState('')
  const sequences = useMemo(() => new Map(catalog.seq?.map((d) => [d.symbol, d])), [catalog])
  const models = useMemo(() => [...assets.names].sort(), [assets])
  const suggestions = useMemo(() => {
    const filter = query.toLowerCase()
    return models.filter((name) => name.toLowerCase().includes(filter)).slice(0, 100)
  }, [models, query])
  const sequenceOptions = useMemo(
    () => [...sequences.keys()].map((s) => <option value={s} key={s} />),
    [sequences],
  )
  const draft = useMemo(() => {
    const values = Object.fromEntries(fields.map((f) => [f.name, f.value]))
    return { ...original, symbol, name: values.name ?? '', fields: values }
  }, [fields, symbol, original])
  function edit(next: string) {
    showOriginal(false)
    change(next)
  }
  function remove(rows: Field[]) {
    return (
      <IconButton
        title={'Remove ' + rows.map((f) => f.name).join(' and ')}
        click={() => edit(removeNpcFields(text, rows))}
      >
        <X />
      </IconButton>
    )
  }
  function reference(key: string, value: string) {
    if (!value) return
    if (/^(model|head)\d+$/.test(key) && !assets.names.has(value)) return 'Missing model · ' + value
    if (key === 'readyanim' || key === 'walkanim') {
      const seq = sequences.get(value)
      if (!seq || seq.id < 0) return 'Missing sequence · ' + value
      if (!assets.sequence(seq).length) return 'No playable frames · ' + value
    }
  }
  function input(
    key: string,
    value: string,
    update: (s: string) => void,
    label: string,
    placeholder?: string,
  ) {
    const model = /^(model|head)\d+$/.test(key)
    const seq = key === 'readyanim' || key === 'walkanim'
    const warning =
      reference(key, value) ||
      (value && npcNumberError(key, value)) ||
      (!value && (model || seq) && !placeholder && 'Choose a symbol or remove the row.')
    return (
      <div className="npcValue">
        <label>
          <span>{label}</span>
          <NpcInput
            aria-label={label}
            title={key}
            spellCheck={false}
            value={value}
            placeholder={placeholder}
            list={model ? 'npc-models' : seq ? 'npc-sequences' : undefined}
            onFocus={() => {
              if (model) search(value)
            }}
            update={(next) => {
              if (model) search(next)
              update(next)
            }}
          />
        </label>
        {warning && <small className="npcWarning">{warning}</small>}
      </div>
    )
  }
  function row(key: string, field?: Field, removable = true, index = 0) {
    const value = field?.value ?? ''
    const set = (v: string) => edit(npcFields(text, line, key, v, field))
    const fallback =
      stats.includes(key) || key === 'size' ? 'Default 1' : key === 'respawnrate' ? 'Default 100' : 'Not set'
    const links =
      actions.includes(key) && value ? actionLinks(npcHandlers, key, symbol, draft.fields.category) : []
    const walk = key === 'walkanim' ? value.split(',') : []
    return (
      <div className="npcRow" key={key + index}>
        <div>
          {key === 'walkanim' ? (
            <>
              {walk.map((part, i) => (
                <div key={i}>
                  {input(
                    key,
                    part,
                    (v) => {
                      walk[i] = v
                      set(walk.join(','))
                    },
                    walk.length === 1 ? 'Walk' : 'Walk ' + (i + 1),
                    field ? undefined : fallback,
                  )}
                </div>
              ))}
              {walk.length !== 1 && walk.length !== 4 && (
                <small className="npcWarning">Use one or four sequence symbols.</small>
              )}
              {value && (
                <button
                  className="small"
                  onClick={() => set(walk.length === 1 ? Array(4).fill(value).join(',') : walk[0])}
                >
                  {walk.length === 1 ? 'Use four directions' : 'Use first sequence only'}
                </button>
              )}
            </>
          ) : (
            input(
              key,
              value,
              set,
              Object.hasOwn(labels, key) ? labels[key] : key,
              field ? undefined : fallback,
            )
          )}
          {actions.includes(key) &&
            value &&
            (links.length ? (
              links.map((h) => (
                <small key={h.file + ':' + h.line} className="npcLink">
                  {h.scope} · [{h.trigger},{h.target}]<br />
                  {h.file} · {h.line}
                </small>
              ))
            ) : (
              <small className="npcWarning">No matching script</small>
            ))}
          {key === 'respawnrate' && !npcNumberError(key, value || '100') && (
            <small>{(Number(value || '100') * 6) / 10} seconds</small>
          )}
        </div>
        {field && removable && remove([field])}
      </div>
    )
  }
  function controls(key: string, removable = true) {
    const matches = fields.filter((f) => f.name === key)
    return (
      <div key={key}>{(matches.length ? matches : [undefined]).map((f, i) => row(key, f, removable, i))}</div>
    )
  }
  function slots(pattern: RegExp) {
    const numbers = new Set<number>()
    for (const f of fields) {
      const m = pattern.exec(f.name)
      if (m) numbers.add(Number(m[1]))
    }
    return [...numbers].sort((a, b) => a - b)
  }
  function parts(prefix: string) {
    const numbers = slots(prefix === 'model' ? /^model([1-9]\d*)$/ : /^head([1-9]\d*)$/)
    const next = (numbers.at(-1) ?? 0) + 1
    return (
      <>
        {numbers.map((n) => controls(prefix + n, n === next - 1))}
        {next <= 255 && (
          <button onClick={() => edit(npcFields(text, line, prefix + next, ''))}>
            <Plus />
            Add {prefix}
          </button>
        )}
      </>
    )
  }
  const pairs = slots(/^recol([1-9]\d*)[sd]$/)
  const next = (pairs.at(-1) ?? 0) + 1
  const other = fields.filter(
    (f) => !fixed.includes(f.name) && !/^(?:(?:model|head)[1-9]\d*|recol[1-9]\d*[sd])$/.test(f.name),
  )
  const shown = compare ? original : draft
  return (
    <div className="npcEditor">
      <div className="npcForm">
        <Section name="Identity">{identity.map((k) => controls(k))}</Section>
        <Section name="Body models">{parts('model')}</Section>
        <Section name="Chat heads" initial={false}>
          <p>Dialogue heads are separate from the body preview.</p>
          {parts('head')}
        </Section>
        <Section name="Recolors">
          <p>Source color (s) → replacement (d)</p>
          {pairs.map((n) => {
            const key = 'recol' + n
            const keys = [key + 's', key + 'd']
            const values = keys.map((k) => Number(draft.fields[k]))
            const rgb = values.some((v) => v >= 100)
            return (
              <div className="npcPair" key={key}>
                {keys.map((k, i) => (
                  <div key={k}>
                    <i
                      style={{
                        background: Number.isInteger(values[i])
                          ? '#' + hsl(rgb ? hsl15(values[i]) : values[i]).getHexString()
                          : undefined,
                      }}
                    />
                    {controls(k, false)}
                  </div>
                ))}
                {n === next - 1 && remove(fields.filter((f) => keys.includes(f.name)))}
              </div>
            )
          })}
          {next <= 9 && (
            <button
              onClick={() => {
                const updated = npcFields(text, line, 'recol' + next + 's', '0')
                edit(npcFields(updated, line, 'recol' + next + 'd', '0'))
              }}
            >
              <Plus />
              Add recolor
            </button>
          )}
        </Section>
        <Section name="Actions">
          <p>
            Labels change the menu. RuneScript handles behavior by slot, NPC, category or global fallback.
            Copying an NPC does not copy its scripts.
          </p>
          {actions.map((k) => controls(k))}
        </Section>
        <Section name="Animations">
          {controls('readyanim')}
          {controls('walkanim')}
        </Section>
        <Section name="Base stats">{stats.map((k) => controls(k))}</Section>
        <Section name="Respawn">{controls('respawnrate')}</Section>
        {!!other.length && (
          <Section name="Additional fields" initial={false}>
            {other.map((f) => row(f.name, f, true, f.line))}
          </Section>
        )}
        <datalist id="npc-models">
          {suggestions.map((s) => (
            <option value={s} key={s} />
          ))}
        </datalist>
        <datalist id="npc-sequences">{sequenceOptions}</datalist>
      </div>
      <div className="npcPreview">
        <div>
          <button
            aria-pressed={!compare}
            className={!compare ? 'active' : ''}
            onClick={() => showOriginal(false)}
          >
            Draft
          </button>
          <button
            aria-pressed={compare}
            className={compare ? 'active' : ''}
            onClick={() => showOriginal(true)}
          >
            Original
          </button>
        </div>
        <strong>{shown.name || shown.symbol}</strong>
        <code>[{shown.symbol}]</code>
        <AnimationPreview def={shown} transient />
        <small>Drag to orbit</small>
      </div>
    </div>
  )
}
