# Change a spell or open a script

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

Choose **Assets → Source files**. Search by filename or part of the folder path. Click a file ending in `.rs2` to open RuneScript text. You can also use **References** on an asset to open a matching line.

Check the path above the editor before editing. A single file can contain several related instructions. Click **Close** to leave, or **Review changes** to see exactly what will be written. Saving text can succeed even when it contains errors that prevent compilation.
