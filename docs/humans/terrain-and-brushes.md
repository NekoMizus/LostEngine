# Paint floors and use brushes

A tile can have a base floor (an **underlay**) and a covering (an **overlay**). A path over grass is a useful way to picture the two layers.

To change heights across several tiles or turn water into walkable ground, use [Sculpt terrain](islands.md#reshape-the-ground).

## Extend an existing path

1. Press **G** to see the tiles. Choose **Sample** or press **I**.
2. Hold **Alt** and click a tile on the path. LostEngine picks the overlay if present, otherwise the underlay. Check that **Paint** is active.
3. Choose **1×1** above the map for a narrow path. Hover over a nearby tile to preview where the brush will land.
4. Hold the left button, drag across a few tiles and release. Inspect the result. Press **Ctrl+Z** once to undo the entire stroke.
5. Press **Esc** to return to selection.

![A 3 by 3 brush selected in the top left, with a patch of tiles highlighted near the wall](../_static/images/brush.png)

## Choose a different floor

In **Assets**, choose **Floors** and click a floor. Its design determines which layer it paints. Painting an underlay can leave an existing overlay covering it. To check, return to **Select**, Alt-click the tile and scroll to **Terrain** in the Inspector.

**Underlay** and **Overlay** show the floor numbers stored on the tile. Zero clears that layer. **Shape** and **Rotation** affect the overlay. **Height** changes the ground and **Flags** hold game settings. Leave unfamiliar values alone until you've checked nearby tiles.

## Cover a larger area

Choose **3×3** or **5×5** to cover a wider strip. Floor, collision and scenery brushes cross existing square edges. They fill in skipped tiles and visit each tile once per stroke, even when you double back. Middle-drag to pan without applying the brush.

Scenery uses the same brush sizes. Sampling scenery with a normal click keeps its shape and rotation. A **5×5** brush can add 25 objects in one click. Use **1×1** for large trees or buildings to avoid overlaps.

## Try a four-square junction

1. In a practice copy of revision 289, go to `3263, 3263`. Choose **Overhead view**, turn on the grid with **G** and select **Collision → Block** with **3×3**.
2. Drag from the center tile one tile northeast to `3264, 3264`. Release. On the original map this blocks 14 tiles and lists four entries under **Unsaved squares**.
3. Press **Ctrl+Z** once to undo all four or [review and save](saving.md) the changes together.

Blue marks a preview waiting for map data. If you release while squares are loading, the editor applies the stroke once they are ready. Press **Esc** to cancel. A missing square or a read error rejects the entire stroke. Use a smaller brush near the edge of the mapped world. For a larger footprint, [sculpt terrain](islands.md#reshape-the-ground) with square or circular brushes up to **31×31** on plane 0.
