# Dyldraw for Mac

The whole of Dyldraw in an app of its own: the same boards and tools as on [dyldraw.com](https://dyldraw.com), with native menus, windows and panels, and with the drawings in a file on your Mac. It opens and draws without a connection. It's made with [Tauri](https://tauri.app), so the page runs in the web view that comes with macOS, and everything around it is Rust.

## Run it

You need macOS 13 or newer, Node 18 or newer, Yarn 1, Rust 1.92 or newer and Apple's command line tools (`xcode-select --install`).

```bash
yarn                        # in the root folder
yarn --cwd desktop          # this folder has its own packages, so the web app doesn't need them

yarn dev:desktop            # the page, on localhost:3002
yarn --cwd desktop dev      # the app around it, in a second terminal
```

Changes to the page show up while it runs. Changes in `src-tauri/` start the app again.

## Build it

```bash
yarn build:desktop          # the page, into desktop/dist
yarn --cwd desktop build    # the app with the page in it
```

The app is then in `desktop/src-tauri/target/release/bundle/macos/Dyldraw.app`. Drag it to your Applications folder.

Always build the page first. The app takes what's in `desktop/dist`, even if that's old.

## Accounts and sync

Everything on one Mac works without this. To sign in and sync, put the web config of the Firebase project into `.env.desktop.local` in the root folder, before you build the page:

```bash
VITE_APP_FIREBASE_CONFIG='{"apiKey":"…", …}'
```

Signing in with an email and password works right away. Google doesn't sign anybody in inside an app's web view, so that happens in your browser:

1. The app opens `dyldraw.com/?mac-sign-in=…` in your browser and listens on an address only this Mac can reach, for five minutes.
2. You sign in there, and the page sends the answer to that address.
3. The app checks that the answer is for its own question, and comes to the front.

That page is part of the web app (`excalidraw-app/desktop/SignInHandoff.tsx`). **Google sign-in only works once a version with that page is live on dyldraw.com.**

## Where your drawings are

In `~/Library/Application Support/com.dyldraw.desktop/`. `dyldraw.db` is an SQLite file with the boards, the pictures on them and their earlier versions. While the app runs there are two more files next to it, `dyldraw.db-wal` and `dyldraw.db-shm`, and the newest strokes can still be in the first one. So quit Dyldraw before you copy the folder.

To try something without touching your drawings, start the app with another folder:

```bash
DYLDRAW_DATA_DIR=/tmp/dyldraw yarn --cwd desktop dev
```

`DYLDRAW_TRACE=1` prints how long after the start each step happened.

## How it's put together

The page is the web app, built with `VITE_APP_DESKTOP=true`. What's different for the Mac is behind `IS_DESKTOP` and isn't in the web version.

| On the Rust side, in `src-tauri/src/` | What it does |
| --- | --- |
| `main.rs` | Starts everything, and knows where the data is |
| `store.rs`, `store/` | The database: boards, elements, pictures, versions |
| `db.rs` | Runs what the page asks of the database, one after the other |
| `windows.rs` | Windows, and writing everything down before one closes |
| `menu.rs` | The menu bar |
| `files.rs` | Opening, picking and saving files |
| `links.rs` | What opens in the app and what in your browser |
| `signin.rs` | Waits for the answer of Google sign-in |
| `traffic_lights.rs` | Keeps the traffic lights in the row of the app's buttons |
| `webview.rs`, `mac.rs` | What makes a web view feel like an app, the Dock menu, quitting, alerts |
| `theme.rs` | Remembers light or dark, so the window opens in the right color |
| `commands.rs` | Everything else the page can ask for |
| `trace.rs` | `DYLDRAW_TRACE` |

| On the page's side, in `excalidraw-app/desktop/` | What it does |
| --- | --- |
| `main.tsx` | Starts the app here, instead of `index.tsx` |
| `boot.ts` | Picks up the board that `index.html` has already asked for |
| `store.ts` | Boards, elements, pictures and versions, in place of the browser's storage |
| `DesktopBridge.tsx`, `menu.ts` | What the menu bar, the Finder and the window want |
| `files.ts`, `print.ts`, `links.ts` | Panels, printing and links |
| `LinkCard.tsx` | A link in place of posts from X and Reddit and of gists, which would need to run their own scripts |
| `googleSignIn.ts` | Asks the Rust side to sign in with Google |
| `TitleBar.tsx`, `desktop.scss` | What moves the window, and the room for the traffic lights |
| `SignInHandoff.tsx` | The page for Google sign-in. The only one of these that's in the web app |

A command has to be in three places: `src-tauri/src/`, the list in `src-tauri/build.rs`, and `src-tauri/capabilities/page.json`. Without the last two the page isn't allowed to use it.

The icons are drawn by [`src-tauri/icons/source/build.mjs`](src-tauri/icons/source/build.mjs). Change it there and run it with Node. It needs Chrome.

## Give it to others

A build is fine on the Mac it was made on. On any other, macOS refuses to open it until it's signed and notarized, and **that isn't set up here**. It takes:

- a membership in the [Apple Developer Program](https://developer.apple.com/programs/);
- a "Developer ID Application" certificate in your keychain, named in `APPLE_SIGNING_IDENTITY`;
- `APPLE_ID`, `APPLE_TEAM_ID` and an app-specific password in `APPLE_PASSWORD`, so that Apple can check the app.

With those set, `yarn --cwd desktop build` signs the app and sends it to Apple. [Tauri's guide](https://v2.tauri.app/distribute/sign/macos/) has the details. Keep all of them out of the repository.
