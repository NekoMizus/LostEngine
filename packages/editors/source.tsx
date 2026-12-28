import { hudFile, hudPreferences } from '../formats/hud.ts'
import { DialogueEditor } from './dialogue.tsx'
import { useExtensions } from './extensions.tsx'
import { SourcePlay } from './playtest.tsx'
import { InterfaceEditor } from './interface.tsx'
import { componentAtLine, interfaceLayout } from '../formats/interface.ts'
import { dialogues, editDialogue, greeting, type Scene } from '../formats/dialogue.ts'
import { SpellEditor } from './spell.tsx'
import { spellDraft } from '../formats/spell.ts'
import { RecipeEditor } from './recipe.tsx'
import { ProgressionEditor } from './progression.tsx'
import { treeMethods, treeDraft, type TreeEdits } from '../formats/progression.ts'
import { recipeDraft } from '../formats/recipe.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MessagesSquare,
  Copy,
  Dices,
  Gem,
  Store,
  FileCode2,
  List,
  Sparkles,
  Swords,
  TreePine,
} from 'lucide-react'
import { ShopEditor } from './shop.tsx'
import { stocked, shopStock } from '../formats/shop.ts'
import { DropEditor } from './drops.tsx'
import { dropTables, editDrops, type DropEdit } from '../formats/drops.ts'
import { ItemEditor } from './item.tsx'
import { itemIssues } from '../formats/item.ts'
import { CombatEditor } from './combat.tsx'
import { Simulator, loadout } from './simulate.tsx'
import { baseDefaults, combatIssues } from '../formats/combat.ts'
import { NpcEditor } from './npc.tsx'
import { npcNumberError } from '../formats/npc.ts'
import { sourceDefinitions } from '../formats/definitions.ts'
import { maxDefinitionId } from '../revisions/index.ts'
import { sectionText, definitionCopy, fieldUpdate, setField, record, type Field } from '../formats/records.ts'
import type { ScriptOptions } from '../core/api.ts'
import { scriptFilename, scriptTemplate } from '../core/script.ts'
import { useStudio, dirty, report, review, set, task, playDraft } from '../core/store.ts'

