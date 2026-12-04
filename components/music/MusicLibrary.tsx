"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import PixelButton from "@/components/PixelButton";
import { clock, type Release } from "@/lib/releases";
import Equalizer from "./Equalizer";
import type { LibraryScene, SceneState } from "./scene";
import TonearmAtRest from "./TonearmAtRest";
import { usePreview } from "./usePreview";
import styles from "./MusicLibrary.module.css";

// The Music library: LEM.'s records laid out as on the Figma, each one a 3D record you can pull
// out, with the turntable in the corner. Drag a record's disc onto the turntable (or press PLAY)
// and a 30-second preview plays while it spins; drag it off again (or press EJECT) to take it off.
// The turntable's arm moves too: it lies on the record while it plays, creeping in as the song
// goes, and you can lift it off (the song stops) or put the needle down anywhere on the record
// (it plays from there).
//
// The grid of cover buttons is the real page: it works with a keyboard and a screen reader, and
// it's what shows if the browser can't draw 3D. The 3D records (scene.ts) sit over the buttons.

type View = "flat" | "3d";

export default function MusicLibrary({ releases }: { releases: Release[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const deckArtRef = useRef<HTMLImageElement>(null);
  const slotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const sceneRef = useRef<LibraryScene | null>(null);
  const lastPulled = useRef<number | null>(null);

  const [pulled, setPulled] = useState<number | null>(null);
  const [deck, setDeck] = useState<number | null>(null);
  const [track, setTrack] = useState(0);
  const [view, setView] = useState<View>("flat");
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

  function eject() {
    player.stop();
    setDeck(null);
  }

  function putBack() {
    setPulled(null);
  }

  function step(direction: 1 | -1) {
    setPulled((now) => (now === null ? now : (now + direction + releases.length) % releases.length));
  }

  // ---------- the 3D layer ----------
  const onScenePull = useEffectEvent((index: number) => setPulled(index));
  const onScenePutBack = useEffectEvent(() => putBack());
  const onSceneDrop = useEffectEvent((index: number) => playOn(index));
  const onSceneDeckTap = useEffectEvent(() => toggleDeck());
  // The disc on the turntable picked up off it: the needle lifts. Put back down there, it plays on
  // from where it was; let go anywhere else, it's taken off.
  const onSceneLift = useEffectEvent(() => player.pause());
  const onSceneLand = useEffectEvent((onDeck: boolean) => {
    if (!onDeck) eject();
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
        const stage = stageRef.current;
        const spot = spotRef.current;
        const deckArt = deckArtRef.current;
        const slots = slotRefs.current.filter((slot): slot is HTMLButtonElement => !!slot);
        if (cancelled || !canvas || !stage || !spot || !deckArt || slots.length !== releases.length) return;
        scene = new LibraryScene(
          { canvas, stage, spot, deckArt, slots },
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
        // no WebGL (or the 3D code didn't load): the flat covers stay and everything else works
      });
    return () => {
      cancelled = true;
      scene?.dispose();
      sceneRef.current = null;
      setView("flat");
      // leaving mid-drag mustn't leave the card faded and untappable when you come back
      setCarry({ carrying: false, over: false, fromDeck: false });
      setArm({ held: false, at: null });
    };
  }, [releases]);

  useEffect(() => {
    sceneRef.current?.update({ pulled, deck, spinning, needle, length });
  }, [pulled, deck, spinning, needle, length]);

  // ---------- while a record is out ----------
  useEffect(() => {
    if (pulled === null) {
      // back to the cover it came from, for keyboard users
      if (lastPulled.current !== null) slotRefs.current[lastPulled.current]?.focus({ preventScroll: true });
      lastPulled.current = null;
      return;
    }
    lastPulled.current = pulled;
    titleRef.current?.focus({ preventScroll: true });
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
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

  function onSlotMove(index: number, event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType !== "mouse") return;
    const r = event.currentTarget.getBoundingClientRect();
    sceneRef.current?.hover(index, (event.clientX - r.left) / r.width - 0.5, (event.clientY - r.top) / r.height - 0.5);
  }

  // ---------- what the turntable says ----------
  // its disc lifted off it and carried away: letting go there takes it off
  const liftedAway = carry.carrying && carry.fromDeck && !carry.over;
  const deckState = carry.carrying
    ? carry.over
      ? "over"
      : liftedAway
        ? "playing"
        : "ready"
    : pulled !== null && deck !== pulled
      ? "ready"
      : deck !== null
        ? "playing"
        : "idle";
  // the arm in hand: what letting go of it does
  const armLabel = !arm.held
    ? null
    : deck === null
      ? "No record on"
      : arm.at === null
        ? "Let go to stop"
        : `Play from ${clock(arm.at * player.duration)}`;
  const deckLabel =
    armLabel ??
    (deckState === "over"
      ? "Let go to play"
      : liftedAway
        ? "Let go to stop"
        : deckState === "ready"
          ? "Drop it here"
        : deck !== null
          ? player.failed
            ? "Won't play"
            : player.loading
              ? "Loading"
              : player.playing
                ? "Now playing"
                : "Paused"
          : "Turntable");
  // with nothing out and nothing on it, the turntable does nothing when pressed (its arm still moves)
  const deckIdle = pulled === null && deck === null;
  const progress = thisOnDeck ? Math.min(1, player.time / Math.max(1, player.duration)) : 0;

  return (
    <div className={styles.library} data-view={view} data-pulled={pulled !== null} data-carrying={carry.carrying}>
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
              onClick={() => setPulled(index)}
              onPointerMove={(event) => onSlotMove(index, event)}
              onPointerLeave={() => sceneRef.current?.unhover(index)}
              // lift the record for keyboard focus only: a tap focuses too, and would leave it raised
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) sceneRef.current?.hover(index, 0, 0);
              }}
              onBlur={() => sceneRef.current?.unhover(index)}
            >
              <Image src={release.cover} alt="" width={279} height={279} unoptimized loading="eager" draggable={false} />
            </button>
          </li>
        ))}
      </ul>

      <div className={styles.deck} data-state={deckState} data-arm={arm.held ? "held" : undefined}>
        <p className={styles.deckTop}>
          <span className={styles.deckLabel}>{deckLabel}</span>
          <Equalizer className={styles.meter} analyser={player.analyser} playing={player.playing} />
        </p>
        {/* Not `disabled` when idle, but marked so: a disabled button gets no presses, and the scene
            needs them to swing the arm. */}
        <button
          type="button"
          className={styles.deckArt}
          onClick={() => {
            if (deckIdle) return;
            if (pulled !== null && deck !== pulled) playOn(pulled);
            else toggleDeck();
          }}
          aria-label={
            pulled !== null && deck !== pulled
              ? `Put ${releases[pulled].title} on the turntable`
              : deckTrack
                ? `${player.playing ? "Pause" : "Play"} ${deckTrack.title}`
                : "Turntable"
          }
          aria-disabled={deckIdle || undefined}
          tabIndex={deckIdle ? -1 : undefined}
        >
          <Image ref={deckArtRef} src="/ui/record-player.png" alt="" width={272} height={204} unoptimized draggable={false} />
          <TonearmAtRest className={styles.deckArm} />
        </button>
        {deckTrack && onDeck && (
          <p className={styles.deckBottom}>
            <span className={styles.nowPlaying}>
              {deckTrack.title} · {deckTrack.artists}
            </span>
            <button type="button" className={styles.eject} onClick={eject}>
              Eject
            </button>
          </p>
        )}
        <p className="visually-hidden" aria-live="polite">
          {deckTrack && player.playing ? `Now playing ${deckTrack.title} by ${deckTrack.artists}, a 30-second preview` : ""}
        </p>
      </div>

      <canvas ref={canvasRef} className={styles.scene} aria-hidden="true" />
      <div ref={stageRef} className={styles.stage} aria-hidden="true" />
      <div ref={spotRef} className={styles.spot} aria-hidden="true">
        {view === "flat" && record && <Image src={record.cover} alt="" width={460} height={460} unoptimized />}
      </div>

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

          {!thisOnDeck && !carry.carrying && (
            <p className={styles.hint}>
              Drag the record onto the turntable
            </p>
          )}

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
    </div>
  );
}
