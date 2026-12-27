import * as T from 'three'
import { decodeModel, type Model } from '../formats/model.ts'
import { decodeSet, pose, type Frame } from '../formats/animation.ts'
import { modelNames, shapes, type Definition } from '../formats/definitions.ts'
import type { Project } from '../core/api.ts'

export function hsl15(rgb: number) {
  const r = ((rgb >> 10) & 31) / 31,
    g = ((rgb >> 5) & 31) / 31,
    b = (rgb & 31) / 31
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    l = (hi + lo) / 2
  const h =
    hi === lo
      ? 0
      : (r === hi ? g - b : g === hi ? b - r : r - g) / (hi - lo) + (hi === r ? 0 : hi === g ? 2 : 4)
  let s = Math.min(255, Math.floor((hi === lo ? 0 : (hi - lo) / (l < 0.5 ? lo + hi : 2 - hi - lo)) * 256))
  const light = Math.min(255, (l * 256) | 0)
  s >>= light > 243 ? 4 : light > 217 ? 3 : light > 192 ? 2 : light > 179 ? 1 : 0
  return ((((((h / 6) * 256) | 0) & 255) >> 2) << 10) + ((s >> 5) << 7) + (light >> 1)
}
export function hsl(c: number) {
  return new T.Color().setHSL(
    (c >> 10) / 64 + 0.0078125,
    ((c >> 7) & 7) / 8 + 0.0625,
    Math.pow((c & 127) / 128, 0.85),
    T.SRGBColorSpace,
  )
}
export function recolors(fields: Record<string, string>, item: boolean, npc = false) {
  const recol = new Map<number, number>()
  for (let i = 1; i <= 9; i++) {
    const s = fields['recol' + i + 's'],
      v = fields['recol' + i + 'd']
    if (s && v && Number.isInteger(+s) && Number.isInteger(+v)) {
      const direct = (item || npc) && +s < 100 && +v < 100
      const from = direct ? +s : hsl15(+s)
      const to = direct ? +v : hsl15(+v)
      if (item) {
        // The client applies each pair to the result of all earlier replacements.
        for (const [source, result] of recol) if (result === from) recol.set(source, to)
        if (!recol.has(from)) recol.set(from, to)
      } else recol.set(from, to)
    }
  }
  return recol
}
function project(model: Model, axis: number, i: number) {
  const ids = model.axes[axis]
  if (!ids) return [0, 0]
  const [o, b, c] = ids.map((id) => new T.Vector3().fromArray(model.vertices[id]))
  const q = new T.Vector3().fromArray(model.vertices[i]).sub(o)
  b.sub(o)
  c.sub(o)
  const bc = b.dot(c),
    bb = b.dot(b),
    cc = c.dot(c),
    qb = q.dot(b),
    qc = q.dot(c)
  const det = bb * cc - bc * bc || 1
  return [(qb * cc - qc * bc) / det, (qc * bb - qb * bc) / det]
}
export type Geometry = { geometry: T.BufferGeometry; materials: T.MeshStandardMaterial[] }
export class Assets {
  names: Set<string>
  project: Project
  definitions: Map<number, Definition>
  textures = new Map<number, T.Texture>()
  textureIds = new Map<string, number>()
  floors = new Map<number, Definition>()
  models = new Map<string, Model>()
  frames?: Map<number, Frame>
  materials = new Map<number, T.MeshStandardMaterial>()
  geometries = new Map<string, Geometry | null>()
  disposed = false
  ready: Promise<void>
  constructor(project: Project) {
    this.project = project
    this.names = new Set(Object.keys(project.models))
    this.definitions = new Map(project.catalog.loc.map((d) => [d.id, d]))
    this.floors = new Map(project.catalog.flo.map((d) => [d.id + 1, d]))
    this.ready = Promise.all(
      project.catalog.texture.map(async (d) => {
        this.textureIds.set(d.symbol, d.id)
        const bytes = project.textures[d.symbol]
        if (!bytes) return
        const bitmap = await createImageBitmap(
          new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
        ).catch(() => {
          project.diagnostics.push('Unable to decode ' + d.file)
        })
        if (!bitmap) return
        if (this.disposed) {
          bitmap.close()
          return
        }
        // The source PNGs use magenta as palette entry zero (transparent).
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(bitmap, 0, 0)
        bitmap.close()
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const px = pixels.data
        for (let i = 0; i < px.length; i += 4) {
          if (px[i] === 255 && px[i + 1] === 0 && px[i + 2] === 255) {
            px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0
          } else {
            for (let c = 0; c < 3; c++) px[i + c] = 255 * Math.pow(px[i + c] / 255, 0.78)
          }
        }
        // A graphics reset clears canvas backing stores. Keep the decoded pixels for re-upload.
        const t = new T.Texture(pixels)
        t.flipY = false
        t.wrapS = t.wrapT = T.RepeatWrapping
        t.colorSpace = T.SRGBColorSpace
        t.magFilter = T.NearestFilter
        t.needsUpdate = true
        this.textures.set(d.id, t)
        const mat = this.materials.get(d.id)
        if (mat) {
          mat.map = t
          mat.needsUpdate = true
        }
      }),
    ).then(() => {})
  }
  material(id = -1) {
    let m = this.materials.get(id)
    if (!m) {
      m = new T.MeshStandardMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        map: this.textures.get(id) ?? null,
        alphaTest: 0.38,
        roughness: 1,
        flatShading: true,
      })
      this.materials.set(id, m)
    }
    return m
  }
  sequence(d: Definition) {
    if (!this.frames) {
      this.frames = new Map()
      for (const [key, data] of Object.entries(this.project.animations)) {
        try {
          for (const f of decodeSet(data)) this.frames.set(f.id, f)
        } catch {
          this.project.diagnostics.push('Unsupported animation ' + key)
        }
      }
    }
    const frames: Frame[] = []
    for (let i = 1; d.fields['frame' + i]; i++) {
      const id = this.project.animationIds.get(d.fields['frame' + i])
      const f = this.frames.get(id ?? -1)
      if (f) frames.push({ ...f, delay: Number(d.fields['delay' + i]) || f.delay || 1 })
    }
    return frames
  }
  geometry(d: Definition, shape = shapes(d, this.names)[0] ?? 10, frame?: Frame, transient = false) {
    const cache = !frame && !transient
    const k = [d.kind, d.file, d.line, d.symbol, shape].join(':')
    if (cache && this.geometries.has(k)) return this.geometries.get(k)!
    const recol = recolors(
      d.fields,
      d.kind === 'obj' && this.project.revision === 289,
      d.kind === 'npc' && this.project.revision === 289,
    )
    const retex = new Map<number, number>()
    for (let i = 1; i <= 9; i++) {
      const from = this.textureIds.get(d.fields['retex' + i + 's'])
      const to = this.textureIds.get(d.fields['retex' + i + 'd'])
      if (from !== undefined && to !== undefined) retex.set(from, to)
    }
    const parts: Model[] = []
    for (const name of modelNames(d, shape, this.names)) {
      let model = this.models.get(name)
      if (!model) {
        try {
          model = decodeModel(this.project.models[name])
        } catch {
          this.project.diagnostics.push('Unsupported model ' + name)
          continue
        }
        this.models.set(name, model)
      }
      parts.push(model)
    }
    const entry = this.modelGeometry(frame ? pose(parts, frame) : parts, recol, retex)
    if (cache) this.geometries.set(k, entry)
    return entry
  }
  modelGeometry(parts: Model[], recol = new Map<number, number>(), retex = new Map<number, number>()) {
    const batches = new Map<number, number[]>()
    for (const model of parts) {
      for (const face of model.faces) {
        if (face.alpha > 220) continue
        const id = face.texture < 0 ? -1 : (retex.get(face.colour) ?? face.colour)
        const colour = id === -1 ? hsl(recol.get(face.colour) ?? face.colour) : new T.Color(0xffffff)
        const values = batches.get(id) ?? []
        for (const i of [face.a, face.b, face.c]) {
          const [x, y, z] = model.vertices[i]
          const [u, v] = id < 0 ? [0, 0] : project(model, face.texture, i)
          values.push(x, y, -z, colour.r, colour.g, colour.b, u, v)
        }
        batches.set(id, values)
      }
    }
    if (!batches.size) return null
    const geometry = new T.BufferGeometry(),
      data: number[] = [],
      materials: T.MeshStandardMaterial[] = []
    for (const [id, values] of batches) {
      geometry.addGroup(data.length / 8, values.length / 8, materials.length)
      for (const v of values) data.push(v)
      materials.push(this.material(id))
    }
    const buf = new T.InterleavedBuffer(new Float32Array(data), 8)
    geometry.setAttribute('position', new T.InterleavedBufferAttribute(buf, 3, 0))
    geometry.setAttribute('color', new T.InterleavedBufferAttribute(buf, 3, 3))
    geometry.setAttribute('uv', new T.InterleavedBufferAttribute(buf, 2, 6))
    geometry.computeVertexNormals()
    return { geometry, materials }
  }
  releaseGPU() {
    for (const v of this.geometries.values()) v?.geometry.dispose()
    for (const m of this.materials.values()) m.dispose()
    for (const t of this.textures.values()) t.dispose()
  }
  dispose() {
    this.disposed = true
    this.releaseGPU()
  }
}
