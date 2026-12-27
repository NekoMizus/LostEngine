import type { Patch, Match } from './api.ts'
import type { Mesh, ObjOptions } from '../formats/mesh.ts'
import type { Key } from '../formats/timeline.ts'
import type { Sheet, Pixels, PalettePreview } from '../formats/pixels.ts'

export const artTools = {
  import: 'Import model',
  mesh: 'Edit mesh',
  rig: 'Animation labels',
  texture: 'Paint texture',
  motion: 'Animation timeline',
  sprite: 'Sprites',
  icon: 'Inventory icons',
  layout: 'Interface layout',
  synth: 'Sounds',
  midi: 'Music',
}
export type ArtTool = keyof typeof artTools
export type ArtLink = { kind: 'model' | 'seq'; symbol: string }
export type ArtSelection = { tool: ArtTool; symbol?: string; actor?: string; frame?: number; link?: ArtLink }
export type ImageKind = 'sprite' | 'texture'
export type AudioKind = 'synth' | 'midi'
export type PickKind = 'obj' | 'png' | AudioKind
export type Media = {
  symbol: string
  category: 'synth' | 'song' | 'jingle' | 'unknown'
  id?: number
  order?: number
  file: string
  issues: string[]
  duration?: number
  tracks?: number
}
export type AudioFile = {
  kind: AudioKind
  name: string
  bytes: Uint8Array
  duration: number
  tracks?: number
}
export type Picked =
  { kind: 'obj'; name: string; text: string } | { kind: 'png'; name: string; part: Pixels } | AudioFile
export type PixelDraft = { kind: ImageKind; symbol: string; frame: number; version: string; part: Pixels }
export type ArtDraft =
  | { kind: 'import'; symbol: string; text: string; options: ObjOptions }
  | { kind: 'mesh'; symbol: string; from: string; mesh: Mesh }
  | { kind: 'rig'; symbol: string; from: string; set: string; parts: string[]; labels: (number | null)[] }
  | {
      kind: 'motion'
      symbol: string
      sequence: string
      target: { kind: string; symbol: string }
      keys: Key[]
    }
  | PixelDraft
  | { kind: 'synth'; symbol: string; bytes: Uint8Array; npc?: { symbol: string; parameter: string } }
  | { kind: 'midi'; symbol: string; bytes: Uint8Array; category: 'song' | 'jingle' }

export type ArtReview = {
  reviewId: string
  file: string
  symbol: string
  kind: ArtDraft['kind']
  size: number
  previous?: number
  patches: Patch[]
  details: string[]
  palette?: PalettePreview
}
export interface ArtProvider {
  spriteList(): Promise<{ symbol: string; file: string; reason: string }[]>
  sheet(kind: ImageKind, symbol: string): Promise<Sheet>
  media(kind: AudioKind): Promise<Media[]>
  audio(kind: AudioKind, file: string): Promise<AudioFile>
  references(kind: AudioKind | 'sprite', symbol: string, frame?: number): Promise<Match[]>
  pickAsset(kind: PickKind): Promise<Picked | null>
  previewArt(draft: ArtDraft): Promise<ArtReview>
  saveArt(reviewId: string): Promise<string>
}

export const npcSounds = ['attack_sound', 'defend_sound', 'death_sound']
