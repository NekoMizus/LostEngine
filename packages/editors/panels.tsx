import { categories, type AssetKind } from '../core/import/api.ts'
import { treeSchema, treeTable } from '../formats/progression.ts'
import { gemSchema, gemTable } from '../formats/recipe.ts'
import { SpawnInspector } from './spawn.tsx'
import { Prefabs } from './prefabs.tsx'
import { AnimationPreview } from './animation.tsx'
import { sourceProfiles } from '../revisions/index.ts'
import { open, newSquare, newQuest, openArt, openLibrary } from '../core/store.ts'
import { useState, useContext, useMemo, useEffect, useRef } from 'react'
import {
  Plus,
  Boxes,
  MapPin,
  Eye,
  EyeOff,
  Box,
  Grid2x2,
  Layers,
  Package,
  Mountain,
  TreePine,
  Users,
  Shield,
  Map as MapIcon,
  SlidersHorizontal,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  RotateCw,
  Trash2,
  Copy,
  FileCode2,
  Link,
  Sparkles,
  Focus,
  ArrowUpRight,
} from 'lucide-react'
import { AssetContext, IconButton, SearchBar, Preview, Section, Numeric } from '../ui/widgets.tsx'
import {
  useStudio,
  pendingName,
  inspectSpawn,
  activateLayer,
  activeLayer,
  choose,
  paintCollision,
  set,
  get,
  local,
  layers,
  toggle,
  world,
  go,
  transform,
  selected,
  togglePlacement,
  edit,
  rotate,
  remove,
  report,
  source,
} from '../core/store.ts'
import { emptyTile, key, origin, squareName } from '../formats/map.ts'
import { label, shapes, type Definition } from '../formats/definitions.ts'
import { nearest } from './world.tsx'
import type { Match } from '../core/api.ts'

