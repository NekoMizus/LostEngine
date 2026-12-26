# Look inside a cache

A cache is a collection of files prepared for the game. You can browse it without changing anything. To edit the world, open its [Content folder](installation.md) instead.

## Inspect a local build

1. [Compile a revision 289 project](building-and-playing.md).
2. Choose **File → Browse cache → Latest build**. This option appears when your latest build in the editor is a full build.
3. In **Archives**, choose **0 JAG**. Click a row under **Groups**, then a row under **Files**.
4. Check **Details** for the file size, a checksum labeled **CRC** and a short preview of the bytes. A number in place of a name is normal.

To find a particular group, type its number in the **ID** box. Use **Show more groups** to reveal more results.

## Open an existing cache

Choose **File → Browse cache → Open cache** and select the folder containing the data file and its matching index files.

| Data file | What to look for alongside it |
| --- | --- |
| `main_file_cache.dat` | Matching `main_file_cache.idx` files with numbers at the end |
| `main_file_cache.dat2` | Numbered indexes plus `main_file_cache.idx255` |

LostEngine uses the file layout to choose a reading profile. **JS5 · 500** can display some scenery and item fields, including names when available. Encrypted groups, extended group numbers and some types of data are unsupported. See [version limits](compatibility.md).
