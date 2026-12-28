# View and import assets from another revision

Use **File → Asset viewer** to explore a Content folder or cache without opening a project. Use **File → Import assets** to compare one of those sources with the saved files in the open project. You can import into Content revisions 225, 244, 245.2, 254, 274, 289 and 291.

## Choose a source

- **Choose folder** accepts Content with `pack/model.pack` or a disk cache with `main_file_cache.dat` or `main_file_cache.dat2` and its numbered indexes. JS5 needs `.idx255`.
- **Open cache ZIP** accepts an OpenRS2 disk cache. Keep the archive intact. LostEngine unpacks the cache files into a temporary directory and removes it when you close the viewer.
- **Current project** in the viewer opens saved Content. The **Assets** tab also opens the viewer on the selected category. In the [cache browser](cache-browser.md), **Asset viewer** starts from the current group or definition file. Closing it returns to the cache.

Check the Content revision or JS5 layout before scanning. LostEngine recognizes known configuration archives and locks the layout when verified. Otherwise choose 468, 500, 681 / 682 or Old School 217 to match your files. The 500 layout has generated test coverage and still needs confirmation with a real cache.

For JS5 maps, use **Load keys** with the matching OpenRS2 JSON if you have it. Without a readable scenery group you can still view available terrain or update that layer of an existing square. A new square needs both layers.

## Inspect an asset

Choose **Scan assets** in the viewer. Search by name, symbol, alias or file. Enter `#138` for an exact ID or `7/138` for a cache archive and group. Choose an asset type to narrow the list.

- Drag a model or use the arrow keys to rotate. Scroll to zoom. Pick a variant to inspect a head, worn item or scenery shape.
- Choose a sequence and play or scrub through frames. For an animation set or sequence, enter a subject such as `npc:0` or `model:123` under **Preview on**. The chosen model needs compatible animation labels.
- Zoom a graphic or choose **Show sheet** and click a frame to inspect it. Bitmap fonts open on the full glyph sheet. Use the audio controls to audition sounds and tracks. Interface previews show a layout sketch.
- Select a map plane and layer. Hover to see local tile coordinates, heights and placements. In a comparison, **Differences** highlights changed tiles in orange after matching IDs.
- **Properties** lists source fields and any available fingerprint. **Dependencies** leads to assets the current entry needs. **References** lists assets that use it. Use the back arrow to return.

### Add dictionary names

The viewer searches offline. It uses Content symbols, definition names, JS5 name hashes from [RuneStar](https://github.com/RuneStar/cache-names) and [Joshua-F](https://github.com/Joshua-F/cache-names), and model fingerprints from Lost City 377. An unnamed model or animation can also appear under the name of an asset that uses it. **Names** shows the evidence and confidence for each alias. A shared numeric ID or a name suggestion alone never authorizes a replacement.

Before scanning, choose **Reference Content** to index a local project's names and model fingerprints or **Load names** for a local asset pack, RuneLite gameval Java file or [tab-separated dictionary](../ai/asset-import.md#dictionary-inputs). To label just one result, open **Names**, enter a **Local alias** and choose **Save alias**. These names persist locally and leave project files unchanged.

## Review changes

1. Save or discard pending edits and finish any gameplay drafts. Open **Import assets** from **File**, **Assets** or an open cache. Choose a source and select **Compare assets**. Nothing is selected initially.
2. Filter by type, status or confidence. Compare **Current** and **Incoming** side by side. **Add new** and **Update** cover matching results across pages and preserve explicit choices. **Clear** affects the filter. **Clear all** resets the review.
3. For an **Ambiguous** entry, choose a candidate or search **Find destination** by name or exact `#ID`. **Reuse existing** points dependencies at that asset without changing its files. **Update existing** replaces the chosen target while keeping its ID and symbol. **Import separately** assigns a free ID and symbol where possible. **Skip** leaves it out.
4. Check **Changes** for definitions and map squares. Toggling a field selects the update. Unchecked fields and layers keep their existing values. For existing definitions, check weight, equipment slots and tradeability individually. New definitions include all supported fields. NPC and item spawn layers are always opt-in. Unavailable fields stay locked.
5. Review **Selected & issues**. New dependencies appear as required. Existing matches are reused unless you select an update. Resolve missing or uncertain matches or deselect the asset that needs them. Open the issue count and choose **Show all issues** to search the reasons. **Deselect affected** drops all blocked choices and any selections that depend on them.
6. Choose **Review files**. Search the file paths to check text changes and binary sizes. For example, search for `pack/model.pack` to inspect new model registrations. The validation result applies to the whole batch. **Back to choices** lets you revise the selection. **Apply import** writes to the open project, reloads it and records one backup. Use [File → Save history → Restore batch](saving.md#restore-a-saved-batch) to undo it.

When a cache references an asset with several identical copies, an existing definition can still appear as **Unchanged**. A new definition that needs the same asset asks you to choose which copy to use.

For example, compare a second copy of Content in which an NPC has a different name and description. Find the NPC under **Updated**, leave only `name` checked, then review the files. Only the name should change. After applying, the original description and script parameters remain in place.

## Compatibility and limits

The importer converts supported models, frame sets, sequences, definitions, map layers, sprites, textures, fonts, title graphics, static interfaces, synthesized sounds, songs and jingles. It checks references and target limits, packs changed maps and runs a full build on a private copy when a matching compiler is available. Check **Review files** to see which checks ran.

Some client features have no equivalent in older projects. Examples include weighted skeletons, procedural materials, scripted interfaces and newer definition opcodes. A geometry preview may still be available. HD environment records and frame sound cues stay in the source. Fixed graphics require compatible layouts. A full ID range, such as a floor or texture palette, needs an explicit existing match. The shared sprite index has a 65,535-byte limit. If the selection exceeds it, choose fewer sheets or reduce their palette and frame counts. A cache contains client data and cannot supply missing game scripts, server parameters or spawn lists. Review any source-only properties before applying.

The source stays read-only. If files change during review, reopen the source and compare again. A restore stops if an affected file has changed since the import. See [save conflicts](saving.md) for recovery.
