# Change a spell, create or edit a script

Use a practice copy. You can change common spell settings in a form. A script contains instructions that control game behavior and requires more care.

## Try a spell change without saving

1. In revision 289, choose **Assets → Spells**. Search for `wind_strike` and select **Wind Strike**.
2. Click **Edit definition** in the Inspector. Look for `maxhit`, the maximum hit value.
3. Change `2` to `3`. Leave the other fields alone.

![Wind Strike in the Source editor with Fields selected and maxhit changed to 3](../_static/images/spell.png)

4. Click **Review changes**. Look for `data=maxhit,3` on the added line.
5. Choose **Cancel** to return to the form. The new value is still there. To finish without changing the file, click **Review changes** again and choose **Discard changes**.

To keep a deliberate edit, choose **Save file** instead. Check the result by [compiling and playing](building-and-playing.md). Packing a map alone only processes map files.

## Find a script

Choose **Assets → Source files**. Search by filename, part of the folder path or a symbol in the source text. Path matches appear first. Text search is case-sensitive and uses the first 200 matching lines. Each file appears once. Click a file ending in `.rs2` to open RuneScript text. You can also use **References** on an asset to open a matching line.

Check the path above the editor before editing. A single file can contain several related instructions. Click **Close** to leave, or **Review changes** to see exactly what will be written. Saving text can succeed even when it contains errors that prevent compilation.

## Create a RuneScript file

1. In a practice copy, choose **Assets → Source files → New script**.
2. Choose **Folder**. Use **Filter folders** to narrow the list. The editor suggests `scripts/general/scripts` when present. You can also choose `scripts` itself or an existing subfolder. Linked folders are excluded.
3. Enter `practice_file` as the **Filename**. LostEngine adds `.rs2`. Use letters, digits, underscores or hyphens. Choose **Named procedure** and change the suggested **Procedure name** to `practice_greeting`.
4. Choose **Start editing**. You should see the following procedure. It returns immediately and has no effect on the game.

   ```text
   [proc,practice_greeting]
   return;
   ```

5. Click **Review changes**. Check the **New file** path and the added lines. Choose **Save file**. If you have pending map edits, [review the whole batch](saving.md) before choosing **Save all changes**.
6. After reload, search **Source files** for `practice_greeting`. Open `practice_file.rs2` to edit it again. On revision 289, [compile the project](building-and-playing.md) to check the script.

Use **Blank** to start with an empty file. Even an empty draft needs a save. **Cancel** in review returns to editing. **Close** in the editor lets you discard just the script. Neither action creates a file.

Choose an unused procedure name starting with a letter or underscore, followed by letters, digits or underscores. Compilation checks for conflicting definitions. If another program creates your file before you save, choose **Cancel → Change destination** and enter a different filename. Your text stays intact.

## Edit weighted drops

In revision 289, **Drops** lets you change the rewards for one random roll. A weight counts how many integers give that reward. The odds show the exact fraction and a rounded percentage, assuming the script reaches the roll. Different quantities of the same item have separate rows.

1. In a practice copy, open **Assets → Source files**, search for `barbarian.rs2` and open the file under `scripts/drop tables/scripts`.
2. Choose **Drops** and select `[ai_queue3,_barbarian]`. The script draws a number from 0 through 127. The bronze axe receives 0–5 and the staff receives 6–9.
3. Change the first **Weight** from 6 to 4 and the second from 4 to 6. The staff now receives 4–9. The **Unassigned** row still covers 92–127, so 36 outcomes give no reward from this roll.
4. Choose **Apply changes**, then **Review changes**. Only the first comparison should change, from `$random < 6` to `$random < 4`. Choose **Save file** to keep it and [compile the project](building-and-playing.md) to check the result.

You can also type an item symbol and select a suggestion, or change the quantity to a positive whole number. The final `else` reward or unassigned row takes the remaining weight. Reduce another weight first if the total is too high. Zero keeps the branch in the file with no winning numbers.

**Reset** clears pending changes to the current table. **Apply changes** updates the script draft. Apply or reset before switching handlers, jumping to a line or reviewing. **Cancel** in review keeps your draft.

### Understand other drops

**Guaranteed** lists direct rewards such as the fur and raw meat in `bear.rs2` after the hero check. **Configured** shows rewards supplied by NPC settings. Independent rolls and special calls can give additional rewards. They do not use up any of the main roll.

Only simple chains of literal thresholds and item grants are editable. For example, Gunthor's table calls `~randomjewel`. Its row shows the odds of reaching that call, while the actual jewel remains unresolved. The table is read-only. Click a line number to inspect the script. Use **Source** for structural changes or complex logic and check the diff before saving.
