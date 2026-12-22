import React from "react";

import { KEYS } from "@excalidraw/common";

import { Excalidraw } from "../../index";
import { API } from "../../tests/helpers/api";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "../../tests/test-utils";

const { h } = window;

describe("menu button", () => {
  it.each([KEYS.ENTER, KEYS.SPACE, KEYS.ARROW_DOWN])(
    "opens with the key %j, and the canvas doesn't get it",
    async (key) => {
      await render(<Excalidraw handleKeyboardGlobally />);
      const rect = API.createElement({ type: "rectangle", x: 10, y: 10 });
      API.setElements([rect]);
      API.setSelectedElements([rect]);

      const trigger = screen.getByTestId("main-menu-trigger");
      act(() => trigger.focus());
      fireEvent.keyDown(trigger, { key });

      await waitFor(() =>
        expect(screen.getByTestId("dropdown-menu")).not.toBe(null),
      );
      expect(h.elements[0].y).toBe(10);
      expect(h.state.editingTextElement).toBe(null);
    },
  );
});
