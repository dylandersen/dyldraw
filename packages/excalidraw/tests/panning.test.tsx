import React from "react";

import { Excalidraw } from "../index";
import { renderStaticScene } from "../renderer/staticScene";

import { API } from "./helpers/api";
import { act, fireEvent, GlobalTestState, render } from "./test-utils";

const { h } = window;

const wheel = (deltaX: number, deltaY: number) =>
  fireEvent.wheel(GlobalTestState.interactiveCanvas, { deltaX, deltaY });

describe("panning", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  it("stops at whole pixels, whatever the wheel says", () => {
    act(() => h.app.setState({ scrollX: 0.3, scrollY: 0 }));
    wheel(10.4, 0);
    expect(h.state.scrollX).toBe(-10);
    // nothing moves in a direction nobody scrolled in
    expect(h.state.scrollY).toBe(0);
  });

  it("doesn't look at every element's place in the scene again", () => {
    API.setElements([API.createElement({ type: "rectangle" })]);
    const get = (scrollX: number) =>
      h.app.renderer.getRenderableElements({
        zoom: h.state.zoom,
        offsetLeft: 0,
        offsetTop: 0,
        width: 200,
        height: 100,
        scrollX,
        scrollY: 0,
        editingTextElement: null,
        newElementId: undefined,
        sceneNonce: h.app.scene.getSceneNonce(),
      });
    expect(get(0).elementsMap).toBe(get(50).elementsMap);
  });

  it("paints elements whose stroke reaches into view", () => {
    API.setElements([
      API.createElement({
        type: "rectangle",
        x: 205,
        y: 10,
        width: 50,
        height: 50,
      }),
    ]);
    const { visibleElements, paintedElements } =
      h.app.renderer.getRenderableElements({
        zoom: h.state.zoom,
        offsetLeft: 0,
        offsetTop: 0,
        width: 200,
        height: 100,
        scrollX: 0,
        scrollY: 0,
        editingTextElement: null,
        newElementId: undefined,
        sceneNonce: h.app.scene.getSceneNonce(),
      });
    expect(visibleElements).toHaveLength(0);
    expect(paintedElements).toHaveLength(1);
  });

  it("moves the canvas instead of painting it, until something changes", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const drawImage = vi.spyOn(canvas.getContext("2d")!, "drawImage");
    const copies = () =>
      drawImage.mock.calls.filter(([source]) => source === canvas).length;

    const elementsMap = h.app.scene.getNonDeletedElementsMap();
    const renderConfig = {
      canvasBackgroundColor: "#fff",
      imageCache: h.app.imageCache,
      renderGrid: false,
      isExporting: false,
      embedsValidationStatus: new Map(),
      elementsPendingErasure: new Set<string>(),
      pendingFlowchartNodes: null,
      theme: h.state.theme,
    };
    const paint = (
      scrollX: number,
      { sceneNonce, scale = 1 }: { sceneNonce?: number; scale?: number },
    ) => {
      drawImage.mockClear();
      renderStaticScene({
        canvas,
        rc: h.app.rc,
        elementsMap: elementsMap as any,
        allElementsMap: elementsMap,
        visibleElements: [],
        scale,
        sceneNonce,
        appState: { ...h.state, scrollX, scrollY: 0 },
        renderConfig,
      });
      return copies();
    };

    // the first time, everything is new
    expect(paint(0, { sceneNonce: 1 })).toBe(0);
    expect(paint(10, { sceneNonce: 1 })).toBe(1);
    // an element changed
    expect(paint(20, { sceneNonce: 2 })).toBe(0);
    expect(paint(30, { sceneNonce: 2 })).toBe(1);
    // that's between two pixels
    expect(paint(35.5, { sceneNonce: 2 })).toBe(0);
    // nothing of what was there is still in view
    expect(paint(535.5, { sceneNonce: 2 })).toBe(0);
    // exports are always painted in full
    expect(paint(545.5, {})).toBe(0);
  });
});
