import { decodeModel } from '../../formats/model.ts'
import { readSet } from '../../formats/animation.ts'
import { averageColour, distance, imagePalette, rgbOf } from '../../formats/import/palette.ts'
import { label, Progress, type Asset, type Catalog } from './catalog.ts'
import { available } from './matching.ts'

const typical = {
  inventory: 76,
  worn: 80,
  head: 145,
  character: 340,
  scenery: 132,
  effect: 56,
  model: 156,
}
type Role = keyof typeof typical
export function role(c: Catalog, item: Asset): Role {
  for (const key of c.referrers.get(item.key) ?? []) {
    const owner = c.items.get(key)!
    const field = owner.links.find((link) => link.key === item.key)?.field
    if (!field) continue
    if (field.includes('head')) return 'head'
    if (owner.kind === 'obj') return field === 'model' ? 'inventory' : 'worn'
    if (owner.kind === 'idk') return 'worn'
    if (owner.kind === 'npc') return 'character'
    if (owner.kind === 'loc') return 'scenery'
    if (owner.kind === 'spotanim') return 'effect'
  }
  switch (item.file?.split('/')[1]) {
    case 'inv':
      return 'inventory'
    case 'human':
      return 'worn'
    case 'npc':
      return 'character'
    case 'chathead':
      return 'head'
    case 'projectiles':
      return 'effect'
  }
  return 'model'
}

function median(values: number[], fallback: number) {
  return values.length ? values.sort((a, b) => a - b)[Math.floor(values.length / 2)] : fallback
}

// Prefer the same subject, then variants such as black and golden dragons.
// Use definition names only. A dictionary suggestion or a shared numeric ID
// is deliberately not enough to determine which artwork to learn from.
function subjects(c: Catalog, item: Asset) {
  const names = new Map<string, string>()
  if (!item.model) return names
  const nouns = new Map<string, string>()
  for (const k of c.referrers.get(item.key) ?? []) {
    const title = c.items.get(k)?.title
    if (!title) continue
    const name = title
      .toLowerCase()
      .replace(/\s*\([^)]*\)$/, '')
      .trim()
    if (!name || name === 'null') continue
    names.set('name/' + name, title)
    const noun = name.match(/[a-z]{3,}$/)?.[0]
    if (noun) nouns.set('noun/' + noun, title)
    if (names.size === 4) break
  }
  return new Map([...names, ...nouns])
}

function shape(item: Asset) {
  if (item.model) {
    const { vertices } = decodeModel(item.bytes!)
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity]
    for (const v of vertices)
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], v[i])
        hi[i] = Math.max(hi[i], v[i])
      }
    return hi.map((x, i) => Math.round(2 * Math.log2(1 + (x - lo[i]) * 128)))
  }
  if (item.image)
    return [item.image.width, item.image.height, item.image.count].map((x) => Math.round(2 * Math.log2(x)))
  return [Math.round(Math.log2(1 + Number(item.stats?.Transforms ?? 0)) * 3)]
}
function profile(item: Asset) {
  const palette = new Map<number, number>()
  let flat = 0,
    step = 1
  if (item.model) {
    const { faces } = decodeModel(item.bytes!)
    for (const f of faces) {
      if (f.texture < 0) palette.set(f.colour, (palette.get(f.colour) ?? 0) + 1)
      if (f.flat) flat++
    }
    flat /= faces.length
  } else if (item.graphic) {
    for (const [rgb, count] of imagePalette(item.graphic())) palette.set(rgb, count)
  } else if (item.frames) {
    const { frames, skeleton } = readSet(item.bytes!)
    const values: number[] = []
    for (const f of frames.slice(0, 64))
      for (const [i, v] of f.values.entries())
        if (skeleton[i].type === 2)
          for (const n of v) {
            const angle = Math.abs(((n + 128) & 255) - 128)
            if (angle) values.push(angle)
          }
    if (values.length) step = Math.min(4, values.sort((a, b) => a - b)[Math.floor(values.length / 10)])
  }
  return { flat, palette, step }
}

type Sample = { item: Asset; shape: number[] }
type Style = {
  description: string
  examples?: string
  faces: number
  colours: number
  palette: number[]
  flat: number
  step: number
  side: number
}

