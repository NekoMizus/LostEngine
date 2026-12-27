import path from 'node:path'
import { prefabLibrary } from '../../packages/core/prefab-library.ts'
import { fullBuild } from '../../packages/packer/full.ts'
import { parentPort, workerData } from 'node:worker_threads'
import { Workspace } from '../../packages/core/project.ts'
import { pickedAsset } from '../../packages/core/media.ts'
import { DiskCache } from '../../packages/cache/disk.ts'
import { applyDraft, PlayInputs, removeStage } from './play-build.ts'
let ws: Workspace
let cache: DiskCache
let previous: string | undefined
let world: PlayInputs | undefined
const builds = new Map<number, AbortController>()
// Keep project swaps and reviewed writes ordered across asynchronous PNG decoding.
let queue = Promise.resolve()
parentPort!.on('message', (request) => {
  if (request.op === 'cancel') {
    for (const [id, job] of builds) if (!request.arg || id === request.arg) job.abort()
    return
  }
  if (['playBuild', 'reloadBuild', 'build'].includes(request.op))
    builds.set(request.id, new AbortController())
  queue = queue.then(() => processRequest(request))
})
async function processRequest({ id, op, arg }: { id: number; op: string; arg: any }) {
  try {
    let value
    const signal = builds.get(id)?.signal
    signal?.throwIfAborted()
    switch (op) {
      case 'shutdown':
        ws?.index.close()
        break
      case 'dropStage':
        removeStage(arg, workerData.temporary)
        break
      case 'closePlay':
        if (world?.id === arg) world = undefined
        break
      case 'playBuild': {
        world = undefined
        const draft = arg.draft
        value = await fullBuild(
          ws.root,
          draft ? workerData.temporary : workerData.output,
          __dirname,
          ws.revision,
          draft ? undefined : previous,
          {
            signal,
            prepare(copy) {
              if (draft) applyDraft(ws, copy, draft)
              else world = new PlayInputs(arg.session, copy)
            },
          },
        )
        if (!draft) previous = value.output
        break
      }
      case 'reloadBuild': {
        const running = world
        if (!running || running.id !== arg) throw Error('Restart saved Play to reload scripts.')
        const result = await fullBuild(ws.root, workerData.temporary, __dirname, ws.revision, undefined, {
          signal,
          prepare: (copy) => running.prepare(copy),
        })
        try {
          running.verify(ws.root, path.join(result.output!, 'content'))
          value = result.output
        } catch (e) {
          removeStage(result.output!, workerData.temporary)
          throw e
        }
        break
      }
      case 'acceptScripts':
        if (!world || world.id !== arg) throw Error('Expired playtest.')
        world.accept()
        break
      case 'checkBreakpoint':
        if (
          !world ||
          world.id !== arg.session ||
          !world.matches(arg.file, arg.source) ||
          ws.source(arg.file) !== arg.source
        )
          throw Error('Source differs from the running build. Save and restart debugging.')
        break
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
        if (ws?.root !== next.root || ws.revision !== next.revision) {
          previous = undefined
          world = undefined
        }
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
          value = await fullBuild(
            ws.root,
            workerData.output,
            __dirname,
            ws.revision,
            arg === 'full' ? previous : undefined,
            { signal },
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
  } finally {
    builds.delete(id)
  }
}
