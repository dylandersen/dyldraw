// Draws the app icon and the document icon, and writes every size the bundle
// needs. Nothing to install: it uses the Chrome that's on the Mac, sips and
// iconutil.
//
//   node desktop/src-tauri/icons/source/build.mjs
//
// The monster stands on the navy desk, with the white edge its drawing has.
// The face is redrawn from public/android-chrome-512x512.png, because the
// largest mascot there is has 512 pixels and this needs 1024. Coordinates are
// those of its head, four times enlarged.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = path.dirname(fileURLToPath(import.meta.url));
const ICONS = path.dirname(SOURCE);
const CHROME =
  process.env.CHROME ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const INK = "#4d262e";
const FUR = "#67c1dc";
const FUR_DARK = "#4c86b3";
const FUR_LIGHT = "#aadfef";
const STRIPE = "#a17dcb";
const STRIPE_DARK = "#7162a6";
const FRAME = "#fbca3a";
const FRAME_DARK = "#e6a449";
const LENS = "#f9e387";
const LENS_DARK = "#d59c50";
const HORN = "#a58fb1";
const HORN_LIGHT = "#cda9d0";
const HORN_DARK = "#736590";
const WHITE = "#fbfcf7";
/** The navy desk of BRAND.md, `--color-primary` */
const DESK = "#223d59";

