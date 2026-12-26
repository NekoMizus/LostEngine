import type { ScriptOptions } from './api.ts'

export function scriptFilename(filename: string) {
  if (typeof filename !== 'string' || !/^[a-zA-Z0-9_-]+(?:\.rs2)?$/.test(filename))
    throw Error('Use letters, digits, underscores or hyphens and an optional .rs2 extension.')
  const stem = filename.replace(/\.rs2$/, '')
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) throw Error('This filename is reserved.')
  // Allow space for the staging suffix on filesystems with 255-byte components.
  if (stem.length > 210) throw Error('Use a shorter filename.')
  return stem + '.rs2'
}

export function scriptTemplate(options: ScriptOptions) {
  if (options.template === 'blank') return ''
  if (
    options.template !== 'procedure' ||
    typeof options.name !== 'string' ||
    !/^[A-Za-z_]\w*$/.test(options.name)
  )
    throw Error('Start the procedure with a letter or underscore. Use only letters, digits and underscores.')
  return '[proc,' + options.name + ']\nreturn;\n'
}
