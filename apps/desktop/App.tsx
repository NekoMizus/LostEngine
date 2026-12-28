import { activities, type Activity } from '../../packages/core/gameplay.ts'
import { artTools, type ArtTool } from '../../packages/core/art.ts'
import { findRoute } from '../../packages/core/route.ts'
import { buildCollisionIndex } from '../../packages/core/collision.ts'
import { projectRoom } from '../../packages/core/room.ts'
import type { Patch } from '../../packages/core/api.ts'
import { ScriptDialog, SourceEditor } from '../../packages/editors/source.tsx'
import { connectProjects, newProject } from '../../packages/core/team.ts'
import { DebugStop, PlayPanel, TestButton, reloadScripts } from '../../packages/editors/playtest.tsx'
import { sessionChanged, showPlay, usePlay } from '../../packages/core/play-session.ts'
import { CacheBrowser } from '../../packages/editors/cache.tsx'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { structuredPatch } from 'diff'
import {
  Play,
  VolumeX,
  FolderOpen,
  FolderPlus,
  Undo2,
  Redo2,
  Save,
  Package,
  Move,
  MousePointer2,
  SquareDashed,
  House,
  RotateCw,
  PlusSquare,
  Grid2x2,
  Layers,
  Brush,
  Pipette,
  ChevronDown,
  TriangleAlert,
  X,
  Folder,
  Info,
  LoaderCircle,
  HelpCircle,
} from 'lucide-react'
import '@fontsource-variable/inter'
import '../../packages/ui/studio.css'
import '../../packages/ui/team.css'
import { Assets } from '../../packages/renderer/assets.ts'
import { AssetContext, IconButton } from '../../packages/ui/widgets.tsx'
import {
  useStudio,
  openLibrary,
  closeLibrary,
  openArt,
  closeArt,
  closeQuest,
  designGameplay,
  cancelPending,
  startSculpt,
  startArea,
  startRoom,
  startDungeon,
  startBiome,
  captureStamp,
  pasteArea,
  activateLayer,
  copyGroup,
  pasteTool,
  set,
  get,
  open,
  play,
  playDraft,
  save,
  review,
  discard,
  dirty,
  rotate,
  undo,
  remove,
  build,
  previewGame,
  ready,
  task,
  report,
  notice,
  toggle,
  selected,
  transform,
  type Tool,
} from '../../packages/core/store.ts'
import { World } from '../../packages/editors/world.tsx'
import { Outliner, Inspector, Browser } from '../../packages/editors/panels.tsx'
import { label } from '../../packages/formats/definitions.ts'

