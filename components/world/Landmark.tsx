import type { LandmarkArt } from "./landmarks";

// A landmark's pixel art as an SVG: one rect per run of same-coloured pixels, with crisp edges,
// and the zone's name on its sign in the page's pixel type.
export default function Landmark({ art, name, className }: { art: LandmarkArt; name: string; className?: string }) {
  const { sign } = art;
  return (
    <svg
      className={className}
      viewBox={`0 0 ${art.w} ${art.h}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {art.runs.map(([x, y, length, colour]) => (
        <rect key={`${x},${y}`} x={x} y={y} width={length} height={1} fill={colour} />
      ))}
      <text
        x={sign.x + sign.w / 2}
        y={sign.y + sign.h / 2}
        fill={sign.ink}
        fontSize={sign.size}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {name.toUpperCase()}
      </text>
    </svg>
  );
}
