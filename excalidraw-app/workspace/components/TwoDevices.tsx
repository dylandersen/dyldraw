import clsx from "clsx";
import { RoughGenerator } from "roughjs/bin/generator";
import { useEffect, useState } from "react";

import type { Drawable, Options } from "roughjs/bin/core";

/**
 * The one thing to know about this app, as a picture: what's drawn on the
 * phone is on the laptop as well. It's drawn by what draws the shapes on the
 * canvas, and the label is what the cursor of an iPhone really says.
 */

const rough = new RoughGenerator();

type Shape = { d: string; stroke: string; strokeWidth: number; fill: string };

const createSketch = () => {
  // the same seeds each time, so that it's the same picture each time
  let seed = 7;
  const options = (own: Options): Options => ({
    seed: seed++,
    roughness: 0.9,
    strokeWidth: 2,
    stroke: "var(--ink)",
    fillStyle: "solid",
    preserveVertices: true,
    ...own,
  });
  const toShapes = (drawable: Drawable): Shape[] =>
    rough.toPaths(drawable).map(({ d, stroke, strokeWidth, fill }) => ({
      d,
      stroke,
      strokeWidth,
      fill: fill || "none",
    }));
  return {
    path: (d: string, own: Options = {}) =>
      toShapes(rough.path(d, options(own))),
    circle: (x: number, y: number, radius: number, own: Options = {}) =>
      toShapes(rough.circle(x, y, radius * 2, options(own))),
    curve: (points: [number, number][], own: Options = {}) =>
      toShapes(rough.curve(points, options(own))),
  };
};

export const drawDeviceSketch = () => {
  const { path, circle, curve } = createSketch();
  const blue = { fill: "var(--blue)" };
  const violet = { fill: "var(--violet)" };
  const device = { strokeWidth: 2.2, roughness: 0.8, fill: "var(--screen)" };
  const pen = { stroke: "var(--color-accent)", strokeWidth: 6, roughness: 0.7 };

  return {
    monster: [
      // horns
      path("M44 40 C30 34 24 20 30 6 C40 12 54 20 62 33 Z", violet),
      path("M106 40 C120 34 126 20 120 6 C110 12 96 20 88 33 Z", violet),
      // feet
      path("M46 128 C40 146 44 150 60 148 L64 130 Z", blue),
      path("M104 128 C110 146 106 150 90 148 L86 130 Z", blue),
      // body
      path(
        "M22 118 C18 60 40 28 75 28 C110 28 132 60 128 118 C126 134 104 140 75 140 C46 140 24 134 22 118 Z",
        blue,
      ),
      // stripes
      path("M24 92 C34 94 42 98 46 106 C38 108 30 106 22 104 Z", {
        ...violet,
        strokeWidth: 1.2,
      }),
      path("M126 92 C116 94 108 98 104 106 C112 108 120 106 128 104 Z", {
        ...violet,
        strokeWidth: 1.2,
      }),
      // eyes
      circle(55, 66, 3.6, { fill: "var(--ink)", roughness: 0.4 }),
      circle(95, 66, 3.6, { fill: "var(--ink)", roughness: 0.4 }),
      // mouth
      curve([
        [54, 100],
        [64, 108],
        [76, 110],
        [88, 108],
        [97, 99],
      ]),
      path("M64 107 L67 115 L71 109 Z", { fill: "#fff", strokeWidth: 1.2 }),
      path("M81 109 L85 115 L88 107 Z", { fill: "#fff", strokeWidth: 1.2 }),
    ].flat(),
    glasses: [
      curve(
        [
          [22, 57],
          [28, 58],
          [37, 62],
        ],
        pen,
      ),
      circle(54, 66, 17, pen),
      curve(
        [
          [71, 63],
          [75, 60],
          [79, 63],
        ],
        pen,
      ),
      circle(96, 66, 17, pen),
      curve(
        [
          [113, 62],
          [122, 58],
          [128, 57],
        ],
        pen,
      ),
    ].flat(),
    laptop: [
      path("M24 4 H248 Q256 4 256 12 V148 H16 V12 Q16 4 24 4 Z", device),
      path("M1 148 H271 L265 160 Q263 163 258 163 H14 Q9 163 7 160 Z", {
        ...device,
        fill: "var(--shell)",
      }),
    ].flat(),
    phone: [
      path(
        "M290 3 H350 Q360 3 360 13 V153 Q360 163 350 163 H290 Q280 163 280 153 V13 Q280 3 290 3 Z",
        device,
      ),
      path("M312 11 H328", { strokeWidth: 2, roughness: 0.3 }),
    ].flat(),
    finger: [
      path("M-9 62 V9 C-9 -4 9 -4 9 9 V62", { fill: "var(--screen)" }),
      path("M-4 8 C-4 2 4 2 4 8", { strokeWidth: 1.4, roughness: 0.4 }),
    ].flat(),
  };
};

const Shapes = ({ of: shapes }: { of: Shape[] }) =>
  shapes.map((shape, index) => (
    <path key={index} {...shape} strokeLinecap="round" strokeLinejoin="round" />
  ));

/** it explains something, and that's only needed once */
let hasPlayed = false;

const TwoDevices = () => {
  const [sketch] = useState(drawDeviceSketch);
  const [isPlaying] = useState(!hasPlayed);

  useEffect(() => {
    hasPlayed = true;
  }, []);

  return (
    <svg
      className={clsx("two-devices", { "two-devices--playing": isPlaying })}
      viewBox="0 0 392 168"
      role="img"
      aria-label="Someone draws glasses on a monster on their phone, and the same glasses show up on their laptop, next to a cursor that says Safari on iPhone."
    >
      <Shapes of={sketch.laptop} />
      <g transform="translate(12 17) scale(.82)">
        <Shapes of={sketch.monster} />
        <g className="two-devices__stroke two-devices__stroke--there">
          <Shapes of={sketch.glasses} />
        </g>
      </g>
      <g transform="translate(120 66)">
        <g className="two-devices__cursor">
          <path className="two-devices__arrow" d="M0 0V14L4 9L11 8Z" />
          <rect x="8" y="15" width="100" height="20" rx="6" />
          <text x="15" y="29">
            Safari on iPhone
          </text>
        </g>
      </g>

      <Shapes of={sketch.phone} />
      <g transform="translate(275 39) scale(.6)">
        <Shapes of={sketch.monster} />
        <g className="two-devices__stroke">
          <Shapes of={sketch.glasses} />
        </g>
      </g>
      <g transform="translate(353 74)">
        <g className="two-devices__finger">
          <g transform="rotate(-32)">
            <Shapes of={sketch.finger} />
          </g>
        </g>
      </g>
    </svg>
  );
};

export default TwoDevices;
