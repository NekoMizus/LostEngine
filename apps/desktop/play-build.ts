import fs from 'node:fs'
import path from 'node:path'
import { hash } from 'node:crypto'
import type { Workspace } from '../../packages/core/project.ts'
import { filePath, readText, saveBatch, walk } from '../../packages/core/files.ts'
import type { PlayDraft } from '../../packages/core/playtest.ts'
import { maskComments } from '../../packages/formats/dialogue.ts'
import { runtimeAdapter } from '../../packages/revisions/index.ts'
import { roots } from '../../packages/packer/full.ts'

export function applyDraft(ws: Workspace, copy: string, draft: PlayDraft) {
  if (fs.realpathSync(copy) === ws.root) throw Error('Play draft requires a private copy.')
  if ('hudReviewId' in draft) return ws.applyHudDraft(draft.hudReviewId, copy)
  const { patches, files } = draft
  if (
    !runtimeAdapter(ws.revision) ||
    !Array.isArray(patches) ||
    !patches.length ||
    !Array.isArray(files) ||
    patches.length !== files.length ||
    patches.some((p, i) => !p || typeof p.file !== 'string' || p.file !== files[i]) ||
    !patches.some((p) => p.create || p.after !== p.before)
  )
    throw Error('Incomplete play draft. Review the changes again.')
  // Check the live originals and all pending IDs, then recheck before-images on the private copy.
  const checked = ws.checkPatches(patches)
  // fullBuild copies files, so an existing but empty script folder can be absent in the stage.
  for (const patch of checked.patches) {
    if (patch.create) fs.mkdirSync(path.join(copy, path.dirname(patch.file)), { recursive: true })
  }
  saveBatch(copy, checked.patches)
}

type Inputs = Map<string, string>
export function playInputs(root: string, dirs = roots): Inputs {
  const inputs = new Map<string, string>()
  // Capture these before the compiler writes generated IDs to pack/.
  for (const dir of dirs)
    for (const file of walk(root, dir))
      inputs.set(file, hash('sha256', fs.readFileSync(filePath(root, file))))
  return inputs
}

export function scriptChanges(running: Inputs, saved: Inputs) {
  const changes = []
  for (const file of new Set([...running.keys(), ...saved.keys()])) {
    if (running.get(file) === saved.get(file)) continue
    if (!file.startsWith('scripts/') || !file.endsWith('.rs2') || !running.has(file) || !saved.has(file))
      throw Error('Restart Play for changes to ' + file)
    changes.push(file)
  }
  if (!changes.length) throw Error('No saved RuneScript changes to reload.')
  return changes
}
// Return types aren't included in ScriptFile's parameter metadata. Keep the source
// declarations fixed too, including multiline argument and result lists.
function declarations(root: string, file: string) {
  const text = maskComments(readText(root, file))
  if (text === undefined) throw Error('Check strings and comments in ' + file + ' before reloading.')
  return (text.match(/^[ \t]*\[[^\]\n]+\](?:\s*\([^()]*\)){0,2}/gm) ?? []).join('\n').replace(/\s+/g, '')
}

// A session owns one committed input set. Promote a candidate only after the world confirms the swap.
export class PlayInputs {
  readonly id: number
  private readonly copy: string
  private candidate?: Inputs
  private running: Inputs
  constructor(id: number, copy: string) {
    this.id = id
    this.copy = copy
    this.running = playInputs(copy)
  }
  prepare(copy: string) {
    this.candidate = undefined
    const next = playInputs(copy)
    for (const file of scriptChanges(this.running, next)) {
      if (declarations(this.copy, file) !== declarations(copy, file))
        throw Error('Restart Play for changed script declarations in ' + file)
    }
    this.candidate = next
  }
  verify(root: string, copy: string) {
    // Clean compilation can allocate additional IDs even if the edited inputs were only scripts.
    const currentIds = playInputs(this.copy, ['pack'])
    const candidateIds = playInputs(copy, ['pack'])
    for (const file of new Set([...currentIds.keys(), ...candidateIds.keys()]))
      if (currentIds.get(file) !== candidateIds.get(file))
        throw Error('Restart Play for generated ID changes in ' + file)
    const live = playInputs(root)
    for (const file of new Set([...live.keys(), ...this.candidate!.keys()]))
      if (live.get(file) !== this.candidate!.get(file))
        throw Error(file + ' changed during compilation. Try again.')
  }
  accept() {
    if (!this.candidate) throw Error('Expired script build.')
    this.running = this.candidate
    this.candidate = undefined
  }
  matches(file: string, source: string) {
    return this.running.get(file) === hash('sha256', source)
  }
}

export function removeStage(stage: string, temporary: string) {
  if (path.dirname(stage) !== temporary) throw Error('Invalid temporary stage.')
  fs.rmSync(stage, { recursive: true, force: true })
}
