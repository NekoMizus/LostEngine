import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, FileCode2, List } from 'lucide-react'
import { definitionCopy, fieldUpdate, record, type Field } from '../formats/records.ts'
import { useStudio, report, review, set } from '../core/store.ts'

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
export function SourceEditor() {
  const { modalSource, project } = useStudio()
  const { file, line } = modalSource!
  const [original, load] = useState<string>(),
    [text, change] = useState('')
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
  }, [file])
  useEffect(() => {
    const el = ref.current
    if (el && original) {
      const index = original
        .replaceAll('\r\n', '\n')
        .split('\n')
        .slice(0, line - 1)
        .reduce((n, l) => n + l.length + 1, 0)
      el.setSelectionRange(index, index)
      el.scrollTop = (line - 4) * 20
      el.focus()
    }
  }, [original, showSource])
  const changed = original !== undefined && (copy || text !== original)
  useEffect(() => {
    window.studio.dirty(changed)
    return () => window.studio.dirty(false)
  }, [changed])
  function submit() {
    if (!changed || !original) return
    try {
      if (!copy) review({ file, after: text, before: original })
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
  return (
    <>
      <code className="filepath">
        {file} • {line}
      </code>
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
            if (!changed || confirm('Discard source edits?')) set({ panel: null, review: undefined })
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
