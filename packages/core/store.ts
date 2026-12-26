import { port, prepareIsland, seaman, symbols } from './island-content.ts'
import type { Island } from './island.ts'
import { sculpt, type SculptMode } from './sculpt.ts'
import { arrange } from './tools.ts'
import { create } from 'zustand'
import type { Project, Region, Patch } from './api.ts'
import {
  emptyTile,
  modify,
  origin,
  readMap,
  squareName,
  type Point,
  type Placement,
  type MapChange,
  type Square,
  key,
} from '../formats/map.ts'
import type { Definition } from '../formats/definitions.ts'
import type { BuildResult } from '../packer/build.ts'
export type Selection = Point & { line?: number; extras?: number[] }
export type Tool =
  'Select' | 'Move' | 'Rotate' | 'Place' | 'Paint' | 'Sample' | 'Paste' | 'Collision' | 'Sculpt'
export type Panel = 'open' | 'review' | 'build' | 'help' | 'source' | 'problems' | 'cache' | 'island' | null
export const layers = [
  'Terrain',
  'Scenery',
  'NPC spawns',
  'Ground items',
  'Upper levels',
  'Grid',
  'Collision',
] as const
export type Layer = (typeof layers)[number]
export type EditableLayer = Exclude<Layer, 'Grid' | 'Upper levels'>
const layerKinds = { Terrain: 'flo', Scenery: 'loc', 'NPC spawns': 'npc', 'Ground items': 'obj' }
type PlaceLayer = Exclude<EditableLayer, 'Collision' | 'Terrain'>
type Snapshot = { selection: Selection; related: Patch[] }
type MapEdit = { name: string; before: string; after: string; point: Point }
type Frame = { map: string; edits: MapEdit[]; before: Snapshot; after: Snapshot }
type Draft = { before: string; point: Point }
type Review = { kind: 'maps' | 'source'; patches: Patch[] }
type State = {
  project?: Project
  region: Region
  map: string
  selection: Selection
  focus: Point & { reset?: boolean; overhead?: boolean }
  layers: Set<Layer>
  tool: Tool
  placeLayer: PlaceLayer
  related: Patch[]
  sculptMode: SculptMode
  strength: number
  collisionMode: 'Block' | 'Clear'
  assetCategory: string
  browserTab: 'Assets' | 'References'
  angle: number
  size: number
  sampledShape?: number
  clipboard: Placement[]
  brush?: Definition
  selected?: Definition
  drafts: Record<string, Draft>
  undoStack: Frame[]
  redoStack: Frame[]
  panel: Panel
  modalSource?: { file: string; line: number }
  review?: Review
  result?: BuildResult
  busy: string
  error: string
  message: string
}
const initial = { x: 3225, z: 3232, level: 0 }
export const useStudio = create<State>(() => ({
  map: '',
  angle: 0,
  related: [],
  sculptMode: 'Land',
  strength: 4,
  size: 1,
  clipboard: [],
  region: {},
  selection: initial,
  focus: initial,
  layers: new Set<Layer>(['Terrain', 'Scenery', 'Upper levels']),
  tool: 'Select',
  placeLayer: 'Scenery',
  collisionMode: 'Block',
  assetCategory: 'loc',
  browserTab: 'Assets',
  drafts: {},
  undoStack: [],
  redoStack: [],
  panel: null,
  busy: '',
  error: '',
  message: '',
}))
export const get = useStudio.getState,
  set = useStudio.setState
