# Unmazing for iOS

A universal (iPhone and iPad) SwiftUI app that shows the live channel,
drawn natively. Open `Unmazing.xcodeproj` in Xcode and run, or from here:

```bash
xcodebuild -project Unmazing.xcodeproj -scheme Unmazing -destination 'generic/platform=iOS Simulator' -derivedDataPath build build
```

The project uses a folder-synchronised group: any file added under
`Unmazing/` is part of the app, with no project file edit.

## How it works

The app is a second client of the same channel the website watches
(`api.unmazing.live`), and draws from the same snapshot and clock
arithmetic, so the two stay in step.

- `Live/` — the channel connection and the maze store. Mazes are fetched
  from the worker (`/mazes/<id>.json`) as needed and kept on disk.
- `Model/` — the snapshot, maze and walk-timing types, ported from `shared/`.
- `Render/` — the drawing: Core Animation shape layers, one per short
  stretch of the walk.
- `Generated/` — colour schemes and the names of path and animation styles,
  written from `shared/` by `npm run generate:swift`. Re-run it after
  changing any of them.

A style has to be drawn once here and once in `web/`. A walk in a path or
animation style this build does not know plays in the default one.

`-channel debug` as a launch argument watches a test channel, and
`-api http://localhost:8789` (debug builds) a local worker.
`-style neon -animation gradient -scheme tide`, or any of the three, plays
every walk in that look, as the website's `?style=` and the rest do.

## App icon

`Assets.xcassets/AppIcon.appiconset/AppIcon.png` is drawn by a script, in
the colours the Bookshelf Poster and Sheet Slicer icons use. To change it,
edit the script and run it again from the repository root:

```sh
swift tools/make-app-icon.swift ios/Unmazing/Assets.xcassets/AppIcon.appiconset/AppIcon.png
```
