# Set up LostEngine

LostEngine runs on your desktop. It needs two folders. **LostEngine** contains the editor. **Content** contains the world you want to edit.

You’ll need [Node.js](https://nodejs.org/en/download) 24 or newer with npm, a desktop that supports WebGL 2 for the 3D view, and a LostCity Content folder. If someone has already set up the editor for you, skip to **Make a practice copy**.

## Start the editor

1. Open your LostEngine folder. Look for `package.json` alongside `apps` and `packages`.
2. Open a terminal in this folder. A terminal is a window where you type commands. Look for **Open in Terminal** when you right-click the folder. You can also type `cd` followed by a space in a terminal, drag the folder into the window and press Enter.
3. Type `node --version` and press Enter. A result like `v24.0.0` means you have the required version. If the command is missing or the number is lower than 24, install Node.js with npm first.
4. Run these commands one at a time. The first downloads the tools the editor needs and may take a few minutes. The second builds and opens the editor.

```sh
npm ci
npm start
```

Leave the terminal open while you work. On later visits, run `npm start` from the same folder. The editor may open a world automatically. Check the folder before making any changes.

## Make a practice copy

1. Find a complete **LostCity Content** folder. For the tutorial use revision 289. Look for `maps`, `models`, `pack`, `scripts` and `textures` inside it.
2. In your file manager, make a folder named `Practice` outside the original Content folder. Copy the entire Content folder into it. Keep the original as a backup.
3. In LostEngine, choose **File → Open Content folder** and select **Practice → Content**. If the welcome screen appears, its **Open Content folder** button does the same thing.
4. Wait for the map to appear. Check for **Practice / Content** at the top and **289** beside **World**. Hover over the folder name to see the full path.

**Save file changes the files in the folder you opened.** If you see the original folder, open your practice copy first.

## If you need Content

Ask the person who supplied your world for its Content folder. For the example world, open [LostCityRS Content revision 289](https://github.com/LostCityRS/Content/tree/289), choose **Code → Download ZIP** and extract the archive. Name the folder containing `maps` and `scripts` **Content** and put it inside **Practice**.

If you use Git, you can get the same example with this command from the LostEngine folder. Use a destination that does not already exist.

```sh
git clone --branch 289 --single-branch https://github.com/LostCityRS/Content.git ../Practice/Content
```

Open that copy as described above. A game cache alone works for [browsing](cache-browser.md). For editing, you need the original source files.

LostEngine remembers the last folder you chose. On a fresh installation it tries `.ai/LostCity/Content`. The optional `LOSTENGINE_CONTENT` setting takes priority when the editor starts.

Next, [make your first edit](getting-started.md).
