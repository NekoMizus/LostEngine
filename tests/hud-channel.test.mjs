import { expect, it, vi } from 'vitest'
import { hudChannel } from '../apps/desktop/hud-server.mjs'
import { starterHud } from '../packages/formats/hud.ts'

function channel() {
  const socket = { readyState: 1, bufferedAmount: 0, send: vi.fn() }
  const layout = { ...starterHud(), icons: {}, prayers: [] }
  layout.orbs[0].metric = 'varp:private_charge'
  layout.orbs[0].actions.push({ id: 3, kind: 'script', procedure: 'hud_private', label: 'Check' })
  const client = { state: 1 }
  const player = { client, userLimit: 0, value: 10 }
  client.player = player
  const actions = { layout, use: vi.fn(), status: (p) => ({ value: p.value }) }
  const hud = hudChannel(actions, 5)
  const send = (request, s = socket) => hud.receive(client, s, Buffer.from('hud:' + JSON.stringify(request)))
  const hello = () => hud.receive(client, socket, Buffer.from('hud:hello'))
  return { socket, client, player, actions, hud, send, hello }
}

it('sends one initial layout and state only after game login, then changed values to that socket alone', () => {
  const { socket, client, player, hud, hello } = channel()
  hud.output(player)
  client.state = 0
  hello()
  client.state = 1
  hud.output(player)
  expect(socket.send).not.toHaveBeenCalled()
  hello()
  hud.output(player)
  const first = socket.send.mock.calls[0][0]
  expect(first.startsWith('hud:')).toBe(true)
  expect(first).not.toContain('private')
  const { state, layout } = JSON.parse(first.slice(4))
  expect(state.value).toBe(10)
  expect(layout.orbs[0]).toMatchObject({ metric: true, actions: [{ id: 3, label: 'Check' }] })
  hud.output(player)
  player.value = 11
  socket.bufferedAmount = 66000
  hud.output(player)
  expect(socket.send).toHaveBeenCalledTimes(1)
  socket.bufferedAmount = 0
  hud.output(player)
  expect(JSON.parse(socket.send.mock.calls[1][0].slice(4))).toEqual({ state: { value: 11 } })
  player.value = 12
  client.state = -1
  hud.output(player)
  expect(socket.send).toHaveBeenCalledTimes(2)
})

it('requires a new subscription if a connection changes character and never carries over queued clicks', () => {
  const { socket, player, client, actions, hud, hello, send } = channel()
  hello()
  hud.output(player)
  send({ kind: 'use', orb: 'run' })
  const next = { client, userLimit: 0, value: 42 }
  client.player = next
  player.value = 9
  for (const p of [player, next]) {
    hud.input(p)
    hud.output(p)
  }
  expect(socket.send).toHaveBeenCalledTimes(1)
  hello()
  hud.input(next)
  hud.output(next)
  expect(actions.use).not.toHaveBeenCalled()
  const data = JSON.parse(socket.send.mock.calls[1][0].slice(4))
  expect(data.layout.orbs.length).toBe(4)
  expect(data.state.value).toBe(42)
})

it('filters malformed, oversized and cross-socket requests, shares the game user event allowance and drops excess clicks', () => {
  const { socket, player, actions, hud, send, hello } = channel()
  const use = { kind: 'use', orb: 'run' }
  send(use)
  hello()
  send(use, { ...socket })
  hud.receive(player.client, socket, Buffer.from('hud:{'))
  for (const request of [
    null,
    {},
    [],
    { kind: 'command', orb: 'run' },
    { ...use, player: 4 },
    { ...use, action: -1 },
    { ...use, action: 0 },
    { ...use, action: 1.5 },
    { ...use, action: 'hud_x' },
    { ...use, orb: 'a'.repeat(300) },
    { kind: 'default', orb: 'run', action: -1 },
    { kind: 'prayers', orb: 'run', mask: 1 << 30 },
  ])
    send(request)
  hud.input(player)
  expect(actions.use).not.toHaveBeenCalled()
  const allowed = [
    use,
    { ...use, action: 3 },
    { kind: 'default', orb: 'prayer', action: 0 },
    { kind: 'prayers', orb: 'prayer', mask: 2 },
  ]
  for (const r of [...allowed, use, use]) send(r)
  player.userLimit = 1
  hud.input(player)
  expect(actions.use.mock.calls.map(([p, r]) => p === player && r)).toEqual(allowed)
  expect(player.userLimit).toBe(5)
  player.userLimit = 0
  hud.input(player)
  expect(actions.use).toHaveBeenCalledTimes(4)
  send(use)
  player.client.state = -1
  hud.input(player)
  expect(actions.use).toHaveBeenCalledTimes(4)
})
