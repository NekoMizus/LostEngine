import { runWorld } from './world.ts'
import { operatorConfig } from './managed.ts'

const [source, operator] = process.argv.slice(2)
try {
  const { members } = operatorConfig(operator)
  const { address, stop } = await runWorld(process.cwd(), source, operator, members)
  const response = await fetch(address + '/crc0', { redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (!response.ok || (await response.arrayBuffer()).byteLength !== 40) throw Error('Invalid cache response.')
  console.log('READY 289')
  stop()
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
