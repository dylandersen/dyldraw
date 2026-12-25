import { DEFAULT_CATEGORIES } from "@excalidraw/excalidraw/components/CommandPalette/CommandPalette";
import { CommandPalette } from "@excalidraw/excalidraw/components/CommandPalette/CommandPalette";
import {
  DuplicateIcon,
  GithubIcon,
  LockedIcon,
  PlusIcon,
  TextIcon,
  TrashIcon,
  UnlockedIcon,
  downloadIcon,
  frameToolIcon,
  gridIcon,
  loginIcon,
  presentationIcon,
  share,
  usersIcon,
} from "@excalidraw/excalidraw/components/icons";
import { t } from "@excalidraw/excalidraw/i18n";
import { copyTextToSystemClipboard } from "@excalidraw/excalidraw/clipboard";
import { getCanvasPattern } from "@excalidraw/excalidraw/scene/canvasPattern";
import { getShortcutKey } from "@excalidraw/excalidraw/shortcut";
import { THEME } from "@excalidraw/common";
import { useMemo } from "react";

import type { CommandPaletteItem } from "@excalidraw/excalidraw/components/CommandPalette/types";
import type { CanvasPattern } from "@excalidraw/excalidraw/scene/canvasPattern";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Theme } from "@excalidraw/element/types";

import { useAtomValue } from "../app-jotai";
import { shareDialogStateAtom } from "../share/ShareDialog";
import { signOutSafely } from "../workspace/components/AccountButton";
import { renameEvents } from "../workspace/components/BoardHeader";
import {
  boardsIcon,
  archiveIcon,
  commentIcon,
  timerIcon,
  voteIcon,
  diagramIcon,
  fileIcon,
  historyIcon,
  logoutIcon,
  mapIcon,
  pencilIcon,
  printIcon,
  sparkleIcon,
  stickyNoteIcon,
  templateIcon,
} from "../workspace/components/icons";
import {
  accountAtom,
  activeBoardsAtom,
  currentBoardIdAtom,
  store,
} from "../workspace/state";
import { showBoards, showSignIn } from "../workspace/ui";
import { workspace } from "../workspace/Workspace";

import { minimapAtom } from "./Minimap";
import { commentsShownAtom, isPlacingCommentAtom } from "./comments";
import {
  addLine,
  getSelectedTable,
  insertTable,
  pasteAsTable,
  removeLine,
} from "./tables";
import { openTimer, startVote } from "./workshop";
import { addPanelAtom, diagramDialogAtom, replaceDialogAtom } from "./dialogs";
import { connectSelected, hasDiagram, tidyDiagram } from "./diagram";
import * as edit from "./edit";
import { downloadAllBoards, downloadBoard, importFiles } from "./files";
import { SHAPES } from "./shapes";
import {
  addSlide,
  downloadSlides,
  getSlides,
  goToNextFrame,
  printBoard,
  startPresentation,
} from "./slides";

import type { CollabAPI } from "../collab/Collab";

export const CATEGORIES = {
  boards: "Boards",
  insert: "Insert",
  arrange: "Arrange",
  style: "Style",
  text: "Text",
  select: "Select",
  canvas: "Canvas",
  slides: "Slides",
};

export const PATTERNS: { value: CanvasPattern; label: string }[] = [
  { value: "none", label: "Plain" },
  { value: "dots", label: "Dots" },
  { value: "grid", label: "Grid" },
  { value: "lines", label: "Lines" },
];

const MAX_SWITCHER_BOARDS = 100;

let installPrompt: any = null;
window.addEventListener("beforeinstallprompt", (event: Event) => {
  // keep it for the command palette instead of showing it right away
  event.preventDefault();
  installPrompt = event;
});

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

export const openSidebarTab = (api: ExcalidrawImperativeAPI, tab: string) =>
  api.toggleSidebar({ name: "default", tab, force: true });

const openLink = (url: string) =>
  window.open(url, "_blank", "noopener noreferrer");

