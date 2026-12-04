"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import PixelButton from "@/components/PixelButton";
import { clock, type Release } from "@/lib/releases";
import Equalizer from "./Equalizer";
import type { LibraryScene, SceneState } from "./scene";
import { usePreview } from "./usePreview";
import styles from "./MusicLibrary.module.css";

// The Music library: LEM.'s records in the records corner of a small room, as on the 3D shelf
// (scene.ts). The singles stand in one crate and the EP in another, in front of a sideboard with a
// turntable on it. Flip through a crate, pull a record out, and put it on the turntable (drag it, or
// just its disc, or press PLAY): the camera goes over, the sleeve stands up beside the turntable,
// and a 30-second preview plays while the disc spins. Lift the disc off and the song stops. The
// arm moves too: it lies on the record while it plays, creeping in as the song goes, and you can
// lift it off (the song stops) or put the needle down anywhere on the record (it plays from there).
//
// As on the shelf, one record is out at a time: putting it back, or pulling out another, takes the
// one on the turntable off. Stepping along with < and > while one plays puts the next one straight
// on.
//
// The list of record buttons is the real page: it works with a keyboard and a screen reader (the
// record with the focus shows itself in its crate), and it's what shows, as flat covers, if the
// browser can't draw 3D.

type View = "loading" | "3d" | "flat";

