import fs from 'node:fs'
import { clientFiles } from '../../packages/packer/inventory.ts'
import { localClient } from '../../packages/packer/runtime.ts'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

const debug = process.env.LOSTENGINE_DEBUG === '1'
if (isMainThread) process.on('disconnect', () => process.exit(0))

if (debug && isMainThread) {
  // A separate IPC owner stays responsive while the interpreter is parked inside a tick.
  const gate = new Int32Array(new SharedArrayBuffer(4))
  const worker = new Worker(new URL(import.meta.url), { workerData: { gate } })
  worker.on('message', (msg) => process.send?.(msg))
  worker.on('exit', (code) => process.exit(code))
  process.on('message', (msg) => {
    const { id, command } = msg
    if (command?.kind !== 'continue' && command?.kind !== 'step') return worker.postMessage(msg)
    const token = command.token
    if (
      !Number.isSafeInteger(token) ||
      token < 1 ||
      token > 2147483647 ||
      Atomics.compareExchange(gate, 0, token, command.kind === 'step' ? -2 : -1) !== token
    )
      return process.send?.({ id, error: 'This pause has expired.' })
    Atomics.notify(gate, 0)
    process.send?.({ id, reply: {} })
  })
} else {
  const dist = path.dirname(fileURLToPath(import.meta.url))
  const info = JSON.parse(fs.readFileSync(path.join(dist, 'integration.json'), 'utf8'))
  const engine = localClient(dist, info)
  process.env.ENGINE_REVISION = String(info.revision)
  process.env.LOSTENGINE_LOCAL_KEY = path.join(engine, 'data/config/private.pem')
  fs.mkdirSync('data/config', { recursive: true })
  fs.writeFileSync(
    'data/config/world.json',
    JSON.stringify({
      build: { srcDir: 'content', liveReload: false, startup: false },
      node: { debug: false, production: true },
      web: { allowedOrigin: 'disabled' },
    }),
    { flag: 'wx' },
  )
  for (const file of clientFiles) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.copyFileSync(path.join(engine, file), file, fs.constants.COPYFILE_EXCL)
  }
  const load = (file) => import((debug ? './runtime-debug/' : './runtime/') + file + '.js')
  const { default: World } = await load('engine/World')
  const { startWeb } = await load('web')
  await World.start()
  const send = (msg) => (parentPort ? parentPort.postMessage(msg) : process.send?.(msg))
  let unavailable
  try {
    const { attachWorld } = await import('./controls.mjs')
    await attachWorld(World, load, parentPort ?? process, send, workerData?.gate)
  } catch (error) {
    if (debug || process.env.LOSTENGINE_CONTROLS === '1') throw error
    console.error(error)
    unavailable = 'This Engine does not support live tools. Clients can still play.'
  }
  send(await startWeb())
  if (unavailable) send({ event: 'unavailable', message: unavailable })
}
