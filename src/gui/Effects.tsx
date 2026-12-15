// Things that are drawn only while a rewrite is being shown.

import { Coord } from "../lib/Data";
import { INK } from "../lib/ZXStyles";
import pushpin from "../../website/assets/pushpin.svg";

// Keep the tip on the wire and turn the head inwards near the page edges.
export const Pushpin = ({ at, dropped, view }: { at: Coord; dropped: boolean; view: HTMLElement }) => {
  const x = at.x + 40 > view.scrollLeft + view.clientWidth ? -1 : 1;
  const y = at.y - 40 < view.scrollTop ? -1 : 1;
  return (
    <g transform={`translate(${at.x} ${at.y}) scale(${x} ${y})`} aria-hidden="true">
      <g class={dropped ? "zx-pin is-dropped" : "zx-pin"}>
        <circle r={4.5} fill={INK} stroke="white" stroke-width={1.3} />
        <image href={pushpin} x={-4} y={-36} width={40} height={40} />
      </g>
    </g>
  );
};

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (t: number) => {
  t = clamp(t);
  return t * t * t * (10 - 15 * t + 6 * t * t);
};

const CLOUD =
  "M -18 3 C -27 0 -25 -12 -16 -14 C -16 -24 -3 -26 2 -18 C 9 -26 21 -19 18 -10 " +
  "C 28 -5 26 8 17 10 C 20 21 5 25 0 17 C -7 26 -21 20 -18 10 C -25 11 -27 5 -18 3 Z";
const CURL = "M -10 3 C -14 -4 -4 -10 0 -4 C 5 -12 15 -6 11 1";

const Cloudlet = ({
  x,
  y,
  radius,
  rotation,
  opacity,
  curl,
}: {
  x: number;
  y: number;
  radius: number;
  rotation: number;
  opacity: number;
  curl: boolean;
}) => (
  <g
    transform={`translate(${x} ${y}) rotate(${rotation}) scale(${radius / 25})`}
    opacity={opacity}
    fill="#ffffff"
    stroke={INK}
    stroke-width={1.9}
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d={CLOUD} />
    {curl && <path d={CURL} fill="none" />}
  </g>
);

// The puff of cloud something vanishes in, as in the lesson animations: one
// tight cloud breaks into four puffs, then into scattered cloudlets.
export const Poof = ({ at, t, radius }: { at: Coord; t: number; radius: number }) => {
  if (t <= 0 || t >= 1) return null;
  const burst = 1 - Math.pow(1 - clamp(t / 0.48), 3);
  const breakup = smooth((t - 0.3) / 0.42);
  const visible = smooth(t / 0.035) * (1 - smooth((t - 0.67) / 0.33));
  const directions: [number, number][] = [[-0.75, -0.68], [0.67, -0.73], [-0.7, 0.64], [0.77, 0.66]];
  return (
    <g style={{ pointerEvents: "none" }}>
      {directions.map((d, i) => (
        <Cloudlet
          key={`p${i}`}
          x={at.x + d[0] * radius * (0.37 + 0.86 * burst)}
          y={at.y + d[1] * radius * (0.37 + 0.86 * burst)}
          radius={radius * ([0.73, 0.68, 0.77, 0.71][i] - 0.22 * burst)}
          rotation={[-18, 11, 24, -9][i]}
          opacity={visible * (1 - breakup)}
          curl={true}
        />
      ))}
      <Cloudlet x={at.x} y={at.y} radius={radius * 0.65} rotation={7} opacity={visible * (1 - smooth(t / 0.25))} curl={true} />
      {directions.map((d, i) =>
        [0, 1, 2].map(j => {
          const angle = Math.atan2(d[1], d[0]) + (j - 1) * 0.35;
          const spread = radius * (0.76 + 1.04 * burst + (j === 1 ? 0.12 : -0.1));
          return (
            <Cloudlet
              key={`s${i}${j}`}
              x={at.x + Math.cos(angle) * spread}
              y={at.y + Math.sin(angle) * spread}
              radius={radius * (j === 1 ? 0.26 : 0.15) * (1 - 0.65 * smooth((t - 0.55) / 0.45))}
              rotation={i * 29 + j * 43}
              opacity={visible * breakup * (j === 1 ? 1 : 1 - 0.45 * t)}
              curl={false}
            />
          );
        })
      )}
    </g>
  );
};
