import { prefabLibrary } from '../../packages/core/prefab-library.ts'
import { fullBuild } from '../../packages/packer/full.ts'
import { parentPort, workerData } from 'node:worker_threads'
import { Workspace } from '../../packages/core/project.ts'
import { pickedAsset } from '../../packages/core/media.ts'
import { DiskCache } from '../../packages/cache/disk.ts'
let ws: Workspace
let cache: DiskCache
let previous: string | undefined
// Keep project swaps and reviewed writes ordered across asynchronous PNG decoding.
let queue = Promise.resolve()
parentPort!.on('message', (request) => {
  queue = queue.then(() => processRequest(request))
})
async function processRequest({ id, op, arg }: { id: number; op: string; arg: any }) {
  try {
    let value
    switch (op) {
      case 'pickAsset':
        value = await pickedAsset(arg[0], arg[1])
        break
      case 'spriteList':
        value = ws.spriteList()
        break
      case 'sheet':
        value = await ws.sheet(arg[0], arg[1])
        break
      case 'media':
        value = ws.media(arg)
        break
      case 'audio':
        value = ws.audio(arg[0], arg[1])
        break
      case 'references':
        value = ws.references(arg[0], arg[1], arg[2])
        break
      case 'previewArt':
        value = await ws.previewArt(arg)
        break
      case 'saveArt':
        value = await ws.saveArt(arg)
        break
      case 'cacheOpen':
        cache = new DiskCache(arg)
        value = cache.info
        break
      case 'groups':
        value = cache.groups(arg)
        break
      case 'inspect':
        value = cache.inspect(arg[0], arg[1])
        break
      case 'open': {
        const next = new Workspace(arg.root, arg.revision)
        try {
          value = next.project()
        } catch (e) {
          next.index.close()
          throw e
        }
        if (ws?.root !== next.root || ws.revision !== next.revision) previous = undefined
        ws?.index.close()
        ws = next
        break
      }
      case 'listPrefabs':
      case 'editPrefab':
        value = prefabLibrary(workerData.prefabs, ws, op === 'editPrefab' ? arg : undefined)
        break
      case 'scriptFolders':
        value = ws.scriptFolders()
        break
      case 'prepareScript':
        value = ws.prepareScript(arg)
        break
      case 'source':
        value = ws.source(arg)
        break
      case 'squares':
        value = ws.squares(arg)
        break
      case 'region':
        value = ws.region(arg)
        break
      case 'previewGameplay':
        value = ws.previewGameplay(arg)
        break
      case 'createGameplay':
        value = ws.createGameplay(arg)
        break
      case 'previewQuest':
        value = ws.previewQuest(arg)
        break
      case 'createQuest':
        value = ws.createQuest(arg)
        break
      case 'previewSquare':
        value = ws.previewSquare(arg)
        break
      case 'createSquare':
        value = ws.createSquare(arg)
        break
      case 'save':
        ws.save(arg)
        break
      case 'find':
        value = ws.find(arg)
        break
      case 'build':
        if (arg === 'full' || arg === 'clean') {
          value = fullBuild(
            ws.root,
            workerData.output,
            __dirname,
            ws.revision,
            arg === 'full' ? previous : undefined,
          )
          previous = value.output
        } else value = ws.build(arg, workerData.output)
        break
      default:
        throw Error('Unsupported operation')
    }
    parentPort!.postMessage({ id, value })
  } catch (e) {
    parentPort!.postMessage({ id, error: (e as Error).message })
  }
}
