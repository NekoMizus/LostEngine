import type { AssetKind, LibrarySource, LibraryMode, LibraryInfo } from './import/api.ts'
import type { HudDraft } from './hud.ts'
import type { Activity, Design } from './gameplay.ts'
import type { ArtReview, ArtSelection, ArtLink } from './art.ts'
import { projectSpawn, spawnPoint, type SpawnDraft, type SpawnTarget } from './spawns.ts'
import { routeMaps, type Route, type RouteOptions } from './route.ts'
import {
  collisionTile,
  previewFix,
  type CollisionPreview,
  type Fix,
  type CollisionCatalog,
} from './collision.ts'
import type { BiomeOptions } from './biome.ts'
import { dungeonChanges, projectDungeon, type DungeonOptions } from './dungeon.ts'
import { projectRoom, roomCatalog, roomChanges, timber, type RoomDraft } from './room.ts'
import type { PrefabChange } from './prefabs.ts'
import { port, prepareIsland, seaman, symbols } from './island-content.ts'
import type { Island } from './island.ts'
import {
  adjacent,
  guardFishingSpot,
  sculpt,
  sculptFootprint,
  walkableBank,
  type SculptMode,
  type SculptFootprint,
} from './sculpt.ts'
import {
  arrange,
  biomeMaps,
  type BrushShape,
  type BrushCell,
  areaChanges,
  areaDefaults,
  type Area,
  type AreaStamp,
  type AreaLayers,
} from './tools.ts'
import { create } from 'zustand'
import { sessionChanged, usePlay } from './play-session.ts'
import type { PlayDraft } from './playtest.ts'
import type { Project, Region, Patch } from './api.ts'
import type { Recovery } from './checkpoint.ts'
import {
  emptyTile,
  modify,
  origin,
  readMap,
  squareName,
  type Point,
  type Placement,
  type MapChange,
  key,
} from '../formats/map.ts'
import type { Definition } from '../formats/definitions.ts'
import type { BuildResult } from '../packer/build.ts'
export type Selection = Point & { line?: number; extras?: { map: string; line: number }[] }
export type Tool =
  | 'Select'
  | 'Room'
  | 'Area'
  | 'Move'
  | 'Rotate'
  | 'Place'
  | 'Paint'
  | 'Sample'
  | 'Paste'
  | 'Collision'
  | 'Sculpt'
