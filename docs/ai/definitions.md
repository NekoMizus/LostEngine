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
setField(text: string, line: number, key: string, value: string, field?: Field): string
removeFields(text: string, fields: Field[]): string
sectionText(text: string, line: number): string
definitionCopy(text: string, line: number, symbol: string, destination?: string): string
```

`record` takes 1-based header. `Field.line` and exclusive section `end` zero-based. Repeated rows stay separate. `fieldUpdate` preserves prefix, trailing comment and CRLF. Reject CR/LF in value. Use raw source for scripts or missing form.

## Duplicate

`.loc / .npc / .obj` only. New symbol matches `^\w+$`, unique. Without `destination`, `definitionCopy` returns text with new section from recognized fields. UI appends duplicate to original, keeping edits scoped to copy.

[Patch](workspace.md) includes `allocate: { symbol, id: project.nextIds[kind] }`. The worker checks `[symbol]` in the proposed source, pack uniqueness and the next ID after all earlier allocations in the batch. Start an empty pack at 0. `maxDefinitionId(kind)` allows up to 2047 for NPCs (11-bit type across all supported JM2 clients), 32766 for other definition allocations. Save the pack and source together and reload the catalog after success.

## Visual NPC editor (289)

`packages/editors/npc.tsx` · `packages/formats/npc.ts`

- Edit `.npc` by header line. `setField` updates the supplied row or inserts a missing key before trailing blank lines. Remove numbered parts and recolor pairs from the end. Stats 0–5000, size 0–5, respawnrate 0–12000 ticks. Absent stats default to 1 and respawnrate to 100 without writing.
- Use `sectionText(text, line)` for a copy draft. Supply the unchanged file as `destination` to `definitionCopy(draft, 1, symbol, original)` to append the whole section with its comments. The copy source textarea edits only the body. Cancel restores the previous shared draft. Successful standalone allocation selects the copy for placement after reload.
- Resolve modelN/headN by model symbol, readyanim and one or four walkanim symbols via seq. Warn on missing references and keep the value. Use [transient geometry](assets.md) for previews.
- `actionLinks(handlers, 'op3', symbol, category)` resolves `opnpc3` and `apnpc3` independently. Return all declarations at the first matching scope per trigger, in order of symbol, `_category`, then `_`. For example, duplicating Zeke retains `[opnpc3,_shop_keeper]` through category. No scripts are generated.

## Monster combat (289)

`packages/formats/combat.ts` · `packages/editors/combat.tsx`

- `combatRows(fields)` groups supported rows by key in source order. A projected parameter field stores everything through the comma and following whitespace in its prefix. Pass that exact field to `editCombat(text, line, key, value, field)` or omit the field to insert an override. Example — changing `param=slashdefence,15` to 20 retains the other parameters. Last occurrence wins. Compare occurrences with `itemChanges` on flattened groups.
- Base levels, `respawnrate` and `attackrange` are direct fields. Range defaults to 0 and accepts 0–32767. Read parameter defaults from `catalog.param`, including explicit `null`. Absent defaults stay absent. Resolve constants through `itemIndex` without rewriting expressions. Sequence and sound types are `seq` and `synth`. Other supported parameters use signed 32-bit integers. `combatIssues(fields, index, baseline)` blocks new errors and counts all parameter rows toward 255.
- `combatLinks(handlers, symbol, category, op2)` selects each trigger independently with the action lookup precedence above. Include player operation and approach only when slot 2 is present. The standard queue roles 1–3 are retaliation, damage and death. A matching declaration can still have conditions that prevent an attack. The read-only viewer checks the indexed header against `window.studio.source(file)`.
- Use [explicit playback links](assets.md) for effective sequences. The standard melee and ranged attacks read `attack_anim`. Magic can fall back to spell data. The default spawn handler computes combat XP unless `combat_xp_multiplier` overrides it.

## Visual item editor (289)

`packages/editors/item.tsx` · `packages/formats/item.ts`

- Pass individual `record` fields to `itemIssues(fields, index, baseline)`. Issues include the row, message and `inherited` flag. Only new issues block review. The [workspace index](workspace.md#project) resolves constants for checks while edits retain the source expression. Full compile checks the entire project.
- Split `param` at the first comma. Resolve names and types from `.param`. Compare field or parameter names by occurrence with `itemChanges`. For example, editing `param=slashattack,9` to `param=slashattack,12` leaves all other parameter lines intact.
- `manwear` and `womanwear` use `model,offset` with signed byte offsets. Other model links take a single symbol. Preview one link as `model` plus numbered recolors through [transient geometry](assets.md). Up to nine contiguous source/destination pairs. Inventory offsets accept signed and unsigned 16-bit forms. Use 0–2047 for angles. See [icon framing and layout edits](art.md#source-backed-previews).
- Use distinct `wearpos`, `wearpos2`, `wearpos3` in order. Actions are `iop1…5` (inventory) and `op1…5` (ground). Weight in g, kg, oz or lb must fit signed 16-bit grams after conversion. Keep suffixes on disk.
- Follow the isolated NPC copy workflow for items. Reject `cert_` symbols synthesized by the packer and names already defined or packed. A standalone allocation selects the saved copy for ground placement after reload.

## Weighted drops (289)

`packages/formats/drops.ts` · `packages/editors/drops.tsx`

- `dropTables(text): DropTable[]` analyzes handlers separately. Lines are 1-based. Token offsets are UTF-16 indices into the unmodified draft. A `reason` makes the table read-only. Direct grants, configured drops, independent checks, special calls and unresolved expressions have separate notes.
- Recognize one standalone `def_int $v = random(N)` immediately followed by `if ($v < T)` and optional `else if` and `else`. Bounds and thresholds are decimal literals. Accept empty blocks or single `obj_add(npc_coord, symbol, count, duration)` grants with literal count and decimal or constant duration. Other bodies can retain branch odds without permitting edits.
- `dropEdits(table)` yields string inputs by occurrence. `dropPreview(table, edits, items)` returns ranges and a blocking error. Pass `project.itemIndex.symbols.get('obj')` as `items`. Use nonnegative weights, positive signed 32-bit quantities and known symbols. The last weight is derived. Each range covers `[start, start + weight)` with odds `weight / N`.
- `editDrops(text, table, edits, items)` checks the current table, replaces only changed thresholds, item symbols and counts, then verifies the parsed result. For weights 6, 4 and 118, setting the first two to 4 and 6 changes only the first threshold. Send the updated draft through the existing [source patch](workspace.md#update-existing-files) review.

## Shop stock (289)

`packages/formats/shop.ts` · `packages/editors/shop.tsx`

- A stocked or restocking `.inv` section exposes Shop. Parse individual `record` fields with `shopStock(fields, itemIndex, shopIndex.objects, baseline)`. Each `stockN=item,count[,rate]` uses a unique 1-based N ≤ min(size, 255). Size and count are unsigned 16-bit. Use packed object IDs below 65535 and nonnegative signed 32-bit rates. Resolve constants without changing source spelling. New errors block review.
- Use `setField` and `removeFields` for single rows and `moveStock(text, stock, from, to)` to rename or exchange keys without renumbering gaps. Example — moving `stock4=a,2,5` to vacant slot 2 leaves slot 4 empty. The packer fills interior gaps with ID 65535, count 0 and rate 0.
- `refill` assumes shared scope, restocking and ordinary stacking. One unit per eligible world tick, 600 ms per tick. Zero and absent rates skip adjustment. With `allstock`, unlisted and zero-target stock also decay every 100 ticks.
- `shopOwners` combines exact NPC `owned_shop` parameters with direct calls from the [workspace index](workspace.md#project). `shopPrice(cost, rates, current, base, itemIndex)` uses shop buy, shop sell and delta in that order. Returns player purchase and resale estimates following standard `calc_shop_value` arithmetic, or undefined for unresolved values. No scripts execute.

## Gem recipes (289)

`packages/formats/recipe.ts` · `packages/editors/recipe.tsx`

- Recipes filters `catalog.dbrow` by `table=gem_cutting_table`. `gemSchema(catalog)` requires one compatible table with indexed, required `uncut_gem:obj`, plus `cut_gem:namedobj`, `level:int`, `experience:int` and `skill_anim:seq`. Optional scalar strings are `product_name` and `level_fail_name`. The optional tuple is `success_rate:int,int`.
- `recipeDraft(original, text, file, line, catalog, itemIndex)` follows the original symbol from its 1-based header. A warning blocks review for ambiguous targets, edits outside the section or new issues. Check required columns, packed references, input uniqueness across files, level 1–99, XP units 0–2000000000 and ordered nonnegative signed 32-bit rates. Preserve constants and repeated unrelated columns. Pass the exact field to `editRecipe(text, line, key, value, field)`. Omit the field to insert a data line or pass undefined for the value to remove the override.
- `successRolls(level, rates)` returns winning outcomes out of 256. Clamp level to 99, floor the low and high interpolation terms separately, add one and cap at 256. Absent rates use table defaults, then guaranteed success. `rewards(units)` uses units / 10 on success and floor((units + 2) / 4) / 10 on failure at 1×. For red topaz, level 16 with rates 100,245 gives 122 winning rolls and 250 units gives 25 or 6.3 XP. Below the level requirement the script consumes nothing and awards nothing.

## Woodcutting progression (289)

`packages/formats/progression.ts` · `packages/editors/progression.tsx`

- `treeSchema(catalog)` requires a unique `woodcutting_trees` table with `tree,loc,LIST,INDEXED,REQUIRED` and scalar integer `levelrequired` and `productexp`. `treeMethods(catalog, itemIndex)` groups scenery by database row. The standard `woodcut.rs2` checks the current level, then awards `productexp` on a successful chop outside special interceptions. Rows containing only `jungle_tree` and `jungle_bush` locations use the Legends' Quest handler without a level check.
- `training(start, target, rate)` takes strings for displayed XP (0–200000000, one decimal place), level (1–99) and optional positive successful chops/hour. It returns a goal and an error string or just an error. Invalid rates suppress time only. `thresholds[level]` uses the Engine's integer tenths, with level 1 at zero. `estimate(goal, level, reward)` rounds up remaining units divided by reward, then rounds elapsed time up to seconds. At 0 XP, target 2, 325 units and 120 chops/hour, expect 3 chops and 90 seconds.
- `treeDraft(original, method, edits)` accepts optional string overrides for `levelrequired` (0–99) and `productexp` (0–2000000000). Only unique decimal data literals in the selected original row can change. Resolved constants are preview-only. Jungle levels are read-only. Block review on a warning and pass the original and resulting text through [source review](workspace.md#update-existing-files). Calculator inputs never enter the patch.

## Combat spell effects (289)

`packages/formats/spell.ts` · `packages/editors/spell.tsx`

- `spellDraft(original, text, file, line, catalog, itemIndex)` follows the selected spell symbol from its original 1-based header. A `reason` disables structured effects. A `warning` blocks review. Require a unique `magic_spell_table` with indexed required integer spell ID and matching scalar or tuple types. The supported shape has `anim`, `spotanim_target` and `sound_success`. Optional phases are `staffanim`, `spotanim_origin`, `spotanim_proj` and `sound_fail`. Leave repeated `convertobj` rows in the generic editor.
- `editEffect(text, effect, i, value)` replaces one trimmed token of the current field. Index zero is the packed seq, spotanim or [synth](workspace.md#project) symbol. Constants resolve for validation. Preserve the other tokens, comments and line endings. Use the existing source patch for review and saving.
- Projectile arguments after the symbol are start and end heights (bytes × 4), launch delay (unsigned 16-bit cycles), angle (byte in 1/256 turns), base flight (signed int cycles), offset (byte in model units) and step (signed int cycles per tile). The target tuple ends in a signed 16-bit height in model units. See [preview timing](assets.md#spell-preview).

## Delivery quests (289)

`packages/formats/quest.ts` · [Worker review](workspace.md#create-a-quest)

- `QuestOptions` takes `title`, `symbol`, `folder`, `npc`, `required: Delivery[]`, `reward: Delivery`, `journal: boolean`, `description` and `dialogue` with the seven keys in `replies`. Each delivery has an object symbol and count. Use `questError(options, catalog, npcHandlers)` for draft validation.
- Example with the default replies and an unused Talk-to action

```ts
const review = ws.previewQuest({
  title: 'Fresh Baking', symbol: 'fresh_baking', folder: 'scripts/general/scripts',
  npc: 'seth', required: [{ symbol: 'egg', count: 2 }],
  reward: { symbol: 'coins', count: 100 }, journal: true,
  description: 'Bring two eggs to Seth.', dialogue: replies,
})
```

- Use distinct packed, defined inventory items. Reject dummy items and certificates. Quantities range from 1 to 2147483647 and must fit the standard 28 slots including the reward. Require unclaimed `opnpc1` and `apnpc1` at all scopes.
- The generated `%quest_fresh_baking` stores 0 for unstarted, 1 for active and 2 for complete. Refusal preserves 0. Only stage 1 can deliver. Check totals and `inv_itemspace` before a continuous remove, reward and completion sequence. Journal buttons read current inventory each time they open.
- Title length is 1–20, symbol matches `^[a-z][a-z0-9_]{0,39}$`. Use printable ASCII dialogue up to 200 characters and journal descriptions up to 300. Exclude angle brackets, `@` and vertical bars. The generator escapes quotes and backslashes.

## NPC dialogue (289)

`packages/formats/dialogue.ts` · `packages/editors/dialogue.tsx`

- Call `dialogues(text, file, project.dialogueIndex!, project.npcHandlers!)` on the current draft. Each graph starts at a standalone `[opnpc1,symbol]` and includes consecutive plain `[label,name]` sections. Section rows are zero-based. Draft declarations replace that file's indexed entries. Unbalanced delimiters or unclear headers disable the graph.
- A scene contains ordered literal `~chatnpc` or `~chatplayer` calls with a leading `<p,expression>`, followed by `@multi2`, `@multi3`, `@label;`, `return;` or implicit end. Use one statement per line. Speech breaks use `|`. Reject angle brackets and control characters in user text. The first unsupported statement locks the remainder of its section.
- For a new conversation, prepare a [blank script](workspace.md#create-a-script) and use `greeting('seth', index, handlers)` as its initial draft for an unused Talk-to NPC. It generates two replies with stable, unique label names. No files change until save.
- Use immutable edits to `graph.sections.map(s => s.scene)`. `dialogueIssues(graph, scenes)` reports blocking errors and unreachable label warnings. Locked and external destinations stop preview and count as potential exits. Reachability warnings are suppressed when reachable locked logic may redirect execution.
- `editDialogue(text, graph, scenes)` rejects stale input, validates, patches changed statements and checks the reparsed graph. Submit the resulting text through [normal review](workspace.md#update-existing-files). Arbitrary Source edits bypass graph validation. Compile to check cross-file references.
