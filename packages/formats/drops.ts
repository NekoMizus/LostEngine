type Token = { value: string; start: number; line: number }
type Note = {
  kind: 'Guaranteed' | 'Configured' | 'Independent' | 'Special' | 'Unresolved'
  line: number
  text: string
}
type Branch = {
  line: number
  threshold?: Token
  item?: Token
  quantity?: Token
  label: string
  weight: number
}
export type DropTable = {
  header: string
  line: number
  notes: Note[]
  branches: Branch[]
  total?: number
  rollLine?: number
  reason?: string
}
export type DropEdit = { item: string; quantity: string; weight: string }

const integer = (s: string) => /^\d+$/.test(s) && Number(s) <= 2147483647
const symbol = (s: string) => /^\w+(?:\+\w+)*$/.test(s)

// Keep offsets in the original UTF-16 string, including CRLF. Never search inside comments or strings.
function tokens(text: string) {
  const result: Token[] = []
  const pattern =
    /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*(?:"|$)|\n|[\t\r ]+|[$^~@]\w+|\w+(?:\+\w+)*|\S/g
  let line = 1
  for (const match of text.matchAll(pattern)) {
    const value = match[0]
    if (!/^(?:\s|\/\/|\/\*)/.test(value)) result.push({ value, start: match.index, line })
    for (const c of value) if (c === '\n') line++
  }
  return result
}

export function dropTables(text: string): DropTable[] {
  const all = tokens(text)
  const starts: number[] = []
  for (let i = 0; i < all.length; i++) {
    if (
      all[i].value === '[' &&
      all[i - 1]?.line !== all[i].line &&
      all[i + 2]?.value === ',' &&
      all[i + 4]?.value === ']'
    )
      starts.push(i)
  }
  if (!starts.length) starts.push(0)
  return starts.flatMap((start, i) => {
    const header = all[start]?.value === '[' ? all.slice(start, start + 5) : []
    const body = all.slice(start + header.length, starts[i + 1])
    if (!body.some((t) => t.value === 'obj_add' || t.value === 'random' || t.value === 'randominc')) return []
    const table: DropTable = {
      header: header.map((t) => t.value).join('') || 'Script',
      line: all[start].line,
      notes: [],
      branches: [],
    }
    analyze(text, body, table)
    return [table]
  })
}

function analyze(text: string, body: Token[], table: DropTable) {
  const at = (i: number) => body[i]?.value ?? ''
  const matches = (i: number, ...values: string[]) => values.every((v, j) => at(i + j) === v)
  const pairs = new Map<number, number>()
  const stack: number[] = []
  const depth: number[] = []
  const rolls: number[] = []
  const note = (kind: Note['kind'], i: number, message?: string) => {
    const { start, line } = body[i]
    table.notes.push({
      kind,
      line,
      text:
        message ??
        text
          .slice(start, start + 160)
          .split(/\r?\n/)[0]
          .trim(),
    })
  }
  function block(i: number, reason: string) {
    table.reason ??= reason
    if (body[i]) note('Unresolved', i, reason)
  }
  for (let i = 0; i < body.length; i++) {
    depth.push(stack.length)
    const v = at(i)
    if (v === '(' || v === '{') stack.push(i)
    if (v === ')' || v === '}') {
      const open = stack.pop()
      if (open === undefined || at(open) !== (v === ')' ? '(' : '{'))
        return block(i, 'Unbalanced script delimiters.')
      pairs.set(open, i)
    }
    if (v === 'random' && at(i - 1) === '=' && at(i - 2).startsWith('$')) rolls.push(i)
  }
  if (stack.length) return block(stack[0], 'Unbalanced script delimiters.')

  // A simple grant has exactly four arguments. Only the item and count can be replaced.
  function grant(i: number, end: number = i + 11) {
    if (
      !matches(i, 'obj_add', '(', 'npc_coord', ',') ||
      !symbol(at(i + 4)) ||
      at(i + 5) !== ',' ||
      !integer(at(i + 6)) ||
      at(i + 7) !== ',' ||
      !/^(?:\^\w+|\d+)$/.test(at(i + 8)) ||
      !matches(i + 9, ')', ';') ||
      end !== i + 11
    )
      return
    return { item: body[i + 4], quantity: body[i + 6] }
  }

  // Walk complete branches, skipping balanced bodies so a nested else cannot
  // become part of the outer roll. Return the first token after the chain.
  function chain(i: number, variable: string, total: number, uses: Set<number>) {
    let previous = 0
    while (i < body.length) {
      const line = body[i].line
      let threshold: Token | undefined
      if (at(i) === 'if') {
        if (!matches(i, 'if', '(', variable, '<') || !integer(at(i + 4)) || at(i + 5) !== ')') {
          block(i, 'Expected a literal upper threshold on the same roll.')
          break
        }
        threshold = body[i + 4]
        uses.add(i + 2)
        i += 6
      }
      const limit = threshold ? Number(threshold.value) : total
      if (limit < previous || limit > total) {
        block(i - 2, 'Thresholds must be ordered and within the roll.')
        break
      }
      const braced = at(i) === '{'
      const end = braced ? pairs.get(i)! : pairs.get(i + 1)
      if (end === undefined || (!braced && (at(i) !== 'obj_add' || at(end + 1) !== ';'))) {
        block(i, 'Unsupported branch statement.')
        break
      }
      const from = braced ? i + 1 : i
      const to = braced ? end : end + 2
      const reward = grant(from, to)
      const empty = from === to
      if (!reward && !empty) {
        table.reason ??= 'A branch contains conditional or computed rewards.'
        note('Unresolved', from)
      }
      table.branches.push({
        line,
        threshold,
        ...reward,
        label: reward?.item.value ?? (empty ? 'No drop' : 'Unresolved'),
        weight: limit - previous,
      })
      previous = limit
      i = braced ? end + 1 : to
      if (!threshold || at(i) !== 'else') {
        if (threshold) table.branches.push({ line, label: 'Unassigned', weight: total - previous })
        table.total = total
        break
      }
      i++
    }
    return i
  }

  const roll = rolls[0]
  let chainStart = -1,
    chainEnd = -1
  if (roll !== undefined) {
    table.rollLine = body[roll].line
    const variable = at(roll - 2)
    const bound = at(roll + 2)
    const uses = new Set([roll - 2])
    if (rolls.length > 1) block(rolls[1], 'Multiple assigned rolls in this handler.')
    if (!matches(roll + 1, '(') || !integer(bound) || !Number(bound) || !matches(roll + 3, ')', ';')) {
      block(roll, 'Expected random with a positive literal size.')
    } else {
      if (at(roll - 3) !== 'def_int' || depth[roll] !== 0 || (roll > 3 && ![';', '}'].includes(at(roll - 4))))
        block(roll, 'The roll is not a standalone integer declaration.')
      const i = roll + 5
      if (at(i) !== 'if') block(roll, 'Expected a threshold chain immediately after the roll.')
      else {
        chainStart = i
        chainEnd = chain(i, variable, Number(bound), uses)
        if (!table.total) {
          table.reason ??= 'Incomplete threshold chain.'
          table.branches = []
        }
      }
    }
    const extra = body.findIndex((t, i) => t.value === variable && !uses.has(i))
    if (extra >= 0) {
      block(extra, 'The roll variable is used outside its threshold chain.')
      table.total = undefined
      table.branches = []
    }
  }

  // Direct random checks are separate from the weighted roll. Only describe the
  // first grant when it must execute on a successful check.
  function independent(i: number) {
    if (
      !matches(i - 2, 'if', '(', 'random', '(') ||
      !integer(at(i + 2)) ||
      !Number(at(i + 2)) ||
      !matches(i + 3, ')', '=', '0', ')')
    )
      return
    const start = at(i + 7) === '{' ? i + 8 : i + 7
    const reward = grant(start)
    if (!reward) return
    note('Independent', i, reward.item.value + ' × ' + reward.quantity.value + ' · 1/' + at(i + 2))
    return start + 10
  }

  for (let i = 0; i < body.length; i++) {
    if (i >= chainStart && i < chainEnd) continue
    const v = at(i)
    if (v === 'random' || v === 'randominc') {
      if (i === roll) continue
      const end = independent(i)
      if (end !== undefined) i = end
      else note(matches(i - 2, 'if', '(') ? 'Independent' : 'Unresolved', i)
    } else if (v.startsWith('~') || (v === 'gosub' && at(i + 2) !== 'npc_death')) note('Special', i)
    else if (v === 'obj_add') {
      const simple = grant(i)
      const standalone = depth[i] === 0 && (!i || [';', '}'].includes(at(i - 1)))
      if (standalone && simple) note('Guaranteed', i, simple.item.value + ' × ' + simple.quantity.value)
      else if (standalone && matches(i + 4, 'npc_param', '(', 'death_drop', ')'))
        note('Configured', i, 'npc_param(death_drop)')
      else note('Unresolved', i)
    }
  }
}

export function dropEdits(table: DropTable): DropEdit[] {
  return table.branches.map((b) => ({
    item: b.item?.value ?? '',
    quantity: b.quantity?.value ?? '',
    weight: String(b.weight),
  }))
}

export function dropPreview(table: DropTable, edits: DropEdit[], items: Set<string>) {
  const ranges: { start: number; weight: number }[] = []
  let used = 0
  let error = table.reason ?? ''
  if (!table.total || edits.length !== table.branches.length)
    return { ranges, error: error || 'Missing drop table.' }
  for (const [i, branch] of table.branches.entries()) {
    const edit = edits[i]
    if (branch.threshold && !integer(edit.weight))
      return { ranges: [], error: 'Enter nonnegative whole weights.' }
    const weight = branch.threshold ? Number(edit.weight) : table.total - used
    ranges.push({ start: used, weight })
    used += weight
    if (used > table.total) return { ranges: [], error: 'Total weight exceeds ' + table.total + '.' }
    if (branch.item) {
      if (!symbol(edit.item) || !items.has(edit.item)) error ||= 'Unknown item in row ' + (i + 1) + '.'
      if (!integer(edit.quantity) || Number(edit.quantity) < 1)
        error ||= 'Quantity must be 1–2147483647 in row ' + (i + 1) + '.'
    }
  }
  return { ranges, error }
}

export function editDrops(text: string, table: DropTable, edits: DropEdit[], items: Set<string>) {
  const { ranges, error } = dropPreview(table, edits, items)
  if (error) throw Error(error)
  const current = (source: string) =>
    dropTables(source).find((t) => t.line === table.line && t.header === table.header)
  if (JSON.stringify(current(text)) !== JSON.stringify(table)) throw Error('Drop table changed. Reopen it.')
  const replacements: { token: Token; value: string }[] = []
  function replace(token: Token | undefined, value: string) {
    if (token && token.value !== value) replacements.push({ token, value })
  }
  table.branches.forEach((branch, i) => {
    const { start, weight } = ranges[i]
    if (branch.threshold && Number(branch.threshold.value) !== start + weight)
      replace(branch.threshold, String(start + weight))
    replace(branch.item, edits[i].item)
    replace(branch.quantity, edits[i].quantity)
  })
  for (const { token, value } of replacements.sort((a, b) => b.token.start - a.token.start)) {
    text = text.slice(0, token.start) + value + text.slice(token.start + token.value.length)
  }
  const after = current(text)
  if (
    !after ||
    after.reason ||
    after.total !== table.total ||
    after.branches.length !== edits.length ||
    after.branches.some(
      (b, i) =>
        b.weight !== ranges[i].weight ||
        (b.item?.value ?? '') !== edits[i].item ||
        (b.quantity?.value ?? '') !== edits[i].quantity,
    )
  )
    throw Error('Could not verify the edited drop table.')
  return text
}