/** `small` is for 16 and 32 pixels: thicker lines, and no fur that would blur. */
const face = ({ small, sticker }) => {
  const line = small ? 20 : 15;
  const rim = small ? 46 : 40;
  const thin = small ? 12 : 10;

  const body = `M150 700
    L118 712 Q96 735 92 772 L128 756 Q98 790 94 836 L132 822 Q112 850 116 892
    Q40 950 -20 1060 Q-60 1140 -80 1320 L1420 1320 Q1390 1130 1300 1010
    L1264 994 Q1262 936 1226 894 L1184 878 Q1200 846 1176 812
    L1150 800 Q1166 740 1158 690 L1126 672 Q1140 640 1136 590
    Q1134 510 1112 452 L1072 432 Q1086 396 1056 350
    L905 230 Q880 218 846 212 L874 196 Q800 176 728 186
    Q722 146 688 132 Q692 152 684 170 Q650 118 580 102 Q574 134 604 166
    Q540 130 488 142 Q476 152 498 180 Q440 188 465 192 Q396 196 346 214
    L376 236 Q330 244 284 270 L308 280 Q268 290 240 320 L264 328
    Q236 340 214 374 Z`;

  // The edge of the chin, one tuft after the other, longest in the middle
  const tufts = Array.from({ length: 15 }, (_, i) => {
    const at = (t) => [104 + 1070 * t, 880 + 210 * (1 - (2 * t - 0.72) ** 2)];
    const [x0, y0] = at(i / 15);
    const [x, y] = at((i + 1) / 15);
    return i < 6
      ? `Q${x - 44} ${y + 4} ${x} ${y + 28} L${x - 14} ${y}`
      : `L${x0 + 6} ${y0 + 30} Q${x0 + 50} ${y0 + 10} ${x} ${y}`;
  }).join(" ");

  const leftHorn = `M236 356 Q160 280 158 180 Q160 90 186 62 Q206 42 224 66
    Q250 160 352 232 L374 236 L300 290 Z`;
  const rightHorn = `M905 236 Q1000 192 1068 78 Q1086 50 1106 72
    Q1142 140 1124 226 Q1110 310 1022 376 Q972 388 924 340
    Q874 284 905 236 Z`;

  const lens = (cx, cy, rx, ry, id, shade) => `
    <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${FRAME}"/>
    ${
      small
        ? ""
        : `<path clip-path="url(#${id}-frame)" fill="${FRAME_DARK}" d="M${
            cx - rx
          } ${cy + 50} Q${cx - rx * 0.7} ${cy + ry * 0.93} ${cx} ${
            cy + ry * 0.9
          } Q${cx + rx * 0.7} ${cy + ry * 0.93} ${cx + rx} ${cy + 50} V${
            cy + ry
          } H${cx - rx} Z"/>`
    }
    <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${INK}" stroke-width="${line}"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${rx - rim}" ry="${
    ry - rim - 2
  }" fill="${LENS}"/>
    ${small ? "" : shade}
    <ellipse cx="${cx}" cy="${cy}" rx="${rx - rim}" ry="${
    ry - rim - 2
  }" fill="none" stroke="${INK}" stroke-width="${thin}"/>`;

  const eye = (cx, cy) => `
    <ellipse cx="${cx}" cy="${cy}" rx="${small ? 54 : 45}" ry="${
    small ? 78 : 68
  }" fill="${INK}"/>
    <circle cx="${cx + 13}" cy="${cy - 24}" r="${
    small ? 22 : 17
  }" fill="${WHITE}"/>`;

  const mark = (d) =>
    `<path d="${d}" fill="none" stroke="${STRIPE}" stroke-width="10"/>`;

  return `
  <defs>
    <clipPath id="body"><path d="${body}"/></clipPath>
    <clipPath id="horn-l"><path d="${leftHorn}"/></clipPath>
    <clipPath id="horn-r"><path d="${rightHorn}"/></clipPath>
    <clipPath id="l-frame"><ellipse cx="256" cy="560" rx="177" ry="192"/></clipPath>
    <clipPath id="r-frame"><ellipse cx="711" cy="563" rx="192" ry="194"/></clipPath>
    <clipPath id="l-lens"><ellipse cx="256" cy="560" rx="137" ry="150"/></clipPath>
  </defs>
  <g stroke-linejoin="round" stroke-linecap="round">
    ${
      sticker
        ? `<g fill="${WHITE}" stroke="${WHITE}" stroke-width="${
            small ? 74 : 60
          }">
      <path d="${leftHorn}"/><path d="${body}"/><path d="${rightHorn}"/>
      <ellipse cx="256" cy="560" rx="177" ry="192"/>
      <path d="M900 526 L1106 528 Q1152 528 1174 570 Q1200 616 1176 630 Q1150 644 1130 602"/>
    </g>`
        : ""
    }
    <path d="${leftHorn}" fill="${HORN}"/>
    <g clip-path="url(#horn-l)">
      <path d="M150 60 L212 40 Q196 130 250 220 Q190 250 220 380 L140 380 Z" fill="${HORN_DARK}"/>
      <path d="M236 60 Q256 150 372 236 L330 262 Q226 180 206 70 Z" fill="${HORN_LIGHT}"/>
      ${
        small
          ? ""
          : `<path d="M170 144 Q200 126 238 128 M178 236 Q206 184 272 178 M222 306 Q240 244 322 222" fill="none" stroke="${INK}" stroke-width="8"/>`
      }
    </g>
    <path d="${leftHorn}" fill="none" stroke="${INK}" stroke-width="${line}"/>

    <path d="${body}" fill="${FUR}"/>
    <g clip-path="url(#body)">
      <path d="M1400 170 L728 180 Q800 214 846 222 L826 246 Q880 262 906 330
        Q930 400 1012 440 L984 446 Q1012 470 1016 520 L1040 640
        Q1040 700 1076 726 L1044 728 Q1050 780 1090 812 L1064 836
        Q1120 850 1150 910 L1116 916 Q1180 960 1196 1040 L1166 1042
        Q1210 1090 1220 1180 L1190 1320 L1400 1320 Z" fill="${FUR_DARK}"/>
      <path d="M-100 960 L104 880 ${tufts} L1400 900 V1320 H-100 Z" fill="${STRIPE}"/>
      <path d="M1076 776 Q1130 790 1220 772 L1220 870 L1164 862 Q1120 830 1064 836
        L1090 812 Z M1130 936 L1180 896 L1400 900 V1320 H1210 L1176 1200 L1204 1206
        Q1200 1130 1166 1070 L1194 1072 Q1176 990 1130 936 Z" fill="${STRIPE_DARK}"/>
      ${
        small
          ? ""
          : `<path d="M346 222 Q400 206 470 206 M500 178 Q540 160 600 178
        M250 344 Q280 300 330 290 M308 268 Q340 250 390 246
        M112 740 Q130 740 128 780 Q120 800 140 850" fill="none" stroke="${FUR_LIGHT}" stroke-width="13"/>`
      }
      <path d="M124 720 Q190 780 290 768 Q400 750 446 606 L520 606
        Q560 756 700 776 Q850 780 914 606 L1130 606 L1130 560 H100 Z" fill="${FUR_DARK}"/>
    </g>
    <path d="${body}" fill="none" stroke="${INK}" stroke-width="${line}"/>
    ${
      small
        ? ""
        : `<path d="M462 294 Q520 304 576 268 Q560 306 536 298 Q500 312 462 294 Z" fill="${FUR_DARK}"/>
    <path d="M500 206 Q440 218 438 260 Q450 296 522 264" fill="none" stroke="${INK}" stroke-width="13"/>
    ${mark("M330 322 L346 294 L354 312 L370 292 L376 316")}
    ${mark("M456 352 Q446 384 462 396 L478 376 Q480 404 498 402 L516 378")}
    ${mark("M750 276 L782 266 L786 288 L812 284 Q824 296 802 308")}
    ${mark("M1008 494 L1030 478 L1034 448 M1028 492 L1052 466")}
    ${mark("M996 662 Q1024 690 1012 704 Q1002 712 986 700")}
    ${mark("M924 726 Q944 744 944 762 L914 764 Q936 780 926 794 L904 790")}
    ${mark("M172 800 Q152 826 164 836 L186 832 Q172 856 196 860")}
    ${mark("M820 874 Q824 900 842 898 Q848 880 840 866")}`
    }

    <path d="${rightHorn}" fill="${HORN}"/>
    <g clip-path="url(#horn-r)">
      <path d="M1100 40 Q1110 180 1040 270 Q990 330 910 330 L960 400 L1140 380 L1160 60 Z" fill="${HORN_DARK}"/>
      <path d="M1088 60 Q1040 230 896 286 L890 230 L1060 70 Z" fill="${HORN_LIGHT}"/>
      ${
        small
          ? ""
          : `<path d="M1054 124 Q1080 154 1130 158 M1006 194 Q1030 258 1112 266 M944 236 Q960 314 1052 346" fill="none" stroke="${INK}" stroke-width="8"/>`
      }
    </g>
    <path d="${rightHorn}" fill="none" stroke="${INK}" stroke-width="${line}"/>

    <path d="M900 526 L1106 528 Q1152 528 1174 570 Q1200 616 1176 630
      Q1150 644 1130 602 Q1118 574 1080 576 L900 584 Z" fill="${FRAME}"/>
    ${
      small
        ? ""
        : `<path d="M900 566 L1080 558 Q1130 556 1146 600 Q1156 624 1172 622 L1160 640 Q1140 630 1130 602 Q1118 574 1080 576 L900 584 Z" fill="${FRAME_DARK}"/>`
    }
    <path d="M900 526 L1106 528 Q1152 528 1174 570 Q1200 616 1176 630
      Q1150 644 1130 602 Q1118 574 1080 576 L900 584" fill="none" stroke="${INK}" stroke-width="${line}"/>

    ${lens(
      256,
      560,
      177,
      192,
      "l",
      `<g clip-path="url(#l-lens)"><path d="M196 400 Q168 450 170 510 L156 540 L160 590 Q146 640 156 690 L100 700 V400 Z" fill="${LENS_DARK}"/></g>
      <path d="M276 456 Q284 440 312 450 Q344 468 334 490 Q318 500 296 484 Q272 470 276 456 Z" fill="${WHITE}"/>`,
    )}
    ${lens(
      711,
      563,
      192,
      194,
      "r",
      `<path d="M730 456 Q742 438 772 456 Q812 480 804 506 Q788 520 768 494 Q730 478 730 456 Z" fill="${WHITE}"/>
      <circle cx="816" cy="542" r="14" fill="${WHITE}"/>`,
    )}
    <path d="M424 556 Q474 520 526 556 V592 Q474 560 424 592 Z" fill="${FRAME}"/>
    <path d="M426 552 Q474 518 524 552 M430 594 Q474 562 524 594" fill="none" stroke="${INK}" stroke-width="${line}"/>
    ${eye(320, 592)}
    ${eye(658, 594)}

    <path d="M312 806 Q330 774 354 774 Q378 782 384 836 Z" fill="${WHITE}" stroke="${INK}" stroke-width="${thin}"/>
    <path d="M580 844 Q584 790 612 786 Q640 792 658 824 Z" fill="${WHITE}" stroke="${INK}" stroke-width="${thin}"/>
    ${
      small
        ? ""
        : `<path d="M330 842 Q400 880 510 882 Q620 872 700 826" fill="none" stroke="${FUR_LIGHT}" stroke-width="12"/>
    <path d="M414 904 Q478 930 544 914 Q520 946 484 948 Q440 940 414 904 Z" fill="${FUR_DARK}"/>
    <path d="M414 904 Q478 930 544 914" fill="none" stroke="${INK}" stroke-opacity=".6" stroke-width="8"/>`
    }
    <path d="M284 790 Q380 860 510 856 Q650 850 728 794 M712 794 Q736 790 744 814" fill="none" stroke="${INK}" stroke-width="${line}"/>
  </g>`;
};

/** Apple's rounded square: its corners start to bend earlier than a circle's. */
const tile = (x, y, size, r) => {
  const p = (dx, dy) => `${(x + dx).toFixed(2)} ${(y + dy).toFixed(2)}`;
  const s = size;
  const [a, b, c, d, e, f, g] = [
    1.52866, 1.08849, 0.8373, 0.63149, 0.37282, 0.16906, 0.07491,
  ].map((k) => k * r);
  return `M${p(a, 0)} L${p(s - a, 0)}
    C${p(s - b, 0)} ${p(s - c, 0)} ${p(s - d, g)}
    C${p(s - e, f)} ${p(s - f, e)} ${p(s - g, d)}
    C${p(s, c)} ${p(s, b)} ${p(s, a)} L${p(s, s - a)}
    C${p(s, s - b)} ${p(s, s - c)} ${p(s - g, s - d)}
    C${p(s - f, s - e)} ${p(s - e, s - f)} ${p(s - d, s - g)}
    C${p(s - c, s)} ${p(s - b, s)} ${p(s - a, s)} L${p(a, s)}
    C${p(b, s)} ${p(c, s)} ${p(d, s - g)}
    C${p(e, s - f)} ${p(f, s - e)} ${p(g, s - d)}
    C${p(0, s - c)} ${p(0, s - b)} ${p(0, s - a)} L${p(0, a)}
    C${p(0, b)} ${p(0, c)} ${p(g, d)}
    C${p(f, e)} ${p(e, f)} ${p(d, g)} C${p(c, 0)} ${p(b, 0)} ${p(a, 0)} Z`;
};

const shadow = `<filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
    <feDropShadow dx="0" dy="12" stdDeviation="11" flood-color="#000" flood-opacity=".3"/>
  </filter>`;

const svg = (content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${content}</svg>\n`;