export const useCommands = ({
  excalidrawAPI: api,
  collabAPI,
  editorTheme,
  setAppTheme,
}: {
  excalidrawAPI: ExcalidrawImperativeAPI | null;
  collabAPI: CollabAPI | null;
  editorTheme: Theme;
  setAppTheme: (theme: Theme | "system") => void;
}): CommandPaletteItem[] => {
  const boards = useAtomValue(activeBoardsAtom);
  const currentId = useAtomValue(currentBoardIdAtom);
  const account = useAtomValue(accountAtom);

  return useMemo(() => {
    if (!api) {
      return [];
    }

    const count = () => edit.getSelection(api).length;
    const hasSome = () => count() > 0;
    const hasMany = () => count() > 1;
    const hasSlides = () => getSlides(api.getSceneElements()).length > 0;
    const say = (message: string) => api.setToast({ message, duration: 4000 });
    const openShareDialog = (type: "share" | "collaborationOnly") =>
      store.set(shareDialogStateAtom, { isOpen: true, type });
    const current = () => workspace.current;

    const inCategory =
      (category: string, defaults: Partial<CommandPaletteItem> = {}) =>
      (
        label: string,
        keywords: string[],
        perform: () => unknown,
        options: Partial<CommandPaletteItem> = {},
      ): CommandPaletteItem => ({
        label,
        keywords,
        category,
        predicate: true,
        ...defaults,
        ...options,
        perform: () => void perform(),
      });

    const board = inCategory(CATEGORIES.boards, { viewMode: true });
    const add = inCategory(CATEGORIES.insert, { icon: PlusIcon });
    const arrange = inCategory(CATEGORIES.arrange, { predicate: hasMany });
    const style = inCategory(CATEGORIES.style, {
      predicate: hasSome,
      icon: sparkleIcon,
    });
    const text = inCategory(CATEGORIES.text, {
      predicate: hasSome,
      icon: TextIcon,
    });
    const pick = inCategory(CATEGORIES.select);
    const canvas = inCategory(CATEGORIES.canvas, { viewMode: true });
    const slides = inCategory(CATEGORIES.slides, {
      icon: presentationIcon,
      viewMode: true,
    });
    const app = inCategory(DEFAULT_CATEGORIES.app, { viewMode: true });
    const link = inCategory(DEFAULT_CATEGORIES.links, { viewMode: true });

    return [
      // boards
      board(
        "All boards",
        ["open", "files", "documents", "load"],
        () => showBoards(),
        {
          icon: boardsIcon,
          shortcut: getShortcutKey("CtrlOrCmd+O"),
        },
      ),
      board(
        "New board",
        ["create", "blank", "file"],
        () => workspace.createBoard(),
        {
          icon: PlusIcon,
          shortcut: getShortcutKey("Alt+N"),
        },
      ),
      board(
        "New board from a template",
        ["kanban", "flowchart", "mind map", "retro", "wireframe", "planner"],
        () => showBoards("templates"),
        { icon: templateIcon },
      ),
      board(
        "Rename board",
        ["title", "name"],
        () => renameEvents.dispatchEvent(new Event("rename")),
        { icon: pencilIcon },
      ),
      board(
        "Duplicate board",
        ["copy", "clone"],
        async () => {
          const { id } = current() ?? {};
          if (id) {
            await workspace.duplicateBoard(id);
            say("Made a copy. It's in All boards.");
          }
        },
        { icon: DuplicateIcon },
      ),
      board("Pin or unpin board", ["favorite", "star", "top"], () => {
        const { id, pinned } = current() ?? {};
        if (id) {
          workspace.togglePinned(id);
          say(pinned ? "Unpinned" : "Pinned to the top of your boards");
        }
      }),
      board(
        "Copy link to this board",
        ["url", "share", "devices"],
        async () => {
          await copyTextToSystemClipboard(window.location.href);
          say("Copied. The link opens this board when you're signed in.");
        },
        { icon: share },
      ),
      board(
        "Move board to trash",
        ["delete", "remove"],
        async () => {
          const { id, name } = current() ?? {};
          if (id && (await workspace.trashBoard(id))) {
            say(`"${name}" is in the trash. You can restore it from there.`);
          }
        },
        { icon: TrashIcon },
      ),
      board(
        "Open the trash",
        ["deleted", "restore", "recover"],
        () => showBoards("trash"),
        {
          icon: TrashIcon,
        },
      ),
      board(
        "Open files",
        ["import", "load", "excalidraw", "upload"],
        async () => {
          try {
            const imported = await importFiles();
            if (imported > 1) {
              say(`Added ${imported} boards`);
            }
          } catch (error) {
            console.warn(error);
            say("That file isn't a Dyldraw or Excalidraw drawing");
          }
        },
        { icon: fileIcon },
      ),
      board(
        "Download board",
        ["save", "export", "file", "disk", "excalidraw"],
        () => {
          const board = current();
          return board && downloadBoard(board);
        },
        { icon: downloadIcon },
      ),
      board(
        "Download all boards",
        ["backup", "export", "zip", "archive"],
        async () => say(`Downloaded ${await downloadAllBoards()} boards`),
        { icon: archiveIcon },
      ),
      board(
        "Version history",
        ["versions", "restore", "undo", "earlier", "backup"],
        () => openSidebarTab(api, "history"),
        { icon: historyIcon },
      ),
      ...boards
        .filter(({ id }) => id !== currentId)
        .slice(0, MAX_SWITCHER_BOARDS)
        .map(({ id, name }) =>
          board(
            `Go to ${name}`,
            ["open", "switch", "board"],
            () => workspace.openBoard(id),
            {
              icon: boardsIcon,
            },
          ),
        ),

      // insert
      add(
        "Sticky note",
        ["post-it", "note", "card"],
        () => edit.addStickyNote(api),
        {
          icon: stickyNoteIcon,
          shortcut: "N",
        },
      ),
      add(
        "Paste as sticky notes",
        ["clipboard", "list", "lines", "import"],
        () => edit.pasteAsNotes(api),
        { icon: stickyNoteIcon },
      ),
      add(
        "Comment",
        ["note", "feedback", "review", "discuss", "say"],
        () => store.set(isPlacingCommentAtom, true),
        { icon: commentIcon, shortcut: "C", viewMode: true },
      ),
      add(
        "Timer",
        ["clock", "countdown", "minutes", "workshop", "time"],
        () => openTimer(api),
        { icon: timerIcon },
      ),
      add(
        "Vote",
        ["dots", "poll", "choose", "workshop", "decide"],
        () => startVote(api),
        { icon: voteIcon },
      ),
      canvas(
        "Show or hide comments",
        ["pins", "feedback"],
        () => store.set(commentsShownAtom, !store.get(commentsShownAtom)),
        { icon: commentIcon },
      ),
      canvas(
        "All comments",
        ["list", "feedback", "resolved"],
        () => openSidebarTab(api, "comments"),
        { icon: commentIcon },
      ),
      add(
        "Shapes, stamps and more",
        ["add", "insert", "panel", "flowchart", "stickers"],
        () => store.set(addPanelAtom, true),
        { shortcut: "/" },
      ),
      ...SHAPES.map((shape) =>
        add(shape.name, ["shape", ...shape.keywords], () =>
          edit.addShape(api, shape),
        ),
      ),
      add(
        "Table, 3 by 3",
        ["grid", "cells", "rows"],
        () => insertTable(api, 3, 3),
        {
          icon: gridIcon,
        },
      ),
      add(
        "Table from the clipboard",
        ["paste", "spreadsheet", "excel", "sheets", "csv", "cells"],
        () => void pasteAsTable(api),
        { icon: gridIcon },
      ),
      add(
        "Table, 5 by 4",
        ["grid", "cells", "rows"],
        () => insertTable(api, 5, 4),
        {
          icon: gridIcon,
        },
      ),
      add(
        "Diagram from text",
        ["mind map", "flowchart", "org chart", "tree", "outline", "list"],
        () => store.set(diagramDialogAtom, true),
        { icon: diagramIcon },
      ),
      add("Today's date", ["day", "calendar", "time"], () =>
        edit.insertText(
          api,
          new Date().toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          }),
        ),
      ),
      ...edit.STAMPS.map(([emoji, name]) =>
        add(`${emoji} ${name}`, ["emoji", "stamp", "sticker", "reaction"], () =>
          edit.stamp(api, emoji),
        ),
      ),

      // arrange
      arrange(
        "Tidy up",
        ["grid", "align", "organize", "clean", "layout"],
        () => edit.tidyUp(api),
        {
          icon: gridIcon,
          shortcut: getShortcutKey("Alt+T"),
        },
      ),
      arrange(
        "Tidy diagram",
        ["layout", "flowchart", "arrows", "auto", "org chart", "organize"],
        () => tidyDiagram(api),
        {
          icon: diagramIcon,
          shortcut: getShortcutKey("Shift+Alt+T"),
          predicate: () => hasDiagram(api),
        },
      ),
      ...(["row", "column"] as const).flatMap((line) => [
        arrange(
          `Add a ${line} to the table`,
          ["insert", "cells", "grid"],
          () => addLine(api, line),
          { icon: gridIcon, predicate: () => !!getSelectedTable(api) },
        ),
        arrange(
          `Remove a ${line} from the table`,
          ["delete", "cells", "grid"],
          () => removeLine(api, line),
          { icon: gridIcon, predicate: () => !!getSelectedTable(api) },
        ),
      ]),
      arrange("Put in a row", ["line", "horizontal", "layout"], () =>
        edit.tidyUp(api, count()),
      ),
      arrange("Put in a column", ["stack", "vertical", "layout"], () =>
        edit.tidyUp(api, 1),
      ),
      arrange("Make the same size", ["equal", "match", "resize"], () =>
        edit.matchSize(api, "both"),
      ),
      arrange("Make the same width", ["equal", "match", "resize"], () =>
        edit.matchSize(api, "width"),
      ),
      arrange("Make the same height", ["equal", "match", "resize"], () =>
        edit.matchSize(api, "height"),
      ),
      arrange(
        "Swap places",
        ["exchange", "switch", "position"],
        () => edit.swapPlaces(api),
        {
          predicate: () => count() === 2,
        },
      ),
      arrange("Connect with arrows", ["link", "join", "flow"], () =>
        connectSelected(api),
      ),
      arrange(
        "Rotate 90° right",
        ["turn", "clockwise"],
        () => edit.rotateSelected(api, 90),
        {
          predicate: hasSome,
        },
      ),
      arrange(
        "Rotate 90° left",
        ["turn", "counterclockwise"],
        () => edit.rotateSelected(api, -90),
        {
          predicate: hasSome,
        },
      ),
      arrange(
        "Rotate 45°",
        ["turn", "diagonal"],
        () => edit.rotateSelected(api, 45),
        {
          predicate: hasSome,
        },
      ),
      arrange(
        "Straighten",
        ["reset", "rotation", "angle"],
        () => edit.rotateSelected(api, null),
        {
          predicate: hasSome,
        },
      ),
      arrange(
        "Lock everything",
        ["protect", "freeze"],
        () => edit.setLocked(api, true),
        {
          predicate: true,
          icon: LockedIcon,
        },
      ),
      arrange(
        "Unlock everything",
        ["edit", "free"],
        () => edit.setLocked(api, false),
        {
          predicate: true,
          icon: UnlockedIcon,
        },
      ),

      // style
      ...edit.LOOKS.map(({ id, name }) =>
        style(`${name} style`, ["look", "preset", "theme", "appearance"], () =>
          edit.applyLook(api, id),
        ),
      ),
      style(
        "Color each one differently",
        ["shuffle", "palette", "rainbow", "pastel"],
        () => edit.colorEach(api),
      ),
      style(
        "Swap line and fill colors",
        ["invert", "stroke", "background"],
        () => edit.swapColors(api),
      ),
      style("Neat lines", ["straight", "roughness", "architect"], () =>
        edit.setRoughness(api, 0),
      ),
      style("Hand-drawn lines", ["rough", "sketchy", "cartoonist"], () =>
        edit.setRoughness(api, 2),
      ),

      // text
      text("Uppercase", ["capitals", "case"], () =>
        edit.changeCase(api, "upper"),
      ),
      text("Lowercase", ["small", "case"], () => edit.changeCase(api, "lower")),
      text("Title case", ["capitalize", "headline"], () =>
        edit.changeCase(api, "title"),
      ),
      text("Sentence case", ["capitalize"], () =>
        edit.changeCase(api, "sentence"),
      ),
      text("Bulleted list", ["bullets", "points"], () =>
        edit.toggleList(api, "bullets"),
      ),
      text("Numbered list", ["ordered", "steps"], () =>
        edit.toggleList(api, "numbers"),
      ),
      text("Split into sticky notes", ["lines", "explode", "break"], () => {
        if (!edit.textToNotes(api)) {
          say("Select some text first");
        }
      }),
      text(
        "Find and replace",
        ["search", "change", "substitute"],
        () => store.set(replaceDialogAtom, true),
        {
          predicate: true,
        },
      ),
      text(
        "Copy all text",
        ["words", "writing", "export", "clipboard"],
        async () => {
          const writing = edit.getWriting(api);
          await copyTextToSystemClipboard(writing.join("\n\n"));
          say(writing.length ? "Copied the text" : "There's no text to copy");
        },
        { predicate: true, viewMode: true },
      ),
      text(
        "Count words",
        ["length", "statistics", "characters"],
        () => {
          const words = edit
            .getWriting(api)
            .join(" ")
            .split(/\s+/)
            .filter(Boolean).length;
          say(`${words} ${words === 1 ? "word" : "words"}`);
        },
        { predicate: true, viewMode: true },
      ),

      // select
      pick(
        "Select everything like this",
        ["same", "type", "similar", "kind"],
        () => edit.selectSameKind(api),
        { predicate: hasSome },
      ),
      pick(
        "Select the same fill color",
        ["similar", "background"],
        () => edit.selectSameFill(api),
        { predicate: hasSome },
      ),
      pick(
        "Select the same line color",
        ["similar", "stroke"],
        () => edit.selectSameStroke(api),
        { predicate: hasSome },
      ),
      pick("Invert selection", ["other", "opposite", "rest"], () =>
        edit.invertSelection(api),
      ),
      pick("Select all text", ["words", "labels"], () =>
        edit.selectAllText(api),
      ),
      pick("Select all lines and arrows", ["connectors"], () =>
        edit.selectAllArrows(api),
      ),

      // canvas
      ...PATTERNS.map(({ value, label }) =>
        canvas(
          `${label} background`,
          ["paper", "pattern", "canvas", "dotted", "ruled", "squared"],
          () => workspace.setPattern(value),
          { predicate: () => getCanvasPattern() !== value, icon: gridIcon },
        ),
      ),
      canvas(
        "Show or hide the map",
        ["minimap", "overview", "navigator"],
        () => store.set(minimapAtom, !store.get(minimapAtom)),
        { icon: mapIcon, shortcut: getShortcutKey("Alt+M") },
      ),
      canvas("Full screen", ["maximize", "focus", "expand"], () =>
        document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen(),
      ),

      // slides
      slides(
        "Present",
        ["slideshow", "presentation", "play", "frames"],
        () => startPresentation(api),
        {
          shortcut: getShortcutKey("Alt+P"),
        },
      ),
      slides("Show slides", ["presentation", "frames", "panel"], () =>
        openSidebarTab(api, "slides"),
      ),
      slides(
        "Add slide",
        ["frame", "new", "presentation"],
        () => addSlide(api),
        {
          icon: frameToolIcon,
          viewMode: false,
        },
      ),
      slides(
        "Next frame",
        ["go", "forward", "slide"],
        () => goToNextFrame(api, 1),
        {
          predicate: hasSlides,
          icon: frameToolIcon,
        },
      ),
      slides(
        "Previous frame",
        ["go", "back", "slide"],
        () => goToNextFrame(api, -1),
        {
          predicate: hasSlides,
          icon: frameToolIcon,
        },
      ),
      slides(
        "Download slides as images",
        ["export", "png", "frames", "zip"],
        () => downloadSlides(api, current()?.name ?? "Board"),
        { predicate: hasSlides, icon: downloadIcon },
      ),
      slides(
        "Print or save as PDF",
        ["paper", "export", "document"],
        () => printBoard(api, current()?.name ?? "Board"),
        { icon: printIcon },
      ),

      // app
      app(
        t("labels.liveCollaboration"),
        ["team", "multiplayer", "share", "public", "session", "invite"],
        () => openShareDialog("collaborationOnly"),
        { icon: usersIcon, predicate: () => !!collabAPI },
      ),
      app(
        t("roomDialog.button_stopSession"),
        ["stop", "session", "end", "leave", "close", "exit", "collaboration"],
        () => collabAPI?.stopCollaboration(),
        { predicate: () => !!collabAPI?.isCollaborating() },
      ),
      app(
        t("labels.share"),
        [
          "link",
          "shareable",
          "readonly",
          "export",
          "publish",
          "snapshot",
          "url",
          "invite",
        ],
        () => openShareDialog("share"),
        { icon: share },
      ),
      account
        ? app("Sign out", ["logout", "account"], signOutSafely, {
            icon: logoutIcon,
          })
        : app(
            "Sign in",
            ["login", "signup", "account", "cloud", "sync", "devices"],
            showSignIn,
            { icon: loginIcon },
          ),
      {
        ...CommandPalette.defaultItems.toggleTheme,
        perform: () =>
          setAppTheme(editorTheme === THEME.DARK ? THEME.LIGHT : THEME.DARK),
      },
      app(
        t("labels.installPWA"),
        ["app", "desktop", "home screen", "offline"],
        async () => {
          installPrompt.prompt();
          await installPrompt.userChoice;
          // it can only be used once; browsers send another one if needed
          installPrompt = null;
        },
        { predicate: () => !!installPrompt },
      ),
      link(
        "GitHub",
        ["issues", "bugs", "requests", "report", "features", "source", "code"],
        () => openLink("https://github.com/dylandersen/dylDraw"),
        { icon: GithubIcon },
      ),
    ].map((command) => ({ ...command, label: capitalize(command.label) }));
  }, [api, boards, currentId, account, collabAPI, editorTheme, setAppTheme]);
};
