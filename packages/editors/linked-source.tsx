import { useEffect, useRef, useState } from 'react'
import { sourceDefinitions, type Definition } from '../formats/definitions.ts'
import { npcHandlers, type NpcHandler } from '../formats/npc.ts'
import { shopScripts, type ShopScript } from '../formats/shop.ts'
export type SourceLink = NpcHandler | Definition | ShopScript
export function LinkedSource({
  handler,
  close,
  back,
}: {
  handler: SourceLink
  close: () => void
  back: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [source, load] = useState('')
  useEffect(() => {
    let live = true
    window.studio
      .source(handler.file)
      .then((text) => {
        if (!live) return
        const match =
          'kind' in handler
            ? handler.kind === 'synth'
              ? text.split(/\r?\n/)[handler.line - 1] === handler.id + '=' + handler.symbol
              : sourceDefinitions
                  .read(text, handler.file, new Map())
                  .some((d) => d.line === handler.line && d.symbol === handler.symbol)
            : !('trigger' in handler)
              ? shopScripts(text, handler.file).some(
                  (s) =>
                    s.line === handler.line && s.name === handler.name && s.inventory === handler.inventory,
                )
              : npcHandlers(text, handler.file).some(
                  (h) =>
                    h.line === handler.line && h.target === handler.target && h.trigger === handler.trigger,
                )
        load(
          match
            ? text.replaceAll('\r\n', '\n')
            : 'Source changed on disk. Reload the project to refresh links.',
        )
      })
      .catch((e) => {
        if (live) load(String(e))
      })
    return () => {
      live = false
    }
  }, [handler])
  useEffect(() => {
    const el = ref.current
    if (!el || !source) return
    const lines = source.split('\n')
    const line = lines.length >= handler.line ? handler.line - 1 : 0
    const start = lines.slice(0, line).reduce((n, s) => n + s.length + 1, 0)
    el.focus()
    el.setSelectionRange(start, start + lines[line].length)
    el.scrollTop = Math.max(0, line - 2) * 20
  }, [source, handler])
  return (
    <div className="combatSource">
      <button onClick={close}>Back to {back}</button>
      <code>
        {handler.file} · {handler.line}
      </code>
      <textarea
        className="code"
        ref={ref}
        aria-label="Handler source"
        readOnly
        wrap="off"
        value={source || 'Loading…'}
      />
    </div>
  )
}
