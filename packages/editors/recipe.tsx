import { useContext, useState } from 'react'
import { report } from '../core/store.ts'
import { AssetContext, Preview } from '../ui/widgets.tsx'
import { AnimationPreview } from './animation.tsx'
import { editRecipe, rewards, successRolls, type Recipe } from '../formats/recipe.ts'
import { label } from '../formats/definitions.ts'

export function RecipeEditor({
  recipe,
  text,
  change,
}: {
  recipe: Recipe
  text: string
  change: (text: string) => void
}) {
  const assets = useContext(AssetContext)
  const { catalog } = assets.project
  const { schema, settings, row, input, output, animation, level, units, product, plural, rates, issues } =
    recipe
  const [preview, simulate] = useState<number>()
  // record() treats trailing spaces as formatting. Keep them while typing multi-word names.
  const [typing, setTyping] = useState<{ key: string; value: string }>()
  const player = preview ?? (level || 1)
  const rolls = successRolls(player, rates)
  const xp = rewards(units)
  const model = catalog.npc?.find((d) => d.symbol === 'man')
  function field(key: string, title: string, kind?: string) {
    if (!schema.supported.has(key)) return
    const current = settings.get(key)
    const value = current?.value ?? ''
    const list = kind ? 'recipe-' + key : undefined
    const options = kind
      ? catalog[kind]
          ?.filter((d) => d.id >= 0 && d.symbol.toLowerCase().includes(value.toLowerCase()))
          .slice(0, 80)
      : []
    const optional =
      !schema.columns.get(key)?.includes('REQUIRED') &&
      ['product_name', 'level_fail_name', 'success_rate'].includes(key)
    return (
      <div className="recipeField">
        <label>
          {title}
          <input
            aria-label={title}
            aria-invalid={issues.some((i) => i.key === key)}
            value={typing?.key === key ? typing.value : value}
            onBlur={() => setTyping(undefined)}
            list={list}
            spellCheck={false}
            placeholder={
              schema.defaults.get(key) ??
              (optional ? (key === 'success_rate' ? 'Always succeeds' : 'Use item name') : '')
            }
            onChange={(e) => {
              const next = e.target.value
              if (/\/[/*]/.test(next)) return report('Comment markers are reserved for Source.')
              setTyping({ key, value: next })
              change(editRecipe(text, row.line, key, next.trimEnd(), current))
            }}
          />
        </label>
        {list && (
          <datalist id={list}>
            {options?.map((d) => (
              <option key={d.symbol} value={d.symbol} />
            ))}
          </datalist>
        )}
        {optional && current && (
          <button
            aria-label={'Remove ' + title}
            title="Remove override"
            onClick={() => change(editRecipe(text, row.line, key, undefined, current))}
          >
            ×
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="recipeEditor">
      <div>
        <strong>[{row.symbol}]</strong>
        <div className="recipePair">
          {field('uncut_gem', 'Input item', 'obj')}
          {field('cut_gem', 'Output item', 'obj')}
        </div>
        <div className="recipePair">
          {[input, output].map((item, i) => (
            <div className="recipeItem" key={i}>
              {item && <Preview def={item} />} {label(item)}
            </div>
          ))}
        </div>
        <small>New inputs also need a matching case in the chisel script.</small>
        <div className="recipePair">
          {field('level', 'Crafting level')}
          {field('experience', 'Experience (tenths of XP)')}
        </div>
        <div className="recipePair">
          {field('skill_anim', 'Animation', 'seq')}
          {field('success_rate', 'Success rates (low,high)')}
        </div>
        <div className="recipePair">
          {field('level_fail_name', 'Below-level name')}
          {field('product_name', 'Product name')}
        </div>
        {issues.map((issue, i) => (
          <p key={i}>
            {issue.key} · {issue.message}
          </p>
        ))}
      </div>
      <div>
        {animation && model && assets.sequence(animation).length ? (
          <AnimationPreview def={model} sequences={[animation.symbol]} />
        ) : (
          <p>Animation preview unavailable.</p>
        )}
        <label className="recipeLevel">
          Preview level {player}
          <input
            type="range"
            aria-label="Preview level"
            min="1"
            max="99"
            value={player}
            onChange={(e) => simulate(Number(e.target.value))}
          />
        </label>
        {issues.length ? (
          <p>Resolve the recipe issues to preview outcomes.</p>
        ) : (
          <>
            <small>Base rewards at 1× · Client shows whole XP totals</small>
            {player < level ? (
              <>
                <p>
                  You need a Crafting level of {level} to cut {plural}.
                </p>
                <strong>Input kept · 0 XP</strong>
              </>
            ) : (
              <>
                <p>
                  <strong>
                    Success · {rolls}/256 · {xp.success} XP
                  </strong>
                  <br />
                  You cut the {product}.
                </p>
                {rates && (
                  <p>
                    <strong>
                      Failure · {256 - rolls}/256 · {xp.failure} XP
                    </strong>
                    <br />
                    You mis-hit the chisel and smash the {product} to pieces!
                    <br />
                    Receive one crushed gemstone.
                  </p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
