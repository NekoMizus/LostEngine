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
record(text: string, line: number): { symbol: string; fields: Field[]; end: number } | undefined
fieldUpdate(text: string, field: Field, value: string): string
sectionText(text: string, line: number): string
definitionCopy(text: string, line: number, symbol: string, destination?: string): string
```

`record` takes 1-based header. `Field.line` and exclusive section `end` zero-based. Repeated rows stay separate. `fieldUpdate` preserves prefix, trailing comment and CRLF. Reject CR/LF in value. Use raw source for scripts or missing form.

## Duplicate

`.loc / .npc / .obj` only. New symbol matches `^\w+$`, unique. Without `destination`, `definitionCopy` returns text with new section from recognized fields. UI appends duplicate to original, keeping edits scoped to copy.

[Patch](workspace.md) includes `allocate: { symbol, id: project.nextIds[kind] }`. Worker checks `[symbol]` in after, pack uniqueness, ID = max + 1 ≤32766. Append pack entry then save source. Attempt pack rollback on save failure. Reload catalog after success.

## Visual NPC editor (289)

`packages/editors/npc.tsx` · `packages/formats/npc.ts`

- Edit `.npc` by header line. `npcFields` updates the supplied row or inserts a missing key before trailing blank lines. Remove numbered parts and recolor pairs from the end. Stats 0–5000, size 0–5, respawnrate 0–12000 ticks. Absent stats default to 1 and respawnrate to 100 without writing.
- Use `sectionText(text, line)` for a copy draft. Supply the unchanged file as `destination` to `definitionCopy(draft, 1, symbol, original)` to append the whole section with its comments. The copy source textarea edits only the body. Cancel restores the previous shared draft. Successful standalone allocation selects the copy for placement after reload.
- Resolve modelN/headN by model symbol, readyanim and one or four walkanim symbols via seq. Warn on missing references and keep the value. Use [transient geometry](assets.md) for previews.
- `actionLinks(handlers, 'op3', symbol, category)` resolves `opnpc3` and `apnpc3` independently. Return all declarations at the first matching scope per trigger, in order of symbol, `_category`, then `_`. For example, duplicating Zeke retains `[opnpc3,_shop_keeper]` through category. No scripts are generated.
