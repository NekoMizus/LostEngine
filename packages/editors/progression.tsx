import { FileCode2, RotateCcw } from 'lucide-react'
import {
  estimate,
  training,
  type TreeMethod,
  type TreeEdits,
  type treeDraft,
} from '../formats/progression.ts'

function xp(units: number) {
  return (units / 10).toLocaleString('en-US') + ' XP'
}
function duration(seconds?: number) {
  if (seconds === undefined) return '—'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return (
    [
      hours && hours.toLocaleString('en-US') + 'h',
      minutes && minutes + 'm',
      seconds % 60 && (seconds % 60) + 's',
    ]
      .filter(Boolean)
      .join(' ') || '0s'
  )
}

type Inputs = { start: string; target: string; rate: string }
export function ProgressionEditor({
  methods,
  selected,
  draft,
  inputs,
  calculate,
  edit,
  select,
}: {
  methods: TreeMethod[]
  selected: TreeMethod
  draft: ReturnType<typeof treeDraft>
  inputs: Inputs
  calculate: (inputs: Inputs) => void
  edit: (edits: TreeEdits) => void
  select: (method: TreeMethod, source: boolean) => void
}) {
  const { goal, error } = training(inputs.start, inputs.target, inputs.rate)
  const { level, reward } = draft
  const { row, trees, jungle } = selected

  function result(required?: number, units?: number) {
    if (!goal) return '—'
    const { actions, locked } = estimate(goal, required, units)
    if (actions === 0) return '0 · Target reached'
    if (locked) return 'Locked'
    if (units === 0) return 'No XP'
    return actions === undefined ? 'Unknown' : actions.toLocaleString('en-US')
  }
  const reset = () => edit({})
  return (
    <div className="progression">
      <div className="trainingInputs">
        <label>
          Starting XP
          <input
            inputMode="decimal"
            value={inputs.start}
            onChange={(e) => calculate({ ...inputs, start: e.target.value })}
          />
        </label>
        <label>
          Target level
          <input
            inputMode="numeric"
            value={inputs.target}
            onChange={(e) => calculate({ ...inputs, target: e.target.value })}
          />
        </label>
        <label>
          Successful chops/hour
          <input
            inputMode="decimal"
            placeholder="Optional"
            value={inputs.rate}
            onChange={(e) => calculate({ ...inputs, rate: e.target.value })}
          />
        </label>
        <div>
          {goal && (
            <>
              <strong>
                Level {goal.level} · {xp(goal.remaining)} left
              </strong>
              <span>Target · {xp(goal.target)}</span>
            </>
          )}
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="treeSettings">
        <div>
          <strong>{row.symbol}</strong>
          <details>
            <summary>
              {trees.length} scenery {trees.length === 1 ? 'symbol' : 'symbols'}
            </summary>
            <code>{trees.join(', ')}</code>
          </details>
          {jungle && <small>Quest script ignores the level field.</small>}
          {((!jungle && !level.editable) || !reward.editable) && (
            <small>Only unique decimal literals are editable.</small>
          )}
        </div>
        <label>
          Required level
          <input
            aria-label="Required level"
            inputMode="numeric"
            disabled={!level.editable}
            value={level.value}
            onChange={(e) => edit({ levelrequired: e.target.value, productexp: reward.value })}
          />
          <small>{jungle ? 'Quest access' : 'Original · ' + (selected.level ?? 'unknown')}</small>
        </label>
        <label>
          Reward (tenths of XP)
          <input
            aria-label="Reward (tenths of XP)"
            inputMode="numeric"
            disabled={!reward.editable}
            value={reward.value}
            onChange={(e) => edit({ levelrequired: level.value, productexp: e.target.value })}
          />
          <small>
            Original · {selected.reward === undefined ? 'unknown' : xp(selected.reward)}
            {reward.number !== selected.reward && reward.number !== undefined && ' → ' + xp(reward.number)}
          </small>
        </label>
        <div>
          <span>Successful chops</span>
          <strong>
            {draft.changed && result(selected.level, selected.reward) + ' → '}
            {result(level.number, reward.number)}
          </strong>
          <button disabled={!draft.changed} onClick={reset}>
            <RotateCcw />
            Reset edits
          </button>
        </div>
      </div>
      <small>
        Woodcutting · 1× XP · Compare one tree at a time.{' '}
        {goal?.hourly
          ? 'Time assumes ' + goal.hourly + ' successful chops/hour.'
          : 'Enter a rate to estimate time.'}
      </small>
      <table>
        <thead>
          <tr>
            <th>Tree</th>
            <th>Unlock</th>
            <th>XP / chop</th>
            <th>Chops</th>
            <th>Time</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          {methods.map((m) => {
            const active = m === selected
            const disabled = !active && draft.changed
            const required = active ? level.number : m.level
            const units = active ? reward.number : m.reward
            const effort = goal && estimate(goal, required, units)
            const title = disabled
              ? 'Save or reset the selected tree first.'
              : m.row.file + ' · ' + m.row.line
            return (
              <tr key={m.row.file + ':' + m.row.line} aria-selected={active}>
                <td>
                  <button
                    disabled={disabled}
                    title={disabled ? title : m.trees.join(', ')}
                    onClick={(e) => {
                      select(m, false)
                      e.currentTarget.closest('.progression')?.scrollTo(0, 0)
                    }}
                  >
                    {m.row.symbol}
                  </button>
                </td>
                <td>
                  {m.jungle ? 'Quest' : required === undefined ? 'Unknown' : Math.max(1, required)}
                  {effort?.locked && effort.actions === 0 && ' · Locked'}
                </td>
                <td>{units === undefined ? 'Unknown' : units === 0 ? 'No XP' : xp(units)}</td>
                <td>{result(required, units)}</td>
                <td>{duration(effort?.seconds)}</td>
                <td>
                  <button
                    disabled={disabled || (active && !!draft.warning)}
                    title={title}
                    aria-label={'Source for ' + m.row.symbol}
                    onClick={() => select(m, true)}
                  >
                    <FileCode2 />
                    {m.row.line}
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <small>
        Requirement 0 is available at level 1. Assumes unboosted levels and access to the tree. Excludes
        special rewards such as Miscellania maple donations.
      </small>
    </div>
  )
}
