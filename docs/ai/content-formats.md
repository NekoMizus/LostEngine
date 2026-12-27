# Content formats

Paths relative to Content root. UTF-8, LF/CRLF. [Workspace](workspace.md) owns I/O.

## `maps/m<X>_<Z>.jm2`

```text
==== MAP ====
0 25 32: h30 u50
==== LOC ====
0 25 32: 1278 10 3
==== NPC ====
0 25 31: 0
==== OBJ ====
0 25 30: 290 1
```

`level x z: payload`. Single spaces. Level 0–3, local X/Z 0–63. MAP + LOC required. Each section at most once. [Parser](maps.md)

| Section | Payload |
| --- | --- |
| MAP | Unique tile. Space-separated tokens, each prefix once. `h0..255` height, `u1..174` underlay, `f1..32` flags, `o1..255[;shape[;rotation]]` overlay. Shape 0–11, rotation 0–3. Floor value = ID + 1. |
| LOC | `id [shape [angle]]`. ID 0–32766, shape 0–22 default 10, angle 0–3 default 0. Multiple per tile. |
| NPC | `id` (0–65535). Up to 255 per tile. |
| OBJ | `id count` (0–65535, 0–255). Up to 255 entries per tile. |

New squares have 4,096 plane-0 rows at explicit `h1`, a `grassland` underlay and empty LOC, NPC and OBJ sections. Blocked ocean adds the full `water` overlay and `f1`. [Creation](workspace.md#create-a-square) appends terrain and scenery IDs above the highest used ID, using gaps if needed below 65535. Revision 225 skips map IDs. Optional labels use `=name,x,z,1` at local 32,32.

## IDs and sources

- `pack/<kind>.pack` → `decimalID=symbol`, unique IDs + names per file. `map.pack` uses terrain/scenery names e.g. `m50_50`, `l50_50`.
- `maps/labels.txt` → `=name,x,z` world coordinates. Index keeps labels with existing squares.
- `scripts/**` → [definitions](definitions.md) by extension. `.rs2` and `.constant` support raw text. Revision 289 adds [delivery quests](definitions.md#delivery-quests-289), [NPC dialogue](definitions.md#npc-dialogue-289) and [weighted drops](definitions.md#weighted-drops-289) for RuneScript.
- `models/*.ob2` ↔ `model.pack`. `models/*.anim` ↔ `animset.pack` when present. `anim.pack` maps frame symbols. `textures/*.png` ↔ `texture.pack`. Recursive scan, basename match, max 1 MiB per indexed binary.
- See [art editing](art.md) for static OB2, keyframes, inventory icons and interface positions. [Media formats](media.md) cover frame metadata and palettes, `synth.pack` with `synth.order`, and the single `midi.pack` shared by songs and jingles.
