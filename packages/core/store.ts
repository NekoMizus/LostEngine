import { create } from 'zustand'
import type { Project, Region, Patch } from './api.ts'
import {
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
export type Selection = Point & { line?: number }
export type Tool = 'Select' | 'Move' | 'Rotate' | 'Place' | 'Paint'
export type Panel = 'open' | 'review' | 'build' | 'help' | 'source' | 'problems' | 'cache' | null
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
type Frame = { text: string; selection: Selection }
type State = {
  project?: Project
  region: Region
  map: string
  selection: Selection
  focus: Point & { reset?: boolean }
  layers: Set<Layer>
  tool: Tool
  brush?: Definition
  selected?: Definition
  saved: string
  undoStack: Frame[]
  redoStack: Frame[]
  panel: Panel
  modalSource?: { file: string; line: number }
  patch?: Patch
  result?: BuildResult
  busy: string
  error: string
  message: string
}
const initial = { x: 3225, z: 3232, level: 0 }
export const useStudio = create<State>(() => ({
  map: '',
  region: {},
  selection: initial,
  focus: initial,
  layers: new Set<Layer>(['Terrain', 'Scenery', 'Upper levels']),
  tool: 'Select',
  saved: '',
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
  return !!s.map && s.saved !== s.region[s.map]?.source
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
export function toggle(layer: Layer) {
  const layers = new Set(get().layers)
  if (!layers.delete(layer)) layers.add(layer)
  set({ layers })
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
      selected: undefined,
      panel: null,
      result: undefined,
      saved: '',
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
      saved: region[map].source,
      selection: loc ? world(loc, map) : focus,
      focus: { ...focus, reset: true },
    })
  })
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
  if (name === get().map) {
    set(update)
    return
  }
  if (!ready()) return
  await task('Loading ' + name, async () => {
    const region = await window.studio.region(name)
    set({ ...update, map: name, region, saved: region[name].source, undoStack: [], redoStack: [] })
  })
}
function snapshot(s: State): Frame {
  return { text: s.region[s.map].source, selection: s.selection }
}
function restore(frame: Frame, undoStack: Frame[], redoStack: Frame[]) {
  const s = get()
  set({
    region: { ...s.region, [s.map]: readMap(frame.text) },
    selection: frame.selection,
    undoStack,
    redoStack,
    selected: undefined,
    error: '',
  })
}
export function undo(redo = false) {
  const s = get()
  if (!s.map || s.busy) return
  const stack = redo ? s.redoStack : s.undoStack
  const prev = stack.at(-1)
  if (!prev) return
  const rest = stack.slice(0, -1),
    other = [...(redo ? s.undoStack : s.redoStack), snapshot(s)]
  restore(prev, redo ? other : rest, redo ? rest : other)
}
export function edit(change: MapChange, point?: Point) {
  const s = get()
  if (s.busy || !s.map) return
  try {
    const prev = snapshot(s)
    const text = modify(prev.text, change)
    if (text === prev.text) return
    const square = readMap(text)
    let selection: Selection = point ?? s.selection
    if (change.kind === 'loc') {
      const p = change.after ? (change.before ? change.after : square.locs.at(-1)) : undefined
      selection = p ? world(p, s.map) : { x: s.selection.x, z: s.selection.z, level: s.selection.level }
    }
    set({
      region: { ...s.region, [s.map]: square },
      selection,
      undoStack: [...s.undoStack.slice(-99), prev],
      redoStack: [],
      selected: undefined,
      error: '',
    })
  } catch (e) {
    report(e)
  }
}
export function transform(p: Partial<Placement>) {
  const loc = selected(get())
  if (loc) edit({ kind: 'loc', before: loc, after: { ...loc, ...p } })
}
export function rotate(delta = 1) {
  const loc = selected(get())
  if (loc) transform({ angle: (loc.angle + delta + 4) % 4 })
}
export function remove() {
  const before = selected(get())
  if (before) edit({ kind: 'loc', before })
}
export function review(patch?: Patch) {
  const s = get()
  if (!patch && !dirty()) return
  set({
    panel: 'review',
    patch: patch ?? { file: 'maps/' + s.map + '.jm2', before: s.saved, after: s.region[s.map].source },
  })
}
export async function save() {
  const patch = get().patch!
  const map = patch.file.startsWith('maps/')
  let reload = false
  await task('Saving changes', async () => {
    await window.studio.save(patch)
    if (map) set({ saved: patch.after })
    else reload = true
    set({ panel: null, patch: undefined })
    notice('Saved ' + patch.file)
  })
  if (reload) await open('reload')
}
export function discard() {
  const s = get()
  if (s.patch?.file.startsWith('maps/'))
    restore({ text: s.saved, selection: { ...s.selection, line: undefined } }, [], [])
  set({ panel: null, patch: undefined, error: '' })
}
export function source(file: string, line = 1) {
  if (!ready()) return
  set({ modalSource: { file, line }, panel: 'source', patch: undefined })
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
