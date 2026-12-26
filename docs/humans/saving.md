# Review, save or discard changes

Map edits stay in the editor until you choose **Save file**. That button writes directly to your open Content folder. Check the folder name at the top and keep a backup of anything important.

## Read the review

1. On the map, click **Review & save** or press **Ctrl+S**. In the source editor, use **Review changes**.
2. Check the filename at the top. A line beginning with `-` will be removed. A line beginning with `+` will be added. Other lines show where the change fits.
3. If you duplicated a definition, also check the new ID and name that will be added to the listed `.pack` file.

![Review with a minus sign on the original line and a plus sign on the replacement](../_static/images/review.png)

| Button | Result |
| --- | --- |
| **Cancel** | Return to editing and keep your draft. |
| **Discard changes** | Drop the draft. For a map, restore the last saved text and clear undo history. |
| **Save file** | Write the change. A successful map save shows **Saved**. Saving a definition or script reloads the project. |

If the review appeared while switching squares, opening a source file or building, choose what to do with the draft and then repeat your original action.

For a [generated island](islands.md), **Save all changes** includes the map label and any NPC, script and Port Sarim changes in the review. Saving this batch reloads the project. Undo the draft before saving if you want to remove the island.

## Undo a mistake

Use **Ctrl+Z** for a map edit and **Ctrl+Shift+Z** to redo it. If the edit has already been saved and is still in the undo history, undo it and **save again** to update the file. Changing squares or reloading the project clears the history. Use your backup to restore earlier files.

## If the file changed elsewhere

LostEngine blocks a save when the file on disk differs from the version you opened. Keep a separate copy of any text or notes you want to reuse before discarding the draft. Choose **File → Reload project**, inspect the latest version and reapply only the changes still needed. [Troubleshooting](troubleshooting.md) covers other save errors.
