import type { LibraryAPI } from './import/api.ts'
import type { TransferSource, Matches, TransferReview } from './transfer.ts'
import type { Checkpoint, Recovery } from './checkpoint.ts'
import type { Template, ProjectOptions } from './landscape.ts'
import type { SavePoint, RestoreReview } from './backups.ts'
import type { GitChanges, GitFile, GitDiff } from './git.ts'
import type { ExternalChanges } from './shared.ts'
import type { MergeReview } from './merge.ts'
import type { Extensions, ExtensionChange } from './extensions.ts'
import type { Design } from './gameplay.ts'
import type { HudDraft, HudReview, HudSource } from './hud.ts'
import type { PlayOptions, PlayReply, PlayRequest, PlayStatus } from './playtest.ts'
import type { ArtProvider } from './art.ts'
import type { QuestOptions } from '../formats/quest.ts'
import type { DialogueIndex } from '../formats/dialogue.ts'
import type { ShopIndex } from '../formats/shop.ts'
import type { ItemIndex } from '../formats/item.ts'
import type { NpcHandler } from '../formats/npc.ts'
import type { Library, PrefabChange } from './prefabs.ts'
import type { Catalog } from '../formats/definitions.ts'
import type { Square, Point } from '../formats/map.ts'
import type { ReleaseFolders, ReleaseAction, ReleaseStatus } from '../packer/releases.ts'
import type { GameManifest } from '../packer/inventory.ts'
import type { BuildResult } from '../packer/build.ts'
import type { LegacySource, CacheCopyReview, CacheCopyResult } from '../cache/copy.ts'
import type { Js5Profile } from '../cache/definitions.ts'
import type { ScanProgress, ScanResult } from '../cache/scan.ts'
import type { CacheInfo, CacheGroup, CacheFile } from '../cache/disk.ts'

export type Project = {
  root: string
  revision: number
  maps: string[]
  canCompile?: boolean
  canPlay?: boolean
  compileReason?: string
  playReason?: string
  start?: Point
  playIssues?: string[]
  labels: { name: string; x: number; z: number }[]
  catalog: Catalog
  npcHandlers?: NpcHandler[]
  dialogueIndex?: DialogueIndex
  npcSymbols?: Set<string>
  itemIndex?: ItemIndex
  shopIndex?: ShopIndex
  animations: Record<string, Uint8Array>
  animationIds: Map<string, number>
  models: Record<string, Uint8Array>
  textures: Record<string, Uint8Array>
  files: string[]
  diagnostics: string[]
  nextIds: Record<string, number>
}
export type Region = Record<string, Square>
export type Match = { file: string; line: number; preview: string }
export type ScriptOptions = { folder: string; filename: string } & (
  { template: 'blank' } | { template: 'procedure'; name: string }
)
export type NewScript = { file: string; create: true; before: ''; after: string; allocate?: never }
export type Patch =
  | NewScript
  | {
      file: string
      before: string
      after: string
      allocate?: { symbol: string; id: number }
      create?: never
    }
export type SquareOptions = { x: number; z: number; preset: 'grass' | 'ocean'; label?: string }
export type SquareReview = { reviewId: string; name: string; patches: Patch[] }
type FileReview = { reviewId: string; file: string; patches: Patch[] }
export type QuestReview = FileReview
export type GameplayReview = FileReview & { warnings: string[]; links?: string[] }
export interface ContentProvider extends ArtProvider {
  readHud(): Promise<HudSource>
  previewHud(draft: HudDraft): Promise<HudReview>
  saveHud(reviewId: string): Promise<string>
  previewGameplay(options: Design): Promise<GameplayReview>
  createGameplay(reviewId: string): Promise<string>
  previewQuest(options: QuestOptions): Promise<QuestReview>
  createQuest(reviewId: string): Promise<string>
  previewSquare(options: SquareOptions): Promise<SquareReview>
  createSquare(reviewId: string): Promise<string>
  open(mode: 'default' | 'choose' | 'reload' | number): Promise<Project | null>
  region(name: string): Promise<Region>
  squares(names: string[]): Promise<Region>
  scriptFolders(): Promise<string[]>
  prepareScript(options: ScriptOptions): Promise<NewScript>
  source(file: string): Promise<string>
  save(patch: Patch | Patch[]): Promise<void>
  find(symbol: string): Promise<Match[]>
  build(name: string): Promise<BuildResult>
}
export interface Desktop extends ContentProvider, LibraryAPI {
  pickTransfer(): Promise<TransferSource | null>
  matchTransfer(from: string, to: string): Promise<Matches>
  previewTransfer(id: string, choices: Record<string, number>): Promise<TransferReview>
  saveTransfer(id: string): Promise<string>
  closeTransfer(): Promise<void>
  pickRelease(field: keyof ReleaseFolders): Promise<string | null>
  release(action: ReleaseAction): Promise<ReleaseStatus>
  closeReleases(): Promise<void>
  previewGame(): Promise<GameManifest>
  exportGame(id: string): Promise<string | null>
  discardGame(id: string): Promise<void>
  pickTemplate(): Promise<Template | null>
  pickParent(): Promise<string | null>
  createProject(options: ProjectOptions): Promise<Project>
  cancelProject(): Promise<void>
  saveHistory(): Promise<SavePoint[]>
  previewRestore(id: number, file?: string): Promise<RestoreReview>
  restore(id: number): Promise<void>
  checkpoint(packet: Checkpoint, closing?: boolean): Promise<void>
  recovery(): Promise<Recovery | undefined>
  resume(id: string): Promise<Checkpoint>
  discardDraft(id?: string): Promise<void>
  onKeepDraft(listener: () => void): () => void
  gitChanges(): Promise<GitChanges>
  gitDiff(file: GitFile): Promise<GitDiff>
  onChanges(listener: (event: ExternalChanges) => void): () => void
  mergeInputs(patches: Patch[]): Promise<MergeReview>
  extensions(): Promise<Extensions>
  installExtension(): Promise<Extensions | null>
  editExtension(change: ExtensionChange): Promise<Extensions>
  listPrefabs(): Promise<Library>
  editPrefab(change: PrefabChange): Promise<Library>
  play(muted?: boolean, options?: PlayOptions): Promise<BuildResult>
  playControl(id: number, request: PlayRequest): Promise<PlayReply>
  onPlay(listener: (status?: PlayStatus, error?: string) => void): () => void
  cancelPlay(): Promise<void>
  pickCacheSource(): Promise<LegacySource | null>
  previewCacheCopy(archive: number, group: number): Promise<CacheCopyReview | null>
  exportCacheCopy(id: string): Promise<CacheCopyResult | null>
  closeCacheCopy(): Promise<void>
  cancelCacheCopy(): Promise<void>
  cacheOpen(last: boolean): Promise<CacheInfo | null>
  groups(archive: number): Promise<CacheGroup[]>
  inspect(archive: number, id: number, profile?: Js5Profile): Promise<CacheFile[]>
  scanCache(archives: number[], profile: Js5Profile): Promise<ScanResult>
  cancelScan(): Promise<void>
  onScan(listener: (update: ScanProgress) => void): () => void
  reveal(): Promise<void>
  dirty(value: boolean, mapDraft?: boolean): void
}
declare global {
  interface Window {
    studio: Desktop
  }
}
