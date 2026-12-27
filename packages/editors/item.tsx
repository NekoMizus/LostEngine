import { useContext, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { Definition } from '../formats/definitions.ts'
import { setField, removeFields, type Field } from '../formats/records.ts'
import {
  bonuses,
  flags,
  framing,
  hasOffset,
  heads,
  itemChanges,
  models,
  positions,
  resolved,
  slots,
  splitPair,
  wear,
  type ItemIssue,
} from '../formats/item.ts'
import { AssetContext, IconButton, Preview, Section } from '../ui/widgets.tsx'
import { FieldInput } from './field.tsx'
import { IconComposer } from './icon.tsx'

const identity = ['name', 'desc', 'category', 'cost', 'weight', ...flags]
const inventory = ['iop1', 'iop2', 'iop3', 'iop4', 'iop5']
const ground = ['op1', 'op2', 'op3', 'op4', 'op5']
const fixed = [...identity, ...inventory, ...ground, ...framing, ...positions, ...models, 'param']
const labels: Record<string, string> = {
  name: 'Name',
  desc: 'Description',
  category: 'Category',
  cost: 'Cost',
  weight: 'Weight',
  stackable: 'Stackable',
  members: 'Members',
  tradeable: 'Tradeable',
  model: 'Inventory model',
}
const defaults: Record<string, string> = {
  cost: 'Default 1',
  weight: '0g',
  op3: 'Take',
  iop5: 'Drop',
  '2dzoom': '2000',
}
const recolor = /^recol[1-9][sd]$/

type Props = {
  original: Definition
  symbol: string
  text: string
  line: number
  fields: Field[]
  baseline: Field[]
  issues: ItemIssue[]
  change: (text: string) => void
}

export function ItemEditor({ original, symbol, text, line, fields, baseline, issues, change }: Props) {
  const assets = useContext(AssetContext)
  const index = assets.project.itemIndex!
  const [query, search] = useState('')
  const [choice, select] = useState('model')
  const [parameter, pick] = useState('')
  const appearance = useRef<HTMLDivElement>(null)
  const suggestions = useMemo(
    () =>
      [...assets.names]
        .filter((name) => name.toLowerCase().includes(query.toLowerCase()))
        .sort()
        .slice(0, 100),
    [assets, query],
  )
  const linked = fields.filter((f) => models.includes(f.name))
  const keyOf = (f: Field) =>
    f.name + (linked.some((row) => row !== f && row.name === f.name) ? ' #' + (f.line + 1) : '')
  const selected =
    linked.find((f) => keyOf(f) === choice) ?? linked.find((f) => f.name === 'model') ?? linked[0]
  const model = selected ? splitPair(resolved(selected.value, index))[0] : ''
  const changes = itemChanges(baseline, fields)
  const colors = fields.filter((f) => recolor.test(f.name))
  const pairs = [...new Set(colors.map((f) => Number(f.name[5])))].sort((a, b) => a - b)
  const next = Array.from({ length: 9 }, (_, i) => i + 1).find((n) => !pairs.includes(n))
  const preview = {
    ...original,
    symbol,
    fields: { model, ...Object.fromEntries(colors.map((f) => [f.name, resolved(f.value, index)])) },
  }
  const params = fields.filter((f) => f.name === 'param')
  const bonus = (f: Field) => bonuses.includes(splitPair(f.value)[0])
  const other = fields.filter((f) => !fixed.includes(f.name) && !recolor.test(f.name))
  function remove(rows: Field[], label: string) {
    return (
      <IconButton title={'Remove ' + label} click={() => change(removeFields(text, rows))}>
        <X />
      </IconButton>
    )
  }
  function warning(f?: Field) {
    const issue = issues.find((e) => e.field === f)
    if (issue)
      return (
        <small className="npcWarning">
          {issue.inherited && 'Existing · '}
          {issue.message}
        </small>
      )
  }
  function row(key: string, f?: Field, canRemove = true, id = f?.line) {
    const value = f?.value ?? ''
    const update = (s: string) => change(setField(text, line, key, s, f))
    const [first, second] = splitPair(value)
    const param = key === 'param',
      offset = hasOffset(key),
      isModel = models.includes(key)
    const occurrence =
      param && f ? params.filter((p) => p.line < f.line && splitPair(p.value)[0] === first).length + 1 : 1
    const label = param
      ? (first || 'Parameter value') + (occurrence > 1 ? ' #' + occurrence : '')
      : Object.hasOwn(labels, key)
        ? labels[key]
        : key
    const options = positions.includes(key)
      ? slots
      : flags.includes(key)
        ? ['yes', 'no', 'true', 'false', '1', '0']
        : undefined
    return (
      <div className="npcRow" key={id}>
        <div className="npcValue">
          <div className="itemControl">
            <span title={key}>{label}</span>
            {options ? (
              <select aria-label={label} value={value} onChange={(e) => update(e.target.value)}>
                <option value="" disabled>
                  {f
                    ? 'Choose value'
                    : flags.includes(key)
                      ? key === 'tradeable'
                        ? 'Default yes'
                        : 'Default no'
                      : 'Not set'}
                </option>
                {value && !options.includes(value) && <option>{value}</option>}
                {options.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            ) : (
              <FieldInput
                spellCheck={false}
                aria-label={label}
                title={key}
                list={isModel ? 'item-models' : undefined}
                value={param ? second : offset ? first : value}
                placeholder={param ? index.params.get(first) : f ? undefined : (defaults[key] ?? 'Not set')}
                onFocus={() => {
                  if (isModel) {
                    search(first)
                    select(f ? keyOf(f) : key)
                  }
                }}
                update={(s) => {
                  if (isModel) search(s)
                  update(param ? first + ',' + s : offset ? s + ',' + (f ? second : '0') : s)
                }}
              />
            )}
            {offset && (
              <FieldInput
                className="itemOffset"
                aria-label={key + ' offset'}
                title="Offset"
                placeholder="Offset"
                value={second}
                update={(s) => update(first + ',' + s)}
              />
            )}
          </div>
          {warning(f)}
        </div>
        {f && canRemove && remove([f], label)}
      </div>
    )
  }
  function controls(key: string, canRemove = true) {
    const rows = fields.filter((f) => f.name === key)
    return (
      <div key={key}>
        {(rows.length ? rows : [undefined]).map((f, i) => row(key, f, canRemove || rows.length > 1, i))}
      </div>
    )
  }
  const group = (keys: string[]) => keys.map((k) => controls(k))
  function addParameter() {
    if (!parameter) return
    change(setField(text, line, 'param', parameter + ','))
    pick('')
  }
  return (
    <div className="npcEditor itemEditor">
      <div className="npcForm">
        <Section name="Item details">{group(identity)}</Section>
        <Section name="Equipment slots">{group(positions)}</Section>
        <Section name="Combat bonuses">
          {params.filter(bonus).map((f) => row('param', f))}
          <div className="itemAdd">
            <select
              aria-label="New bonus"
              value=""
              onChange={(e) => {
                const name = e.target.value
                const initial =
                  assets.project.catalog.param.find((p) => p.symbol === name)?.fields.default ?? '0'
                change(setField(text, line, 'param', name + ',' + initial))
              }}
            >
              <option value="" disabled>
                Add a bonus…
              </option>
              {bonuses
                .filter((k) => index.params.has(k) && !params.some((f) => splitPair(f.value)[0] === k))
                .map((k) => (
                  <option key={k}>{k}</option>
                ))}
            </select>
          </div>
        </Section>
        <div ref={appearance}>
          <Section name="Inventory appearance">
            <p>
              Use angles 0–2047. Smaller zoom values bring the model closer. The Y offset also changes depth.
            </p>
            {controls('model')}
            {group(framing)}
          </Section>
        </div>
        <Section name="Worn models">
          <p>Primary models include a signed offset. Select a model to preview it separately.</p>
          {group(wear)}
        </Section>
        <Section name="Chat heads" initial={false}>
          {group(heads)}
        </Section>
        <Section name="Recolors">
          <p>Source color (s) → replacement (d)</p>
          {pairs.map((n) => {
            const key = 'recol' + n
            return (
              <div className="npcPair" key={key}>
                {['s', 'd'].map((s) => (
                  <div key={s}>{controls(key + s, false)}</div>
                ))}
                {n === pairs.at(-1) &&
                  remove(
                    colors.filter((f) => f.name.startsWith(key)),
                    key,
                  )}
              </div>
            )
          })}
          {next && (
            <button
              onClick={() => {
                const updated = setField(text, line, 'recol' + next + 's', '0')
                change(setField(updated, line, 'recol' + next + 'd', '0'))
              }}
            >
              <Plus />
              Add recolor
            </button>
          )}
        </Section>
        <Section name="Inventory actions">
          <p>
            Labels change the menu. RuneScript handles behavior. A copy keeps its category and gets a new
            symbol.
          </p>
          {group(inventory)}
        </Section>
        <Section name="Ground actions">{group(ground)}</Section>
        <Section name="Other parameters">
          {params.filter((f) => !bonus(f)).map((f) => row('param', f))}
          <div className="itemAdd">
            <input
              aria-label="New parameter"
              list="item-params"
              value={parameter}
              placeholder="Parameter symbol"
              onChange={(e) => pick(e.target.value)}
            />
            <button disabled={!index.params.has(parameter)} onClick={addParameter}>
              <Plus />
              Add parameter
            </button>
          </div>
          <datalist id="item-params">
            {[...index.params.keys()].sort().map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </Section>
        {!!other.length && (
          <Section name="Additional fields" initial={false}>
            {other.map((f) => row(f.name, f))}
          </Section>
        )}
        <datalist id="item-models">
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      <div className="npcPreview">
        <strong>{fields.find((f) => f.name === 'name')?.value || symbol}</strong>
        <code>[{symbol}]</code>
        <IconComposer
          {...{ text, line, fields, baseline, change }}
          focus={() => appearance.current?.scrollIntoView({ block: 'start' })}
        />
        {selected ? (
          <>
            <select
              aria-label="Preview model"
              value={keyOf(selected)}
              onChange={(e) => select(e.target.value)}
            >
              {linked.map((f) => (
                <option key={keyOf(f)} value={keyOf(f)}>
                  {keyOf(f)} · {splitPair(f.value)[0]}
                </option>
              ))}
            </select>
            <Preview def={preview} large transient />
            <small>
              {assets.names.has(model) ? 'Drag to orbit · isolated model' : 'Missing model · ' + model}
            </small>
          </>
        ) : (
          <p>No model linked</p>
        )}
        <div className="itemChanges">
          <b>Changes from [{original.symbol}]</b>
          {symbol !== original.symbol && <div>New symbol → {symbol}</div>}
          {!changes.length && <div>No field changes</div>}
          {changes.map((c) => (
            <div key={c.key}>
              <code>{c.key}</code> {c.before ?? '—'} → {c.after ?? '—'}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
