// Observe the real shop inventory, including zero counts retained after a purchase.
import '../dist/play.mjs'
const { Inventory } = await import('../dist/runtime/engine/Inventory.js')
const { default: World } = await import('../dist/runtime/engine/World.js')
const { default: InvType } = await import('../dist/runtime/cache/config/InvType.js')
const mark = Inventory.prototype.markDirty
Inventory.prototype.markDirty = function (slot) {
  mark.call(this, slot)
  if (this.type === InvType.getId('scimitarshop') && slot === 0)
    process.send({ tick: World.currentTick, count: this.get(slot)?.count })
}
