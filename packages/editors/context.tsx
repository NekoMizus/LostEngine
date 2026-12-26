import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Mountain,
  Package,
  Shield,
  TreePine,
  Users,
} from 'lucide-react'
import {
  activeLayer,
  pendingName,
  choose,
  edit,
  get,
  go,
  local,
  notice,
  paintCollision,
  inspectEdge,
  set,
  world,
  type EditableLayer,
} from '../core/store.ts'
import { label, type Definition } from '../formats/definitions.ts'
import { key, squareName, type Placement } from '../formats/map.ts'
import type { ContextHit } from '../renderer/scene.ts'
import type { Assets } from '../renderer/assets.ts'

type Catalog = Pick<Assets, 'definitions' | 'floors'>
type Action = [string, () => void]
type Target = {
  layer: EditableLayer
  name: string
  detail: string
  actions: Action[]
}
const icons = {
  Terrain: Mountain,
  Scenery: TreePine,
  'NPC spawns': Users,
  'Ground items': Package,
  Collision: Shield,
}

function sample(d: Definition, loc?: Placement) {
  choose(d, loc)
  set({ size: 1 })
}

// Actions capture a specific placement or tile. None of them use the current selection as a target.
function contextTargets(hit: ContextHit, assets: Catalog) {
  const s = get()
  const p = hit.point,
    map = squareName(p.x, p.z),
    at = local(p)
  const square = s.region[map]
  if (!square || p.level !== s.selection.level) return []
  const tile = square.land.get(key(at))
  const targets: Target[] = []
  const editable = s.map === map
  if (s.layers.has('Scenery')) {
    // Include stacks both under the cursor and at the anchors of tall or multi-tile models.
    const anchors = new Map<string, Set<number>>()
    function add(name: string, k: number) {
      const keys = anchors.get(name) ?? new Set<number>()
      keys.add(k)
      anchors.set(name, keys)
    }
    for (const item of hit.scenery) if (item.loc.level === p.level) add(item.map, key(item.loc))
    add(map, key(at))
    for (const [name, keys] of anchors) {
      for (const loc of s.region[name].locs) {
        if (!keys.has(key(loc))) continue
        const pos = world(loc, name)
        const d = assets.definitions.get(loc.id)
        const actions: Action[] = [
          ['Select and inspect', () => void go(pos, false)],
          ['Frame scenery', () => void go(pos)],
        ]
        if (d) actions.push(['Sample scenery', () => sample(d, loc)])
        if (name === s.map) {
          const turn = (delta: number) =>
            edit({ kind: 'loc', before: loc, after: { ...loc, angle: (loc.angle + delta + 4) % 4 } })
          actions.push(
            ['Move', () => set({ selection: pos, selected: undefined, tool: 'Move', angle: 0 })],
            ['Rotate left', () => turn(-1)],
            ['Rotate right', () => turn(1)],
            [
              'Copy',
              () => {
                set({ clipboard: [loc] })
                notice('Copied ' + label(d))
              },
            ],
            [
              'Delete placement',
              () => edit({ kind: 'loc', before: loc }, { x: pos.x, z: pos.z, level: pos.level }),
            ],
          )
        }
        const where = pos.x === p.x && pos.z === p.z ? '' : ' · ' + pos.x + ', ' + pos.z
        targets.push({
          layer: 'Scenery',
          name: label(d),
          detail: 'ID ' + loc.id + ' · Row ' + loc.line + where,
          actions,
        })
      }
    }
  }
  for (const [layer, type, entries] of [
    ['NPC spawns', 'NPC', square.npcs.get(key(at))?.map((id) => ({ id, count: 1 }))],
    ['Ground items', 'OBJ', square.objects.get(key(at))],
  ] as const) {
    if (!s.layers.has(layer) || !entries) continue
    for (const entry of entries) {
      const d = s.project?.catalog[type.toLowerCase()]?.find((d) => d.id === entry.id)
      const actions: Action[] = []
      if (d)
        actions.push(
          [
            'Inspect definition',
            () => set({ selected: d, tool: 'Select', ...(editable ? { selection: p } : {}) }),
          ],
          ['Sample ' + (type === 'NPC' ? 'NPC' : 'item'), () => sample(d)],
        )
      if (editable)
        actions.push(['Remove spawn', () => edit({ kind: 'spawn', type, at, ...entry, remove: true }, p)])
      else actions.push(['Select tile', () => void go(p, false)])
      targets.push({
        layer,
        name:
          ((type === 'NPC' && pendingName(entry.id)) || label(d)) +
          (type === 'OBJ' ? ' ×' + entry.count : ''),
        detail: layer + ' · ID ' + entry.id,
        actions,
      })
    }
  }
  if (s.layers.has('Terrain')) {
    const actions: Action[] = [
      ['Inspect tile', () => void go(p, false)],
      ['Frame tile', () => void go(p)],
    ]
    for (const [field, name] of [
      ['u', 'underlay'],
      ['o', 'overlay'],
    ] as const) {
      const floor = tile && assets.floors.get(tile[field])
      if (floor) actions.push(['Sample ' + name, () => sample(floor)])
    }
    targets.push({ layer: 'Terrain', name: 'Terrain', detail: map, actions })
  }
  if (s.layers.has('Collision')) {
    const blocked = !!(tile && tile.flags & 1)
    const actions: Action[] = [['Inspect collision', () => inspectEdge(p, 0)]]
    if (editable)
      actions.push([
        blocked ? 'Clear terrain collision' : 'Block movement',
        () => paintCollision([p], !blocked),
      ])
    targets.push({
      layer: 'Collision',
      name: 'Collision',
      detail: blocked ? 'Terrain blocked' : 'No terrain block',
      actions,
    })
  }
  const active = activeLayer(s)
  return targets.sort((a, b) => Number(b.layer === active) - Number(a.layer === active))
}

