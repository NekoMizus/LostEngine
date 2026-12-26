import { useMemo, useState } from 'react'
import { House } from 'lucide-react'
import { timber, type RoomDraft, type RoomOptions, type RoomPlan } from '../core/room.ts'
import { applyRoom, set } from '../core/store.ts'

const fields = { floor: 'Floor', wall: 'Wall set', doorway: 'Doorway', roof: 'Roof' }
export function SymbolField({
  kind,
  value,
  catalog,
  change,
}: {
  kind: keyof RoomOptions
  value: string
  catalog: RoomDraft['catalog']
  change: (symbol: string) => void
}) {
  const [open, show] = useState(false)
  const names = useMemo(() => (open ? catalog.choices(kind) : []), [open, catalog, kind])
  const choices = names.filter((name) => name.toLowerCase().includes(value.toLowerCase()))
  const id = 'room-' + kind
  return (
    <div
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false)
      }}
    >
      <label htmlFor={id}>{fields[kind]}</label>
      <input
        id={id}
        type="search"
        spellCheck={false}
        value={value}
        placeholder={kind === 'roof' ? 'No roof' : kind === 'doorway' ? 'Open gap' : 'Search symbols'}
        onFocus={(e) => {
          e.target.select()
          show(true)
        }}
        onChange={(e) => {
          show(true)
          change(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && choices.length === 1) {
            change(choices[0])
            e.currentTarget.blur()
          }
        }}
      />
      {open && choices.length > 0 && !names.includes(value) && (
        <div className="roomChoices">
          {choices.map((name) => (
            <button
              key={name}
              onClick={() => {
                change(name)
                show(false)
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function RoomInspector({ room, plan }: { room: RoomDraft; plan: RoomPlan }) {
  const { catalog, options, outline } = room
  const update = (patch: Partial<RoomDraft>) => set({ room: { ...room, ...patch }, error: '' })
  const ready = !!plan.entrance && !plan.issues.length
  return (
    <aside className="inspector" aria-label="Room builder">
      <div className="panelTitle">
        <House />
        Room builder
      </div>
      <div className="panelScroll roomOptions">
        <section aria-live="polite">
          <strong>
            {outline
              ? plan.width + '×' + plan.length + ' · Plane ' + outline.start.level
              : 'Draw a floor plan'}
          </strong>
          <div>
            {!outline
              ? 'Drag between opposite corners.'
              : plan.entrance
                ? 'Click another wall to move the opening.'
                : 'Click a straight wall for the opening.'}
          </div>
          {outline && (
            <small>
              {plan.points.length} tiles · {plan.walls.length} wall pieces · {plan.roof.length} roof pieces
            </small>
          )}
        </section>
        {catalog.hasTimber && (
          <button onClick={() => update({ options: timber, hideRoof: false })}>289 Timber Cottage</button>
        )}
        {(Object.keys(fields) as (keyof RoomOptions)[]).map((k) => (
          <SymbolField
            key={k}
            kind={k}
            value={options[k]}
            catalog={catalog}
            change={(value) =>
              update({ options: { ...options, [k]: value }, hideRoof: k === 'roof' ? false : room.hideRoof })
            }
          />
        ))}
        {options.roof && (
          <label>
            <input
              type="checkbox"
              checked={room.hideRoof}
              onChange={(e) => update({ hideRoof: e.target.checked })}
            />{' '}
            Hide preview roof
          </label>
        )}
        <small>Clear Doorway for an open gap. Clear Roof for an unroofed room.</small>
      </div>
      {!!plan.issues.length && (
        <div className="roomIssues" role="alert">
          {plan.issues.map((issue) => (
            <div key={issue}>{issue}</div>
          ))}
        </div>
      )}
      <div className="roomActions">
        <button className="primary" disabled={!ready} onClick={applyRoom}>
          Apply
        </button>
        <button disabled={!outline} onClick={() => update({ outline: undefined })}>
          Redraw
        </button>
        <button onClick={() => set({ tool: 'Select', error: '' })}>Cancel</button>
      </div>
    </aside>
  )
}
