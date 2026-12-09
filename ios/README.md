# Unmazing for iOS

A universal (iPhone and iPad) SwiftUI app that shows the live channel,
drawn natively. Open `Unmazing.xcodeproj` in Xcode and run, or from here:

```bash
xcodebuild -project Unmazing.xcodeproj -scheme Unmazing -destination 'generic/platform=iOS Simulator' -derivedDataPath build build
```

The project uses a folder-synchronised group: any file added under
`Unmazing/` is part of the app, with no project file edit.
