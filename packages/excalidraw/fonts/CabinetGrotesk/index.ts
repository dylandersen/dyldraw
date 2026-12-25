import { type ExcalidrawFontFaceDescriptor } from "../Fonts";

import CabinetGrotesk from "./CabinetGrotesk-Medium.woff2";

export const CabinetGroteskFontFaces: ExcalidrawFontFaceDescriptor[] = [
  {
    uri: CabinetGrotesk,
    descriptors: {
      // Everything it has, except for loose accents: the browser would stack
      // them on letters like ế, which other fonts have as one
      unicodeRange:
        "U+0020-007E, U+00A0-00A3, U+00A5-00B4, U+00B6-0137, U+0139-0148, U+014A-017E, U+0192, U+01FC-01FF, U+0218-021B, U+0237, U+02C6-02C7, U+02D8-02DD, U+0394, U+03A9, U+03C0, U+1E80-1E85, U+1EBC-1EBD, U+1EF2-1EF3, U+1EF8-1EF9, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+20AC, U+20B9, U+2122, U+2126, U+212E, U+2202, U+2206, U+220F, U+2211-2212, U+221A, U+221E, U+222B, U+2248, U+2260, U+2264-2265, U+25CA, U+FB00-FB04",
      weight: "500",
    },
  },
];
