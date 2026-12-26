export type Field = { line: number; name: string; value: string; prefix: string; suffix: string }
// Expose individual repeated rows (params, spell effects, etc.) without flattening their order.
export function record(text: string, line: number) {
  const rows = text.split('\n')
  const header = /^\s*\[([^\]]+)\]/.exec(rows[line - 1])
  if (!header) return
  const fields: Field[] = []
  let block = false
  for (let i = line; i < rows.length; i++) {
    const row = rows[i]
    if (block || row.includes('/*')) {
      block = !row.includes('*/')
      continue
    }
    if (/^\s*\[/.test(row)) break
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
  return { symbol: header[1], fields }
}
export function fieldUpdate(text: string, field: Field, value: string) {
  if (/[\n\r]/.test(value)) throw Error('Enter one value per line')
  const rows = text.split('\n')
  rows[field.line] = field.prefix + value + field.suffix
  return rows.join('\n')
}
export function definitionCopy(text: string, line: number, symbol: string) {
  const rows = text.split(/\r?\n/)
  const def = record(text, line)
  if (!def || !/^\w+$/.test(symbol)) throw Error('Use letters, digits and underscores for a new definition.')
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const body = def.fields.map((f) => rows[f.line])
  return text.trimEnd() + nl + nl + '[' + symbol + ']' + nl + body.join(nl) + nl
}
