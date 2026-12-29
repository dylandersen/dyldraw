# Dyldraw brand

How Dyldraw looks, moves and talks, written for agents and people. Read it before you design, build or write anything people will see. If something here and a request disagree, ask. If something is missing, follow the closest rule and add the answer to this file in the same commit.

## Who it's for

People who think by drawing and own more than one device. In order of importance, the app has to:

1. let them draw within a second of opening it, without an account;
2. keep everything they draw, and have it on every device while they draw it;
3. let them draw with someone else through a link.

## The idea in one line

**A quiet navy desk with one bright thing on it: whatever is yellow is what's active, and the drawing is the only other thing with color.**

## Voice

- Talk to one person, in the present tense. Short sentences, plain verbs.
- American English, sentence case. No all-caps labels, no exclamation marks in the interface.
- Say what happens, not what the feature is called: "Get a link", not "Export to link".
- A button starts with a verb, and what it opens uses the same words.
- Errors say what's wrong and what to do next. They don't apologize or joke.
- Don't reassure people about things they weren't worried about. "It's end-to-end encrypted", not "Don't worry".
- Never say "save" as something to do. Everything is saved already.

Lines that sound right:

- "What are we drawing?"
- "Sign in and every stroke shows up on your other devices while you draw it."
- "Everyone with the link draws on this board with you, live."
- "If you stop, you keep the drawing and the others can carry on with theirs."
- "That email and password don't match. Check both, or reset your password."

## Color

Always use the variable, never the hex. Both themes come for free that way.

| Variable | Light | Dark | Use |
| --- | --- | --- | --- |
| `--color-accent` | `#ffcb3d` | `#ffc52e` | The active tool, the current board, the glasses. Nothing else |
| `--color-accent-ink` | `#1f2d3d` | `#1a2230` | Icons and text on yellow |
| `--color-primary` | `#223d59` | `#8fb2d9` | The one main button |
| `--color-on-surface` | `#182433` | `#e6eef7` | Titles, labels, icons |
| `--color-gray-70` / `--color-gray-30` in dark | `#4c586a` | `#d5dde7` | Running text |
| `--color-gray-60` | `#677588` | n/a | Hints and shortcuts, on white only |
| `--color-link` | `#1f6f9d` | `#6cc3ec` | Links in text |
| `--color-fur` | `#2784b8` | `#6cc3ec` | Focus outlines and the account circle. Too light for text on white |
| `--color-stripe` | `#7f51c6` | `#b592ee` | Rare second accent |
| `--color-danger-readable` | `#c93a35` | `#ffa8a5` | Text and border of a button that ends or deletes something |
| `--color-attention` | `#a35200` | `#ffb27a` | Something isn't syncing or couldn't load. Always with words |
| `--input-border-color` | `#8290a4` | `#677588` | The edge of a field, which has to be seen to be found |
| `--notice-bg-color` / `--notice-text-color` | `#17263a` / `#fff` | the same | Messages that float over everything |
| `--island-bg-color` | `#ffffff` | `#121b26` | Bars, menus, dialogs |
| `--color-surface-low` | `#e3ebf4` | `#101822` | Soft buttons |
| `--color-surface-high` | `#edf3f8` | `#1b2633` | Hover |
| `--color-border-outline-variant` | `#d5e0eb` | `#263545` | Borders |

- Yellow means "this one". It's never decoration, never a button color and never a background for text blocks.
- The canvas stays white (`#121212` in dark). No gradients, no tinted paper.
- Sketches use the canvas's own pastels: `#a5d8ff`, `#d0bfff`, `#ffec99`, `#b2f2bb`, `#ffc9c9`.

## Type

| Role | Font | Size, weight, line height, tracking |
| --- | --- | --- |
| Question on the empty canvas | Cabinet Grotesk | 40px (32px on phones), 700, 1.1, -0.015em |
| Dialog title | Cabinet Grotesk | 28px, 700, 1.15, -0.01em |
| Title inside a dialog | Cabinet Grotesk | 22px, 700, 1.2, -0.005em |
| Running text | Cabinet Grotesk | 15 to 16px, 400, 1.5 |
| Buttons, labels, menus | Cabinet Grotesk | 14px, 600 |
| Hints, shortcuts | Cabinet Grotesk | 12 to 13px, 400 |
| New text on the canvas | Cabinet Grotesk | 20px by default, 500 |

