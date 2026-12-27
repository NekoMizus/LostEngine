import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Plus, X } from 'lucide-react'
import type { Project } from '../core/api.ts'
import { sourceDefinitions, type Definition } from '../formats/definitions.ts'
import {
  equip,
  expected,
  hitChance,
  melee,
  weaponStyles,
  type Duel,
  type Fighter,
  type Levels,
} from '../formats/melee.ts'
import { tickCap, trialCap, type TrialOptions, type TrialResult } from '../formats/trials.ts'
import { LinkedSource } from './linked-source.tsx'

export const loadout = {
  levels: { attack: 20, strength: 20, defence: 20, hitpoints: 20 },
  gear: [] as Definition[],
  mode: 0,
  seed: 289,
  trials: 1000,
  retaliate: true,
}
const percent = (n: number) => (n * 100).toFixed(1) + '%'
const seconds = (ticks: number) => (ticks * 0.6).toFixed(1) + ' s'

function Estimates({ variants, options }: { variants: Duel[]; options: TrialOptions }) {
  const [results, display] = useState<TrialResult[]>()
  const [pending, busy] = useState(false)
  const [error, fail] = useState('')
  const running = useRef<Worker | null>(null)
  function cancel() {
    running.current?.terminate()
    running.current = null
    busy(false)
  }
  useEffect(() => () => running.current?.terminate(), [])
  function start() {
    fail('')
    display(undefined)
    busy(true)
    try {
      const worker = new Worker(new URL('./trials.worker.ts', import.meta.url), { type: 'module' })
      running.current = worker
      worker.onmessage = ({ data }) => {
        if (worker !== running.current) return
        cancel()
        if (data.error) fail(data.error)
        else display(data.results)
      }
      worker.onerror = () => {
        if (worker !== running.current) return
        cancel()
        fail('Could not run combat trials.')
      }
      worker.postMessage({ variants, options })
    } catch (e) {
      cancel()
      fail((e as Error).message)
    }
  }
  return (
    <div className="estimate">
      <div>
        <b>Estimated duration</b>
        <button className={pending ? '' : 'primary'} onClick={pending ? cancel : start}>
          {pending ? (
            'Cancel trials'
          ) : (
            <>
              <Play />
              Run trials
            </>
          )}
        </button>
      </div>
      {error && <span role="alert">{error}</span>}
      {results ? (
        <div className="trialPair" aria-live="polite">
          {results.map((r, i) => (
            <div key={i}>
              <strong>{i ? 'Draft' : 'Saved'}</strong>
              {r.unwinnable ? (
                <p>Unwinnable · zero damage</p>
              ) : (
                <>
                  <b>{percent(r.wins / options.trials)} wins</b>
                  <small>
                    {r.wins} won · {r.losses} lost · {r.timeouts} timed out
                  </small>
                  {r.duration ? (
                    <>
                      <strong>{seconds(r.duration.median)} median</strong>
                      <small>
                        P10–P90 {seconds(r.duration.p10)} – {seconds(r.duration.p90)} · mean{' '}
                        {seconds(r.duration.mean)}
                      </small>
                    </>
                  ) : (
                    <small>No victories to time</small>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <small>{pending ? 'Running…' : 'Same seed for both variants. Durations count wins only.'}</small>
      )}
    </div>
  )
}

function Comparison({ variants }: { variants: Duel[] }) {
  const rows: [string, (a: Fighter, b: Fighter) => string | number][] = [
    ['Hitpoints', (a) => a.effective.hitpoints],
    ['Damage type', (a) => a.type],
    ['Effective attack', (a) => a.effective.attack],
    ['Effective strength', (a) => a.effective.strength],
    ['Effective defense', (a) => a.effective.defence],
    ['Attack roll', (a) => a.attack],
    ['Defense roll', (a) => a.defence],
    ['Max hit', (a) => a.maxHit],
    ['Interval', (a) => a.interval + ' ticks'],
    ['Hit chance', (a, b) => percent(hitChance(a.attack, b.defence))],
    ['Damage / swing', (a, b) => expected(a, b).toFixed(2)],
    ['Damage / second', (a, b) => (expected(a, b) / (0.6 * a.interval)).toFixed(2)],
  ]
  const pairs = variants.flatMap(({ player, npc }) => [
    [player, npc],
    [npc, player],
  ])
  return (
    <table aria-label="Basic melee comparison">
      <thead>
        <tr>
          <th>289 · Basic melee</th>
          <th colSpan={2}>Saved</th>
          <th colSpan={2}>Draft</th>
        </tr>
        <tr>
          <th>Per combatant</th>
          <th>You</th>
          <th>NPC</th>
          <th>You</th>
          <th>NPC</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, read]) => (
          <tr key={name}>
            <th>{name}</th>
            {pairs.map(([a, b], i) => {
              const amount = read(a, b)
              return (
                <td
                  key={i}
                  className={i >= 2 && amount !== read(pairs[i - 2][0], pairs[i - 2][1]) ? 'delta' : ''}
                >
                  {amount}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
export function Simulator({
  project,
  saved,
  text,
  line,
  settings,
  update,
}: {
  project: Project
  saved: Definition
  text: string
  line: number
  settings: typeof loadout
  update: (settings: typeof loadout) => void
}) {
  const { levels, gear, mode, trials, seed, retaliate } = settings
  const { catalog, itemIndex } = project
  const [source, link] = useState<Definition>()
  const [item, choose] = useState('')
  const [gearError, invalid] = useState('')
  const wearable = useMemo(() => catalog.obj?.filter((d) => d.fields.wearpos) ?? [], [catalog])
  const draft = useMemo(
    () => sourceDefinitions.read(text, saved.file, new Map()).find((d) => d.line === line),
    [text, saved, line],
  )
  const modify = (change: Partial<typeof settings>) => update({ ...settings, ...change })
  const add = () => {
    const obj = wearable.find((d) => d.symbol === item)
    if (!obj) return invalid('Choose a wearable item by symbol.')
    try {
      const next = equip(gear, obj)
      weaponStyles(next, catalog, itemIndex!)
      modify({
        gear: next,
        mode:
          next.find((d) => d.fields.wearpos === 'righthand') ===
          gear.find((d) => d.fields.wearpos === 'righthand')
            ? mode
            : 0,
      })
      invalid('')
      choose('')
    } catch (e) {
      invalid((e as Error).message)
    }
  }
  const sourceButton = (d: Definition) => (
    <button key={d.symbol} onClick={() => link(d)} title={d.file + ' · ' + d.line}>
      {d.symbol}
    </button>
  )
  if (source) return <LinkedSource handler={source} close={() => link(undefined)} back="simulation" />
  let error = '',
    variants: Duel[] = []
  let styles: string[] = []
  let links: Definition[] = []
  try {
    styles = weaponStyles(gear, catalog, itemIndex!).styles.map((s) => s.label)
    if (!draft) throw Error('Cannot find the current NPC draft.')
    const data = [saved, draft].map((d) => melee(d, gear, levels, mode, catalog, itemIndex!))
    variants = data.map(({ player, npc }) => ({ player, npc }))
    links = Array.from(new Set([data[0].table, ...data.flatMap((x) => x.defaults)]))
  } catch (e) {
    error = (e as Error).message
  }
  const options = { seed, trials, retaliate }
  return (
    <div className="simulation">
      <div className="simInputs">
        <b>Player levels</b>
        <div className="simLevels">
          {(Object.keys(levels) as (keyof Levels)[]).map((key) => (
            <label key={key}>
              {key === 'defence' ? 'Defense' : key[0].toUpperCase() + key.slice(1)}
              <input
                type="number"
                min="1"
                max="99"
                value={levels[key] || ''}
                onChange={(e) => modify({ levels: { ...levels, [key]: Number(e.target.value) } })}
              />
            </label>
          ))}
        </div>
        <b>Equipment</b>
        <div className="simGear">
          <input
            aria-label="Equipment"
            placeholder="Wearable symbol"
            list="simGear"
            value={item}
            onChange={(e) => {
              choose(e.target.value)
              invalid('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add()
            }}
          />
          <button onClick={add} title="Equip" aria-label="Equip">
            <Plus />
          </button>
        </div>
        <datalist id="simGear">
          {wearable.map((d) => (
            <option key={d.symbol} value={d.symbol}>
              {d.name}
            </option>
          ))}
        </datalist>
        {gearError && <span role="alert">{gearError}</span>}
        {gear.map((d) => (
          <div className="simGear" key={d.symbol}>
            {sourceButton(d)}
            <button
              aria-label={'Unequip ' + d.symbol}
              onClick={() =>
                modify({
                  gear: gear.filter((x) => x !== d),
                  mode: d.fields.wearpos === 'righthand' ? 0 : mode,
                })
              }
            >
              <X />
            </button>
          </div>
        ))}
        <small>
          {gear.some((d) => d.fields.wearpos === 'righthand') ? '' : 'Unarmed. '}Equipping replaces shared
          slots.
        </small>
        <label>
          Attack style
          <select value={mode} onChange={(e) => modify({ mode: Number(e.target.value) })}>
            {styles.map((label, i) => (
              <option value={i} key={i}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="simLevels">
          <label>
            Seed
            <input
              type="number"
              min="0"
              max="4294967295"
              value={Number.isNaN(seed) ? '' : seed}
              onChange={(e) => modify({ seed: e.target.valueAsNumber })}
            />
          </label>
          <label>
            Trials
            <input
              type="number"
              min="1"
              max={trialCap}
              value={trials || ''}
              onChange={(e) => modify({ trials: Number(e.target.value) })}
            />
          </label>
        </div>
        <label className="simCheck">
          <input
            type="checkbox"
            checked={retaliate}
            onChange={(e) => modify({ retaliate: e.target.checked })}
          />
          NPC retaliates
        </label>
        <small>
          Player first, NPC from tick 2. Player acts first on ties. Each trial stops at {tickCap} ticks (0.6 s
          each).
        </small>
      </div>
      <div className="simOutput">
        <div className="simLinks">
          <b>NPC</b>
          {sourceButton(saved)}
          <small>Edit its Combat fields to compare.</small>
        </div>
        {error ? (
          <span role="alert">{error}</span>
        ) : (
          <>
            <Comparison variants={variants} />
            {variants.map(
              ({ player, npc }, i) =>
                !expected(player, npc) && (
                  <span key={i} role="alert">
                    {i ? 'Draft' : 'Saved'} is unwinnable · zero player damage.
                  </span>
                ),
            )}
            <Estimates key={JSON.stringify([variants, options])} variants={variants} options={options} />
            <details>
              <summary>Style, parameter defaults and bonuses</summary>
              <div className="simLinks">{links.map(sourceButton)}</div>
              {variants.map(({ player, npc }, i) => (
                <p key={i}>
                  {i ? 'Draft' : 'Saved'} · attack / strength / defense
                  <br />
                  You {player.attackBonus} / {player.strengthBonus} / {player.defenceBonus} · NPC{' '}
                  {npc.attackBonus} / {npc.strengthBonus} / {npc.defenceBonus}
                </p>
              ))}
            </details>
          </>
        )}
        <small>
          Stationary, adjacent, full health. No healing, movement, prayer, boosts, special attacks, poison or
          item effects. Assumes gear can be worn and basic melee is available. Custom scripts and AI are
          outside this estimate.
        </small>
      </div>
    </div>
  )
}
