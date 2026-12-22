import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { atom, useAtomValue } from "../app-jotai";

/** the editor, for components that are far away from `App` */
export const excalidrawAPIAtom = atom<ExcalidrawImperativeAPI | null>(null);

export const useExcalidrawAPI = () => useAtomValue(excalidrawAPIAtom);
