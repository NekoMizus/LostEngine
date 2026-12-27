import { useMemo, useState, type ReactNode } from 'react'
import {
  Music,
  Volume2,
  Boxes,
  Bone,
  Image,
  LayoutPanelLeft,
  FileUp,
  Film,
  Paintbrush,
  Box,
  Save,
} from 'lucide-react'
import { closeArt, openArt, saveArt, source } from '../core/store.ts'
import { artTools, type ArtReview, type ArtSelection, type ArtTool } from '../core/art.ts'
import type { Project, Patch } from '../core/api.ts'
import { label } from '../formats/definitions.ts'
import { ArtList, type ArtProps } from './art-shared.tsx'
import { MeshEditor } from './mesh.tsx'
import { RigEditor } from './rig.tsx'
import { MotionEditor } from './motion.tsx'
import { PixelEditor, PixelReview } from './pixels.tsx'
import { AudioEditor } from './audio.tsx'
import '../ui/art.css'

const tabs = [
  ['import', FileUp, 'Import OBJ'],
  ['mesh', Box, 'Mesh'],
  ['rig', Bone, 'Labels'],
  ['texture', Paintbrush, 'Textures'],
  ['motion', Film, 'Timeline'],
  ['sprite', Image, 'Sprites'],
  ['icon', Boxes, 'Icons'],
  ['layout', LayoutPanelLeft, 'Interfaces'],
  ['synth', Volume2, 'Sounds'],
  ['midi', Music, 'Music'],
] as const

function DefinitionPicker({ project, selection: { link, tool } }: ArtProps) {
  const kind = link ? (link.kind === 'model' ? 'loc' : 'npc') : tool === 'icon' ? 'obj' : 'if'
  const defs = useMemo(() => {
    const all = project.catalog[kind] ?? []
    if (kind === 'if')
      return [...new Map(all.map((d) => [d.file, d])).values()]
        .sort((a, b) => a.file.localeCompare(b.file))
        .map((d) => all.find((a) => a.file === d.file)!)
    if (kind === 'loc')
      return all.filter(
        (d) =>
          d.fields.model &&
          !d.fields.model.includes('\n') &&
          !Object.keys(d.fields).some((k) => /^model\d+$/.test(k)),
      )
    return all
  }, [project, kind])
  return (
    <div className="artPick">
      <strong>
        {link
          ? 'Use ' + link.symbol + ' in a new ' + (kind === 'loc' ? 'scenery' : 'NPC') + ' definition'
          : kind === 'if'
            ? 'Choose an interface to lay out'
            : 'Choose an inventory item'}
      </strong>
      {link && (
        <small>
          Choose a source to duplicate. Review the new symbol and{' '}
          {kind === 'loc' ? 'model' : 'ready animation'} before saving.
        </small>
      )}
      <ArtList
        title={kind === 'if' ? 'interfaces' : kind === 'obj' ? 'items' : kind === 'npc' ? 'NPCs' : 'scenery'}
        items={defs}
        describe={(d) => [d.name, d.id, d.symbol, d.file].join(' ')}
        select={(d) => source(d.file, d.line, link)}
        render={(d) => (
          <>
            <span className="ellipsis">{kind === 'if' ? d.file.split('/').at(-1) : label(d)}</span>
            <small className="ellipsis">{kind === 'if' ? d.file : d.id + ' · ' + d.symbol}</small>
          </>
        )}
      />
    </div>
  )
}

function Editor(props: ArtProps) {
  if (props.selection.link) return <DefinitionPicker {...props} />
  switch (props.selection.tool) {
    case 'import':
    case 'mesh':
      return <MeshEditor {...props} />
    case 'rig':
      return <RigEditor {...props} />
    case 'motion':
      return <MotionEditor {...props} />
    case 'texture':
    case 'sprite':
      return <PixelEditor {...props} />
    case 'synth':
    case 'midi':
      return <AudioEditor {...props} />
    default:
      return <DefinitionPicker {...props} />
  }
}

function Review({ review, diff }: { review: ArtReview; diff: (p: Patch[]) => ReactNode }) {
  const [accepted, accept] = useState(false)
  const { palette } = review
  const loss = palette && palette.colors > 255
  const blocked = palette && (palette.packedColors > 255 || palette.lostTransparency > 0)
  return (
    <>
      <div className="artReview">
        <strong>
          {review.previous ? 'Replace' : 'Create'} <code>{review.file}</code>
        </strong>
        <small>
          {review.previous ? review.previous.toLocaleString() + ' → ' : ''}
          {review.size.toLocaleString()} bytes
        </small>
        {review.details.map((s) => (
          <p key={s}>{s}</p>
        ))}
        {palette && <PixelReview palette={palette} />}
        {blocked ? (
          <p className="danger">
            The packed palette would overflow or alter transparency. Reduce the colors before saving.
          </p>
        ) : (
          loss && (
            <label className="artRow">
              <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
              Accept packed palette changes
            </label>
          )
        )}
        {review.patches.length > 0 && diff(review.patches)}
      </div>
      <footer>
        <button onClick={closeArt}>Cancel</button>
        <button
          className="primary"
          disabled={blocked || (!!loss && !accepted)}
          onClick={() => saveArt(review)}
        >
          <Save />
          Save asset
        </button>
      </footer>
    </>
  )
}

export default function ArtEditor({
  project,
  selection,
  review,
  diff,
}: {
  project: Project
  selection: ArtSelection
  review?: ArtReview
  diff: (p: Patch[]) => ReactNode
}) {
  function change(tool: ArtTool) {
    if (tool !== selection.tool) openArt({ tool })
  }
  return (
    <>
      {review && <Review review={review} diff={diff} />}
      <div className={review ? 'hidden' : 'artBody'}>
        {!selection.link && (
          <div className="artTabs">
            {tabs.map(([id, Icon, name]) => (
              <button
                key={id}
                title={artTools[id]}
                aria-pressed={id === selection.tool}
                className={id === selection.tool ? 'active' : ''}
                onClick={() => change(id)}
              >
                <Icon />
                {name}
              </button>
            ))}
          </div>
        )}
        <Editor key={selection.tool} project={project} selection={selection} reviewing={!!review} />
      </div>
    </>
  )
}
