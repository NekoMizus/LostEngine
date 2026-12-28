import { contextBridge, ipcRenderer } from 'electron'
import type { Desktop } from '../../packages/core/api.ts'
const call = (op: string, arg?: unknown) => ipcRenderer.invoke('studio', op, arg)
const studio: Desktop = {
  pickLibrary: (source, mode) => call('pickLibrary', { source, mode }),
  pickKeys: (id) => call('pickKeys', { id }),
  installNames: (id, kind, profile) => call('installNames', { id, kind, profile }),
  scanLibrary: (id, profile) => call('scanLibrary', { id, profile }),
  libraryPage: (id, filter, offset) => call('libraryPage', { id, filter, offset }),
  libraryTargets: (id, key, query) => call('libraryTargets', { id, key, query }),
  assetDetail: (id, key, target, subject) => call('assetDetail', { id, key, target, subject }),
  identifyAsset: (id, key, name) => call('identifyAsset', { id, key, name }),
  chooseAssets: (id, change) => call('chooseAssets', { id, change }),
  convertAssets: (id, request) => call('convertAssets', { id, request }),
  reviewAssets: (id) => call('reviewAssets', id),
  reviewFiles: (id, offset, query) => call('reviewFiles', { id, offset, query }),
  applyAssets: (id) => call('applyAssets', id),
  closeLibrary: (id) => call('closeLibrary', id),
  cancelLibrary: () => call('cancelLibrary'),
  onLibrary(listener) {
    const update = (_: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
    ipcRenderer.on('library', update)
    return () => {
      ipcRenderer.removeListener('library', update)
    }
  },
  pickTransfer: () => call('pickTransfer'),
  matchTransfer: (from, to) => call('matchTransfer', { from, to }),
  previewTransfer: (id, choices) => call('previewTransfer', { id, choices }),
  saveTransfer: (id) => call('saveTransfer', id),
  closeTransfer: () => call('closeTransfer'),
  pickRelease: (field) => call('pickRelease', field),
  release: (action) => call('release', action),
  closeReleases: () => call('closeReleases'),
  previewGame: () => call('previewGame'),
  exportGame: (id) => call('exportGame', id),
  discardGame: (id) => call('discardGame', id),
  pickTemplate: () => call('pickTemplate'),
  pickParent: () => call('pickParent'),
  createProject: (options) => call('createProject', options),
  cancelProject: () => call('cancelProject'),
  saveHistory: () => call('saveHistory'),
  previewRestore: (id, file) => call('previewRestore', { id, file }),
  restore: (id) => call('restore', id),
  checkpoint: (packet, closing) => call('checkpoint', { packet, closing }),
  recovery: () => call('recovery'),
  resume: (id) => call('resume', id),
  discardDraft: (id) => call('discardDraft', id),
  onKeepDraft(listener) {
    const keep = () => listener()
    ipcRenderer.on('keepDraft', keep)
    return () => {
      ipcRenderer.removeListener('keepDraft', keep)
    }
  },
  gitChanges: () => call('gitChanges'),
  gitDiff: (file) => call('gitDiff', file),
  onChanges(listener) {
    const update = (_: Electron.IpcRendererEvent, changes: Parameters<typeof listener>[0]) =>
      listener(changes)
    ipcRenderer.on('changes', update)
    return () => {
      ipcRenderer.removeListener('changes', update)
    }
  },
  mergeInputs: (patches) => call('mergeInputs', patches),
  extensions: () => call('extensions'),
  installExtension: () => call('installExtension'),
  editExtension: (change) => call('editExtension', change),
  spriteList: () => call('spriteList'),
  sheet: (kind, symbol) => call('sheet', [kind, symbol]),
  media: (kind) => call('media', kind),
  audio: (kind, file) => call('audio', [kind, file]),
  references: (kind, symbol, frame) => call('references', [kind, symbol, frame]),
  pickAsset: (kind) => call('pickAsset', kind),
  previewArt: (draft) => call('previewArt', draft),
  saveArt: (id) => call('saveArt', id),
  listPrefabs: () => call('listPrefabs'),
  editPrefab: (change) => call('editPrefab', change),
  play: (muted, options) => call('play', { muted, options }),
  playControl: (id, request) => call('playControl', { id, request }),
  onPlay: (listener) => {
    const update = (_: Electron.IpcRendererEvent, ...args: Parameters<typeof listener>) => listener(...args)
    ipcRenderer.on('playStatus', update)
    return () => {
      ipcRenderer.removeListener('playStatus', update)
    }
  },
  cancelPlay: () => call('cancelPlay'),
  pickCacheSource: () => call('pickCacheSource'),
  previewCacheCopy: (archive, group) => call('previewCacheCopy', { archive, group }),
  exportCacheCopy: (id) => call('exportCacheCopy', id),
  closeCacheCopy: () => call('closeCacheCopy'),
  cancelCacheCopy: () => call('cancelCacheCopy'),
  cacheOpen: (last) => call('cacheOpen', last),
  groups: (archive) => call('groups', archive),
  inspect: (archive, id, profile) => call('inspect', [archive, id, profile]),
  scanCache: (archives, profile) => call('scanCache', { archives, profile }),
  cancelScan: () => call('cancelScan'),
  onScan(listener) {
    const update = (_: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
    ipcRenderer.on('scan', update)
    return () => {
      ipcRenderer.removeListener('scan', update)
    }
  },
  open: (mode) => call('open', mode),
  region: (name) => call('region', name),
  squares: (names) => call('squares', names),
  scriptFolders: () => call('scriptFolders'),
  prepareScript: (options) => call('prepareScript', options),
  source: (file) => call('source', file),
  readHud: () => call('readHud'),
  previewHud: (draft) => call('previewHud', draft),
  saveHud: (reviewId) => call('saveHud', reviewId),
  previewGameplay: (options) => call('previewGameplay', options),
  createGameplay: (reviewId) => call('createGameplay', reviewId),
  previewQuest: (options) => call('previewQuest', options),
  createQuest: (reviewId) => call('createQuest', reviewId),
  previewSquare: (options) => call('previewSquare', options),
  createSquare: (reviewId) => call('createSquare', reviewId),
  save: (patch) => call('save', patch),
  find: (symbol) => call('find', symbol),
  build: (name) => call('build', name),
  reveal: () => call('reveal'),
  dirty: (value, mapDraft) => ipcRenderer.send('dirty', value, mapDraft),
}
contextBridge.exposeInMainWorld('studio', studio)
