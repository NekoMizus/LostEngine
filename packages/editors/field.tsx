import { useState, type InputHTMLAttributes } from 'react'

// Source rows separate surrounding whitespace from the value. Hold in-progress
// spaces here until the next word makes them part of the value.
export function FieldInput({
  value,
  update,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  value: string
  update: (value: string) => void
}) {
  const [typing, type] = useState<string>()
  return (
    <input
      {...props}
      value={typing ?? value}
      onBlur={() => type(undefined)}
      onChange={(e) => {
        const next = e.target.value
        type(next)
        if (next.trim() !== value) update(next.trim())
      }}
    />
  )
}