Cabinet Grotesk is the one font of Dyldraw: in the interface, and for new text on the canvas, so that a label on a board and a label on a button are the same hand. Titles stand out by size and weight, not by another typeface. It's drawn tight already, so titles need little tracking and small text none. `--title-font` is for titles and `--ui-font` for everything else. Handwriting fonts belong on the canvas; the interface doesn't pretend to be hand-drawn. Nothing people need to read is under 11 px on screen, and that includes words inside pictures.

## Layout

- Controls sit at the edges and float over the canvas. The middle belongs to the drawing.
- 16px from the edge of the window, 12px on phones. Gaps step 4, 8, 12, 16, 24.
- Corners: 8px for controls, 6px for small ones, 10px for cards, 12px for dialogs. Where one sits close inside another, the outer corner is the inner one plus the gap, so the toolbar is rounder than its buttons.
- The toolbar stays where it is, whatever the board is called. When there isn't room for everything next to it, the sync status goes down to its icon first, and then the toolbar gets a row of its own. That goes by the room there is (`data-room`, from `useRoom`), not by the window: a docked sidebar and larger text take some too.
- A border does the separating. Shadows are only for what floats over other content.
- One main button in view at a time. While "Sign in" is shown, "Share" is outlined. In a dialog, one filled button and the rest outlined.
- A dialog that offers choices puts what each one does on the left and its button on the right, with a line in between. On phones the button goes below.

## The signature element

The monster and its **yellow glasses**. The glasses are the accent color, and the reason it means "what I'm looking at".

- `mascot.webp` is the full figure, for people who already know the app: the empty canvas once signed in, the sign-in dialog. 84 to 132px tall.
- `mascot-trash.webp`, `mascot-search.webp` and `mascot-broken.webp` are for screens that would otherwise be empty: the empty trash, a search without results, the page after a crash. 132px, above the words, and only where there's nothing else to look at (`MascotPose`). What it does fits what happened, and it's never the only one saying it.
- `logo.webp` is the face, up to 32px.
- The sketched monster (`TwoDevices.tsx`) is what somebody would really draw here. It's made of the app's own strokes and is only for pictures that explain something.
- Don't recolor the glasses, and don't put another monster next to the first.

## Showing the product

The example is always the same: **someone draws glasses on the monster on their phone, and the glasses show up on their laptop**, next to a cursor that says "Safari on iPhone". That's the label a phone's cursor really has.

- What changed is the only yellow thing in the picture. Both devices show the same drawing, so the eye compares them.
- On phones the picture keeps both devices, and the cursor's label gets bigger instead of shrinking along (`max-width: 389px`).
- Under 560px of height it goes away. The question and the way to sign in stay.
- It plays once per visit: 0.9 s for the stroke, the laptop 150 ms behind the phone. The last frame, which is also what reduced motion shows, says the same thing without moving.
- It never catches the pointer. Drawing on top of it works.
- Previews of templates on the empty canvas have their own simplified `sketch`, so that their words can be read. Add one to a template before making it a starter.
- The picture that shows when somebody shares a link (`public/dyldraw-preview.png`, 1200 by 630) is this example in its last frame, with one line below it.
- Don't claim numbers for speed, invent people or quotes, or show things the app can't do.

## Components

