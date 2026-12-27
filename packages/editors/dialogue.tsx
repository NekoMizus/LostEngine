import { useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Lock, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import {
  dialogueIssues,
  externalLabels,
  freeLabel,
  targets,
  type Dialogue,
  type Scene,
  type Exit,
} from '../formats/dialogue.ts'

function Preview({ scenes, inspect }: { scenes: Scene[]; inspect: (index: number) => void }) {
  const [position, move] = useState({ index: 0, line: 0, target: '' })
  const [history, record] = useState<string[]>([])
  const scene = scenes[position.index]
  const line = scene?.speech[position.line]
  const exit = scene?.exit
  const follow = (target: string) =>
    move({ index: scenes.findIndex((s, i) => i > 0 && s.name === target), line: 0, target })
  return (
    <div className="conversation">
      <div className="dialogueRow">
        <strong>Conversation preview</strong>
        <button
          className="right"
          onClick={() => {
            move({ index: 0, line: 0, target: '' })
            record([])
          }}
        >
          <RotateCcw />
          Restart
        </button>
      </div>
      <div aria-live="polite">
        {!scene ? (
          <p>External label {position.target} · Continue in Play.</p>
        ) : line ? (
          <>
            <small>
              {line.speaker === 'npc' ? scenes[0].name : 'Player'} · {line.expression}
            </small>
            <p>{line.text.replaceAll('|', '\n')}</p>
            <button className="primary" onClick={() => move({ ...position, line: position.line + 1 })}>
              Continue <ArrowRight />
            </button>
          </>
        ) : exit.kind === 'choice' ? (
          exit.options.map((o, i) => (
            <button
              key={i}
              onClick={() => {
                record([...history, o.text])
                follow(o.target)
              }}
            >
              {o.text}
              <ArrowRight />
            </button>
          ))
        ) : exit.kind === 'jump' ? (
          <button onClick={() => follow(exit.target)}>
            Jump to {exit.target}
            <ArrowRight />
          </button>
        ) : exit.kind === 'locked' ? (
          <>
            <p>Locked script · Continue in Play.</p>
            <button onClick={() => inspect(position.index)}>Inspect locked script</button>
          </>
        ) : (
          <p>End of conversation</p>
        )}
      </div>
      <small>Choice history</small>
      <ol>
        {history.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ol>
    </div>
  )
}

export function DialogueEditor({
  graph,
  draft,
  update,
  source,
  apply,
}: {
  graph: Dialogue
  draft?: Scene[]
  update: (draft?: Scene[]) => void
  source: (row: number) => void
  apply: () => void
}) {
  const scenes = draft ?? graph.sections.map((s) => s.scene)
  const [selected, select] = useState(0)
  const [preview, show] = useState(false)
  const index = scenes[selected] ? selected : 0
  const scene = scenes[index]
  const { speech, exit } = scene
  const { warnings, errors } = dialogueIssues(graph, scenes)
  const labels = scenes.slice(1).map((s) => s.name)
  const external = externalLabels(graph)
  const original =
    index === 0 ? graph.sections[0] : graph.sections.slice(1).find((s) => s.scene.name === scene.name)
  function edit(change: Partial<Scene>) {
    update(scenes.with(index, { ...scene, ...change }))
  }
  function add() {
    const name = freeLabel(
      scenes[0].name + '_reply',
      new Set([...graph.labels.map((l) => l.target), ...labels]),
    )
    update([...scenes, { name, speech: [], exit: { kind: 'end' } }])
    select(scenes.length)
    show(false)
  }
  function destination(target: string, change: (value: string) => void, n: number) {
    const foreign = external.find((l) => l.target === target)
    return (
      <>
        <select aria-label={'Destination ' + n} value={target} onChange={(e) => change(e.target.value)}>
          <option value="">Choose label…</option>
          {target && !labels.includes(target) && (
            <option value={target}>
              {foreign ? 'External' : 'Missing'} · {target}
            </option>
          )}
          {labels.map((name, i) => (
            <option key={i}>{name}</option>
          ))}
        </select>
        {foreign && (
          <small>
            {foreign.file} · {foreign.line}
          </small>
        )}
      </>
    )
  }
  function setExit(kind: string) {
    const existing = exit.kind === 'choice' ? exit.options : []
    const first = targets(exit)[0] ?? ''
    const next: Exit =
      kind === 'end'
        ? { kind }
        : kind === 'jump'
          ? { kind, target: first }
          : {
              kind: 'choice',
              options: Array.from(
                { length: Number(kind) },
                (_, i) => existing[i] ?? { text: '', target: i === 0 ? first : '' },
              ),
            }
    edit({ exit: next })
  }
  return (
    <>
      <div className="dialogueRow">
        <button onClick={add}>
          <Plus />
          Add label
        </button>
        <button
          disabled={!!errors.length && !preview}
          className={preview ? 'active' : ''}
          onClick={() => show(!preview)}
        >
          <Play />
          {preview ? 'Edit dialogue' : 'Preview'}
        </button>
        <button
          className="right"
          disabled={!draft}
          onClick={() => {
            update()
            select(0)
            show(false)
          }}
        >
          Reset
        </button>
        <button className="primary" disabled={!draft || !!errors.length} onClick={apply}>
          Apply changes
        </button>
      </div>
      <div className="dialogueGraph">
        <nav aria-label="Dialogue graph">
          {scenes.map((node, i) => (
            <div className="sceneCard" key={i}>
              <button
                className={!preview && index === i ? 'active' : ''}
                onClick={() => {
                  select(i)
                  show(false)
                }}
              >
                <strong>{i ? node.name : 'Start · ' + node.name}</strong>
                <span>{node.speech[0]?.text || 'No speech'}</span>
              </button>
              {targets(node.exit).map((name, n) => (
                <button
                  key={n}
                  disabled={!labels.includes(name)}
                  onClick={() => {
                    select(labels.indexOf(name) + 1)
                    show(false)
                  }}
                >
                  {n + 1}
                  <ArrowRight />
                  {name || 'Missing'}
                </button>
              ))}
              {node.exit.kind === 'end' && <small>End</small>}
              {node.exit.kind === 'locked' && (
                <small>
                  <Lock /> Locked script
                </small>
              )}
            </div>
          ))}
        </nav>
        {preview ? (
          <Preview
            scenes={scenes}
            inspect={(i) => {
              select(i)
              show(false)
            }}
          />
        ) : (
          <div className="dialogueInspector" key={index}>
            <div className="dialogueRow">
              <strong>{scene.name}</strong>
              {original && (
                <button
                  disabled={!!draft}
                  onClick={() => source((original.terminal?.row ?? original.header.row) + 1)}
                >
                  Line {(original.terminal?.row ?? original.header.row) + 1}
                </button>
              )}
              {index > 0 && exit.kind !== 'locked' && (
                <button
                  className="right"
                  onClick={() => {
                    if (
                      original &&
                      !confirm(
                        'Remove this label and its speech? Check other scripts for references before saving.',
                      )
                    )
                      return
                    update(scenes.filter((_, i) => i !== index))
                    select(0)
                  }}
                >
                  Remove label
                </button>
              )}
            </div>
            {speech.map((line, i) => {
              const change = (patch: Partial<typeof line>) =>
                edit({ speech: speech.with(i, { ...line, ...patch }) })
              const swap = (j: number) => edit({ speech: speech.with(i, speech[j]).with(j, line) })
              return (
                <div key={i} className="speechNode">
                  <div className="dialogueRow">
                    <select
                      aria-label={'Speaker ' + (i + 1)}
                      value={line.speaker}
                      onChange={(e) => change({ speaker: e.target.value === 'npc' ? 'npc' : 'player' })}
                    >
                      <option value="npc">NPC</option>
                      <option value="player">Player</option>
                    </select>
                    <select
                      aria-label={'Expression ' + (i + 1)}
                      value={line.expression}
                      onChange={(e) => change({ expression: e.target.value })}
                    >
                      {[...new Set([...graph.expressions, line.expression])].sort().map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                    <button className="right icon" title="Move up" disabled={!i} onClick={() => swap(i - 1)}>
                      <ArrowUp />
                    </button>
                    <button
                      className="icon"
                      title="Move down"
                      disabled={i === speech.length - 1}
                      onClick={() => swap(i + 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      className="icon"
                      title="Remove speech"
                      onClick={() => edit({ speech: speech.toSpliced(i, 1) })}
                    >
                      <Trash2 />
                    </button>
                  </div>
                  <textarea
                    aria-label={'Speech ' + (i + 1)}
                    rows={2}
                    value={line.text.replaceAll('|', '\n')}
                    onChange={(e) => change({ text: e.target.value.replaceAll('\n', '|') })}
                  />
                </div>
              )
            })}
            <button
              onClick={() =>
                edit({ speech: [...speech, { speaker: 'npc', expression: 'neutral', text: '' }] })
              }
            >
              <Plus />
              Add speech
            </button>
            {exit.kind === 'locked' ? (
              <>
                <p>
                  <Lock /> Locked script · Preview stops here
                </p>
                <pre>{exit.code}</pre>
              </>
            ) : (
              <>
                <label>
                  Then
                  <select
                    value={exit.kind === 'choice' ? exit.options.length : exit.kind}
                    onChange={(e) => setExit(e.target.value)}
                  >
                    <option value="end">End</option>
                    <option value="jump">Jump</option>
                    <option value="2">Two choices</option>
                    <option value="3">Three choices</option>
                  </select>
                </label>
                {exit.kind === 'jump' &&
                  destination(exit.target, (target) => edit({ exit: { kind: 'jump', target } }), 1)}
                {exit.kind === 'choice' &&
                  exit.options.map((o, i) => {
                    const change = (patch: Partial<typeof o>) =>
                      edit({ exit: { ...exit, options: exit.options.with(i, { ...o, ...patch }) } })
                    return (
                      <div key={i} className="dialogueOption">
                        <input
                          aria-label={'Choice ' + (i + 1)}
                          placeholder={'Choice ' + (i + 1)}
                          value={o.text}
                          onChange={(e) => change({ text: e.target.value })}
                        />
                        <ArrowRight />
                        {destination(o.target, (target) => change({ target }), i + 1)}
                      </div>
                    )
                  })}
              </>
            )}
          </div>
        )}
      </div>
      {(errors.length > 0 || warnings.length > 0) && (
        <div role="alert" className="dialogueAlerts">
          {[...errors, ...warnings].map((s) => (
            <div key={s}>{s}</div>
          ))}
        </div>
      )}
    </>
  )
}
