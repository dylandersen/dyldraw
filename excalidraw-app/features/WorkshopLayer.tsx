import { Suspense, lazy, useEffect } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { useAtom } from "../app-jotai";

import { readWorkshop, workshopAtom } from "./workshop";

const WorkshopBar = lazy(() => import("./WorkshopBar"));

/** The timer and the vote, for everybody on the board. */
export const WorkshopLayer = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const [{ timer, ballot }, setWorkshop] = useAtom(workshopAtom);

  useEffect(() => {
    let last: unknown = null;
    let signature = "";
    const read = () => {
      const elements = api.getSceneElements();
      if (elements === last) {
        return;
      }
      last = elements;
      const next = readWorkshop(elements);
      const nextSignature = JSON.stringify(next);
      if (nextSignature !== signature) {
        signature = nextSignature;
        setWorkshop(next);
      }
    };
    read();
    return api.onChange(read);
  }, [api, setWorkshop]);

  return timer || ballot ? (
    <Suspense fallback={null}>
      <WorkshopBar api={api} />
    </Suspense>
  ) : null;
};
