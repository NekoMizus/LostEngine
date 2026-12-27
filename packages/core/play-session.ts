import { create } from 'zustand'
import type { LiveEntity, PlayRequest, PlayStatus } from './playtest.ts'

type SessionView = {
  open: boolean
  controls: boolean
  tab: 'Entities' | 'Console' | 'Quest'
  status?: PlayStatus
  player?: string
  history: string[]
  markers: LiveEntity[]
  tracking?: string
}
export const usePlay = create<SessionView>(() => ({
  open: false,
  controls: false,
  tab: 'Entities',
  history: [],
  markers: [],
}))
export const showPlay = usePlay.setState

export function sessionChanged(status?: PlayStatus) {
  if (status && status.id === usePlay.getState().status?.id) return showPlay({ status })
  showPlay({
    status,
    open: !!status,
    controls: false,
    tab: 'Entities',
    player: undefined,
    history: [],
    markers: [],
    tracking: undefined,
  })
}

export async function control(id: number, request: PlayRequest) {
  if (usePlay.getState().status?.id !== id) throw Error('Playtest stopped or replaced.')
  const reply = await window.studio.playControl(id, request)
  if (request.kind !== 'stop' && usePlay.getState().status?.id !== id)
    throw Error('Playtest stopped or replaced.')
  return reply
}
