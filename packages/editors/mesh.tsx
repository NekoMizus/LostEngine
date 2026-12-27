import { useMemo, useState } from 'react'
import { FileUp, Undo2 } from 'lucide-react'
import { Preview } from '../ui/widgets.tsx'
import { report, task, leaveArt } from '../core/store.ts'
import { hsl, hsl15 } from '../renderer/assets.ts'
import { editableMesh, editMesh, objDefaults, parseObj, type Mesh, type Selection } from '../formats/mesh.ts'
import type { Definition } from '../formats/definitions.ts'
import { ArtStage } from './art-stage.tsx'
import { ArtList, ReviewButton, SymbolInput, proposedSymbol, useDraft, type ArtProps } from './art-shared.tsx'

function ColorControl({ color, change }: { color: number; change: (v: number) => void }) {
  return (
    <label className="artField">
      Face color · HSL
      <span className="artRow">
        <input
          type="color"
          aria-label="Face color"
          value={'#' + hsl(color).getHexString()}
          onChange={(e) => {
            const c = parseInt(e.target.value.slice(1), 16)
            change(hsl15(((c >> 19) << 10) | (((c >> 11) & 31) << 5) | ((c >> 3) & 31)))
          }}
        />
        <input
          type="number"
          aria-label="Face HSL"
          min={0}
          max={65535}
          value={color}
          onChange={(e) => {
            if (e.target.validity.valid) change(Number(e.target.value))
          }}
        />
      </span>
    </label>
  )
}

function Stats({ mesh }: { mesh: Mesh }) {
  const size = [0, 1, 2].map((k) => {
    const values = mesh.vertices.map((v) => v[k])
    return Math.max(...values) - Math.min(...values)
  })
  return (
    <div className="artStats">
      <strong>
        {mesh.vertices.length} vertices · {mesh.faces.length} faces
      </strong>
      <small>X × Y × Z &nbsp; {size.join(' × ')} units</small>
      {Math.max(...size) > 750 && (
        <small className="danger">Large meshes can exceed the client depth buffer.</small>
      )}
    </div>
  )
}

