"use client";

/**
 * Camera looks for the astrologer's live (browser only, nothing is sent to us).
 *
 *  Beauty: an Instagram-style touch-up done on every camera frame before it is
 *  published, so viewers see exactly what the preview shows:
 *    • soft skin: a blurred copy of the frame laid over the sharp one (soft focus)
 *    • light, contrast, colour and warmth
 *  It runs on the frames themselves (insertable streams, Chrome and Edge), so it
 *  keeps going when the tab is in the background. Elsewhere the camera is sent as is.
 *
 *  Background: blur or a picture behind the person (LiveKit track processors,
 *  person detection on the device).
 */

export interface BeautyParams {
  /** 0 to 1: soft skin. */
  smooth: number;
  /** 1 = as is. */
  brightness: number;
  contrast: number;
  saturate: number;
  /** 0 to 1: warm (golden) tone. */
  warmth: number;
}

export const BEAUTY_PRESETS: { id: string; label: string; p: BeautyParams }[] = [
  { id: "off", label: "Off", p: { smooth: 0, brightness: 1, contrast: 1, saturate: 1, warmth: 0 } },
  { id: "natural", label: "Natural", p: { smooth: 0.35, brightness: 1.04, contrast: 1.03, saturate: 1.05, warmth: 0.04 } },
  { id: "glow", label: "Glow", p: { smooth: 0.6, brightness: 1.1, contrast: 1.02, saturate: 1.08, warmth: 0.06 } },
  { id: "warm", label: "Warm", p: { smooth: 0.45, brightness: 1.06, contrast: 1.04, saturate: 1.12, warmth: 0.16 } },
  { id: "bright", label: "Bright", p: { smooth: 0.4, brightness: 1.16, contrast: 1.06, saturate: 1.06, warmth: 0.03 } },
];

export function supportsBeauty(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return typeof w.MediaStreamTrackProcessor === "function" && typeof w.MediaStreamTrackGenerator === "function" && typeof w.OffscreenCanvas === "function";
}

type TrackProcessorCtor = new (o: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> };
type TrackGeneratorCtor = new (o: { kind: "video" }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> };

export interface BeautyTrack {
  /** The touched-up camera track to publish. */
  track: MediaStreamTrack;
  set: (p: BeautyParams) => void;
  stop: () => void;
}

/**
 * Wraps a camera track. Params can change at any time without re-publishing.
 * A frame that fails to process goes out untouched, so the video never stops.
 */
export function beautyTrack(source: MediaStreamTrack, initial: BeautyParams): BeautyTrack {
  const w = window as unknown as { MediaStreamTrackProcessor: TrackProcessorCtor; MediaStreamTrackGenerator: TrackGeneratorCtor };
  const processor = new w.MediaStreamTrackProcessor({ track: source });
  const generator = new w.MediaStreamTrackGenerator({ kind: "video" });
  let p = initial;
  let canvas: OffscreenCanvas | null = null;
  let ctx: OffscreenCanvasRenderingContext2D | null = null;

  const filterOf = (q: BeautyParams) =>
    `brightness(${q.brightness}) contrast(${q.contrast}) saturate(${q.saturate}) sepia(${q.warmth})`;
  const plain = (q: BeautyParams) => q.smooth <= 0 && q.brightness === 1 && q.contrast === 1 && q.saturate === 1 && q.warmth <= 0;

  const transform = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      const q = p;
      if (plain(q)) { controller.enqueue(frame); return; }
      try {
        const width = frame.displayWidth, height = frame.displayHeight;
        if (!canvas || canvas.width !== width || canvas.height !== height) {
          canvas = new OffscreenCanvas(width, height);
          ctx = canvas.getContext("2d", { alpha: false, desynchronized: true }) as OffscreenCanvasRenderingContext2D | null;
        }
        if (!ctx) { controller.enqueue(frame); return; }
        const base = filterOf(q);
        ctx.globalAlpha = 1;
        ctx.filter = base;
        ctx.drawImage(frame, 0, 0, width, height);
        if (q.smooth > 0) {
          // Soft focus: blur scales with the picture size so it looks the same at any resolution.
          const r = Math.max(1, (height / 720) * (1.5 + q.smooth * 2.5));
          ctx.globalAlpha = Math.min(0.55, q.smooth * 0.55);
          ctx.filter = `${base} blur(${r.toFixed(1)}px)`;
          ctx.drawImage(frame, 0, 0, width, height);
          ctx.globalAlpha = 1;
        }
        ctx.filter = "none";
        const out = new VideoFrame(canvas, { timestamp: frame.timestamp, duration: frame.duration ?? undefined });
        frame.close();
        controller.enqueue(out);
      } catch {
        controller.enqueue(frame);
      }
    },
  });

  const done = processor.readable.pipeThrough(transform).pipeTo(generator.writable).catch(() => undefined);
  void done;
  return {
    track: generator,
    set: (next) => { p = next; },
    stop: () => { try { generator.stop(); } catch { /* already stopped */ } try { source.stop(); } catch { /* already stopped */ } },
  };
}