export type Panel =
  | 'newProject'
  | 'transfer'
  | 'history'
  | 'recover'
  | 'git'
  | 'shared'
  | 'extensions'
  | 'open'
  | 'review'
  | 'art'
  | 'releases'
  | 'game'
  | 'build'
  | 'help'
  | 'source'
  | 'script'
  | 'problems'
  | 'cache'
  | 'cacheCopy'
  | 'library'
  | 'island'
  | 'dungeon'
  | 'biome'
  | 'hud'
  | 'gameplay'
  | 'quest'
  | 'square'
  | null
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
export type MapEdit = { name: string; before: string; after: string; point: Point }
export type Frame = { edits: MapEdit[]; before: Snapshot; after: Snapshot }
type Draft = { before: string; point: Point }
type Review = { kind: 'maps' | 'source'; patches: Patch[] }
type State = {
  pending?: { names: string[]; run: () => void }
  project?: Project
  external: string[]
  recovery?: Recovery
  region: Region
  map: string
  selection: Selection
  focus: Point & { reset?: boolean; overhead?: boolean }
  layers: Set<Layer>
  tool: Tool
  placeLayer: PlaceLayer
  related: Patch[]
  sculptMode: SculptMode
  sculptShape: BrushShape
  sculptFalloff: boolean
  strength: number
  collisionMode: 'Block' | 'Clear' | 'Inspect edges' | 'Route'
  route?: Route
  routeOptions: RouteOptions
  showFailure: boolean
  direction: number
  channel: 'movement' | 'projectiles'
  collisionPreview?: CollisionPreview
  assetCategory: string
  browserTab: 'Assets' | 'References' | 'Prefabs'
  prefabAction?: PrefabChange
  angle: number
  size: number
  sampledShape?: number
  clipboard: Placement[]
  areaLayers: AreaLayers
  spawnDraft?: SpawnDraft
  room?: RoomDraft
  rectangle?: Area
  areaClipboard?: AreaStamp
  areaPreview?: AreaStamp
  brush?: Definition
  selected?: Definition
  drafts: Record<string, Draft>
  undoStack: Frame[]
  redoStack: Frame[]
  panel: Panel
  library?: {
    mode: LibraryMode
    source?: LibrarySource
    query?: string
    kind?: AssetKind
    profile?: LibraryInfo['profile']
    fromCache?: boolean
  }
  publishing?: boolean
  modalSource?: { file: string; line: number; initial?: string; link?: ArtLink }
  art?: ArtSelection
  artReview?: ArtReview
  sourceDirty?: boolean
  activity?: Activity
  hudDraft?: HudDraft
  gameDrafts: Partial<{ [K in Activity]: Extract<Design, { kind: K }> }>
  review?: Review
  result?: BuildResult
  game?: Awaited<ReturnType<typeof window.studio.previewGame>>
  busy: string
  cancelCacheCopy?: boolean
  cancelPlay?: boolean
  cancelProject?: boolean
  error: string
  message: string
}
const initial = { x: 3225, z: 3232, level: 0 }
export const useStudio = create<State>(() => ({
  map: '',
  external: [],
  gameDrafts: {},
  angle: 0,
  related: [],
  sculptMode: 'Land',
  sculptShape: 'Square',
  sculptFalloff: false,
  strength: 4,
  size: 1,
  clipboard: [],
  areaLayers: areaDefaults,
  region: {},
  selection: initial,
  focus: initial,
  layers: new Set<Layer>(['Terrain', 'Scenery', 'Upper levels']),
  tool: 'Select',
  placeLayer: 'Scenery',
  routeOptions: { size: 1, limit: 128 },
  showFailure: false,
  collisionMode: 'Block',
  direction: 0,
  channel: 'movement',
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
export function inspectEdge(from: Point, direction: number) {
  const s = get()
  const map = squareName(from.x, from.z)
  if (!s.region[map] || s.busy || s.pending || s.panel) return
  set({
    map,
    selection: { x: from.x, z: from.z, level: from.level },
    direction,
    tool: 'Collision',
    layers: showLayer('Collision'),
    collisionMode: 'Inspect edges',
    selected: undefined,
    error: '',
  })
}

useStudio.subscribe((s, prev) => {
  if (
    s.route &&
    (s.project !== prev.project || !s.layers.has('Collision') || s.route.start.level !== s.selection.level)
  )
    set({ route: undefined })
  if (s.showFailure && (s.route !== prev.route || s.routeOptions !== prev.routeOptions))
    set({ showFailure: false })
  const draft = s.spawnDraft
  if (
    draft &&
    (s.tool !== 'Select' ||
      s.selected ||
      !s.layers.has(draft.row.type === 'NPC' ? 'NPC spawns' : 'Ground items') ||
      s.map !== draft.map ||
      s.region[draft.map] !== draft.square ||
      s.project !== prev.project ||
      (draft === prev.spawnDraft && s.selection !== prev.selection))
  )
    set({ spawnDraft: undefined })
  const preview = s.collisionPreview
  if (
    preview &&
    (s.tool !== 'Collision' ||
      s.collisionMode !== 'Inspect edges' ||
      s.project !== prev.project ||
      s.selection !== prev.selection ||
      s.direction !== prev.direction ||
      s.region[preview.map] !== preview.square)
  )
    set({ collisionPreview: undefined })
})

export function stageFix(map: string, fix: Fix, catalog: CollisionCatalog) {
  const s = get()
  if (s.tool !== 'Collision' || s.collisionMode !== 'Inspect edges' || !s.region[map]) return
  try {
    set({ collisionPreview: previewFix(s.region[map], map, fix, catalog), error: '' })
  } catch (e) {
    set({ collisionPreview: undefined })
    report(e)
  }
}

export function applyFix(preview: CollisionPreview, catalog: CollisionCatalog) {
  editBatch([], (s, batch) => {
    const { map, square, fix } = preview
    if (s.collisionPreview !== preview || s.region[map] !== square)
      throw Error('Collision preview expired. Select the edge again.')
    const { change } = previewFix(square, map, fix, catalog)
    const at = fix.kind === 'terrain' ? fix.at : fix.loc
    const o = origin(map)
    batch.set(map, { point: { x: o.x + at.x, z: o.z + at.z, level: at.level }, changes: [change] })
    return () => s.selection
  })
}

useStudio.subscribe((s, prev) => {
  if (!s.room) return
  if (s.tool !== 'Room') set({ room: undefined })
  else if (
    s.project !== prev.project ||
    s.map !== prev.map ||
    s.selection.level !== prev.selection.level ||
    s.region[s.map] !== prev.region[s.map]
  )
    set({ tool: 'Select', room: undefined })
})

export function startRoom() {
  const {
    project,
    selection: { x, z, level },
    layers,
  } = get()
  if (!project) return
  const catalog = roomCatalog(project)
  const options = catalog.hasTimber ? timber : { floor: '', wall: '', doorway: '', roof: '' }
  set({
    tool: 'Room',
    room: { catalog, options, hideRoof: false },
    selection: { x, z, level },
    selected: undefined,
    layers: new Set(layers).add('Terrain').add('Scenery'),
    error: '',
    message: '',
  })
}
export function applyRoom() {
  editBatch([], (s, batch) => {
    if (s.tool !== 'Room' || !s.room) throw Error('Draw a room first.')
    const plan = projectRoom(s.region[s.map], s.map, s.selection.level, s.room)
    const changes = roomChanges(plan)
    const point = plan.entrance!
    batch.set(s.map, { point, changes })
    return () => point
  })
}

// A move owns rows in one snapshot. A copy is independent of later edits to that square.
useStudio.subscribe((s, prev) => {
  if (!s.rectangle && !s.areaPreview && !s.areaClipboard && s.tool !== 'Area') return
  if (s.project !== prev.project || s.map !== prev.map || s.selection.level !== prev.selection.level) {
    set({
      tool: s.tool === 'Area' ? 'Select' : s.tool,
      rectangle: undefined,
      areaPreview: undefined,
      areaClipboard: undefined,
    })
  } else if (s.tool !== 'Area' && (s.rectangle || s.areaPreview)) {
    set({ rectangle: undefined, areaPreview: undefined })
  } else if (s.region[s.map] !== prev.region[s.map] && (s.rectangle || s.areaPreview?.move)) {
    set({ rectangle: undefined, areaPreview: s.areaPreview?.move ? undefined : s.areaPreview })
  }
})

export function startArea() {
  const {
    selection: { x, z, level },
  } = get()
  set({
    tool: 'Area',
    angle: 0,
    areaLayers: areaDefaults,
    rectangle: undefined,
    areaPreview: undefined,
    selected: undefined,
    selection: { x, z, level },
    error: '',
    message: '',
  })
}
export function captureStamp(move = false) {
  const { rectangle: area, areaLayers: layers, tool } = get()
  if (tool !== 'Area' || !area || !Object.values(layers).some(Boolean)) return
  const stamp = { area, layers, move }
  if (move) set({ areaPreview: stamp, angle: 0, error: '', message: '' })
  else {
    set({ areaClipboard: stamp })
    notice('Area copied · Ctrl+V to paste')
  }
}
export function pasteArea() {
  const s = get()
  if (s.tool === 'Area' && s.areaClipboard)
    set({ areaPreview: s.areaClipboard, angle: 0, error: '', message: '' })
}
export function placeArea(target: Point) {
  editBatch([], (s, batch) => {
    const stamp = s.areaPreview
    if (s.tool !== 'Area' || !stamp || stamp.area.map !== s.map || target.level !== s.selection.level)
      throw Error('Select an area on the active plane.')
    const changes = areaChanges(s.region[s.map], stamp, target, s.angle)
    if (!changes.length) {
      if (stamp.move) set({ areaPreview: undefined, angle: 0 })
      notice('No changes to apply.')
    }
    batch.set(s.map, { point: target, changes })
    return () => target
  })
}

export function dirty(s = get()) {
  return !!s.related.length || !!Object.keys(s.drafts).length
}
export function selected(s: State) {
  if (s.selected || s.tool === 'Area' || s.tool === 'Room') return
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
      direction: 0,
      channel: 'movement',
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
    prefabAction: undefined,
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
export async function task(
  label: string,
  fn: () => Promise<void>,
  options?: { cancelCacheCopy?: boolean; cancelPlay?: boolean; cancelProject?: boolean },
) {
  if (get().busy) return
  set({
    busy: label,
    error: '',
    message: '',
    cancelCacheCopy: options?.cancelCacheCopy,
    cancelPlay: options?.cancelPlay,
    cancelProject: options?.cancelProject,
  })
  try {
    await fn()
  } catch (e) {
    report(e)
  } finally {
    set({ busy: '', cancelPlay: undefined, cancelProject: undefined, cancelCacheCopy: undefined })
  }
}
export function openLibrary(options: NonNullable<State['library']>) {
  if (options.mode === 'import') {
    if (!ready()) return
    if (get().hudDraft || Object.keys(get().gameDrafts).length)
      return report('Finish or discard design drafts before importing.')
  }
  set({ panel: 'library', library: options, error: '', message: '' })
}
export function closeLibrary() {
  if (!get().publishing) set({ panel: get().library?.fromCache ? 'cache' : null, library: undefined })
}
export function ready() {
  if (!dirty()) return true
  review()
  notice('Save or discard your map edits first.')
  return false
}
export async function open(mode: 'default' | 'choose' | 'reload' | number) {
  if (!ready()) return
  if (
    (mode === 'choose' || typeof mode === 'number') &&
    (get().hudDraft || Object.keys(get().gameDrafts).length) &&
    !confirm('Changing projects or revisions discards design drafts. Continue?')
  )
    return
  await task('Indexing project', () => loadProject(mode))
}
export function designGameplay(activity: Activity) {
  if (get().project?.revision === 289 && ready()) set({ panel: 'gameplay', activity, error: '', message: '' })
}
export function leaveArt() {
  return !get().sourceDirty || confirm('Discard unsaved art changes?')
}
export function openArt(art: ArtSelection) {
  if (get().project?.revision !== 289 || !ready() || (get().panel === 'art' && !leaveArt())) return
  set({ panel: 'art', art, artReview: undefined, error: '', message: '' })
}
export function closeArt() {
  if (get().artReview) set({ artReview: undefined, error: '' })
  else if (leaveArt()) set({ panel: null, art: undefined, error: '' })
}
export async function saveArt(review: ArtReview) {
  const previous = get().art
  await task('Saving asset', async () => {
    let file: string
    try {
      file = await window.studio.saveArt(review.reviewId)
    } catch (e) {
      set({ artReview: undefined })
      throw e
    }
    set({ panel: null, art: undefined, artReview: undefined })
    try {
      await loadProject('reload')
      const { kind, symbol } = review
      if (kind === 'sprite' || kind === 'synth' || kind === 'midi')
        openArt({ tool: kind, symbol, frame: previous?.frame })
      else {
        const category = kind === 'motion' ? 'seq' : kind === 'texture' ? 'texture' : 'model'
        set({ assetCategory: category })
        const asset = get().project?.catalog[category]?.find((d) => d.symbol === symbol)
        if (asset) choose(asset)
      }
      notice('Saved ' + file)
    } catch (e) {
      report(e)
      set({ error: 'Saved ' + file + ', but reload failed. Reload the project. ' + get().error })
    }
  })
}
export function discardGameplay() {
  const { activity, gameDrafts } = get()
  if (!activity) return
  const next = { ...gameDrafts }
  delete next[activity]
  set({ gameDrafts: next, panel: null, error: '' })
}
export async function createGameplay(reviewId: string) {
  await task('Saving gameplay', async () => {
    const file = await window.studio.createGameplay(reviewId)
    discardGameplay()
    try {
      await loadProject('reload')
      notice('Created ' + file + ' · Compile or play to test.')
    } catch (e) {
      report(e)
      set({ error: 'Created ' + file + ', but reload failed. Reload the project. ' + get().error })
    }
  })
}
export function newQuest() {
  if (ready()) set({ panel: 'quest', error: '' })
}
export function closeQuest() {
  if (!get().sourceDirty || confirm('Discard quest edits?')) set({ panel: null, error: '' })
}
export async function createQuest(reviewId: string) {
  await task('Creating quest', async () => {
    const file = await window.studio.createQuest(reviewId)
    set({ panel: null })
    try {
      await loadProject('reload')
      set({ assetCategory: 'files' })
      notice('Created ' + file)
    } catch (e) {
      report(e)
      set({ error: 'Created ' + file + ', but reload failed. Reload the project. ' + get().error })
    }
  })
}
export function newSquare() {
  if (ready()) set({ panel: 'square', error: '' })
}
export async function createSquare(reviewId: string) {
  await task('Creating square', async () => {
    const name = await window.studio.createSquare(reviewId)
    set({ panel: null })
    try {
      await loadProject('reload', name)
      notice('Created ' + name)
    } catch (e) {
      report(e)
      set({ error: 'Created ' + name + ', but reload failed. Reload the project. ' + get().error })
    }
  })
}
export async function loadProject(
  mode: 'default' | 'choose' | 'reload' | number,
  target?: string,
  created?: Project,
) {
  const project = created ?? (await window.studio.open(mode))
  if (!project) {
    if (target || mode === 'reload') throw Error('Project unavailable.')
    return
  }
  if (target && !project.maps.includes(target)) throw Error('Missing ' + target)
  if (project.root !== get().project?.root || project.revision !== get().project?.revision) sessionChanged()
  const keepView = mode === 'reload' || typeof mode === 'number'
  const current = keepView ? get().map : project.start ? owner(project.start) : 'm50_50'
  const previous = get().selection
  const map = target ?? (project.maps.includes(current) ? current : project.maps[0])
  set({
    project,
    external: [],
    recovery: undefined,
    hudDraft:
      get().project?.root === project.root && get().project?.revision === project.revision
        ? get().hudDraft
        : undefined,
    gameDrafts: get().project?.root === project.root && project.revision === 289 ? get().gameDrafts : {},
    region: {},
    map: '',
    brush: undefined,
    placeLayer: 'Scenery',
    collisionMode: 'Block',
    direction: 0,
    channel: 'movement',
    assetCategory: 'loc',
    browserTab: 'Assets',
    prefabAction: undefined,
    clipboard: [],
    angle: 0,
    size: 1,
    sampledShape: undefined,
    selected: undefined,
    panel: null,
    art: undefined,
    artReview: undefined,
    result: undefined,
    related: [],
    drafts: {},
    review: undefined,
    undoStack: [],
    redoStack: [],
    tool: 'Select',
  })
  // A teammate may have left a malformed or incomplete JM2 in the initial
  // region. Preserve access to the checkpoint and its diff in that case.
  const recovery = await window.studio.recovery()
  let region: Region
  try {
    region = await window.studio.region(map)
  } catch (error) {
    if (!recovery) throw error
    set({ recovery, panel: 'recover' })
    report(error)
    return
  }
  const o = origin(map)
  const sameSquare = !target && keepView && map === current
  const focus = sameSquare
    ? { x: previous.x, z: previous.z, level: previous.level }
    : !target && project.start && owner(project.start) === map
      ? project.start
      : !target && map === 'm50_50'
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
  if (recovery) set({ recovery, panel: 'recover' })
  else if (project.playIssues?.length)
    notice('Map editing available · Check project diagnostics before Play.')
}
function owner(p: Point) {
  return squareName(p.x, p.z)
}

export function cancelPending() {
  if (get().pending) set({ pending: undefined })
}

// A deferred gesture belongs to one project, selection and tool configuration.
function withSquares(names: string[], run: () => void) {
  const s = get()
  if (!s.map || s.busy || s.panel || s.pending) return
  const missing = names.find((n) => (s.project ? !s.project.maps.includes(n) : !s.region[n]))
  if (missing) return report('Destination outside existing maps: ' + missing + '. No changes made.')
  if (names.every((n) => s.region[n])) return run()
  set({ pending: { names, run }, error: '' })
}

// Serialize background reads and replace the pending list when the camera moves.
export function mapStream() {
  const project = get().project
  const available = new Set(project?.maps)
  const failed = new Set<string>()
  let wanted: string[] = []
  let preview = new Set<string>()
  let route = new Set<string>()
  const unsubscribe = useStudio.subscribe((s, prev) => {
    if (s.route !== prev.route || s.routeOptions.limit !== prev.routeOptions.limit) {
      route = new Set(
        s.route ? routeMaps(s.route.start, s.routeOptions.limit).filter((n) => available.has(n)) : [],
      )
      for (const n of route) failed.delete(n)
      if (route.size) void load()
    }
    if ((s.panel === 'biome' || s.panel === 'dungeon') && prev.panel !== s.panel && s.rectangle && project)
      for (const name of biomeMaps(project, s.rectangle)) failed.delete(name)
    if (!s.pending) return
    if (
      s.project !== project ||
      s.busy ||
      s.panel ||
      s.selection !== prev.selection ||
      s.tool !== prev.tool ||
      s.brush !== prev.brush ||
      s.angle !== prev.angle ||
      s.size !== prev.size ||
      s.collisionMode !== prev.collisionMode ||
      s.sculptMode !== prev.sculptMode ||
      s.strength !== prev.strength ||
      s.sculptShape !== prev.sculptShape ||
      s.sculptFalloff !== prev.sculptFalloff ||
      s.layers !== prev.layers ||
      s.clipboard !== prev.clipboard ||
      s.undoStack !== prev.undoStack
    ) {
      cancelPending()
    } else if (s.pending !== prev.pending) {
      for (const name of s.pending.names) failed.delete(name)
      void load()
    }
  })
  let loading = false
  let stopped = false
  async function load() {
    if (loading) return
    loading = true
    try {
      while (!stopped && project === get().project) {
        const { pending, region: current } = get()
        if (pending && pending.names.every((n) => current[n])) {
          cancelPending()
          pending.run()
          continue
        }
        const queue = new Set([...(pending?.names ?? []), ...preview, ...route, ...wanted])
        const names = [...queue].filter((n) => !current[n] && !failed.has(n)).slice(0, 4)
        if (!names.length) break
        try {
          const result = await window.studio.squares(names)
          if (stopped || project !== get().project) return
          const region = { ...get().region }
          for (const n of names) {
            if (!result[n]) throw Error(n + ' — Missing square')
            if (wanted.includes(n) || preview.has(n) || route.has(n) || get().pending?.names.includes(n))
              region[n] ??= result[n]
          }
          set({ region })
        } catch (e) {
          if (stopped || project !== get().project) return
          const bad = names.find((n) => String(e).includes(n + ' —'))
          const errors = bad ? [bad] : names
          for (const n of errors) failed.add(n)
          const blocked = get().pending?.names.some((n) => errors.includes(n) && !get().region[n])
          if (blocked) cancelPending()
          if (blocked || errors.some((n) => wanted.includes(n) || preview.has(n) || route.has(n))) report(e)
        }
      }
    } finally {
      loading = false
    }
  }
  return {
    preview(names: string[]) {
      preview = new Set(names.filter((n) => available.has(n)))
      if (preview.size) void load()
    },
    request(names: string[], keep: Set<string>) {
      wanted = names
      const { region, map, drafts, selection, pending } = get()
      const pinned = new Set([
        map,
        ...preview,
        ...route,
        ...(pending?.names ?? []),
        ...(selection.extras ?? []).map((p) => p.map),
      ])
      const remove = Object.keys(region).filter((n) => !pinned.has(n) && !drafts[n] && !keep.has(n))
      if (remove.length) {
        const next = { ...region }
        for (const n of remove) delete next[n]
        set({ region: next })
      }
      void load()
    },
    stop() {
      stopped = true
      unsubscribe()
      cancelPending()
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
// Group geometry and clipboard offsets are in world coordinates. JM2 rows are map-local.
export function group(s = get()) {
  const p = selected(s)
  if (!p) return []
  const items = [{ ...p, ...world(p, s.map) }]
  const byMap = new Map<string, Map<number, Placement>>()
  for (const { map, line } of s.selection.extras ?? []) {
    if (!byMap.has(map)) byMap.set(map, new Map(s.region[map].locs.map((l) => [l.line, l])))
    const loc = byMap.get(map)!.get(line)
    if (!loc) return []
    items.push({ ...loc, ...world(loc, map) })
  }
  return items
}
function selectionOf(items: Placement[]): Selection {
  const { x, z, level, line } = items[0]
  return { x, z, level, line, extras: items.slice(1).map((p) => ({ map: owner(p), line: p.line })) }
}
export function togglePlacement(loc: Placement, map = get().map) {
  const items = group()
  const { x, z, level } = world(loc, map)
  const rest = items.filter((p) => owner(p) !== map || p.line !== loc.line)
  const next = rest.length === items.length ? [{ ...loc, x, z, level }, ...items] : rest
  set({
    map: next.length ? owner(next[0]) : map,
    selection: next.length ? selectionOf(next) : { x, z, level },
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
  const to = forward ? frame.after : frame.before
  const map = owner(to.selection)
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
  const target = (redo ? frame.after : frame.before).selection
  // A stroke can start away from the previous selection. Its clean map may have been evicted.
  const required = new Set([owner(target), ...(target.extras ?? []).map((p) => p.map)])
  for (const edit of frame.edits) required.delete(edit.name)
  withSquares([...required], () => {
    try {
      set({
        ...applyFrame(get(), frame, redo),
        ...(owner(target) !== s.map ? { focus: { ...target }, tool: 'Select' as Tool } : {}),
        undoStack: redo ? other : rest,
        redoStack: redo ? rest : other,
      })
    } catch (e) {
      report(e)
    }
  })
}

function pushEdit(s: State, edits: MapEdit[], parsed: Region, selection: Selection, related = s.related) {
  const frame: Frame = {
    edits,
    before: { selection: s.selection, related: s.related },
    after: { selection, related },
  }
  set({
    ...applyFrame(s, frame, true, parsed),
    ...(s.tool === 'Move' ? { tool: 'Select' as Tool } : {}),
    undoStack: [...s.undoStack.slice(-99), frame],
    redoStack: [],
  })
}
export function pendingName(id: number) {
  const symbol = get().related.find((p) => p.allocate?.id === id)?.allocate?.symbol
  if (symbol) return symbol === symbols.ferry ? 'Island Ferryman' : 'Fishing spot'
}
function liveSpawn(s: State, target: SpawnTarget) {
  return (
    target.map === s.map && s.region[s.map] === target.square && target.square.spawns.includes(target.row)
  )
}

export function inspectSpawn(target: SpawnTarget) {
  const s = get()
  if (s.busy || s.panel || s.pending || !liveSpawn(s, target)) return
  const selection = spawnPoint(target)
  const { id, count, type } = target.row
  set({
    selection,
    tool: 'Select',
    selected: undefined,
    error: '',
    layers: showLayer(type === 'NPC' ? 'NPC spawns' : 'Ground items'),
    spawnDraft: { ...target, fields: { ...selection, id, count } },
  })
}

export function previewSpawn(draft: SpawnDraft, s = get()) {
  const { map, row, fields } = draft
  return projectSpawn(s.project!, s.region, map, row.type, fields, pendingName(fields.id), row)
}

export function applySpawn(draft: SpawnDraft) {
  editBatch([], (s, batch) => {
    if (s.spawnDraft !== draft || !liveSpawn(s, draft)) throw Error('Select the spawn again.')
    const { error, changed, point, at } = previewSpawn(draft, s)
    if (error || !point) throw Error(error)
    const {
      map,
      row,
      fields: { id, count },
    } = draft
    if (changed)
      batch.set(map, { point, changes: [{ kind: 'spawn', type: row.type, before: row, at, id, count }] })
    return () => point
  })
}

export function removeSpawn(target: SpawnTarget) {
  editBatch([], (s, batch) => {
    if (!liveSpawn(s, target)) throw Error('Select the spawn again.')
    const { map, row } = target
    const point = spawnPoint(target)
    batch.set(map, {
      point,
      changes: [
        {
          kind: 'spawn',
          type: row.type,
          before: row,
          at: row,
          id: row.id,
          count: row.count,
          remove: true,
        },
      ],
    })
    return () => point
  })
}

export function previewPlacement(point: Point, brush: Definition, s = get()) {
  const type = brush.kind === 'npc' ? 'NPC' : 'OBJ'
  return projectSpawn(s.project!, s.region, s.map, type, { ...point, id: brush.id, count: 1 })
}

export function placeSpawn(point: Point, brush: Definition) {
  const { map } = get()
  const type = brush.kind === 'npc' ? 'NPC' : 'OBJ'
  editBatch(previewPlacement(point, brush).names, (s, batch) => {
    const { error, at, asset } = previewPlacement(point, brush, s)
    if (error || asset?.kind !== brush.kind) throw Error(error || 'Choose a compatible spawn.')
    batch.set(map, { point, changes: [{ kind: 'spawn', type, at, id: brush.id, count: 1 }] })
    return () => point
  })
}

// Only a changed water tile or a lost bank can strand a spot. Read both
// snapshots in world coordinates so a single stroke can also replace a bank.
function guardFishing(s: State, batch: Batch, region: Region) {
  if (
    !s.project?.catalog ||
    ![...batch.values()].some(({ changes }) => changes.some((c) => c.kind === 'tile'))
  )
    return
  const floor = s.project.catalog.flo?.find((d) => d.symbol === 'water' && d.id >= 0)
  if (!floor) return
  const water = floor.id + 1
  const fish = new Set(pendingFishingIds(s.related))
  for (const d of s.project.catalog.npc ?? []) if (d.name === 'Fishing spot') fish.add(d.id)
  if (!fish.size) return
  const maps = new Set(s.project.maps)
  const required = new Set(batch.keys())
  const before = (p: Point) => s.region[owner(p)]?.land.get(key(local(p)))
  const after = (p: Point) => region[owner(p)]?.land.get(key(local(p)))
  function check(spot: Point, bank: boolean) {
    const name = owner(spot)
    if (!maps.has(name)) return
    required.add(name)
    if (!region[name]?.npcs.get(key(local(spot)))?.some((id) => fish.has(id))) return
    const banks = bank ? adjacent(spot) : []
    if (!banks.some((p) => walkableBank(after(p), water))) {
      for (const p of banks) if (maps.has(owner(p))) required.add(owner(p))
      if (banks.some((p) => maps.has(owner(p)) && !region[owner(p)])) return
    }
    guardFishingSpot(water, spot, banks, before, after)
  }
  for (const [name, { changes }] of batch) {
    const base = origin(name)
    for (const change of changes) {
      if (change.kind !== 'tile') continue
      const { x, z, level } = change.at
      const p = { x: base.x + x, z: base.z + z, level }
      const prev = before(p)
      const next = after(p)
      if (prev?.o === water && next?.o !== water) check(p, false)
      if (walkableBank(prev, water) && !walkableBank(next, water))
        for (const spot of adjacent(p)) check(spot, true)
    }
  }
  const names = [...required]
  if (names.some((name) => !region[name])) return names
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
    sculptShape: 'Square',
    sculptFalloff: false,
  })
}
export function projectSculpt(brush: SculptFootprint, s = get()) {
  const { catalog } = s.project!
  return sculpt(
    s.region,
    catalog,
    brush,
    (id) =>
      pendingName(id) === 'Fishing spot' ||
      !!catalog.npc?.some((d) => d.id === id && d.name === 'Fishing spot'),
  )
}
export function sculptStroke(cells: BrushCell[], start: Point) {
  const { project, sculptMode, strength } = get()
  if (!project || !cells.length) return
  const brush = sculptFootprint(cells, start, sculptMode, strength, new Set(project.maps))
  editBatch(brush.names, (s, batch) => {
    if (s.selection.level !== 0) throw Error('Sculpt terrain on plane 0.')
    const { changes } = projectSculpt(brush, s)
    for (const { at, tile } of changes.values()) add(batch, at, { kind: 'tile', at: local(at), tile })
    return () => start
  })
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
    pushEdit(
      get(),
      [{ name: s.map, before: s.region[s.map].source, after: text, point: selection }, ...linked],
      { [s.map]: readMap(text) },
      selection,
      supporting,
    )
    set({
      tool: 'Select',
      panel: null,
      layers: visible,
      focus: { ...selection, reset: true, overhead: true },
    })
    notice(name + ' is ready to review. Ctrl+Z undoes the whole island.')
  })
}
type Batch = Map<string, { point: Point; changes: MapChange[] }>
function add(batch: Batch, p: Point, change: MapChange) {
  const name = owner(p)
  if (!batch.has(name)) batch.set(name, { point: { x: p.x, z: p.z, level: p.level }, changes: [] })
  batch.get(name)!.changes.push(change)
}

// Parse every proposed text before publishing any of the new squares.
function editBatch(names: string[], prepare: (s: State, batch: Batch) => (region: Region) => Selection) {
  withSquares(names, () => {
    const s = get()
    try {
      const batch: Batch = new Map()
      const select = prepare(s, batch)
      commitBatch(s, batch, select, (required) => editBatch([...new Set([...names, ...required])], prepare))
    } catch (e) {
      report(e)
    }
  })
}

function commitBatch(
  s: State,
  batch: Batch,
  select: (region: Region) => Selection,
  retry?: (names: string[]) => void,
) {
  const edits: MapEdit[] = []
  const parsed: Region = {}
  for (const [name, { point, changes }] of batch) {
    const before = s.region[name]
    if (changes.length > 1 && changes.some((c) => c.kind === 'spawn' && c.before))
      throw Error('Edit an individual spawn separately from other map changes.')
    // LOC row numbers refer to the original text. Patch those before shifting any other rows.
    let after = before.source
    for (const kind of ['loc', 'tile', 'NPC', 'OBJ']) {
      const section = changes.filter((c) => (c.kind === 'spawn' ? c.type : c.kind) === kind)
      if (section.length) after = modify(after, section)
    }
    if (after === before.source) continue
    parsed[name] = readMap(after)
    edits.push({ name, point, before: before.source, after })
  }
  if (!edits.length) return
  const region = { ...s.region, ...parsed }
  const required = guardFishing(s, batch, region)
  if (required) {
    if (retry) return retry(required)
    throw Error('Waiting for ' + required.find((name) => !region[name]) + ' to check fishing banks.')
  }
  pushEdit(s, edits, parsed, select(region))
}

export function startBiome() {
  const s = get()
  if (s.selection.level !== 0) return report('Switch to plane 0 to generate a biome.')
  if (!s.rectangle || s.areaPreview) {
    startArea()
    notice('Drag a rectangle, then choose Generate Biome in Area options.')
    return
  }
  set({ panel: 'biome', error: '', message: '' })
}

export function pendingFishingIds(related: Patch[]) {
  return related.flatMap(({ allocate }) =>
    allocate && (allocate.symbol === symbols.saltfish || allocate.symbol === symbols.freshfish)
      ? [allocate.id]
      : [],
  )
}

export async function applyBiome(area: Area, options: BiomeOptions) {
  try {
    const { projectBiome, biomeCatalog, biomeChanges } = await import('./biome.ts')
    const s = get()
    if (s.busy || s.pending || s.panel !== 'biome') return
    if (
      !s.project ||
      s.tool !== 'Area' ||
      s.rectangle !== area ||
      s.areaPreview ||
      area.map !== s.map ||
      s.selection.level !== 0
    )
      throw Error('Select a ground area again.')
    const plan = projectBiome(s.region, area, biomeCatalog(s.project, pendingFishingIds(s.related)), options)
    const center = area.cells[Math.floor(area.width / 2) * area.length + Math.floor(area.length / 2)]
    const point = { x: area.anchor.x + center.x, z: area.anchor.z + center.z, level: 0 }
    commitBatch(s, new Map([[s.map, { point, changes: biomeChanges(plan) }]]), () => point)
    set({
      panel: null,
      tool: 'Select',
      focus: point,
      layers: new Set(s.layers).add('Terrain').add('Scenery'),
    })
    notice('Biome ready. Ctrl+Z undoes the entire patch.')
  } catch (e) {
    report(e)
  }
}

export function startDungeon() {
  const s = get()
  if (!s.rectangle || s.areaPreview) {
    startArea()
    notice('Drag a rectangle, then choose Generate Dungeon in Area options.')
    return
  }
  set({ panel: 'dungeon', error: '', message: '' })
}

export function applyDungeon(area: Area, options: DungeonOptions) {
  const s = get()
  if (s.busy || s.pending || s.panel !== 'dungeon') return
  try {
    if (
      !s.project ||
      s.tool !== 'Area' ||
      s.rectangle !== area ||
      s.areaPreview ||
      area.map !== s.map ||
      area.anchor.level !== s.selection.level
    )
      throw Error('Select an area on the active plane again.')
    const plan = projectDungeon(s.region[s.map], area, roomCatalog(s.project), options)
    const point = plan.entrance
    commitBatch(s, new Map([[s.map, { point, changes: dungeonChanges(plan) }]]), () => point)
    set({
      panel: null,
      tool: 'Select',
      focus: point,
      layers: new Set(s.layers).add('Terrain').add('Scenery'),
    })
    notice('Dungeon ready. Ctrl+Z undoes the entire dungeon.')
  } catch (e) {
    report(e)
  }
}

export function edit(input: MapChange | MapChange[], point?: Point) {
  const changes = Array.isArray(input) ? input : [input]
  if (!changes.length) return
  editBatch([], (s, batch) => {
    const change = changes[0]
    const { x, z, level } = point ?? s.selection
    const at = { x, z, level }
    batch.set(s.map, { point: at, changes })
    return (region) => {
      if (change.kind !== 'loc') return at
      const placed = change.before
        ? changes.flatMap((c) => (c.kind === 'loc' && c.after ? [c.after] : []))
        : region[s.map].locs.slice(-changes.length)
      return placed.length ? selectionOf(placed.map((l) => ({ ...l, ...world(l, s.map) }))) : at
    }
  })
}

export function paintCollision(points: Point[], block: boolean) {
  paintTiles(points, { block })
}

export function paintTiles(
  points: Point[],
  brush: { block: boolean } | { field: 'o' | 'u'; value: number },
  end = points.at(-1),
) {
  if (!end) return
  editBatch([...new Set(points.map(owner))], (s, batch) => {
    for (const p of points) {
      if (p.level !== s.selection.level) throw Error('Paint on the active plane.')
      const at = local(p)
      const tile = s.region[owner(p)].land.get(key(at)) ?? emptyTile
      if ('block' in brush) {
        if (!!(tile.flags & 1) !== brush.block)
          add(batch, p, collisionTile(s.region[owner(p)], at, brush.block))
      } else if (tile[brush.field] !== brush.value) {
        add(batch, p, { kind: 'tile', at, tile: { ...tile, [brush.field]: brush.value } })
      }
    }
    return () => ({ x: end.x, z: end.z, level: end.level })
  })
}

// Snapshot every source row. Keep in-square updates in place and append incoming rows
// in group order. Track row positions by index, since identical placements may stack.
export function placeScenery(next: Placement[], originals: Placement[] = []) {
  if (!next.length && !originals.length) return
  if (next.length && originals.length && next.length !== originals.length)
    return report('Each moved placement needs a destination.')
  const names = [...new Set([...originals, ...next].map(owner))]
  editBatch(names, (s, batch) => {
    const kept = new Map<string, Map<number, number>>()
    const appended = new Map<string, number>()
    const deleted = new Map<string, Set<number>>()
    const indices: number[] = []
    for (const [i, p] of originals.entries()) {
      const name = owner(p)
      const before = { ...p, ...local(p) }
      const dest = next[i]
      if (dest && owner(dest) === name) {
        add(batch, p, { kind: 'loc', before, after: { ...dest, ...local(dest) } })
      } else {
        if (!deleted.has(name)) deleted.set(name, new Set())
        deleted.get(name)!.add(p.line)
        add(batch, p, { kind: 'loc', before })
      }
    }
    for (const [i, p] of next.entries()) {
      const name = owner(p)
      const source = originals[i]
      if (source && owner(source) === name) {
        if (!kept.has(name)) {
          const rows = s.region[name].locs.filter((l) => !deleted.get(name)?.has(l.line))
          kept.set(name, new Map(rows.map((l, i) => [l.line, i])))
        }
        indices.push(kept.get(name)!.get(source.line)!)
      } else {
        const index = appended.get(name) ?? s.region[name].locs.length - (deleted.get(name)?.size ?? 0)
        indices.push(index)
        appended.set(name, index + 1)
        add(batch, p, { kind: 'loc', after: { ...p, ...local(p), line: 0 } })
      }
    }
    return (region) => {
      const { x, z, level } = s.selection
      return next.length
        ? selectionOf(next.map((p, i) => ({ ...p, line: region[owner(p)].locs[indices[i]].line })))
        : { x, z, level }
    }
  })
}

export function transform(p: Partial<Placement>, turns = 0) {
  const items = group()
  if (!items.length) return
  const o = origin(get().map)
  const target = { ...items[0], ...p }
  if (p.x !== undefined) target.x += o.x
  if (p.z !== undefined) target.z += o.z
  const next = arrange(items, target, turns)
  if (p.shape !== undefined) next[0].shape = p.shape
  placeScenery(next, items)
}
export function rotate(delta = 1) {
  const s = get()
  if (s.tool === 'Area' && !s.areaPreview) return
  if (
    s.tool === 'Area' ||
    s.tool === 'Paste' ||
    s.tool === 'Move' ||
    (s.tool === 'Place' && s.brush?.kind === 'loc')
  ) {
    set({ angle: (s.angle + delta + 4) % 4 })
  } else transform({}, delta)
}
export function remove() {
  placeScenery([], group())
}
export function draftPatches(patch?: Patch) {
  const s = get()
  const maps = Object.entries(s.drafts).map(([name, { before }]) => ({
    file: 'maps/' + name + '.jm2',
    before,
    after: s.region[name].source,
  }))
  const patches = [...s.related, ...maps]
  if (patch) patches.push(patch)
  return patches
}
export function review(patch?: Patch) {
  if (!patch && !dirty()) return
  const patches = draftPatches(patch)
  set({ panel: 'review', review: { kind: patch ? 'source' : 'maps', patches } })
}
export async function save() {
  const { review, related, modalSource } = get()
  if (!review) return
  const { patches } = review
  const created = patches.find((p) => p.create)
  await task('Saving changes', async () => {
    await window.studio.save(patches)
    set({ drafts: {}, related: [], panel: null, review: undefined, modalSource: undefined })
    if (review.kind === 'source' || related.length) {
      try {
        await loadProject('reload')
        if (created) set({ assetCategory: 'files' })
        const project = get().project
        const copy = patches.length === 1 && patches[0].allocate
        const kind = patches[0].file.split('.').at(-1)!
        if (
          copy &&
          project?.revision === 289 &&
          (kind === 'obj' || kind === 'npc' || (kind === 'loc' && modalSource?.link?.kind === 'model'))
        ) {
          const asset = project.catalog[kind]?.find((d) => d.id === copy.id && d.symbol === copy.symbol)
          if (asset) choose(asset)
        }
      } catch (e) {
        report(e)
        set({ error: 'Changes saved, but reload failed. Reload the project. ' + get().error })
        return
      }
    }
    notice(
      created
        ? 'Saved ' + created.file + (patches.length > 1 ? ' and related changes' : '')
        : related.length
          ? 'Saved island and supporting files'
          : patches.length === 1
            ? 'Saved ' + patches[0].file
            : 'Saved ' + patches.length + ' squares',
    )
  })
}
export function discard() {
  const s = get()
  if (s.review && dirty(s)) {
    const region = { ...s.region }
    for (const [name, draft] of Object.entries(s.drafts)) region[name] = readMap(draft.before)
    const { x, z, level } = s.selection
    set({
      region,
      ...(s.room ? { tool: 'Select' as const } : {}),
      rectangle: undefined,
      areaPreview: undefined,
      areaClipboard: undefined,
      drafts: {},
      related: [],
      selection: { x, z, level },
      undoStack: [],
      redoStack: [],
      selected: undefined,
    })
  }
  set({ panel: null, review: undefined, modalSource: undefined, error: '' })
}
export function source(file: string, line = 1, link?: ArtLink) {
  if (!ready()) return
  set({
    modalSource: { file, line, link },
    panel: 'source',
    review: undefined,
    art: undefined,
    artReview: undefined,
  })
}
export function previewGame() {
  if (!ready()) return
  return task('Compiling a clean local game', async () => {
    const game = await window.studio.previewGame()
    set({ game, panel: 'game' })
  })
}
export function build(all: boolean | 'full' | 'clean' = false) {
  if (!ready()) return
  return task(
    typeof all === 'string' ? 'Compiling revision ' + get().project?.revision : 'Packing maps',
    async () => {
      const result = await window.studio.build(typeof all === 'string' ? all : all ? '' : get().map)
      set({ result, panel: 'build' })
    },
  )
}
export function playDraft(patch?: Patch) {
  const s = get()
  if (s.pending) return report('Finish the current edit before testing.')
  const patches = structuredClone(s.review?.patches ?? draftPatches(patch))
  const files = [
    ...s.related.map((p) => p.file),
    ...Object.keys(s.drafts).map((name) => 'maps/' + name + '.jm2'),
  ]
  if (s.review?.kind === 'source') files.push(s.review.patches.at(-1)!.file)
  else if (patch) files.push(patch.file)
  return play(true, { patches, files })
}
export function play(muted = false, draft?: PlayDraft, debug = false) {
  if (!draft && !ready()) return
  const controls = usePlay.getState().controls
  return task(
    draft ? 'Compiling a temporary draft' : 'Compiling and starting a local world',
    async () => {
      const result = await window.studio.play(muted, { draft, controls, debug })
      if (!draft) set({ result })
      notice(
        draft
          ? 'Temporary draft running · Close all clients to discard the build.'
          : 'Local world running · Use Playtest tools to manage clients.',
      )
    },
    { cancelPlay: true },
  )
}
