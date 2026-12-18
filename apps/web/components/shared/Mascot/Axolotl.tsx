import { useId } from "react";

const SKY = "#53CDFF";
const BODY = "#F6ECD6";
const CREASE = "#E2D3B4";
const INK = "#2A2B2E";
const NAVY = "#1B3A8C";

/** Petal-shaped gill pointing along +x from its root at the origin. */
const gill = (length: number, width: number) => {
  const r = width / 2;
  const base = width * 0.38;
  return `M0,${-base} Q${length * 0.5},${-r * 1.05} ${length - r},${-r} A${r},${r} 0 0 1 ${length - r},${r} Q${length * 0.5},${r * 1.05} 0,${base} Z`;
};

type GillRoot = { x: number; dy: number; angle: number; length: number; width: number };

/** Three gills per side, mirrored around x = 200; roots sit behind the head. */
function Gills({ cy, roots }: { cy: number; roots: GillRoot[] }) {
  return (
    <g fill={SKY}>
      <g className="axo-gills-left">
        {roots.map((g) => (
          <path
            key={g.dy}
            transform={`translate(${200 - g.x} ${cy + g.dy}) rotate(${180 - g.angle})`}
            d={gill(g.length, g.width)}
          />
        ))}
      </g>
      <g className="axo-gills-right">
        {roots.map((g) => (
          <path
            key={g.dy}
            transform={`translate(${200 + g.x} ${cy + g.dy}) rotate(${g.angle})`}
            d={gill(g.length, g.width)}
          />
        ))}
      </g>
    </g>
  );
}

function Mouth({ x, y, half }: { x: number; y: number; half: number }) {
  const q = half / 2;
  return (
    <path
      d={`M${x - half},${y} Q${x - q},${y + 8} ${x},${y + 1} Q${x + q},${y + 8} ${x + half},${y}`}
      stroke={INK}
      strokeWidth={3.6}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

const WAVE_GILLS: GillRoot[] = [
  { x: 60, dy: -24, angle: -40, length: 50, width: 28 },
  { x: 71, dy: -2, angle: -10, length: 52, width: 26 },
  { x: 67, dy: 19, angle: 22, length: 46, width: 25 },
];

const PEEK_GILLS: GillRoot[] = [
  { x: 52, dy: -32, angle: -42, length: 64, width: 32 },
  { x: 62, dy: -4, angle: -10, length: 66, width: 30 },
  { x: 56, dy: 22, angle: 16, length: 54, width: 28 },
];

/** Chubby, waving figure, without background. Its body runs past y = 330, so whatever frames it crops it. */
function WaveFigure() {
  return (
    <>
      <Gills cy={159} roots={WAVE_GILLS} />
      <path fill={BODY} d="M114,334 C106,290 124,240 160,212 L240,212 C276,240 294,290 286,334 Z" />
      <g className="axo-arm-wave">
        <path fill={BODY} d="M150,276 C122,264 100,242 98,214 C97,195 112,185 126,191 C146,201 168,212 186,228 Z" />
        <path d="M134,236 C127,227 121,218 117,208" stroke={CREASE} strokeWidth={3} fill="none" strokeLinecap="round" />
      </g>
      <path fill={BODY} d="M250,224 C278,238 298,264 302,286 C305,303 288,308 278,297 C268,285 262,266 252,250 Z" />
      <path d="M272,254 C277,268 280,280 281,292" stroke={CREASE} strokeWidth={3} fill="none" strokeLinecap="round" />
      <ellipse cx={200} cy={159} rx={81} ry={63} fill={BODY} />
      <g className="axo-eyes" fill={INK}>
        <circle cx={165} cy={166} r={9} />
        <circle cx={235} cy={166} r={9} />
      </g>
      <Mouth x={200} y={184} half={19} />
    </>
  );
}

/** Waving on its navy tile; the body is cropped by the tile's bottom edge. */
function Wave({ clipId }: { clipId: string }) {
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect x={60} y={40} width={280} height={280} rx={78.4} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x={60} y={40} width={280} height={280} fill={NAVY} />
        <WaveFigure />
      </g>
    </>
  );
}

/** No tile: the head peeks over whatever sits below the drawing, paws resting on that edge (y = 262). */
function Peek() {
  return (
    <g transform="translate(200 262) scale(1.3) translate(-200 -262)">
      <Gills cy={196} roots={PEEK_GILLS} />
      <path fill={BODY} d="M131,262 C125,240 125,215 128,200 A72,70 0 0 1 272,200 C275,215 275,240 269,262 Z" />
      <g className="axo-eyes">
        <circle cx={169} cy={192} r={9.5} fill={INK} />
        <circle cx={231} cy={192} r={9.5} fill={INK} />
        <circle cx={171.5} cy={189.5} r={2.4} fill={BODY} />
        <circle cx={233.5} cy={189.5} r={2.4} fill={BODY} />
      </g>
      <Mouth x={200} y={210} half={19} />
      <ellipse cx={138} cy={257} rx={24} ry={17} fill={BODY} />
      <ellipse cx={262} cy={257} rx={24} ry={17} fill={BODY} />
      <g stroke={CREASE} strokeWidth={3} fill="none" strokeLinecap="round">
        <path d="M154,246 C158,250 160,256 160,262" />
        <path d="M246,246 C242,250 240,256 240,262" />
      </g>
    </g>
  );
}

type Pose = "wave" | "rise" | "peek";

const VIEW_BOX: Record<Pose, string> = {
  wave: "60 40 280 280",
  // Ends at y = 300, so the body is cut flat by the bottom of the drawing: place it right on top of a card.
  rise: "60 70 280 230",
  peek: "60 -18 280 300",
};

type AxolotlProps = {
  pose: Pose;
  /** Accessible name. Leave empty when the mascot is decorative. */
  label?: string;
  className?: string;
};

/**
 * Buzzy, the axolotl (DESING.md §8), in three poses:
 * - `wave`: waving on its navy tile.
 * - `rise`: waving, no tile, waist-up; its flat bottom edge sits on a card's top edge (landing).
 * - `peek`: head and paws only, no tile; the bottom ~7% of the drawing (the paws) hangs over a card's edge (login).
 * Gills sway, eyes blink and the arm waves only under `prefers-reduced-motion: no-preference`.
 */
export function Axolotl({ pose, label, className }: AxolotlProps) {
  const clipId = useId();
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={VIEW_BOX[pose]}
      className={`axo axo-${pose} ${pose === "peek" ? "overflow-visible" : "overflow-hidden"} ${className ?? ""}`}
      {...a11y}
    >
      {pose === "wave" && <Wave clipId={clipId} />}
      {pose === "rise" && <WaveFigure />}
      {pose === "peek" && <Peek />}
    </svg>
  );
}
