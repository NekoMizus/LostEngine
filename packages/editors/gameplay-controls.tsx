import type { ReactNode } from 'react'
import type { GameplayReview, Patch } from '../core/api.ts'
import { activities, type Design } from '../core/gameplay.ts'
import { createGameplay, discardGameplay, set } from '../core/store.ts'

export function NumberInput({
  label,
  value,
  min = 0,
  max,
  change,
}: {
  label: string
  value: number
  min?: number
  max: number
  change: (n: number) => void
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        value={Number.isNaN(value) ? '' : value}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
    </label>
  )
}

export function DesignReview({
  g,
  review,
  back,
  diff,
  help,
}: {
  g: Design
  review: GameplayReview
  back: () => void
  diff: (patches: Patch[]) => ReactNode
  help: string
}) {
  return (
    <>
      <strong>
        {g.name} · {review.patches.length} files
      </strong>
      <p>{help}</p>
      {!!review.links?.length && (
        <div className="designLinks">
          {review.links.map((link) => (
            <div key={link}>{link}</div>
          ))}
        </div>
      )}
      {!!review.warnings.length && (
        <div className="gameWarnings">
          {review.warnings.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
      )}
      {diff(review.patches)}
      <footer>
        <button onClick={back}>Back to design</button>
        <button
          className="primary"
          onClick={() => {
            back()
            void createGameplay(review.reviewId)
          }}
        >
          Create {activities[g.kind].toLowerCase()}
        </button>
      </footer>
    </>
  )
}
export function DesignActions({
  error,
  disabled,
  review,
}: {
  error: string
  disabled?: boolean
  review: () => void
}) {
  return (
    <footer>
      <button className="danger" onClick={discardGameplay}>
        Discard design
      </button>
      <button onClick={() => set({ panel: null, error: '' })}>Keep draft</button>
      <small className="right">{error || 'Closing keeps this draft in the open project.'}</small>
      <button className="primary" disabled={!!error || disabled} onClick={review}>
        Review files
      </button>
    </footer>
  )
}
