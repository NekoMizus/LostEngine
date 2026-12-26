import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  baseDefaults,
  combatLinks,
  combatRows,
  editCombat,
  groups,
  parameterType,
  roles,
  sequences,
} from '../formats/combat.ts'
import type { Definition } from '../formats/definitions.ts'
import { itemChanges, resolved, type ItemIssue } from '../formats/item.ts'
import { npcHandlers, type NpcHandler } from '../formats/npc.ts'
import { removeFields, type Field } from '../formats/records.ts'
import { AssetContext, IconButton, Section } from '../ui/widgets.tsx'
import { AnimationPreview } from './animation.tsx'
import { FieldInput } from './field.tsx'

function HandlerSource({ handler, close }: { handler: NpcHandler; close: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [source, load] = useState('')
  useEffect(() => {
    let live = true
    window.studio
      .source(handler.file)
      .then((text) => {
        if (!live) return
        const match = npcHandlers(text, handler.file).some(
          (h) => h.line === handler.line && h.target === handler.target && h.trigger === handler.trigger,
        )
        load(
          match
            ? text.replaceAll('\r\n', '\n')
            : 'Handler changed on disk. Reload the project to refresh links.',
        )
      })
      .catch((e) => {
        if (live) load(String(e))
      })
    return () => {
      live = false
    }
  }, [handler])
  useEffect(() => {
    const el = ref.current
    if (!el || !source) return
    const lines = source.split('\n')
    const line = lines.length >= handler.line ? handler.line - 1 : 0
    const start = lines.slice(0, line).reduce((n, s) => n + s.length + 1, 0)
    el.focus()
    el.setSelectionRange(start, start + lines[line].length)
    el.scrollTop = Math.max(0, line - 2) * 20
  }, [source, handler])
  return (
    <div className="combatSource">
      <button onClick={close}>Back to combat</button>
      <code>
        {handler.file} · {handler.line}
      </code>
      <textarea
        className="code"
        ref={ref}
        aria-label="Handler source"
        readOnly
        wrap="off"
        value={source || 'Loading…'}
      />
    </div>
  )
}

const labels: Record<string, string> = {
  damagetype: 'Damage style',
  attackrate: 'Attack ticks',
  attackrange: 'Attack range',
  respawnrate: 'Respawn ticks',
  attackbonus: 'Melee attack',
  strengthbonus: 'Strength bonus',
  rangeattack: 'Ranged attack',
  rangebonus: 'Ranged strength',
  magicattack: 'Magic attack',
  stabdefence: 'Stab defense',
  slashdefence: 'Slash defense',
  crushdefence: 'Crush defense',
  magicdefence: 'Magic defense',
  rangedefence: 'Ranged defense',
  attack_anim: 'Attack',
  defend_anim: 'Defend',
  rangeattack_anim: 'Ranged attack',
  magicattack_anim: 'Magic attack',
  death_anim: 'Death',
  spawn_anim: 'Spawn',
  rangeattack_sound: 'Ranged attack',
  retreat: 'Retreat HP',
  poison_severity: 'Poison severity',
  combat_xp_multiplier: 'XP multiplier',
}
const styles = ['stab', 'slash', 'crush', 'ranged', 'magic'].map((name) => '^' + name + '_style')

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

export function CombatEditor({ original, symbol, text, line, fields, baseline, issues, change }: Props) {
  const assets = useContext(AssetContext)
  const { catalog, npcHandlers: handlers = [] } = assets.project
  const index = assets.project.itemIndex!
  const [compare, showOriginal] = useState(false)
  const [focused, focus] = useState('attack_anim')
  const [handler, inspect] = useState<NpcHandler>()
  const defaults = useMemo(() => new Map(catalog.param?.map((d) => [d.symbol, d.fields.default])), [catalog])
  const seqs = useMemo(() => new Map(catalog.seq?.map((d) => [d.symbol, d])), [catalog])
  const options = useMemo(
    () =>
      ['seq', 'synth'].map((type) => (
        <datalist key={type} id={'combat-' + type}>
          {[...(index.symbols.get(type) ?? [])].sort().map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )),
    [index],
  )
  const rows = combatRows(fields),
    before = combatRows(baseline)
  const changes = itemChanges([...before.values()].flat(), [...rows.values()].flat())
  const values = Object.fromEntries(fields.map((f) => [f.name, resolved(f.value, index)]))
  const links = useMemo(
    () => combatLinks(handlers, symbol, values.category, values.op2),
    [handlers, symbol, values.category, values.op2],
  )
  const attacks = links.filter((h) => h.trigger === 'ai_opplayer2' || h.trigger === 'ai_applayer2')
  const shown = compare ? original : { ...original, symbol, name: values.name, fields: values }
  function fallback(key: string) {
    if (baseDefaults.has(key)) return baseDefaults.get(key)
    if (index.params.get(key) === parameterType(key)) return defaults.get(key)
  }
  function playable(value: string) {
    const seq = seqs.get(value)
    return seq && assets.sequence(seq).length
  }
  const animations = [focused, ...sequences.filter((key) => key !== focused)].flatMap((key) => {
    const raw = (compare ? before : rows).get(key)?.at(-1)?.value ?? fallback(key)
    return raw ? [resolved(raw, index)] : []
  })
  function edit(next: string) {
    showOriginal(false)
    change(next)
  }
  function controls(key: string) {
    const matches = rows.get(key) ?? []
    const supported = baseDefaults.has(key) || index.params.get(key) === parameterType(key)
    if (!supported && !matches.length) return null
    const type = parameterType(key)
    const missing = fallback(key)
    return (matches.length ? matches : [undefined]).map((field, i) => {
      const id = key + (i ? ' #' + (i + 1) : '')
      const label = labels[key] ?? key.replaceAll('_', ' ')
      const raw = field?.value ?? missing ?? ''
      const value = resolved(raw, index)
      const issue = issues.find((e) => e.field.line === field?.line)
      const style = key === 'damagetype' && styles.find((s) => index.constants.get(s.slice(1)) === value)
      const warning =
        issue?.message ??
        (value.includes('^')
          ? 'Unresolved constant · ' + value
          : value && value !== 'null' && type === 'seq' && !playable(value)
            ? 'No playable frames · ' + value
            : value && value !== 'null' && type === 'synth' && !index.symbols.get(type)?.has(value)
              ? 'Unknown synth · ' + value
              : undefined)
      return (
        <div className="npcRow" key={id}>
          <div className="npcValue">
            <label>
              <span title={key}>
                {label}
                {i ? ' #' + (i + 1) : ''}
              </span>
              <FieldInput
                aria-label={id}
                title={key}
                spellCheck={false}
                disabled={!supported}
                value={field?.value ?? ''}
                placeholder={
                  field
                    ? 'Enter a value'
                    : missing !== undefined
                      ? 'Default ' + missing
                      : 'No declared default'
                }
                list={key === 'damagetype' ? 'combat-styles' : type === 'int' ? undefined : 'combat-' + type}
                onFocus={() => {
                  if (type === 'seq') {
                    focus(key)
                    showOriginal(false)
                  }
                }}
                update={(v) => edit(editCombat(text, line, key, v, field))}
              />
            </label>
            {matches.length > 1 && (
              <small>{i === matches.length - 1 ? 'Effective value' : 'Overridden by a later row'}</small>
            )}
            {raw !== value && <small>Resolves to {value}</small>}
            {style && raw !== style && <small>{style}</small>}
            {(key === 'respawnrate' || key === 'attackrate') &&
              value &&
              !warning &&
              Number.isFinite(Number(value)) && <small>{(Number(value) * 6) / 10} seconds</small>}
            {warning && (
              <small className="npcWarning">
                {issue?.inherited && 'Existing · '}
                {warning}
              </small>
            )}
          </div>
          {field && (
            <IconButton title={'Remove ' + id} click={() => edit(removeFields(text, [field]))}>
              <X />
            </IconButton>
          )}
        </div>
      )
    })
  }
  return (
    <div className="npcEditor combatEditor">
      {handler && <HandlerSource handler={handler} close={() => inspect(undefined)} />}
      <div className="npcForm" hidden={!!handler}>
        <Section name="Combat scripts">
          <p>
            {values.op2
              ? 'Player action 2 · ' + values.op2
              : 'No op2 action. Global scripts alone do not make this NPC attackable.'}
          </p>
          <p>
            {!attacks.length
              ? 'No matching combat attack handler.'
              : attacks.some((h) => h.scope !== 'Global')
                ? 'Custom attack script. Check which settings it uses.'
                : 'Global attack script.'}{' '}
            RuneScript controls behavior and can override animations and timing.
          </p>
          <details>
            <summary>RuneScript handlers ({links.length})</summary>
            {links.map((h) => (
              <button key={h.file + ':' + h.line} className="combatLink" onClick={() => inspect(h)}>
                <span>
                  {roles.get(h.trigger) ?? 'Queue'} · {h.scope} · [{h.trigger},{h.target}]
                </span>
                <small>
                  {h.file} · {h.line}
                </small>
              </button>
            ))}
          </details>
        </Section>
        {groups.map((g) => (
          <Section key={g.title} name={g.title}>
            {g.title === 'Animations' && (
              <p>
                Focus a sequence to preview its effective value. Ranged scripts can use attack_anim. Magic can
                use the spell animation.
              </p>
            )}
            {g.title === 'Offense' && (
              <p>Damage style affects defense rolls. Changing it does not switch the attack script.</p>
            )}
            {g.title === 'Timing and behavior' && (
              <p>
                The standard spawn script calculates combat XP from stats and bonuses unless overridden. 1000
                means 1×.
              </p>
            )}
            {g.keys.map(controls)}
          </Section>
        ))}
        {options}
        <datalist id="combat-styles">
          {styles
            .filter((s) => index.constants.has(s.slice(1)))
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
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
        <AnimationPreview key={focused + compare} def={shown} sequences={animations} transient />
        {!animations.some(playable) && <small>No playable combat sequences</small>}
        <div className="itemChanges">
          <b>{changes.length ? 'Original → Draft' : 'No combat changes'}</b>
          {changes.map((c) => (
            <div key={c.key}>
              {c.key} {c.before ?? 'unset'} → {c.after ?? 'unset'}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
