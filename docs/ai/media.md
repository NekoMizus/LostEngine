# Image and audio assets

Revision 289. The [HUD designer](hud.md) can also read `sheet('sprite', symbol)` on other editable profiles. See [art review](art.md#review-a-binary-change) for import, validation and save. The renderer accesses these methods through `window.studio`.

```ts
spriteList(): Promise<{symbol: string; file: string; reason: string}[]>
sheet(kind: 'sprite' | 'texture', symbol: string): Promise<Sheet>
media(kind: 'synth' | 'midi'): Promise<Media[]>
audio(kind: 'synth' | 'midi', file: string): Promise<AudioFile>
references(kind: 'sprite' | 'synth' | 'midi', symbol: string, frame?: number): Promise<Match[]>
```

## Paint one frame

- `packages/core/images.ts` enumerates sprite paths lazily. Decode on selection. Known names follow Engine's `tools/pack/sprite/Images.ts`. Split `back`, unrecognized names and unsupported layouts are read-only. Texture IDs 0–49 in `texture.pack` require one 64 or 128 pixel square. Non-interlaced PNGs only. Validate chunk bounds and CRC, dimensions (≤2048 each, ≤524288 pixels) and inflated length before Jimp.
- `Sheet` includes `file, symbol, id?, reason?, version, image, layout`. Read the first `widthxheight` row of `<folder>/meta/<symbol>.opt` for tiled sheets. Frame indices are zero-based in row-major order. `Pixels` stores `width, height, pixels: Uint32Array` with 24-bit RGB. Magenta `0xff00ff` is transparent. PNG replacements map zero alpha to magenta and reject partial alpha.
- Load `sheet('sprite','magicon')`, then `framePixels(sheet.image,sheet.layout,2)` from `packages/formats/pixels.ts`. Paint on the copied frame. `references('sprite','magicon',2)` returns matching graphic, activegraphic and inventory slot lines in interfaces. Use the matched file and line to open the source.
- Preview `{kind, symbol, version, frame:2, part}`. The version covers original bytes and layout inputs. Replace exactly one same-size frame. Palette count includes magenta across the whole sheet. Above 255 simulate Jimp quantization to 255 colors, compare with the previous packed sheet and list changed neighbor frames. Require explicit UI acceptance of reduction. Block palette overflow, changed transparency or trimmed frame offsets above 255. Allocate a dedicated RGBA buffer before quantization. Jimp reads the entire backing buffer, which can contain other data in a cloned Node buffer. `matchPalette` remaps opaque pixels to the nearest original colors when the original fits. Review leaves disk untouched. Reload materials after saving.

## Audio libraries

- `packages/core/media.ts` joins relative file paths and ID packs by basename. Report missing, duplicate and unregistered entries. Sounds expose 1-based order positions separately from IDs. Read synth bytes only on selection. MIDI listing reads bounded metadata. `audio` revalidates selection and returns bytes, duration in seconds and optional track count. Errors leave the entry read-only.
- `references` returns literal matches with a 1-based line. Check declared `.param` and `.dbtable` types for field and tuple matches. Skip comments and dialogue strings. Script matches are heuristic. Music also joins `music.track` to `musicregion.musicdata` for area links. No inference of dynamic script values.
- `{kind:'synth', symbol, bytes, npc?:{symbol,parameter}}` creates `synth/<symbol>.synth`. Append a free ID ≤999 to `pack/synth.pack` and that ID to `pack/synth.order`. For assignment require a synth-typed `attack_sound`, `defend_sound` or `death_sound`. Update or append one NPC parameter in the same batch.
- `readSynth` in `packages/formats/synth.ts` parses up to 65535 bytes, ten tone slots, envelopes, modulations, five harmonics per tone, echo, filter and loop points. Bound tones to 10,000 ms and total duration to 19,998 ms. `synthPreview` produces one approximate mono pass at 22050 Hz.
- `{kind:'midi', symbol, bytes, category:'song'|'jingle'}` creates `songs/<symbol>.mid` or `jingles/<symbol>.mid` unchanged. Both share `pack/midi.pack` and one basename namespace. Add triggers separately. `readMidi` in `packages/formats/midi.ts` accepts SMF 0 or 1, PPQN, ≤128 tracks, ≤150000 events, ≤1 hour and ≤1 MiB. Validate chunk boundaries, running status, event lengths, tempo and track endings. Preview up to 30 seconds with up to 32 simple voices.
- `packages/editors/audio.tsx` starts Web Audio only on **Audition**. Stop the source and close its context on stop, natural end, review or component unmount, including selection and project changes.