function ImportModel() {
  const [text, load] = useState(''),
    [name, file] = useState(''),
    [symbol, rename] = useState('')
  const [options, update] = useState(objDefaults)
  const result = useMemo(() => {
    if (!text) return {}
    try {
      return { mesh: parseObj(text, options) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [text, options])
  useDraft(!!text)
  function pick() {
    if (text && !leaveArt()) return
    void task('Reading OBJ', async () => {
      const asset = await window.studio.pickAsset('obj')
      if (asset?.kind !== 'obj') return
      if (!asset.text.trim()) throw Error('Empty OBJ.')
      load(asset.text)
      file(asset.name + '.obj')
      rename(proposedSymbol(asset.name))
    })
  }
  return (
    <div className="artColumns two">
      {result.mesh ? (
        <ArtStage subject={{ mesh: result.mesh }} />
      ) : (
        <div className="artEmpty">
          <BoxGuide />
          {result.error && (
            <p role="alert" className="danger">
              {result.error}
            </p>
          )}
        </div>
      )}
      <div className="artFields">
        <strong>Static model</strong>
        <button className="artAction" onClick={pick}>
          <FileUp />
          {name ? 'Choose another OBJ' : 'Choose OBJ'}
        </button>
        {name && <code>{name}</code>}
        <SymbolInput value={symbol} change={rename} />
        <label className="artField">
          OBJ up axis
          <select
            value={options.up}
            onChange={(e) => update({ ...options, up: e.target.value as 'Y' | 'Z' })}
          >
            <option value="Y">Y up · flip Z</option>
            <option value="Z">Z up · swap Y and Z</option>
          </select>
        </label>
        <label className="artField">
          Units per OBJ unit
          <input
            type="number"
            min={0.001}
            step="any"
            value={options.scale || ''}
            onChange={(e) => update({ ...options, scale: Number(e.target.value) })}
          />
        </label>
        <label className="artRow">
          <input
            type="checkbox"
            checked={options.ground}
            onChange={(e) => update({ ...options, ground: e.target.checked })}
          />
          Center base on tile
        </label>
        <label className="artRow">
          <input
            type="checkbox"
            checked={options.reverse}
            onChange={(e) => update({ ...options, reverse: e.target.checked })}
          />
          Reverse winding
        </label>
        <ColorControl color={options.colour} change={(colour) => update({ ...options, colour })} />
        {result.mesh && <Stats mesh={result.mesh} />}
        <small>Only visible front faces are drawn. Positions snap to whole legacy units.</small>
        <ReviewButton draft={result.mesh ? { kind: 'import', symbol, text, options } : undefined} />
      </div>
    </div>
  )
}

function BoxGuide() {
  return (
    <>
      <FileUp />
      <strong>Import a Wavefront OBJ</strong>
      <p>Export triangular faces. All faces share one color. Materials, normals and UVs are ignored.</p>
    </>
  )
}

function EditMesh({ def, initial }: { def: Definition; initial: Mesh }) {
  const [mesh, setMesh] = useState(initial)
  const [undo, history] = useState<Mesh[]>([])
  const [symbol, rename] = useState(proposedSymbol(def.symbol.slice(0, 35) + '_copy'))
  const [selection, pick] = useState<Selection>({ kind: 'vertex', index: 0 })
  const [axis, setAxis] = useState(1),
    [delta, move] = useState(8),
    [snap, step] = useState(1)
  const [color, paint] = useState(initial.faces[0].colour)
  const face = selection.kind === 'face' ? mesh.faces[selection.index] : undefined
  const points = face ? [face.a, face.b, face.c] : [selection.index]
  useDraft(mesh !== initial || symbol !== proposedSymbol(def.symbol.slice(0, 35) + '_copy'))
  function apply(edit: Parameters<typeof editMesh>[2]) {
    try {
      const next = editMesh(mesh, selection, edit)
      history([...undo.slice(-49), mesh])
      setMesh(next)
    } catch (e) {
      report(e)
    }
  }
  function select(kind: Selection['kind'], index: number) {
    pick({ kind, index })
    if (kind === 'face') paint(mesh.faces[index].colour)
  }
  return (
    <>
      <ArtStage subject={{ mesh, selection }} select={(i) => select(selection.kind, i)} />
      <div className="artFields">
        <strong>{def.symbol}</strong>
        <Stats mesh={mesh} />
        <div className="artRow">
          {(['vertex', 'face'] as const).map((kind) => (
            <button
              key={kind}
              className={kind === selection.kind ? 'active' : ''}
              onClick={() => select(kind, 0)}
            >
              {kind === 'vertex' ? 'Vertex' : 'Face'}
            </button>
          ))}
          <button
            className="right"
            disabled={!undo.length}
            onClick={() => {
              const previous = undo.at(-1)!
              setMesh(previous)
              if (selection.kind === 'face') paint(previous.faces[selection.index].colour)
              history(undo.slice(0, -1))
            }}
          >
            <Undo2 />
            Undo
          </button>
        </div>
        <label className="artField">
          Selected {selection.kind}
          <select
            aria-label={'Selected ' + selection.kind}
            value={selection.index}
            onChange={(e) => select(selection.kind, Number(e.target.value))}
          >
            {(face ? mesh.faces : mesh.vertices).map((_, i) => (
              <option key={i} value={i}>
                #{i}
              </option>
            ))}
          </select>
        </label>
        <div className="artCoords">
          {points.map((i) => (
            <code key={i}>
              #{i} · {mesh.vertices[i].map((v, k) => 'XYZ'[k] + ' ' + v).join(' · ')}
            </code>
          ))}
        </div>
        <div className="artRow">
          <label className="artField">
            Axis
            <select value={axis} onChange={(e) => setAxis(+e.target.value)}>
              {['X', 'Y', 'Z'].map((a, i) => (
                <option key={a} value={i}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="artField">
            Delta
            <input type="number" value={delta} onChange={(e) => move(+e.target.value)} />
          </label>
          <label className="artField">
            Snap
            <select value={snap} onChange={(e) => step(+e.target.value)}>
              {[1, 2, 4, 8, 16, 32, 64, 128].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <button
          className="artAction"
          disabled={!Math.round(delta / snap)}
          onClick={() => apply({ axis, delta, snap })}
        >
          Move {selection.kind} · {Math.round(delta / snap) * snap}{' '}
          {Math.abs(delta) === 1 && snap === 1 ? 'unit' : 'units'}
        </button>
        {face && (
          <>
            <ColorControl color={color} change={paint} />
            <button
              className="artAction"
              disabled={face.colour === color}
              onClick={() => apply({ colour: color })}
            >
              Recolor face
            </button>
          </>
        )}
        <SymbolInput value={symbol} change={rename} />
        <small>Save a separate OB2. Shared vertices move adjoining faces.</small>
        <ReviewButton draft={{ kind: 'mesh', symbol, mesh, from: def.symbol }} />
      </div>
    </>
  )
}

export function MeshEditor({ project, selection }: ArtProps) {
  const models = project.catalog.model
  const [active, select] = useState(
    () =>
      models.find((d) => d.symbol === selection.symbol) ??
      models.find((d) => {
        try {
          editableMesh(project.models[d.symbol])
          return true
        } catch {
          return false
        }
      }) ??
      models[0],
  )
  const result = useMemo(() => {
    if (!active) return {}
    try {
      return { mesh: editableMesh(project.models[active.symbol]) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [active, project])
  if (selection.tool === 'import') return <ImportModel />
  return (
    <div className="artColumns">
      <ArtList
        title="models"
        items={models}
        active={active}
        select={select}
        describe={(d) => d.symbol + ' ' + d.id}
        render={(d) => (
          <>
            <span className="ellipsis">{d.symbol}</span>
            <small>Model {d.id}</small>
          </>
        )}
      />
      {active &&
        (result.mesh ? (
          <EditMesh def={active} initial={result.mesh} key={active.symbol} />
        ) : (
          <>
            <div className="artEmpty">
              <Preview def={active} large />
            </div>
            <div className="artFields">
              <strong>{active.symbol}</strong>
              <p className="danger">{result.error}</p>
              <p>Choose a static, untextured mesh or import an OBJ.</p>
            </div>
          </>
        ))}
    </div>
  )
}
