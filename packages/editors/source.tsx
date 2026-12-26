import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, FileCode2, List } from 'lucide-react'
import { definitionCopy, fieldUpdate, record, type Field } from '../formats/records.ts'
import type { ScriptOptions } from '../core/api.ts'
import { scriptFilename, scriptTemplate } from '../core/script.ts'
import { useStudio, dirty, report, review, set, task } from '../core/store.ts'

function EditorField({ field, change }: { field: Field; change: (v: string) => void }) {
  const { name, value } = field
  const opts = ['yes', 'no'].includes(value)
    ? ['yes', 'no']
    : ['true', 'false'].includes(value)
      ? ['true', 'false']
      : null
  const list = /^model\d*$/.test(name) ? 'model-names' : undefined
  return (
    <label>
      <code>{name}</code>
      {opts ? (
        <select value={value} onChange={(e) => change(e.target.value)}>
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
  const [procedure, toggle] = useState(false)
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
      } else set({ panel: 'source', modalSource: { file: draft.file, line: 1, initial: draft.after } })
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
            <select
              value={procedure ? 'procedure' : 'blank'}
              onChange={(e) => toggle(e.target.value === 'procedure')}
            >
              <option value="blank">Blank</option>
              <option value="procedure">Named procedure</option>
            </select>
          </label>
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
  const { file, line, initial } = modalSource!
  const creating = initial !== undefined
  const [moving, move] = useState(false)
  const [original, load] = useState<string | undefined>(creating ? '' : undefined),
    [text, change] = useState(initial ?? '')
  const [symbol, rename] = useState(''),
    [copy, duplicate] = useState(false),
    [raw, rawMode] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const kind = file.split('.').at(-1)!
  const form = useMemo(
    () => (/\.(rs2|constant)$/.test(file) ? undefined : record(text, line)),
    [text, file, line],
  )
  const showSource = raw || !form
  useEffect(() => {
    if (creating) return
    let live = true
    window.studio
      .source(file)
      .then((value) => {
        if (live) {
          load(value)
          change(value)
        }
      })
      .catch(report)
    return () => {
      live = false
    }
  }, [file, creating])
  useEffect(() => {
    const el = ref.current
    if (el && original !== undefined) {
      const index = original
        .replaceAll('\r\n', '\n')
        .split('\n')
        .slice(0, line - 1)
        .reduce((n, l) => n + l.length + 1, 0)
      if (!creating) el.setSelectionRange(index, index)
      else el.setSelectionRange(el.value.length, el.value.length)
      el.scrollTop = (line - 4) * 20
      el.focus()
    }
  }, [original, showSource, moving])
  const changed = creating || (original !== undefined && (copy || text !== original))
  useEffect(() => {
    set({ sourceDirty: changed })
    return () => set({ sourceDirty: false })
  }, [changed])
  function submit() {
    if (!changed || original === undefined) return
    try {
      if (creating) review({ file, before: '', after: text, create: true })
      else if (!copy) review({ file, after: text, before: original })
      else {
        if (project!.catalog[kind].some((d) => d.symbol === symbol))
          throw Error('This symbol already exists.')
        const appended = definitionCopy(text, line, symbol).slice(text.trimEnd().length)
        review({
          file,
          before: original,
          after: original + appended,
          allocate: { symbol, id: project!.nextIds[kind] },
        })
      }
    } catch (e) {
      report(e)
    }
  }
  const models = useMemo(
    () => project!.catalog.model.map((d) => <option key={d.symbol} value={d.symbol} />),
    [project],
  )
  if (moving) return <ScriptDialog destination={file} close={() => move(false)} />
  return (
    <>
      <div className="formatBar">
        <code className="filepath">
          {creating && 'New file · '}
          {file} • {line}
        </code>
        {creating && (
          <button
            className="right"
            onClick={() => {
              set({ error: '' })
              move(true)
            }}
          >
            Change destination
          </button>
        )}
      </div>
      {form && (
        <div className="formatBar">
          <button disabled={copy} className={!raw ? 'active' : ''} onClick={() => rawMode(false)}>
            <List />
            Fields
          </button>
          <button disabled={copy} className={raw ? 'active' : ''} onClick={() => rawMode(true)}>
            <FileCode2 />
            Source
          </button>
          {!raw && ['npc', 'loc', 'obj'].includes(kind) && (
            <button
              className={'right ' + (copy ? 'active' : '')}
              onClick={() => {
                duplicate(!copy)
                rename(form.symbol + '_copy')
              }}
            >
              <Copy />
              {copy ? 'Cancel copy' : 'Duplicate'}
            </button>
          )}
        </div>
      )}
      {showSource ? (
        <textarea
          className="code"
          aria-label="Source"
          spellCheck={false}
          ref={ref}
          wrap="off"
          value={text}
          onChange={(e) => {
            const value = e.target.value
            rawMode(true)
            change(original?.includes('\r\n') ? value.replaceAll('\n', '\r\n') : value)
          }}
        />
      ) : (
        <div className="fields">
          {copy ? (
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
      <footer>
        <button
          onClick={() => {
            if (!changed || confirm('Discard source edits?'))
              set({ panel: null, review: undefined, modalSource: undefined, error: '' })
          }}
        >
          Close
        </button>
        <button className="primary" disabled={!changed} onClick={submit}>
          Review changes
        </button>
      </footer>
    </>
  )
}
