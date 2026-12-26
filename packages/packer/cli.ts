import fs from 'node:fs'
import { MapBuild, mapNames } from './build.ts'
const [source, output, crc] = process.argv.slice(2)
if (!source || !output) throw Error('Usage: npm run pack -- <Content> <output|-> [maps.crc]')
const build = new MapBuild(source)
if (output !== '-') fs.mkdirSync(output, { recursive: true })
console.log(build.run(mapNames(build.root), output === '-' ? undefined : output, crc))