| Component | Where | Rules |
| --- | --- | --- |
| `.dd-button` | `styles/controls.scss` | 36px tall, 14px/600. `--primary` once per view, `--danger` for ending or deleting, `--large` (44px, full width) in forms |
| `.dd-input` | `styles/controls.scss` | 36px tall, with its label above |
| Add panel | `features/AddPanel.tsx`, `styles/add.scss` | The plus in the toolbar, or `/`. Everything there is to add, seven to a row, without words under the pictures: each has a name and a tooltip. Press to add, drag to place |
| Comments | `features/CommentLayer.tsx`, `styles/comments.scss` | A round pin with its tip at the spot. What's written opens next to it, at the top on a phone so the keyboard doesn't cover it. A `--color-fur` dot means there's something new. Never part of the drawing or an export |
| Timer and vote | `features/WorkshopBar.tsx`, `styles/workshop.scss` | One bar each, in the middle at the bottom, at the top on a phone. Everybody on the board sees the same and can press the same. Votes are dots on the corner of a shape, and only your own show until the results do |
| `.dd-choices` | `styles/diagram.scss` | One of two to four, all in view. The chosen one is yellow. Real radio buttons, so arrow keys work |
| Plus on a shape | `features/QuickConnect.tsx` | One on each side of the selected shape, 24px and quiet until pointed at. Gone while anything is drawn, moved or written |
| Less and more on a table | `features/TableControls.tsx` | Columns on the right, rows below, and above it when there's no room on the right. They stay in reach when the table is larger than the view |
| `FilledButton` | `packages/excalidraw/components` | Inside the editor's own dialogs. Filled once, otherwise `variant="outlined"` |
| `Dialog` | `packages/excalidraw/components` | Closes with Escape and by clicking outside. Focus goes in and comes back |
| `.starters` | `styles/welcome.scss` | Four at most, two columns on phones |
| `.ShareDialog__option` | `share/ShareDialog.scss` | Title, one or two sentences, one button |
| Board card | `styles/boards.scss` | The current board has the yellow ring |

