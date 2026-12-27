import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Patch, Project, QuestReview } from '../core/api.ts'
import { closeQuest, createQuest, report, set, task, source } from '../core/store.ts'
import {
  handIn,
  questText,
  questError,
  questItem,
  questNpc,
  replies,
  type Delivery,
  type QuestOptions,
  type QuestStage,
} from '../formats/quest.ts'
import { actionLinks } from '../formats/npc.ts'

const stages = ['Unstarted', 'Active', 'Complete']
const dialogueLabels = {
  offer: 'Offer',
  decline: 'Refusal',
  accept: 'Acceptance',
  missing: 'Missing items',
  full: 'No reward space',
  success: 'Successful delivery',
  complete: 'Return visit',
}
const initial: QuestOptions = {
  title: '',
  symbol: '',
  folder: 'scripts/general/scripts',
  npc: '',
  required: [{ symbol: '', count: 1 }],
  reward: { symbol: 'coins', count: 100 },
  description: '',
  journal: true,
  dialogue: replies,
}

function Preview({
  q,
  stackable,
  slots,
  text,
}: {
  q: QuestOptions
  stackable: boolean
  slots: number
  text: ReturnType<typeof questText>
}) {
  const [stage, advance] = useState<QuestStage>(0)
  const [response, say] = useState<keyof typeof replies>('offer')
  const [scenario, choose] = useState('missing')
  const held = q.required.map((item) => (scenario === 'missing' || stage === 2 ? 0 : item.count))
  const space = scenario === 'full' ? 0 : 28 - slots
  const talk = () => {
    const outcome = handIn(q, stage, held, space, 0, stackable)
    say(outcome)
    if (outcome === 'success') advance(2)
  }
  return (
    <>
      <div className="questHeading">
        <strong>Preview</strong>
        <button
          onClick={() => {
            advance(0)
            say('offer')
            choose('missing')
          }}
        >
          Restart
        </button>
      </div>
      <div className="questStages">
        {stages.map((s, i) => (
          <span key={s} aria-current={stage === i ? 'step' : undefined}>
            {s}
          </span>
        ))}
      </div>
      <section aria-live="polite">
        <strong>{text.npc}</strong>
        <p>{text.dialogue[response].replaceAll('|', '\n')}</p>
        <div className="questActions">
          {stage === 0 && response === 'offer' ? (
            <>
              <button
                className="primary"
                onClick={() => {
                  advance(1)
                  say('accept')
                }}
              >
                Yes, I will help.
              </button>
              <button onClick={() => say('decline')}>No, thanks.</button>
            </>
          ) : (
            <>
              {stage === 1 && (
                <select aria-label="Test inventory" value={scenario} onChange={(e) => choose(e.target.value)}>
                  <option value="missing">Missing items</option>
                  <option value="full">Full inventory</option>
                  <option value="ready">Ready to deliver</option>
                </select>
              )}
              <button className="primary" onClick={talk}>
                Talk again
              </button>
            </>
          )}
        </div>
      </section>
      {q.journal && (
        <section className="questJournal">
          <strong>{q.title}</strong>
          <p>{q.description}</p>
          {stage === 0
            ? 'Speak to ' + text.npc + '.'
            : stage === 2
              ? 'QUEST COMPLETE!'
              : q.required.map((item, i) => (
                  <div key={item.symbol}>
                    {held[i] >= item.count ? <s>{text.required[i]}</s> : text.required[i]}
                  </div>
                ))}
        </section>
      )}
      <small>Rewards claimed · {stage === 2 ? '1 · ' + text.reward : '0'}</small>
    </>
  )
}

