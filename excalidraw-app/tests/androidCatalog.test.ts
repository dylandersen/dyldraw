import fs from "fs";
import path from "path";

import { OUTLINED_SHAPES, toSvgPath } from "@excalidraw/element";

import { SHAPES } from "../features/shapes";
import { TEMPLATES } from "../features/templates";
import { drawDeviceSketch } from "../workspace/components/TwoDevices";

// Artwork and template data only. The Android build and renderer run without Node.
it("keeps the Android drawing catalog in step with the website", () => {
  const file = path.resolve(
    __dirname,
    "../../android/app/src/main/assets/catalog.json",
  );
  const data = {
    templates: TEMPLATES.map(({ build, sketch, ...template }) => ({
      ...template,
      elements: build(),
      sketch: sketch?.(),
    })),
    shapes: SHAPES.map((item) => {
      const { shape, width, height } = item;
      if (!shape) {
        return item;
      }
      const { outline, details } = OUTLINED_SHAPES[shape];
      return {
        ...item,
        path: toSvgPath(outline(width, height, 0)),
        rounded: toSvgPath(outline(width, height, 12)),
        details: toSvgPath(details?.(width, height) ?? []),
      };
    }),
    devices: drawDeviceSketch(),
  };
  const json = JSON.stringify(data, (_, value) =>
    typeof value === "string" ? value.replace(/(\d+\.\d{3})\d+/g, "$1") : value,
  );
  if (process.env.UPDATE_ANDROID_CATALOG === "true") {
    fs.writeFileSync(file, `${json}\n`);
  }
  expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(JSON.parse(json));
});
