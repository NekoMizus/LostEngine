import { useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { designName, maxSkillXp, skillError, skillProgress, type Skill } from '../core/gameplay.ts'
import { IconButton } from '../ui/widgets.tsx'
import { NumberInput } from './gameplay-controls.tsx'

export function SkillFields({ g, update }: { g: Skill; update: (next: Skill) => void }) {
  const edit = (patch: Partial<Skill>) => update({ ...g, ...patch })
  const levels = g.thresholds
  const cap = levels.at(-1)!
  return (
    <>
      <section>
        <strong>Landmark actions</strong>
        <div className="designPair">
          <label>
            Training action
            <input value={g.training} maxLength={16} onChange={(e) => edit({ training: e.target.value })} />
          </label>
          <NumberInput
            label="Training XP"
            value={g.xp}
            min={1}
            max={maxSkillXp}
            change={(xp) => edit({ xp })}
          />
          <label>
            Second action
            <input value={g.advanced} maxLength={16} onChange={(e) => edit({ advanced: e.target.value })} />
          </label>
          <NumberInput
            label="Second action XP"
            value={g.advancedXp}
            min={1}
            max={maxSkillXp}
            change={(advancedXp) => edit({ advancedXp })}
          />
          <NumberInput
            label="Ticks per action"
            value={g.ticks}
            min={1}
            max={100}
            change={(ticks) => edit({ ticks })}
          />
          <label>
            Unlock level
            <select
              aria-label="Unlock level"
              value={g.unlock}
              onChange={(e) => edit({ unlock: +e.target.value })}
            >
              {levels.slice(1).map((_, i) => (
                <option key={i}>{i + 2}</option>
              ))}
            </select>
          </label>
        </div>
        <small>
          The second action also reveals the landmark’s coordinates. Moving cancels either action.
        </small>
      </section>
      <section>
        <div className="designRow">
          <strong>XP thresholds</strong>
          <span className="right" />
          <IconButton
            title="Remove last level"
            disabled={levels.length <= 2}
            click={() =>
              edit({ thresholds: levels.slice(0, -1), unlock: Math.min(g.unlock, levels.length - 1) })
            }
          >
            <Minus />
          </IconButton>
          <IconButton
            title="Add level"
            disabled={
              levels.length >= 99 ||
              !Number.isInteger(cap) ||
              !Number.isInteger(levels.at(-2)) ||
              cap >= maxSkillXp
            }
            click={() =>
              edit({ thresholds: [...levels, Math.min(maxSkillXp, cap + Math.max(1, cap - levels.at(-2)!))] })
            }
          >
            <Plus />
          </IconButton>
        </div>
        <small>Level 1 starts at 0 XP. Enter increasing totals. The last level caps XP.</small>
        <div className="designPair">
          {levels.slice(1).map((value, i) => (
            <NumberInput
              key={i}
              label={'Level ' + (i + 2) + ' XP'}
              value={value}
              min={Number.isInteger(levels[i]) ? levels[i] + 1 : 1}
              max={maxSkillXp}
              change={(n) => edit({ thresholds: levels.map((v, j) => (j === i + 1 ? n : v)) })}
            />
          ))}
        </div>
      </section>
    </>
  )
}

export function SkillPreview({ g }: { g: Skill }) {
  const [total, set] = useState(0)
  if (skillError(g) || designName(g.name)) return null
  const { level, next, xp, cap, unlocked } = skillProgress(g, total)
  const start = g.thresholds[level - 1]
  return (
    <section className="skillPreview">
      <div className="designRow" aria-live="polite">
        <strong>Preview · Level {level}</strong>
        <span>·</span>
        <span>
          {xp} / {cap} XP
        </span>
        <span className="right">
          {next ? next - xp + ' XP to level ' + (level + 1) : 'Maximum level reached'}
        </span>
      </div>
      <progress aria-label="Level progress" value={next ? xp - start : 1} max={next ? next - start : 1} />
      <div className="designRow">
        <button disabled={xp === cap} onClick={() => set(xp + g.xp)}>
          {g.training} +{Math.min(g.xp, cap - xp)}
        </button>
        <button disabled={!unlocked || xp === cap} onClick={() => set(xp + g.advancedXp)}>
          {g.advanced} +{Math.min(g.advancedXp, cap - xp)}
        </button>
        <small>{unlocked ? 'Unlocked' : 'Unlocks at level ' + g.unlock}</small>
        <select
          aria-label="Preview level"
          className="right"
          value={level}
          onChange={(e) => set(g.thresholds[+e.target.value - 1])}
        >
          {g.thresholds.map((_, i) => (
            <option key={i} value={i + 1}>
              Level {i + 1}
            </option>
          ))}
        </select>
        <button onClick={() => set(0)}>
          <RotateCcw /> Reset preview
        </button>
      </div>
    </section>
  )
}