export function QuestEditor({ project, diff }: { project: Project; diff: (patches: Patch[]) => ReactNode }) {
  const [folders, list] = useState<string[]>([])
  const [q, change] = useState(initial)
  const [review, show] = useState<QuestReview>()
  const [tab, select] = useState(0)
  const update = (values: Partial<QuestOptions>) => change({ ...q, ...values })
  const catalog = project.catalog
  const handlers = project.npcHandlers!
  const npcs = useMemo(
    () =>
      catalog.npc?.filter(
        (d) => questNpc(d) && !actionLinks(handlers, 'op1', d.symbol, d.fields.category).length,
      ) ?? [],
    [project],
  )
  const items = useMemo(() => catalog.obj?.filter(questItem) ?? [], [project])
  const suggestions = useMemo(
    () => (
      <>
        <datalist id="quest-npcs">
          {npcs.map((d) => (
            <option key={d.symbol} value={d.symbol}>
              {d.name}
            </option>
          ))}
        </datalist>
        <datalist id="quest-items">
          {items.map((d) => (
            <option key={d.symbol} value={d.symbol}>
              {d.name}
            </option>
          ))}
        </datalist>
      </>
    ),
    [items, npcs],
  )
  const warning = questError(q, catalog, handlers)
  const owner = actionLinks(
    handlers,
    'op1',
    q.npc,
    catalog.npc?.find((d) => d.symbol === q.npc)?.fields.category,
  )[0]
  useEffect(() => {
    window.studio.scriptFolders().then(list).catch(report)
  }, [])
  const changed = q !== initial
  useEffect(() => {
    set({ sourceDirty: changed })
    return () => set({ sourceDirty: false })
  }, [changed])
  if (review)
    return (
      <>
        <strong>
          Review changes · {q.title} · {review.patches.length} files
        </strong>
        <p>Creating this quest writes to Content and reloads the project, clearing undo history.</p>
        {diff(review.patches)}
        <footer>
          <button onClick={() => show(undefined)}>Back to quest</button>
          <button
            className="primary"
            onClick={async () => {
              await createQuest(review.reviewId)
              show(undefined)
            }}
          >
            Create quest
          </button>
        </footer>
      </>
    )
  function itemRow(item: Delivery, index?: number) {
    const label = index === undefined ? 'Reward' : 'Requirement ' + (index + 1)
    const edit = (value: Partial<Delivery>) => {
      const row = { ...item, ...value }
      if (index === undefined) update({ reward: row })
      else update({ required: q.required.map((r, i) => (i === index ? row : r)) })
    }
    return (
      <div className="questRow" key={label}>
        <input
          list="quest-items"
          aria-label={label}
          placeholder="Item symbol"
          value={item.symbol}
          onChange={(e) => edit({ symbol: e.target.value })}
        />
        <input
          type="number"
          min="1"
          aria-label={label + ' quantity'}
          value={item.count || ''}
          onChange={(e) => edit({ count: Number(e.target.value) })}
        />
        {index !== undefined && (
          <button
            className="danger"
            aria-label={'Remove ' + label}
            disabled={q.required.length === 1}
            onClick={() => update({ required: q.required.filter((_, i) => i !== index) })}
          >
            ×
          </button>
        )}
      </div>
    )
  }
  const stackable = (item: Delivery) =>
    items.find((d) => d.symbol === item.symbol)?.fields.stackable === 'yes'
  return (
    <>
      <div className="questBody">
        <div className="questForm">
          <div className="questTabs">
            {['Delivery', 'Dialogue', 'Journal'].map((name, i) => (
              <button key={name} aria-pressed={tab === i} onClick={() => select(i)}>
                {name}
              </button>
            ))}
          </div>
          <div className="questFields" key={tab}>
            {tab === 0 ? (
              <>
                <div className="questPair">
                  <label>
                    Quest title
                    <input
                      autoFocus
                      maxLength={20}
                      value={q.title}
                      placeholder="Fresh Baking"
                      onChange={(e) => update({ title: e.target.value })}
                    />
                  </label>
                  <label>
                    Symbol
                    <input
                      value={q.symbol}
                      placeholder="fresh_baking"
                      onChange={(e) => update({ symbol: e.target.value })}
                    />
                  </label>
                </div>
                <label>
                  Script folder
                  <select value={q.folder} onChange={(e) => update({ folder: e.target.value })}>
                    {folders.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Talk-to NPC
                  <input
                    list="quest-npcs"
                    value={q.npc}
                    placeholder="NPC symbol"
                    onChange={(e) => update({ npc: e.target.value })}
                  />
                </label>
                {owner && (
                  <button
                    className="danger"
                    onClick={() => {
                      if (confirm('Discard this draft and open the handler?')) source(owner.file, owner.line)
                    }}
                  >
                    Open {owner.scope} handler · line {owner.line}
                  </button>
                )}
                <div className="questHeading">
                  <strong>Required items</strong>
                  <button
                    disabled={q.required.length >= 28}
                    onClick={() => update({ required: [...q.required, { symbol: '', count: 1 }] })}
                  >
                    + Add item
                  </button>
                </div>
                {q.required.map(itemRow)}
                <strong>One-time reward</strong>
                {itemRow(q.reward)}
                <small>Reward space is checked before handing over items.</small>
                {suggestions}
              </>
            ) : tab === 1 ? (
              <>
                {(Object.keys(replies) as (keyof typeof replies)[]).map((key) => (
                  <div key={key}>
                    {key === 'offer' || key === 'missing' || key === 'complete' ? (
                      <h4>{stages[key === 'offer' ? 0 : key === 'missing' ? 1 : 2]}</h4>
                    ) : null}
                    <label>
                      {dialogueLabels[key]}
                      <textarea
                        aria-label={dialogueLabels[key]}
                        rows={2}
                        maxLength={200}
                        value={q.dialogue[key]}
                        onChange={(e) => update({ dialogue: { ...q.dialogue, [key]: e.target.value } })}
                      />
                    </label>
                  </div>
                ))}
              </>
            ) : (
              <>
                <label>
                  Quest list
                  <select
                    value={q.journal ? 'journal' : 'dialogue'}
                    onChange={(e) => update({ journal: e.target.value === 'journal' })}
                  >
                    <option value="journal">Add to Custom Quests</option>
                    <option value="dialogue">Dialogue only</option>
                  </select>
                </label>
                {q.journal ? (
                  <>
                    <label>
                      Journal description
                      <textarea
                        aria-label="Journal description"
                        rows={5}
                        maxLength={300}
                        value={q.description}
                        onChange={(e) => update({ description: e.target.value })}
                      />
                    </label>
                    <small>
                      Review checks the quest list layout and assigns a new button. Active entries cross off
                      carried items.
                    </small>
                  </>
                ) : (
                  <small>Progress remains saved. Players can check it by talking to the NPC.</small>
                )}
              </>
            )}
          </div>
        </div>
        <aside>
          {warning ? (
            <>
              <strong>Preview</strong>
              <p role="alert">{warning}</p>
              <small>Complete the delivery and journal settings to try each stage.</small>
            </>
          ) : (
            <Preview
              key={JSON.stringify(q)}
              q={q}
              text={questText(q, catalog)}
              stackable={stackable(q.reward)}
              slots={q.required.reduce((n, d) => n + (stackable(d) ? 1 : d.count), 0)}
            />
          )}
        </aside>
      </div>
      <footer>
        <button onClick={closeQuest}>Cancel</button>
        <button
          className="primary"
          disabled={!!warning || !folders.includes(q.folder)}
          onClick={() => task('Checking quest', async () => show(await window.studio.previewQuest(q)))}
        >
          Review changes
        </button>
      </footer>
    </>
  )
}
