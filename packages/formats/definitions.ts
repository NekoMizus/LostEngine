export type Definition = {
  id: number
  symbol: string
  name: string
  fields: Record<string, string>
  file: string
  line: number
  kind: string
}
export type Catalog = Record<string, Definition[]>
export interface DefinitionCodec {
  read(text: string, file: string, names: Map<string, number>): Definition[]
}
export const sourceDefinitions: DefinitionCodec = {
  read(text, file, names) {
    const kind = file.split('.').at(-1)!
    const defs: Definition[] = []
    let def: Definition | undefined
    const rows = text.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, '')).split('\n')
    rows.forEach((raw, i) => {
      const row = raw.split('//')[0].trim()
      if (!row) return
      const m = /^\[(.+)]$/.exec(row)
      if (m) {
        const symbol = m[1]
        def = {
          id: names.get(symbol) ?? -1,
          kind,
          symbol,
          name: '',
          fields: Object.create(null),
          file,
          line: i + 1,
        }
        defs.push(def)
      } else if (def) {
        const j = row.indexOf('=')
        if (j === -1) return
        let k = row.slice(0, j).trim(),
          v = row.slice(j + 1).trim()
        if (k === 'data') {
          const comma = v.indexOf(',')
          if (comma > 0) {
            k = v.slice(0, comma)
            v = v.slice(comma + 1)
          }
        }
        if (k === 'name') def.name = v
        def.fields[k] = Object.hasOwn(def.fields, k) ? def.fields[k] + '\n' + v : v
      }
    })
    return defs
  },
}
export function label(d?: Definition) {
  if (!d) return 'Unknown'
  const text = d.name || d.symbol.replace(/^magic_spell_/, '').replaceAll('_', ' ')
  return text[0]?.toUpperCase() + text.slice(1)
}
export const suffixes = [
  '_1',
  '_2',
  '_3',
  '_4',
  '_q',
  '_w',
  '_r',
  '_e',
  '_t',
  '_5',
  '',
  '_9',
  '_a',
  '_s',
  '_d',
  '_f',
  '_g',
  '_h',
  '_z',
  '_x',
  '_c',
  '_v',
  '_0',
]
export function modelNames(d: Definition, shape: number, models: Set<string>) {
  if (d.kind === 'model') return [d.symbol]
  const suffix = d.kind === 'loc' ? suffixes[shape === 11 ? 10 : shape >= 5 && shape <= 8 ? 4 : shape] : ''
  return Object.entries(d.fields)
    .filter(([k]) => /^model\d*$/.test(k))
    .flatMap(([, v]) => v.split('\n').map((x) => x + suffix))
    .filter((x) => models.has(x))
}
export function shapes(d: Definition, models: Set<string>) {
  return suffixes
    .map((_, s) => s)
    .filter((s) => modelNames(d, s, models).length > 0)
    .sort((a, b) => (a === 10 ? -1 : b === 10 ? 1 : a - b))
}
