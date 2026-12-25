import { createIcon } from "@excalidraw/excalidraw/components/icons";

import type { ReactNode } from "react";

/** Paths from Tabler Icons (MIT), same family as the editor's own icons. */
const icon = (paths: string[], extra?: ReactNode) =>
  createIcon(
    <g>
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
      {extra}
    </g>,
    {
      width: 24,
      height: 24,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.75,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
  );

export const boardsIcon = icon([
  "M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z",
  "M14 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z",
  "M4 16a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z",
  "M14 13a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z",
]);
export const diagramIcon = icon([
  "M3 15m0 2a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2z",
  "M15 15m0 2a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2z",
  "M9 3m0 2a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v2a2 2 0 0 1 -2 2h-2a2 2 0 0 1 -2 -2z",
  "M6 15v-1a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v1",
  "M12 9l0 3",
]);
export const commentIcon = icon([
  "M4 21v-13a3 3 0 0 1 3 -3h10a3 3 0 0 1 3 3v6a3 3 0 0 1 -3 3h-9l-4 4",
  "M8 9l8 0",
  "M8 13l6 0",
]);
export const checkIcon = icon(["M5 12l5 5l10 -10"]);
export const cloudCheckIcon = icon([
  "M11 18.004h-4.343c-2.572 -.004 -4.657 -2.011 -4.657 -4.487c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.388 0 2.585 .82 3.138 2.007",
  "M15 19l2 2l4 -4",
]);
export const cloudUpIcon = icon([
  "M7 18a4.6 4.4 0 0 1 0 -9a5 4.5 0 0 1 11 2h1a3.5 3.5 0 0 1 0 7h-1",
  "M9 15l3 -3l3 3",
  "M12 12l0 9",
]);
export const cloudOffIcon = icon([
  "M9.58 5.548c.24 -.11 .492 -.207 .752 -.286c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.486c0 .957 -.383 1.824 -1.003 2.454m-2.997 1.033h-11.343c-2.572 -.004 -4.657 -2.011 -4.657 -4.487c0 -2.475 2.085 -4.482 4.657 -4.482c.13 -.582 .37 -1.128 .7 -1.62",
  "M3 3l18 18",
]);
export const deviceIcon = icon([
  "M3 19l18 0",
  "M5 7a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1z",
]);
export const phoneIcon = icon([
  "M6 5a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-14z",
  "M11 4h2",
  "M12 17v.01",
]);
export const alertIcon = icon([
  "M12 9v4",
  "M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z",
  "M12 16h.01",
]);
export const pinIcon = icon([
  "M15 4.5l-4 4l-4 1.5l-1.5 1.5l7 7l1.5 -1.5l1.5 -4l4 -4",
  "M9 15l-4.5 4.5",
  "M14.5 4l5.5 5.5",
]);
export const dotsIcon = icon([
  "M5 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
  "M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
  "M19 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
]);
export const restoreIcon = icon([
  "M3.06 13a9 9 0 1 0 .49 -4.087",
  "M3 4.001v5h5",
  "M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
]);
export const logoutIcon = icon([
  "M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2",
  "M9 12h12l-3 -3",
  "M18 15l3 -3",
]);
export const templateIcon = icon([
  "M4 4m0 1a1 1 0 0 1 1 -1h14a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-14a1 1 0 0 1 -1 -1z",
  "M4 12m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z",
  "M14 12l6 0",
  "M14 16l6 0",
  "M14 20l6 0",
]);
export const stickyNoteIcon = icon([
  "M13 20l7 -7",
  "M13 20v-6a1 1 0 0 1 1 -1h6v-7a2 2 0 0 0 -2 -2h-12a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7",
]);
export const historyIcon = icon([
  "M12 8l0 4l2 2",
  "M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5",
]);
export const pencilIcon = icon([
  "M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4",
  "M13.5 6.5l4 4",
]);
export const fileIcon = icon([
  "M14 3v4a1 1 0 0 0 1 1h4",
  "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z",
  "M12 11v6",
  "M9.5 13.5l2.5 -2.5l2.5 2.5",
]);
export const archiveIcon = icon([
  "M3 4m0 2a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v0a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z",
  "M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-10",
  "M10 12l4 0",
]);
export const printIcon = icon([
  "M17 17h2a2 2 0 0 0 2 -2v-4a2 2 0 0 0 -2 -2h-14a2 2 0 0 0 -2 2v4a2 2 0 0 0 2 2h2",
  "M17 9v-4a2 2 0 0 0 -2 -2h-6a2 2 0 0 0 -2 2v4",
  "M7 13m0 2a2 2 0 0 1 2 -2h6a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-6a2 2 0 0 1 -2 -2z",
]);
export const timerIcon = icon([
  "M12 13m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0",
  "M14.5 10.5l-2.5 2.5",
  "M17 8l1 -1",
  "M14 3h-4",
]);
export const voteIcon = icon([
  "M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0",
  "M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
]);
export const mapIcon = icon([
  "M3 7l6 -3l6 3l6 -3v13l-6 3l-6 -3l-6 3v-13",
  "M9 4v13",
  "M15 7v13",
]);
export const sparkleIcon = icon([
  "M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z",
]);
