import { contextBridge, ipcRenderer } from 'electron'
import type { Desktop } from '../../packages/core/api.ts'
const call = (op: string, arg?: unknown) => ipcRenderer.invoke('studio', op, arg)
const studio: Desktop = {
  listPrefabs: () => call('listPrefabs'),
  editPrefab: (change) => call('editPrefab', change),
  play: (muted) => call('play', muted),
  cacheOpen: (last) => call('cacheOpen', last),
  groups: (archive) => call('groups', archive),
  inspect: (archive, id) => call('inspect', [archive, id]),
  open: (mode) => call('open', mode),
  region: (name) => call('region', name),
  squares: (names) => call('squares', names),
  scriptFolders: () => call('scriptFolders'),
  prepareScript: (options) => call('prepareScript', options),
  source: (file) => call('source', file),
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
  dirty: (value) => ipcRenderer.send('dirty', value),
}
contextBridge.exposeInMainWorld('studio', studio)
