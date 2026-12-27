import * as T from 'three'
import type { Assets } from './assets.ts'
import { lighting } from './scene.ts'
import type { Definition } from '../formats/definitions.ts'
import type { Point, Spell } from '../formats/spell.ts'
import { spellFlight } from '../formats/spell.ts'

export function spellScene(
  assets: Assets,
  spell: Spell,
  from: Point,
  to: Point,
  staff: boolean,
  splash: boolean,
) {
  const { effects, npc } = spell
  const { catalog } = assets.project
  const flight = spellFlight(from, to, effects.spotanim_proj?.numbers, npc)
  const { impact } = flight
  const scene = new T.Scene()
  lighting(scene)
  const grid = new T.GridHelper(24, 24, 0x455468, 0x303c4d)
  grid.position.set(5.5, 0, 5.5)
  scene.add(grid)
  const dx = to.x - from.x,
    dz = to.z - from.z
  const yaw = Math.atan2(dx, dz)
  const distance = Math.hypot(dx, dz)
  const width = Math.max(5, distance + 2.5)
  const camera = new T.OrthographicCamera(-width / 2, width / 2, width / 4, -width / 4, 0.01, 100)
  const center = new T.Vector3((from.x + to.x) / 2, 1, (from.z + to.z) / 2)
  camera.position.set(-Math.cos(yaw) * 14, 5, Math.sin(yaw) * 14).add(center)
  camera.lookAt(center)

  const notes = new Set<string>()
  if (flight.warning) notes.add(flight.warning)
  const find = (kind: string, symbol?: string) => catalog[kind]?.find((d) => d.symbol === symbol)
  function track(label: string, def?: Definition, seq?: Definition, loop = false) {
    const frames = seq ? assets.sequence(seq) : []
    if (!def || !assets.geometry(def)) notes.add('Missing model · ' + label)
    if (
      !seq ||
      !frames.length ||
      frames.length !== Object.keys(seq.fields).filter((k) => /^frame\d+$/.test(k)).length
    )
      notes.add('Missing animation or frames · ' + label)
    if (frames.some((f) => f.steps.some((s) => s.type > 3))) notes.add('Preview omits animated transparency.')
    const delays = frames.map((f) => {
      if (!Number.isInteger(f.delay) || f.delay < 1 || f.delay > 65535) {
        notes.add('Unsupported frame delay · ' + label)
        return 1
      }
      return f.delay + (loop ? 1 : 0)
    })
    const duration = delays.reduce((sum, d) => sum + d, 0)
    const group = new T.Group()
    scene.add(group)
    let last = -2
    let mesh: T.Mesh | undefined
    function release() {
      if (mesh && last >= 0) mesh.geometry.dispose()
      group.clear()
    }
    function draw(time: number, point: Point, height = 0, rotation = yaw, pitch = 0) {
      group.visible = time >= 0
      if (!group.visible || !def) return
      group.position.set(point.x, height, point.z)
      group.rotation.set(pitch, rotation, 0, 'YXZ')
      let remaining = loop ? time % duration : time
      const index = delays.findIndex((d) => (remaining -= d) < 0)
      if (last === index) return
      release()
      last = index
      const geometry = assets.geometry(def, undefined, frames[index])
      mesh = geometry ? new T.Mesh(geometry.geometry, geometry.materials) : undefined
      if (mesh) {
        mesh.scale.set(
          Number(def.fields.resizeh ?? 128) / 128,
          Number(def.fields.resizev ?? 128) / 128,
          Number(def.fields.resizeh ?? 128) / 128,
        )
        group.add(mesh)
      }
    }
    return { duration, draw, release }
  }
  function spot(name: string, def?: Definition, loop = false) {
    return track(name, def, find('seq', def?.fields.anim), loop)
  }
  const cast = staff && effects.staffanim ? effects.staffanim : effects.anim
  let actor = find('npc', cast?.asset?.symbol === 'demon_casting' ? 'nezikchened' : 'wizard')
  if (staff && actor && cast?.asset?.fields.replaceheldright !== 'hide') {
    const weapon = find('obj', 'plainstaff')?.fields.manwear?.split(',')[0]
    if (weapon && assets.names.has(weapon)) {
      // Combine before posing so the hand and staff share a pivot. Use a distinct cache key.
      actor = { ...actor, symbol: actor.symbol + '+plainstaff', fields: { ...actor.fields, model: weapon } }
    } else notes.add('Missing staff model')
  }
  const caster = track('Caster', actor, cast?.asset)
  const target = find('npc', 'man')
  const victim = track('Target', target, find('seq', target?.fields.readyanim))
  const origin = effects.spotanim_origin && spot('Origin', effects.spotanim_origin.asset)
  const missile = effects.spotanim_proj && spot('Projectile', effects.spotanim_proj.asset, true)
  const hit = spot('Impact', splash ? find('spotanim', 'failedspell_impact') : effects.spotanim_target?.asset)
  const height = splash ? 92 : effects.spotanim_target?.numbers[0]
  const duration = Math.max(caster.duration, origin?.duration ?? 0, impact + (hit.duration || 15))
  function update(t: number) {
    caster.draw(t, from)
    victim.draw(t % victim.duration || 0, to, 0, yaw + Math.PI)
    if (origin) origin.draw(t < (origin.duration || 15) ? t : -1, from, 92 / 128)
    const pos = flight.position?.(t)
    if (missile) missile.draw(pos ? t - flight.delay! : -1, pos ?? from, pos?.y, yaw, -(pos?.pitch ?? 0))
    hit.draw(
      !flight.warning && Number.isFinite(height) && t < impact + (hit.duration || 15) ? t - impact : -1,
      to,
      (height ?? 0) / 128,
      yaw + Math.PI,
    )
  }
  function dispose() {
    for (const item of [caster, victim, origin, missile, hit]) item?.release()
    grid.dispose()
  }
  return { scene, camera, flight, duration, notes: [...notes], update, dispose }
}
