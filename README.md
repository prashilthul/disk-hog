# disk-hog

A Linux disk-usage explorer with safe, Trash-based cleanup, built as a
[Neutralinojs](https://neutralino.js.org/) desktop app. No dependencies, no network,
no telemetry, never runs as root, and **nothing is ever deleted permanently** — items
you clean up move to the freedesktop Trash, where you can restore them any time.

![disk-hog exploring a home folder](assets/screenshot.png)

## Features

- **Instant listing, progressive sizes.** Children of a folder appear immediately;
  sizes fill in as they are measured (3 at a time, with a Cancel button).
- **Fast repeat visits.** Measured sizes are cached on disk and warmed ahead of time
  for common targets (`.cache`, `Downloads`, `.npm`, …), so drilling back into a
  folder is usually instant. Stale entries show their last size while refreshing.
- **Map or List.** The Map view is a purple treemap where tile area is size (the
  top items plus one "N smaller" tile); List is a table with share bars. Sort by
  size or name. Double-click a folder in either view to open it.
- **Pick many at once.** Tick checkboxes on rows or map tiles to add several
  folders to the basket, or click one to use the selection bar. Folders ask twice
  (native dialog with item count + size, then type-the-name), system paths are
  protected, and every move is recorded in Trash history. Nothing is ever deleted
  forever.
- **Progress while measuring.** A thin progress bar shows how much of the current
  folder has been measured, including on Rescan.
- **Jump chips** to `.cache`, Trash, `Downloads`, `.npm`, `.gradle`, `.bun`, `.hermes`.
- Disk total/used/free header, dark theme with light-mode support.

## How sizes are measured

- Folders: `du -0 -x -B1 --max-depth=1` (bytes, one filesystem, NUL-safe parsing,
  `timeout`-bounded). Measuring a folder also caches its immediate children, which
  is what makes drilling in fast.
- Files: native `getStats`. Symlinks: detected with `find -type l`, shown by link
  length, never followed. Disk header: `df`.
- All shell calls quote paths safely (`--` + single-quote escaping), so names with
  spaces or shell characters are handled.

## Run it

Requires the [Neutralinojs CLI](https://neutralino.js.org/docs/) (`neu`) and a Linux
desktop with GNU coreutils (`du`, `df`, `find`, `timeout`), `gio` Trash support
(via Neutralino), and `xdg-open`.

```sh
neu update   # fetch framework binaries + client library (git-ignored)
neu run      # launch in a window
neu build    # produce a runnable build in dist/
```

## Tests

Plain Node, no test framework:

```sh
node tests/helpers.test.js
node tests/scanner.test.js
node tests/cache.test.js
node tests/render.test.js
node tests/treemap.test.js
```

## Project layout

- `resources/js/helpers.js` — pure functions: formatting, parsing, sorting, paths.
- `resources/js/scanner.js` — Neutralino/native operations (`du`, `df`, `find`, trash).
- `resources/js/cache.js` — persistent size cache with fresh/stale policy.
- `resources/js/render.js`, `resources/js/treemap.js` — row models and map layout.
- `resources/js/ui.js` — icons, toasts, modals. `resources/js/main.js` — controller.
- `resources/css/` — base, layout, list, states, map/basket stylesheets.

## Safety model

- Cleanup uses the Trash only (`os.trashItem`). There is no `rm` anywhere.
- System paths (`/usr`, `/etc`, `/boot`, `/proc`, …) cannot be trashed.
- Files confirm once, folders confirm twice (typed name). Failures surface the real
  error; partially readable folders keep their measured size with a warning.
