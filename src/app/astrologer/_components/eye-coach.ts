"use client";

/**
 * Eye-contact coach (astrologer's browser only; no picture leaves the computer).
 *
 * MediaPipe Face Landmarker reads the camera about 5 times a second and gives
 * eye-movement scores (looking down / left / right, blinking). "Looking at the
 * camera" = eyes not turned down or sideways. The panel uses it to:
 *   • show a live eye-contact score (last minute),
 *   • nudge gently after several seconds of looking away (not more than once in 45 s),
 *   • send the totals for the after-live report.
 * Runs only while the tab is visible (a hidden tab means the astrologer is not
 * looking at the panel anyway, and it saves the computer's power).
 */
import { useEffect, useRef, useState } from "react";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const EVERY_MS = 200;
/** Eye scores above these mean "looking away" (laptop camera above the screen: reading the top strip stays under). */
const DOWN_MAX = 0.45;
const SIDE_MAX = 0.5;
const BLINK = 0.55;
const AWAY_NUDGE_SEC = 6;
const NUDGE_GAP_MS = 45_000;
const WINDOW_SEC = 60;
const SEND_EVERY_MS = 60_000;

type Landmarker = import("@mediapipe/tasks-vision").FaceLandmarker;

export interface CoachState {
  /** Eye contact in the last minute, 0 to 100; null until there is enough data. */
  pct: number | null;
  /** Face not found for a while (too dark, out of frame). */
  noFace: boolean;
  /** Show the "look at the camera" reminder. */
  nudge: boolean;
  /** The model could not load (old browser, offline): the coach stays quiet. */
  unavailable: boolean;
}

let shared: Promise<Landmarker> | null = null;
function landmarker(): Promise<Landmarker> {
  if (!shared) {
    shared = (async () => {
      const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const files = await FilesetResolver.forVisionTasks(WASM);
      const make = (delegate: "GPU" | "CPU") => FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFaceBlendshapes: true,
      });
      try { return await make("GPU"); } catch { return make("CPU"); }
    })();
    shared.catch(() => { shared = null; });
  }
  return shared;
}

/**
 * Watches `track` (the raw camera, before beauty or background effects) while
 * `enabled`. `report(seen, looking)` gets whole seconds about once a minute and
 * when it stops.
 */
export function useEyeCoach(track: MediaStreamTrack | null, enabled: boolean, report: (seen: number, looking: number) => void): CoachState {
  const [st, setSt] = useState<CoachState>({ pct: null, noFace: false, nudge: false, unavailable: false });
  const reportRef = useRef(report);
  useEffect(() => { reportRef.current = report; }, [report]);

  useEffect(() => {
    if (!track || !enabled || track.readyState !== "live") return;
    let alive = true;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    void video.play().catch(() => undefined);

    // Per-second buckets for the rolling score; totals not yet sent.
    const secs: { face: boolean; look: boolean }[] = [];
    let bucket = { frames: 0, face: 0, look: 0 };
    let bucketStart = performance.now();
    let unsentSeen = 0, unsentLook = 0;
    let awaySec = 0, noFaceSec = 0, lastNudge = 0;
    let lm: Landmarker | null = null;
    let lastTs = 0;

    const flush = () => {
      if (unsentSeen > 0) reportRef.current(unsentSeen, unsentLook);
      unsentSeen = 0; unsentLook = 0;
    };

    const closeSecond = () => {
      const face = bucket.face >= Math.max(1, bucket.frames / 2);
      const look = face && bucket.look >= bucket.face / 2;
      secs.push({ face, look });
      if (secs.length > WINDOW_SEC) secs.shift();
      if (face) { unsentSeen++; if (look) unsentLook++; }
      awaySec = face && !look ? awaySec + 1 : look ? 0 : awaySec;
      noFaceSec = face ? 0 : noFaceSec + 1;
      const seen = secs.filter((s) => s.face).length;
      const pct = seen >= 10 ? Math.round((secs.filter((s) => s.look).length / seen) * 100) : null;
      const now = Date.now();
      let nudge = false;
      if (awaySec >= AWAY_NUDGE_SEC && now - lastNudge > NUDGE_GAP_MS) { lastNudge = now; nudge = true; }
      setSt((prev) => ({ pct, noFace: noFaceSec >= 5, nudge: nudge || (prev.nudge && now - lastNudge < 4000 && awaySec > 0), unavailable: false }));
      bucket = { frames: 0, face: 0, look: 0 };
    };

    const tick = () => {
      if (!alive || !lm || document.hidden || video.readyState < 2) return;
      const ts = Math.max(performance.now(), lastTs + 1);
      lastTs = ts;
      let r;
      try { r = lm.detectForVideo(video, ts); } catch { return; }
      bucket.frames++;
      const cats = r.faceBlendshapes?.[0]?.categories;
      if (cats?.length) {
        const s = (n: string) => cats.find((c) => c.categoryName === n)?.score ?? 0;
        const blink = (s("eyeBlinkLeft") + s("eyeBlinkRight")) / 2;
        if (blink < BLINK) {
          bucket.face++;
          const down = (s("eyeLookDownLeft") + s("eyeLookDownRight")) / 2;
          const side = Math.max(s("eyeLookOutLeft") + s("eyeLookInRight"), s("eyeLookOutRight") + s("eyeLookInLeft")) / 2;
          if (down < DOWN_MAX && side < SIDE_MAX) bucket.look++;
        } else {
          // A blink is not looking away: count it as the frame before.
          bucket.face++; bucket.look++;
        }
      }
      if (performance.now() - bucketStart >= 1000) { bucketStart = performance.now(); closeSecond(); }
    };

    const timer = setInterval(tick, EVERY_MS);
    const sender = setInterval(flush, SEND_EVERY_MS);
    landmarker().then((m) => { if (alive) lm = m; }).catch(() => { if (alive) setSt((p) => ({ ...p, unavailable: true })); });

    return () => {
      alive = false;
      clearInterval(timer);
      clearInterval(sender);
      flush();
      video.pause();
      video.srcObject = null;
      setSt({ pct: null, noFace: false, nudge: false, unavailable: false });
    };
  }, [track, enabled]);

  return st;
}

const KEY = "astro.live.coach.v1";
export const loadCoachOn = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };
export const saveCoachOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* private mode */ } };
