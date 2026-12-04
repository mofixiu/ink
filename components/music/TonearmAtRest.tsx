import { GRID, REST, armCells } from "./tonearm";

// The turntable's arm at rest, drawn into the page over record-player.png in the picture's own
// pixels, so it's there from the first paint and stays if the 3D can't run. Once the 3D scene is
// up it draws the arm itself (it can move there), and this one is hidden.

// one square per cell; where the headshell covers the end of the arm, the headshell's
const CELLS = [...new Map(armCells(REST).map((cell) => [`${cell.x},${cell.y}`, cell])).values()];

export default function TonearmAtRest({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${GRID.cols} ${GRID.rows}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {CELLS.map(({ x, y, rgba: [r, g, b] }) => (
        <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={`rgb(${r},${g},${b})`} />
      ))}
    </svg>
  );
}
