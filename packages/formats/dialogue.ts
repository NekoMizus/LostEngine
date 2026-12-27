import { npcHandlers, type NpcHandler } from './npc.ts'

export type DialogueIndex = { labels: NpcHandler[]; expressions: Set<string> }
type Speech = { speaker: 'npc' | 'player'; expression: string; text: string }
type Option = { text: string; target: string }
export type Exit =
  | { kind: 'end' }
  | { kind: 'jump'; target: string }
  | { kind: 'choice'; options: Option[] }
  | { kind: 'locked'; code: string }
export type Scene = { name: string; speech: Speech[]; exit: Exit }
type Span = { row: number; start: number; end: number }
type Section = { header: Span; lines: Span[]; terminal?: Span; next: number; scene: Scene }
export type Dialogue = {
  source: string
  file: string
  sections: Section[]
  labels: NpcHandler[]
  handlers: NpcHandler[]
  expressions: Set<string>
}
const identifier = /^[A-Za-z]\w*$/
const literal = /^"((?:[^"\\<>]|\\["\\])*)"/
const unescapeText = (s: string) => s.replace(/\\(["\\])/g, '$1')
export const quote = (s: string) => '"' + s.replace(/["\\]/g, '\\$&') + '"'

export function maskComments(text: string) {
  let valid = true
  const clean = text.replace(/"(?:\\[^\n]|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"/g, (part) => {
    if (part === '"' || (part.startsWith('/*') && !part.endsWith('*/'))) valid = false
    return part.startsWith('"') ? part : part.replace(/[^\n\r]/g, ' ')
  })
  return valid ? clean : undefined
}

export function dialogueLabels(text: string, file: string): NpcHandler[] {
  const labels: NpcHandler[] = []
  maskComments(text)
    ?.split('\n')
    .forEach((row, i) => {
      const match = /^\s*\[\s*label\s*,\s*([^\s\]]+)\s*\]/.exec(row)
      if (match) labels.push({ trigger: 'label', target: match[1], file, line: i + 1 })
    })
  return labels
}

function parseSpeech(code: string): Speech | undefined {
  const m = /^~chat(npc|player)\(\s*"<p,(\w+)>((?:[^"\\<>]|\\["\\])*)"\s*\);$/.exec(code)
  if (m) return { speaker: m[1] === 'npc' ? 'npc' : 'player', expression: m[2], text: unescapeText(m[3]) }
}

function parseExit(code: string): Exit | undefined {
  if (code === 'return;') return { kind: 'end' }
  const jump = /^@([A-Za-z]\w*);$/.exec(code)
  if (jump) return { kind: 'jump', target: jump[1] }
  const choice = /^@multi([23])\(\s*(.*)\s*\);$/.exec(code)
  if (!choice) return
  let args = choice[2].trim()
  const options: Option[] = []
  for (let i = 0; i < Number(choice[1]); i++) {
    const value = literal.exec(args)
    if (!value) return
    const link = /^\s*,\s*([A-Za-z]\w*)\s*(,\s*|$)/.exec(args.slice(value[0].length))
    const needsComma = i + 1 < Number(choice[1])
    if (!link || !!link[2] !== needsComma) return
    options.push({ text: unescapeText(value[1]), target: link[1] })
    args = args.slice(value[0].length + link[0].length)
  }
  if (!args) return { kind: 'choice', options }
}

// A handler owns its contiguous, parameterless labels. Never interpret a nested statement
// as top-level dialogue. Keep the first unsupported statement and everything after it opaque.
export function dialogues(
  source: string,
  file: string,
  index: DialogueIndex,
  handlers: NpcHandler[],
): Dialogue[] {
  const clean = maskComments(source)
  if (!clean) return []
  const rows = source.split('\n')
  const headers: { kind: string; name: string; span: Span; plain: boolean }[] = []
  const spans: Span[] = []
  const stack: string[] = []
  for (const [row, line] of clean.split('\n').entries()) {
    const code = line.trim()
    if (!code) continue
    const start = line.indexOf(code)
    const span = { row, start, end: start + code.length }
    if (code.startsWith('[')) {
      const m = /^\[\s*([^,\s]+)\s*,\s*([^\]\s]+)\s*\]/.exec(code)
      if (!m || stack.length) return []
      headers.push({
        kind: m[1],
        name: m[2],
        span,
        plain: m[0] === code && rows[row].slice(start, span.end) === code,
      })
    } else spans[row] = span
    for (const c of code.replace(/"(?:\\.|[^"\\])*"/g, '')) {
      if (c === '(' || c === '{') stack.push(c)
      if ((c === ')' && stack.pop() !== '(') || (c === '}' && stack.pop() !== '{')) return []
    }
  }
  if (stack.length) return []
  const labels = [...index.labels.filter((l) => l.file !== file), ...dialogueLabels(source, file)]
  const allHandlers = [...handlers.filter((h) => h.file !== file), ...npcHandlers(source, file)]
  const result: Dialogue[] = []
  let active: Dialogue | undefined
  headers.forEach(({ kind, name, span, plain }, i) => {
    if (!plain || !identifier.test(name) || !['opnpc1', 'label'].includes(kind)) {
      active = undefined
      return
    }
    if (kind === 'opnpc1') {
      active = { source, file, sections: [], labels, handlers: allHandlers, expressions: index.expressions }
      result.push(active)
    }
    if (!active) return
    const next = headers[i + 1]?.span.row ?? rows.length
    const scene: Scene = { name, speech: [], exit: { kind: 'end' } }
    const section: Section = { scene, header: span, lines: [], next }
    active.sections.push(section)
    for (let r = span.row + 1; r < next; r++) {
      const s = spans[r]
      if (!s) continue
      const code = rows[r].slice(s.start, s.end)
      const speech = parseSpeech(code)
      if (speech && !section.terminal) {
        scene.speech.push(speech)
        section.lines.push(s)
        continue
      }
      const exit = parseExit(code)
      if (section.terminal || !exit) {
        section.terminal ??= s
        scene.exit = { kind: 'locked', code: rows.slice(section.terminal.row, next).join('\n').trim() }
        break
      }
      section.terminal = s
      scene.exit = exit
    }
  })
  return result
}

export function targets(exit: Exit) {
  if (exit.kind === 'jump') return [exit.target]
  if (exit.kind === 'choice') return exit.options.map((o) => o.target)
  return []
}

export function freeLabel(base: string, taken: Set<string>) {
  let name = base
  for (let n = 2; taken.has(name); n++) name = base + '_' + n
  taken.add(name)
  return name
}

function speechCode(line: Speech) {
  return '~chat' + line.speaker + '(' + quote('<p,' + line.expression + '>' + line.text) + ');'
}
function exitCode(exit: Exit) {
  switch (exit.kind) {
    case 'end':
      return 'return;'
    case 'jump':
      return '@' + exit.target + ';'
    case 'choice':
      return (
        '@multi' +
        exit.options.length +
        '(' +
        exit.options.map((o) => quote(o.text) + ', ' + o.target).join(', ') +
        ');'
      )
    case 'locked':
      throw Error('Locked script section.')
  }
}
function sectionCode(scene: Scene, root = false) {
  return [
    '[' + (root ? 'opnpc1' : 'label') + ',' + scene.name + ']',
    ...scene.speech.map(speechCode),
    exitCode(scene.exit),
  ]
}

export function greeting(npc: string, index: DialogueIndex, handlers: NpcHandler[]) {
  if (!identifier.test(npc)) throw Error('Choose an NPC with Talk-to.')
  if (handlers.some((h) => h.trigger === 'opnpc1' && h.target === npc))
    throw Error('Duplicate handler for ' + npc + '. Open its existing script.')
  if (!index.expressions.has('neutral')) throw Error('Missing neutral expression.')
  const taken = new Set(index.labels.map((l) => l.target))
  const yes = freeLabel(npc + '_accept', taken),
    no = freeLabel(npc + '_decline', taken)
  const reply = (name: string, text: string, answer: string): Scene => ({
    name,
    speech: [
      { speaker: 'player', expression: 'neutral', text },
      { speaker: 'npc', expression: 'neutral', text: answer },
    ],
    exit: { kind: 'end' },
  })
  const scenes: Scene[] = [
    {
      name: npc,
      speech: [{ speaker: 'npc', expression: 'neutral', text: 'Hello! Would you like to help?' }],
      exit: {
        kind: 'choice',
        options: [
          { text: 'Yes, please.', target: yes },
          { text: 'No, thanks.', target: no },
        ],
      },
    },
    reply(yes, 'Yes, please.', 'Thank you for helping!'),
    reply(no, 'No, thanks.', 'Maybe another time.'),
  ]
  return scenes.map((s, i) => sectionCode(s, !i).join('\n')).join('\n\n') + '\n'
}

export function externalLabels(graph: Dialogue) {
  const local = new Set(graph.sections.slice(1).map((s) => s.header.row + 1))
  return graph.labels.filter((l) => l.file !== graph.file || !local.has(l.line))
}

export function dialogueIssues(graph: Dialogue, scenes: Scene[]) {
  const errors: string[] = [],
    warnings: string[] = []
  const root = scenes[0]
  const others = externalLabels(graph)
  const labels = new Map(scenes.slice(1).map((s) => [s.name, s]))
  const counts = new Map<string, number>()
  for (const name of [...others.map((l) => l.target), ...scenes.slice(1).map((s) => s.name)])
    counts.set(name, (counts.get(name) ?? 0) + 1)
  if (graph.handlers.filter((h) => h.trigger === 'opnpc1' && h.target === root.name).length > 1)
    errors.push('Duplicate handler for ' + root.name)
  for (const { scene } of graph.sections.slice(1)) {
    if (labels.has(scene.name)) continue
    const reference = new RegExp('\\b' + scene.name + '\\b')
    if (graph.sections.some(({ scene: s }) => s.exit.kind === 'locked' && reference.test(s.exit.code)))
      errors.push('Locked script references ' + scene.name + '. Reset or edit in Source.')
  }
  const parents = new Map<Scene, Scene[]>()
  const reached = new Set([root])
  const exits = new Set<Scene>()
  const check = (s: Scene, text: string) => {
    if (!text.trim() || /[<>\x00-\x1f]/.test(text))
      errors.push(s.name + ': enter plain text without angle brackets or control characters.')
  }
  for (const scene of scenes) {
    const { name, speech, exit } = scene
    if (!identifier.test(name)) errors.push('Invalid name ' + name)
    if (scene !== root && counts.get(name)! > 1) errors.push('Duplicate label ' + name)
    for (const line of speech) {
      check(scene, line.text)
      if (!/^\w+$/.test(line.expression) || !graph.expressions.has(line.expression))
        errors.push(name + ': unknown expression ' + line.expression)
    }
    if (exit.kind === 'choice') {
      if (![2, 3].includes(exit.options.length)) errors.push(name + ': choose two or three options.')
      for (const o of exit.options) check(scene, o.text)
    }
    if (exit.kind === 'locked' || exit.kind === 'end') exits.add(scene)
    for (const target of targets(exit)) {
      const dest = labels.get(target)
      if (!identifier.test(target) || !counts.has(target))
        errors.push(name + ': missing link ' + (target || '— choose a label'))
      else if (counts.get(target)! > 1) errors.push('Duplicate label ' + target)
      else if (dest) {
        if (!parents.has(dest)) parents.set(dest, [])
        parents.get(dest)!.push(scene)
      } else exits.add(scene)
    }
  }
  for (const scene of reached)
    for (const t of targets(scene.exit)) {
      const dest = labels.get(t)
      if (dest) reached.add(dest)
    }
  for (const scene of exits) for (const parent of parents.get(scene) ?? []) exits.add(parent)
  if (!errors.length && exits.size < scenes.length)
    errors.push('Cycle without an exit from ' + scenes.find((s) => !exits.has(s))!.name)
  if (![...reached].some((s) => s.exit.kind === 'locked')) {
    for (const scene of scenes) if (!reached.has(scene)) warnings.push('Unreachable label ' + scene.name)
  }
  return { errors: [...new Set(errors)], warnings }
}

export function editDialogue(source: string, graph: Dialogue, scenes: Scene[]) {
  if (source !== graph.source || scenes[0]?.name !== graph.sections[0].scene.name)
    throw Error('Dialogue changed. Reopen this handler.')
  const { errors } = dialogueIssues(graph, scenes)
  if (errors.length) throw Error(errors[0])
  const rows = source.split('\n')
  const nl = source.includes('\r\n') ? '\r\n' : '\n'
  const before = new Map<number, string[]>()
  const remove = new Set<number>()
  function write(span: Span, code: string) {
    const { row, start, end } = span
    rows[row] = rows[row].slice(0, start) + code + rows[row].slice(end)
    if (!rows[row].trim()) remove.add(row)
  }
  function insert(row: number, lines: string[]) {
    before.set(row, [...(before.get(row) ?? []), ...lines])
  }
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  for (const [i, section] of graph.sections.entries()) {
    const { scene, header, lines, terminal } = section
    const next = i === 0 ? scenes[0] : scenes.slice(1).find((s) => s.name === scene.name)
    if (scene.exit.kind === 'locked' && !same(next?.exit, scene.exit)) throw Error('Locked script section.')
    if (!next) write(header, '')
    lines.forEach((span, n) => {
      const line = next?.speech[n]
      if (!same(line, scene.speech[n])) write(span, line ? speechCode(line) : '')
    })
    const extra = next?.speech.slice(lines.length).map(speechCode) ?? []
    if (!same(next?.exit, scene.exit)) {
      const code = next ? exitCode(next.exit) : ''
      if (terminal) write(terminal, code)
      else if (code) extra.push(code)
    }
    if (extra.length) insert(terminal?.row ?? (lines.at(-1) ?? header).row + 1, extra)
  }
  const last = graph.sections.at(-1)!
  for (const scene of scenes.slice(1)) {
    if (!graph.sections.slice(1).some((s) => s.scene.name === scene.name))
      insert(last.next === rows.length && rows.at(-1) === '' ? last.next - 1 : last.next, [
        '',
        ...sectionCode(scene),
      ])
  }
  // Existing rows retain their own separators. A file without a trailing
  // newline needs a new separator before any appended statements.
  const out: string[] = []
  for (let i = 0; i <= rows.length; i++) {
    const added = before.get(i)
    if (added) {
      if (i === rows.length) out.push(nl, added.join(nl))
      else out.push(added.join(nl), nl)
    }
    if (i < rows.length && !remove.has(i)) out.push(rows[i], i + 1 < rows.length ? '\n' : '')
  }
  const after = out.join('')
  const parsed = dialogues(after, graph.file, graph, graph.handlers).find(
    (g) => g.sections[0].scene.name === scenes[0].name,
  )
  if (
    !same(
      parsed?.sections.map((s) => s.scene),
      scenes,
    )
  )
    throw Error('Cannot safely update these script boundaries. Use Source.')
  return after
}
