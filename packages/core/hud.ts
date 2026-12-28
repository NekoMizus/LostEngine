import type { HudDesign, Prayer } from '../formats/hud.ts'
import type { Patch } from './api.ts'

export type HudDraft = {
  design: HudDesign
  base: string | null
  starters: string[]
}
export type HudSource = {
  design: HudDesign | null
  base: string | null
  varps: string[]
  varbits: string[]
  maxima: Record<string, number>
  sprites: string[]
  prayers: Prayer[]
  issues: Partial<Record<'run' | 'special' | 'prayers', string>>
  procedures: { name: string; file: string; line: number }[]
}
export type HudReview = { reviewId: string; patches: Patch[]; warnings: string[] }
