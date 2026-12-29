import { webcrypto } from "crypto";
import fs from "fs";
import path from "path";

import { loadFromBlob } from "@excalidraw/excalidraw/data/blob";
import {
  compressData,
  decompressData,
} from "@excalidraw/excalidraw/data/encode";
import { generateEncryptionKey } from "@excalidraw/excalidraw/data/encryption";
import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";

// Run android/test-interop.sh to produce the native fixtures for this test.
it.runIf(process.env.DYLDRAW_INTEROP === "true")(
  "reads Android files and returns a website drawing to Android",
  async () => {
    const dir = path.resolve(__dirname, "../../android/app/build/interop");
    const input = (ext: string) =>
      new Uint8Array(fs.readFileSync(path.join(dir, `from-android.${ext}`)));
    vi.stubGlobal("crypto", webcrypto);
    try {
      const fixture = JSON.parse(new TextDecoder().decode(input("json")));
      const { data } = await decompressData(
        new Uint8Array(Buffer.from(fixture.packed, "base64")),
        { decryptionKey: new URL(fixture.url).hash.split(",")[1] },
      );
      const files = [
        new File([data], "Android.excalidraw", { type: "application/json" }),
        new File([input("svg")], "Android.svg", { type: "image/svg+xml" }),
        new File([input("png")], "Android.png", { type: "image/png" }),
      ];
      const results = await Promise.all(
        files.map((file) => loadFromBlob(file, null, null)),
      );
      for (const scene of results) {
        const elements = scene.elements ?? [];
        expect(
          elements.some((el) => el.type === "text" && el.text === "東京"),
        ).toBe(true);
        const arrows = elements.filter((el) => el.type === "arrow");
        expect(arrows).toHaveLength(2);
        expect(arrows).toContainEqual(
          expect.objectContaining({
            endArrowhead: "diamond_outline",
            points: expect.arrayContaining([expect.any(Array)]),
          }),
        );
        expect(elements.find((el) => el.type === "image")).toMatchObject({
          scale: [-1, 1],
          crop: {
            x: 14,
            y: 0,
            width: 28,
            height: 77,
            naturalWidth: 56,
            naturalHeight: 77,
          },
        });
        expect(Object.values(scene.files ?? {})).toHaveLength(1);
        expect(
          arrows.every(
            (el) => el.type === "arrow" && el.startBinding && el.endBinding,
          ),
        ).toBe(true);
      }
      const scene = results[0];
      const serialized = serializeAsJSON(
        scene.elements ?? [],
        scene.appState ?? {},
        scene.files ?? {},
        "local",
      );
      const encryptionKey = await generateEncryptionKey("string");
      const packed = await compressData(new TextEncoder().encode(serialized), {
        encryptionKey,
        metadata: { name: "Dyldraw" },
      });
      fs.writeFileSync(
        path.join(dir, "from-web.json"),
        JSON.stringify({
          fragment: `json=d-01020304050607080900,${encryptionKey}`,
          packed: Buffer.from(packed).toString("base64"),
        }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
