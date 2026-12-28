import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Code, Plus, Trash2 } from 'lucide-react'
import type { HudSource } from '../core/hud.ts'
import { source } from '../core/store.ts'
import {
  defaultMaximum,
  hasPrayers,
  hudProc,
  hudStats,
  maxActions,
  type HudOrb,
  type HudAction,
  type HudMetric,
} from '../formats/hud.ts'
import { framePixels } from '../formats/pixels.ts'
import { IconButton } from '../ui/widgets.tsx'
import { type Sheets, paintFrame, HudNumber } from './hud-controls.tsx'

type Fields = { orb: HudOrb; info: HudSource; change: (patch: Partial<HudOrb>, starter?: string) => void }
const title = (s: string) => s[0].toUpperCase() + s.slice(1)
function Metric({
  info,
  label,
  value,
  maximum,
  change,
}: {
  info: HudSource
  label: string
  value: HudMetric | null | number
  maximum?: boolean
  change: (v: HudMetric | number | null) => void
}) {
  const [kind, name] =
    typeof value === 'string' ? value.split(':') : [typeof value === 'number' ? 'fixed' : 'none']
  const options =
    kind === 'varp'
      ? info.varps
      : kind === 'varbit'
        ? info.varbits
        : kind === 'stat' || kind === 'base'
          ? hudStats
          : undefined
  return (
    <div className="hudMetric">
      <label>
        {label}
        <select
          aria-label={label}
          value={kind}
          onChange={(e) => {
            const next = e.target.value
            if (next === 'none') return change(null)
            if (next === 'fixed') return change(100)
            if (next === 'run' || next === 'special') return change(next)
            const first =
              next === 'varp'
                ? info.varps[0]
                : next === 'varbit'
                  ? info.varbits[0]
                  : hudStats.includes(name)
                    ? name
                    : 'hitpoints'
            change((next + ':' + first) as HudMetric)
          }}
        >
          {maximum ? (
            <option value="fixed">Fixed number</option>
          ) : (
            <option value="none">None · static icon</option>
          )}
          <option value="stat">Current stat</option>
          <option value="base">Base stat</option>
          <option value="run">Run energy</option>
          <option value="special" disabled={!info.varps.includes('sa_energy')}>
            Special energy
          </option>
          <option value="varp" disabled={!info.varps.length}>
            Player variable
          </option>
          <option value="varbit" disabled={!info.varbits.length}>
            Varbit
          </option>
        </select>
      </label>
      {options && (
        <label>
          {kind === 'stat' || kind === 'base' ? 'Stat' : 'Symbol'}
          <select
            aria-label={label + ' symbol'}
            value={name}
            onChange={(e) => change((kind + ':' + e.target.value) as HudMetric)}
          >
            {!options.includes(name) && <option value={name}>Missing · {name}</option>}
            {options.map((s) => (
              <option key={s} value={s}>
                {options === hudStats ? title(s) : s}
              </option>
            ))}
          </select>
        </label>
      )}
      {typeof value === 'number' && (
        <HudNumber label="Maximum value" value={value} min={1} max={2147483647} change={change} />
      )}
    </div>
  )
}

