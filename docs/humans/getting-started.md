# Rotate a tree and pack the map

Use a [practice copy of revision 289](installation.md). You’ll turn one tree, undo the turn, then save and export just that part of the world.

## Find the tree

1. Open your practice copy. In the starting view of Lumbridge, look for the outlined tree by the road.
2. Check the **Inspector** on the right. It should say **Tree**, **ID 1278**. Under **Transform**, look for **X 3225**, **Z 3232** and **Rotation 270°**.
3. If you’ve moved away, enter `3225, 3232` in **Map browser** and press Enter. Click **Tree** under **Tile contents** in the Inspector. This tile also holds grass.

![Lumbridge with the tree outlined beside the road and its rotation shown in the right panel](../_static/images/world.png)

## Turn it and undo it

1. Choose **Select** in the toolbar, then press **R**. Check **Rotation** in the Inspector. It should now read **0°**. A tree can look much the same from different sides, so the number is the easiest way to check.
2. Choose **Edit → Undo**. The number returns to **270°**. If you only wanted to practise, you can stop here.
3. Choose **Edit → Redo**. The number returns to **0°** and **Review & save** appears at the top.

## Check what will change

1. Click **Review & save**. Confirm that the file is `maps/m50_50.jm2`.
2. Look for a line starting with `-` and its replacement starting with `+`. Both mention tree `1278`. The shorter line uses the default rotation of zero.
3. **Check that you opened the practice copy.** Click **Save file** to write the change. If anything looks wrong, choose **Cancel** to return to the map with your edit intact.

![Review changes for m50_50.jm2 showing the old tree line and the shorter replacement above Save file](../_static/images/review.png)

## Make the game files

1. Click **Pack map** at the top right. Packing turns the saved map into files the game can read.
2. Look for **Map build complete** and **4 streams**. Click **Show files**.
3. Find `l50_50` in the folder that opens. This file contains the scenery for the square, including your tree. The editable map stays in the practice folder.

To restore the tree, return to the same square, select it, use **Rotate left** to return to **270°**, then review and save again. Pack again if you also want a new export.

Next, [move around the world](navigation.md) or [place a barrel](objects-and-spawns.md).