export function menuAt(hit: ContextHit, assets: Catalog, x: number, y: number) {
  const targets = contextTargets(hit, assets)
  const { point } = hit
  const s = get()
  const [copy] = s.clipboard
  const paste =
    s.layers.has('Scenery') &&
    s.clipboard.length === 1 &&
    point.level === s.selection.level &&
    squareName(point.x, point.z) === s.map
      ? () => edit({ kind: 'loc', after: { ...copy, ...local(point), line: 0 } })
      : undefined
  return targets.length || paste ? { point, targets, x, y, paste } : null
}

type Menu = NonNullable<ReturnType<typeof menuAt>>
export function ContextMenu({ menu, close }: { menu: Menu; close: () => void }) {
  const { point, targets, paste, x, y } = menu
  const [index, open] = useState(-1)
  const target = targets[index]
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef(0)
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('blur', close)
    }
  }, [close])
  useLayoutEffect(() => {
    const node = root.current!
    const parent = node.parentElement!
    const fit = () => {
      node.style.left = Math.max(4, Math.min(x, parent.clientWidth - node.offsetWidth - 4)) + 'px'
      node.style.top = Math.max(4, Math.min(y, parent.clientHeight - node.offsetHeight - 4)) + 'px'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(parent)
    observer.observe(node)
    const items = node.querySelectorAll('button')
    items[target ? 1 : previous.current]?.focus()
    return () => observer.disconnect()
  }, [target, x, y])
  function run(action: () => void) {
    close()
    action()
  }
  return (
    <div className="menuBackdrop" onContextMenu={(e) => e.preventDefault()}>
      <div
        className="mapMenu"
        ref={root}
        role="menu"
        aria-label="Map actions"
        onMouseDown={(e) => {
          if (!(e.target as Element).closest('button')) e.preventDefault()
        }}
        onKeyUp={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          const items = Array.from(e.currentTarget.querySelectorAll('button'))
          const i = items.indexOf(document.activeElement as HTMLButtonElement)
          if (e.key === 'Escape' || e.key === 'Tab') close()
          else if (e.key === 'ArrowLeft') open(-1)
          else if (e.key === 'ArrowRight' && !target && i < targets.length) items[i]?.click()
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
            items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
          else if (e.key === 'Home') items[0].focus()
          else if (e.key === 'End') items.at(-1)?.focus()
          else return
          e.preventDefault()
        }}
      >
        <div className="mapMenuTitle">
          {point.x}, {point.z}
          <span>Plane {point.level}</span>
        </div>
        {target ? (
          <>
            <button role="menuitem" className="menuBack" onClick={() => open(-1)}>
              <ChevronLeft />
              <span className="ellipsis">
                {target.name}
                <small>{target.detail}</small>
              </span>
            </button>
            {target.actions.map(([name, action]) => (
              <button
                role="menuitem"
                key={name}
                className={/^(Delete|Remove)/.test(name) ? 'destructive' : ''}
                onClick={() => run(action)}
              >
                {name}
              </button>
            ))}
          </>
        ) : (
          <>
            {targets.map(({ layer, name, detail }, i) => {
              const Icon = icons[layer]
              return (
                <button
                  role="menuitem"
                  key={i}
                  title={name + ' · ' + detail}
                  aria-haspopup="menu"
                  onClick={() => {
                    previous.current = i
                    open(i)
                  }}
                >
                  <Icon />
                  <span className="ellipsis">
                    {name}
                    <small>{detail}</small>
                  </span>
                  <ChevronRight className="right" />
                </button>
              )
            })}
            {paste && (
              <button role="menuitem" onClick={() => run(paste)}>
                <ClipboardPaste />
                Paste here
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
