import type { Js5Profile } from '../../cache/definitions.ts'
import type { Definition } from '../../formats/definitions.ts'
import type { Frame } from '../../formats/animation.ts'
import type { Component } from '../../formats/import/panel.ts'
import type { AudioFile } from '../art.ts'
import type { Patch } from '../api.ts'

export const categories = {
  model: 'Models',
  animset: 'Animation sets',
  seq: 'Sequences',
  npc: 'NPCs',
  obj: 'Items',
  loc: 'Scenery',
  map: 'Map squares',
  flo: 'Floors',
  texture: 'Textures',
  sprite: 'Sprites',
  font: 'Bitmap fonts',
  title: 'Title graphics',
  interface: 'Interfaces',
  spotanim: 'Effects',
  idk: 'Identity kits',
  song: 'Songs',
  jingle: 'Jingles',
  synth: 'Sounds',
  varp: 'Variables',
  varbit: 'Variable bits',
  inv: 'Inventories',
  other: 'Other records',
}
export type AssetKind = keyof typeof categories
export const statuses = {
  new: 'New',
  updated: 'Updated',
  same: 'Unchanged',
  ambiguous: 'Ambiguous',
  incompatible: 'Incompatible',
  unreadable: 'Unreadable',
  view: 'View only',
}
export type Status = keyof typeof statuses
export type Confidence = 'Confirmed' | 'Exact' | 'High' | 'Suggested' | 'Unknown'
export type Alias = { name: string; source: string; confidence: Confidence }
export type LibraryMode = 'browse' | 'import'
export type LibrarySource = 'project' | 'folder' | 'zip' | 'cache'
export type LibraryInfo = {
  id: string
  source: LibrarySource
  name: string
  mode: LibraryMode
  format: 'Content' | 'Legacy' | 'JS5'
  profile: number | Js5Profile | 'unknown'
  verified: boolean
  destination?: number
  keys?: string
}
export type LibraryProgress = { stage: string; count: number; total?: number }
export type Filter = {
  kind?: AssetKind
  status?: Status
  query: string
  confidence?: Confidence
  selected?: boolean
  issues?: boolean
  conversion?: 'available' | 'converted'
}
export type ConversionRequest = ({ key: string; reference?: string } | { filter: Filter }) & {
  discard?: boolean
}
export type ConversionReport = {
  style: string
  reference?: string
  notes: string[]
}
export type ConversionResult = { changed: number; failed: number; firstIssue?: string }
export type Choice = {
  action: 'add' | 'update' | 'reuse' | 'skip'
  target?: string
  fields?: string[]
  symbol?: string
  subject?: string
}
export type ChangeChoice =
  | { key: string; choice?: Choice }
  | { filter: Filter; action: 'add' | 'update' | 'clear' }
  | { action: 'deselectBlocked' }
export type ResultRow = {
  key: string
  kind: AssetKind
  id: string
  name: string
  symbol?: string
  status: Status
  reason: string
  confidence: Confidence
  target?: string
  choice?: Choice
  required?: boolean
  issue?: string
  manual?: boolean
  conversion?: Filter['conversion']
}
export type SelectionSummary = {
  choices: number
  added: number
  updated: number
  required: number
  issues: number
  problems: { key: string; reason: string }[]
  converted: number
  replacements: number
}
export type LibraryPage = {
  total: number
  additions: number
  updates: number
  convertible: number
  converted: number
  rows: ResultRow[]
  summary: SelectionSummary
  counts: Partial<Record<Status, number>>
  kinds: Partial<Record<AssetKind, number>>
}
export type AssetView = {
  title: string
  file?: string
  symbol?: string
  id: string
  kind: AssetKind
  size?: number
  digest?: string
  fields?: Record<string, string>
  stats?: Record<string, string>
  warning?: string
  materialColour?: number
  graphic?: { width: number; height: number; count: number; data: Uint8Array }
  audio?: AudioFile
  mesh?: {
    actor: Definition
    revision: number
    partial: boolean
    variants: { name: string; parts: string[] }[]
    models: Record<string, Uint8Array>
    fractions?: Record<string, Uint8Array>
    textures: { id: number; symbol: string; bytes: Uint8Array }[]
    clips: { name: string; frames: Frame[] }[]
  }
  map?: {
    colors: Uint32Array
    tiles: Uint32Array
    floors: Uint32Array
    locs: Map<number, { id: number; shape: number; angle: number }[]>
    spawns: Map<number, { id: number; kind: 'npc' | 'obj'; count: number }[]>
    differences?: Uint8Array
  }
  components?: Component[]
}
export type LinkRow = {
  key: string
  title: string
  status: Status
  choice?: Choice['action']
  issue?: string
  conversion?: Filter['conversion']
  privateCopy?: boolean
}
export type AssetDetail = {
  row: ResultRow
  aliases: Alias[]
  incoming: AssetView
  current?: AssetView
  original?: AssetView
  conversion?: ConversionReport
  conversionIssue?: string
  features?: string[]
  needsSequence?: boolean
  motion?: {
    subject?: string
    candidates: { key: string; label: string }[]
    issue?: string
    preview?: AssetView
  }
  dependencies: LinkRow[]
  references: LinkRow[]
  candidates: { key: string; label: string }[]
  target?: string
  changes: { field: string; before?: string; after?: string; enabled: boolean; locked?: string }[]
  canCopy: boolean
  canUpdate: boolean
  proposed?: string
  copyIssue?: string
  updateIssue?: string
}
export type ImportReview = {
  id: string
  files: number
  bytes: number
  created: number
  examples: string[]
  validation: string
  summary: SelectionSummary
  conversions: { key: string; description: string }[]
}
export type ReviewFiles = {
  files: { file: string; before: number | null; after: number; patch?: Patch }[]
  total: number
}
export interface LibraryAPI {
  pickLibrary(source: LibrarySource, mode: LibraryMode): Promise<LibraryInfo | null>
  pickKeys(id: string): Promise<string | null>
  installNames(id: string, kind: 'file' | 'folder', profile: LibraryInfo['profile']): Promise<number | null>
  scanLibrary(id: string, profile: LibraryInfo['profile']): Promise<void>
  libraryPage(id: string, filter: Filter, offset: number): Promise<LibraryPage>
  libraryTargets(id: string, key: string, query: string): Promise<{ key: string; label: string }[]>
  assetDetail(id: string, key: string, target?: string, subject?: string): Promise<AssetDetail>
  identifyAsset(id: string, key: string, name: string): Promise<void>
  chooseAssets(id: string, change: ChangeChoice): Promise<void>
  convertAssets(id: string, request: ConversionRequest): Promise<ConversionResult>
  reviewAssets(id: string): Promise<ImportReview>
  reviewFiles(id: string, offset: number, query?: string): Promise<ReviewFiles>
  applyAssets(id: string): Promise<number>
  closeLibrary(id: string): Promise<void>
  cancelLibrary(): Promise<void>
  onLibrary(listener: (update: LibraryProgress) => void): () => void
}
