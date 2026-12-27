import { useMemo, useState } from 'react'
import { Crosshair, RotateCcw, Swords } from 'lucide-react'
import type { GameplayReview } from '../core/api.ts'
import {
  bossBase,
  bossConflict,
  bossError,
  bossLife,
  bossParam,
  lastRangedHp,
  melee,
  newBoss,
  shots,
  type Boss,
} from '../core/boss.ts'
import { gameSymbol, whole } from '../core/gameplay.ts'
import { get, set, task } from '../core/store.ts'
import type { Definition } from '../formats/definitions.ts'
import { AnimationPreview } from './animation.tsx'
import type { DesignProps } from './gameplay.tsx'
import { DesignActions, DesignReview, NumberInput } from './gameplay-controls.tsx'

function Life({ g, base, death }: { g: Boss; base?: Definition; death?: string }) {
  const [life, change] = useState(() => bossLife(g, g.hp))
  const { hp, ranged } = life
  const [speech, say] = useState(false)
  const sequence = !hp ? death : ranged ? g.shoot : g.strike
  const sequences = useMemo(() => (sequence ? [sequence] : []), [sequence])
  const edge = lastRangedHp(g)
  if (!whole(g.hp, 2, 5000) || !whole(g.threshold, 1, 99) || edge < 1)
    return <p>Set hitpoints and a threshold with at least one living HP in each phase.</p>
  function update(n: number) {
    const next = bossLife(g, n, ranged)
    say(!ranged && next.ranged)
    change(next)
  }
  const threshold = (g.hp * g.threshold) / 100
  return (
    <div className="bossLife">
      <div className="designRow">
        <strong aria-live="polite">
          {!hp ? 'Defeated' : ranged ? 'Phase 2 · Ranged' : 'Phase 1 · Melee'}
        </strong>
        <span className="right">
          {hp} / {g.hp} HP
        </span>
      </div>
      <small>
        {!hp
          ? 'Respawn in ' + g.respawn + ' ticks'
          : ranged
            ? shots[g.projectile] + ' · ' + g.range + ' tiles · every ' + g.rangedTicks + ' ticks'
            : melee[g.style] + ' · adjacent · every ' + g.meleeTicks + ' ticks'}
      </small>
      {base && <AnimationPreview def={base} sequences={sequences} transient />}
      <div className="bossSpeech">
        {speech
          ? g.message
          : !hp
            ? 'No further attacks this life.'
            : ranged
              ? 'Healing keeps this phase until respawn.'
              : 'Ranged starts below ' + threshold + ' HP.'}
      </div>
      <div className="bossHealth">
        <input
          aria-label="Preview hitpoints"
          type="range"
          min={0}
          max={g.hp}
          value={hp}
          disabled={!hp}
          onChange={(e) => update(+e.target.value)}
        />
        <i style={{ left: g.threshold + '%' }} />
      </div>
      <div className="designRow">
        <button disabled={!hp} onClick={() => update(edge + 1)}>
          {Number.isInteger(threshold) ? 'At ' : 'Above · '}
          {edge + 1} HP
        </button>
        <button disabled={!hp} onClick={() => update(edge)}>
          Below · {edge} HP
        </button>
        <button disabled={!hp || hp === g.hp} onClick={() => update(g.hp)}>
          Heal
        </button>
        <button disabled={!hp} onClick={() => update(0)}>
          Defeat
        </button>
        <button
          onClick={() => {
            change(bossLife(g, g.hp))
            say(false)
          }}
        >
          <RotateCcw /> Respawn
        </button>
      </div>
    </div>
  )
}

