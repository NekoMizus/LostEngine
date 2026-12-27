import fs from 'node:fs'
import path from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { fingerprint } from './backups.ts'
import { readText, withStagedFile } from './files.ts'
import { unpack, type Checkpoint, type MapSession, type Recovery } from './checkpoint.ts'
import type { Workspace } from './project.ts'
import type { Patch } from './api.ts'
import type { Selection } from './store.ts'
import { readMap, squareName } from '../formats/map.ts'

type Scope = Pick<Workspace, 'root' | 'revision'>
export function recoveryFile(folder: string, { root, revision }: Scope) {
  return path.join(folder, 'draft-' + fingerprint(JSON.stringify([root, revision])) + '.json.gz')
}
export function forgetDraft(folder: string, ws: Scope, id?: string) {
  const file = recoveryFile(folder, ws)
  if (id && fingerprint(fs.readFileSync(file)) !== id)
    throw Error('The checkpoint changed. Inspect it again.')
  fs.rmSync(file, { force: true })
}
const validMap = /^m\d+_\d+$/
function fields(object: object, allowed: string[]) {
  if (
    !object ||
    typeof object !== 'object' ||
    Array.isArray(object) ||
    Object.keys(object).some((key) => !allowed.includes(key))
  )
    throw Error('Unexpected checkpoint data.')
}
function selection(point: Selection) {
  fields(point, ['x', 'z', 'level', 'line', 'extras'])
  if (
    !Number.isSafeInteger(point.x) ||
    !Number.isSafeInteger(point.z) ||
    ![0, 1, 2, 3].includes(point.level) ||
    (point.line !== undefined && !Number.isInteger(point.line)) ||
    (point.extras !== undefined && !Array.isArray(point.extras))
  )
    throw Error('Invalid draft selection.')
  for (const p of point.extras ?? []) {
    fields(p, ['map', 'line'])
    if (typeof p.map !== 'string' || !validMap.test(p.map) || !Number.isInteger(p.line))
      throw Error('Invalid selection row.')
  }
}
function validate(ws: Workspace, packet: Checkpoint) {
  fields(packet, ['root', 'revision', 'data', 'texts'])
  if (
    packet.root !== ws.root ||
    packet.revision !== ws.revision ||
    typeof packet.data !== 'string' ||
    !Array.isArray(packet.texts) ||
    !packet.texts.every(
      (text) =>
        typeof text === 'string' && !text.includes('\0') && Buffer.byteLength(text) <= 16 * 1024 * 1024,
    )
  )
    throw Error('Invalid draft project or text.')
  const session = unpack(packet)
  fields(session, ['selection', 'drafts', 'related', 'undoStack', 'redoStack'])
  function check(state: Pick<MapSession, 'related' | 'selection'>, edits: MapSession['drafts']) {
    if (!Array.isArray(state.related) || !Array.isArray(edits)) throw Error('Invalid checkpoint edits.')
    selection(state.selection)
    for (const p of state.related) {
      fields(p, ['file', 'before', 'after', 'allocate'])
      if (
        typeof p.file !== 'string' ||
        (p.file !== 'maps/labels.txt' && !/^scripts\/.+\.(?:npc|rs2)$/.test(p.file)) ||
        p.file.split('/').includes('..') ||
        typeof p.before !== 'string' ||
        typeof p.after !== 'string'
      )
        throw Error('Invalid linked draft.')
      if (p.allocate !== undefined) {
        fields(p.allocate, ['id', 'symbol'])
        if (
          !Number.isInteger(p.allocate.id) ||
          typeof p.allocate.symbol !== 'string' ||
          !/^\w+$/.test(p.allocate.symbol)
        )
          throw Error('Invalid linked ID.')
      }
    }
    for (const edit of edits) {
      fields(edit, ['name', 'before', 'after', 'point'])
      if (
        typeof edit.name !== 'string' ||
        !validMap.test(edit.name) ||
        typeof edit.before !== 'string' ||
        typeof edit.after !== 'string'
      )
        throw Error('Invalid draft map.')
      selection(edit.point)
    }
  }
  check(session, session.drafts)
  if (!Array.isArray(session.undoStack) || !Array.isArray(session.redoStack))
    throw Error('Invalid checkpoint history.')
  const frames = [...session.undoStack, ...session.redoStack]
  if (frames.length > 100) throw Error('Too many history steps.')
  for (const frame of frames) {
    fields(frame, ['before', 'after', 'edits'])
    fields(frame.before, ['selection', 'related'])
    fields(frame.after, ['selection', 'related'])
    check(frame.before, frame.edits)
    check(frame.after, [])
  }
  return session
}

