import { getToolbarTools, SHAPES } from "../components/shapes";

import type { AppClassProperties } from "../types";

const toolsWith = (type: "selection" | "lasso") =>
  getToolbarTools({
    state: { preferredSelectionTool: { type, initialized: true } },
  } as AppClassProperties).map((tool) => tool.value);

describe("getToolbarTools", () => {
  it("shows the tools as they are when the selection is preferred", () => {
    expect(toolsWith("selection")).toEqual(SHAPES.map((tool) => tool.value));
  });

  it("puts the lasso where the selection was and keeps the hand", () => {
    const tools = toolsWith("lasso");
    expect(tools).not.toContain("selection");
    expect(tools.slice(0, 2)).toEqual(["hand", "lasso"]);
    expect(tools).toHaveLength(SHAPES.length);
  });
});
