# Dyldraw on Android

This is a native Kotlin app. Jetpack Compose lays out the workspace. The editor draws paths, pictures, text and selection handles on Android Canvas. It runs without a browser, a web server or Node.

## Run it

Open this directory in Android Studio, or use JDK 17 with `ANDROID_HOME` set to your SDK. Install the Android SDK platform for API 37.1 and Build Tools 37.0.0. The app runs on Android 8.0 (API 26) and up. Keep the repository's `public/` folder alongside `android/` for the mascot artwork.

```sh
cd android
./get-font.sh
./gradlew assembleDebug
```

The first command inside this directory gets the original Cabinet Grotesk variable font from Fontshare, checks its SHA-256 and places it with the vendor's license in the ignored `fonts/` directory. You can skip it to use the system font. Review that license before distributing the app.

Install `app/build/outputs/apk/debug/app-debug.apk` or press Run in Android Studio. Debug, QA and release have separate identities and private storage. `./gradlew assembleRelease` produces an optimized unsigned APK. Release signing keys belong outside the repository.

## Use the editor

Draw straight away. Tap a tool to choose it, or open **Shapes, stamps and more** for the full set. Pinch to zoom, use two fingers to move or choose the hand tool. **Canvas and theme** includes pen-only drawing, snap to grid and the map. Tap or drag the map to move around the drawing. When you fit the whole board, it stays fitted as you fold the screen, open panels or reopen the board. Pan or zoom to keep a particular view instead.

Select a shape and tap a plus to extend the diagram. Double-tap a shape to label it. Select a table cell to change its row or column. When writing in a cell, use the arrows, Tab or Shift+Tab to move. Moving past the last cell adds a row.

Select a line or arrow and drag an end to move it. Drop an arrow end on a shape to attach it. Drag a plus on the line to make a bend, or hold an existing bend to remove it. **Edit style** lets you change the ends, swap them, straighten the line or turn on elbow routing.

Select a picture and choose **Crop image**. Drag the edges or move the crop, then tap **Apply**. In a wider window or across a hinge, use the sliders for finer changes. Flip a picture or remove a crop from **Edit style** or **Arrange**. The original stays in the board, including the parts outside the crop. An editable drawing or image, a live session or a shared board link includes the original. For a copy with the crop applied, use a PDF or turn off **Include editable drawing** for PNG and SVG.

Drag text, links, pictures or spreadsheet cells onto the canvas from another window. Dropped drawing files open as separate boards. With a mouse, right-click an object for actions, scroll to pan or use Ctrl and the wheel to zoom. Hold Space while dragging to pan temporarily.

The board menu includes **Find anything**, **All boards**, **Version history**, **Share and export** and **Keyboard shortcuts**. A keyboard can use Ctrl or Cmd with `/` to search commands. Type part of a command or shortcut, use the arrows to select it and press Enter. Ctrl+Alt+C and Ctrl+Alt+V copy and paste a style. Ctrl+[ and Ctrl+] move the selection by one layer. Add Shift to send it to the back or front. Press `?` for the shortcut list. Android Back closes the current panel or selection before leaving the app.

## Material 3 Expressive

The app uses the Compose Material 3 Expressive theme and motion scheme, floating toolbar, shape-changing icon buttons, connected choices and segmented lists. Hold a tool or hover with a pointer to see its name and shortcut.

Dyldraw keeps the Material type scale and customizes the weights and tracking for Cabinet Grotesk. The blank board uses a two-line display heading. The editor uses smaller emphasized titles and labels, leaving the canvas text and exported drawings alone. The navy toolbar, sky blue controls and yellow selection are Dyldraw colors in both themes.

The welcome screen measures the actual text and actions before placing the illustration and template previews. When text grows, controls can wrap or stack. The canvas still accepts strokes over the illustration.

## Feature status

| Area | Available in this build |
| --- | --- |
| Drawing | Pressure-sensitive strokes, erasing, text, image crops and flips, frames, editable lines and arrows, bound labels, moving, rotating, resizing, grouping, layers, alignment, locking, undo and redo |
| Layout | Phone controls and sheets, wider tablet tools, docked panels when space allows, separated book and tabletop postures, dark and light themes |
| Diagrams | The site's starter drawings, templates and shape gallery, stamps, sticky notes, layout, flowcharts and mind maps from text, CSV and spreadsheet tables |
| Boards | Private local storage, automatic names, search, pins, duplicates, trash, recovery, named and automatic versions, shape libraries |
| Sharing files | Android file picker and share sheet, drawing and library files, PNG and SVG with optional embedded scenes, PDF, printing, slide images and board archives |
| Working together | Comments and replies, timer, voting, slides and laser pointer. Configured builds also support account sync, live rooms, following a collaborator, copy links and QR codes |

