import { Footer } from "@excalidraw/excalidraw/index";
import React from "react";

import { DebugFooter, isVisualDebuggerEnabled } from "./DebugCanvas";

export const AppFooter = React.memo(({ onChange }: { onChange: () => void }) =>
  isVisualDebuggerEnabled() ? (
    <Footer>
      <DebugFooter onChange={onChange} />
    </Footer>
  ) : null,
);
