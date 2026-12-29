<p align="center">
  <a href="https://dyldraw.com">
    <img src="public/dyldraw-preview.png" width="640" alt="A monster drawn on a laptop and on a phone. Someone draws glasses on it on the phone, and they show up on the laptop. Draw it here. See it there." />
  </a>
</p>

# Dyldraw

A whiteboard for people who think by drawing and own more than one device. Open [dyldraw.com](https://dyldraw.com) and draw, without an account. Sign in, and every stroke shows up on your other devices while you draw it.

![A board with a flowchart, four sticky notes with a comment on one of them, and a table](.github/assets/board.png)

## What it does

**Draw**

- Shapes, arrows, freehand, text, images and an endless canvas, with a mouse, a pen or a finger
- 18 more shapes for diagrams, and stamps, sticky notes and tables, all behind the plus or `/`
- Slides from any part of a board, with a presentation mode

**Diagrams**

- Press the plus on a shape for the next one, arrow included
- Write an outline or `Idea -> Sketch -> Launch` and get a flowchart or a mind map
- One press lays it all out again

**Together**

- Everyone with the link draws on the board with you, live. Live sessions are end-to-end encrypted
- Comments that stay with the shape they're about
- A timer everybody sees, and votes on shapes

**Yours**

- Works without a connection, and catches up when there is one
- Boards with search, templates and earlier versions to go back to
- PNG, SVG and `.excalidraw` files in and out

Press `?` in the app for all shortcuts, or `Ctrl`/`Cmd` + `/` to find anything by name.

## Run it

You need Node 18 or newer and Yarn 1.

```bash
yarn
yarn start
```

It opens on [localhost:3001](http://localhost:3001). Everything but accounts, sync and live sessions works right away. Those need a Firebase project:

1. Put its web config into `.env.local` as `VITE_APP_FIREBASE_CONFIG='{"apiKey":"…", …}'`.
2. Deploy the rules and indexes in [`firebase-project/`](firebase-project).

To work without touching real data, start the emulators in `firebase-project/` with `firebase emulators:start --project <the projectId in your config>` and run `VITE_APP_FIREBASE_EMULATORS=true yarn start`.

## On the Mac

There's also a Mac app, with native menus and windows and with your drawings in a file on your Mac. There's no download yet, so you build it yourself. That takes Rust and Apple's command line tools:

```bash
yarn && yarn --cwd desktop
yarn build:desktop && yarn --cwd desktop build
```

[`desktop/README.md`](desktop/README.md) says where the app ends up, how to turn on accounts, and how it's put together.

## On Android

The [Android app](android) has its own drawing engine in Kotlin and a Jetpack Compose interface. Open the `android` folder in Android Studio or build it from the command line with a JDK and the Android SDK.

```bash
cd android
./get-font.sh
./gradlew assembleDebug
```

You can start drawing offline. On a tablet, panels open beside the board. On a foldable you can keep the drawing on one side of the hinge and the tools on the other. See the [build instructions and feature status](android/README.md) for account setup, testing and the remaining differences from the website.

## Work on it

| Folder | What's in it |
| --- | --- |
| [`excalidraw-app/`](excalidraw-app) | The app: boards, sync, sharing, and everything in `features/` |
| [`desktop/`](desktop) | The Mac app around it: windows, menus, files and storage, in Rust |
| [`android/`](android) | The native Android app, including its renderer, local boards and sync |
| [`packages/`](packages) | The editor: canvas, elements, math |
| [`BRAND.md`](BRAND.md) | How Dyldraw looks, moves and talks. Read it before changing anything people see |

```bash
yarn test:typecheck  # types
yarn test:update     # tests
yarn fix             # formatting and lint
```

## Built on Excalidraw

The canvas, the tools and the hand-drawn strokes come from [Excalidraw](https://github.com/excalidraw/excalidraw), and Dyldraw wouldn't exist without the people who make it. If you want a whiteboard inside your own app, use [their package](https://www.npmjs.com/package/@excalidraw/excalidraw).

[MIT licensed](LICENSE), like Excalidraw. The Cabinet Grotesk font has [its own license](packages/excalidraw/fonts/CabinetGrotesk/FFL.txt).