Parity is being built in stages. The native renderer has its own stroke and font metrics. An imported board can wrap text or draw a rough edge differently. Web embeds show a link on the canvas and open outside the app. The automatic elbow uses the longer axis between the ends. Editing a bend switches to a manual path. Custom segment pins from imported drawings are retained until the route changes. Android uses the system file picker and shares copies. A local board is independent of the file it came from.

## Accounts and live sessions

Without a configuration, the app opens a local guest workspace. To connect to a Firebase project, use the same project, providers, bucket, rules and indexes as the [website](../README.md). Put the downloaded Android client configuration in `app/google-services.json` or in the corresponding `app/src/<buildType>/` directory. These files are ignored by Git.

| Build | Android package | Services |
| --- | --- | --- |
| Debug | `com.dyldraw.android.debug` | Guest mode unless a matching Firebase client exists |
| Release | `com.dyldraw.android` | Same, with its own client and signing certificate |
| QA | `com.dyldraw.android.qa` | Guest mode or the local demo emulators only |

Enable email/password for password sign-in and reset. For Google sign-in, register the signing certificate with Firebase, enable Google, then download a configuration containing the web OAuth client ID. The app uses Credential Manager. Guest boards stay on the device until you choose to copy them to the account. Each account has its own local directory and its own record of which guest boards it copied.

Android App Links for `dyldraw.com` require a matching package and signing fingerprint in the site's `/.well-known/assetlinks.json`. Until the domain is associated, use **Share and export → Paste a Dyldraw link**. Treat a room or copy URL as an invitation. Its fragment contains the decryption key. Leaving a session keeps a local copy of the drawing. Account sync and encrypted invitation links use separate storage formats.

## Verify it

The JVM tests use the website’s [sample drawings](../packages/excalidraw/tests/fixtures) from the same checkout. From this directory, run the JVM suite, Android lint and the isolated UI tests. The last command requires a running emulator or a test device.

```sh
./gradlew testQaUnitTest lintDebug lintQa
./gradlew connectedQaAndroidTest
```

The device tests exercise drawing, zoom, undo, typing, table traversal, board switching, recreation, stylus pressure, mouse and keyboard input, platform drag and drop, connector edits, crops, exports and imports. They compare rendered PNG and SVG pixels and check the embedded originals. AndroidX Window test fixtures inject separating hinges in both orientations and check the canvas and tool bounds.

The theme tests check text contrast in both themes and the size and weight of emphasized type. The Compose tests check touch targets in narrow panes, choices at large text sizes and welcome actions across phone, landscape and tablet windows.

For the full suite, run the Firebase emulators with the checked-in rules in a separate terminal. Use the Firebase CLI and a compatible JDK.

```sh
cd firebase-project
firebase emulators:start --project demo-dyldraw --only auth,firestore,storage
```

Then run from `android/` with an Android emulator. QA connects to the host at `10.0.2.2` on ports 9099, 8085 and 9199. The tests create disposable accounts and rooms in the demo project.

```sh
./gradlew connectedQaAndroidTest -Pdyldraw.emulators=true
```

To include the website as a real peer, install the website dependencies, leave the Firebase and Android emulators running and execute `android/test-cloud-interop.sh` from the repository root. The website writes a board, named version, library item, encrypted session and shared copy. Android reads and updates them. The website then checks the Android edits, including a deletion and a compressed Unicode label.

After installing the website dependencies at the repository root, run `android/test-interop.sh` to exchange drawings and encrypted payloads between Kotlin and the site's actual import and export code. The fixtures are written to the ignored Gradle build directory.

## Source map

All native sources are under [app/src/main/kotlin/com/dyldraw](app/src/main/kotlin/com/dyldraw).

- `MainActivity` observes folding features. `ui/WorkspaceLayout.kt` places the canvas and tools using the available window and hinge bounds.
- `ui/Theme.kt` defines color and typography. `ui/Design.kt` holds the shared Material controls. `ui/Welcome.kt` lays out the blank board.
- `Workspace` owns the active editor, account-scoped store, serialized writes and sync session. `editor/` handles input, rendering and commands.
- `model/` holds scene geometry, bindings, history, tables, diagrams, review data and the shared drawing format.
- `storage/` reads and writes local documents, snapshots, pictures, archives and shareable files. `cloud/` implements the website's account and room protocols.
- [catalog.json](app/src/main/assets/catalog.json) contains drawing data generated from the website's templates, outlines and two-device illustration. Refresh it from the repository root after changing the source artwork.

```sh
UPDATE_ANDROID_CATALOG=true yarn test:app run excalidraw-app/tests/androidCatalog.test.ts
```

The regular website suite checks the committed catalog against its source.
