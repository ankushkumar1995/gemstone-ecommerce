import "server-only";

/**
 * Palm geometry: what the marking model found on the photo (points in
 * [y, x] 0-1000, its native format), turned into
 *   - marks for the app to draw (x, y as 0-1 of the image), and
 *   - measured facts for the reading (finger ratios, where lines start and
 *     end, line lengths, joined or separate starts), worked out in code so
 *     the reading is about THIS palm and not a stock text.
 */
import { z } from "zod";

const pt = z.tuple([z.number(), z.number()]).transform(([y, x]) => ({ x: clamp(x / 1000), y: clamp(y / 1000) }));
const clamp = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));

export const LINE_KEYS = ["life", "head", "heart", "fate", "sun", "mercury", "marriage", "girdle", "simian"] as const;
export type LineKey = (typeof LINE_KEYS)[number];
export const MOUNT_KEYS = ["Jupiter", "Saturn", "Sun", "Mercury", "Venus", "Moon", "Mars_upper", "Mars_lower"] as const;
export const FEATURE_KEYS = ["break", "island", "chain", "fork", "branch_up", "branch_down", "cross", "star", "square", "dot", "grille", "triangle"] as const;
const FINGERS = ["thumb", "index", "middle", "ring", "little"] as const;

export const markSchema = z.object({
  isPalm: z.boolean(),
  problem: z.string().max(30).catch("none"),
  handSide: z.enum(["left", "right", "unclear"]).catch("unclear"),
  fingers: z.array(z.object({ name: z.enum(FINGERS), tip: pt, base: pt })).max(5).catch([]),
  lines: z.array(z.object({
    key: z.enum(LINE_KEYS),
    points: z.array(pt).min(2).max(24),
    depth: z.enum(["deep", "medium", "faint"]).catch("medium"),
    features: z.array(z.object({ type: z.enum(FEATURE_KEYS).catch("dot"), point: pt, note: z.string().max(140).catch("") })).max(8).catch([]),
  }).catch(null as never)).max(12).catch([]),
  mounts: z.array(z.object({ name: z.enum(MOUNT_KEYS), point: pt, level: z.enum(["prominent", "normal", "flat"]).catch("normal") }).catch(null as never)).max(8).catch([]),
}).passthrough();
export type MarkResult = z.infer<typeof markSchema>;

export interface PalmMarks {
  handSide: "left" | "right" | "unclear";
  /** Width / height of the photo, so the app draws on the right shape. */
  aspect: number;
  lines: { key: LineKey; points: { x: number; y: number }[]; depth: "deep" | "medium" | "faint"; features: { type: string; x: number; y: number; note: string }[] }[];
  mounts: { name: string; x: number; y: number; level: "prominent" | "normal" | "flat" }[];
}

export const MARK_PROMPT = `You are a computer-vision assistant for a palmistry app. Look at the photo very carefully.
1. Decide if it shows exactly ONE human hand, palm side, open, with the creases visible. If not, set isPalm=false and "problem" to one of: not_palm, blurry, too_dark, partial, back_of_hand, multiple_hands. Otherwise problem="none".
2. If it is a palm, locate everything below. Every coordinate is [y, x] normalised 0-1000 over the WHOLE image.
- "fingers": for thumb, index, middle, ring, little: "tip" (top of the fingertip) and "base" (middle of the crease where the finger joins the palm).
- "lines": each of these that is really visible:
  life (curves around the ball of the thumb), head (across the middle of the palm, starting on the thumb side), heart (across the top of the palm under the fingers, starting at the little-finger edge), fate (runs up the middle of the palm toward the middle finger), sun (runs up toward the ring finger), mercury (runs up toward the little finger), marriage (short horizontal line on the outer edge below the little finger), girdle (arc under the middle and ring fingers), simian (head and heart as one single line).
  For each line give 6 to 14 "points" that sit exactly on the crease, in order from one end to the other. "depth": deep, medium or faint. "features": real marks on that line: break, island, chain, fork, branch_up, branch_down, cross, star, square, dot, grille, triangle, each with its "point" and a short "note" of what it looks like.
- "mounts": Jupiter (below index), Saturn (below middle), Sun (below ring), Mercury (below little), Venus (ball of the thumb), Moon (lower outer edge, opposite the thumb), Mars_upper (outer edge between heart and head line), Mars_lower (inner side above Venus). "point" = centre, "level" = prominent, normal or flat (by how full and padded it looks).
- "handSide": left or right hand, judging from where the thumb is (palm facing the camera), or unclear.
Never invent a line or mark you cannot see. JSON only:
{"isPalm":bool,"problem":str,"handSide":str,"fingers":[{"name":str,"tip":[y,x],"base":[y,x]}],"lines":[{"key":str,"points":[[y,x]],"depth":str,"features":[{"type":str,"point":[y,x],"note":str}]}],"mounts":[{"name":str,"point":[y,x],"level":str}]}`;

