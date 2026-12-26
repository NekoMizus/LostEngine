import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Copy, Pencil, Trash2, Stamp } from 'lucide-react'
import {
  captureDesign,
  layerLabels,
  prefabCatalog,
  resolveDesign,
  type Design,
  type Library,
  type PrefabChange,
} from '../core/prefabs.ts'
import { get, set, useStudio, startArea, report } from '../core/store.ts'
import { IconButton } from '../ui/widgets.tsx'
import type { AreaLayers } from '../core/tools.ts'

export function savePrefab() {
  const { rectangle, areaLayers, project } = get()
  if (!rectangle || !project) return
  try {
    const design = captureDesign(rectangle, areaLayers, prefabCatalog(project.catalog))
    set({ browserTab: 'Prefabs', prefabAction: { kind: 'create', name: '', design }, error: '' })
  } catch (e) {
    report(e)
  }
}

type Index = ReturnType<typeof prefabCatalog>
function Thumbnail({ design: d, index }: { design: Design; index: Index }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    const scale = 144 / Math.max(d.width, d.length)
    ctx.reset()
    ctx.translate((160 - scale * d.width) / 2, (160 + scale * d.length) / 2)
    ctx.scale(scale, -scale)
    d.cells.forEach((c, i) => {
      const x = Math.floor(i / d.length),
        z = i % d.length
      const name = c.floor?.overlay ?? c.floor?.underlay
      const colour = name ? Number(index.flo.names.get(name)?.fields.colour) : NaN
      ctx.fillStyle = Number.isInteger(colour)
        ? '#' + (colour & 0xffffff).toString(16).padStart(6, '0')
        : '#414957'
      ctx.fillRect(x, z, 1, 1)
      if (c.blocked) {
        ctx.fillStyle = '#ff705788'
        ctx.fillRect(x, z, 1, 1)
      }
    })
    ctx.fillStyle = '#ffda9d'
    for (const loc of d.locs) ctx.fillRect(loc.x + 0.12, loc.z + 0.12, 0.76, 0.76)
    d.cells.forEach((c, i) => {
      const x = Math.floor(i / d.length),
        z = i % d.length
      if (c.npcs?.length) {
        ctx.fillStyle = '#66ffbe'
        ctx.fillRect(x + 0.1, z + 0.3, 0.4, 0.4)
      }
      if (c.items?.length) {
        ctx.fillStyle = '#90cdff'
        ctx.fillRect(x + 0.5, z + 0.3, 0.4, 0.4)
      }
    })
    ctx.translate(d.pivot.x + 0.5, d.pivot.z + 0.5)
    ctx.rotate(Math.PI / 4)
    ctx.strokeStyle = '#142638'
    ctx.lineWidth = 4 / scale
    ctx.strokeRect(-6 / scale, -6 / scale, 12 / scale, 12 / scale)
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 2 / scale
    ctx.strokeRect(-6 / scale, -6 / scale, 12 / scale, 12 / scale)
  }, [d, index])
  return <canvas ref={ref} width={160} height={160} aria-label="Top-down prefab preview" role="img" />
}

function copyName(library: Library, name: string) {
  const names = new Set(library.entries.map((p) => p.name.toLowerCase()))
  for (let i = 1; ; i++) {
    const suffix = i === 1 ? ' copy' : ' copy ' + i
    const candidate = name.slice(0, 80 - suffix.length) + suffix
    if (!names.has(candidate.toLowerCase())) return candidate
  }
}