function EditorField({
  field,
  change,
  occurrence,
}: {
  field: Field
  change: (v: string) => void
  occurrence?: number
}) {
  const { name, value } = field
  const label = occurrence ? name + ' ' + occurrence : name
  const opts = ['yes', 'no'].includes(value)
    ? ['yes', 'no']
    : ['true', 'false'].includes(value)
      ? ['true', 'false']
      : null
  const list = /^model\d*$/.test(name) ? 'model-names' : undefined
  return (
    <label>
      <code>{label}</code>
      {opts ? (
        <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
          {opts.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      ) : (
        <input spellCheck={false} list={list} value={value} onChange={(e) => change(e.target.value)} />
      )}
    </label>
  )
}
export function ScriptDialog({ close, destination }: { close: () => void; destination?: string }) {
  const [folders, list] = useState<string[]>([])
  const [filter, search] = useState('')
  const [folder, choose] = useState(destination?.slice(0, destination.lastIndexOf('/')) ?? '')
  const [filename, rename] = useState(destination?.split('/').at(-1) ?? '')
  const [template, toggle] = useState('blank')
  const procedure = template === 'procedure'
  const dialogue = template === 'dialogue'
  const project = useStudio((s) => s.project)!
  const [npc, selectNpc] = useState('')
  const assigned = useMemo(
    () => new Set(project.npcHandlers?.filter((h) => h.trigger === 'opnpc1').map((h) => h.target)),
    [project],
  )
  const candidates = useMemo(
    () =>
      project.catalog.npc?.filter(
        (n) => n.fields.op1?.toLowerCase() === 'talk-to' && project.npcSymbols?.has(n.symbol),
      ) ?? [],
    [project],
  )
  let initial = ''
  const [symbol, edit] = useState<string>()
  const pending = useStudio(dirty)
  useEffect(() => {
    let live = true
    window.studio
      .scriptFolders()
      .then((items) => {
        if (!live) return
        list(items)
        if (!destination)
          choose(items.includes('scripts/general/scripts') ? 'scripts/general/scripts' : 'scripts')
      })
      .catch(report)
    return () => {
      live = false
    }
  }, [destination])
  const choices = folders.filter((f) => f.toLowerCase().includes(filter.toLowerCase()))
  const name =
    symbol ??
    filename
      .replace(/\.rs2$/, '')
      .replaceAll('-', '_')
      .replace(/^(?=\d)/, '_')
  const options: ScriptOptions = procedure
    ? { folder, filename, template: 'procedure', name }
    : { folder, filename, template: 'blank' }
  let path = '',
    warning = ''
  if (folders.length && !choices.includes(folder))
    warning = choices.length ? 'Choose a matching folder.' : 'No matching folders.'
  else if (filename) {
    try {
      path = folder + '/' + scriptFilename(filename)
      scriptTemplate(options)
      if (dialogue) {
        if (!candidates.some((n) => n.symbol === npc)) throw Error('Choose an NPC with Talk-to.')
        initial = greeting(npc, project.dialogueIndex!, project.npcHandlers!)
      }
    } catch (e) {
      warning = (e as Error).message
    }
  }
  function submit() {
    if (!path || warning || !folders.length) return
    task('Checking destination', async () => {
      const draft = await window.studio.prepareScript(options)
      if (destination) {
        set((s) => ({ modalSource: { ...s.modalSource!, file: draft.file } }))
        close()
      } else
        set({ panel: 'source', modalSource: { file: draft.file, line: 1, initial: initial || draft.after } })
    })
  }
  return (
    <form
      className="scriptDialog"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="folderPicker">
        <label htmlFor="script-folder">Folder</label>
        <input
          type="search"
          placeholder="Filter folders"
          aria-label="Filter folders"
          value={filter}
          onChange={(e) => search(e.target.value)}
          spellCheck={false}
        />
        <select
          id="script-folder"
          value={choices.includes(folder) ? folder : ''}
          disabled={!choices.length}
          onChange={(e) => choose(e.target.value)}
        >
          <option disabled value="">
            Choose folder…
          </option>
          {choices.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </div>
      <label>
        Filename
        <input
          autoFocus
          placeholder="practice_script.rs2"
          value={filename}
          spellCheck={false}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      {!destination && (
        <>
          <label>
            Template
            <select aria-label="Template" value={template} onChange={(e) => toggle(e.target.value)}>
              <option value="blank">Blank</option>
              <option value="procedure">Named procedure</option>
              {project.dialogueIndex && <option value="dialogue">NPC dialogue</option>}
            </select>
          </label>
          {dialogue && (
            <label>
              Talk-to NPC
              <input
                aria-label="Talk-to NPC"
                list="talk-npcs"
                value={npc}
                onChange={(e) => selectNpc(e.target.value)}
                placeholder="NPC symbol"
                spellCheck={false}
              />
              <datalist id="talk-npcs">
                {candidates
                  .filter((n) => !assigned.has(n.symbol))
                  .map((n) => (
                    <option key={n.symbol} value={n.symbol}>
                      {n.name}
                    </option>
                  ))}
              </datalist>
            </label>
          )}
          {procedure && (
            <label>
              Procedure name
              <input value={name} onChange={(e) => edit(e.target.value)} spellCheck={false} />
            </label>
          )}
        </>
      )}
      {warning ? <div role="alert">{warning}</div> : path && <code>{path}</code>}
      <small>
        {pending
          ? 'Review will include your unsaved map changes.'
          : 'The file will be created when you save.'}
      </small>
      <footer>
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className="primary" disabled={!path || !!warning || !folders.length}>
          {destination ? 'Use destination' : 'Start editing'}
        </button>
      </footer>
    </form>
  )
}

export function SourceEditor() {
  const { modalSource, project } = useStudio()
  const { file, line, initial, link } = modalSource!
  const hudSettings = file === hudFile || file === hudPreferences
  const creating = initial !== undefined
  const [moving, move] = useState(false)
  const [original, load] = useState<string | undefined>(creating ? '' : undefined),
    [text, change] = useState(initial ?? '')
  const [symbol, rename] = useState(''),
    [copy, duplicate] = useState(false),
    [raw, rawMode] = useState(false),
    [combat, showCombat] = useState<false | 'edit' | 'simulate'>(false)
  const [settings, configure] = useState(loadout)
  const ref = useRef<HTMLTextAreaElement>(null)
  const kind = file.split('.').at(-1)!
  const [library] = useExtensions(kind === 'npc' || kind === 'obj')
  const [layoutId, selectInspector] = useState('')
  const layouts = library.entries.filter(
    ({ enabled, manifest }) =>
      enabled && manifest.target === kind && manifest.revisions.includes(project!.revision),
  )
  const inspector = !raw && !combat && layouts.find((entry) => entry.manifest.id === layoutId)?.manifest
  const tables = useMemo(
    () =>
      kind === 'rs2' &&
      project?.revision === 289 &&
      (file.startsWith('scripts/drop tables/') || /\bobj_add\b/.test(text))
        ? dropTables(text)
        : [],
    [text, kind, project, file],
  )
  const graphs = useMemo(
    () =>
      kind === 'rs2' && project?.dialogueIndex && text.includes('opnpc1')
        ? dialogues(text, file, project.dialogueIndex, project.npcHandlers!)
        : [],
    [text, file, kind, project],
  )
  const [mode, chooseMode] = useState(initial?.startsWith('[opnpc1,') ? 'dialogue' : 'source')
  const drops = mode === 'drops' && tables.length > 0
  const [pendingScenes, editScenes] = useState<Scene[]>()
  const [target, jump] = useState(line)
  const [cursorLine, cursor] = useState(line)
  const [draft, update] = useState<DropEdit[]>()
  const table = tables.findLast((t) => t.line <= target) ?? tables[0]
  const graph = graphs.findLast((g) => g.sections[0].header.row < target) ?? graphs[0]
  const dialogue = mode === 'dialogue' && graph
  const pending = !!draft || !!pendingScenes
  function openSource(row: number) {
    jump(row)
    chooseMode('source')
  }
  const definition = useMemo(() => {
    if (
      !original ||
      !['obj', 'npc', 'inv', ...(link ? ['loc'] : [])].includes(kind) ||
      project?.revision !== 289
    )
      return
    return sourceDefinitions.read(original, file, new Map()).find((d) => d.line === line)
  }, [original, kind, project, file, line, link])
  const visual = kind !== 'inv' ? definition : undefined
  const inventory = kind === 'inv' ? definition : undefined
  const [shared, snapshot] = useState('')
  const npc = kind === 'npc' && visual
  const item = kind === 'obj' && visual
  const noun = npc ? 'NPC' : item ? 'item' : 'scenery definition'
  const isolated = !!visual && copy
  const [shopTab, chooseShop] = useState<boolean>()
  const currentInventory = useMemo(() => {
    if (!inventory) return
    const entries = sourceDefinitions.read(text, file, new Map())
    return entries.find((d) => d.symbol === inventory.symbol) ?? entries.find((d) => d.line === line)
  }, [inventory, text, file, line])
  const [effectsTab, showEffects] = useState(false)
  const magic = useMemo(
    () =>
      original && kind === 'dbrow' && project?.revision === 289
        ? spellDraft(original, text, file, line, project.catalog, project.itemIndex!)
        : undefined,
    [original, text, kind, project, file, line],
  )
  const effects = magic && effectsTab && !raw
  const [recipeTab, chooseRecipe] = useState(true)
  const gem = useMemo(
    () =>
      original && kind === 'dbrow' && project?.revision === 289
        ? recipeDraft(original, text, file, line, project.catalog, project.itemIndex!)
        : undefined,
    [original, text, file, line, kind, project],
  )
  const recipe = gem?.recipe
  const showRecipe = recipe && recipeTab && !raw
  const methods = useMemo(
    () =>
      kind === 'dbrow' && project?.revision === 289 ? treeMethods(project.catalog, project.itemIndex!) : [],
    [project, kind],
  )
  const tree = methods.find((m) => m.row.file === file && m.row.line === line)
  const [progression, showProgression] = useState(true)
  const [trainingInputs, calculate] = useState({ start: '0', target: '2', rate: '' })
  const [treeEdits, editTree] = useState<TreeEdits>({})
  const wood = useMemo(
    () => (tree && original ? treeDraft(original, tree, treeEdits) : undefined),
    [original, tree, treeEdits],
  )
  const showTrees = wood && progression && !raw
  const sourceText = wood?.changed ? wood.after : text
  const [layoutTab, chooseLayout] = useState(true)
  const layout = useMemo(
    () => (kind === 'if' && project?.revision === 289 && text ? interfaceLayout(text, file) : undefined),
    [kind, project, text, file],
  )
  const showLayout = layoutTab && !raw && layout
  const component = layout && componentAtLine(layout.components, target)
  const currentLine = isolated
    ? 1
    : (component?.definition.line ?? magic?.line ?? recipe?.row.line ?? currentInventory?.line ?? line)
  const form = useMemo(
    () => (/\.(rs2|constant)$/.test(file) ? undefined : record(text, currentLine)),
    [text, file, currentLine],
  )
  const shop =
    inventory && currentInventory && form && (stocked(inventory.fields) || stocked(currentInventory.fields))
      ? shopStock(
          form.fields,
          project!.itemIndex!,
          project!.shopIndex!.objects,
          record(original!, line)!.fields,
        )
      : undefined
  const showShop = shop && !raw && (shopTab ?? /^(yes|true|1)$/.test(inventory!.fields.restock))
  const showSource = raw || !form
  const bodyStart = isolated ? text.indexOf('\n') + 1 : 0
  const baseline = useMemo(() => (visual ? record(original!, line)!.fields : []), [visual, original, line])
  const issues =
    (npc || item) && form
      ? (item ? itemIssues : combatIssues)(form.fields, project!.itemIndex!, baseline)
      : []
  let warning = magic?.warning ?? gem?.warning ?? (showTrees || wood?.changed ? wood?.warning : '') ?? ''
  if (showLayout && layout.warnings.length)
    warning = layout.warnings[0] + ' · Check the source before saving.'
  if (shop && currentInventory) {
    const malformed = Object.keys(currentInventory.fields).find(
      (key) => key.startsWith('stock') && !/^stock\d+$/.test(key),
    )
    if (malformed && currentInventory.fields[malformed] !== inventory?.fields[malformed])
      warning = 'Use a numbered stock key, such as stock1.'
  }
  if (isolated) {
    if (!/^\w+$/.test(symbol)) warning = 'Use letters, digits and underscores for the new symbol.'
    else if (item && symbol.startsWith('cert_')) warning = 'The cert_ prefix is reserved for certificates.'
    else if (project!.nextIds[kind] > maxDefinitionId(kind)) warning = 'No ' + noun + ' IDs remain.'
    else if (
      (npc ? project!.npcSymbols : project!.itemIndex?.symbols.get(kind))?.has(symbol) ||
      project!.catalog[kind].some((d) => d.symbol === symbol)
    )
      warning = 'This symbol already exists.'
    else if (
      form?.end !== text.split('\n').length ||
      sourceDefinitions.read(text, file, new Map()).length !== 1
    )
      warning = 'A copy can contain only one ' + noun + '.'
  }
  if (npc && form && !warning) {
    for (const field of form.fields) {
      if (baseDefaults.has(field.name)) continue
      warning = npcNumberError(field.name, field.value) ?? ''
      if (warning) break
    }
  }
  const error = (shop?.issues ?? issues).find((e) => !e.inherited)
  if (!warning && error) warning = error.field.name + ' · ' + error.message
  function toggleCopy() {
    if (!form) return
    if (visual) {
      if (copy) {
        change(shared)
        rawMode(false)
      } else {
        const outside = (source: string) => {
          const rows = source.split('\n')
          rows.splice(line - 1, record(source, line)!.end - line + 1)
          return rows.join('\n')
        }
        if (outside(text) !== outside(original!))
          return report('Save edits outside this ' + noun + ' before duplicating.')
        snapshot(text)
        const section = sectionText(text, line)
        change(section.includes('\n') ? section : section + (original!.includes('\r\n') ? '\r\n' : '\n'))
      }
    } else selectInspector('')
    duplicate(!copy)
    rename(form.symbol + '_copy')
  }
  useEffect(() => {
    if (creating) return
    let live = true
    window.studio
      .source(file)
      .then((value) => {
        if (live) {
          load(value)
          change(value)
          if (link) {
            const section = sectionText(value, line)
            const original = record(section, 1)!
            const key = link.kind === 'model' ? 'model' : 'readyanim'
            const matches = original.fields.filter((f) => f.name === key)
            if (matches.length > 1) throw Error('Choose a definition with one ' + key + ' field.')
            snapshot(value)
            duplicate(true)
            rename(original.symbol + '_copy')
            change(setField(section, 1, key, link.symbol, matches[0]))
          }
        }
      })
      .catch(report)
    return () => {
      live = false
    }
  }, [file, creating, link])
  useEffect(() => {
    const el = ref.current
    if (el && original !== undefined) {
      const index = sourceText
        .replaceAll('\r\n', '\n')
        .split('\n')
        .slice(0, target - 1)
        .reduce((n, l) => n + l.length + 1, 0)
      if (isolated) el.setSelectionRange(0, 0)
      else if (!creating || tables.length || graphs.length) el.setSelectionRange(index, index)
      else el.setSelectionRange(el.value.length, el.value.length)
      el.scrollTop = (isolated ? 0 : target - 4) * 20
      el.focus()
    }
  }, [original, showSource, moving, mode])
  const changed =
    creating || pending || !!wood?.changed || (original !== undefined && (copy || text !== original))
  useEffect(() => {
    set({ sourceDirty: changed })
    return () => set({ sourceDirty: false })
  }, [changed])
  function submit(test = false) {
    if (!changed || pending || warning || original === undefined) return
    const send = test ? playDraft : review
    try {
      if (creating) send({ file, before: '', after: text, create: true })
      else if (!copy) send({ file, after: sourceText, before: original })
      else {
        if (project!.catalog[kind].some((d) => d.symbol === symbol))
          throw Error('This symbol already exists.')
        const after = isolated
          ? definitionCopy(text, 1, symbol, original)
          : original + definitionCopy(text, line, symbol).slice(text.trimEnd().length)
        send({
          file,
          before: original,
          after,
          allocate: { symbol, id: project!.nextIds[kind] },
        })
      }
    } catch (e) {
      report(e)
    }
  }
  const modelFields =
    !!inspector && inspector.groups.some((g) => g.fields.some((f) => /^model\d*$/.test(f.name)))
  const models = useMemo(
    () =>
      visual && visual.kind !== 'loc' && !modelFields
        ? []
        : project!.catalog.model.map((d) => <option key={d.symbol} value={d.symbol} />),
    [project, visual, modelFields],
  )
  if (moving) return <ScriptDialog destination={file} close={() => move(false)} />
  return (
    <>
      <div className="formatBar">
        <code className="filepath">
          {creating && 'New file · '}
          {file} • {target}
        </code>
        {hudSettings && (
          <button className="right" onClick={() => set({ panel: 'hud', modalSource: undefined, error: '' })}>
            Open HUD Designer
          </button>
        )}
        {creating && (
          <button
            className="right"
            disabled={pending}
            onClick={() => {
              set({ error: '' })
              move(true)
            }}
          >
            Change destination
          </button>
        )}
      </div>
      {(table || graph) && (
        <div className="formatBar">
          {graph && (
            <button
              disabled={!!draft}
              className={dialogue ? 'active' : ''}
              onClick={() => chooseMode('dialogue')}
            >
              <MessagesSquare />
              Dialogue
            </button>
          )}
          {table && (
            <button
              disabled={!!pendingScenes}
              className={drops ? 'active' : ''}
              onClick={() => chooseMode('drops')}
            >
              <Dices />
              Drops
            </button>
          )}
          {dialogue && (
            <select
              aria-label="Dialogue handler"
              disabled={pending}
              value={graph.sections[0].header.row + 1}
              onChange={(e) => jump(Number(e.target.value))}
            >
              {graphs.map((g) => (
                <option key={g.sections[0].header.row} value={g.sections[0].header.row + 1}>
                  [opnpc1,{g.sections[0].scene.name}] · {g.sections[0].header.row + 1}
                </option>
              ))}
            </select>
          )}
          <button
            className={drops || dialogue ? '' : 'active'}
            disabled={pending}
            onClick={() => openSource(target)}
          >
            <FileCode2 />
            Source
          </button>
          {drops && (
            <select
              className="right"
              aria-label="Drop handler"
              disabled={pending}
              value={table.line}
              onChange={(e) => jump(Number(e.target.value))}
            >
              {tables.map((t) => (
                <option key={t.line} value={t.line}>
                  {t.header} · {t.line}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {form && (
        <div className="formatBar">
          {layout && (
            <button
              className={showLayout ? 'active' : ''}
              onClick={() => {
                rawMode(false)
                chooseLayout(true)
              }}
            >
              Layout
            </button>
          )}
          {wood && (
            <button
              className={showTrees ? 'active' : ''}
              disabled={text !== original}
              onClick={() => {
                rawMode(false)
                showProgression(true)
              }}
            >
              <TreePine />
              Progression
            </button>
          )}
          {magic && (
            <button
              className={effects ? 'active' : ''}
              onClick={() => {
                rawMode(false)
                showEffects(true)
              }}
            >
              <Sparkles />
              Effects
            </button>
          )}
          {recipe && (
            <button
              className={showRecipe ? 'active' : ''}
              onClick={() => {
                rawMode(false)
                chooseRecipe(true)
              }}
            >
              <Gem />
              Recipe
            </button>
          )}
          {shop && (
            <button
              className={showShop ? 'active' : ''}
              onClick={() => {
                rawMode(false)
                chooseShop(true)
              }}
            >
              <Store />
              Shop
            </button>
          )}
          <button
            disabled={(copy && !visual) || wood?.changed}
            className={
              !raw &&
              !showLayout &&
              !effects &&
              !combat &&
              !showRecipe &&
              !showShop &&
              !showTrees &&
              !inspector
                ? 'active'
                : ''
            }
            onClick={() => {
              selectInspector('')
              chooseLayout(false)
              rawMode(false)
              showEffects(false)
              showCombat(false)
              chooseShop(false)
              chooseRecipe(false)
              showProgression(false)
            }}
          >
            <List />
            Fields
          </button>
          {layouts.length > 0 && (
            <select
              className="inspectorChoice"
              aria-label="Inspector layout"
              disabled={copy && !visual}
              value={inspector ? inspector.id : ''}
              onChange={(e) => {
                selectInspector(e.target.value)
                rawMode(false)
                showCombat(false)
              }}
            >
              <option value="">Inspectors</option>
              {layouts.map(({ manifest }) => (
                <option key={manifest.id} value={manifest.id}>
                  {manifest.name}
                </option>
              ))}
            </select>
          )}
          {npc && (
            <button
              className={combat === 'edit' && !raw ? 'active' : ''}
              onClick={() => {
                rawMode(false)
                showCombat('edit')
              }}
            >
              <Swords />
              Combat
            </button>
          )}
          {npc && (
            <button
              className={combat === 'simulate' && !raw ? 'active' : ''}
              onClick={() => {
                rawMode(false)
                showCombat('simulate')
              }}
            >
              <Dices />
              Simulate
            </button>
          )}
          <button
            disabled={(copy && !visual) || (wood?.changed && !!wood.warning)}
            className={raw ? 'active' : ''}
            onClick={() => rawMode(true)}
          >
            <FileCode2 />
            Source
          </button>
          {wood?.changed && raw && <small>Read-only · Return to Progression to edit</small>}
          {(!raw || isolated) && ['npc', 'loc', 'obj'].includes(kind) && (
            <button className={'right ' + (copy ? 'active' : '')} onClick={toggleCopy}>
              <Copy />
              {copy ? 'Cancel copy' : 'Duplicate'}
            </button>
          )}
        </div>
      )}
      {visual && (
        <div className="npcMode">
          {copy ? (
            <>
              <strong>Creating a copy</strong>
              <label>
                New symbol · ID {project!.nextIds[kind]}
                <input aria-label="New symbol" value={symbol} onChange={(e) => rename(e.target.value)} />
              </label>
              {raw && <small>Editing the copy body only</small>}
            </>
          ) : (
            <>
              <strong>Editing shared {noun}</strong> Changes affect every {npc ? 'spawn' : 'use'} of [
              {visual.symbol}].
            </>
          )}
        </div>
      )}
      {dialogue ? (
        <DialogueEditor
          key={graph.sections[0].header.row}
          graph={graph}
          draft={pendingScenes}
          update={editScenes}
          source={openSource}
          apply={() => {
            try {
              change(editDialogue(text, graph, pendingScenes!))
              jump(graph.sections[0].header.row + 1)
              editScenes(undefined)
            } catch (e) {
              report(e)
            }
          }}
        />
      ) : drops ? (
        <DropEditor
          key={table.line}
          table={table}
          items={project!.itemIndex!.symbols.get('obj')!}
          draft={draft}
          update={update}
          source={openSource}
          apply={() => {
            try {
              change(editDrops(text, table, draft!, project!.itemIndex!.symbols.get('obj')!))
              update(undefined)
            } catch (e) {
              report(e)
            }
          }}
        />
      ) : showLayout ? (
        <InterfaceEditor layout={layout} text={text} change={change} line={target} jump={jump} />
      ) : showSource ? (
        <textarea
          className="code"
          aria-label="Source"
          spellCheck={false}
          ref={ref}
          wrap="off"
          value={sourceText.slice(bodyStart)}
          readOnly={hudSettings || !!wood?.changed}
          onSelect={(e) =>
            cursor(e.currentTarget.value.slice(0, e.currentTarget.selectionStart).split('\n').length)
          }
          onChange={(e) => {
            const value = e.target.value
            rawMode(true)
            change(
              text.slice(0, bodyStart) +
                (original?.includes('\r\n') ? value.replaceAll('\n', '\r\n') : value),
            )
          }}
        />
      ) : showTrees && tree ? (
        <ProgressionEditor
          methods={methods}
          selected={tree}
          draft={wood}
          inputs={trainingInputs}
          calculate={calculate}
          edit={editTree}
          select={({ row }, source) => {
            if (row.file !== file) {
              load(undefined)
              change('')
            }
            if (row.file !== file || row.line !== line) {
              editTree({})
              set({ modalSource: { file: row.file, line: row.line } })
            }
            jump(row.line)
            rawMode(source)
          }}
        />
      ) : effects ? (
        magic.spell ? (
          <SpellEditor spell={magic.spell} text={text} change={change} />
        ) : (
          <p>{magic.reason}</p>
        )
      ) : showRecipe && recipe ? (
        <RecipeEditor recipe={recipe} text={text} change={change} />
      ) : showShop && shop ? (
        <ShopEditor stock={shop} text={text} line={currentLine} symbol={form.symbol} change={change} />
      ) : inspector ? (
        <div className="fields extensionFields">
          <strong>
            {inspector.name} · [{form.symbol}]
          </strong>
          {inspector.groups.map((group, index) => (
            <fieldset key={index}>
              <legend>{group.name}</legend>
              {group.fields.map(({ name }) => {
                const rows = form.fields.filter((f) => f.name === name)
                if (!rows.length)
                  return (
                    <p key={name}>
                      <code>{name}</code> · Missing from this definition
                    </p>
                  )
                return rows.map((field, i) => (
                  <EditorField
                    key={field.line}
                    field={field}
                    occurrence={rows.length > 1 ? i + 1 : undefined}
                    change={(value) => change(fieldUpdate(text, field, value))}
                  />
                ))
              })}
            </fieldset>
          ))}
          {modelFields && <datalist id="model-names">{models}</datalist>}
        </div>
      ) : item ? (
        <ItemEditor
          original={item}
          symbol={copy ? symbol : form.symbol}
          text={text}
          line={currentLine}
          fields={form.fields}
          baseline={baseline}
          issues={issues}
          change={change}
        />
      ) : npc && combat === 'simulate' ? (
        <Simulator
          project={project!}
          saved={npc}
          text={text}
          line={currentLine}
          settings={settings}
          update={configure}
        />
      ) : npc && combat ? (
        <CombatEditor
          original={npc}
          symbol={copy ? symbol : form.symbol}
          text={text}
          line={currentLine}
          fields={form.fields}
          baseline={baseline}
          issues={issues}
          change={change}
        />
      ) : npc ? (
        <NpcEditor
          original={npc}
          symbol={copy ? symbol : form.symbol}
          text={text}
          line={currentLine}
          fields={form.fields}
          change={change}
        />
      ) : (
        <div className="fields">
          {copy && !visual ? (
            <label>
              New symbol · ID {project!.nextIds[kind]}
              <input aria-label="New symbol" value={symbol} onChange={(e) => rename(e.target.value)} />
            </label>
          ) : (
            <strong>[{form.symbol}]</strong>
          )}
          {form.fields.map((field) => (
            <EditorField
              key={field.line}
              field={field}
              change={(value) => change(fieldUpdate(text, field, value))}
            />
          ))}
          {form.fields.some((f) => /^model\d*$/.test(f.name)) && (
            <datalist id="model-names">{models}</datalist>
          )}
        </div>
      )}
      {warning && (
        <div className="npcWarning" role="alert">
          {warning}
        </div>
      )}
      <footer>
        {project?.canPlay && (
          <SourcePlay
            file={file}
            text={sourceText}
            line={showSource && !dialogue && !drops ? cursorLine : undefined}
            changed={changed}
            disabled={pending || !!warning || original === undefined}
            onDraft={() => submit(true)}
          />
        )}
        <button
          onClick={() => {
            if (!changed || confirm('Discard source edits?'))
              set({ panel: null, review: undefined, modalSource: undefined, error: '' })
          }}
        >
          Close
        </button>
        <button className="primary" disabled={!changed || pending || !!warning} onClick={() => submit()}>
          Review changes
        </button>
      </footer>
    </>
  )
}
