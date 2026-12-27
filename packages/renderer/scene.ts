import { routeMesh } from './route.ts'
import type { Route, RouteResult } from '../core/route.ts'
import { collisionMesh, pickDirection, edgeArrow } from './collision.ts'
import type { CollisionIndex } from '../core/collision.ts'
import { changedChunks, coverage, mapOrigins, type Chunk } from './coverage.ts'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Point, Placement } from '../formats/map.ts'
import { origin, squareName } from '../formats/map.ts'
import { type Region } from '../core/api.ts'
import type { LiveEntity } from '../core/playtest.ts'
import type { Corner } from '../core/sculpt.ts'
import type { Selection, Layer } from '../core/store.ts'
import { Landscape } from './terrain.ts'
import { footprint } from '../core/tools.ts'
import { Assets, type Geometry } from './assets.ts'
import { type Definition } from '../formats/definitions.ts'

export function lighting(scene: T.Scene) {
  scene.add(new T.HemisphereLight(0xfff7e8, 0xc1c5d5, 1.75))
  const sun = new T.DirectionalLight(0xffeed1, 2.25)
  sun.position.set(-14, 25, 11)
  scene.add(sun, sun.target)
  return sun
}
function release(obj: T.Object3D) {
  if (obj instanceof T.InstancedMesh) obj.dispose()
  if (obj instanceof T.Mesh || obj instanceof T.Line) {
    if (!obj.userData.shared) obj.geometry.dispose()
    if (!Array.isArray(obj.material)) obj.material.dispose()
  }
}
function drop(group: T.Group) {
  group.traverse(release)
  group.clear()
}

type Pick = { map: string; loc: Placement; matrix: T.Matrix4; geo: Geometry }
export type ContextHit = { point: Point; scenery: { map: string; loc: Placement }[] }
type Batch = { geo: Geometry; hits: Pick[] }
const v = new T.Vector3()
function matrix(
  d: Definition,
  p: Placement,
  x: number,
  z: number,
  h: number,
  angle: number,
  mirror: boolean,
) {
  const size = footprint(d, p)
  const { fields: f } = d
  const yaw = (-(angle + (p.shape === 11 ? 0.5 : 0)) * Math.PI) / 2
  const q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw)
  const scale = new T.Vector3(+(f.resizex ?? 128) / 128, +(f.resizey ?? 128) / 128, +(f.resizez ?? 128) / 128)
  const shift = p.shape === 5 ? 1 / 8 : 0
  v.set(
    x + size.width / 2 + Number(f.offsetx ?? 0) / 128 - Math.cos(yaw) * shift,
    h - Number(f.offsety ?? 0) / 128,
    -z - size.length / 2 - Number(f.offsetz ?? 0) / 128 + Math.sin(yaw) * shift,
  )
  const m = new T.Matrix4()
    .makeScale(scale.x, scale.y, scale.z)
    .multiply(new T.Matrix4().makeRotationFromQuaternion(q))
  if (mirror !== (f.mirror === 'yes')) m.scale(new T.Vector3(1, 1, -1))
  return m.setPosition(v)
}

