import type { Patch } from './api.ts'
import type { Point } from '../formats/map.ts'

// A separate inventory lets the worker check that every member arrived in allocation order.
export type PlayDraft = { patches: Patch[]; files: string[] } | { hudReviewId: string }
export type PlayOptions = { draft?: PlayDraft; controls?: boolean; debug?: boolean }
export type LiveEntity = Point & {
  kind: 'npc' | 'player'
  index: number
  handle: string
  name: string
  type?: number
  spawn?: Point
  moving: boolean
  health: number
  maxHealth: number
}
export type Breakpoint = { file: string; line: number }
export type DebugFrame = Breakpoint & { name: string; pc: number }
export type Pause = {
  token: number
  frames: DebugFrame[]
  integers: (number | null)[]
  strings: (string | null)[]
  source: { line: number; text: string }[]
  remaining: number
}
export type PlayStatus = {
  id: number
  muted: boolean
  controls: boolean
  debug: boolean
  draft: boolean
  clients: number[]
  scripts: number
  breakpoints: Breakpoint[]
  pause?: Pause
  warning?: string
  unavailable?: string
}
export type QuestState = { current: number; original?: number }
export type PlayCommand =
  | { kind: 'sample'; center: Point; track?: string }
  | { kind: 'players' }
  | { kind: 'teleport'; player: string; tile: Point }
  | { kind: 'give'; player: string; item: string; count: number }
  | { kind: 'heal' | 'quest'; player: string }
  | { kind: 'stage'; player: string; expected: number; value: number | 'restore' }
  | { kind: 'break'; point: Breakpoint; source: string }
  | { kind: 'continue' | 'step'; token: number }
export type PlayRequest = PlayCommand | { kind: 'add' } | { kind: 'stop' } | { kind: 'reload' }
export type PlayReply = {
  message?: string
  entities?: LiveEntity[]
  lost?: 'despawned' | 'reused'
  quest?: QuestState
  breakpoints?: Breakpoint[]
}
export const maxClients = 4
export const cookStages = ['Unstarted', 'Active', 'Completed']

function integer(n: number, low: number, high: number) {
  return Number.isInteger(n) && n >= low && n <= high
}
function tile(p: Point) {
  return p && integer(p.x, 0, 16383) && integer(p.z, 0, 16383) && integer(p.level, 0, 3)
}
export function validHandle(value: unknown, player = false): value is string {
  return (
    typeof value === 'string' && (player ? /^p/ : /^[np]/).test(value) && /^[np]\d{1,6}-\d{1,10}$/.test(value)
  )
}

// Shared by the editor's main process and the world. Only the main process can supply a reload stage.
export function checkCommand(c: PlayCommand, controls: boolean, debug: boolean) {
  switch (c?.kind) {
    case 'players':
      return
    case 'sample':
      if (tile(c.center) && (c.track === undefined || validHandle(c.track))) return
      break
    case 'break':
      if (!debug) throw Error('Start a debug playtest first.')
      if (
        typeof c.point?.file === 'string' &&
        /^scripts\/.+\.rs2$/.test(c.point.file) &&
        c.point.file.length <= 512 &&
        !c.point.file.split(/[\\/]/).includes('..') &&
        integer(c.point.line, 1, 1000000) &&
        typeof c.source === 'string' &&
        c.source.length <= 16 * 1024 * 1024
      )
        return
      break
    case 'continue':
    case 'step':
      if (debug && integer(c.token, 1, 2147483647)) return
      break
    case 'heal':
    case 'teleport':
    case 'give':
    case 'quest':
    case 'stage':
      if (!controls) throw Error('Test controls are disabled for this world.')
      if (!validHandle(c.player, true)) throw Error('Select a connected test player.')
      if (c.kind === 'heal' || c.kind === 'quest') return
      if (c.kind === 'teleport' && tile(c.tile)) return
      if (
        c.kind === 'give' &&
        typeof c.item === 'string' &&
        /^\w{1,128}$/.test(c.item) &&
        integer(c.count, 1, 1000000)
      )
        return
      if (
        c.kind === 'stage' &&
        integer(c.expected, 0, 2) &&
        (c.value === 'restore' || integer(c.value, 0, 2))
      )
        return
  }
  throw Error('Invalid playtest command or arguments.')
}