export function dirty(s = get()) {
  return !!s.related.length || !!Object.keys(s.drafts).length
}
export function selected(s: State) {
  if (s.selected) return
  return s.region[s.map]?.locs.find((p) => p.line === s.selection.line)
}
export function world(p: Placement, map: string) {
  const o = origin(map)
  return { x: p.x + o.x, z: p.z + o.z, level: p.level, line: p.line }
}
export function local(p: Point) {
  return { x: p.x & 63, z: p.z & 63, level: p.level }
}
export function activeLayer(s = get()): EditableLayer | undefined {
  if (s.tool === 'Paint' || s.tool === 'Sculpt') return 'Terrain'
  if (s.tool === 'Place') return s.placeLayer
  if (s.tool === 'Collision') return 'Collision'
  if (s.tool === 'Move' || s.tool === 'Rotate' || s.tool === 'Paste') return 'Scenery'
}
function showLayer(layer: Layer) {
  const { layers } = get()
  return layers.has(layer) ? layers : new Set(layers).add(layer)
}
export function activateLayer(layer: EditableLayer, asset?: Definition, sample?: Placement) {
  const s = get()
  const layers = showLayer(layer)
  if (layer === 'Collision') {
    const { x, z, level } = s.selection
    set({
      layers,
      tool: 'Collision',
      selected: undefined,
      selection: { x, z, level },
      size: 1,
      collisionMode: 'Block',
    })
    return
  }
  const assetCategory = layerKinds[layer]
  const brush = asset ?? s.brush
  const compatible = brush?.kind === assetCategory ? brush : undefined
  set({
    layers,
    assetCategory,
    browserTab: 'Assets',
    tool: layer === 'Terrain' ? 'Paint' : 'Place',
    placeLayer: layer === 'Terrain' ? s.placeLayer : layer,
    brush: compatible,
    selected: compatible,
    sampledShape: sample?.shape,
    angle: sample?.angle ?? 0,
    size: activeLayer(s) === layer && s.tool !== 'Sculpt' ? s.size : 1,
  })
}
export function choose(d: Definition, sample?: Placement) {
  const layer = (Object.keys(layerKinds) as (keyof typeof layerKinds)[]).find((l) => layerKinds[l] === d.kind)
  if (layer && d.id >= 0) activateLayer(layer, d, sample)
  else set({ selected: d, brush: undefined, tool: 'Select', angle: 0, sampledShape: undefined })
}
export function toggle(layer: Layer) {
  const layers = new Set(get().layers)
  if (!layers.delete(layer)) layers.add(layer)
  if (!layers.has(layer) && activeLayer() === layer) set({ layers, tool: 'Select', selected: undefined })
  else set({ layers })
}
export function notice(message: string) {
  set({ message, error: '' })
}
export function report(e: unknown) {
  set({ error: String(e instanceof Error ? e.message : e).replace(/^.*?Error: /, ''), message: '' })
}
export async function task(label: string, fn: () => Promise<void>) {
  if (get().busy) return
  set({ busy: label, error: '', message: '' })
  try {
    await fn()
  } catch (e) {
    report(e)
  } finally {
    set({ busy: '' })
  }
}
function ready() {
  if (!dirty()) return true
  review()
  notice('Save or discard your map edits first.')
  return false
}
export async function open(mode: 'default' | 'choose' | 'reload' | number) {
  if (!ready()) return
  await task('Indexing project', async () => {
    const project = await window.studio.open(mode)
    if (!project) return
    const keepView = mode === 'reload' || typeof mode === 'number'
    const current = keepView ? get().map : 'm50_50'
    const previous = get().selection
    const map = project.maps.includes(current) ? current : project.maps[0]
    set({
      project,
      region: {},
      map: '',
      brush: undefined,
      placeLayer: 'Scenery',
      collisionMode: 'Block',
      assetCategory: 'loc',
      browserTab: 'Assets',
      clipboard: [],
      angle: 0,
      size: 1,
      sampledShape: undefined,
      selected: undefined,
      panel: null,
      result: undefined,
      related: [],
      drafts: {},
      review: undefined,
      undoStack: [],
      redoStack: [],
      tool: 'Select',
    })
    const region = await window.studio.region(map)
    const o = origin(map)
    const sameSquare = keepView && map === current
    const focus = sameSquare
      ? { x: previous.x, z: previous.z, level: previous.level }
      : map === 'm50_50'
        ? initial
        : { x: o.x + 32, z: o.z + 32, level: 0 }
    const loc = region[map].locs.find(
      (p) => (sameSquare ? p.line === previous.line : p.id === 1278) && key(p) === key(local(focus)),
    )
    set({
      region,
      map,
      selection: loc ? world(loc, map) : focus,
      focus: { ...focus, reset: true },
    })
  })
}
// Serialize background reads and replace the pending list when the camera moves.
export function mapStream() {
  const project = get().project
  const failed = new Set<string>()
  let wanted: string[] = []
  let loading = false
  let stopped = false
  async function load() {
    if (loading) return
    loading = true
    try {
      while (!stopped && project === get().project) {
        const names = wanted.filter((n) => !get().region[n] && !failed.has(n)).slice(0, 4)
        if (!names.length) break
        try {
          const result = await window.studio.squares(names)
          if (stopped || project !== get().project) return
          const region = { ...get().region }
          for (const n of names) if (wanted.includes(n)) region[n] ??= result[n]
          set({ region })
        } catch (e) {
          if (stopped || project !== get().project) return
          const bad = names.find((n) => String(e).includes(n + ' —'))
          for (const n of bad ? [bad] : names) failed.add(n)
          report(e)
        }
      }
    } finally {
      loading = false
    }
  }
  return {
    request(names: string[], keep: Set<string>) {
      wanted = names
      const { region, map, drafts } = get()
      const remove = Object.keys(region).filter((n) => n !== map && !drafts[n] && !keep.has(n))
      if (remove.length) {
        const next = { ...region }
        for (const n of remove) delete next[n]
        set({ region: next })
      }
      void load()
    },
    stop() {
      stopped = true
    },
  }
}
export async function go(p: Selection, focus = true) {
  const name = squareName(p.x, p.z)
  if (!get().project?.maps.includes(name)) {
    report('No map square at these coordinates')
    return
  }
  const update = {
    selection: p,
    selected: undefined,
    tool: 'Select' as Tool,
    ...(focus ? { focus: { ...p } } : {}),
  }
  if (get().busy || get().panel) return
  if (get().region[name]) {
    set({ ...update, map: name })
    return
  }
  await task('Loading ' + name, async () => {
    const loaded = await window.studio.region(name)
    set({ ...update, map: name, region: { ...loaded, ...get().region } })
  })
}
export function group(s = get()) {
  const p = selected(s)
  if (!p) return []
  const extras = new Set(s.selection.extras)
  return [p, ...s.region[s.map].locs.filter((l) => extras.has(l.line))]
}
function selectionOf(items: Placement[], map: string) {
  return { ...world(items[0], map), extras: items.slice(1).map((p) => p.line) }
}
export function togglePlacement(loc: Placement) {
  const s = get(),
    items = group(s)
  const next = items.includes(loc) ? items.filter((p) => p !== loc) : [loc, ...items]
  const { x, z, level } = world(loc, s.map)
  set({
    selection: next.length ? selectionOf(next, s.map) : { x, z, level },
    selected: undefined,
    tool: 'Select',
  })
}
export function copyGroup() {
  const clipboard = group()
  if (clipboard.length) {
    set({ clipboard })
    notice('Copied ' + clipboard.length + ' · Ctrl+V to paste')
  }
}
export function pasteTool() {
  if (get().clipboard.length)
    set({
      tool: 'Paste',
      layers: showLayer('Scenery'),
      angle: 0,
      selected: undefined,
      message: '',
    })
}
// Only dirty maps need a separate baseline. A clean, evicted map can be
// reconstructed from the side of the history step we are leaving.
function applyFrame(s: State, frame: Frame, forward: boolean, parsed: Region = {}) {
  const { map } = frame
  const to = forward ? frame.after : frame.before
  const region = { ...s.region }
  const drafts = { ...s.drafts }
  for (const edit of frame.edits) {
    const { name, point } = edit
    const previous = forward ? edit.before : edit.after
    const text = forward ? edit.after : edit.before
    if (region[name] && region[name].source !== previous)
      throw Error(name + ' changed outside LostEngine. Reload the project before continuing.')
    region[name] = parsed[name] ?? readMap(text)
    const before = drafts[name]?.before ?? previous
    if (text === before) delete drafts[name]
    else drafts[name] = { before, point }
  }
  return {
    map,
    region,
    drafts,
    selection: to.selection,
    related: to.related,
    selected: undefined,
    error: '',
    ...(map !== s.map ? { focus: { ...to.selection }, tool: 'Select' as Tool } : {}),
  }
}
export function undo(redo = false) {
  const s = get()
  if (!s.map || s.busy || s.panel) return
  const stack = redo ? s.redoStack : s.undoStack
  const frame = stack.at(-1)
  if (!frame) return
  const rest = stack.slice(0, -1),
    other = [...(redo ? s.undoStack : s.redoStack), frame]
  try {
    set({
      ...applyFrame(s, frame, redo),
      undoStack: redo ? other : rest,
      redoStack: redo ? rest : other,
    })
  } catch (e) {
    report(e)
  }
}
function pushEdit(
  s: State,
  square: Square,
  selection: Selection,
  related = s.related,
  linked: MapEdit[] = [],
) {
  const { x, z, level } = selection
  const frame: Frame = {
    map: s.map,
    edits: [
      { name: s.map, before: s.region[s.map].source, after: square.source, point: { x, z, level } },
      ...linked,
    ],
    before: { selection: s.selection, related: s.related },
    after: { selection, related },
  }
  set({
    ...applyFrame(s, frame, true, { [s.map]: square }),
    undoStack: [...s.undoStack.slice(-99), frame],
    redoStack: [],
  })
}
export function pendingName(id: number) {
  const symbol = get().related.find((p) => p.allocate?.id === id)?.allocate?.symbol
  if (symbol) return symbol === symbols.ferry ? 'Island Ferryman' : 'Fishing spot'
}
function guardFishing(s: State, square: Square, changes: MapChange[]) {
  if (!s.project || !square.npcs.size || changes[0]?.kind !== 'tile') return
  const water = s.project.catalog.flo?.find((d) => d.symbol === 'water')
  if (!water) return
  const before = s.region[s.map]
  const fishIds = new Set(s.project.catalog.npc?.filter((d) => d.name === 'Fishing spot').map((d) => d.id))
  for (const [k, spawns] of square.npcs) {
    if (!spawns.some((id) => fishIds.has(id) || pendingName(id) === 'Fishing spot')) continue
    if (before.land.get(k)?.o !== water.id + 1) continue
    if (square.land.get(k)?.o !== water.id + 1)
      throw Error('This would strand a fishing spot. Remove the spawn before changing its water tile.')
    // A bank in a neighboring square is outside this edit. Check only fully local banks.
    const x = (k >> 6) & 63,
      z = k & 63
    if (!x || !z || x === 63 || z === 63) continue
    const accessible = (sq: Square) =>
      [-1, 1, -64, 64].some((delta) => {
        const t = sq.land.get(k + delta)
        return t && t.o !== water.id + 1 && !(t.flags & 1)
      })
    if (accessible(before) && !accessible(square))
      throw Error('Keep a walkable bank beside each fishing spot.')
  }
}
export function startSculpt() {
  const s = get()
  if (s.selection.level !== 0) return report('Switch to plane 0 to sculpt the ground.')
  const { x, z, level } = s.selection
  set({
    tool: 'Sculpt',
    selected: undefined,
    selection: { x, z, level },
    layers: showLayer('Terrain'),
    size: 3,
    sculptMode: 'Land',
  })
}
export function sculptStroke(cells: Point[], start: Point) {
  const s = get()
  try {
    const center = origin(s.map)
    edit(sculpt(s.region[s.map], s.map, s.project!.catalog, cells, start, s.sculptMode, s.strength), {
      x: center.x + start.x,
      z: center.z + start.z,
      level: 0,
    })
  } catch (e) {
    report(e)
  }
}
export function islandConflict(s: State, ferry: boolean) {
  if (s.related.length) return 'Save or discard the pending island before generating another.'
  if (ferry && s.drafts[port]) return 'Save or discard your Port Sarim edits first, or turn off the ferry.'
}
export async function applyIsland(island: Island, name: string) {
  const s = get()
  const conflict = islandConflict(s, island.ferry)
  if (conflict) return report(conflict)
  await task('Preparing ' + name, async () => {
    const { text, related } = await prepareIsland(
      window.studio,
      s.project!,
      s.map,
      s.region[s.map],
      island,
      name,
    )
    const center = origin(s.map)
    const selection = { x: center.x + 32, z: center.z + 32, level: 0 }
    const layers = showLayer('Terrain')
    const visible = new Set(layers).add('Scenery')
    if (island.spots.length || island.ferry) visible.add('NPC spawns')
    const linked: MapEdit[] = []
    const supporting: Patch[] = []
    for (const patch of related) {
      if (patch.file === 'maps/' + port + '.jm2') {
        const o = origin(port)
        linked.push({
          name: port,
          before: patch.before,
          after: patch.after,
          point: { x: o.x + seaman.x, z: o.z + seaman.z, level: 0 },
        })
      } else supporting.push(patch)
    }
    pushEdit(get(), readMap(text), selection, supporting, linked)
    set({
      tool: 'Select',
      panel: null,
      layers: visible,
      focus: { ...selection, reset: true, overhead: true },
    })
    notice(name + ' is ready to review. Ctrl+Z undoes the whole island.')
  })
}
export function edit(input: MapChange | MapChange[], point?: Point) {
  const s = get()
  if (s.busy || s.panel || !s.map || (Array.isArray(input) && !input.length)) return
  try {
    const prev = s.region[s.map].source
    const changes = Array.isArray(input) ? input : [input]
    const change = changes[0]
    const text = modify(prev, changes)
    if (text === prev) return
    const square = readMap(text)
    guardFishing(s, square, changes)
    let selection: Selection = point ?? s.selection
    if (change.kind === 'loc') {
      const placed = change.before
        ? changes.flatMap((c) => (c.kind === 'loc' && c.after ? [c.after] : []))
        : square.locs.slice(-changes.length)
      selection = placed.length
        ? selectionOf(placed, s.map)
        : (point ?? { x: s.selection.x, z: s.selection.z, level: s.selection.level })
    }
    pushEdit(s, square, selection)
  } catch (e) {
    report(e)
  }
}
export function paintCollision(points: Point[], block: boolean) {
  const s = get()
  const changes: MapChange[] = []
  for (const p of points) {
    if (squareName(p.x, p.z) !== s.map || p.level !== s.selection.level)
      return report('Edit collision on the active square and plane.')
    const at = local(p)
    const tile = s.region[s.map].land.get(key(at)) ?? emptyTile
    const flags = block ? tile.flags | 1 : tile.flags & ~1
    if (flags > 32) return report('Cannot add a movement block to flags 32. No tiles changed.')
    if (flags !== tile.flags) changes.push({ kind: 'tile', at, tile: { ...tile, flags } })
  }
  edit(changes, points.at(-1))
}
export function transform(p: Partial<Placement>, turns = 0) {
  const items = group()
  if (!items.length) return
  const next = arrange(items, { ...items[0], ...p }, turns)
  if (p.shape !== undefined) next[0].shape = p.shape
  edit(items.map((before, i) => ({ kind: 'loc', before, after: next[i] })))
}
export function rotate(delta = 1) {
  const s = get()
  if (s.tool === 'Paste' || s.tool === 'Move' || (s.tool === 'Place' && s.brush?.kind === 'loc')) {
    set({ angle: (s.angle + delta + 4) % 4 })
  } else transform({}, delta)
}
export function remove() {
  edit(group().map((before) => ({ kind: 'loc', before })))
}
export function review(patch?: Patch) {
  const s = get()
  if (!patch && !dirty(s)) return
  const maps = Object.entries(s.drafts).map(([name, { before }]) => ({
    file: 'maps/' + name + '.jm2',
    before,
    after: s.region[name].source,
  }))
  set({
    panel: 'review',
    review: patch ? { kind: 'source', patches: [patch] } : { kind: 'maps', patches: [...s.related, ...maps] },
  })
}
export async function save() {
  const { review, related } = get()
  if (!review) return
  const { patches } = review
  let reload = false
  await task('Saving changes', async () => {
    await window.studio.save(patches)
    reload = review.kind === 'source' || !!related.length
    set({ drafts: {}, related: [], panel: null, review: undefined })
    notice(
      related.length
        ? 'Saved island and supporting files'
        : patches.length === 1
          ? 'Saved ' + patches[0].file
          : 'Saved ' + patches.length + ' squares',
    )
  })
  if (reload) await open('reload')
}
export function discard() {
  const s = get()
  if (s.review?.kind === 'maps') {
    const region = { ...s.region }
    for (const [name, draft] of Object.entries(s.drafts)) region[name] = readMap(draft.before)
    const { x, z, level } = s.selection
    set({
      region,
      drafts: {},
      related: [],
      selection: { x, z, level },
      undoStack: [],
      redoStack: [],
      selected: undefined,
    })
  }
  set({ panel: null, review: undefined, error: '' })
}
export function source(file: string, line = 1) {
  if (!ready()) return
  set({ modalSource: { file, line }, panel: 'source', review: undefined })
}
export function build(all: boolean | 'full' | 'clean' = false) {
  if (!ready()) return
  return task(typeof all === 'string' ? 'Compiling revision 289' : 'Packing maps', async () => {
    const result = await window.studio.build(typeof all === 'string' ? all : all ? '' : get().map)
    set({ result, panel: 'build' })
  })
}
export function play() {
  if (!ready()) return
  return task('Compiling and starting a local world', async () => {
    const result = await window.studio.play()
    set({ result })
    notice('Local world running. Close the playtest window to stop it.')
  })
}