const appIcon = ({ small }) => {
  const shape = tile(100, 100, 824, 185.4);
  const scale = small ? 0.68 : 0.63;
  return svg(`
  <defs>${shadow}<clipPath id="tile"><path d="${shape}"/></clipPath></defs>
  <path d="${shape}" fill="${DESK}" filter="url(#shadow)"/>
  <g clip-path="url(#tile)">
    <g transform="translate(${512 - 632 * scale} ${
    small ? 146 : 176
  }) scale(${scale})">${face({ small, sticker: true })}</g>
  </g>`);
};

/** A white page with a folded corner. */
const documentIcon = ({ small }) => {
  const page = `M216 64 H632 L832 264 V936 Q832 960 808 960 H216
    Q192 960 192 936 V88 Q192 64 216 64 Z`;
  const scale = small ? 0.5 : 0.42;
  return svg(`
  <defs>${shadow}
    <clipPath id="page"><path d="${page}"/></clipPath>
  </defs>
  <path d="${page}" fill="#fff" filter="url(#shadow)"/>
  <g clip-path="url(#page)">
    <g transform="translate(${512 - 632 * scale} ${
    small ? 350 : 436
  }) scale(${scale})">${face({ small })}</g>
  </g>
  <path d="M632 64 V240 Q632 264 656 264 H832 Z" fill="#d5e0eb"/>
  <path d="${page}" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="${
    small ? 12 : 4
  }"/>`);
};

