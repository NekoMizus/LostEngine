# Find your way around the editor

![The World panel is on the left, the map in the middle, the Inspector on the right and the Assets tray below](../_static/images/world.png)

## Read the screen

| Where | What you can do |
| --- | --- |
| Top row | Use **File** to [create or open a project](projects.md), [restore a save](saving.md#restore-a-saved-batch) or [compare Git changes](projects.md#compare-saved-changes-in-git). Use **UI → HUD Designer** for [minimap orbs](hud.md). Other menus include [gameplay design](gameplay.md) and [art and audio](art.md). Hover over the folder name to check its location. |
| Toolbar | Choose how clicks behave. **Select** lets you look around safely. Check the plane here before placing anything. |
| **World** on the left | Check the revision. [Choose a layer tool](layers.md) by name, toggle its eye for visibility or use **Objects** to find scenery. **Unsaved squares** lists your edited maps. Click a row to jump to that edit. |
| **Map browser** below World | Jump to a named area, map square or pair of coordinates. Click **+** to [create a square](navigation.md#create-a-map-square). |
| Middle | Explore the 3D map. The highlighted tile and outline mark your selection. |
| **Inspector** on the right | Check the selected object, its position and what else shares its tile. Scroll for more properties. |
| **Assets** at the bottom | Search for things you can place or inspect. **References** shows where the current asset is used. **Prefabs** lets you [reuse saved areas](map-editing.md#save-and-reuse-a-prefab). |
| Bottom edge | Read the map filename, selected coordinates and plane. Click the warning count for diagnostics or **Changes on disk** to [review outside edits](projects.md#merge-a-shared-square). |

Drag the edges between panels to resize them. LostEngine remembers the sizes.

## Try inspecting a tree

Click a tree on the map. Its position appears under **Transform**. Now click **Tree** in **Assets**. You’re looking at the shared design and **Place** is active, so clicking the map will add a tree. Choose **Back to tile** in the Inspector to return to your original selection.

See [placements and definitions](definitions.md) before changing a shared design.
