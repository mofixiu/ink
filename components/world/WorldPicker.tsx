"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import PixelButton from "@/components/PixelButton";
import type { Zone } from "@/lib/zones";
import { createGlobe, facing, place, SPHERE_SHARE } from "./globe";
import Landmark from "./Landmark";
import { LANDMARKS } from "./landmarks";
import styles from "./WorldPicker.module.css";

// The World hub: "Spin the world, pick a zone". Drag the globe sideways (mouse, pen or finger) and
// it turns under the pointer; let go and it carries on with the fling, then settles with the
// nearest zone in front. That zone's landmark locks on and its banner comes up, with WARP TO ZONE
// to go there. Tapping a landmark turns the globe to it; tapping the one in front warps.
//
// The globe's turn lives in a ref and is drawn straight to the canvas and the landmarks' styles
// every frame; React only hears when the globe settles on a zone or starts moving again.

/** how long the warp runs before the zone loads (the blackout in the CSS is the same length) */
const WARP_MS = 560;
/** the first visit spins the globe in from this far round, in radians */
const INTRO_TURN = Math.PI * 0.85;
/** how far a fling carries on after letting go, in seconds at the speed it was let go */
const FLING_CARRY = 0.28;
const MAX_SPEED = 14;
/** how quickly the globe settles on a zone (a critically damped spring's rate, per second) */
const SETTLE = { drag: 9, pick: 6.5, intro: 4.5 };
/** how far the pointer moves before a press becomes a drag (so a tap still taps), in px */
const DRAG_FROM = { mouse: 4, touch: 8 };
/** how far landmarks lean out past the globe's edge, at most, in sphere radii */
const LEAN = 0.4;
/** how long after a drag a click is taken to be the end of the drag, not a tap, in ms */
const DRAG_CLICK_MS = 400;

type Mode = "idle" | "held" | "drag" | "settle";

type Spin = {
  /** radians; a zone is in front when turn = facing(zone.lon) */
  turn: number;
  /** radians per second */
  speed: number;
  /** the zone it's settling on, or settled on */
  zone: number;
  target: number;
  rate: number;
  mode: Mode;
};

type Engine = { spinTo(index: number): void };

