import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = path.dirname(fileURLToPath(import.meta.url))
const engine = path.resolve(dist, '../.ai/LostCity/Engine')
process.env.LOSTENGINE_LOCAL_KEY = path.join(engine, 'data/config/private.pem')
process.on('disconnect', () => process.exit(0))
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
fs.cpSync(path.join(engine, 'public/client'), 'public/client', { recursive: true })
fs.mkdirSync('view', { recursive: true })
fs.copyFileSync(path.join(engine, 'view/client.ejs'), 'view/client.ejs')
const { default: World } = await import('./runtime/engine/World.js')
const { startWeb } = await import('./runtime/web.js')
await World.start()
const address = await startWeb()
process.send?.(address)
