import { fullBuild } from './full.ts'
import path from 'node:path'
import fs from 'node:fs'
const [content, output] = process.argv.slice(2)
if (!content || !output) throw Error('Usage: npm run pack:full -- <Content> <output>')
fs.mkdirSync(output, { recursive: true })
console.log(await fullBuild(fs.realpathSync(content), fs.realpathSync(output), path.resolve('dist')))