const layerIcons = [Mountain, TreePine, Users, Package, Layers, Grid2x2, Shield]
export function Outliner() {
  const state = useStudio()
  const { project, map, selection, layers: visible, region } = state
  const active = activeLayer(state)
  const [filter, change] = useState(''),
    [query, search] = useState('')
  const list = useMemo(() => {
    const q = filter.toLowerCase()
    const names = project!.labels.map((l) => ({ ...l, map: squareName(l.x, l.z) }))
    const options = project!.maps.map((map) => ({
      name: map,
      map,
      x: origin(map).x + 32,
      z: origin(map).z + 32,
    }))
    const candidates = [...names, ...options].filter((p) => (p.name + ' ' + p.map).toLowerCase().includes(q))
    const pair = /^(\d+)[, ]+\s*(\d+)$/.exec(q)
    if (pair)
      candidates.unshift({
        name: 'Go to tile',
        x: +pair[1],
        z: +pair[2],
        map: squareName(+pair[1], +pair[2]),
      })
    return candidates
  }, [filter, project])
  const assets = useContext(AssetContext)
  const positions = useMemo(
    () =>
      region[map].locs.filter(
        (p) =>
          p.level === selection.level &&
          (!query ||
            (
              (assets.definitions.get(p.id)?.name ?? '') +
              ' ' +
              assets.definitions.get(p.id)?.symbol +
              ' ' +
              p.id
            )
              .toLowerCase()
              .includes(query.toLowerCase())),
      ),
    [region, map, selection.level, query],
  )
  const [tab, tabSet] = useState(0)
  const [limit, more] = useState(80)
  const near = nearest(selection)
  const drafts = Object.entries(state.drafts)
  return (
    <aside className="outliner">
      <div className="panelTitle">
        <Layers />
        World
        <select
          aria-label="Source revision"
          className="right mono"
          value={project?.revision}
          onChange={(e) => open(+e.target.value)}
        >
          {sourceProfiles.map((p) => (
            <option key={p.revision}>{p.revision}</option>
          ))}
        </select>
      </div>
      <div className="panelScroll">
        <div className="subtabs">
          {['Layers', 'Objects'].map((t, i) => (
            <button key={t} className={tab === i ? 'current' : ''} onClick={() => tabSet(i)}>
              {t}
            </button>
          ))}
        </div>
        {!tab ? (
          <div className="layerList">
            {layers.map((l, i) => {
              const Icon = layerIcons[i],
                show = visible.has(l)
              return (
                <div
                  key={l}
                  className={'layerRow' + (active === l ? ' current' : '') + (!show ? ' muted' : '')}
                >
                  {l === 'Grid' || l === 'Upper levels' ? (
                    <span className="listRow">
                      <Icon />
                      {l}
                    </span>
                  ) : (
                    <button
                      className="listRow"
                      aria-pressed={active === l}
                      title={'Edit ' + l}
                      onClick={() => activateLayer(l)}
                    >
                      <Icon />
                      {l}
                    </button>
                  )}
                  <button
                    className="icon"
                    title={(show ? 'Hide ' : 'Show ') + l}
                    aria-label={l + ' visibility'}
                    aria-pressed={show}
                    onClick={() => toggle(l)}
                  >
                    {show ? <Eye /> : <EyeOff />}
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <>
            <SearchBar value={query} change={search} hint="Find object or ID" />
            <div
              className="objectList"
              onScroll={(e) => {
                const node = e.currentTarget
                if (node.scrollTop + node.clientHeight > node.scrollHeight - 50) more((n) => n + 80)
              }}
            >
              {positions.slice(0, limit).map((p) => (
                <button
                  className={
                    'listRow ' +
                    (p.line === selection.line ||
                    selection.extras?.some((ref) => ref.map === map && ref.line === p.line)
                      ? 'current'
                      : '')
                  }
                  key={p.line}
                  onClick={(e) => (e.shiftKey ? togglePlacement(p) : go(world(p, map)))}
                >
                  <Box />
                  <span className="ellipsis">{label(assets.definitions.get(p.id))}</span>
                  <small className="right">
                    {p.x}, {p.z}
                  </small>
                </button>
              ))}
              {!positions.length && <p>No matching scenery</p>}
            </div>
          </>
        )}
        {!!drafts.length && (
          <>
            <div className="dividerTitle">
              <MapPin />
              Unsaved squares<small className="right">{drafts.length}</small>
            </div>
            <div className="drafts" aria-label="Unsaved squares" role="group">
              {drafts.map(([name, { point }]) => (
                <button
                  key={name}
                  className={'listRow ' + (map === name ? 'current' : '')}
                  aria-label={'Jump to ' + name}
                  onClick={() => go(point)}
                >
                  <ArrowUpRight />
                  {name}
                  <small className="right">
                    {point.x}, {point.z}
                  </small>
                </button>
              ))}
            </div>
          </>
        )}
        <div className="dividerTitle mapBrowserTitle">
          <MapIcon />
          Map browser<small>{project?.maps.length}</small>
          <span className="right">
            <IconButton title="Create square" click={newSquare}>
              <Plus />
            </IconButton>
          </span>
        </div>
        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter' && list[0]) void go({ ...list[0], level: 0 })
          }}
        >
          <SearchBar value={filter} change={change} hint="Area, square or X, Z" />
        </div>
        <div className="places">
          {list.map((l, i) => (
            <button
              key={l.name + i}
              className={'listRow ' + (map === l.map && near === l.name ? 'current' : '')}
              onClick={() => go({ x: l.x, z: l.z, level: 0 })}
            >
              <MapPin />
              <span className="ellipsis">{l.name}</span>
              <small className="right">{l.map}</small>
            </button>
          ))}
          {!list.length && <p>No matching areas</p>}
        </div>
      </div>
    </aside>
  )
}

const kinds: Record<string, string> = {
  loc: 'Scenery',
  obj: 'Items',
  npc: 'NPCs',
  flo: 'Floors',
  spell: 'Spells',
  model: 'Models',
  texture: 'Textures',
  seq: 'Sequences',
  spotanim: 'Effects',
  if: 'Interfaces',
  inv: 'Inventories',
  dbtable: 'Tables',
  recipe: 'Recipes',
  woodcutting: 'Woodcutting',
  dbrow: 'Rows',
  varp: 'Variables',
  param: 'Parameters',
  enum: 'Enums',
  files: 'Source files',
}
const featured = [
  1278, 1281, 1308, 450, 362, 366, 1106, 879, 1033, 1126, 884, 375, 1188, 1276, 1282, 1911, 1938, 611, 1190,
  200,
]
export function Browser() {
  const { project, selected: active, assetCategory: kind, browserTab: tab, region, map } = useStudio()
  const [prefabQuery, searchPrefabs] = useState('')
  const [q, search] = useState('')
  const [offset, move] = useState(0)
  const scroll = useRef<HTMLDivElement>(null)
  const current = selected(get())
  const { catalog } = project!
  const defs = useMemo<Definition[]>(() => {
    if (kind === 'files')
      return project!.files.map((file) => ({
        kind,
        file,
        symbol: file,
        name: file.split('/').at(-1)!,
        line: 1,
        fields: {},
        id: -1,
      }))
    if (kind === 'recipe') return catalog.dbrow?.filter((d) => d.fields.table === gemTable) ?? []
    if (kind === 'woodcutting') return catalog.dbrow?.filter((d) => d.fields.table === treeTable) ?? []
    const list = catalog[kind] ?? []
    if (kind !== 'loc') return list
    const scores = new Map(featured.map((id, i) => [id, i]))
    return [...list].sort((a, b) => (scores.get(a.id) ?? 100) - (scores.get(b.id) ?? 100))
  }, [project, kind])
  const [matches, found] = useState<Match[]>([])
  useEffect(() => {
    found([])
    if (kind !== 'files' || !q) return
    let live = true
    const timer = setTimeout(() => {
      window.studio
        .find(q)
        .then((hits) => {
          if (live) found(hits)
        })
        .catch(report)
    }, 180)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q, kind, project])
  const filtered = useMemo(() => {
    const paths = defs.filter(
      (d) =>
        !q ||
        (kind === 'woodcutting' && d.fields.tree?.toLowerCase().includes(q.toLowerCase())) ||
        (d.name + ' ' + d.symbol).toLowerCase().includes(q.toLowerCase()) ||
        String(d.id) === q,
    )
    if (kind !== 'files' || !matches.length) return paths
    const lines = new Map(matches.map((m) => [m.file, m.line] as const).reverse())
    const hits = defs.filter((d) => lines.has(d.file) && !paths.includes(d))
    return [...paths, ...hits].map((d) => ({ ...d, line: lines.get(d.file) ?? d.line }))
  }, [defs, q, kind, matches])
  useEffect(() => {
    move(0)
    scroll.current?.scrollTo(0, 0)
  }, [q, kind])
  useEffect(() => {
    search('')
  }, [kind])
  const [refs, setRefs] = useState<Match[]>([])
  const focus = active ?? catalog.loc.find((d) => d.id === current?.id)
  const viewerKind =
    kind === 'if' ? 'interface' : Object.hasOwn(categories, kind) ? (kind as AssetKind) : undefined
  useEffect(() => {
    let live = true
    if (tab === 'References' && focus) {
      setRefs([])
      window.studio
        .find(focus.symbol)
        .then((r) => {
          if (live) setRefs(r)
        })
        .catch(report)
    }
    return () => {
      live = false
    }
  }, [tab, focus])
  function next(n: number) {
    move((o) => Math.max(0, o + n))
    scroll.current?.scrollTo(0, 0)
  }
  const size = 24
  return (
    <div className="browser">
      <div className="browserBar">
        <button className={tab === 'Assets' ? 'tabOn' : ''} onClick={() => set({ browserTab: 'Assets' })}>
          <Boxes />
          Assets
        </button>
        <button
          className={tab === 'References' ? 'tabOn' : ''}
          onClick={() => set({ browserTab: 'References' })}
        >
          <Link />
          References
        </button>
        <button className={tab === 'Prefabs' ? 'tabOn' : ''} onClick={() => set({ browserTab: 'Prefabs' })}>
          <Package />
          Prefabs
        </button>
        {tab === 'Prefabs' && <SearchBar value={prefabQuery} change={searchPrefabs} hint="Search prefabs" />}
        {tab === 'Assets' && (
          <>
            <select
              aria-label="Asset category"
              value={kind}
              onChange={(e) => set({ assetCategory: e.target.value })}
            >
              {Object.entries(kinds)
                .filter(([k]) => k !== 'recipe' || (project!.revision === 289 && gemSchema(catalog)))
                .filter(([k]) => k !== 'woodcutting' || (project!.revision === 289 && treeSchema(catalog)))
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
            <SearchBar value={q} change={search} hint={'Search ' + kinds[kind].toLowerCase()} />
            <button
              onClick={() =>
                openLibrary({
                  mode: 'browse',
                  source: 'project',
                  kind: viewerKind,
                  query:
                    !viewerKind || focus?.kind !== kind
                      ? ''
                      : kind === 'if'
                        ? focus.file
                        : focus.id >= 0
                          ? '#' + focus.id
                          : focus.symbol,
                })
              }
            >
              Asset viewer
            </button>
            <button onClick={() => openLibrary({ mode: 'import' })}>Import assets</button>
            <small className="right">{filtered.length.toLocaleString('en-US')}</small>
            <IconButton title="Previous assets" disabled={offset === 0} click={() => next(-size)}>
              <ChevronLeft />
            </IconButton>
            <IconButton
              title="Next assets"
              disabled={offset + size >= filtered.length}
              click={() => next(size)}
            >
              <ChevronRight />
            </IconButton>
          </>
        )}
        {tab === 'References' && focus && <code>{focus.symbol}</code>}
      </div>
      {tab === 'Prefabs' ? (
        <Prefabs query={prefabQuery} search={searchPrefabs} />
      ) : tab === 'Assets' ? (
        <div className="assetScroll" ref={scroll}>
          {kind === 'model' && project!.revision === 289 && (
            <button className="asset newScript" onClick={() => openArt({ tool: 'import' })}>
              <Plus />
              Import model
            </button>
          )}
          {kind === 'files' && (
            <button className="asset newScript" onClick={() => set({ panel: 'script', error: '' })}>
              <Plus />
              New script
            </button>
          )}
          {kind === 'files' && project!.revision === 289 && (
            <button className="asset newScript" onClick={newQuest}>
              <Plus /> New quest
            </button>
          )}
          {filtered.slice(offset, offset + size).map((d) => {
            const graphical = ['texture', 'model', 'loc', 'npc', 'obj', 'flo', 'spotanim'].includes(kind)
            return (
              <button
                className={'asset ' + (d === focus ? 'active' : '')}
                title={d.symbol + (d.id >= 0 ? ' • ' + d.id : '')}
                key={d.file + d.line}
                onClick={() => (kind === 'files' ? source(d.file, d.line) : choose(d))}
              >
                {graphical ? <Preview def={d} /> : kind === 'spell' ? <Sparkles /> : <FileCode2 />}
                <span className="ellipsis">{label(d)}</span>
              </button>
            )
          })}
          {!filtered.length && <p>No matches</p>}
        </div>
      ) : (
        <div className="refs">
          {focus?.kind === 'loc' &&
            region[map].locs
              .filter((p) => p.id === focus.id)
              .map((p) => (
                <button key={p.line} onClick={(e) => (e.shiftKey ? togglePlacement(p) : go(world(p, map)))}>
                  <MapPin />
                  {map} • line {p.line} · {p.x}, {p.z} · plane {p.level}
                </button>
              ))}
          {focus ? (
            refs.map((r) => (
              <button key={r.file + r.line} onClick={() => source(r.file, r.line)}>
                <FileCode2 />
                {r.file} · {r.line}
                <small className="ellipsis">{r.preview}</small>
              </button>
            ))
          ) : (
            <p>Select an asset to see its references.</p>
          )}
        </div>
      )}
    </div>
  )
}

function Properties({ d }: { d: Definition }) {
  const { project } = useStudio()
  const data = Object.entries(d.fields).filter(([k]) => k !== 'name')
  const links = useMemo(() => {
    const index = new Map<string, Definition>()
    for (const kind of ['model', 'texture', 'seq', 'spotanim', 'obj', 'loc', 'npc'])
      for (const entry of project!.catalog[kind] ?? []) if (entry !== d) index.set(entry.symbol, entry)
    const values = Object.values(d.fields).flatMap((v) => v.split(/[,\n]/))
    return [...new Set(values.map((v) => index.get(v)).filter((v): v is Definition => !!v))]
  }, [d, project])
  return (
    <>
      {d.file.startsWith('scripts/') && (
        <button className="wide" onClick={() => source(d.file, d.line)}>
          <FileCode2 />
          Edit definition
          <ArrowUpRight className="right" />
        </button>
      )}
      {project?.revision === 289 && (
        <>
          {d.kind === 'model' && (
            <>
              <button className="wide" onClick={() => openArt({ tool: 'mesh', symbol: d.symbol })}>
                Edit mesh
              </button>
              <button className="wide" onClick={() => openArt({ tool: 'rig', symbol: d.symbol })}>
                Animation labels
              </button>
            </>
          )}
          {d.kind === 'texture' && (
            <button className="wide" onClick={() => openArt({ tool: 'texture', symbol: d.symbol })}>
              Paint texture
            </button>
          )}
          {d.kind === 'seq' && (
            <button className="wide" onClick={() => openArt({ tool: 'motion', symbol: d.symbol })}>
              Edit animation
            </button>
          )}
          {(d.kind === 'model' || d.kind === 'seq') && (
            <button
              className="wide"
              onClick={() =>
                openArt({
                  tool: d.kind === 'model' ? 'mesh' : 'motion',
                  link: { kind: d.kind === 'model' ? 'model' : 'seq', symbol: d.symbol },
                })
              }
            >
              <Link />
              {d.kind === 'model' ? 'Use in scenery copy' : 'Use in NPC copy'}
            </button>
          )}
        </>
      )}
      {data.length > 0 && (
        <Section name="Properties">
          {data.map(([k, v]) => (
            <div key={k} className="property">
              <span>{k}</span>
              <code>{v}</code>
            </div>
          ))}
        </Section>
      )}
      {links.length > 0 && (
        <Section name="Linked assets">
          {links.map((x) => (
            <button key={x.symbol} className="listRow" onClick={() => choose(x)}>
              <Link />
              <span className="ellipsis">{label(x)}</span>
              <small className="right">{kinds[x.kind]}</small>
            </button>
          ))}
        </Section>
      )}
      <div className="filepath">{d.file}</div>
    </>
  )
}
export function Inspector() {
  const assets = useContext(AssetContext)
  const state = useStudio(),
    { selection: p, region, map, selected: active, project } = state
  const draft = state.spawnDraft
  const before = selected(state)
  const d = active ?? (before ? assets.definitions.get(before.id) : undefined)
  const spawn = draft && project!.catalog[draft.row.type.toLowerCase()]?.find((d) => d.id === draft.fields.id)
  const o = origin(map),
    square = region[map],
    at = local(p),
    id = key(at)
  const tile = square.land.get(id) ?? emptyTile
  const spawns = square.spawns.filter((row) => key(row) === id)
  const locs = square.locs.filter((l) => key(l) === id)
  const editing = !!before && !active
  const graphical = d && ['texture', 'model', 'loc', 'npc', 'obj', 'flo', 'spotanim'].includes(d.kind)
  return (
    <aside className="inspector">
      <div className="panelTitle">
        <SlidersHorizontal />
        Inspector
        {active ? (
          <button className="right small" onClick={() => set({ selected: undefined, tool: 'Select' })}>
            Back to tile
          </button>
        ) : (
          <IconButton title="Frame selection" click={() => set({ focus: { ...p } })}>
            <Focus />
          </IconButton>
        )}
      </div>
      <div className="panelScroll">
        <div className="identity">
          <div className="badge">
            {draft ? draft.row.type === 'NPC' ? <Users /> : <Package /> : d ? <Box /> : <Grid2x2 />}
          </div>
          <div className="ellipsis">
            <strong>
              {draft
                ? (draft.row.type === 'NPC' && pendingName(draft.fields.id)) || label(spawn)
                : d
                  ? label(d)
                  : 'Terrain tile'}
            </strong>
            <small>
              {draft
                ? (draft.row.type === 'NPC' ? 'NPC spawn' : 'Ground item') + ' · Row ' + draft.row.line
                : d
                  ? kinds[d.kind]
                  : 'World'}
              {d && d.id >= 0 ? '  •  ID ' + d.id : ''}
            </small>
          </div>
          {editing && (
            <>
              {d && (
                <IconButton title="Duplicate with placement tool" click={() => choose(d)}>
                  <Copy />
                </IconButton>
              )}
              <IconButton title="Delete placement" click={remove}>
                <Trash2 />
              </IconButton>
            </>
          )}
        </div>
        {graphical && <AnimationPreview def={d} key={d.file + d.line} />}
        {draft && <SpawnInspector draft={draft} key={draft.row.line} />}
        {!draft && !active && (
          <Section name="Transform">
            <div className="field">Position</div>
            <div className="pair">
              <Numeric
                label="X"
                value={p.x}
                min={o.x}
                max={o.x + 63}
                change={(x) => (editing ? transform({ x: x - o.x }) : go({ ...p, x }))}
              />
              <Numeric
                label="Z"
                value={p.z}
                min={o.z}
                max={o.z + 63}
                change={(z) => (editing ? transform({ z: z - o.z }) : go({ ...p, z }))}
              />
            </div>
            <label className="field">
              Plane
              <select
                value={p.level}
                onChange={(e) =>
                  editing ? transform({ level: +e.target.value }) : go({ ...p, level: +e.target.value })
                }
              >
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? '0  ·  Ground' : n}
                  </option>
                ))}
              </select>
            </label>
            {editing && (
              <>
                <div className="field">
                  Rotation
                  <div className="stepper">
                    <IconButton title="Rotate left" click={() => rotate(-1)}>
                      <RotateCcw />
                    </IconButton>
                    <code>{before.angle * 90}°</code>
                    <IconButton title="Rotate right" click={() => rotate()}>
                      <RotateCw />
                    </IconButton>
                  </div>
                </div>
                {d && (
                  <label className="field">
                    Shape
                    <select value={before.shape} onChange={(e) => transform({ shape: +e.target.value })}>
                      {[...new Set([before.shape, ...shapes(d, assets.names)])].map((n) => (
                        <option key={n} value={n}>
                          {n} ·{' '}
                          {n < 4
                            ? 'Wall'
                            : n < 9
                              ? 'Decor'
                              : n === 10
                                ? 'Standard'
                                : n === 22
                                  ? 'Ground'
                                  : 'Structure'}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
          </Section>
        )}
        {!active && (
          <Section name={'Tile contents  ·  ' + (locs.length + spawns.length)}>
            {locs.map((loc) => (
              <button
                className={
                  'listRow ' +
                  (loc.line === before?.line ||
                  p.extras?.some((ref) => ref.map === map && ref.line === loc.line)
                    ? 'current'
                    : '')
                }
                key={loc.line}
                onClick={(e) => (e.shiftKey ? togglePlacement(loc) : go(world(loc, map), false))}
              >
                <Box />
                <span className="ellipsis">{label(assets.definitions.get(loc.id))}</span>
                <small className="right">{loc.id}</small>
              </button>
            ))}
            {spawns.map((row) => {
              const npc = row.type === 'NPC'
              const d = project!.catalog[npc ? 'npc' : 'obj']?.find((d) => d.id === row.id)
              const name = (npc && pendingName(row.id)) || label(d)
              return (
                <button
                  key={row.type + row.line}
                  className={'listRow ' + (draft?.row === row ? 'current' : '')}
                  title={name + ' · ID ' + row.id + ' · Row ' + row.line}
                  onClick={() => inspectSpawn({ map, square, row })}
                >
                  {npc ? <Users /> : <Package />}
                  <span className="ellipsis">
                    {name}
                    {!npc && ' ×' + row.count}
                  </span>
                  <small className="right">Row {row.line}</small>
                </button>
              )
            })}
            <button
              className={'listRow ' + (!draft && !before ? 'current' : '')}
              onClick={() => go({ ...p, line: undefined, extras: undefined }, false)}
            >
              <Mountain />
              Terrain
            </button>
          </Section>
        )}
        {!active && !before && !draft && (
          <Section name="Terrain">
            <label className="field">
              Block movement
              <input
                type="checkbox"
                checked={!!(tile.flags & 1)}
                onChange={(e) => paintCollision([p], e.target.checked)}
              />
            </label>
            {(['h', 'u', 'o', 'rotation', 'shape', 'flags'] as const).map((k, i) => (
              <Numeric
                key={k}
                value={tile[k]}
                label={['Height', 'Underlay', 'Overlay', 'Rotation', 'Shape', 'Flags'][i]}
                min={0}
                max={
                  [255, Math.min(174, project!.nextIds.flo), Math.min(255, project!.nextIds.flo), 3, 11, 32][
                    i
                  ]
                }
                change={(v) => edit({ kind: 'tile', at, tile: { ...tile, [k]: v } }, p)}
              />
            ))}
          </Section>
        )}
        {d && <Properties d={d} />}
      </div>
    </aside>
  )
}
