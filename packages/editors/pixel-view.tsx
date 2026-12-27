import { useContext, useEffect, useMemo, useRef } from 'react'
import * as T from 'three'
import { transparent, type Pixels } from '../formats/pixels.ts'
import { decodeModel } from '../formats/model.ts'
import { AssetContext, drawScene } from '../ui/widgets.tsx'
import { lighting } from '../renderer/scene.ts'
import { report } from '../core/store.ts'

export function pixels(image: Pixels, brighten = false) {
  const data = new ImageData(image.width, image.height)
  image.pixels.forEach((color, i) => {
    if (color === transparent) return
    const offset = i * 4
    for (let k = 0; k < 3; k++) {
      const channel = (color >> (16 - 8 * k)) & 255
      data.data[offset + k] = brighten ? 255 * Math.pow(channel / 255, 0.78) : channel
    }
    data.data[offset + 3] = 255
  })
  return data
}

export function PixelView({ image, name, repeat = 1 }: { image: Pixels; name: string; repeat?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current!,
      ctx = el.getContext('2d')!
    function draw() {
      const data = pixels(image)
      for (let i = 0; i < repeat; i++)
        for (let j = 0; j < repeat; j++) ctx.putImageData(data, i * image.width, j * image.height)
    }
    draw()
    el.addEventListener('contextrestored', draw)
    return () => el.removeEventListener('contextrestored', draw)
  }, [image, repeat])
  return (
    <canvas
      className="pixelView"
      aria-label={name}
      ref={ref}
      width={image.width * repeat}
      height={image.height * repeat}
    />
  )
}

export function Surface({ image, symbol, id }: { image: Pixels; symbol: string; id: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const assets = useContext(AssetContext)
  const linked = useMemo(() => {
    const floor = assets.project.catalog.flo.find((d) => d.fields.texture === symbol)
    if (floor) return floor
    return assets.project.catalog.model.find((d) => {
      const bytes = assets.project.models[d.symbol]
      if (!bytes.at(-14)) return false
      try {
        return decodeModel(bytes).faces.some((f) => f.texture >= 0 && f.colour === id)
      } catch {
        return false
      }
    })
  }, [assets, id, symbol])
  useEffect(() => {
    const canvas = ref.current!
    const tex = new T.Texture(pixels(image, true))
    tex.flipY = false
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.colorSpace = T.SRGBColorSpace
    tex.magFilter = T.NearestFilter
    tex.needsUpdate = true
    let live = true,
      gl: HTMLCanvasElement | undefined
    const scene = new T.Scene()
    lighting(scene)
    const model = linked?.kind === 'model' ? assets.geometry(linked, undefined, undefined, true) : undefined
    const materials = model
      ? model.materials.map((m) => {
          if (m !== assets.material(id)) return m
          const draft = m.clone()
          draft.map = tex
          return draft
        })
      : [new T.MeshStandardMaterial({ map: tex, side: T.DoubleSide, alphaTest: 0.38 })]
    const geometry = model?.geometry ?? new T.PlaneGeometry(1, 1)
    const mesh = new T.Mesh(geometry, model ? materials : materials[0])
    if (!model) mesh.rotation.x = -Math.PI / 2
    const bounds = new T.Box3().setFromObject(mesh)
    mesh.position.sub(bounds.getCenter(new T.Vector3()))
    scene.add(mesh)
    const size = bounds.getSize(new T.Vector3())
    const r = Math.max(0.01, size.y * 0.75, (size.x + size.z) * 0.3)
    const camera = new T.OrthographicCamera(-r * 1.6, r * 1.6, r, -r, 0.01, 500)
    camera.position.set(32, model ? 26 : 48, 50)
    camera.lookAt(0, 0, 0)
    function redraw() {
      if (live) gl = drawScene(canvas, scene, camera)
    }
    assets.ready
      .then(() => {
        if (!live) return
        redraw()
        gl?.addEventListener('webglcontextrestored', redraw)
        canvas.addEventListener('contextrestored', redraw)
      })
      .catch(report)
    return () => {
      live = false
      gl?.removeEventListener('webglcontextrestored', redraw)
      canvas.removeEventListener('contextrestored', redraw)
      geometry.dispose()
      for (const m of materials) if (m.map === tex) m.dispose()
      tex.dispose()
    }
  }, [assets, image, linked, id])
  return (
    <div className="textureSurface">
      <canvas width={320} height={200} ref={ref} aria-label="3D texture preview" />
      <small>
        {linked ? (linked.kind === 'flo' ? 'Floor' : 'Model') + ' · ' + linked.symbol : 'Sample floor'}
      </small>
    </div>
  )
}
