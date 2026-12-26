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