// Build one small index per open project, on first conversion. A role and
// size bucket share their comparison sample, including across bulk pages.
export class ProjectStyle {
  private byRole = new Map<string, Sample[]>()
  private profiles = new Map<string, ReturnType<typeof profile>>()
  private styles = new Map<string, Style>()
  private textures = new Map<Asset, number>()
  private destination: Catalog
  constructor(destination: Catalog) {
    this.destination = destination
  }
  async index(progress: Progress) {
    const c = this.destination
    let count = 0
    for (const row of c.items.values()) {
      if (!(count++ % 128)) await progress.tick('Measuring project artwork', count, c.items.size)
      if (row.error || !available(c, row) || !(row.model?.faces || row.image || row.frames)) continue
      if (row.kind === 'texture' && row.graphic) {
        const image = row.graphic()
        if (image.data.every((v, i) => i % 4 !== 3 || v === 255))
          this.textures.set(row, rgbOf(averageColour(image)))
      }
      const kind = row.model ? role(c, row) : row.kind
      const sample = { item: row, shape: shape(row) }
      for (const name of ['', ...subjects(c, row).keys()]) {
        const group = kind + '/' + name
        let samples = this.byRole.get(group)
        if (!samples) this.byRole.set(group, (samples = []))
        samples.push(sample)
      }
    }
  }
  material(hsl: number) {
    const rgb = rgbOf(hsl)
    let best = Infinity,
      choice: Asset | undefined
    for (const [texture, paint] of this.textures) {
      const score = distance(rgb, paint)
      if (score < best) {
        choice = texture
        best = score
      }
    }
    return choice
  }
  forAsset(c: Catalog, item: Asset, reference?: Asset): Style {
    const kind = item.model ? role(c, item) : item.kind
    const size = shape(item)
    const difference = (sample: Sample) => sample.shape.reduce((sum, n, i) => sum + (n - size[i]) ** 2, 0)
    // Size buckets are half-octaves. Ignore namesakes with very different
    // proportions, such as one small part of a multipart character.
    const subject = [...subjects(c, item).keys()].find((name) =>
      this.byRole.get(kind + '/' + name)?.some((sample) => difference(sample) <= 16),
    )
    const group = kind + '/' + (subject ?? '')
    const key = reference ? reference.key : group + '/' + size.join('/')
    const cached = this.styles.get(key)
    if (cached) return cached
    const samples = item.kind === 'texture' && !item.image ? [] : (this.byRole.get(group) ?? [])
    const near = reference
      ? [reference]
      : samples
          .map((sample) => ({ item: sample.item, score: difference(sample) }))
          .filter((s) => !subject || s.score <= 16)
          .sort((a, b) => a.score - b.score || Number(a.item.id) - Number(b.item.id))
          .slice(0, 12)
          .map((s) => s.item)
    const revision = Number(this.destination.profile)
    const detail = revision < 245.2 ? 0.75 : revision < 274 ? 0.875 : 1
    const examples = near.map((row) => {
      let result = this.profiles.get(row.key)
      if (!result) this.profiles.set(row.key, (result = profile(row)))
      return result
    })
    const counts = new Map<number, number>()
    for (const { palette } of examples)
      for (const [n, count] of palette) counts.set(n, (counts.get(n) ?? 0) + count)
    const description = reference
      ? label(reference)
      : near.length
        ? near.length +
          ' comparable ' +
          kind +
          (near.length === 1 ? ' asset' : ' assets') +
          ' in Content ' +
          revision
        : 'Content ' + revision + ' · ' + kind + ' defaults'
    const example = (row: Asset) => {
      const owner = subject && subjects(this.destination, row).get(subject)
      return owner ? owner + ' (' + label(row) + ')' : label(row)
    }
    const style: Style = {
      description,
      examples: !reference && near.length ? near.slice(0, 3).map(example).join(', ') : undefined,
      faces: median(
        near.map((row) => row.model?.faces ?? 0),
        Math.round((typical[kind as Role] ?? 156) * detail),
      ),
      colours: Math.max(
        item.image || item.kind === 'texture' ? 4 : 3,
        median(
          examples.map((p) => p.palette.size).filter(Boolean),
          Math.round((item.image ? 48 : 12) * detail),
        ),
      ),
      palette: [...counts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 254)
        .map(([n]) => n),
      flat: median(
        examples.map((p) => p.flat),
        0,
      ),
      step: median(
        examples.map((p) => p.step),
        revision < 254 ? 2 : 1,
      ),
      side: median(
        near.map((row) => row.image?.width ?? 0),
        revision < 254 ? 64 : 128,
      ),
    }
    this.styles.set(key, style)
    return style
  }
}