export default function MusicLibrary({ releases }: { releases: Release[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tipRef = useRef<HTMLParagraphElement>(null);
  const tagRef = useRef<HTMLParagraphElement>(null);
  const slotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const sceneRef = useRef<LibraryScene | null>(null);
  const lastPulled = useRef<number | null>(null);

  const [pulled, setPulled] = useState<number | null>(null);
  const [deck, setDeck] = useState<number | null>(null);
  const [track, setTrack] = useState(0);
  const [view, setView] = useState<View>("loading");
  const [carry, setCarry] = useState({ carrying: false, over: false, fromDeck: false });
  // the turntable's arm in someone's hand, and where its needle would land in the song
  const [arm, setArm] = useState<{ held: boolean; at: number | null }>({ held: false, at: null });
  const player = usePreview();

  const record = pulled === null ? null : releases[pulled];
  const onDeck = deck === null ? null : releases[deck];
  const deckTrack = onDeck ? onDeck.tracks[track] : null;
  const spinning = player.playing;
  const thisOnDeck = pulled !== null && deck === pulled;
  // the needle's on the record while a song plays (or is starting), as far in as the song has got
  const needle = deck !== null && (player.playing || player.loading) && !player.failed ? Math.min(1, player.time / Math.max(1, player.duration)) : null;
  const length = player.duration;

  // Puts a record on the turntable and plays one of its songs (its chosen one by default).
  function playOn(index: number, which = releases[index].play) {
    const song = releases[index].tracks[which];
    setDeck(index);
    setTrack(which);
    if (song?.preview) player.play(song.preview);
  }

  // Takes the record off the turntable: the music stops.
  function takeOff() {
    player.stop();
    setDeck(null);
  }

  function pull(index: number) {
    if (deck !== null && deck !== index) takeOff();
    setPulled(index);
  }

  function putBack() {
    if (deck !== null) takeOff();
    setPulled(null);
  }

  function togglePlay() {
    if (pulled === null) return;
    if (!thisOnDeck || !player.src) playOn(pulled, thisOnDeck ? track : releases[pulled].play);
    else if (player.playing) player.pause();
    else player.play(player.src);
  }

  function toggleDeck() {
    if (deck === null || !player.src) return;
    if (player.playing) player.pause();
    else player.play(player.src);
  }

  // To the next record or the one before. With the music on, the next one goes straight on the
  // turntable, as on the shelf.
  function step(direction: 1 | -1) {
    if (pulled === null) return;
    const next = (pulled + direction + releases.length) % releases.length;
    if (thisOnDeck && (player.playing || player.loading) && !player.failed) {
      setPulled(next);
      playOn(next);
    } else pull(next);
  }

  // ---------- the 3D corner ----------
  const onScenePull = useEffectEvent((index: number) => pull(index));
  const onScenePutBack = useEffectEvent(() => putBack());
  const onSceneDrop = useEffectEvent((index: number) => playOn(index));
  const onSceneDeckTap = useEffectEvent(() => toggleDeck());
  // The disc on the turntable picked up off it: the needle lifts. Put back down there, it plays on
  // from where it was; let go anywhere else, it goes back in its sleeve.
  const onSceneLift = useEffectEvent(() => player.pause());
  const onSceneLand = useEffectEvent((back: boolean) => {
    if (!back) takeOff();
    else if (player.src) player.play(player.src);
  });
  const onSceneCarry = useEffectEvent((carrying: boolean, over: boolean, fromDeck: boolean) => setCarry({ carrying, over, fromDeck }));
  // The arm picked up: the needle comes off the record. Put down on it, the song plays from there
  // (nearer the label is later in it); let go anywhere else and it stays stopped.
  const onSceneArmLift = useEffectEvent(() => player.pause());
  const onSceneArmDrop = useEffectEvent((at: number | null) => {
    if (at === null || deck === null) return;
    const src = player.src ?? releases[deck].tracks[track]?.preview;
    if (src) player.play(src, at);
  });
  const onSceneArm = useEffectEvent((held: boolean, at: number | null) => setArm({ held, at }));
  const onSceneReady = useEffectEvent(() => setView("3d"));
  const onSceneLost = useEffectEvent(() => setView("flat"));
  const sceneState = useEffectEvent((): SceneState => ({ pulled, deck, spinning, needle, length }));

  useEffect(() => {
    let scene: LibraryScene | null = null;
    let cancelled = false;
    import("./scene")
      .then(({ LibraryScene }) => {
        const canvas = canvasRef.current;
        const tip = tipRef.current;
        const tag = tagRef.current;
        if (cancelled || !canvas || !tip || !tag) return;
        scene = new LibraryScene(
          { canvas, tip, tag },
          releases,
          {
            pull: onScenePull,
            putBack: onScenePutBack,
            drop: onSceneDrop,
            lift: onSceneLift,
            land: onSceneLand,
            deckTap: onSceneDeckTap,
            armLift: onSceneArmLift,
            armDrop: onSceneArmDrop,
            arm: onSceneArm,
            carry: onSceneCarry,
            ready: onSceneReady,
            lost: onSceneLost,
          },
          sceneState(),
        );
        sceneRef.current = scene;
      })
      .catch(() => {
        // no WebGL (or the 3D code didn't load): the flat covers show, and everything else works
        if (!cancelled) setView("flat");
      });
    return () => {
      cancelled = true;
      scene?.dispose();
      sceneRef.current = null;
      setView("loading");
      // leaving mid-drag mustn't leave the card faded and untappable when you come back
      setCarry({ carrying: false, over: false, fromDeck: false });
      setArm({ held: false, at: null });
    };
  }, [releases]);

  useEffect(() => {
    sceneRef.current?.update({ pulled, deck, spinning, needle, length });
  }, [pulled, deck, spinning, needle, length]);

  // The corner fills the window under the header, so the page doesn't scroll (only the flat
  // covers do, with no record out).
  const still = view !== "flat" || pulled !== null;
  useEffect(() => {
    if (!still) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, [still]);

  // ---------- while a record is out ----------
  useEffect(() => {
    if (pulled === null) {
      // back to the record's button it came from, for keyboard users
      if (lastPulled.current !== null) slotRefs.current[lastPulled.current]?.focus({ preventScroll: true });
      lastPulled.current = null;
      return;
    }
    lastPulled.current = pulled;
    titleRef.current?.focus({ preventScroll: true });
  }, [pulled]);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || pulled === null) return;
    if ((event.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      putBack();
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      step(event.key === "ArrowRight" ? 1 : -1);
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------- what the turntable says ----------
  // its disc lifted off it and carried away: letting go there takes it off
  const liftedAway = carry.carrying && carry.fromDeck && !carry.over;
  // the arm in hand: what letting go of it does
  const armLabel = !arm.held
    ? null
    : deck === null
      ? "No record on"
      : arm.at === null
        ? "Let go to stop"
        : `Play from ${clock(arm.at * player.duration)}`;
  const tagLabel =
    armLabel ??
    (carry.carrying
      ? carry.over
        ? "Let go to play"
        : liftedAway
          ? "Let go to stop"
          : "Drop it here"
      : deck !== null
        ? player.failed
          ? "Won't play"
          : player.loading
            ? "Loading"
            : player.playing
              ? "Now playing"
              : "Paused"
        : null);
  const tagState = arm.held ? "arm" : carry.carrying ? (carry.over ? "over" : liftedAway ? "lifted" : "ready") : player.playing ? "playing" : "still";
  const progress = thisOnDeck ? Math.min(1, player.time / Math.max(1, player.duration)) : 0;
  // what to do next, along the bottom
  const hint = view !== "3d" || carry.carrying || arm.held ? null : pulled === null ? "browse" : thisOnDeck ? "arm" : "drop";

  return (
    <div className={styles.library} data-view={view} data-pulled={pulled !== null} data-carrying={carry.carrying}>
      <canvas ref={canvasRef} className={styles.scene} aria-hidden="true" />
      {/* the name of the record under the pointer, written and moved by the scene */}
      <p ref={tipRef} className={styles.tip} aria-hidden="true" />
      {/* what the turntable says; the scene keeps it over the turntable */}
      <p ref={tagRef} className={styles.tag} data-state={tagState} hidden={tagLabel === null} aria-hidden="true">
        <span className={styles.tagLabel}>{tagLabel}</span>
        <Equalizer className={styles.meter} analyser={player.analyser} playing={player.playing} />
      </p>
      {view === "loading" && (
        <p className={styles.loading} aria-hidden="true">
          Loading
        </p>
      )}

      <ul className={styles.grid} aria-label="Releases">
        {releases.map((release, index) => (
          <li key={release.slug} className={styles.cell}>
            <button
              ref={(el) => {
                slotRefs.current[index] = el;
              }}
              type="button"
              className={styles.slot}
              aria-label={`${release.title}, ${release.kind === "EP" ? "EP" : release.kind.toLowerCase()} by ${release.artist}, ${release.year}`}
              aria-expanded={pulled === index}
              onClick={() => pull(index)}
              // the record shows itself in its crate for keyboard focus only (a tap focuses too)
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) sceneRef.current?.focus(index);
              }}
              onBlur={() => sceneRef.current?.focus(null)}
            >
              <Image src={release.cover} alt="" width={279} height={279} unoptimized loading="eager" draggable={false} />
            </button>
          </li>
        ))}
      </ul>

      {view === "flat" && record && (
        <div className={styles.spot} aria-hidden="true">
          <Image src={record.cover} alt="" width={460} height={460} unoptimized />
        </div>
      )}

      {record && pulled !== null && (
        <>
          <section className={styles.card} aria-labelledby="record-title" style={{ "--accent": record.accent } as CSSProperties}>
            {/* stays put at the top of the card while the tracklist scrolls under it */}
            <div className={styles.cardHead}>
              <p className={styles.kind}>
                {record.kind} · {record.year}
              </p>
              <h2 id="record-title" ref={titleRef} tabIndex={-1} className={styles.title}>
                {record.title}
              </h2>
              <p className={styles.artist}>{record.artist}</p>

              <div className={styles.controls}>
                <PixelButton size="sm" onClick={togglePlay} aria-pressed={thisOnDeck && player.playing}>
                  {thisOnDeck && player.playing ? "Pause" : "Play"}
                </PixelButton>
                <div className={styles.progress} aria-hidden="true">
                  <span style={{ "--done": progress } as CSSProperties} />
                </div>
                <span className={styles.time}>{thisOnDeck ? `${clock(player.time)} / ${clock(player.duration)}` : "0:30"}</span>
              </div>
              {thisOnDeck && player.failed && (
                <p className={styles.stuck}>This preview won&rsquo;t play here. The full song is on Spotify.</p>
              )}
            </div>

            <ol className={styles.tracks} aria-label="Tracks">
              {record.tracks.map((song, i) => (
                <li key={`${song.title}-${i}`}>
                  <button
                    type="button"
                    className={styles.track}
                    onClick={() => playOn(pulled, i)}
                    disabled={!song.preview}
                    aria-current={thisOnDeck && track === i ? "true" : undefined}
                    aria-label={`Play ${song.title}${song.explicit ? ", explicit" : ""}, ${clock(song.seconds)}`}
                  >
                    <span className={styles.n}>{thisOnDeck && track === i && player.playing ? "▶" : i + 1}</span>
                    <span className={styles.song}>
                      {song.title}
                      {song.artists !== record.artist && <small>{song.artists}</small>}
                    </span>
                    {song.explicit && <span className={styles.explicit}>E</span>}
                    <span className={styles.length}>{clock(song.seconds)}</span>
                  </button>
                </li>
              ))}
            </ol>

            <p className={styles.meta}>
              {record.label} · {record.genre}
            </p>
            <p className={styles.links}>
              {record.links.spotify && (
                <a href={record.links.spotify} target="_blank" rel="noopener noreferrer">
                  Spotify
                </a>
              )}
              <a href={(thisOnDeck && deckTrack?.apple) || record.links.apple} target="_blank" rel="noopener noreferrer">
                Apple Music
              </a>
            </p>
          </section>

          <nav className={styles.nav} aria-label="Records">
            <PixelButton size="sm" onClick={() => step(-1)} aria-label="Previous record">
              &lt;
            </PixelButton>
            <PixelButton size="sm" onClick={putBack}>
              Put it back
            </PixelButton>
            <PixelButton size="sm" onClick={() => step(1)} aria-label="Next record">
              &gt;
            </PixelButton>
          </nav>
        </>
      )}

      {hint && (
        <p className={styles.hint} aria-hidden="true">
          {hint === "browse" && (
            <>
              <span className={styles.forMouse}>Hover to flip through, click one to pull it out</span>
              <span className={styles.forTouch}>Tap a record to pull it out</span>
            </>
          )}
          {hint === "drop" && "Drag the record, or just its disc, onto the turntable"}
          {hint === "arm" && "Drag the arm to move through the song"}
        </p>
      )}

      <p className="visually-hidden" aria-live="polite">
        {deckTrack && player.playing ? `Now playing ${deckTrack.title} by ${deckTrack.artists}, a 30-second preview` : ""}
      </p>
    </div>
  );
}
