import { overlay } from '../../packages/ui/hud-overlay.ts'

type Client = { ingame: boolean; stream?: object }
// The supported clients expose ingame and stream, but minify internal field names.
// Subscribe only to the authenticated game socket, never to a cache worker.
export function mountHud(client: Client) {
  const game = document.getElementById('game')!,
    canvas = document.getElementById('canvas')!
  // Keep the template's screenshot download at the canvas's native resolution.
  const screenshot = document.getElementById('screenshot') as HTMLAnchorElement | null
  screenshot?.addEventListener('click', () => {
    if (!hud) return
    const copy = document.createElement('canvas')
    copy.width = 765
    copy.height = 503
    const ctx = copy.getContext('2d')!
    ctx.drawImage(canvas as HTMLCanvasElement, 0, 0)
    hud.drawOn(ctx)
    screenshot.href = copy.toDataURL('image/png')
  })
  game.style.position = 'relative'
  const style = document.createElement('style')
  style.textContent =
    '#game:fullscreen{display:grid;place-items:center;background:black} #game:fullscreen #canvas{width:min(100vw, 152.0875vh)!important;height:min(100vh,65.7516vw)!important;max-width:none!important;max-height:none!important}'
  game.append(style)
  let socket: WebSocket | undefined,
    hud: ReturnType<typeof overlay> | undefined,
    host: HTMLElement | undefined
  function align() {
    if (!host) return
    const box = canvas.getBoundingClientRect(),
      parent = game.getBoundingClientRect()
    Object.assign(host.style, {
      position: 'absolute',
      zIndex: '2',
      pointerEvents: 'none',
      width: '765px',
      height: '503px',
      transformOrigin: 'top left',
      left: box.left - parent.left + 'px',
      top: box.top - parent.top + 'px',
      transform: 'scale(' + box.width / 765 + ',' + box.height / 503 + ')',
    })
  }
  const observer = new ResizeObserver(align)
  observer.observe(game)
  observer.observe(canvas)
  function message(event: MessageEvent) {
    if (typeof event.data !== 'string' || !event.data.startsWith('hud:')) return
    event.stopImmediatePropagation()
    if (!client.ingame || event.target !== socket) return
    const { layout, state } = JSON.parse(event.data.slice(4))
    if (layout && !host) {
      host = document.createElement('div')
      host.id = 'lost-hud'
      hud = overlay(host, layout, (req) => {
        if (socket?.readyState === WebSocket.OPEN && client.ingame) socket.send('hud:' + JSON.stringify(req))
      })
      game.append(host)
      align()
    }
    if (state) hud?.update(state)
  }
  function detach() {
    socket?.removeEventListener('message', message, true)
    socket = undefined
    hud?.dispose()
    hud = host = undefined
  }
  function sync() {
    const next =
      client.ingame && client.stream
        ? Object.values(client.stream).find((v) => v instanceof WebSocket && v.readyState === WebSocket.OPEN)
        : undefined
    if (socket === next) return
    detach()
    if (!next) return
    socket = next
    next.addEventListener('message', message, true)
    next.send('hud:hello')
  }
  const timer = window.setInterval(sync, 120)
  window.addEventListener(
    'pagehide',
    () => {
      clearInterval(timer)
      observer.disconnect()
      detach()
    },
    { once: true },
  )
}
