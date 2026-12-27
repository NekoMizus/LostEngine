# Boss encounters · 289

`packages/core/{boss,create-boss,boss-assets,design}.ts` · [Walkthrough](../humans/gameplay.md#design-a-two-phase-boss) · [Gameplay transaction](gameplay.md)

```ts
type Boss = {
  kind: 'boss'
  name: string
  base: string
  hp: number
  threshold: number
  respawn: number
  style: 'stab' | 'slash' | 'crush'
  strike: string
  meleeTicks: number
  projectile: 'crossbowbolt' | 'iron_arrow' | 'steel_arrow'
  shoot: string
  rangedTicks: number
  ranged: number
  range: number
  message: string
}
newBoss(): Boss
bossError(g: Boss): string
lastRangedHp(g: Boss): number
bossLife(g: Boss, hp: number, ranged?: boolean): { hp: number; ranged: boolean }
```

Pass `{ ...newBoss(), name: 'Night Warden' }` to `previewGameplay`. Expect `links` and four patches for `pack/npc.pack`, `boss_night_warden.npc`, `.varn` and `.rs2`. Submit only `reviewId` to `createGameplay`. Place the allocated NPC separately. No map edit.

- Require an attackable registered base with models, no timer and no direct or category combat/AI overrides. Allow the inherited category death table in `scripts/drop tables/scripts`. Check ownership, combat procedures, variables, constants, parameter types, linked items, models, sounds, projectile effects, sequences and packed frame IDs on disk. Compare source and asset snapshots on save.
- HP 2–5000, threshold 1–99%, require `floor((hp * threshold - 1) / 100) >= 1`. Ranged level 1–5000, range 2–10 tiles, cooldowns 1–100 ticks, respawn 1–12000 ticks. `strike` and `shoot` are sequence symbols. Use a plain 1–80 character transition message.
- `ai_queue2` delegates to `npc_default_damage`, `ai_timer` to `npc_poison_timer`. After either, latch the integer `%boss_<name>_phase` only if alive and `current * 100 < base * threshold`. Preserve it through healing and target loss. The engine resets integer NPC variables on each spawn. Leave `ai_spawn` and `ai_queue3` to Content for XP, credit and drops.
- `ai_queue1` uses standard retaliation and preserves the pending action delay. `ai_opplayer2` delegates melee. Phase two uses `ai_applayer2`, engine target and line-of-sight checks, ranged hit roll, max hit, projectile and delayed player damage. Both phases use `%npc_action_delay`. The model and category stay fixed.