const work = mkdtempSync(path.join(tmpdir(), "dyldraw-icons-"));

const render = (source, size, target) => {
  const page = path.join(work, "page.html");
  writeFileSync(
    page,
    `<style>html,body{margin:0;overflow:hidden}svg{display:block;margin:1px;width:${size}px;height:${size}px}</style>${source}`,
  );
  // Chrome doesn't make a window that small, so they're cut out, one pixel in:
  // sips takes an offset of zero as "from the middle"
  const window = Math.max(size, 512) + 2;
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--default-background-color=00000000",
      `--user-data-dir=${path.join(work, "profile")}`,
      `--window-size=${window},${window + 200}`,
      `--screenshot=${target}`,
      `file://${page}`,
    ],
    { stdio: "ignore" },
  );
  execFileSync(
    "sips",
    ["-c", size, size, "--cropOffset", 1, 1, target].map(String),
    { stdio: "ignore" },
  );
};

const build = (name, draw) => {
  const set = path.join(work, `${name}.iconset`);
  mkdirSync(set);
  writeFileSync(path.join(SOURCE, `${name}.svg`), draw({ small: false }));
  writeFileSync(path.join(SOURCE, `${name}-small.svg`), draw({ small: true }));
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
    const target = path.join(set, `${size}.png`);
    render(draw({ small: size <= 32 }), size, target);
  }
  for (const size of [16, 32, 128, 256, 512]) {
    const at = (pixels, suffix) =>
      copyFileSync(
        path.join(set, `${pixels}.png`),
        path.join(set, `icon_${size}x${size}${suffix}.png`),
      );
    at(size, "");
    at(size * 2, "@2x");
  }
  const png = (size, target) =>
    copyFileSync(path.join(set, `${size}.png`), path.join(ICONS, target));
  if (name === "icon") {
    png(1024, "icon.png");
    png(32, "32x32.png");
    png(128, "128x128.png");
    png(256, "128x128@2x.png");
  }
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
    rmSync(path.join(set, `${size}.png`));
  }
  execFileSync("iconutil", [
    "-c",
    "icns",
    set,
    "-o",
    path.join(ICONS, `${name}.icns`),
  ]);
};

try {
  build("icon", appIcon);
  build("document", documentIcon);
} finally {
  rmSync(work, { recursive: true, force: true });
}