export function writeCheckpoint(folder: string, ws: Workspace, packet: Checkpoint) {
  validate(ws, packet)
  const file = recoveryFile(folder, ws)
  const data = JSON.stringify({ version: 1, time: Date.now(), registrations: ws.registrations, packet })
  const bytes = gzipSync(data, { level: 1 })
  withStagedFile(file, bytes, (tmp) => fs.renameSync(tmp, file), 0o600)
}

function draftPatches(session: MapSession): Patch[] {
  return [
    ...session.related,
    ...session.drafts.map((edit) => ({
      file: 'maps/' + edit.name + '.jm2',
      before: edit.before,
      after: edit.after,
    })),
  ]
}

// Reconstruct the disk side of the cursor, including clean maps referenced only
// by history. A save may have advanced the baseline past several retained steps.
function baselines(session: MapSession) {
  const bases = new Map<string, string>()
  for (const frame of session.undoStack)
    for (const edit of frame.edits) bases.set('maps/' + edit.name + '.jm2', edit.after)
  for (const frame of session.redoStack)
    for (const edit of frame.edits) bases.set('maps/' + edit.name + '.jm2', edit.before)
  for (const edit of session.drafts) bases.set('maps/' + edit.name + '.jm2', edit.before)
  function linked(patches: Patch[]) {
    for (const p of patches) if (!bases.has(p.file)) bases.set(p.file, p.before)
  }
  linked(session.related)
  for (const frame of [...session.undoStack, ...session.redoStack]) {
    linked(frame.before.related)
    linked(frame.after.related)
  }
  return bases
}

function inspect(folder: string, ws: Workspace) {
  const file = recoveryFile(folder, ws)
  if (!fs.existsSync(file)) return
  const raw = fs.readFileSync(file)
  const result: Recovery = {
    time: 0,
    id: fingerprint(raw),
    patches: [],
    incoming: [],
    issues: [],
    undo: 0,
    redo: 0,
  }
  try {
    const { version, time, packet, registrations } = JSON.parse(
      gunzipSync(raw, { maxOutputLength: 512 * 1024 * 1024 }).toString(),
    )
    if (version !== 1 || !Number.isSafeInteger(time)) throw Error('Unknown checkpoint.')
    const session = validate(ws, packet)
    result.time = time
    result.undo = session.undoStack.length
    result.redo = session.redoStack.length
    result.patches = draftPatches(session)
    for (const [file, before] of baselines(session)) {
      try {
        const after = readText(ws.root, file)
        if (fingerprint(before) !== fingerprint(after)) {
          result.issues.push(file + ' changed on disk.')
          result.incoming.push({ file, before, after })
        }
      } catch {
        result.issues.push(file + ' is missing or unreadable.')
      }
    }
    for (const key of new Set([...Object.keys(registrations), ...Object.keys(ws.registrations)])) {
      try {
        if (
          !Object.hasOwn(ws.registrations, key) ||
          registrations[key] !== fingerprint(readText(ws.root, key))
        )
          result.issues.push(key + ' changed on disk.')
      } catch {
        result.issues.push(key + ' is missing or unreadable.')
      }
    }
    if (!result.issues.length) {
      try {
        ws.checkPatches(result.patches)
        const { x, z, extras } = session.selection
        ws.squares([squareName(x, z), ...(extras ?? []).map((e) => e.map)])
        for (const text of new Set(
          session.undoStack
            .concat(session.redoStack)
            .flatMap((f) => f.edits.flatMap((e) => [e.before, e.after])),
        ))
          readMap(text)
      } catch (e) {
        result.issues.push((e as Error).message)
      }
    }
    return { result, packet: packet as Checkpoint }
  } catch {
    result.issues.push('The checkpoint is damaged or unsupported. Content has not been changed.')
    return { result }
  }
}

export function recovery(folder: string, ws: Workspace) {
  return inspect(folder, ws)?.result
}

export function resume(folder: string, ws: Workspace, id: string) {
  const current = inspect(folder, ws)
  if (!current?.packet || current.result.id !== id || current.result.issues.length)
    throw Error('Draft or project changed. Inspect the checkpoint again.')
  return current.packet
}
