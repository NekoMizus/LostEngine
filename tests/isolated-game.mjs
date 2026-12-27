// Tests run below the editor checkout. Reject accidental resolution of editor
// dependencies in the exported game, including the world's worker threads.
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
const root = pathToFileURL(process.env.GAME_ROOT + '/').href
registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context)
    if (result.url.startsWith('file:') && !result.url.startsWith(root))
      throw Error('Dependency outside the game folder: ' + result.url)
    return result
  },
})
