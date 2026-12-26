export type Field = { line: number; name: string; value: string; prefix: string; suffix: string }
// Expose individual repeated rows (params, spell effects, etc.) without flattening their order.
export function record(text: string, line: number) {
  const rows = text.split('\n')
  const header = /^\s*\[([^\]]+)\]/.exec(rows[line - 1])
  if (!header) return
  const fields: Field[] = []
  let block = false
  let i = line
  for (; i < rows.length; i++) {
    const row = rows[i]
    if (!block && /^\s*\[/.test(row)) break
    if (block || row.split('//')[0].includes('/*')) {
      block = !row.includes('*/')
      continue
    }
    const m = /^(\s*([a-zA-Z_0-9]+)\s*=\s*)([^\r]*?)(\s*(?:\/\/[^\r]*)?\r?)$/.exec(row)
    if (!m) continue
    let [, prefix, name, value, suffix] = m
    if (name === 'data' && value.includes(',')) {
      const index = value.indexOf(',')
      name = value.slice(0, index)
      prefix += name + ','
      value = value.slice(index + 1)
    }
    fields.push({ line: i, name, value, prefix, suffix })
  }
  return { symbol: header[1], fields, end: i }
}
export function fieldUpdate(text: string, field: Field, value: string) {
  if (/[\n\r]/.test(value)) throw Error('Enter one value per line')
  const rows = text.split('\n')
  rows[field.line] = field.prefix + value + field.suffix
  return rows.join('\n')
}
export function sectionText(text: string, line: number) {
  const rows = text.split('\n')
  const end = record(text, line)!.end
  return rows.slice(line - 1, end).join('\n') + (end < rows.length ? '\n' : '')
}

export function definitionCopy(text: string, line: number, symbol: string, destination?: string) {
  const rows = text.split(/\r?\n/)
  const def = record(text, line)
  if (!def || !/^\w+$/.test(symbol)) throw Error('Use letters, digits and underscores for a new definition.')
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  if (destination !== undefined) {
    const section = sectionText(text, line).replace(/^(\s*)\[[^\]]+\]/, '$1[' + symbol + ']')
    const separator = destination.endsWith('\n') ? nl : nl + nl
    return destination + separator + section + (section.endsWith('\n') ? '' : nl)
  }
  const body = def.fields.map((f) => rows[f.line])
  return text.trimEnd() + nl + nl + '[' + symbol + ']' + nl + body.join(nl) + nl
}
