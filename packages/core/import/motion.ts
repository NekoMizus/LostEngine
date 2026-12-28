import { check } from '../../cache/checks.ts'
import {
  bindVertices,
  playback,
  pose,
  readSet,
  type AnimationSet,
  type Frame,
} from '../../formats/animation.ts'
import { decodeModel, type Model } from '../../formats/model.ts'
import { label, type Asset, type Catalog } from './catalog.ts'
import { available } from './matching.ts'
import type { Selection } from './selection.ts'

export function subjectFor(c: Catalog, seq: Asset, subject?: string) {
  if (subject) return c.items.get(subject) ?? c.symbols.get(subject)
  for (const k of c.referrers.get(seq.key) ?? []) {
    const actor = c.items.get(k)!
    if (actor.links.some((l) => l.key.startsWith('model:'))) return actor
  }
}

function partFor(s: Selection, k: string) {
  const choice = s.choices.get(k)
  const item = s.source.items.get(k)
  if (choice?.action === 'update' || choice?.action === 'add') return item
  const target = s.target(k)
  return target ? s.projectArtwork(target.key) : item
}

// An update can keep a project's body and change just its ready or walk
// animation. Preview and check the same mixture of parts the import will use.
export function bodyParts(s: Selection, actor: Asset) {
  if (actor.model) return [{ row: partFor(s, actor.key), field: 'model', shape: undefined }]
  const decision = s.decisions.get(actor.key)
  const keep = decision?.choice.action === 'update' ? s.target(actor.key) : undefined
  const links = (item: Asset) =>
    item.links.filter((l) => l.key.startsWith('model:') && !l.field.includes('head'))
  const incoming = links(actor)
    .filter((l) => !keep || decision?.fields?.has(l.field))
    .map((l) => ({ ...l, row: actor.baked ? s.source.items.get(l.key) : partFor(s, l.key) }))
  if (keep) {
    for (const link of links(keep))
      if (!decision?.fields?.has(link.field)) incoming.push({ ...link, row: s.projectArtwork(link.key) })
    incoming.sort((a, b) => a.field.localeCompare(b.field, 'en', { numeric: true }))
  }
  return incoming
}

function subjectRig(s: Selection, actor: Asset) {
  const models = bodyParts(s, actor)
  check(models.length && models.length <= 32, 'Choose a model or character to test project animations.')
  let vertices = 0,
    faces = 0
  const parts = models.map(({ row }) => {
    check(row?.model && row.bytes && !row.error, 'Convert or match the subject’s models first.')
    vertices += row.model.vertices
    faces += row.model.faces
    check(vertices <= 4096 && faces <= 4096, 'The combined character exceeds the classic model buffers.')
    const part = decodeModel(row.bytes)
    check(part.labels.length === part.vertices.length, 'The subject needs animation labels.')
    return part
  })
  const variants = new Map<number, typeof parts>()
  for (const [i, { shape }] of models.entries()) {
    const group = variants.get(shape ?? -1) ?? []
    group.push(parts[i])
    variants.set(shape ?? -1, group)
  }
  return {
    labels: [...variants.values()].map((p) => new Set(bindVertices(p).labels)),
    variants: [...variants.values()],
    signature: actor.key + '/' + models.map(({ row, shape }) => [shape, row!.digest].join(':')).join('/'),
  }
}

type Motion = { groups: number[][]; ids: Set<number>; sets: Set<string>; frames: Frame[] }

function changed(s: Selection, seq: Asset, motion: Motion) {
  return s.updates.has(seq.key) || [...motion.sets].some((k) => s.updates.has(k))
}

// Validate the transforms actually used by this sequence. A shared skeleton
// may contain hundreds of inactive groups that do not occur in this clip.
function readMotion(c: Catalog, seq: Asset): Motion | undefined {
  if (seq.kind !== 'seq' || !seq.fields || seq.error || !available(c, seq)) return
  const parsed = new Map<string, AnimationSet>()
  const groups = new Map<string, number[]>()
  const ids = new Set<number>()
  const clip: Frame[] = []
  let moves = false
  for (let i = 1; i <= 255; i++) {
    const ref = seq.fields['frame' + i]
    if (!ref) break
    const link = c.link('frame' + i, 'animset', ref)
    const set = c.items.get(link.key)
    if (!set?.bytes || set.error || link.index === undefined) return
    if (!parsed.has(set.key)) parsed.set(set.key, readSet(set.bytes))
    const { frames, skeleton } = parsed.get(set.key)!
    const frame = frames[link.index]
    if (!frame) return
    const sample = playback(skeleton, frame)
    clip.push(sample)
    for (const step of sample.steps) {
      if (step.type === 5) continue
      if (step.type > 3) return
      if (!step.labels.length) continue
      if (step.type && step.values.some((n) => n !== (step.type === 3 ? 128 : 0))) moves = true
      const key = set.key + '/' + step.group
      if (groups.has(key)) continue
      groups.set(key, [...step.labels])
      for (const id of step.labels) ids.add(id)
    }
  }
  if (!moves) return
  return { groups: [...groups.values()], ids, sets: new Set(parsed.keys()), frames: clip }
}

