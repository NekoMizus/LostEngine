import { AssetLibrary } from '../../packages/core/import/library.ts'
import { Progress } from '../../packages/core/import/catalog.ts'
import { detail } from '../../packages/core/import/view.ts'
import fs from 'node:fs'
import path from 'node:path'
import {
  inspectTemplate,
  createProject,
  copyProfile,
  rememberProfile,
} from '../../packages/core/new-project.ts'
import { landscapeIssues, playerStart } from '../../packages/core/landscape-check.ts'
import { saveHistory, previewRestore, restore } from '../../packages/core/backups.ts'
import { forgetDraft, recovery, resume, writeCheckpoint } from '../../packages/core/recovery.ts'
import { gitChanges, gitDiff } from '../../packages/core/git.ts'
import { watchProject, mergeInputs } from '../../packages/core/shared.ts'
import { extensions, installExtension, editExtension } from '../../packages/core/extensions.ts'
import type { Project } from '../../packages/core/api.ts'
import { prefabLibrary } from '../../packages/core/prefab-library.ts'
import {
  previewRelease,
  stageRelease,
  switchRelease,
  readiness,
  type ReleaseFolders,
  type ReleaseReview,
  type ReleaseAction,
} from '../../packages/packer/releases.ts'
import { reviewGame, exportGame } from '../../packages/packer/game.ts'
import { fullBuild } from '../../packages/packer/full.ts'
import { parentPort, workerData } from 'node:worker_threads'
import { MapTransfer } from '../../packages/core/transfer.ts'
import { Workspace } from '../../packages/core/project.ts'
import { pickedAsset } from '../../packages/core/media.ts'
import { scanCache } from '../../packages/cache/scan.ts'
import { LegacyCopy } from '../../packages/cache/copy.ts'
import { DiskCache } from '../../packages/cache/disk.ts'
import { applyDraft, PlayInputs, removeStage } from './play-build.ts'
const library = new AssetLibrary(workerData.userData, workerData.temporary, __dirname)
let ws: Workspace
let transfer: MapTransfer | undefined
let cache: DiskCache
let cacheCopy: LegacyCopy | undefined
let previous: string | undefined
let world: PlayInputs | undefined
const backups = path.join(workerData.userData, 'saves.sqlite')
const inspectors = path.join(workerData.userData, 'extensions')
// Only inspect the bundled local runtime. Never import code from Content.
function runtimeLogin() {
  try {
    return playerStart(fs.readFileSync(path.join(__dirname, 'runtime/engine/entity/Player.js'), 'utf8'))
  } catch {
    return
  }
}
const login = runtimeLogin()
let watcher: ReturnType<typeof watchProject> | undefined
let reviewed: number | undefined
let landscape = false
let game: { stage: string; review: ReturnType<typeof reviewGame> } | undefined
function discardGame() {
  if (game) removeStage(game.stage, workerData.temporary)
  game = undefined
}
let releaseFolders: ReleaseFolders = { installation: '', operator: '', releases: '' }
let releaseReview: ReleaseReview | undefined
function forgetRelease() {
  if (releaseReview?.build) removeStage(releaseReview.build, workerData.temporary)
  releaseReview = undefined
}
function closeReleases() {
  forgetRelease()
  releaseFolders = { installation: '', operator: '', releases: '' }
}
async function compileExport(signal?: AbortSignal) {
  if (ws.revision !== 289) throw Error('Game export requires revision 289.')
  const result = await fullBuild(ws.root, workerData.temporary, __dirname, ws.revision, undefined, {
    signal,
    prepare(copy) {
      if (landscape) {
        const issues = landscapeIssues(copy, undefined, login)
        if (issues.length) throw Error(issues[0] + ' Check project diagnostics before exporting.')
      }
    },
  })
  return result.output!
}
async function release(action: ReleaseAction, signal?: AbortSignal) {
  if (ws.revision !== 289) throw Error('Server releases require revision 289.')
  const env = {
    ...releaseFolders,
    dist: __dirname,
    excluded: [ws.root, workerData.userData, workerData.temporary, __dirname],
  }
  if (action.kind === 'preview' || action.kind === 'inspect' || action.kind === 'select') {
    forgetRelease()
    if (action.kind === 'preview') {
      previewRelease(env)
      const build = await compileExport(signal)
      try {
        releaseReview = previewRelease(env, { build })
      } catch (e) {
        removeStage(build, workerData.temporary)
        throw e
      }
    } else releaseReview = previewRelease(env, action.kind === 'select' ? { id: action.id } : undefined)
  } else {
    if (!('reviewId' in action) || !releaseReview || releaseReview.status.reviewId !== action.reviewId)
      throw Error('Review the release again.')
    const probe = readiness(__dirname, workerData.temporary, signal)
    let next: ReleaseReview
    if (action.kind === 'stage') next = await stageRelease(releaseReview, probe)
    else if (action.kind === 'activate' || action.kind === 'rollback')
      next = await switchRelease(releaseReview, action.kind === 'rollback', probe)
    else throw Error('Unknown release operation.')
    forgetRelease()
    releaseReview = next
  }
  return releaseReview.status
}
function activate(next: Workspace, project: Project) {
  if (ws?.root !== next.root || ws.revision !== next.revision) {
    previous = undefined
    world = undefined
  }
  discardGame()
  library.close()
  transfer = undefined
  closeReleases()
  watcher?.close()
  ws?.index.close()
  reviewed = undefined
  ws = next
  landscape = !!project.playIssues
  watcher = watchProject(ws, (changes) => parentPort!.postMessage({ changes }))
  return project
}
const builds = new Map<number, AbortController>()
// Keep project swaps and reviewed writes ordered across asynchronous PNG decoding.
let queue = Promise.resolve()
parentPort!.on('message', (request) => {
  if (request.op === 'cancel') {
    for (const [id, job] of builds) if (!request.arg || id === request.arg) job.abort()
    return
  }
  if (
    [
      'playBuild',
      'reloadBuild',
      'build',
      'previewGame',
      'release',
      'createProject',
      'pickLibrary',
      'scanLibrary',
      'convertAssets',
      'reviewAssets',
      'applyAssets',
      'scanCache',
      'previewCacheCopy',
      'exportCacheCopy',
    ].includes(request.op)
  )
    builds.set(request.id, new AbortController())
  queue = queue.then(() => processRequest(request))
})
async function processRequest({ id, op, arg }: { id: number; op: string; arg: any }) {
  try {
    let value
    const signal = builds.get(id)?.signal
    if (op !== 'scanCache') signal?.throwIfAborted()
    const progress = new Progress(signal, (library) => parentPort!.postMessage({ library }))
    switch (op) {
      case 'pickLibrary': {
        const file =
          arg.source === 'project' ? ws?.root : arg.source === 'cache' ? cache?.info.root : arg.file
        if (!file) throw Error('Choose a project or cache first.')
        value = await library.open(
          arg.source,
          arg.mode,
          file,
          ws,
          progress,
          arg.source === 'folder' ? copyProfile(workerData.userData, file) : undefined,
        )
        break
      }
      case 'closeLibrary':
        library.close(arg)
        break
      case 'pickKeys':
        value = library.pickKeys(arg.id, arg.file)
        break
      case 'installNames':
        value = library.install(arg.id, arg.file, arg.profile)
        break
      case 'scanLibrary':
        await library.scan(arg.id, arg.profile, progress)
        break
      case 'libraryPage':
        value = library.selection(arg.id).page(arg.filter, arg.offset)
        break
      case 'libraryTargets': {
        const { comparison } = library.selection(arg.id)
        value = comparison.candidates(comparison.get(arg.key), arg.query)
        break
      }
      case 'assetDetail':
        value = await detail(library.selection(arg.id), arg.key, arg.target, arg.subject)
        break
      case 'identifyAsset':
        library.identify(arg.id, arg.key, arg.name)
        break
      case 'chooseAssets':
        library.choose(arg.id, arg.change)
        break
      case 'convertAssets':
        value = await library.convert(arg.id, arg.request, progress)
        break
      case 'reviewAssets':
        value = await library.review(arg, progress)
        break
      case 'reviewFiles':
        value = library.files(arg.id, arg.offset, arg.query)
        break
      case 'applyAssets':
        value = await library.apply(arg, ws, backups, progress)
        previous = undefined
        world = undefined
        try {
          rememberProfile(workerData.userData, ws)
        } catch (e) {
          console.warn('Imported files but could not record the project revision.', e)
        }
        break
      case 'shutdown':
        library.shutdown()
        watcher?.close()
        ws?.index.close()
        break
      case 'pickTransfer':
        transfer = new MapTransfer(ws, arg, copyProfile(workerData.userData, arg))
        value = transfer.source
        break
      case 'closeTransfer':
        transfer = undefined
        break
      case 'matchTransfer':
      case 'previewTransfer':
      case 'saveTransfer': {
        if (!transfer) throw Error('Choose a transfer source first.')
        if (op === 'matchTransfer') value = transfer.compare(arg.from, arg.to)
        else if (op === 'previewTransfer') value = transfer.preview(arg.id, arg.choices, workerData.temporary)
        else {
          const saved = transfer.save(arg)
          watcher?.saved([saved.patch])
          transfer = undefined
          value = saved.name
        }
        break
      }
      case 'pickTemplate':
        value = inspectTemplate(arg, copyProfile(workerData.userData, arg))
        break
      case 'createProject': {
        const { workspace, project } = await createProject(arg.template, arg.parent, arg.options, signal, {
          backups,
          login,
        })
        try {
          rememberProfile(workerData.userData, workspace)
        } catch {
          project.diagnostics.unshift(
            'Could not remember the copied source profile. Check the revision when reopening.',
          )
        }
        value = activate(workspace, project)
        break
      }
      case 'saveHistory':
        value = saveHistory(backups, ws)
        break
      case 'previewRestore':
        if (arg.file !== undefined) {
          if (typeof arg.file !== 'string' || !Number.isSafeInteger(arg.id) || reviewed !== arg.id)
            throw Error('Review this restore point again.')
          value = previewRestore(backups, ws, arg.id, arg.file)
          break
        }
        reviewed = undefined
        value = previewRestore(backups, ws, arg.id)
        reviewed = arg.id
        break
      case 'restore':
        if (!Number.isSafeInteger(arg) || reviewed !== arg) throw Error('Review this restore point again.')
        reviewed = undefined
        restore(backups, ws, arg)
        try {
          rememberProfile(workerData.userData, ws)
        } catch (e) {
          console.warn('Restored files but could not record the project revision.', e)
        }
        world = undefined
        previous = undefined
        break
      case 'checkpoint':
        writeCheckpoint(workerData.userData, ws, arg)
        break
      case 'recovery':
        value = recovery(workerData.userData, ws)
        break
      case 'resume':
        value = resume(workerData.userData, ws, arg)
        break
      case 'discardDraft':
        forgetDraft(workerData.userData, ws, arg)
        break
      case 'gitChanges':
        value = gitChanges(ws.root)
        break
      case 'gitDiff':
        value = gitDiff(ws.root, arg)
        break
      case 'mergeInputs':
        value = mergeInputs(ws, arg)
        break
      case 'extensions':
        value = extensions(inspectors)
        break
      case 'installExtension':
        value = installExtension(inspectors, arg, ws.revision)
        break
      case 'editExtension':
        value = editExtension(inspectors, arg)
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
            async prepare(copy) {
              if (draft) await applyDraft(ws, copy, draft)
              if (landscape) {
                const issues = landscapeIssues(copy, undefined, login)
                if (issues.length) throw Error(issues[0] + ' Check project diagnostics before Play.')
              }
              if (!draft) world = new PlayInputs(arg.session, copy)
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
      case 'pickCacheSource':
        cacheCopy = new LegacyCopy(arg)
        value = cacheCopy.source
        break
      case 'previewCacheCopy':
      case 'exportCacheCopy':
        if (!cacheCopy) throw Error('Choose a legacy cache first.')
        value =
          op === 'previewCacheCopy'
            ? await cacheCopy.preview(arg.archive, arg.group, arg.file, signal)
            : await cacheCopy.export(arg.id, arg.destination, signal)
        break
      case 'closeCacheCopy':
        cacheCopy = undefined
        break
      case 'cacheOpen':
        cache = new DiskCache(arg)
        value = cache.info
        break
      case 'groups':
        value = cache.groups(arg)
        break
      case 'inspect':
        value = cache.inspect(arg[0], arg[1], arg[2])
        break
      case 'scanCache':
        value = await scanCache(cache, arg.archives, arg.profile, signal, (progress) =>
          parentPort!.postMessage({ progress }),
        )
        break
      case 'open': {
        const next = new Workspace(
          arg.root,
          arg.revision ?? copyProfile(workerData.userData, arg.root),
          backups,
        )
        try {
          value = next.project(login)
        } catch (e) {
          next.index.close()
          throw e
        }
        activate(next, value)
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
      case 'readHud':
        value = ws.readHud()
        break
      case 'previewHud':
        value = await ws.previewHud(arg)
        break
      case 'saveHud':
        value = await ws.saveHud(arg)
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
        watcher?.saved(Array.isArray(arg) ? arg : [arg])
        try {
          forgetDraft(workerData.userData, ws)
        } catch (error) {
          // The Content transaction has already committed. A stale checkpoint
          // is still subject to baseline checks on the next open.
          console.warn('Could not clear saved draft', error)
        }
        break
      case 'find':
        value = ws.find(arg)
        break
      case 'pickRelease': {
        if (!Object.hasOwn(releaseFolders, arg.field)) throw Error('Unknown release folder.')
        forgetRelease()
        value = releaseFolders[arg.field as keyof ReleaseFolders] = arg.folder
        break
      }
      case 'release':
        value = await release(arg, signal)
        break
      case 'closeReleases':
        closeReleases()
        break
      case 'previewGame': {
        discardGame()
        const stage = await compileExport(signal)
        try {
          game = { stage, review: reviewGame(stage, __dirname) }
          value = game.review.manifest
        } catch (e) {
          removeStage(stage, workerData.temporary)
          throw e
        }
        break
      }
      case 'discardGame':
        if (game && game.review.manifest.id === arg) discardGame()
        break
      case 'exportGame':
        if (!game || game.review.manifest.id !== arg.id) throw Error('Review the export again.')
        value = exportGame(game.review, arg.destination, [
          ws.root,
          workerData.output,
          workerData.temporary,
          __dirname,
        ])
        discardGame()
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
    const cancelled = op === 'createProject' && builds.get(id)?.signal.aborted
    parentPort!.postMessage({ id, error: cancelled ? 'Project creation cancelled.' : (e as Error).message })
  } finally {
    builds.delete(id)
  }
}