export class Viewport {
  canvas: HTMLCanvasElement
  gl: T.WebGLRenderer
  assets: Assets
  scene = new T.Scene()
  camera = new T.OrthographicCamera(-15, 15, 12, -12, 0.1, 1200)
  controls: OrbitControls
  observer: ResizeObserver
  sun: T.DirectionalLight
  ground = new T.Group()
  surfaces = new T.Group()
  objects = new T.Group()
  markers = new T.Group()
  live = new T.Group()
  highlight = new T.Group()
  route = new T.Group()
  cursor = new T.Group()
  hits = new Map<string, Pick[]>()
  selection: Selection = { x: 0, z: 0, level: 0 }
  region: Region = {}
  land!: Landscape
  layers = new Set<Layer>()
  collision?: CollisionIndex
  channel: 'movement' | 'projectiles' = 'movement'
  chunks = new Map<
    string,
    {
      ground: T.Group
      objects: T.Group
      markers: T.Group
      overlay?: T.Mesh | null
      surface: T.Mesh
      hits: Map<string, Pick[]>
      stale: boolean
    }
  >()
  maps: ReturnType<typeof mapOrigins>
  area?: ReturnType<typeof coverage>
  request: (names: string[], keep: Set<string>) => void
  level = -1
  frame = 0
  disposed = false
  onBearing: (angle: number) => void
  constructor(
    canvas: HTMLCanvasElement,
    assets: Assets,
    onBearing: (angle: number) => void,
    maps: string[],
    request: Viewport['request'],
  ) {
    this.canvas = canvas
    this.assets = assets
    this.onBearing = onBearing
    this.maps = mapOrigins(maps)
    this.request = request
    this.gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    canvas.addEventListener('webglcontextlost', this.contextLost)
    canvas.addEventListener('webglcontextrestored', this.draw)
    this.gl.setPixelRatio(Math.min(2, devicePixelRatio))
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = T.PCFSoftShadowMap
    this.scene.background = new T.Color(0x202932)
    this.sun = lighting(this.scene)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    Object.assign(this.sun.shadow.camera, { left: -27, right: 27, bottom: -27, top: 27, near: 0.1, far: 110 })
    this.sun.shadow.normalBias = 0.025
    this.sun.shadow.bias = -0.00015
    this.sun.shadow.intensity = 0.7
    this.scene.add(
      this.ground,
      this.objects,
      this.markers,
      this.live,
      this.highlight,
      this.route,
      this.cursor,
    )
    // Orthographic size is independent of distance. Leave depth for shallow, wide views.
    this.camera.position.set(23, 34, 38).setLength(600)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.minZoom = 0.3
    this.controls.maxZoom = 9
    this.controls.maxPolarAngle = Math.PI * 0.46
    this.controls.screenSpacePanning = false
    this.controls.mouseButtons = { LEFT: T.MOUSE.PAN, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.ROTATE }
    this.controls.addEventListener('change', this.cameraChanged)
    this.observer = new ResizeObserver(this.resize)
    this.observer.observe(canvas)
    this.resize()
    assets.ready.then(this.draw)
  }
  private contextLost = () => {
    // Release the old context's handles while keeping the scene, camera and draft intact.
    this.scene.traverse(release)
    this.sun.shadow.dispose()
    this.assets.releaseGPU()
  }
  cameraChanged = () => {
    this.area = undefined
    this.draw()
  }
  resize = () => {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!h || !w) return
    this.gl.setSize(w, h, false)
    const half = Math.max(10, (13 * h) / w)
    Object.assign(this.camera, { left: (-half * w) / h, right: (half * w) / h, top: half, bottom: -half })
    this.camera.updateProjectionMatrix()
    this.cameraChanged()
  }
  draw = () => {
    if (this.frame || this.disposed) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      if (this.land) this.stream()
      this.onBearing(this.controls.getAzimuthalAngle())
      this.gl.render(this.scene, this.camera)
    })
  }
  focus(p: Point, reset = false, overhead = false) {
    const shift = this.camera.position.clone().sub(this.controls.target)
    this.controls.target.set(p.x + 0.5, this.land.center(p), -p.z - 0.5)
    if (reset) {
      shift.set(23, 34, 38)
      this.camera.zoom = 1
      this.camera.updateProjectionMatrix()
    }
    if (overhead && reset) {
      this.camera.zoom = Math.min(this.camera.top, this.camera.right) / 34
      this.camera.updateProjectionMatrix()
    }
    if (overhead) shift.set(0, 58, 0.01)
    this.camera.position.copy(this.controls.target).add(shift.setLength(600))
    this.controls.update()
    this.cameraChanged()
  }
  faceNorth() {
    const offset = this.camera.position.clone().sub(this.controls.target)
    offset.set(0, offset.y, Math.hypot(offset.x, offset.z))
    this.camera.position.copy(this.controls.target).add(offset)
    this.controls.update()
    this.cameraChanged()
  }
  zoom(factor: number) {
    this.camera.zoom = T.MathUtils.clamp(this.camera.zoom * factor, this.controls.minZoom, 9)
    this.camera.updateProjectionMatrix()
    this.cameraChanged()
  }
  private removeChunk(id: string) {
    const chunk = this.chunks.get(id)!
    for (const group of [chunk.ground, chunk.objects, chunk.markers]) {
      group.removeFromParent()
      drop(group)
    }
    chunk.surface.removeFromParent()
    release(chunk.surface)
    for (const [key, hits] of chunk.hits) if (this.hits.get(key) === hits) this.hits.delete(key)
    this.chunks.delete(id)
  }
  update(region: Region, layers: Set<Layer>, selection: Selection) {
    const reset = this.layers !== layers || this.level !== selection.level
    // Old placement row numbers must never be pickable after an edit.
    const edited = Object.keys(region).some((name) => this.region[name] && this.region[name] !== region[name])
    if (reset) for (const id of this.chunks.keys()) this.removeChunk(id)
    else
      for (const id of changedChunks(this.region, region)) {
        const chunk = this.chunks.get(id)
        if (chunk && edited) this.removeChunk(id)
        else if (chunk) chunk.stale = true
      }
    this.region = region
    this.layers = layers
    this.level = selection.level
    this.land = new Landscape(this.assets, region)
    this.area = undefined
    this.select(selection)
  }
  setCollision(index: CollisionIndex | undefined, channel: 'movement' | 'projectiles') {
    this.collision = index
    this.channel = channel
    for (const chunk of this.chunks.values()) {
      if (chunk.overlay) {
        chunk.overlay.removeFromParent()
        release(chunk.overlay)
      }
      chunk.overlay = undefined
    }
    this.draw()
  }
  private overlay(c: Chunk) {
    const chunk = this.chunks.get(c.id)!
    if (!this.collision || chunk.overlay !== undefined) return false
    const mesh = collisionMesh(this.collision, this.land, c, this.channel)
    if (mesh) chunk.markers.add(mesh)
    chunk.overlay = mesh ?? null
    return true
  }
  private stream() {
    const target = this.controls.target
    if (!this.area) {
      this.area = coverage(this.camera, target, this.maps, this.layers.has('Upper levels') ? 3 : this.level)
      const { names, keep, retain } = this.area
      this.request(names, keep)
      for (const id of this.chunks.keys()) if (!retain.has(id)) this.removeChunk(id)
      this.sun.position.set(target.x - 23, 45, target.z + 19)
      this.sun.target.position.copy(target)
    }
    const deadline = performance.now() + 7
    for (const c of this.area.chunks) {
      const old = this.chunks.get(c.id)
      if (!this.region[c.name]) continue
      if (old && !old.stale) {
        if (this.overlay(c) && performance.now() >= deadline) {
          this.draw()
          break
        }
        continue
      }
      if (old) this.removeChunk(c.id)
      this.buildChunk(c)
      this.overlay(c)
      const p = this.selection
      if (
        (p.x >= c.x && p.x < c.x + 32 && p.z >= c.z && p.z < c.z + 32) ||
        p.extras?.some((ref) => ref.map === c.name)
      )
        this.select(p)
      if (performance.now() >= deadline) {
        this.draw()
        break
      }
    }
  }
  private buildChunk(c: Chunk) {
    const { layers, selection } = this
    const bounds = { x: c.x + 16, z: c.z + 16, radius: 16 }
    const { x, z, radius } = bounds
    const ground = new T.Group(),
      objects = new T.Group(),
      markers = new T.Group(),
      hitsByRow = new Map<string, Pick[]>()
    const plane = layers.has('Upper levels') ? 3 : selection.level
    const surface = this.land.editSurface(bounds, selection.level)
    this.surfaces.add(surface)
    if (layers.has('Terrain')) ground.add(this.land.mesh(bounds, plane, layers.has('Grid')))
    this.ground.add(ground)
    this.objects.add(objects)
    this.markers.add(markers)
    this.chunks.set(c.id, { ground, objects, markers, surface, hits: hitsByRow, stale: false })
    const batches = new Map<Geometry, Batch>()
    const dots = new Map<number, Point[]>()
    {
      const name = c.name,
        square = this.region[name]
      const o = origin(name)
      if (layers.has('Scenery'))
        for (const p of square.locs) {
          const wx = o.x + p.x,
            wz = o.z + p.z
          if (p.level > plane || wx < c.x || wx >= c.x + 32 || wz < c.z || wz >= c.z + 32) continue
          const def = this.assets.definitions.get(p.id)
          if (!def) continue
          const h = this.land.center({ x: wx, z: wz, level: p.level })
          const geo = this.assets.geometry(def, p.shape)
          if (!geo) continue
          const place = (angle: number, mirror = false) => {
            const hit = { map: name, loc: p, matrix: matrix(def, p, wx, wz, h, angle, mirror), geo }
            const batch = batches.get(geo) ?? { geo, hits: [] }
            batch.hits.push(hit)
            batches.set(geo, batch)
            const id = name + ':' + p.line
            const list = hitsByRow.get(id) ?? []
            list.push(hit)
            this.hits.set(id, list)
            hitsByRow.set(id, list)
          }
          place(p.angle, p.shape === 2)
          if (p.shape === 2) place((p.angle + 1) % 4)
        }
      for (const [type, records, color] of [
        ['NPC spawns', square.npcs, 0x6effcf],
        ['Ground items', square.objects, 0xeab2ff],
      ] as const) {
        if (!layers.has(type)) continue
        for (const k of records.keys()) {
          const level = k >> 12,
            wx = o.x + ((k >> 6) & 63),
            wz = o.z + (k & 63)
          if (level !== selection.level || wx < c.x || wx >= c.x + 32 || wz < c.z || wz >= c.z + 32) continue
          const list = dots.get(color) ?? []
          list.push({ x: wx, z: wz, level })
          dots.set(color, list)
        }
      }
    }
    for (const { geo, hits } of batches.values()) {
      const mesh = new T.InstancedMesh(geo.geometry, geo.materials, hits.length)
      hits.forEach((h, i) => mesh.setMatrixAt(i, h.matrix))
      mesh.userData = { hits, shared: true }
      mesh.castShadow = mesh.receiveShadow = true
      objects.add(mesh)
    }
    for (const [color, list] of dots) {
      const mesh = new T.InstancedMesh(
        new T.BoxGeometry(),
        new T.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.72,
          depthTest: false,
          depthWrite: false,
        }),
        list.length,
      )
      list.forEach((p, i) =>
        mesh.setMatrixAt(
          i,
          new T.Matrix4()
            .makeScale(0.57, 0.06, 0.57)
            .setPosition(p.x + 0.5, this.land.center(p) + 0.15, -p.z - 0.5),
        ),
      )
      mesh.userData.spawns = list
      mesh.renderOrder = 3
      markers.add(mesh)
    }
  }
  // Live rings never join the pickable spawn batches.
  showLive(entities: LiveEntity[], tracking?: string) {
    drop(this.live)
    const visible = entities.filter((e) => e.level === this.level && this.region[squareName(e.x, e.z)])
    if (visible.length) {
      const rings = new T.InstancedMesh(
        new T.RingGeometry(0.31, 0.46, 24),
        new T.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false }),
        visible.length,
      )
      const matrix = new T.Matrix4()
      rings.renderOrder = 10
      visible.forEach((e, i) => {
        const tracked = e.handle === tracking
        matrix.makeRotationX(-Math.PI / 2).scale(v.setScalar(tracked ? 1.45 : 1))
        rings.setMatrixAt(i, matrix.setPosition(e.x + 0.5, this.land.center(e) + 0.2, -e.z - 0.5))
        rings.setColorAt(i, new T.Color(tracked ? 0xffb35c : e.kind === 'player' ? 0x78ffaf : 0x63d6ff))
      })
      this.live.add(rings)
    }
    this.draw()
  }
  select(p: Selection) {
    drop(this.highlight)
    this.selection = p
    const hits = this.hits.get(squareName(p.x, p.z) + ':' + p.line)
    const size = hits
      ? footprint(this.assets.definitions.get(hits[0].loc.id), hits[0].loc)
      : { width: 1, length: 1 }
    const pos = new T.Vector3(p.x + size.width / 2, this.land.center(p) + 0.035, -p.z - size.length / 2)
    const outline = new T.LineBasicMaterial({ color: 0xffb743, depthTest: false, transparent: true })
    const box = new T.LineSegments(
      new T.EdgesGeometry(new T.BoxGeometry(size.width, 0.035, size.length)),
      outline,
    )
    box.position.copy(pos)
    box.renderOrder = 6
    this.highlight.add(box)
    const base = new T.Mesh(
      new T.PlaneGeometry(size.width, size.length),
      new T.MeshBasicMaterial({ color: 0xffb033, transparent: true, opacity: 0.3, depthTest: false }),
    )
    base.rotation.x = -Math.PI / 2
    base.position.copy(pos)
    base.renderOrder = 4
    this.highlight.add(base)
    for (const hit of hits ?? []) {
      const line = new T.LineSegments(
        new T.EdgesGeometry(hit.geo.geometry, 42),
        new T.LineBasicMaterial({ color: 0xffc050, depthTest: false, transparent: true, opacity: 0.62 }),
      )
      line.matrixAutoUpdate = false
      line.matrix.copy(hit.matrix)
      line.renderOrder = 5
      this.highlight.add(line)
    }
    for (const { map, line } of p.extras ?? []) {
      for (const hit of this.hits.get(map + ':' + line) ?? []) {
        const mesh = new T.Mesh(
          hit.geo.geometry,
          new T.MeshBasicMaterial({
            color: 0xffb033,
            transparent: true,
            opacity: 0.48,
            depthTest: false,
            side: T.DoubleSide,
          }),
        )
        mesh.userData.shared = true
        mesh.matrixAutoUpdate = false
        mesh.matrix.copy(hit.matrix)
        mesh.renderOrder = 5
        this.highlight.add(mesh)
      }
    }
    if (hits)
      for (const [axis, color] of [
        [new T.Vector3(1, 0, 0), 0xff6758],
        [new T.Vector3(0, 1, 0), 0x62e59d],
        [new T.Vector3(0, 0, -1), 0x57a7ff],
      ] as const) {
        const arrow = new T.ArrowHelper(axis, pos, 2.2, color, 0.36, 0.22)
        for (const child of [arrow.line, arrow.cone]) {
          child.renderOrder = 7
          const material = child.material as T.Material
          material.transparent = true
          material.depthTest = false
        }
        this.highlight.add(arrow)
      }
    this.draw()
  }
  private ray(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect()
    const ray = new T.Raycaster()
    ray.setFromCamera(
      new T.Vector2(
        (2 * (clientX - rect.left)) / rect.width - 1,
        1 - (2 * (clientY - rect.top)) / rect.height,
      ),
      this.camera,
    )
    return ray
  }
  private tileHit(ray: T.Raycaster, ground?: T.Object3D) {
    const point = ground && ray.intersectObject(ground).find((hit) => hit.object instanceof T.Mesh)?.point
    if (!point) return null
    return { x: Math.floor(point.x), z: Math.floor(-point.z), level: this.selection.level }
  }
  pickEdge(x: number, y: number) {
    const hit = this.ray(x, y).intersectObject(this.surfaces)[0]?.point
    if (!hit) return
    return {
      from: { x: Math.floor(hit.x), z: Math.floor(-hit.z), level: this.level },
      direction: pickDirection(hit.x, -hit.z),
    }
  }
  showRoute(route: Route | undefined, size: number, result?: RouteResult) {
    drop(this.route)
    if (route) this.route.add(routeMesh(this.land, route, size, result))
    this.draw()
  }
  showEdge(from: Point, to: Point, color: number) {
    this.cursor.add(edgeArrow(this.land, from, to, color))
    this.draw()
  }
  pickPlane(x: number, y: number, includeGaps = false) {
    const ray = this.ray(x, y)
    const hit = this.tileHit(ray, this.surfaces)
    if (hit || !includeGaps) return hit
    // A gap has no picking mesh. Estimate its tile on the camera target plane
    // so a stroke cannot silently end at the last loaded square.
    const point = ray.ray.intersectPlane(
      new T.Plane(new T.Vector3(0, 1, 0), -this.controls.target.y),
      new T.Vector3(),
    )
    if (!point) return null
    return { x: Math.floor(point.x), z: Math.floor(-point.z), level: this.selection.level }
  }
  pickContext(x: number, y: number): ContextHit | null {
    const ray = this.ray(x, y)
    const markers = this.markers.children.flatMap((g) => g.children).filter((m) => m.userData.spawns)
    const marker = ray.intersectObjects(markers, false)[0]
    const spawn: Point | undefined =
      marker?.instanceId !== undefined ? marker.object.userData.spawns[marker.instanceId] : undefined
    const scenery = new Map<string, Pick>()
    for (const hit of ray.intersectObjects(this.objects.children, true)) {
      if (hit.instanceId === undefined) continue
      const p: Pick = hit.object.userData.hits[hit.instanceId]
      if (p.loc.level === this.selection.level) scenery.set(p.map + ':' + p.loc.line, p)
    }
    let point = spawn ?? this.tileHit(ray, this.surfaces)
    if (!point || !this.region[squareName(point.x, point.z)]) {
      const first = scenery.values().next().value
      if (!first) return null
      const o = origin(first.map)
      point = { x: o.x + first.loc.x, z: o.z + first.loc.z, level: first.loc.level }
    }
    return { point, scenery: Array.from(scenery.values(), ({ map, loc }) => ({ map, loc })) }
  }
  pick(clientX: number, clientY: number, onlyTile = false) {
    const ray = this.ray(clientX, clientY)
    if (!onlyTile) {
      const hit = ray.intersectObjects(this.objects.children, true)[0]
      if (hit && hit.instanceId !== undefined) return hit.object.userData.hits[hit.instanceId] as Pick
    }
    return this.tileHit(ray, this.ground)
  }
  hover(
    points: Point[],
    placements: Placement[] = [],
    invalid: boolean | Set<Point> = false,
    spawn?: Definition,
    tint = 0xffd781,
  ) {
    drop(this.cursor)
    const normal = new T.Color(tint)
    const error = new T.Color(0xff3322)
    const tiles = [...points, ...placements]
    if (tiles.length) {
      const base = new T.InstancedMesh(
        new T.PlaneGeometry(0.98, 0.98),
        new T.MeshBasicMaterial({ opacity: 0.38, transparent: true, depthTest: false }),
        tiles.length,
      )
      base.renderOrder = 7
      tiles.forEach((p, i) => {
        const color = (typeof invalid === 'boolean' ? invalid : invalid.has(p)) ? error : normal
        base.setColorAt(i, color)
        const loc = placements[i - points.length]
        const def = spawn ?? (loc && this.assets.definitions.get(loc.id))
        const { width, length } = loc ? footprint(def, loc) : { width: 1, length: 1 }
        const h = this.land.center({ ...p, level: Math.max(0, Math.min(3, p.level)) })
        base.setMatrixAt(
          i,
          new T.Matrix4()
            .makeRotationX(-Math.PI / 2)
            .scale(new T.Vector3(width, length, 1))
            .setPosition(p.x + width / 2, h + 0.03, -p.z - length / 2),
        )
        if (!def) return
        const geo = this.assets.geometry(def, loc?.shape)
        if (!geo) return
        for (const angle of !loc ? [0] : loc.shape === 2 ? [loc.angle, (loc.angle + 1) % 4] : [loc.angle]) {
          const ghost = new T.Mesh(
            geo.geometry,
            new T.MeshBasicMaterial({
              color,
              opacity: placements.length > 1 ? 0.2 : 0.4,
              transparent: true,
              depthWrite: true,
              side: T.DoubleSide,
            }),
          )
          ghost.userData.shared = true
          ghost.matrixAutoUpdate = false
          if (!loc) ghost.matrix.makeTranslation(p.x + 0.5, h, -p.z - 0.5)
          else ghost.matrix.copy(matrix(def, loc, p.x, p.z, h, angle, loc.shape === 2 && angle === loc.angle))
          this.cursor.add(ghost)
        }
      })
      this.cursor.add(base)
    }
    this.draw()
  }
  sculptCorners(corners: Corner[], protectedCorners: Set<Corner>, strength: number, tint = 0xffd781) {
    if (!corners.length) return
    const markers = new T.InstancedMesh(
      new T.CircleGeometry(0.13, 8),
      new T.MeshBasicMaterial({ depthTest: false, transparent: true }),
      corners.length,
    )
    markers.renderOrder = 8
    const matrix = new T.Matrix4()
    const color = new T.Color()
    corners.forEach((p, i) => {
      const locked = protectedCorners.has(p)
      const weight = p.amount / strength
      const scale = locked ? 0.55 : 0.4 + weight * 0.6
      matrix.makeRotationX(-Math.PI / 2).scale(v.setScalar(scale))
      matrix.setPosition(p.x, this.land.height(p.x, p.z, 0) + 0.05, -p.z)
      markers.setMatrixAt(i, matrix)
      markers.setColorAt(
        i,
        locked ? color.setHex(0x8b98aa) : color.setHex(tint).multiplyScalar(0.35 + weight * 0.65),
      )
    })
    this.cursor.add(markers)
    this.draw()
  }
  // Trace terrain edges so the pivot and bounds stay legible through roofs and over hills.
  outlineArea(points: Point[], anchor: Point, color: number, spawns?: Point[]) {
    const first = points[0],
      last = points[points.length - 1]
    const x1 = Math.min(first.x, last.x),
      x2 = Math.max(first.x, last.x) + 1
    const z1 = Math.min(first.z, last.z),
      z2 = Math.max(first.z, last.z) + 1
    const vertices: number[] = []
    const vertex = (x: number, z: number) => vertices.push(x, this.land.height(x, z, anchor.level) + 0.06, -z)
    for (let x = x1; x < x2; x++)
      for (const z of [z1, z2]) {
        vertex(x, z)
        vertex(x + 1, z)
      }
    for (let z = z1; z < z2; z++)
      for (const x of [x1, x2]) {
        vertex(x, z)
        vertex(x, z + 1)
      }
    const border = new T.LineSegments(
      new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(vertices, 3)),
      new T.LineBasicMaterial({ color, depthTest: false, transparent: true }),
    )
    border.renderOrder = 8
    this.cursor.add(border)
    const markers = new T.InstancedMesh(
      new T.RingGeometry(0.22, 0.39, 4),
      new T.MeshBasicMaterial({ depthTest: false, transparent: true }),
      (spawns?.length ?? 0) + 1,
    )
    markers.renderOrder = 9
    const mark = (p: Point, i: number) => {
      markers.setMatrixAt(
        i,
        new T.Matrix4()
          .makeRotationX(-Math.PI / 2)
          .scale(new T.Vector3().setScalar(i ? 0.45 : 1))
          .setPosition(p.x + 0.5, this.land.center(p) + 0.07, -p.z - 0.5),
      )
      markers.setColorAt(i, new T.Color(i ? 0x85ffac : spawns ? 0xffffff : color))
    }
    mark(anchor, 0)
    spawns?.forEach((p, i) => mark(p, i + 1))
    this.cursor.add(markers)
    this.draw()
  }
  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.canvas.removeEventListener('webglcontextlost', this.contextLost)
    this.canvas.removeEventListener('webglcontextrestored', this.draw)
    this.observer.disconnect()
    this.controls.dispose()
    for (const id of this.chunks.keys()) this.removeChunk(id)
    for (const g of [
      this.objects,
      this.ground,
      this.highlight,
      this.markers,
      this.live,
      this.route,
      this.cursor,
    ])
      drop(g)
    this.sun.shadow.dispose()
    this.gl.dispose()
  }
}
