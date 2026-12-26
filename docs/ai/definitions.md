# Definitions and scripts

`packages/formats/definitions.ts` · catalog projection

```ts
type Definition = {
  id: number; symbol: string; name: string; fields: Record<string, string>
  file: string; line: number; kind: string
}
type Catalog = Record<string, Definition[]>
sourceDefinitions.read(text: string, file: string, names: Map<string, number>): Definition[]
```

- `[symbol]` header line 1-based. ID from pack else -1. `key=value`. Strip block/line comments. Repeats join with newline. `data=maxhit,2` → `fields.maxhit = '2'`.
- Workspace kinds `loc obj npc flo seq spotanim dbrow if inv dbtable param enum varp`. `dbrow` + `table=magic_spell_table` → `spell`.
- `label(d?)` uses name then normalized symbol. [Assets](assets.md) resolves model links.

## Edit original text

`packages/formats/records.ts` · `packages/editors/source.tsx`

```ts
type Field = { line: number; name: string; value: string; prefix: string; suffix: string }
record(text: string, line: number): { symbol: string; fields: Field[] } | undefined
fieldUpdate(text: string, field: Field, value: string): string
definitionCopy(text: string, line: number, symbol: string): string
```

`record` takes 1-based header. `Field.line` zero-based. Repeated rows stay separate. `fieldUpdate` preserves prefix, trailing comment and CRLF. Reject CR/LF in value. Use raw source for scripts or missing form.

## Duplicate

`.loc / .npc / .obj` only. New symbol matches `^\w+$`, unique. `definitionCopy` returns text with new section from recognized fields. UI appends duplicate to original, keeping edits scoped to copy.

[Patch](workspace.md) includes `allocate: { symbol, id: project.nextIds[kind] }`. Worker checks `[symbol]` in after, pack uniqueness, ID = max + 1 ≤32766. Append pack entry then save source. Attempt pack rollback on save failure. Reload catalog after success.
