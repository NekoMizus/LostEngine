import * as T from 'three'
import { lighting } from './scene.ts'
import { hsl, type Assets, type Geometry } from './assets.ts'
import type { Mesh, Selection } from '../formats/mesh.ts'
import type { Model } from '../formats/model.ts'
import { pose, type Frame } from '../formats/animation.ts'
import { modelNames, type Definition } from '../formats/definitions.ts'

export type RigView = {
  parts: Model[]
  posed: Model[]
  pivot?: number[]
  labels: (number | null)[]
  hidden: Set<number>
  selected: Set<number>
}
export type Subject =
  | { mesh: Mesh; selection?: Selection }
  | { actor: Definition; frame: Frame; labels: Uint8Array }
  | { rig: RigView }

function point([x, y, z]: number[]) {
  return new T.Vector3(x, y, -z)
}

function staticGeometry(mesh: Mesh): Geometry {
  const positions: number[] = [],
    colors: number[] = []
  mesh.faces.forEach(({ a, b, c, colour }) => {
    const color = hsl(colour)
    for (const index of [a, b, c]) {
      positions.push(...point(mesh.vertices[index]).divideScalar(128).toArray())
      colors.push(color.r, color.g, color.b)
    }
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  geometry.addGroup(0, positions.length / 3, 0)
  const material = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true })
  return { geometry, materials: [material] }
}

export function artScene(
  assets: Assets,
  subject: Subject,
  yaw: number,
  pitch: number,
  zoom: number,
  aspect: number,
) {
  const scene = new T.Scene()
  lighting(scene)
  const edit = 'mesh' in subject
  const rig = 'rig' in subject ? subject.rig : undefined
  const parts = rig?.posed
  let geo: Geometry
  if (rig && parts) {
    const [first, ...others] = parts
    // Visibility is applied after animation so hiding a joint cannot move its pivot.
    const faces = first.faces.filter(
      ({ a, b, c }) => !rig.hidden.has(a) && !rig.hidden.has(b) && !rig.hidden.has(c),
    )
    geo = assets.modelGeometry([{ ...first, faces }, ...others]) ?? {
      geometry: new T.BufferGeometry(),
      materials: [],
    }
  } else if ('actor' in subject) {
    const actor = assets.geometry(subject.actor, undefined, subject.frame, true)
    if (!actor) return
    geo = actor
  } else if (edit) geo = staticGeometry(subject.mesh)
  else return
  const obj = new T.Mesh(geo.geometry, geo.materials)
  scene.add(obj)
  const tile = new T.GridHelper(5, 5, 0x646b78, 0x434a57)
  const border = new T.LineLoop(
    new T.BufferGeometry().setFromPoints(
      [
        [-0.5, 0, -0.5],
        [0.5, 0, -0.5],
        [0.5, 0, 0.5],
        [-0.5, 0, 0.5],
      ].map(point),
    ),
    new T.LineBasicMaterial({ color: 0xb58a57 }),
  )
  scene.add(tile, border)
  const rest = 'actor' in subject ? assets.geometry(subject.actor) : undefined
  const bounds = new T.Box3()
  if (rig) {
    for (const model of rig.parts) for (const v of model.vertices) bounds.expandByPoint(point(v))
  } else bounds.setFromObject(rest ? new T.Mesh(rest.geometry, rest.materials) : obj)
  if (edit || rig) {
    bounds.expandByPoint(new T.Vector3(-0.5, 0, -0.5))
    bounds.expandByPoint(new T.Vector3(0.5, 0, 0.5))
  }
  const center = bounds.getCenter(new T.Vector3())
  const radius = Math.max(0.3, bounds.getSize(new T.Vector3()).length() * 0.6) / zoom
  const camera = new T.OrthographicCamera(
    -radius * aspect,
    radius * aspect,
    radius,
    -radius,
    0.01,
    Math.max(1000, 40 * radius),
  )
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  camera.position.multiplyScalar(Math.max(25, 10 * radius)).add(center)
  camera.lookAt(center)
  camera.updateMatrixWorld()
  const vertices: T.Vector3[] = []
  if (edit) {
    for (const v of subject.mesh.vertices) vertices.push(point(v).divideScalar(128).project(camera))
  } else if (parts) {
    for (const v of parts[0].vertices) vertices.push(point(v).project(camera))
  } else if ('actor' in subject) {
    const parts = modelNames(subject.actor, 10, assets.names)
      .map((name) => assets.models.get(name))
      .filter((m) => !!m)
    for (const model of pose(parts, subject.frame)) {
      model.vertices.forEach((v, i) => {
        if (subject.labels.includes(model.labels[i])) vertices.push(point(v).project(camera))
      })
    }
  }
  return {
    scene,
    camera,
    vertices,
    pivot:
      rig?.pivot &&
      new T.Vector3(rig.pivot[0], -rig.pivot[1], -rig.pivot[2]).divideScalar(128).project(camera),
    face(x: number, y: number) {
      const ray = new T.Raycaster()
      ray.setFromCamera(new T.Vector2(x, y), camera)
      return ray.intersectObject(obj)[0]?.faceIndex
    },
    dispose() {
      geo.geometry.dispose()
      if (edit) for (const m of geo.materials) m.dispose()
      tile.dispose()
      border.material.dispose()
      border.geometry.dispose()
    },
  }
}