/** Width and height of a JPEG / PNG / WebP from its bytes (no image library). */
export function imageSize(buf: Buffer): { w: number; h: number } | null {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") {
      const kind = buf.subarray(12, 16).toString();
      if (kind === "VP8X") return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
      if (kind === "VP8L") { const b = buf.readUInt32LE(21); return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff) }; }
      if (kind === "VP8 ") return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
  } catch { /* fall through */ }
  return null;
}

type P = { x: number; y: number };

export function toMarks(m: MarkResult, aspect: number): PalmMarks {
  return {
    handSide: m.handSide,
    aspect,
    lines: (m.lines ?? []).filter(Boolean).map((l) => ({ key: l.key, points: l.points, depth: l.depth, features: (l.features ?? []).map((f) => ({ type: f.type, x: f.point.x, y: f.point.y, note: f.note })) })),
    mounts: (m.mounts ?? []).filter(Boolean).map((x) => ({ name: x.name, x: x.point.x, y: x.point.y, level: x.level })),
  };
}

/**
 * Facts measured from the marks (in real pixels, so a tall photo does not
 * distort them). Each fact is a plain sentence the reading must use.
 */
export function measuredFacts(m: MarkResult, w: number, h: number): string[] {
  const px = (p: P) => ({ x: p.x * w, y: p.y * h });
  const d = (a: P, b: P) => Math.hypot(px(a).x - px(b).x, px(a).y - px(b).y);
  const len = (ps: P[]) => ps.slice(1).reduce((s, p, i) => s + d(ps[i], p), 0);
  const finger = Object.fromEntries((m.fingers ?? []).map((f) => [f.name, f])) as Partial<Record<(typeof FINGERS)[number], { tip: P; base: P }>>;
  const flen = (k: (typeof FINGERS)[number]) => (finger[k] ? d(finger[k]!.tip, finger[k]!.base) : null);
  const line = Object.fromEntries((m.lines ?? []).filter(Boolean).map((l) => [l.key, l])) as Partial<Record<LineKey, MarkResult["lines"][number]>>;
  const out: string[] = [];
  const palmW = finger.index && finger.little ? d(finger.index.base, finger.little.base) : null;

  // Fingers
  const iL = flen("index"), rL = flen("ring"), mL = flen("middle"), tL = flen("thumb"), lL = flen("little");
  if (iL && rL) {
    const r = iL / rL;
    out.push(r > 1.04 ? `Index (Jupiter) finger is longer than the ring (Sun) finger (ratio ${r.toFixed(2)}).` : r < 0.96 ? `Ring (Sun) finger is longer than the index (Jupiter) finger (ratio ${r.toFixed(2)}).` : `Index and ring fingers are about the same length (ratio ${r.toFixed(2)}).`);
  }
  if (mL && iL && rL) out.push(mL / ((iL + rL) / 2) > 1.18 ? "Middle (Saturn) finger is clearly the longest, standing well above the others." : "Middle (Saturn) finger is only a little longer than its neighbours.");
  if (lL && rL) out.push(lL / rL < 0.72 ? "Little (Mercury) finger is short compared with the ring finger." : lL / rL > 0.85 ? "Little (Mercury) finger is long, close to the ring finger." : "Little (Mercury) finger is of average length.");
  if (tL && iL) out.push(tL / iL > 0.85 ? "Thumb is long and strong compared with the index finger." : tL / iL < 0.65 ? "Thumb is on the shorter side." : "Thumb is of average length.");
  if (palmW && mL) out.push(mL / palmW > 1.05 ? "Fingers are long compared with the palm width." : mL / palmW < 0.8 ? "Fingers are short compared with the palm width." : "Fingers and palm are in balance.");

  // Lines: lengths relative to palm width
  const rel = (k: LineKey) => (line[k] && palmW ? len(line[k]!.points) / palmW : null);
  const words = (r: number) => (r > 1.35 ? "long" : r < 0.8 ? "short" : "medium length");
  for (const k of ["life", "head", "heart", "fate", "sun"] as LineKey[]) {
    const r = rel(k);
    if (line[k]) out.push(`${k[0].toUpperCase()}${k.slice(1)} line: ${r !== null ? words(r) : "visible"}, ${line[k]!.depth}${line[k]!.features?.length ? `, with ${line[k]!.features.map((f) => f.type.replace("_", " ")).join(", ")}` : ", clean (no marks)"}.`);
    else if (k === "fate" || k === "sun") out.push(`${k[0].toUpperCase()}${k.slice(1)} line: not clearly visible.`);
  }
  if (line.simian) out.push("Head and heart lines run as one single line across the palm (simian line).");

  // Where lines start and end
  const ends = (k: LineKey) => { const ps = line[k]?.points; return ps ? [ps[0], ps[ps.length - 1]] as [P, P] : null; };
  const nearest = (p: P, names: (typeof FINGERS)[number][]) => names.filter((n) => finger[n]).map((n) => ({ n, dd: d(p, finger[n]!.base) })).sort((a, b) => a.dd - b.dd);
  const life = ends("life"), head = ends("head"), heart = ends("heart");
  if (life && head && palmW) {
    // The start of each is the end nearest the index finger.
    const ls = finger.index ? [...life].sort((a, b) => d(a, finger.index!.base) - d(b, finger.index!.base))[0] : life[0];
    const hs = finger.index ? [...head].sort((a, b) => d(a, finger.index!.base) - d(b, finger.index!.base))[0] : head[0];
    const gap = d(ls, hs) / palmW;
    out.push(gap < 0.07 ? "Head and life lines start joined together near the index finger." : gap > 0.16 ? "Head and life lines start clearly apart (a wide gap between them)." : "Head and life lines start close but with a small gap.");
  }
  if (heart) {
    // The end of the heart line is the end farther from the little finger.
    const he = finger.little ? [...heart].sort((a, b) => d(b, finger.little!.base) - d(a, finger.little!.base))[0] : heart[1];
    const n = nearest(he, ["index", "middle", "ring"]);
    if (n.length >= 2) out.push(n[1].dd - n[0].dd < 0.2 * n[0].dd + 8 && n[0].n !== "ring" && n[1].n !== "ring" ? "Heart line ends between the index and middle fingers." : `Heart line ends below the ${n[0].n} finger.`);
  }
  if (head && palmW) {
    const [a, b] = head;
    const drop = Math.abs(px(b).y - px(a).y) / palmW;
    out.push(drop > 0.35 ? "Head line slopes down clearly toward the Moon mount." : drop < 0.15 ? "Head line runs almost straight across the palm." : "Head line has a gentle downward curve.");
  }
  if (line.fate) {
    const bottom = [...line.fate.points].sort((a, b) => b.y - a.y)[0];
    const mounts = Object.fromEntries((m.mounts ?? []).filter(Boolean).map((x) => [x.name, x.point])) as Record<string, P>;
    const near = [["the Moon mount", mounts.Moon], ["the Venus side / life line", mounts.Venus]].filter(([, p]) => p) as [string, P][];
    const best = near.map(([n, p]) => ({ n, dd: d(bottom, p) })).sort((x, y) => x.dd - y.dd)[0];
    out.push(best && palmW && best.dd < 0.45 * palmW ? `Fate line rises from ${best.n}.` : "Fate line rises from near the wrist, in the middle of the palm.");
  }
  for (const mt of (m.mounts ?? []).filter(Boolean)) if (mt.level !== "normal") out.push(`${mt.name.replace("_", " ")} mount looks ${mt.level}.`);
  return out;
}