export default function WorldPicker({ zones }: { zones: Zone[] }) {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const orbitRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const markRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pinRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const engineRef = useRef<Engine | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // Kept across visits (the page stays mounted, hidden, while you're in a zone), so coming back
  // finds the globe where you left it. The first visit spins in to the first zone.
  const spin = useRef<Spin>({
    turn: facing(zones[0].lon) + INTRO_TURN,
    speed: 0,
    zone: 0,
    target: facing(zones[0].lon),
    rate: SETTLE.intro,
    mode: "settle",
  });

  /** the zone in front: the one the globe last settled on */
  const [zone, setZone] = useState(0);
  /** the globe is at rest with `zone` in front (false while it's dragged or turning) */
  const [settled, setSettled] = useState(false);
  const current = zones[zone];

  useEffect(() => {
    const root = rootRef.current;
    const orbit = orbitRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!root || !orbit || !stage || !canvas) return;
    const draw = createGlobe(canvas);
    if (!draw) return;
    const s = spin.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let last = 0;
    let size = 0;
    let lean = LEAN;
    let draggedAt = -Infinity;

    // the one pointer being followed; a second finger is ignored until it lets go
    let down: {
      id: number;
      startX: number;
      /** the turn when it was pressed (a press holds the globe still) */
      fromTurn: number;
      touch: boolean;
      dragging: boolean;
      /** recent positions, for the speed it's let go at */
      trail: { t: number; turn: number }[];
    } | null = null;

    function measure() {
      size = stage!.clientWidth;
      const radius = Math.max(1, size * SPHERE_SHARE);
      const widest = Math.max(0, ...markRefs.current.map((mark) => mark?.offsetWidth ?? 0));
      // lean out only as far as the window has room for
      const room = orbit!.clientWidth / 2 - widest / 2 - 8;
      lean = Math.max(0, Math.min(LEAN, room / radius - 1));
    }

    function render() {
      draw!(s.turn);
      const radius = size * SPHERE_SHARE;
      zones.forEach((z, i) => {
        const mark = markRefs.current[i];
        const pin = pinRefs.current[i];
        if (!mark || !pin) return;
        const p = place(z.lon, z.lat, s.turn);
        const x = p.x * radius;
        const y = -p.y * radius;
        // full on the near side, a ghost on the horizon (as on the Figma), gone round the back
        const shown = p.z >= 0.15 ? 1 : p.z >= 0 ? 0.3 + (0.7 * p.z) / 0.15 : Math.max(0, 0.3 + p.z);
        const layer = p.z > 0.05 ? String(3 + Math.round(p.z * 10)) : "1";
        mark.style.transform = `translate(${Math.round(x * (1 + lean))}px, ${Math.round(y)}px)`;
        mark.style.opacity = String(shown);
        mark.style.zIndex = layer;
        mark.style.visibility = shown < 0.05 ? "hidden" : "";
        mark.tabIndex = shown > 0.2 ? 0 : -1;
        // the pin marks the spot the landmark stands on, once it has leaned off it
        pin.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        pin.style.opacity = p.z > 0.1 && p.z < 0.97 ? String(shown) : "0";
        pin.style.zIndex = layer;
      });
    }

    function nearest(turn: number) {
      let best = 0;
      let gap = Infinity;
      zones.forEach((z, i) => {
        const d = Math.abs(facing(z.lon, turn) - turn);
        if (d < gap) {
          gap = d;
          best = i;
        }
      });
      return best;
    }

    function arrive() {
      s.mode = "idle";
      s.speed = 0;
      // keep the number small: the same place, the nearest whole turn to zero
      s.turn = s.target = facing(zones[s.zone].lon);
      // the warp zooms in on the landmark in front
      const lift = Math.sin((zones[s.zone].lat * Math.PI) / 180) * SPHERE_SHARE;
      stage!.style.setProperty("--focus-y", `${(0.5 - lift) * 100}%`);
      setZone(s.zone);
      setSettled(true);
    }

    function frame(now: number) {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (s.mode === "settle") {
        // a critically damped spring onto the target, in small steps so a big dt stays steady
        const w = s.rate;
        for (let left = dt; left > 0; left -= 1 / 240) {
          const h = Math.min(left, 1 / 240);
          s.speed += (-w * w * (s.turn - s.target) - 2 * w * s.speed) * h;
          s.turn += s.speed * h;
        }
        // close enough once it's well under one of the globe's pixels (about 0.05 radians)
        if (Math.abs(s.turn - s.target) < 0.003 && Math.abs(s.speed) < 0.03) arrive();
      }
      render();
      if (s.mode === "settle") raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }

    function settleOn(index: number, rate: number) {
      s.zone = index;
      s.target = facing(zones[index].lon, s.turn);
      s.rate = rate;
      setSettled(false);
      if (reduced.matches) {
        arrive();
        render();
        return;
      }
      s.mode = "settle";
      wake();
    }

    // ---------- dragging ----------
    function onDown(event: PointerEvent) {
      if (down || root!.dataset.warping) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      // a press catches a turning globe
      if (s.mode === "settle") {
        s.mode = "held";
        s.speed = 0;
      }
      down = {
        id: event.pointerId,
        startX: event.clientX,
        fromTurn: s.turn,
        touch: event.pointerType !== "mouse",
        dragging: false,
        trail: [],
      };
    }

    function onMove(event: PointerEvent) {
      if (!down || event.pointerId !== down.id) return;
      if (!down.dragging) {
        if (Math.abs(event.clientX - down.startX) < (down.touch ? DRAG_FROM.touch : DRAG_FROM.mouse)) return;
        // it's a drag, not a tap: follow this pointer wherever it goes until it lets go
        down.dragging = true;
        s.mode = "drag";
        s.speed = 0;
        try {
          orbit!.setPointerCapture(event.pointerId);
        } catch {
          // the pointer has already gone; its up or cancel still ends the drag
        }
        root!.dataset.dragging = "true";
        setSettled(false);
      }
      // the surface under the pointer moves with it, all the way from where it was pressed
      s.turn = down.fromTurn + (event.clientX - down.startX) / Math.max(1, size * SPHERE_SHARE);
      const t = event.timeStamp;
      down.trail.push({ t, turn: s.turn });
      while (down.trail.length > 2 && t - down.trail[0].t > 100) down.trail.shift();
      wake();
    }

    function letGo(event: PointerEvent, cancelled: boolean) {
      if (!down || event.pointerId !== down.id) return;
      const was = down;
      down = null;
      delete root!.dataset.dragging;
      if (orbit!.hasPointerCapture(event.pointerId)) orbit!.releasePointerCapture(event.pointerId);
      if (was.dragging) {
        draggedAt = performance.now();
        // the speed over the last moment before letting go (none if it was held still)
        const end = was.trail[was.trail.length - 1];
        const start = was.trail[0];
        let speed = 0;
        if (!cancelled && end && start && end.t - start.t > 8 && event.timeStamp - end.t < 80) {
          speed = ((end.turn - start.turn) / (end.t - start.t)) * 1000;
        }
        s.speed = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, speed));
        // it settles on the zone the fling would have carried it to
        settleOn(nearest(s.turn + s.speed * FLING_CARRY), SETTLE.drag);
      } else if (s.mode === "held") {
        settleOn(nearest(s.turn), SETTLE.drag);
      }
    }

    const onUp = (event: PointerEvent) => letGo(event, false);
    const onCancel = (event: PointerEvent) => letGo(event, true);
    // Only the orbit losing the pointer ends the drag. A finger is held by whatever it pressed
    // first (the canvas, a landmark), and that letting go as the orbit takes over bubbles up here.
    const onLost = (event: PointerEvent) => {
      if (event.target === orbit) letGo(event, true);
    };

    // the click a browser sends after a drag ends on a landmark isn't a tap on it
    function onClickCapture(event: globalThis.MouseEvent) {
      if (performance.now() - draggedAt > DRAG_CLICK_MS) return;
      draggedAt = -Infinity;
      event.preventDefault();
      event.stopPropagation();
    }

    orbit.addEventListener("pointerdown", onDown);
    orbit.addEventListener("pointermove", onMove);
    orbit.addEventListener("pointerup", onUp);
    orbit.addEventListener("pointercancel", onCancel);
    orbit.addEventListener("lostpointercapture", onLost);
    orbit.addEventListener("click", onClickCapture, true);

    const resized = new ResizeObserver(() => {
      measure();
      render();
    });
    resized.observe(stage);
    resized.observe(orbit);

    engineRef.current = { spinTo: (index) => settleOn(index, SETTLE.pick) };

    // Start: the first visit spins in; a visit left mid-drag or mid-turn settles where it was.
    measure();
    if (s.mode === "drag" || s.mode === "held") {
      s.speed = 0;
      settleOn(nearest(s.turn), SETTLE.drag);
    } else if (s.mode === "settle") {
      if (reduced.matches) arrive();
      else wake();
    }
    render();
    stage.dataset.ready = "true";

    return () => {
      cancelAnimationFrame(raf);
      resized.disconnect();
      orbit.removeEventListener("pointerdown", onDown);
      orbit.removeEventListener("pointermove", onMove);
      orbit.removeEventListener("pointerup", onUp);
      orbit.removeEventListener("pointercancel", onCancel);
      orbit.removeEventListener("lostpointercapture", onLost);
      orbit.removeEventListener("click", onClickCapture, true);
      engineRef.current = null;
      // hidden mid-drag: let go of it, and settle when the page shows again
      if (down) {
        if (orbit.hasPointerCapture(down.id)) orbit.releasePointerCapture(down.id);
        down = null;
        s.mode = "held";
      }
      delete root.dataset.dragging;
      // the page stays mounted (hidden) after warping, so coming back starts without the warp
      window.clearTimeout(timer.current);
      delete root.dataset.warping;
    };
  }, [zones]);

  function warp(index: number) {
    const root = rootRef.current;
    const href = zones[index].href;
    if (!root || root.dataset.warping) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      router.push(href);
      return;
    }
    root.dataset.warping = "true";
    timer.current = window.setTimeout(() => router.push(href), WARP_MS);
  }

  function onWarpClick(event: MouseEvent<HTMLAnchorElement>) {
    // Cmd/Ctrl-click still opens the zone in a new tab.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    warp(zone);
  }

  function onLandmark(index: number) {
    if (settled && index === zone) warp(index);
    else engineRef.current?.spinTo(index);
  }

  return (
    <div ref={rootRef} className={styles.world}>
      <h1 className={styles.heading}>Spin the world. Pick a zone.</h1>

      <div ref={orbitRef} className={styles.orbit}>
        <div ref={stageRef} className={styles.stage}>
          <canvas
            ref={canvasRef}
            className={styles.globe}
            role="img"
            aria-label="The globe. Drag it sideways to spin it, or pick a zone."
          />
          {zones.map((z, i) => (
            <span
              key={z.id}
              ref={(el) => {
                pinRefs.current[i] = el;
              }}
              className={styles.pin}
              aria-hidden="true"
            />
          ))}
          {zones.map((z, i) => {
            const art = LANDMARKS[z.id];
            const selected = settled && zone === i;
            return (
              <button
                key={z.id}
                ref={(el) => {
                  markRefs.current[i] = el;
                }}
                type="button"
                className={styles.mark}
                data-selected={selected}
                style={{ "--w": art.w, "--h": art.h } as CSSProperties}
                aria-label={selected ? `Warp to ${z.name}` : `Spin to ${z.name}`}
                onClick={() => onLandmark(i)}
              >
                <Landmark art={art} name={z.name} className={styles.art} />
                <span className={styles.label}>{z.name}</span>
                <span className={styles.brackets} />
              </button>
            );
          })}
        </div>
      </div>

      <section className={styles.banner} data-open={settled} inert={!settled} aria-labelledby="zone-name">
        <div className={styles.about}>
          <h2 id="zone-name" className={styles.name}>
            {current.name}
          </h2>
          <p className={styles.blurb}>{current.blurb}</p>
        </div>
        <PixelButton href={current.href} size="sm" className={styles.warp} onClick={onWarpClick}>
          Warp to zone &gt;
        </PixelButton>
      </section>

      <p className="visually-hidden" aria-live="polite">
        {settled ? `${current.name}: ${current.blurb}` : ""}
      </p>
    </div>
  );
}