export function BossEditor({ project, diff }: DesignProps) {
  const [g, change] = useState(() => get().gameDrafts.boss ?? newBoss())
  const [review, show] = useState<GameplayReview>()
  const { catalog, npcHandlers } = project
  const bases = useMemo(
    () => catalog.npc?.filter(bossBase).sort((a, b) => a.symbol.localeCompare(b.symbol)) ?? [],
    [catalog],
  )
  const options = useMemo(
    () => (
      <>
        <datalist id="boss-npcs">
          {bases.map((d) => (
            <option key={d.symbol} value={d.symbol}>
              {d.name} · #{d.id}
            </option>
          ))}
        </datalist>
        <datalist id="boss-sequences">
          {catalog.seq?.map((d) => (
            <option key={d.symbol} value={d.symbol} />
          ))}
        </datalist>
      </>
    ),
    [bases, catalog],
  )
  const base = bases.find((d) => d.symbol === g.base)
  const death =
    bossParam(base, 'death_anim') ?? catalog.param?.find((p) => p.symbol === 'death_anim')?.fields.default
  const conflict = base && npcHandlers?.find((h) => bossConflict(base, h))
  const missing = [g.strike, g.shoot].find((s) => !catalog.seq?.some((d) => d.symbol === s))
  const error =
    bossError(g) ||
    (!base
      ? 'Choose an attackable NPC without a timer.'
      : conflict
        ? 'Conflicting handler · [' + conflict.trigger + ',' + conflict.target + ']'
        : missing
          ? 'Unknown sequence · ' + missing
          : '')
  function update(delta: Partial<Boss>) {
    const boss = { ...g, ...delta }
    change(boss)
    set({ gameDrafts: { ...get().gameDrafts, boss }, error: '' })
  }
  if (review)
    return (
      <DesignReview
        g={g}
        review={review}
        back={() => show(undefined)}
        diff={diff}
        help={
          'The original NPC and maps stay unchanged. After creation, place ' +
          gameSymbol(g) +
          ' from Assets → NPCs and compile the project.'
        }
      />
    )
  return (
    <>
      {options}
      <div className="bossDesign">
        <div className="designFields">
          <section>
            <strong>Dedicated variant</strong>
            <label>
              Boss name
              <input
                autoFocus
                maxLength={24}
                placeholder="Choose a unique name"
                value={g.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <small>{g.name ? gameSymbol(g) + '.rs2' : 'Revision 289 · New NPC and script'}</small>
            <label>
              Base NPC
              <input
                list="boss-npcs"
                value={g.base}
                onChange={(e) => {
                  const value = e.target.value
                  const d = bases.find((b) => b.symbol === value)
                  const strike = bossParam(d, 'attack_anim')
                  const style = bossParam(d, 'damagetype')?.match(/^\^(\w+)_style$/)?.[1]
                  update({
                    base: value,
                    ...(strike && { strike }),
                    ...(style && Object.hasOwn(melee, style) && { style: style as Boss['style'] }),
                  })
                }}
              />
            </label>
            {base && (
              <small>
                {base.name} · #{base.id} · {base.fields.category || 'No category'}
              </small>
            )}
            {conflict ? (
              <p className="gameWarnings">
                {conflict.trigger} already defined in {conflict.file} · line {conflict.line}
              </p>
            ) : (
              <p>The copy inherits appearance, melee stats and drops. Place it separately after creation.</p>
            )}
          </section>
          <section>
            <strong>Once per life</strong>
            <div className="designPair">
              <NumberInput label="Max HP" min={2} max={5000} value={g.hp} change={(hp) => update({ hp })} />
              <NumberInput
                label="Below (%)"
                min={1}
                max={99}
                value={g.threshold}
                change={(threshold) => update({ threshold })}
              />
            </div>
            <NumberInput
              label="Respawn ticks"
              min={1}
              max={12000}
              value={g.respawn}
              change={(respawn) => update({ respawn })}
            />
            <label>
              Transition message
              <input maxLength={80} value={g.message} onChange={(e) => update({ message: e.target.value })} />
            </label>
            <p>Try a hit below the threshold, then heal. Respawn resets the fight to melee.</p>
          </section>
        </div>
        <Life key={[g.base, g.hp, g.threshold].join('/')} g={g} base={base} death={death} />
        <div className="designFields">
          <section>
            <strong className="designRow">
              <Swords />
              Phase 1 · Melee
            </strong>
            <label>
              Melee style
              <select
                aria-label="Melee style"
                value={g.style}
                onChange={(e) => update({ style: e.target.value as Boss['style'] })}
              >
                {Object.entries(melee).map(([s, label]) => (
                  <option key={s} value={s}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Melee animation
              <input
                list="boss-sequences"
                value={g.strike}
                onChange={(e) => update({ strike: e.target.value })}
              />
            </label>
            <NumberInput
              label="Melee cooldown (ticks)"
              min={1}
              max={100}
              value={g.meleeTicks}
              change={(meleeTicks) => update({ meleeTicks })}
            />
          </section>
          <section>
            <strong className="designRow">
              <Crosshair />
              Phase 2 · Ranged
            </strong>
            <label>
              Projectile
              <select
                aria-label="Projectile"
                value={g.projectile}
                onChange={(e) =>
                  update({
                    projectile: e.target.value as Boss['projectile'],
                    shoot: e.target.value === 'crossbowbolt' ? 'human_crossbow' : 'human_bow',
                  })
                }
              >
                {Object.entries(shots).map(([s, label]) => (
                  <option key={s} value={s}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ranged animation
              <input
                list="boss-sequences"
                value={g.shoot}
                onChange={(e) => update({ shoot: e.target.value })}
              />
            </label>
            <NumberInput
              label="Ranged cooldown (ticks)"
              min={1}
              max={100}
              value={g.rangedTicks}
              change={(rangedTicks) => update({ rangedTicks })}
            />
            <div className="designPair">
              <NumberInput
                label="Ranged level"
                min={1}
                max={5000}
                value={g.ranged}
                change={(ranged) => update({ ranged })}
              />
              <NumberInput
                label="Range (tiles)"
                min={2}
                max={10}
                value={g.range}
                change={(range) => update({ range })}
              />
            </div>
            <p>
              The model keeps its equipment. The current cooldown carries over. Each tick lasts 0.6 seconds.
            </p>
          </section>
        </div>
      </div>
      <DesignActions
        error={error}
        review={() =>
          void task('Checking assets and combat handlers', async () =>
            show(await window.studio.previewGameplay(g)),
          )
        }
      />
    </>
  )
}
