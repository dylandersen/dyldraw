import { DEFAULT_FONT_FAMILY, FONT_FAMILY } from "@excalidraw/common";

import { STORAGE_KEYS } from "../app_constants";
import { importFromLocalStorage } from "../data/localStorage";

describe("a new default font", () => {
  const open = (font: number, adopted: number | null) => {
    localStorage.clear();
    localStorage.setItem(
      STORAGE_KEYS.LOCAL_STORAGE_APP_STATE,
      JSON.stringify({ currentItemFontFamily: font }),
    );
    if (adopted) {
      localStorage.setItem(
        STORAGE_KEYS.LOCAL_STORAGE_DEFAULT_FONT,
        String(adopted),
      );
    }
    return importFromLocalStorage().appState?.currentItemFontFamily;
  };

  it("replaces the default of the last visit", () => {
    expect(open(FONT_FAMILY.Allo, FONT_FAMILY.Allo)).toBe(DEFAULT_FONT_FAMILY);
    expect(open(FONT_FAMILY.Excalifont, null)).toBe(DEFAULT_FONT_FAMILY);
  });

  it("leaves a font that was picked alone", () => {
    expect(open(FONT_FAMILY.Lora, FONT_FAMILY.Allo)).toBe(FONT_FAMILY.Lora);
    // also when it's a former default
    expect(open(FONT_FAMILY.Allo, DEFAULT_FONT_FAMILY)).toBe(FONT_FAMILY.Allo);
  });
});
