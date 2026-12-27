# disk-hog

disk-hog shows what is using space on a Linux disk. You open a folder, see which
children take the most room, and move the ones you pick to the freedesktop Trash.
It is a Neutralinojs desktop app written in plain JavaScript and CSS, with no npm
dependencies and no build step. It makes no network calls and collects no telemetry.
Cleanup goes through `os.trashItem`, and the code never calls `rm`.

![disk-hog exploring a home folder](assets/screenshot.png)

## Explore

Explore opens on your home folder. The header has back and up buttons, clickable
breadcrumbs, and a disk meter showing total, used, and free space. "Change folder…"
picks another root, and navigation stays inside that root. Rescan ignores cached
sizes for the current folder and measures it again. Cancel stops a scan that is
running.

The folder's children appear right away while sizes fill in, three at a time. A
thin progress bar across the toolbar shows how much of the folder has been measured,
including during Rescan. Entries sort by size or by name, with directories first,
then files, symlinks, and other entries.

The jump bar at the bottom links to common space users under the current root:
`.cache`, `.local/share/Trash`, `Downloads`, `.npm`, `.gradle`, and `.bun`.
A target only appears if that folder exists, and its chip shows the cached size when
there is one.

## Map and List views

Map is the default view. Tile area follows byte size. Up to ten measured entries
are drawn as tiles; when there are more than ten, the nine largest get tiles and
the rest share one "N smaller" tile. Double-clicking that tile, or pressing Enter
on it, switches to List view where every entry is visible. Double-clicking a
folder tile opens it. Tiles get a checkbox once they are large enough to hold
one, and hovering a tile shows its full path. The map redraws when the window or
panel changes size.

List view is a table with name, size, and a bar showing the entry's share of the
folder total. Every row has a checkbox.

Clicking an entry selects it. A bar in the top bar shows the selected name, with
buttons to add or remove it from the basket, move it to the Trash, or clear the
selection. Keyboard focus works too: in Map view, Enter selects a tile and a second
Enter on a directory opens it; in List view, Enter on a directory opens it.

## Basket and Trash

The basket (Clean up in the sidebar) holds items picked from Explore across any
number of folders. Items can be removed before anything moves. Its receipt shows the
item count and combined size, and notes where the items go. Moving the basket asks
for confirmation for each item the same way a single move does.

Files confirm once in a native dialog that shows the name and size. Folders confirm
with an item count and size, then ask you to type the folder name exactly as shown.
After a move, the item disappears from the listing, its cached sizes are dropped,
and the disk meter refreshes.

Trash history lists the last 50 items moved by disk-hog with their size and time. It
has buttons to open the Trash folder in your file manager and to clear the history.
Restoring an item happens in your file manager's Trash; disk-hog does not restore
items itself.

## Sizes and caching

- Folder sizes come from `timeout 60s du -0 -x -B1 --max-depth=1 -- '<path>'`.
  Output is NUL-separated so spaces and newlines in names are safe. The `-x` flag
  keeps the measurement on one filesystem. If `du` cannot read something, the folder
  keeps the size it did measure and the row shows a warning with `du`'s message.
- Files use native `getStats` sizes. Symlinks are found with `find -type l`, sized by
  link length, and never followed. Disk totals come from
  `df -B1 --output=size,used,avail`.
- Paths are passed after `--` with single-quote escaping. Every `du`, `df`, and
  `find` call is wrapped in coreutils `timeout`: 60 seconds for a scan, 30 seconds
  for background warming, and 10 seconds for `df` and `find`.
- Measured sizes are stored in Neutralino's persistent storage for 7 days, capped at
  4000 entries. Sizes younger than 10 minutes are used as-is. Older ones show their
  last size while refreshing. Measuring a folder also caches the immediate children
  it reported, which is what makes drilling in fast.
- After a folder loads, common targets under the root are measured in the background
  so the jump bar and later visits are quick. The cache is written back when it
  changes and pruned on load.

## Safety

- The only removal operation is `Neutralino.os.trashItem`. Nothing in the app deletes
  files permanently, and the native allowlist exposes no delete API.
- These paths cannot be trashed, nor anything under them: `/bin`, `/boot`, `/dev`,
  `/etc`, `/lib`, `/lib32`, `/lib64`, `/libx32`, `/proc`, `/root`, `/run`, `/sbin`,
  `/sys`, `/usr`, `/var`. The exact paths `/`, `/home`, `/lost+found`, `/media`,
  `/mnt`, `/opt`, `/srv`, and `/tmp` are also blocked, as is any path containing
  `..`. A blocked attempt shows a toast and changes nothing.
- If the Trash move fails, the item stays in place, stays in the listing, and the
  error from the operating system is shown in a toast.
- The window has a 760×520 minimum size, and the disk-hog theme follows the system
  light or dark preference.

## Requirements

A Linux desktop with:

- The [Neutralinojs CLI](https://neutralino.js.org/docs/) (`neu`), version 6.11
  binaries as pinned in `neutralino.config.json`
- GNU coreutils: `du`, `df`, and `timeout`
- GNU findutils: `find`
- `gio` Trash support (used by Neutralino's trash API)
- `xdg-open` for opening the Trash folder
- Node.js to run the test scripts

## Run and build

```sh
neu update   # fetch framework binaries and the client library (git-ignored)
neu run      # launch in a window
neu build    # produce a runnable build in dist/
```

## Tests

The tests are plain Node scripts with small assert-based checks, no framework:

```sh
node tests/helpers.test.js    # formatting, parsing, sorting, protection, commands (72)
node tests/scanner.test.js    # command construction, quoting, timeouts, errors (24)
node tests/cache.test.js      # fresh/stale policy, pruning, persistence (19)
node tests/render.test.js     # row models and icons (16)
node tests/treemap.test.js    # slice-and-dice layout, clamping, grouping (11)
```

That is 142 assertions. The scanner tests stub Neutralino and child processes so
they run without a desktop.

## Project layout

- `resources/index.html` and `resources/css/` contain the shell and the five
  stylesheets: base, layout, list, states, and map/basket.
- `resources/js/helpers.js` has pure functions for formatting, parsing `du`, `df`,
  and `find` output, sorting, path math, protection checks, cache pruning, and shell
  command construction.
- `resources/js/scanner.js` wraps Neutralino and native operations: directory
  listing, `du` measurement with timeout and cancellation, disk space, folder
  opening, folder picking, and Trash moves.
- `resources/js/cache.js` is the persistent size cache with its fresh, stale, and
  pruning rules.
- `resources/js/render.js` and `resources/js/treemap.js` build row models and lay
  out the map.
- `resources/js/ui.js` holds icons, toasts, and modal helpers. `resources/js/main.js`
  is the controller for views, scanning, selection, the basket, Trash history, and
  map resizing.
- `tests/` has the five Node test scripts. `assets/` has the README screenshot.
- `neutralino.config.json` pins the app id, window defaults, native allowlist, and
  Neutralino binaries.
