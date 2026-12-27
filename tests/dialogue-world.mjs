// Observe the text the compiled handler actually sends to the muted client.
import '../dist/play.mjs'
const { NetworkPlayer } = await import('../dist/runtime/engine/entity/NetworkPlayer.js')
const { default: IfSetText } = await import('../dist/runtime/network/game/server/model/IfSetText.js')
const write = NetworkPlayer.prototype.write
NetworkPlayer.prototype.write = function (message) {
  if (message instanceof IfSetText && message.text) process.send({ text: message.text })
  return write.call(this, message)
}
