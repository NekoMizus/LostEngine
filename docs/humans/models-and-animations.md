# Preview a model or animation

A model gives something its shape. A texture adds surface detail. A sequence is a series of poses played in order. Drag left or right across the large picture in the Inspector to see the model from another angle.

## Watch a character walk

1. Open **Assets → NPCs** in revision 289. Search for `Hans` and click his picture. Stay in the Inspector so you don't accidentally place a spawn on the map.
2. In the menu below the preview, choose `human_walk_f`. Click the small triangle under the menu to start **Play animation**.
3. Watch the frame counter advance. Click **Pause animation**, then drag the slider to examine a pose. Moving the slider also pauses playback.
4. Choose **Back to tile** when finished.

![Hans in the Inspector with human_walk_f selected and the frame slider at 1 of 8](../_static/images/animation.png)

The large **Play** button on the top toolbar launches a [local world](building-and-playing.md). Use the small button under the picture for the animation alone.

To change the animation or compare two sets of body parts, [open the NPC editor](definitions.md#design-an-npc). Its **Draft** preview follows unsaved edits.

The [revision 289 item editor](definitions.md#design-an-item) lets you inspect inventory, worn and chat-head models separately. Use the selector above the preview to switch parts.

In revision 289, **Edit animation** opens the [timeline](art.md#make-a-gesture) for the selected sequence. Use **Edit mesh** on a static model to [reshape a copy](art.md#reshape-a-copy), **Animation labels** to [move part of a model](art.md#assign-animation-labels) or **Paint texture** to [change the shared surface](art.md#paint-a-texture-or-sprite).

## Check a missing preview

- Select **Models** or **Textures** under **Assets** and search for the name. **Linked assets** in the Inspector can take you to related files.
- Animation controls appear when the selected asset has a linked sequence with usable frames. Some assets have a still picture only.
- Choose **View → Diagnostics** to check for missing files. The editor approximates lighting and materials, so verify important visual changes in a playtest.
