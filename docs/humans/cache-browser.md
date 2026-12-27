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

LostEngine recognizes the data file format. A JS5 folder opens with the **500 profile**. The file name alone cannot confirm its revision. Choose the profile that matches your source before interpreting results. The other options are **468**, **681/682** and **OS 217**. The 500 profile uses a matching client reference and generated tests. A real 500 cache remains unverified.

## Measure JS5 coverage

1. Choose **Scan coverage**. Check the archives to include. The browser preselects archives with known definition layouts for this profile.
2. Choose **Scan selected**. For example, select **19 Items** with the 500 profile to count readable item definitions. For 468 or OS 217 use **2 Configs**, which groups items with other data.
3. Compare the rows, then click an archive to see examples of failures. **Cancel scan** keeps a partial report. Run the scan again to start over.
4. Select a **Group · File** button in the report. **Details** shows the fields decoded up to the failure and up to 32 bytes around it. Byte offsets start at zero inside the unpacked file. Use **File ID or name** to check a neighboring file, then **Scan coverage** to return.

**Decoded** means the reader reached the end of that definition. **Unsupported** includes files with no matching decoder and records with an unknown opcode. The reader stops at that opcode. **Damaged** includes truncated values and invalid lengths within a record. A mismatched profile can also cause errors.

The percentage uses files from readable groups. **Container errors** count failed indexes or groups separately, so a checksum failure never becomes a batch of damaged records. An unreadable group might be encrypted. The browser does not load keys, change files or handle extended group numbers. Failure samples are limited, while counts include every file processed. See [version limits](compatibility.md).
