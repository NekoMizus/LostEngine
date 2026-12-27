import { useState, useEffect } from 'react'
import { Puzzle, Trash2, Plus } from 'lucide-react'
import type { Extensions } from '../core/extensions.ts'
import { task, report } from '../core/store.ts'

export function useExtensions(load = true) {
  const [list, update] = useState<Extensions>({ entries: [], warnings: [] })
  useEffect(() => {
    if (!load) return
    let live = true
    window.studio.extensions().then(
      (items) => {
        if (live) update(items)
      },
      (e) => {
        if (live) report(e)
      },
    )
    return () => {
      live = false
    }
  }, [load])
  return [list, update] as const
}

export function ExtensionManager({ revision }: { revision: number }) {
  const [list, update] = useExtensions()
  return (
    <>
      <div className="teamRow">
        <span>Group existing NPC and item fields with local JSON layouts.</span>
        <button
          className="primary right"
          onClick={() =>
            task('Checking extension', async () => {
              const result = await window.studio.installExtension()
              if (result) update(result)
            })
          }
        >
          <Plus />
          Install extension
        </button>
      </div>
      <div className="teamScroll">
        {list.warnings.map((w) => (
          <p className="teamError" key={w}>
            {w}
          </p>
        ))}
        {!list.entries.length && (
          <p>
            No inspectors installed. Try <code>examples/extensions/npc-stats.json</code> with revision 289.
          </p>
        )}
        {list.entries.map(({ enabled, manifest }) => {
          const { id, name, target, revisions } = manifest
          function edit(kind: 'remove' | 'enable' | 'disable') {
            if (kind === 'remove' && !confirm('Remove ' + name + ' from this editor?')) return
            task('Updating extensions', async () => update(await window.studio.editExtension({ kind, id })))
          }
          return (
            <article className="extensionEntry teamRow" key={id}>
              <Puzzle />
              <div>
                <strong>{name}</strong> · {target === 'npc' ? 'NPC' : 'Item'} ·{' '}
                {enabled ? 'Enabled' : 'Disabled'}
                <p>
                  {id} · {revisions.join(', ')}
                  {!revisions.includes(revision) && ' · Unavailable on this revision'}
                </p>
                <small>{manifest.groups.map((g) => g.name).join(' · ')}</small>
              </div>
              <button className="right" onClick={() => edit(enabled ? 'disable' : 'enable')}>
                {enabled ? 'Disable' : 'Enable'}
              </button>
              <button className="danger" onClick={() => edit('remove')}>
                <Trash2 />
                Remove
              </button>
            </article>
          )
        })}
      </div>
      <p>
        Open a matching definition and choose its inspector beside Fields. Removing a layout leaves Content
        unchanged.
      </p>
    </>
  )
}