/* ---------------- backgrounds ---------------- */

export type BackgroundChoice = { id: "none" | "blur" | "blur-strong" } | { id: "img"; key: string };

/** Picture backgrounds drawn here (no image files to load): brand colours, calm and plain. */
export const BACKGROUND_IMAGES: { key: string; label: string; colors: [string, string, string]; stars?: boolean }[] = [
  { key: "royal", label: "Royal", colors: ["#2A0B4D", "#541B91", "#8E5BD0"] },
  { key: "temple", label: "Temple gold", colors: ["#3A1B00", "#B9831A", "#F2D18A"] },
  { key: "cosmic", label: "Cosmic", colors: ["#05030F", "#1B0B3A", "#3B1466"], stars: true },
  { key: "ivory", label: "Ivory", colors: ["#E9DCC4", "#FBF3E4", "#FFFCF7"] },
];

const imgCache = new Map<string, string>();
/** A 1280×720 picture for a background key, as a data URL (made once). */
export function backgroundImage(key: string): string {
  const hit = imgCache.get(key);
  if (hit) return hit;
  const b = BACKGROUND_IMAGES.find((x) => x.key === key) ?? BACKGROUND_IMAGES[0];
  const c = document.createElement("canvas");
  c.width = 1280; c.height = 720;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(640, 260, 40, 640, 360, 900);
  grad.addColorStop(0, b.colors[2]);
  grad.addColorStop(0.45, b.colors[1]);
  grad.addColorStop(1, b.colors[0]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1280, 720);
  if (b.stars) {
    let s = 7;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 160; i++) {
      g.globalAlpha = 0.3 + r() * 0.7;
      g.fillStyle = r() > 0.85 ? "#F2D18A" : "#FFFFFF";
      g.beginPath();
      g.arc(r() * 1280, r() * 720, r() * 1.6 + 0.3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }
  const url = c.toDataURL("image/jpeg", 0.9);
  imgCache.set(key, url);
  return url;
}

/* ---------------- camera and mic choice ---------------- */

const DEV_KEY = "astro.live.devices.v1";
export interface DeviceChoice { cam: string | null; mic: string | null }
export function loadDevices(): DeviceChoice {
  try { return { cam: null, mic: null, ...(JSON.parse(localStorage.getItem(DEV_KEY) ?? "{}") as Partial<DeviceChoice>) }; } catch { return { cam: null, mic: null }; }
}
export function saveDevices(d: DeviceChoice) {
  try { localStorage.setItem(DEV_KEY, JSON.stringify(d)); } catch { /* private mode */ }
}

/** Cameras and mics on this computer (names show once the browser has camera permission). */
export async function listDevices(): Promise<{ cams: MediaDeviceInfo[]; mics: MediaDeviceInfo[] }> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return { cams: all.filter((d) => d.kind === "videoinput" && d.deviceId), mics: all.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications") };
  } catch { return { cams: [], mics: [] }; }
}

/** An AI camera that can fix eye contact (NVIDIA Broadcast and similar virtual cameras). */
export const isEyeContactCamera = (label: string) => /nvidia broadcast|broadcast|studio effects|maxine/i.test(label);

/** The chosen camera at 720p, or the default one if it is no longer plugged in. */
export async function openCamera(deviceId: string | null): Promise<MediaStreamTrack> {
  const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  if (deviceId) {
    try {
      return (await navigator.mediaDevices.getUserMedia({ video: { ...base, deviceId: { exact: deviceId } } })).getVideoTracks()[0];
    } catch (e) {
      if (e instanceof Error && /NotAllowed|Permission/i.test(e.name)) throw e;
    }
  }
  return (await navigator.mediaDevices.getUserMedia({ video: { ...base, facingMode: "user" } })).getVideoTracks()[0];
}

/* ---------------- camera mode (read near the camera) ---------------- */

const CAM_MODE_KEY = "astro.live.cammode.v1";
export const loadCameraMode = () => { try { return localStorage.getItem(CAM_MODE_KEY) === "1"; } catch { return false; } };
export const saveCameraMode = (on: boolean) => { try { localStorage.setItem(CAM_MODE_KEY, on ? "1" : "0"); } catch { /* private mode */ } };

/* ---------------- saved choice ---------------- */

const KEY = "astro.live.look.v1";
export interface Look { beauty: string; custom: BeautyParams | null; background: BackgroundChoice }
export const DEFAULT_LOOK: Look = { beauty: "natural", custom: null, background: { id: "none" } };

export function loadLook(): Look {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_LOOK;
    const v = JSON.parse(raw) as Partial<Look>;
    return { ...DEFAULT_LOOK, ...v };
  } catch { return DEFAULT_LOOK; }
}
export function saveLook(l: Look) {
  try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* private mode */ }
}
export const paramsOf = (l: Look): BeautyParams => l.custom ?? (BEAUTY_PRESETS.find((x) => x.id === l.beauty) ?? BEAUTY_PRESETS[1]).p;