function score(motion: Motion | undefined, variants: Set<number | null>[]) {
  if (!motion) return 0
  let rank = 1
  for (const labels of variants) {
    if (!motion.groups.every((group) => group.some((id) => labels.has(id)))) return 0
    let matched = 0
    for (const id of motion.ids) if (labels.has(id)) matched++
    rank = Math.min(rank, matched / (motion.ids.size + labels.size - matched))
  }
  return rank
}

function length(a: number[], b: number[]) {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)
}

// Matching label IDs can represent entirely different limbs in two rigs.
// Exercise the actual client poses and reject stretched seams and clips
// which do nothing. Allow two client units for integer rotation rounding.
function fits(parts: Model[], frames: Frame[]) {
  const points = parts.flatMap((part) => part.vertices)
  const span = Math.max(
    ...[0, 1, 2].map((i) => {
      const axis = points.map((p) => p[i])
      return Math.max(...axis) - Math.min(...axis)
    }),
  )
  const slack = 2 / 128
  let moves = false
  for (const frame of frames) {
    const posed = pose(parts, frame)
    let change = 0,
      total = 0
    for (const [i, { faces, vertices }] of parts.entries()) {
      const out = posed[i].vertices
      if (!moves) moves = out.some((p, j) => length(p, vertices[j]) > 0)
      for (const { a, b, c } of faces) {
        let x = c
        for (const y of [a, b, c]) {
          const before = length(vertices[x], vertices[y]),
            after = length(out[x], out[y])
          const delta = Math.abs(after - before)
          if (!isFinite(after) || delta > span * 0.12 + slack || after > before * 3 + slack) return false
          total += before
          change += Math.max(0, delta - slack)
          x = y
        }
      }
    }
    if (change > total * 0.06) return false
  }
  return moves
}

export class NativeMotion {
  private cache = new Map<string, Motion | undefined>()
  private tested = new Map<string, boolean>()
  private previewed?: string
  private approved = new Map<string, string>()
  private get(c: Catalog, item: Asset) {
    if (!this.cache.has(item.key)) this.cache.set(item.key, readMotion(c, item))
    return this.cache.get(item.key)
  }
  private fits(rig: ReturnType<typeof subjectRig>, key: string) {
    const id = key + '/' + rig.signature
    if (!this.tested.has(id)) {
      if (this.tested.size >= 2048) this.tested.delete(this.tested.keys().next().value!)
      const frames = this.cache.get(key)!.frames
      this.tested.set(
        id,
        rig.variants.every((parts) => fits(parts, frames)),
      )
    }
    return this.tested.get(id)!
  }
  candidates(s: Selection, seq: Asset, actor: Asset) {
    const rig = subjectRig(s, actor)
    const dest = s.destination!
    const options: { key: string; label: string; rank: number }[] = []
    const field = actor.links.find((l) => l.key === seq.key)?.field
    const name = actor.title?.toLowerCase()
    const words = name?.split(/[^a-z0-9]+/).filter((word) => word.length >= 3) ?? []
    for (const row of dest.items.values()) {
      if (row.kind !== 'seq') continue
      const motion = this.get(dest, row)
      if (!motion || changed(s, row, motion)) continue
      let rank = score(motion, rig.labels)
      if (!rank) continue
      if (field) {
        let bonus = 0
        for (const owner of dest.referrers.get(row.key) ?? []) {
          const other = dest.items.get(owner)!
          if (other.kind === actor.kind && other.links.some((l) => l.key === row.key && l.field === field)) {
            const title = other.title?.toLowerCase()
            const close = title?.split(/[^a-z0-9]+/).some((word) => words.includes(word))
            bonus = Math.max(bonus, name && title === name ? 3 : close ? 2 : 1)
          }
        }
        rank += bonus
      }
      options.push({ key: row.key, label: label(row), rank })
    }
    options.sort((a, b) => b.rank - a.rank)
    const compatible = []
    let budget = 1024
    for (const { key, label } of options) {
      if (this.fits(rig, key)) compatible.push({ key, label })
      budget -= this.cache.get(key)!.frames.length
      if (compatible.length >= 40 || budget <= 0) break
    }
    return compatible
  }
  validate(s: Selection, target: Asset, actor: Asset | undefined) {
    check(actor, 'Choose a subject before approving replacement motion.')
    const motion = this.get(s.destination!, target)
    const rig = subjectRig(s, actor)
    check(motion && score(motion, rig.labels), 'This animation does not fit the subject’s vertex groups.')
    check(this.fits(rig, target.key), 'This animation distorts the subject or leaves it motionless.')
    check(!changed(s, target, motion), 'This selection also changes the approved animation or its frames.')
    return target.key + '/' + rig.signature
  }
  preview(seq: Asset, signature: string) {
    this.previewed = seq.key + '/' + signature
  }
  approve(s: Selection, seq: Asset, target: Asset, actor: Asset | undefined) {
    const signature = this.validate(s, target, actor)
    check(
      this.previewed === seq.key + '/' + signature,
      'Preview the selected animation on this subject before approving it.',
    )
    this.approved.set(seq.key, signature)
  }
  checkApproval(s: Selection, seq: Asset, target: Asset, actor: Asset | undefined) {
    const signature = this.validate(s, target, actor)
    check(
      this.approved.get(seq.key) === signature,
      'The subject changed. Preview and approve its animation again.',
    )
  }
}
