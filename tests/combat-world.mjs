// Observe accepted animation IDs in a private compiled world. Leave the client and combat scripts intact.
import '../dist/play.mjs'
const { default: Npc } = await import('../dist/runtime/engine/entity/Npc.js')
const { default: NpcType } = await import('../dist/runtime/cache/config/NpcType.js')
const animate = Npc.prototype.playAnimation
Npc.prototype.playAnimation = function (seq, delay) {
  animate.call(this, seq, delay)
  if (this.type === NpcType.getId('al_kharid_warrior') && this.animId === seq)
    process.send({ npc: this.nid, seq })
}
