import fs from 'node:fs'
import { expect, it } from 'vitest'
import {
  dialogues,
  dialogueLabels,
  dialogueIssues,
  editDialogue,
  greeting,
  type Scene,
} from '../packages/formats/dialogue.ts'

const index = {
  expressions: new Set(['happy', 'quiz', 'neutral', 'confused']),
  labels: dialogueLabels('[label,seth_accept]\n// [label,missing]\n/* [label,seth_decline] */', 'other.rs2'),
}
const template = greeting('seth', index, [])
function read(source = template) {
  const [graph] = dialogues(source, 'test.rs2', index, [])
  const scenes = structuredClone(graph.sections.map((s) => s.scene))
  return { graph, scenes }
}

it.each(['\n', '\r\n'])('round trips literals, stable labels and untouched comments with %j', (nl) => {
  const source = (
    '// [opnpc1,other]\n' +
    template.replace('~chatnpc(', '  ~chatnpc(').replace('help?");', 'help?"); // keep')
  ).replaceAll('\n', nl)
  const { graph, scenes } = read(source)
  expect(scenes.map((s) => s.name)).toEqual(['seth', 'seth_accept_2', 'seth_decline'])
  expect(editDialogue(source, graph, scenes)).toBe(source)
  scenes[0].speech[0].text = 'My "shop" // |Open \\ closed'
  const after = editDialogue(source, graph, scenes)
  expect(after).toBe(source.replace('Hello! Would you like to help?', 'My \\"shop\\" // |Open \\\\ closed'))
  expect(read(after).scenes).toEqual(scenes)
  expect(() => editDialogue(after, graph, scenes)).toThrow(/changed/)
  scenes[0].speech[0].text = '<player_name>'
  expect(() => editDialogue(source, graph, scenes)).toThrow(/plain text/)
})

it('checks closure, reachability and cycles with or without an exit', () => {
  const { graph, scenes } = read()
  const issues = () => dialogueIssues(graph, scenes)
  scenes[1].exit = { kind: 'jump', target: scenes[1].name }
  expect(issues().errors.join()).toMatch(/Cycle/)
  scenes[1].exit = scenes[0].exit
  expect(issues().errors).toEqual([])
  scenes[0].exit = { kind: 'jump', target: 'missing' }
  expect(issues().errors.join()).toMatch(/missing link/)
  scenes[0].exit = { kind: 'jump', target: 'seth_accept' }
  expect(issues().errors).toEqual([])
  expect(issues().warnings).toHaveLength(2)
  scenes[0].exit = {
    kind: 'choice',
    options: [
      { text: 'A', target: '' },
      { text: 'B', target: 'missing' },
    ],
  }
  expect(issues().errors).toHaveLength(2)
  scenes[1].name = scenes[2].name
  expect(issues().errors.join()).toMatch(/Duplicate label/)
  scenes[0].speech[0].expression = 'fake'
  expect(issues().errors.join()).toMatch(/unknown expression/)
})

it('adds and removes a branch without changing the next handler', () => {
  const suffix = '[opnpc1,other]\n~chatnpc("<p,happy>Hi");\n'
  const { graph, scenes } = read(template + suffix)
  const more: Scene = { name: 'more', speech: [], exit: { kind: 'jump', target: 'seth_decline' } }
  scenes.push(more)
  const exit = scenes[0].exit
  if (exit.kind !== 'choice') throw Error('Expected a choice')
  exit.options.push({ text: 'Say "more", please', target: 'more' })
  const after = editDialogue(graph.source, graph, scenes)
  expect(after).toContain('@multi3(')
  expect(after.endsWith(suffix)).toBe(true)
  expect(read(after).scenes).toEqual(scenes)
  const trimmed = editDialogue(after, read(after).graph, read().scenes)
  expect(trimmed).not.toContain('[label,more]')
  expect(trimmed.endsWith(suffix)).toBe(true)
})

it('detects duplicate handlers, including other files, and ignores commented headers', () => {
  const handlers = [{ trigger: 'opnpc1', target: 'seth', line: 1, file: 'other.rs2' }]
  expect(() => greeting('seth', index, handlers)).toThrow(/Duplicate/)
  for (const graph of [
    dialogues(template, 'test.rs2', index, handlers)[0],
    read(template + '[opnpc1,seth]\n').graph,
  ]) {
    expect(dialogueIssues(graph, read().scenes).errors.join()).toMatch(/Duplicate handler/)
  }
})

it('keeps conditionals opaque and falls back for unclear statement boundaries', () => {
  const code = 'if (%quest = 1) {\n  @multi2("A", a, "B", b);\n} else {\n  ~give_reward;\n}'
  const source = '[opnpc1,seth]\n~chatnpc("<p,neutral>Hello");\n' + code
  const { graph, scenes } = read(source)
  expect(scenes[0].exit).toEqual({ kind: 'locked', code })
  scenes[0].speech[0].text = 'Hi'
  expect(editDialogue(source, graph, scenes)).toBe(source.replace('Hello', 'Hi'))
  scenes[0].exit = { kind: 'end' }
  expect(() => editDialogue(source, graph, scenes)).toThrow(/Locked/)
  for (const tail of ['/* comment', 'if (1) {', '~chatnpc("bad);', '[label,broken'])
    expect(dialogues(source + '\n' + tail, 'test.rs2', index, [])).toEqual([])
})

it('inserts speech before an implicit end, moves lines and keeps locked references', () => {
  const source = '[opnpc1,seth]\r\nif (1 = 1) @reply;\r\n\r\n[label,reply]\r\n~chatnpc("<p,happy>Bye.");'
  const { graph, scenes } = read(source)
  expect(dialogueIssues(graph, scenes.slice(0, 1)).errors.join()).toContain('Locked script references reply')
  scenes[1].speech.unshift({ speaker: 'player', expression: 'quiz', text: 'Already?' })
  const after = editDialogue(source, graph, scenes)
  expect(after).toBe(source.replace('~chatnpc', '~chatplayer("<p,quiz>Already?");\r\n~chatnpc'))
  expect(read(after).scenes).toEqual(scenes)
})

it('keeps interpolated strings and nonliteral choices locked', () => {
  for (const code of [
    '~chatnpc("<p,happy>Hi <player_name>");',
    '@multi2("A", a, $choice, b);',
    '~chatplayer("Without a tag");',
    '@multi3("A", a, "B", b);',
  ]) {
    const { graph, scenes } = read('[opnpc1,seth]\n' + code)
    expect(scenes[0].exit).toEqual({ kind: 'locked', code })
    expect(editDialogue(graph.source, graph, scenes)).toBe(graph.source)
  }
})

const areas = '.ai/LostCity/Content/scripts/areas/'
it.skipIf(
  !fs.existsSync(areas + 'area_alkharid/scripts/gem_trader.rs2') ||
    !fs.existsSync(areas + 'area_ardougne_west/scripts/chadwell.rs2'),
)('preserves the 289 gem trader quest and Chadwell shop logic', () => {
  for (const path of ['area_alkharid/scripts/gem_trader.rs2', 'area_ardougne_west/scripts/chadwell.rs2']) {
    const source = fs.readFileSync(areas + path, 'utf8')
    const { graph, scenes } = read(source)
    expect(scenes[1].exit.kind).toBe('locked')
    expect(scenes[0].exit.kind).toBe(path.includes('gem_trader') ? 'locked' : 'choice')
    const text = scenes[0].speech[0].text
    scenes[0].speech[0].text = 'Greetings!'
    expect(editDialogue(source, graph, scenes)).toBe(source.replace(text, 'Greetings!'))
  }
})