function Logo() {
  return (
    <div className="logo">
      <svg width="27" height="28" viewBox="0 0 30 30" fill="none" aria-hidden="true">
        <path fill="#ffc478" d="M2 8.5 15 1l12.9 7.5-6 3.5L15 8l-7 4z" />
        <path fill="#ff9244" d="M2 10.8 8 14.3v4.3l7 4 7-4v-4.3l6-3.5v11L15 29 2 21.8z" />
        <path fill="#ffae5a" d="m10 13.3 5-2.9 5 2.9-5 3z" />
        <path fill="#d96726" d="m10 15.2 5 3 5-3v2.7l-5 2.8-5-2.8z" />
      </svg>
      LostEngine
    </div>
  )
}
// The worker needs each allocation in order. Review the final text once per file.
function reviewFiles(patches: Patch[]) {
  const files = new Map<string, Patch & { allocations: NonNullable<Patch['allocate']>[] }>()
  for (const patch of patches) {
    const file = files.get(patch.file) ?? { ...patch, allocations: [] }
    file.after = patch.after
    if (patch.allocate) file.allocations.push(patch.allocate)
    files.set(patch.file, file)
  }
  return [...files.values()]
}
// Replacing a whole square or a long pack can make a line diff quadratic.
// Keep both versions available when the edit distance exceeds the budget.
function TextChanges({ before, after }: Patch) {
  const patch = useMemo(
    () => structuredPatch('', '', before, after, '', '', { context: 2, maxEditLength: 1200, timeout: 160 }),
    [before, after],
  )
  if (!patch)
    return (
      <>
        {before && (
          <>
            <p>Current text</p>
            <pre className="del">{before}</pre>
          </>
        )}
        {after && (
          <>
            <p>Proposed text</p>
            <pre className="add">{after}</pre>
          </>
        )}
      </>
    )
  return patch.hunks.map((h, i) => (
    <div key={i}>
      <code>@@ line {h.oldStart}</code>
      {h.lines.map((l, j) => (
        <pre key={j} className={l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : ''}>
          {l}
        </pre>
      ))}
    </div>
  ))
}
function diff(patches: Patch[]) {
  return (
    <div className="diff">
      {reviewFiles(patches).map((patch) => (
        <div key={patch.file}>
          <code>
            {patch.create && 'New file · '}
            {patch.file}
          </code>
          {patch.create && !patch.after && <p>Empty file</p>}
          {patch.allocations.map(({ id, symbol }) => (
            <p key={id}>
              Also append{' '}
              <code>
                {id}={symbol}
              </code>{' '}
              to pack/{patch.file.split('.').at(-1)}.pack
            </p>
          ))}
          <TextChanges {...patch} />
        </div>
      ))}
    </div>
  )
}
const projectPanels = {
  newProject: 'New project',
  transfer: 'Transfer map square',
  cacheCopy: 'Export cache copy',
  history: 'Save history',
  recover: 'Recover map draft',
  git: 'Git Changes',
  shared: 'Shared edits',
  extensions: 'Extensions',
  releases: 'Server releases',
}
const Library = lazy(() => import('../../packages/editors/import/library.tsx'))
const Projects = lazy(() => import('../../packages/editors/projects.tsx'))
function Modal() {
  const { panel, review, result, project, activity, art, artReview, busy, library, publishing } = useStudio()
  if (!panel) return null
  const title = {
    ...projectPanels,
    review: 'Review changes',
    art: artReview ? 'Review asset' : art?.link ? 'Link a definition copy' : 'Art & audio',
    hud: 'HUD Designer',
    gameplay: activity ? activities[activity] : 'Gameplay',
    quest: 'Quest designer',
    square: 'Create square',
    island: 'Generate Island',
    dungeon: 'Generate Dungeon',
    biome: 'Generate Biome',
    source: 'Source editor',
    script: 'New script',
    help: 'Viewport controls',
    game: 'Export local game',
    build: result?.full ? 'Project build complete' : 'Map build complete',
    problems: 'Project diagnostics',
    open: 'Open project',
    cache: 'Cache browser',
    library: library?.mode === 'import' ? 'Import assets' : 'Asset viewer',
  }[panel]
  const editingSource = panel === 'source' || (panel === 'review' && review?.kind === 'source')
  function close() {
    if (panel === 'library') return closeLibrary()
    if (panel === 'art') return closeArt()
    if (panel === 'quest') return closeQuest()
    if (panel === 'shared' && review) return set({ panel: 'review' })
    set({ panel: editingSource ? 'source' : null, review: undefined })
  }
  return (
    <div className="scrim" inert={!!busy}>
      <div className={'modal ' + panel} role="dialog" aria-label={title} aria-modal="true" tabIndex={-1}>
        <header>
          {title}
          {panel !== 'source' && panel !== 'recover' && (
            <IconButton title="Close" disabled={publishing} click={close}>
              <X />
            </IconButton>
          )}
        </header>
        <Suspense>
          {Object.hasOwn(projectPanels, panel) && <Projects close={close} diff={diff} />}
          {panel === 'library' && library && <Library options={library} diff={diff} />}
          {panel === 'art' && project && art && (
            <ArtEditor project={project} selection={art} review={artReview} diff={diff} />
          )}
          {panel === 'hud' && project && <HudDesigner project={project} diff={diff} />}
          {panel === 'gameplay' && project && activity && (
            <GameplayEditor project={project} activity={activity} diff={diff} />
          )}
          {panel === 'quest' && project && <QuestEditor project={project} diff={diff} />}
          {panel === 'square' && project && <SquareEditor project={project} close={close} />}
          {panel === 'island' && <IslandEditor />}
          {panel === 'dungeon' && <DungeonEditor />}
          {panel === 'biome' && <BiomeEditor />}
        </Suspense>
        {panel === 'script' && <ScriptDialog close={close} />}
        {panel === 'review' && review && (
          <>
            {diff(review.patches)}
            <footer>
              <button className="danger" onClick={discard}>
                {review.patches.length > 1 && review.patches.some((p) => p.create)
                  ? 'Discard all changes'
                  : 'Discard changes'}
              </button>
              {review.kind === 'maps' && (
                <button onClick={() => set({ panel: 'shared', error: '' })}>Review merge</button>
              )}
              <button className="right" onClick={close}>
                Cancel
              </button>
              {project?.canPlay && (
                <button title="Test this review muted, without saving" onClick={() => playDraft()}>
                  Play draft
                </button>
              )}
              <button className="primary" onClick={save}>
                <Save />
                {review.patches.length > 1 ? 'Save all changes' : 'Save file'}
              </button>
            </footer>
          </>
        )}
        {editingSource && (
          <div className={panel === 'source' ? 'sourceBody' : 'hidden'}>
            <SourceEditor />
          </div>
        )}
        {(panel === 'cache' || (panel === 'library' && library?.fromCache)) && (
          <div className="cacheHost" hidden={panel !== 'cache'}>
            <CacheBrowser />
          </div>
        )}
        {panel === 'game' && <GameExport close={close} />}
        {panel === 'build' && result && (
          <>
            <p>
              {result.squares} squares · {result.streams.toLocaleString()} streams ·{' '}
              {result.bytes.toLocaleString()} bytes
            </p>
            {result.full ? (
              <p>
                Built client cache and server data in data/pack. Verified {result.verified} map streams
                against LostEngine. See build.log for compiler output.
              </p>
            ) : (
              <p>
                Exported the server map store, individual streams and a CRC manifest. Profiles from 244 onward
                include compressed client maps.
              </p>
            )}
            <code className="filepath">{result.output}</code>
            <footer>
              <button onClick={close}>Close</button>
              <button className="primary" onClick={() => window.studio.reveal()}>
                <Folder />
                Show files
              </button>
            </footer>
          </>
        )}
        {panel === 'help' && (
          <div className="helpList">
            {[
              ['Room', 'Drag a rectangle, then click a wall for the opening'],
              ['Left drag', 'Area selection, brush stroke or pan · Middle drag pans'],
              ['Shift + click', 'Toggle scenery in selection'],
              ['Ctrl C / Ctrl V', 'Copy / paste scenery or an Area · Click to stamp'],
              ['I', 'Sample scenery or Alt+click a floor'],
              ['Right drag', 'Orbit'],
              ['Right click', 'Actions on the active plane'],
              ['Layer name / eye', 'Choose tool / toggle visibility'],
              ['Collision', 'Preview routes, inspect edges or paint terrain blocks'],
              ['Scroll', 'Zoom'],
              ['W A S D', 'Pan · Shift for larger steps'],
              ['Alt + click', 'Select terrain beneath scenery'],
              ['F', 'Frame selection'],
              ['V / M / R', 'Select / Move to tile / Rotate 90°'],
              ['[ / ]', 'Rotate selection or preview'],
              ['Arrow keys', 'Nudge placement'],
              ['Delete', 'Remove placement'],
              ['G', 'Toggle grid'],
              ['Escape', 'Return to selection'],
              ['Ctrl Z / Ctrl Shift Z', 'Undo / Redo'],
              ['Ctrl S', 'Review and save'],
              ['Ctrl O', 'Open Content folder'],
            ].map(([k, v]) => (
              <div key={k}>
                <kbd>{k}</kbd>
                {v}
              </div>
            ))}
          </div>
        )}
        {panel === 'problems' && (
          <div className="problemsList">
            <strong>Revision {project?.revision} · Runtime</strong>
            <p>Compile · {project?.canCompile ? 'Ready' : project?.compileReason}</p>
            <p>Play · {project?.canPlay ? 'Ready' : project?.playReason}</p>
            <strong>Content checks</strong>
            {project?.diagnostics.length ? (
              project.diagnostics.map((s, i) => <p key={i}>{s}</p>)
            ) : (
              <p>No problems found</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function GameExport({ close }: { close: () => void }) {
  const game = useStudio((s) => s.game)!
  const [destination, done] = useState('')
  const [filter, search] = useState('')
  useEffect(
    () => () => {
      void window.studio.discardGame(game.id).catch(report)
    },
    [game.id],
  )
  const files = game.files.filter((entry) => entry.file.toLowerCase().includes(filter.toLowerCase()))
  return destination ? (
    <>
      <p>Verified {game.files.length} files. Follow START.txt to launch and stop your game.</p>
      <code className="filepath">{destination}</code>
      <footer>
        <button onClick={close}>Done</button>
      </footer>
    </>
  ) : (
    <>
      <strong>Revision 289 · Linux x64 · Node.js 24 or newer</strong>
      <p>
        {game.files.length.toLocaleString()} files ·{' '}
        {(game.files.reduce((total, f) => total + f.bytes, 0) / 1048576).toFixed(1)} MiB · Build{' '}
        {game.id.slice(0, 12)}
      </p>
      <p>
        Includes game data, runtime, dependencies, instructions and notices. Supply the trusted client, page
        template and matching private key separately. Local play only.
      </p>
      <input
        aria-label="Filter export files"
        placeholder="Filter export files"
        value={filter}
        onChange={(e) => search(e.target.value)}
      />
      <div className="diff">
        {files.map(({ file, bytes, sha256 }) => (
          <div key={file} title={'SHA-256 ' + sha256}>
            {file} · {bytes.toLocaleString()} B
          </div>
        ))}
        {!files.length && 'No matching files'}
      </div>
      <footer>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          onClick={() =>
            task('Copying and verifying the game', async () => {
              const folder = await window.studio.exportGame(game.id)
              if (folder) done(folder)
            })
          }
        >
          Export to new folder
        </button>
      </footer>
    </>
  )
}

function Menu() {
  const [menu, show] = useState('')
  const s = useStudio()
  const maps = !!s.map
  const session = usePlay((view) => view.status)
  const groups: Record<string, [string, () => unknown, boolean?][]> = {
    File: [
      ['New project', newProject],
      ['Asset viewer', () => openLibrary({ mode: 'browse' })],
      ['Import assets', () => openLibrary({ mode: 'import' }), !!s.project],
      ['Browse cache', () => set({ panel: 'cache' })],
      ['Export cache copy', () => set({ panel: 'cacheCopy', error: '' })],
      ['Open Content folder', () => open('choose')],
      ['Transfer map square', () => ready() && set({ panel: 'transfer', error: '' }), maps],
      ['Reload project', () => open('reload'), maps],
      ['Review & save', () => review(), dirty(s)],
      ['Save history', () => set({ panel: 'history', error: '' }), maps],
      ['Git Changes', () => set({ panel: 'git', error: '' }), maps],
      ['Shared edits', () => set({ panel: 'shared', error: '' }), maps],
      ['Extensions', () => set({ panel: 'extensions', error: '' }), maps],
    ],
    Edit: [
      ['Generate Island', () => set({ panel: 'island', error: '' }), maps],
      ['Sculpt terrain', startSculpt, maps],
      ['Build room', startRoom, maps],
      ['Generate Dungeon', startDungeon, maps],
      ['Generate Biome', startBiome, maps],
      ['Undo', () => undo(), !!s.undoStack.length],
      ['Redo', () => undo(true), !!s.redoStack.length],
      ['Copy scenery', copyGroup, !!selected(s)],
      ['Paste scenery', pasteTool, !!s.clipboard.length],
      ['Rotate selection', () => rotate(), !!selected(s)],
      ['Delete placement', remove, !!selected(s)],
    ],
    Gameplay: (Object.keys(activities) as Activity[]).map((kind) => [
      activities[kind] + (s.gameDrafts[kind] ? ' · Draft' : ''),
      () => designGameplay(kind),
      maps && s.project?.revision === 289,
    ]),
    UI: [
      [
        'HUD Designer' + (s.hudDraft ? ' · Draft' : ''),
        () => ready() && set({ panel: 'hud', error: '', message: '' }),
        maps,
      ],
    ],
    Art: (Object.keys(artTools) as ArtTool[]).map((tool) => [
      artTools[tool],
      () => openArt({ tool }),
      maps && s.project?.revision === 289,
    ]),
    View: [
      ['Frame selection', () => set({ focus: { ...s.selection } }), maps],
      ['Reset camera', () => set({ focus: { ...s.selection, reset: true } }), maps],
      ['Toggle grid', () => toggle('Grid'), maps],
      ['Diagnostics', () => set({ panel: 'problems' }), maps],
    ],
    Build: [
      ['Pack current square', () => build(false), maps],
      ['Pack all maps', () => build(true), maps],
      ['Runtime status', () => set({ panel: 'problems' }), maps],
      ['Compile project · ' + (s.project?.revision ?? '—'), () => build('full'), !!s.project?.canCompile],
      ['Clean compile', () => build('clean'), !!s.project?.canCompile],
      [
        'Export local game',
        previewGame,
        !!s.project?.canCompile && s.project.revision === 289 && !s.project.playIssues?.length,
      ],
      [
        'Server releases',
        () => ready() && set({ panel: 'releases', error: '' }),
        !!s.project?.canCompile && s.project.revision === 289,
      ],
      ['Playtest', play, !!s.project?.canPlay],
      ['Play muted', () => play(true), !!s.project?.canPlay],
      ['Play draft', () => playDraft(), !!s.project?.canPlay && dirty(s) && !s.pending],
      ['Playtest tools', () => showPlay({ open: true }), !!s.project?.canPlay],
      [
        'Reload scripts',
        () => reloadScripts(session!.id),
        !!session && !session.draft && !session.debug && !session.unavailable,
      ],
    ],
    Help: [['Viewport controls', () => set({ panel: 'help' })]],
  }
  return (
    <nav
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show('')
      }}
    >
      {Object.entries(groups).map(([name, options]) => (
        <div className="menu" key={name}>
          <button onClick={() => show(menu === name ? '' : name)}>{name}</button>
          {menu === name && (
            <div className="dropdown">
              {options.map(([title, action, on]) => (
                <button
                  key={title}
                  disabled={on === false}
                  onClick={() => {
                    show('')
                    action()
                  }}
                >
                  {title}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  )
}
const tools = [
  ['Select', MousePointer2],
  ['Area', SquareDashed],
  ['Room', House],
  ['Move', Move],
  ['Rotate', RotateCw],
  ['Place', PlusSquare],
  ['Paint', Brush],
  ['Sample', Pipette],
] as const
function selectTool(name: Tool) {
  const s = get()
  if (name === 'Area') return startArea()
  if (name === 'Room') return startRoom()
  if (name === 'Move' && s.tool === 'Area') return captureStamp(true)
  if (name === 'Move' && !selected(s)) {
    notice('Select scenery first, then choose Move.')
    return
  }
  if (name === 'Paint' || name === 'Place') {
    activateLayer(name === 'Paint' ? 'Terrain' : s.placeLayer)
    if (!get().brush) notice('Choose an asset to use with this tool.')
    return
  }
  if ((name === 'Move' || name === 'Rotate') && !s.layers.has('Scenery')) toggle('Scenery')
  set({ angle: 0, tool: name, selected: undefined })
}
function Toolbar({ blocked }: { blocked: boolean }) {
  const s = useStudio()
  const playUnavailable = s.project?.canPlay
    ? undefined
    : (s.project?.compileReason ?? s.project?.playReason ?? 'Open Content to check Play availability')
  return (
    <div className="toolbar" inert={blocked}>
      <IconButton title="Undo (Ctrl Z)" disabled={!s.undoStack.length} click={() => undo()}>
        <Undo2 />
      </IconButton>
      <IconButton title="Redo (Ctrl Shift Z)" disabled={!s.redoStack.length} click={() => undo(true)}>
        <Redo2 />
      </IconButton>
      <i />
      {tools.map(([name, Icon]) => (
        <button key={name} className={s.tool === name ? 'active' : ''} onClick={() => selectTool(name)}>
          <Icon />
          {name}
        </button>
      ))}
      <i />
      <IconButton title="Grid (G)" active={s.layers.has('Grid')} click={() => toggle('Grid')}>
        <Grid2x2 />
      </IconButton>
      <IconButton
        title="Show upper levels"
        active={s.layers.has('Upper levels')}
        click={() => toggle('Upper levels')}
      >
        <Layers />
      </IconButton>
      <div className="right" />
      <label className="plane">
        <Layers />
        <select
          aria-label="Active plane"
          value={s.selection.level}
          onChange={(e) => {
            const level = +e.target.value
            if (s.layers.has('Upper levels')) toggle('Upper levels')
            set({
              selection: { ...s.selection, line: undefined, extras: undefined, level },
              ...(s.tool === 'Sculpt' && level ? { tool: 'Select' as const } : {}),
              selected: undefined,
            })
          }}
        >
          {[0, 1, 2, 3].map((n) => (
            <option key={n} value={n}>
              Plane {n}
            </option>
          ))}
        </select>
      </label>
      <i />
      <button
        disabled={!s.project?.canPlay}
        title={playUnavailable ?? 'Playtest'}
        className="play"
        onClick={() => play()}
      >
        <Play />
        Play
      </button>
      <button
        disabled={!s.project?.canPlay}
        title={playUnavailable ?? 'Play muted'}
        aria-label="Play muted"
        onClick={() => play(true)}
      >
        <VolumeX />
        <span className="playMutedLabel">Play muted</span>
      </button>
      {s.project?.canPlay && dirty(s) && (
        <button
          disabled={!!s.pending}
          className="draftButton"
          title="Test all pending changes muted"
          onClick={() => playDraft()}
        >
          Play draft
        </button>
      )}
      {s.project?.canPlay && <TestButton />}
      <button className="primary" onClick={() => build()}>
        <Package />
        Pack map
      </button>
    </div>
  )
}
function Split({ name, flip = false }: { name: string; flip?: boolean }) {
  return (
    <div
      className={'split ' + name}
      onPointerDown={(e) => {
        const parent = e.currentTarget.parentElement!,
          vertical = name === 'bottom'
        const start = vertical ? e.clientY : e.clientX,
          initial = parseFloat(getComputedStyle(parent).getPropertyValue('--' + name))
        const onmove = (ev: PointerEvent) => {
          const delta = (vertical ? ev.clientY : ev.clientX) - start
          const size = Math.min(
            vertical ? Math.min(400, innerHeight * 0.38) : innerWidth * 0.28,
            Math.max(vertical ? 135 : 185, initial + (flip ? -delta : delta)),
          )
          parent.style.setProperty('--' + name, size + 'px')
          localStorage.setItem(name, String(size))
        }
        window.addEventListener('pointermove', onmove)
        window.addEventListener('pointerup', () => window.removeEventListener('pointermove', onmove), {
          once: true,
        })
      }}
    />
  )
}
const HudDesigner = lazy(() => import('../../packages/editors/hud.tsx'))
const GameplayEditor = lazy(() => import('../../packages/editors/gameplay.tsx'))
const ArtEditor = lazy(() => import('../../packages/editors/art.tsx'))
const QuestEditor = lazy(() =>
  import('../../packages/editors/quest.tsx').then((m) => ({ default: m.QuestEditor })),
)
const SquareEditor = lazy(() =>
  import('../../packages/editors/square.tsx').then((m) => ({ default: m.SquareEditor })),
)
const IslandEditor = lazy(() =>
  import('../../packages/editors/island.tsx').then((m) => ({ default: m.IslandEditor })),
)
const BiomeEditor = lazy(() => import('../../packages/editors/biome.tsx'))
const DungeonEditor = lazy(() => import('../../packages/editors/dungeon.tsx'))
const RouteInspector = lazy(() => import('../../packages/editors/route.tsx'))
const CollisionInspector = lazy(() => import('../../packages/editors/collision.tsx'))
const RoomInspector = lazy(() => import('../../packages/editors/room.tsx'))

function Workspace({ blocked }: { blocked: boolean }) {
  const testing = usePlay((s) => s.open)
  const {
    project,
    external,
    selection,
    map,
    brush,
    tool,
    room,
    region,
    layers,
    collisionMode,
    collisionPreview,
    route,
    routeOptions,
  } = useStudio()
  const square = region[map]
  const plan = useMemo(
    () => room && projectRoom(square, map, selection.level, room),
    [square, map, selection.level, room],
  )
  const assets = useMemo(() => new Assets(project!), [project])
  const visible = layers.has('Collision')
  const collision = useMemo(
    () => (visible ? buildCollisionIndex(region, assets, selection.level) : undefined),
    [visible, region, assets, selection.level],
  )
  const result = useMemo(
    () =>
      collision && route?.end && route.start.level === collision.level
        ? findRoute(collision, route.start, route.end, routeOptions)
        : undefined,
    [collision, route, routeOptions],
  )
  const projected = useMemo(
    () =>
      collisionPreview && collision
        ? buildCollisionIndex(
            { ...region, [collisionPreview.map]: collisionPreview.after },
            assets,
            selection.level,
          )
        : collision,
    [collision, collisionPreview, region, assets, selection.level],
  )
  useEffect(() => {
    assets.ready.catch(report)
    return () => assets.dispose()
  }, [assets])
  return (
    <AssetContext.Provider value={assets}>
      <Toolbar blocked={blocked} />
      <div
        className={'workspace' + (testing ? ' testing' : '')}
        inert={blocked}
        ref={(el) => {
          if (el)
            for (const name of ['left', 'bottom', 'right']) {
              const val = Number(localStorage.getItem(name))
              if (val > 0)
                el.style.setProperty(
                  '--' + name,
                  Math.min(val, innerWidth * 0.28, name === 'bottom' ? innerHeight * 0.38 : 400) + 'px',
                )
            }
        }}
      >
        <Outliner />
        <Split name="left" />
        <World roomPlan={plan} collision={projected} result={result} />
        <Split name="right" flip />
        {testing && project?.canPlay ? (
          <PlayPanel />
        ) : tool === 'Collision' && collisionMode === 'Route' && collision ? (
          <Suspense fallback={<aside className="inspector" />}>
            <RouteInspector index={collision} result={result} />
          </Suspense>
        ) : tool === 'Collision' && collisionMode === 'Inspect edges' && collision && projected ? (
          <Suspense fallback={<aside className="inspector" />}>
            <CollisionInspector index={collision} projected={projected} />
          </Suspense>
        ) : room && plan ? (
          <Suspense fallback={<aside className="inspector" />}>
            <RoomInspector room={room} plan={plan} />
          </Suspense>
        ) : (
          <Inspector />
        )}
        <Split name="bottom" flip />
        <Browser />
      </div>
      <div className="status" inert={blocked}>
        <span className="dot" />
        Ready
        <i />
        {map}.jm2
        <i />X {selection.x} &nbsp; Z {selection.z} &nbsp; Plane {selection.level}
        {!!external.length && (
          <button className="teamAlert" onClick={() => set({ panel: 'shared', error: '' })}>
            <TriangleAlert />
            Changes on disk · {external.length}
          </button>
        )}
        {!!project?.playIssues?.length && (
          <button className="teamAlert" onClick={() => set({ panel: 'problems', message: '' })}>
            Map only · Check Play
          </button>
        )}
        <span className="right">
          {brush && (tool === 'Place' || tool === 'Paint')
            ? tool + ' · ' + label(brush)
            : 'Legacy ' + project?.revision}
        </span>
        <i />
        <button onClick={() => set({ panel: 'problems' })}>
          <TriangleAlert />
          {project?.diagnostics.length}
        </button>
        <IconButton title="Viewport controls" click={() => set({ panel: 'help' })}>
          <HelpCircle />
        </IconButton>
      </div>
      <Modal />
    </AssetContext.Provider>
  )
}
function activeDialog() {
  return document.querySelector<HTMLElement>('.scrim.busy, .scrim:not([inert]) > .modal')
}

function cycleFocus(e: KeyboardEvent) {
  const dialog = activeDialog()
  if (!dialog || e.defaultPrevented) return
  const controls = [
    ...dialog.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], summary, [tabindex]'),
  ].filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      el.checkVisibility({ visibilityProperty: true }),
  )
  const first = controls[0]
  const last = controls.at(-1)
  const current = document.activeElement
  if (current === dialog || !dialog.contains(current) || current === (e.shiftKey ? first : last) || !first) {
    e.preventDefault()
    const next = (e.shiftKey ? last : first) ?? dialog
    next.focus()
  }
}

function keys(e: KeyboardEvent) {
  const s = get()
  if ((s.panel || s.busy) && e.key === 'Tab') return cycleFocus(e)
  if (s.busy) return
  if (s.panel) {
    if (s.panel === 'library') {
      if (e.key === 'Escape') closeLibrary()
      return
    }
    if (s.panel === 'recover') return
    if (e.key === 'Escape' && s.panel === 'shared' && s.review) return set({ panel: 'review' })
    if (e.key === 'Escape' && s.panel === 'art') return closeArt()
    if (e.key === 'Escape' && s.panel === 'quest') return closeQuest()
    if (e.key === 'Escape' && s.panel !== 'source')
      set({ panel: s.panel === 'review' && s.review?.kind === 'source' ? 'source' : null, review: undefined })
    return
  }
  if (s.spawnDraft && e.key === 'Escape') return set({ spawnDraft: undefined })
  if (s.collisionPreview && e.key === 'Escape') return set({ collisionPreview: undefined })
  if (e.key === 'Escape' && (s.route || (s.tool === 'Collision' && s.collisionMode === 'Route'))) {
    set({ route: undefined })
    cancelPending()
    return selectTool('Select')
  }
  if (s.room && e.key === 'Escape') return selectTool('Select')
  if (
    (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement
  )
    return
  const k = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (k === 's') review()
    if (k === 'c' && !window.getSelection()?.toString()) s.tool === 'Area' ? captureStamp() : copyGroup()
    if (k === 'v') s.tool === 'Area' ? pasteArea() : pasteTool()
    if (k === 'o') void open('choose')
    if (k === 'z' || k === 'y') {
      e.preventDefault()
      undo(e.shiftKey || k === 'y')
    }
    return
  }
  if (!s.map) return
  if (k === 'escape' || k === 'v') {
    cancelPending()
    selectTool('Select')
  }
  if (k === 'i') selectTool('Sample')
  if (k === 'm') selectTool('Move')
  if (k === 'g') toggle('Grid')
  if (s.room || (s.tool === 'Collision' && s.collisionMode === 'Route')) return
  if (k === 'r' || k === ']') rotate()
  if (k === '[') rotate(-1)
  if (s.tool === 'Area') return
  if (k === 'delete') remove()
  const p = selected(s)
  if (p && k.startsWith('arrow')) {
    e.preventDefault()
    transform({
      x: p.x + Number(k === 'arrowright') - Number(k === 'arrowleft'),
      z: p.z + Number(k === 'arrowup') - Number(k === 'arrowdown'),
    })
  }
}
function App() {
  const s = useStudio(),
    changed = dirty(s)
  const blocked = !!s.panel || !!s.busy
  const opener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const dialog = activeDialog()
    if (dialog) {
      if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true })
    } else {
      opener.current?.focus({ preventScroll: true })
      opener.current = null
    }
  }, [s.panel, s.busy])
  useEffect(() => {
    const rememberFocus = useStudio.subscribe((s, prev) => {
      if (!prev.panel && !prev.busy && (s.panel || s.busy) && document.activeElement instanceof HTMLElement)
        opener.current = document.activeElement
    })
    const disconnect = connectProjects()
    const off = window.studio.onPlay((status, error) => {
      sessionChanged(status)
      if (error) report(error)
    })
    void open('default')
    window.addEventListener('keydown', keys)
    return () => {
      rememberFocus()
      disconnect()
      off()
      window.removeEventListener('keydown', keys)
    }
  }, [])
  useEffect(() => {
    window.studio.dirty(
      changed || !!s.sourceDirty || !!s.hudDraft || !!Object.keys(s.gameDrafts).length,
      changed,
    )
  }, [changed, s.sourceDirty, s.hudDraft, s.gameDrafts])
  useEffect(() => {
    if (s.message) {
      const id = setTimeout(() => set({ message: '' }), 4500)
      return () => clearTimeout(id)
    }
  }, [s.message])
  return (
    <>
      <header className="top" inert={blocked}>
        <Logo />
        <i />
        <Menu />
        <button
          className="projectName"
          title={s.project?.root ?? 'Open project'}
          onClick={() => open('choose')}
        >
          <FolderOpen />
          {s.project?.root.split(/[\\/]/).slice(-2).join(' / ') || 'Open project'}
          <ChevronDown />
        </button>
        <button className="save" disabled={!changed} onClick={() => review()}>
          <Save />
          {changed ? 'Review & save' : 'Saved'}
        </button>
      </header>
      {s.map ? (
        <Workspace blocked={blocked} />
      ) : (
        <div className="empty" inert={blocked}>
          {!s.busy && (
            <>
              <Logo />
              <h2>Open a LostCity project</h2>
              <p>Make a copy from a local Content folder or open it to edit in place.</p>
              <button onClick={newProject}>
                <FolderPlus />
                New project
              </button>
              <button className="primary" onClick={() => open('choose')}>
                <FolderOpen />
                Open Content folder
              </button>
              <button onClick={() => openLibrary({ mode: 'browse' })}>
                <Layers />
                Asset viewer
              </button>
            </>
          )}
        </div>
      )}
      {!s.map && <Modal />}
      {s.busy && (
        <div className="scrim busy" tabIndex={-1}>
          <LoaderCircle />
          {s.busy}
          {s.cancelProject && (
            <button onClick={() => window.studio.cancelProject().catch(report)}>Cancel creation</button>
          )}
          {s.cancelCacheCopy && (
            <button onClick={() => window.studio.cancelCacheCopy().catch(report)}>
              Cancel cache operation
            </button>
          )}
          {s.cancelPlay && (
            <button onClick={() => window.studio.cancelPlay().catch(report)}>Cancel playtest</button>
          )}
        </div>
      )}
      {(s.error || s.message) && (
        <div role="status" className={'toast ' + (s.error ? 'error' : '')}>
          {s.error ? <TriangleAlert /> : <Info />}
          {s.error || s.message}
          <IconButton title="Dismiss" click={() => set({ error: '', message: '' })}>
            <X />
          </IconButton>
        </div>
      )}
      <DebugStop />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