function Display({ orb, info, change }: Fields) {
  return (
    <>
      <label>
        Hover tooltip
        <input
          placeholder={orb.name}
          maxLength={96}
          value={orb.tooltip}
          onChange={(e) => change({ tooltip: e.target.value })}
        />
      </label>
      <Metric
        label="Metric"
        value={orb.metric}
        info={info}
        change={(v) => {
          if (typeof v !== 'number')
            change({ metric: v, maximum: (v && info.maxima[v]) ?? defaultMaximum(v) })
        }}
      />
      {orb.metric ? (
        <>
          <Metric
            label="Maximum"
            value={orb.maximum}
            info={info}
            maximum
            change={(v) => {
              if (v !== null) change({ maximum: v })
            }}
          />
          <label className="hudCheck">
            <input
              type="checkbox"
              checked={orb.meter}
              onChange={(e) => change({ meter: e.target.checked })}
            />
            Fill meter from bottom
          </label>
          <div className="hudMetric">
            <label>
              Number
              <select
                aria-label="Number"
                value={orb.number}
                onChange={(e) => change({ number: e.target.value as HudOrb['number'] })}
              >
                <option value="value">Current value</option>
                <option value="percent">Percentage</option>
                <option value="hidden">Hidden</option>
              </select>
            </label>
            <HudNumber label="Warn at (%)" max={100} value={orb.low} change={(low) => change({ low })} />
          </div>
          <p>
            The number turns red at or below the threshold. Set it to 0 to disable. Run and special energy use
            a 0–100 scale.
          </p>
        </>
      ) : (
        <p>
          Static icons can still have actions. Pick an icon in Style or select a metric for a live display.
        </p>
      )}
    </>
  )
}
function Style({ orb, info, sheets, change }: Fields & { sheets: Sheets }) {
  const icon = orb.icon
  const sheet = icon && sheets.get(icon.symbol)
  const [page, paginate] = useState(Math.floor((icon?.frame ?? 0) / 42))
  useEffect(() => paginate(Math.floor((icon?.frame ?? 0) / 42)), [icon?.symbol, icon?.frame])
  const start = page * 42
  return (
    <>
      <div className="hudColors">
        {(['fill', 'border', 'background', 'active'] as const).map((key) => (
          <label key={key}>
            <input type="color" value={orb[key]} onChange={(e) => change({ [key]: e.target.value })} />
            {title(key)}
          </label>
        ))}
      </div>
      <div className="hudMetric">
        <label>
          Icon sheet
          <select
            aria-label="Icon sheet"
            value={icon?.symbol ?? ''}
            onChange={(e) => {
              paginate(0)
              change({ icon: e.target.value ? { symbol: e.target.value, frame: 0 } : null })
            }}
          >
            <option value="">No icon</option>
            {icon && !info.sprites.includes(icon.symbol) && (
              <option value={icon.symbol}>Missing · {icon.symbol}</option>
            )}
            {info.sprites.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        {icon && sheet && (
          <HudNumber
            label="Frame"
            value={icon.frame}
            max={sheet.layout.count - 1}
            change={(frame) => {
              change({ icon: { ...icon, frame } })
            }}
          />
        )}
      </div>
      {icon && sheet && (
        <>
          <div className="hudFrames">
            {Array.from({ length: Math.min(42, sheet.layout.count - start) }, (_, j) => {
              const i = start + j
              return (
                <button
                  key={i}
                  className={icon.frame === i ? 'active' : ''}
                  aria-label={'Frame ' + i}
                  title={icon.symbol + ' · ' + i}
                  onClick={() => change({ icon: { ...icon, frame: i } })}
                >
                  <canvas ref={(el) => paintFrame(el, framePixels(sheet.image, sheet.layout, i))} />
                </button>
              )
            })}
          </div>
          <div className="hudRow">
            <small>
              {sheet.layout.width} × {sheet.layout.height} px · {sheet.layout.count} frames
            </small>
            {sheet.layout.count > 42 && (
              <>
                <button className="right" disabled={!page} onClick={() => paginate(page - 1)}>
                  Previous
                </button>
                <button disabled={start + 42 >= sheet.layout.count} onClick={() => paginate(page + 1)}>
                  Next
                </button>
              </>
            )}
          </div>
        </>
      )}
    </>
  )
}

const actionNames = {
  run: 'Toggle run',
  prayers: 'Toggle quick prayers',
  special: 'Use special attack',
  script: 'RuneScript procedure',
}
function Actions({ orb, change, info, starters }: { starters: string[] } & Fields) {
  const [kind, choose] = useState<HudAction['kind']>(info.issues.run ? 'script' : 'run')
  const [choice, pick] = useState('')
  const [suffix, edit] = useState('')
  const actions = orb.actions
  const procedures = [...info.procedures.map((p) => p.name), ...starters]
  const proc = procedures.includes(choice) ? choice : ''
  const name = proc || 'hud_' + suffix
  const invalid = kind === 'script' && (!hudProc.test(name) || (!proc && procedures.includes(name)))
  function reorder(i: number, j: number) {
    const list = actions.slice()
    list.splice(j, 0, ...list.splice(i, 1))
    change({ actions: list })
  }
  function add() {
    const id = (crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647) + 1
    const action: HudAction =
      kind === 'script'
        ? { kind, id, procedure: name, label: name.slice(4).replaceAll('_', ' ') }
        : { id, kind, label: actionNames[kind] }
    change(
      { actions: [...actions, action], primary: actions.length ? orb.primary : id },
      kind === 'script' && !proc ? name : undefined,
    )
    edit('')
  }
  return (
    <>
      <label>
        Left-click action
        <select
          aria-label="Left-click action"
          value={orb.primary}
          onChange={(e) => change({ primary: +e.target.value })}
        >
          <option value={0}>None</option>
          {actions.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      </label>
      <label className="hudCheck">
        <input
          type="checkbox"
          disabled={!actions.length}
          checked={orb.selectable}
          onChange={(e) => change({ selectable: e.target.checked })}
        />
        Players can change left-click
      </label>
      <strong>Right-click menu</strong>
      {!actions.length && <p>Add an action to make the orb interactive.</p>}
      {actions.map((a, i) => {
        const script = a.kind === 'script' && info.procedures.find((p) => p.name === a.procedure)
        return (
          <div className="hudAction" key={a.id}>
            <div className="hudRow">
              <small className="ellipsis">{a.kind === 'script' ? a.procedure : actionNames[a.kind]}</small>
              <div className="hudRow right">
                {script && (
                  <IconButton title="Edit procedure" click={() => source(script.file, script.line)}>
                    <Code />
                  </IconButton>
                )}
                <IconButton
                  title={'Move action ' + (i + 1) + ' up'}
                  disabled={i === 0}
                  click={() => reorder(i, i - 1)}
                >
                  <ArrowUp />
                </IconButton>
                <IconButton
                  title={'Move action ' + (i + 1) + ' down'}
                  disabled={i === actions.length - 1}
                  click={() => reorder(i, i + 1)}
                >
                  <ArrowDown />
                </IconButton>
                <IconButton
                  title={'Remove action ' + (i + 1)}
                  click={() =>
                    change({
                      actions: actions.filter((x) => x !== a),
                      primary: orb.primary === a.id ? 0 : orb.primary,
                      selectable: actions.length > 1 && orb.selectable,
                    })
                  }
                >
                  <Trash2 />
                </IconButton>
              </div>
            </div>
            <input
              aria-label={'Action label ' + (i + 1)}
              maxLength={36}
              value={a.label}
              onChange={(e) =>
                change({ actions: actions.map((x) => (x === a ? { ...x, label: e.target.value } : x)) })
              }
            />
          </div>
        )
      })}
      {hasPrayers(orb) && (
        <p>
          Players right-click to set up quick prayers. Activating the set replaces all active prayers.
          Clicking again turns them off.
        </p>
      )}
      <label>
        New action
        <select aria-label="New action" value={kind} onChange={(e) => choose(e.target.value as typeof kind)}>
          {(Object.keys(actionNames) as HudAction['kind'][]).map((key) => {
            const issue = key === 'script' ? undefined : info.issues[key]
            return (
              <option key={key} value={key} disabled={!!issue} title={issue}>
                {actionNames[key]}
              </option>
            )
          })}
        </select>
      </label>
      {kind === 'script' && (
        <>
          <label>
            HUD procedure
            <select aria-label="HUD procedure" value={proc} onChange={(e) => pick(e.target.value)}>
              <option value="">Create starter procedure</option>
              {procedures.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          {!proc && (
            <>
              <label>
                Procedure name
                <div className="hudRow">
                  <code>hud_</code>
                  <input
                    value={suffix}
                    aria-label="Procedure name"
                    placeholder="greeting"
                    maxLength={36}
                    onChange={(e) => edit(e.target.value)}
                  />
                </div>
              </label>
              <p>
                Use a unique name starting with a lowercase letter. Save with the HUD, then edit the procedure
                in the source editor.
              </p>
            </>
          )}
        </>
      )}
      {actions.length >= maxActions && (
        <p>Remove an action to add another. Each orb supports {maxActions}.</p>
      )}
      <button disabled={invalid || actions.length >= maxActions} onClick={add}>
        <Plus />
        Add action
      </button>
    </>
  )
}

export function HudFields(props: Fields & { sheets: Sheets; starters: string[] }) {
  const { orb, change } = props
  const [tab, show] = useState('Display')
  return (
    <aside className="hudInspector">
      <label>
        Orb name
        <input value={orb.name} maxLength={32} onChange={(e) => change({ name: e.target.value })} />
      </label>
      <div className="hudRow hudTabs">
        {['Display', 'Style', 'Actions'].map((option) => (
          <button key={option} className={tab === option ? 'active' : ''} onClick={() => show(option)}>
            {option}
          </button>
        ))}
      </div>
      <section key={orb.id + tab}>
        {tab === 'Display' ? (
          <Display {...props} />
        ) : tab === 'Style' ? (
          <Style {...props} />
        ) : (
          <Actions {...props} />
        )}
      </section>
    </aside>
  )
}