function EditPrefab({
  action,
  original,
  done,
}: {
  action: PrefabChange
  original?: string
  done: (value: Library) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, rename] = useState(action.kind === 'delete' ? '' : action.name)
  const [saving, busy] = useState(false)
  const [error, fail] = useState('')
  const label = { create: 'Save', rename: 'Rename', duplicate: 'Duplicate', delete: 'Delete' }[action.kind]
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('input')?.select()
    return () => el.close()
  }, [])
  function cancel() {
    if (!saving) set({ prefabAction: undefined })
  }
  async function submit() {
    if (saving) return
    busy(true)
    try {
      const library = await window.studio.editPrefab(action.kind === 'delete' ? action : { ...action, name })
      if (get().prefabAction === action) done(library)
    } catch (e) {
      fail((e as Error).message.replace(/^.*Error: /, ''))
      busy(false)
    }
  }
  return (
    <dialog
      className="prefabDialog"
      aria-label={label + ' prefab'}
      ref={dialog}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <form
        className="modal"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <header>{label} prefab</header>
        {action.kind === 'delete' ? (
          <div>Delete “{original}” from this library? Placed copies will stay on the map.</div>
        ) : (
          <label>
            Prefab name
            <input
              value={name}
              maxLength={80}
              required
              disabled={saving}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" disabled={saving} onClick={cancel}>
            Cancel
          </button>
          <button
            className={action.kind === 'delete' ? 'danger' : 'primary'}
            disabled={saving || (action.kind !== 'delete' && !name.trim())}
          >
            {label}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

export function Prefabs({ query, search }: { query: string; search: (value: string) => void }) {
  const { project, map, selection, prefabAction } = useStudio()
  const [library, update] = useState<Library>()
  const [failure, fail] = useState('')
  const index = useMemo(() => prefabCatalog(project!.catalog), [project])
  useEffect(() => {
    let live = true
    window.studio
      .listPrefabs()
      .then((value) => {
        if (live) update(value)
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [project])
  const level = selection.level
  const entries = useMemo(
    () =>
      library?.entries
        .filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))
        .map((p) => {
          try {
            const stamp = resolveDesign(p.design, index, map, { level, x: 0, z: 0 })
            return { ...p, stamp }
          } catch (e) {
            return { ...p, error: (e as Error).message }
          }
        }),
    [index, library, query, map, level],
  )
  function done(value: Library) {
    update(value)
    fail('')
    search('')
    set({ prefabAction: undefined })
  }
  return (
    <div className="prefabList">
      {prefabAction && (
        <EditPrefab
          action={prefabAction}
          original={
            prefabAction.kind === 'delete'
              ? library?.entries.find((p) => p.id === prefabAction.id)?.name
              : undefined
          }
          done={done}
        />
      )}
      {failure && (
        <p className="danger" role="alert">
          Cannot open prefabs. {failure}
        </p>
      )}
      {!failure && !library && <p>Loading prefabs…</p>}
      {library?.warnings.map((warning, i) => (
        <p key={i} className="danger" role="alert">
          {warning}
        </p>
      ))}
      {library && !entries?.length && (
        <p>
          {library.entries.length
            ? 'No matching prefabs'
            : 'Drag a rectangle with Area, then choose Save prefab.'}
        </p>
      )}
      {library &&
        entries?.map((p) => {
          const { id, name, design } = p
          const labels = (Object.keys(layerLabels) as (keyof AreaLayers)[])
            .filter((k) => design.layers[k])
            .map((k) => layerLabels[k])
          return (
            <article key={id} aria-label={name}>
              <Thumbnail design={design} index={index} />
              <div>
                <strong>{name}</strong>
                <small>
                  {design.width}×{design.length} · {labels.join(' · ')}
                </small>
                {'error' in p && <small className="danger">{p.error}</small>}
                <div className="prefabButtons">
                  <button
                    className="primary"
                    disabled={!('stamp' in p)}
                    onClick={() => {
                      if ('stamp' in p) {
                        startArea()
                        set({ areaPreview: p.stamp })
                      }
                    }}
                  >
                    <Stamp />
                    Place
                  </button>
                  <IconButton
                    title="Rename prefab"
                    click={() => set({ prefabAction: { kind: 'rename', id, name } })}
                  >
                    <Pencil />
                  </IconButton>
                  <IconButton
                    title="Duplicate prefab"
                    click={() =>
                      set({ prefabAction: { kind: 'duplicate', id, name: copyName(library, name) } })
                    }
                  >
                    <Copy />
                  </IconButton>
                  <IconButton
                    title="Delete prefab"
                    click={() => set({ prefabAction: { kind: 'delete', id } })}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              </div>
            </article>
          )
        })}
    </div>
  )
}
