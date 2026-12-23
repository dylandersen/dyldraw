import React from "react";

import { KEYS } from "@excalidraw/common";

import { Excalidraw, MainMenu } from "../index";

import { API } from "./helpers/api";
import { Keyboard } from "./helpers/ui";
import { act, fireEvent, render, screen, waitFor } from "./test-utils";

const pressTab = (target: Element, shiftKey = false) =>
  // `false` if something else than the browser moves the focus
  fireEvent.keyDown(target, { key: KEYS.TAB, shiftKey });

describe("keyboard access", () => {
  it("Tab leaves the canvas, unless there's a shape to convert", async () => {
    const { container } = await render(
      <Excalidraw handleKeyboardGlobally={true} />,
    );
    const editor = container.querySelector<HTMLElement>(
      ".excalidraw-container",
    )!;
    act(() => editor.focus());
    expect(pressTab(editor)).toBe(true);

    const rectangle = API.createElement({ type: "rectangle" });
    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);
    expect(pressTab(editor)).toBe(false);

    // Escape is the way out, with the shape still selected
    fireEvent.keyDown(editor, { key: KEYS.ESCAPE });
    expect(pressTab(editor)).toBe(true);
    expect(pressTab(editor, true)).toBe(true);
    expect(window.h.state.selectedElementIds).toEqual({ [rectangle.id]: true });
    expect(window.h.elements[0].type).toBe("rectangle");

    fireEvent.keyDown(editor, { key: KEYS.ARROW_RIGHT });
    expect(pressTab(editor)).toBe(false);
  });

  it("Enter and Space press what Tab leads to, not what was clicked", async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);
    const rectangle = API.createElement({ type: "rectangle" });
    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);
    const button = screen.getByRole("button", { name: "Zoom in" });

    fireEvent.keyDown(document.body, { key: KEYS.TAB });
    act(() => button.focus());
    fireEvent.keyDown(button, { key: KEYS.ENTER });
    expect(window.h.state.editingTextElement).toBe(null);
    act(() => button.blur());

    fireEvent.pointerDown(button);
    act(() => button.focus());
    fireEvent.keyDown(button, { key: KEYS.ENTER });
    expect(window.h.state.editingTextElement).not.toBe(null);
  });

  it("Tab reaches the controls in a menu, and comes back", async () => {
    await render(
      <Excalidraw>
        <MainMenu>
          <MainMenu.Item>First</MainMenu.Item>
          <MainMenu.Item>Second</MainMenu.Item>
          <MainMenu.ItemCustom>
            <select aria-label="Size">
              <option>Small</option>
              <option>Second</option>
            </select>
            <button type="button">Reset</button>
          </MainMenu.ItemCustom>
        </MainMenu>
      </Excalidraw>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const first = await screen.findByRole("menuitem", { name: "First" });
    const select = screen.getByRole("combobox", { name: "Size" });
    const button = screen.getByRole("button", { name: "Reset" });

    act(() => first.focus());
    for (const next of [select, button, first]) {
      pressTab(document.activeElement!);
      expect(document.activeElement).toBe(next);
    }
    pressTab(first, true);
    expect(document.activeElement).toBe(button);

    // the menu doesn't take the letter to jump to "Second"
    act(() => select.focus());
    fireEvent.keyDown(select, { key: "s" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(select);
  });

  it("dialogs have a name", async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);

    act(() => window.h.app.setOpenDialog({ name: "help" }));
    expect(await screen.findByRole("dialog", { name: "Help" })).toBeTruthy();
    act(() => window.h.app.setOpenDialog({ name: "imageExport" }));
    expect(
      await screen.findByRole("dialog", { name: "Export image" }),
    ).toBeTruthy();
  });

  it("messages are in an element that was there before", async () => {
    const { container } = await render(<Excalidraw />);
    const status = container.querySelector('.excalidraw > [role="status"]')!;
    expect(status.textContent).toBe("");
    act(() => window.h.app.setToast({ message: "Copied" }));
    await waitFor(() => expect(status.textContent).toContain("Copied"));
    Keyboard.keyPress(KEYS.ESCAPE);
  });
});