Every control has a hover (only where there's a real pointer), a pressed, a focus and a disabled state. What's selected has an outline as well as the yellow.

- What was pressed stays under the pointer and keeps the focus. Messages go below the button, and a label that changes doesn't move its neighbors.
- "Copied" is only said once it's true. If the browser refuses, the link is selected and the message says how to copy it.
- A name is edited where it stands, at the same size.
- A name that's cut off has its full text in a tooltip.

## On a phone

It should feel installed, not like a page in a browser.

- Nothing stays lit after a tap. Write `:hover` as usual: the build puts it behind `(hover: hover) and (pointer: fine)`. Something that only shows on hover needs that query written out, so it's always there for fingers.
- The browser's gray flash on tap is off, so everything that can be tapped shows the press itself, with `pressable` or a lower opacity.
- A tap leaves no focus outline. The first key brings it back.
- Text in fields is at least 16px on touch screens, or iOS zooms the page in and leaves it there. That goes for text on the canvas too: smaller text gets a larger field that's scaled down.
- A field says what the return key does (`enterKeyHint`) and which keyboard it needs. Return goes on to the next empty field, and names aren't corrected.
- Heights use `dvh`, never `vh`. What sits at an edge adds `--sat`, `--sar`, `--sab` or `--sal`.
- What scrolls inside something else has `overscroll-behavior: contain`, so the page behind it stays put.
- The bars around the page have the color of the canvas, in either theme, and the color of a dialog while one fills the screen (`pageColor.ts`).
- The words on a button can't be selected. Anything someone may want to copy can.

## On the Mac

The app (`desktop/`) is the same Dyldraw with the system around it. It should feel like a Mac app, not like a page in a window.

- The traffic lights are in the row of the app's own buttons, with their middle in line with those (34px from the top). There's no title bar and no second bar above it. The menu button starts 88px from the left (`--traffic-lights`), in px, because the traffic lights don't grow with larger text.
- They stay on the left in languages that read from the right, so there the other end of the row makes room. In full screen they're gone, and the row starts at 16px again.
- The tools stay in the middle of the window all the same. The room for the traffic lights counts like a docked sidebar: what's next to the tools gets smaller earlier.
- The window is moved by a strip of 14px along the top, and by the room around the traffic lights. A double click there zooms it. No control reaches into the strip, and what opens goes over it. Everywhere else you can draw.
- Menus are native and in sentence case: "New board", "Open recent". What the system names itself keeps its name, like "Hide Others". "…" means that something opens first. An item does exactly what the button in the app does, and is called the same.
- A shortcut in the menu is the one the app has already. No single letters: they're for the tools, and for typing.
- The pointer stays an arrow on buttons and menus. The hand is for links in a text.
- The interface can't be selected. Addresses, links and messages about what went wrong can.
- When the window changes its size, everything is in its new place at once.
- The icon is the monster's head on the navy desk (`--color-primary`), with the white edge its drawing has. At 16 and 32 pixels it has thicker lines and no fur. The glasses are the only yellow. A `.excalidraw` file is the same head on a white page.
- What only a browser needs isn't there: nothing about blocked pop-ups, installing or reloading. Signing in with Google does happen in the browser, on a page that says who's asking (`SignInHandoff.tsx`).

## On Android

- Give the board all the space it can use. Leave room for system bars, cutouts and the keyboard. The canvas follows the window, keeping the selection and any manually chosen center and zoom when it changes size. A drawing fitted to the window should still fit after a fold.
- On a phone, put the tools near the drawing hand and open panels from the bottom. On a wide tablet, center the tools at the top when there's room. Open panels beside the canvas.
- In book posture, put the tools on the left and the board on the right. In tabletop posture, put the board above the fold. Keep both clear of the hinge, even when it's a crease with no width.
- Use Material 3 Expressive for Android. The floating toolbar has 48 dp touch targets. The current tool changes from round to a yellow rounded square. A pen can draw while a finger pans. Hold a tool or hover over it to see its name and shortcut.
- Keep the Material type sizes and line heights. Use Cabinet Grotesk Black for the question and short panel titles, bold for selected labels and book weight for reading. Let Android scale the type. Keep the actions visible first, then fit the drawing and the four starters in the room that's left.
- Use the navy desk for the drawing tools and lighter surface tones for the surrounding controls. Use connected buttons for related choices. Stack them into a list when the words won't fit. Mark the current board and selected ink with a check.
- Use the Expressive motion scheme for controls. Use spatial springs for movement and shape, and effects springs for fading. Respect the system animation setting.
- Use the same Cabinet Grotesk, mascot and two-device drawing as the site. The launcher uses the mascot on the navy desk. In a themed icon the horns, round glasses and smile carry the shape.
- Let Android handle files, the share sheet, printing and choosing a Google account. Boards keep changes as you draw. Export makes a separate copy.
- A circle on a line moves a point. A plus between points makes a bend when dragged. A picture crop shows the whole picture, dims the part outside the crop and keeps the original. In a split layout, put the crop controls on the tool side of the hinge.
- When someone drops text or a picture, mark the drop point on the canvas and keep the view where it is.

## Motion

- Use the mixins in `variables.module.scss`: `appear` for what opens (160 ms, from 97%), `pressable` for what's pressed (140 ms, to 97%).
- `--ease-out` for what comes and goes, `--ease-in-out` for what moves from one place to another. Never `ease-in`.
- Interface motion stays under 300 ms and leaves faster than it came. The picture on the first screen is the exception, because it explains something.
- What's opened with a shortcut is just there.
- Popovers grow from their button, dialogs from the middle.
- Nothing moves on its own while somebody draws.
- With reduced motion, fades stay and movement goes. What's pressed dims instead of shrinking.
- Switching between light and dark is instant. Each part fading at its own speed looks broken.

## Accessibility

- Text at least 4.5:1, outlines and icons at least 3:1, in both themes. Measured pairs: titles 15.7, running text 7.2, hints 4.7, links 5.5, main button 11.2, icons on yellow 9.2.
- Everything works from the keyboard, with a visible focus outline (2px `--color-fur`, or `--focus-highlight-color` in the editor). Tab leads from the canvas to the toolbar. With a shape selected it switches the type, and Escape before it is the way out. In a menu, arrow keys walk through the items and Tab goes to whatever else is in there. Escape goes back to the button that opened it.
- Every button and field has a name. A dialog without a `title` gets an `ariaLabel`.
- Only something with nothing but items in it is a menu. A panel with text and buttons is a `Popover`, like the sync status.
- What changes by itself is read out, but only if it matters: messages, and sync problems when they start and end. Uploads aren't.
- Fingers get about 44px, even if what's drawn is smaller: `@include tap-area` adds the rest without moving anything. Buttons and inputs of our own are 44px tall on touch screens.
- What a hover, a double click or a drag does can also be done with a tap and from the keyboard.
- Moving something to the trash says so and offers Undo. Only what can't be undone asks first.
- The page can always be magnified. Two fingers on the canvas zoom the drawing, and anywhere else they zoom the page. While the page is magnified they do that on the canvas too, so there's a way back out.
- Sizes that decide what fits are in `em` or `rem`, so they hold with larger text.
- Color never carries a message alone. Sync status has an icon and words.
- Pictures that explain have a text description. The mascot is decoration and has an empty one.

## Before you ship

- [ ] Is yellow used only for what's active?
- [ ] Is there one filled button in view?
- [ ] Do the words say what happens, in sentence case and American English?
- [ ] Is every word at least 11 px on a 375px wide phone?
- [ ] Did you look at it in dark, at 390px and at 320px?
- [ ] Does it work from the keyboard alone, with a finger, and with reduced motion?
- [ ] Did you try it in Safari on an iPhone, with the keyboard up and sideways?
- [ ] Can you still start drawing right away, anywhere on the canvas?
- [ ] Are the colors variables, not hex values?

## Where things live

| Part | File |
| --- | --- |
| Colors, radii, sizes | `packages/excalidraw/css/theme.scss` |
| Motion mixins and curves | `packages/excalidraw/css/variables.module.scss` |
| Fonts | `excalidraw-app/index.scss`, `packages/excalidraw/fonts/` |
| Buttons, inputs, sign-in dialog | `excalidraw-app/styles/controls.scss` |
| Top bar | `excalidraw-app/styles/header.scss` |
| Empty canvas | `excalidraw-app/components/AppWelcomeScreen.tsx`, `excalidraw-app/styles/welcome.scss` |
| The two devices | `excalidraw-app/workspace/components/TwoDevices.tsx` |
| Templates and their sketches | `excalidraw-app/features/templates.ts` |
| Shapes beyond the basic three | `packages/element/src/outlinedShapes.ts`, `excalidraw-app/features/shapes.ts` |
| Comments | `excalidraw-app/features/comments.ts`, `CommentLayer.tsx`, `CommentsPanel.tsx`, `styles/comments.scss` |
| Timer and vote | `excalidraw-app/features/workshop.ts`, `WorkshopBar.tsx`, `WorkshopLayer.tsx`, `styles/workshop.scss` |
| Tables | `excalidraw-app/features/tables.ts`, `TableControls.tsx`, `styles/diagram.scss` |
| Diagrams: connecting, tidying, from text | `excalidraw-app/features/diagram.ts`, `layout.ts`, `outline.ts`, `styles/diagram.scss` |
| Boards | `excalidraw-app/styles/boards.scss` |
| Color of the page and the browser's bars | `excalidraw-app/pageColor.ts` |
| Hover only for a mouse | `scripts/hoverOnlyWithMouse.js` |
| Share dialog | `excalidraw-app/share/` |
| Editor wording | `packages/excalidraw/locales/en.json` |
| Android colors, type and controls | `android/app/src/main/kotlin/com/dyldraw/ui/Theme.kt`, `Design.kt`, `Controls.kt` |
| Android window and hinge layout | `android/app/src/main/kotlin/com/dyldraw/ui/WorkspaceLayout.kt`, `DrawingWindow.kt` |
| Android line and picture editing | `android/app/src/main/kotlin/com/dyldraw/ui/ConnectorTools.kt`, `ImageTools.kt` |
| Android first screen and drawings | `android/app/src/main/kotlin/com/dyldraw/ui/Welcome.kt`, `excalidraw-app/tests/androidCatalog.test.ts` |
| The Mac app: traffic lights, strip, pointer | `excalidraw-app/desktop/TitleBar.tsx`, `excalidraw-app/desktop/desktop.scss` |
| The Mac app: menus | `desktop/src-tauri/src/menu.rs` |
| The Mac app: icons | `desktop/src-tauri/icons/source/build.mjs` |
| Google sign-in for the Mac app | `excalidraw-app/desktop/SignInHandoff.tsx`, `signInHandoff.scss` |
| Mascot | `public/mascot.webp`, `public/mascot-*.webp`, `public/logo.webp` |

## References

- The mascot supplied the palette: blue fur, violet stripes, yellow glasses.
- [Excalidraw](https://github.com/excalidraw/excalidraw), which Dyldraw is built on, supplied the canvas, the pastels, the hand-drawn strokes and the layout of the tools.
- No other site was used as a model.
