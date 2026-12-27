# Create art and audio

Open a [practice copy](installation.md) of revision **289** and choose **Art** in the top row. Finish pending map edits first. You can switch between tools using the tabs. If you have unsaved edits, switching assets or tabs can discard them after confirmation.

| To work on | Start in **Art** | What you save |
| --- | --- | --- |
| A new or existing 3D model | [Import model](#import-a-model) or [Edit mesh](#reshape-a-copy) | A separate model and ID |
| A limb that needs to move | [Animation labels](#assign-animation-labels) | A model copy with one label per vertex |
| An existing animation | [Animation timeline](#make-a-gesture) | A new set, frame IDs and sequence |
| A texture or sprite | [Paint texture or Sprites](#paint-a-texture-or-sprite) | The existing PNG, with its current dimensions and references |
| An item picture | [Inventory icons](#frame-an-inventory-icon) | Item definition fields |
| An in-game window | [Interface layout](#move-a-shop-component) | Component fields in the interface source |
| A sound effect | [Sounds](#import-a-sound) | A new effect, ID, packing order entry and optional NPC change |
| A background track or jingle | [Music](#import-a-song-or-jingle) | A new MIDI file and ID |

For a binary asset, choose **Review changes** to see the destination, size and related edits. **Cancel** returns to the draft. **Save asset** writes all reviewed files and reloads the project. If a file changed on disk, reload and inspect it before making a fresh review. Use [source review](saving.md) for definitions and layouts. Map undo cannot reverse a saved asset.

Use lowercase letters, digits and underscores for a new asset symbol. Start with a letter and keep it within 40 characters. Choose a unique name. Local imports are limited to 1 MiB, with a smaller limit for sounds. Use **Build → Compile project · 289** or **Play muted** to test the result with the [optional Engine setup](building-and-playing.md).

## Import a model

1. Export a Wavefront OBJ with triangular faces. Choose **Art → Import model → Choose OBJ** and select the file. This importer reads geometry from the OBJ itself. It ignores material libraries, UVs and normals.
2. Choose the up axis. The grid highlights one tile, which spans 128 game units. Adjust **Units per OBJ unit** and **Center base on tile**. Turn centering off to keep the file's origin.
3. Drag to orbit. If you see the inside instead of the outside, use **Reverse winding**. Pick the single face color. The preview shows rounded coordinates. Increase the scale if rounding collapses a face.
4. Name the model, for example `practice_peak`. Review and save. Expect the new model in the Inspector.
5. Choose **Use in scenery copy**, search for `crate` and select it. Inspect the new model field, give the copy a unique symbol and save it. Click a tile to place the copy and review the map separately. Existing crates keep their original model.

Only static, untextured geometry is supported. The limit is 4,096 vertices and 4,096 triangular faces. Large jumps between successive vertices may exceed the format's signed delta range. Check the reported line in the OBJ or export at a smaller scale.

## Reshape a copy

Select a model and click **Edit mesh** in the Inspector, or use **Art → Edit mesh**. Models with labels, textures, alpha, per-face priorities or unsupported render flags stay read-only. You can still inspect them.

- Select **Vertex** or **Face**. Click in the preview or choose an index in the list. The readout uses whole game units, with positive Y pointing up.
- To raise a peak, select its vertex, choose **Y**, set **Delta** to `8` and click **Move vertex**. **Snap** rounds the movement to the chosen interval. Moving a face also moves any adjoining faces sharing its vertices.
- Choose **Face**, pick a color or enter the packed HSL value, then click **Recolor face**. **Undo** reverses one action. Saving creates a new model. Only a definition that you explicitly link to this copy will use it.

## Assign animation labels

Use **Art → Animation labels**, or click **Animation labels** in a model's Inspector. Start with a plain OB2 such as the [imported peak](#import-a-model). This tool also opens copies that already have vertex labels. The other mesh restrictions still apply.

1. Choose `practice_peak` and animation set `anim_69` in the supplied 289 project. The list includes sequences that start in each set. Sets with unsupported transforms are disabled.
2. Click **All visible**, choose **Label 0** and click **Assign 0**. The square markers turn into colored dots. Each vertex has one label. A single transform can affect several labels.
3. In **Rest pose**, drag a box around the tip. Select label 1 in a transform row and click **Assign 1**. Scrub to frame 3384. Expect the tip to move while the base stays in place. Switch back to **Rest pose** to compare.
4. To test a shared joint, search **Add preview part** for a labeled model and choose it from the results. The pivot uses matching vertices from every part. Click the crosshair in an active pivot row to mark the joint and see its packed X, Y and Z coordinates. Positive Y points down. Remove the extra part with its × button. Only the first model is editable.
5. Name the copy `practice_peak_rig`, review the model and ID, then save. Reopen the copy in **Animation labels** and choose the same set to repeat the preview. Link it to a definition and sequence separately.

Click a dot or use the vertex index and **Pick vertex** for an exact selection. A box selects through the mesh. Shift toggles membership. Right-drag or turn on **Orbit** to rotate. Use the eye button to hide the vertex markers and inspect the surface. Turn them back on to resume box selection. **Select label** picks the visible vertices with that ID. **Hide** and **Isolate** hide points and their adjoining faces while keeping their contribution to pivots. **Show all** restores visibility. **Undo** reverses assignment and visibility changes.

**Clear** leaves square, unassigned vertices that stay still and contribute to no pivot. Label 0 is a real assignment. OB2 needs a byte from 0 to 255 for every vertex before saving. For a stationary part, choose an ID outside the current skeleton. Another set could use that ID. At least one ID on the edited model must match the chosen skeleton.

Active rows show the frame's transform values. A dashed ID is missing across all preview parts. Empty movement groups have no effect. An empty pivot uses the origin plus any offset. An inferred pivot is supplied during playback. An unused group appears in the skeleton but no frame calls it. The combined preview supports up to 4,096 vertices and 4,096 faces. In a multipart preview, coincident vertices count once. The first part at a shared point supplies its label. Use the same part order in the game. Loose vertices outside the combined faces and texture axes do not contribute. Skeleton creation and weighted skinning are unavailable.

## Make a gesture

1. Open **Art → Animation timeline** and select `chicken_ready`. The actor selector lists linked models first. For an unlinked sequence, search for an actor with a compatible skeleton.
2. Click the first frame and **Duplicate frame**. Select the new pose. The arrow buttons move it along the timeline. The trash button deletes it.
3. Choose a translation group. Turn on **Highlight** and choose **All labels** or a single label to see affected vertices. Edits always apply to the full transform group. Set **Y** to `-8` and press **Enter**. In this tool negative Y moves up. Rotations use 256 steps per turn and scale 128 means original size.
4. Set **Frame delay** to `6` and **Override** to `0`. A nonzero override takes precedence. If both are zero the delay is one tick. Each tick lasts 20 ms. The NPC preview includes the client's extra idle tick. Scrub or play to check all three frames.
5. Name it `practice_peck`, review the new animation, three pack changes and sequence source, then save. **Use in NPC copy** opens a separate definition with the new idle animation. Choose `chicken` and check **Idle**. Save and place the copy to see it alongside an unchanged chicken.

The timeline copies poses and timing onto the existing skeleton. It supports up to 255 frames from one set. Secondary frames, animated face alpha and other unsupported transforms are read-only. Skeleton structure, pivot groups and vertex membership stay fixed. Choose an actor with the same body structure when linking a copy.

## Paint a texture or sprite

**Paint texture** edits a registered 64 × 64 or 128 × 128 texture. Check the tiled sample and the linked floor or model. Where there is no link, the editor uses a sample floor.

**Sprites** opens a sheet browser. Choose a frame by its zero-based number. For example, `graphic=tradebacking,0` uses frame 0 of `tradebacking`. The reference list includes each matching interface line. Click a reference to inspect its component. A link to `activegraphic` opens the active variant. Toggle **Preview active graphic** in the layout to compare it with the default image. Save or discard edits before leaving the sheet.

1. Choose **Pencil**, **Fill** or **Eyedropper**. Alt-click also samples a color. Switch **Grid** on and zoom in to see individual pixels. **Transparent** paints the magenta used for empty pixels. **Undo** removes the last stroke, fill or replacement.
2. To replace the image, choose a non-interlaced PNG the size of the selected frame. Fully transparent pixels become magenta. Partial transparency is unsupported. Sheet dimensions and frame order stay fixed.
3. Review **Before**, **After** and **Packed**. All frames share 255 palette entries including magenta. A reduction can change the appearance of neighboring frames after compilation. Inspect the affected frame numbers and accept the reduction only if it looks right. When available, **Match original palette** maps the edited frame to the closest colors in the source palette. You can undo it.
4. **Save asset** replaces the PNG. Reopen the texture or sprite to check the result. The original ID and all links are preserved. Every use of the edited pixels will see the change.

The editor blocks a packed palette that overflows or changes transparency. On large frames, leave at least one nontransparent pixel within the first 256 columns and within the first 256 rows. The client stores the trimmed offsets in single bytes. Fully empty frames are allowed. Split backgrounds and unknown sheet layouts are read-only. Keep the original frame metadata in `sprites/meta/`. The editor accepts images up to 2,048 pixels on either edge and 524,288 pixels in total.

## Frame an inventory icon

Open **Art → Inventory icons** and select `bronze_2h_sword`, or open the [item editor](definitions.md#design-an-item). **Before** and **After** show the inventory model enlarged and at 32 × 32. Swap the backgrounds to check contrast.

1. Drag **After** to rotate. Shift-drag or select **Pan** to move the model. Use the zoom buttons to adjust its size. Watch for a clipping warning.
2. Click **Reset icon framing** to restore the six original settings. Other item edits are kept.
3. Click **Edit icon values**. Try changing only `2dyan` from `1396` to `1420`. Review changes. Expect just that line in the diff. **Save file** stores the framing on the item.

Angles `2dxan`, `2dyan` and `2dzan` use 0–2047 for a full turn. Smaller `2dzoom` values bring the model closer. `2dxof` controls horizontal placement. `2dyof` affects both height and depth. The preview uses the inventory model even when the separate 3D view shows a worn part. Check the result in Play for textured or translucent faces, brightness, face ordering, stack variants and certificates.

## Move a shop component

1. Open **Art → Interface layout** and search for `shop_template.if`. Choose **com_0** in the tree. Selecting a component shows its local position, parent and resolved position in the 512 × 334 client area.
2. Set **Snap** to 4 px. Focus the canvas and press **Right**. X should change from 12 to 16. Drag to move a component, drag the corner to resize, or use the numeric fields. Shift plus an arrow resizes. **Undo layout** or Ctrl+Z on the canvas reverses a change.
3. Check **Source**. The first graphic should move four pixels while **com_1** stays at X 12. Review and save. Reopen the file or trade with a shopkeeper in Play.

The blue outline marks the parent. A clipped selection turns red. Select a hidden layer or one of its children in the tree to reveal it without changing `hide=yes`. Missing images, runtime text and unsupported components use labeled outlines. Inventory width and height are slot counts. The outline includes slot margins. Drag the corner or use Shift plus an arrow to resize by whole slots. Individual slot offsets are omitted. Text widths are approximate and graphics draw at their native size. Scripts stay inactive. Fix invalid dimensions or parent cycles in **Fields** or **Source**. Layout edits preserve component IDs, section order and interface packing order.

## Import a sound

Open **Art → Sounds**. Select a sound to see its ID, order, path and references. **Needs attention** lists issues such as an unregistered file, missing source or duplicate basename. Only supported files can be auditioned. Set the volume before **Audition** and use **Stop** to end playback.

1. Choose **Import sound** and select a local `.synth` effect. Use a unique symbol such as `practice_chirp`. The effect must fit 65,535 bytes, with at most ten tones of up to ten seconds each and total duration below twenty seconds.
2. Optionally enter a registered NPC symbol and choose `attack_sound`, `defend_sound` or `death_sound`. This affects every spawn of that NPC. Choose a copied NPC to limit the change.
3. Review the file, its new numeric ID, the appended ID in `synth.order` and any NPC edit. Save. The sound reopens under its new ID. Its position in the packing order can differ from its ID.

The preview plays one pass. Noise and filters can sound different in the client. An NPC script must use the selected parameter for the effect to trigger. Use **Play** with sound enabled to test that trigger.

## Import a song or jingle

Choose **Art → Music**. Filter by **Songs**, **Jingles** or **Needs attention**. Select a track to inspect its file, ID, track count, duration and references, including mapped music areas. The list finds literal references. Scripts can also choose music dynamically.

Choose **Import MIDI**, select a local `.mid`, set **Category** to **Background song** or **Jingle** and give it a unique symbol. Save after checking the file and ID. Both folders share the same ID list, so a jingle cannot reuse a song's name. Registration preserves the file bytes. Add a script or area trigger separately to hear it in the world.

Supported files use standard format 0 or 1 with ticks per quarter note. **Audition** plays up to 30 seconds using simple tones, without instrument programs or controller effects. Playback starts only on request and stops when you change the selection or close the tool.
