import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Workspace } from '../packages/core/project.ts'

export const exampleMap =
  '==== MAP ====\r\n0 1 1: u1\r\n==== LOC ====\r\n0 2 2: 0\r\n==== NPC ====\r\n==== OBJ ====\r\n'
export const mapFile = 'maps/m1_1.jm2'

export function projectFixture() {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'team-')))
  const root = path.join(tmp, 'Content')
  const storage = path.join(tmp, 'saves.sqlite')
  const full = (file: string) => path.join(root, file)
  const write = (file: string, data: string | Buffer) => fs.writeFileSync(full(file), data)
  const read = (file: string) => fs.readFileSync(full(file), 'utf8')
  for (const dir of ['maps', 'models', 'textures', 'pack', 'scripts'])
    fs.mkdirSync(full(dir), { recursive: true })
  for (const kind of ['loc', 'obj', 'npc', 'model', 'texture', 'anim'])
    write('pack/' + kind + '.pack', '0=old\r\n')
  write('pack/map.pack', '0=m1_1\r\n1=l1_1\r\n')
  write('pack/flo.pack', '0=grassland\n1=water\n')
  write('scripts/old.flo', '[grassland]\n[water]\noverlay=yes')
  write('scripts/old.npc', '[old]\r\nattack=2\r\nparam=a,2\r\nparam=b,4\r\n')
  write('scripts/old.rs2', '// Original')
  write(mapFile, exampleMap)
  write('maps/labels.txt', '=Original,91,93,1\r\n')
  write('LICENSE', 'Example notice')
  const ws = new Workspace(root, 289, storage)
  return {
    tmp,
    root,
    ws,
    full,
    storage,
    read,
    write,
    close() {
      if (ws.index.isOpen) ws.index.close()
      fs.rmSync(tmp, { recursive: true, force: true })
    },
  }
}
