# Design minimap orbs

Open **UI → HUD Designer** with a Content project open. A HUD is the display around the minimap. Each orb can show a project sprite, a live meter, a number or a combination of the three. You choose what clicking it does independently of what it shows.

You can arrange, simulate and save a layout on all seven [editable revisions](compatibility.md). Use [Play](building-and-playing.md) with a matching 289 or 291 Engine. Revision 289 also includes the HUD in local game exports and managed releases.

## Try a run orb

1. Start with the suggested layout. Opening it leaves your project unchanged. Choose **Run energy** in the list, or pick that preset below the list and click **Add orb**.
2. Drag the orb around the minimap. Turn on **Snap to arc** to follow the rim, or enter **Center X**, **Center Y** and **Diameter**. With an orb focused on the map, use arrow keys for single pixels and hold Shift for five.
3. In **Display**, keep **Run energy** as the metric and **100** as the maximum. Choose **Percentage** for the number. Move **Sample** to 25. Expect a quarter-full meter and **25%**. Check **Active** to inspect the highlighted rim.
4. Open **Style** to choose a sprite sheet and click a frame. Adjust the fill, border, background and active colors. Use **No icon** for a plain meter.
5. In **Actions**, check that **Toggle run** is the left-click action. Click **Try clicks** and left-click the orb. Its rim changes. Right-click it to see the menu. This preview uses sample values and never runs project scripts.
6. Choose **Review files**. In a playable project, **Play HUD draft** starts a muted world from a temporary copy. Sign in, finish any tutorial that locks the controls, and left-click the orb. Expect the normal run setting to change. Closing that test world discards its character saves.
7. Choose **Save HUD** to apply the reviewed changes. Restart Play to load the saved layout.

The suggested layout also shows Hitpoints, Prayer and, where supported, Special attack. An existing saved HUD opens in place of the suggestions. The revision 225 example has no special attack system.

## Arrange and customize

The preview shows a north-up sample around the editor selection. Positions use the original **249 × 160** minimap panel. The upper-left corner is zero. Diameters range from 20 to 48 pixels. A number appears on the side facing away from the map center. The panel bounds include that number. Orbs scale with the game canvas.

- Add up to 16 orbs. **Duplicate orb** copies a design with separate player settings. Move buttons change the drawing order. Later orbs appear on top. Review flags possible overlaps with other orbs or the compass.
- **Undo HUD edit** and **Redo HUD edit** step through changes in the open designer. **Reset layout** returns to the suggestions. Delete all orbs and save to disable the HUD.
- **Keep draft** retains edits in this editor session. Reopen **UI → HUD Designer · Draft** to continue. **Discard design** leaves the last saved layout intact. Save before closing the editor or changing projects. Use [save history](saving.md#restore-a-saved-batch) to restore a saved batch.

| Display choice | Result |
| --- | --- |
| Current stat | Reads a skill's current level, including boosts or drains. The matching base stat is the starting maximum. |
| Base stat | Reads the underlying level. |
| Run energy or Special energy | Uses a 0–100 scale. Actual activation depends on the normal controls, energy, weapon and game rules. |
| Player variable or Varbit | Reads an integer or boolean player variable, or selected bits of one. The suggested maximum is 1 for a flag and 15 for a four-bit value. You can choose a different limit or another live metric. |
| None · static icon | Shows only the chosen sprite. You can still attach actions. |

For example, track an integer charge variable against a maximum of 1,000. A value of 250 fills one quarter of the orb. The fill and percentage stop at 100%. The tooltip still shows the exact current value and maximum. A nonpositive maximum gives an empty meter. **Warn at (%)** turns the number red at or below the threshold. Set it to 0 to turn the warning off.

Use a nonempty sprite frame up to 64 × 64 pixels. Revision 289 can also [edit the sprite sheet](art.md#paint-a-texture-or-sprite). Editing a shared frame changes its other uses.

## Assign actions

Choose **New action** and **Add action**. Give each menu entry a short label. Reorder or remove entries using the buttons beside them. Each orb supports up to eight entries. The first action becomes the initial left-click choice. Set **Left-click action** to **None** for a right-click-only menu. Leave the action list empty for a display-only orb.

Enable **Players can change left-click** to let each player right-click the orb, choose **Set left-click action**, then pick an entry. The check mark identifies the current choice. **Restore designer default** follows the project's choice again. The player can also right-click and use an entry once without changing the default.

### Set up quick prayers

1. Add **Toggle quick prayers** to an orb. Make it the left-click action.
2. In the game, right-click the orb and choose **Set up quick prayers**. Hover over a prayer for its name and level. Unavailable prayers are dimmed. Choosing one removes conflicting choices.
3. Choose **Save quick prayers**. Left-click the orb to activate just that set. Other active prayers turn off. Click again with exactly that set active to turn all prayers off.

The normal level, membership, prayer points and combat restrictions apply. The highlighted rim follows the current left-click action. The character save holds the chosen prayers and default separately for each orb. A new character starts with no prayers selected. Renaming or moving an orb preserves its settings.

### Add a RuneScript action

Under **Actions**, choose **RuneScript procedure**. Select an existing procedure or choose **Create starter procedure**, enter `greeting` after `hud_`, and click **Add action**. Review the files and choose **Save & edit procedure**. The source editor opens the starter. Try this greeting.

```text
[proc,hud_greeting]
mes("Welcome back!");
return;
```

[Save the script](scripts-and-spells.md) and start Play. Choose the action from the orb's right-click menu. Expect **Welcome back!** in chat. Use **Edit procedure** beside a saved action to reopen its source. If you create several procedures together, **Save & edit procedure** opens the first one.

HUD procedures take no arguments and return no values. They run for the clicking character. Check any conditions your feature requires inside the procedure. Only attach actions that players should be able to request directly.

## How the project changes

The layout lives in `scripts/general/configs/hud.json`. Player settings use permanent variables in `scripts/general/configs/hud_prefs.varp` and IDs in `pack/varp.pack`. Starters go in `scripts/general/scripts/`. Review and save these together. Removed actions leave their scripts and allocated variables available so existing saves keep their IDs.

Use a full build to run a HUD. Packing individual maps alone leaves it out. Exported games use LostEngine's player integration and a matching trusted client. The original Engine and client files stay unchanged. If a sprite, variable or procedure changes outside the editor, reopen the designer and review again.
