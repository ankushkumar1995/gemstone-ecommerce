import "server-only";

/**
 * Face geometry for Samudrik Shastra (Mukh Samudrika): what the marking model
 * found on the photo (points in [y, x] 0-1000, its native format), turned into
 *   - marks for the app to draw (the three zones, the feature points, moles),
 *   - measured facts for the reading, worked out in code in real pixels:
 *     the three zones (forehead, middle, lower face) as a share of the face,
 *     width to length, eye spacing and opening, brow height, nose and mouth
 *     width, lip fullness, jaw and forehead width, chin length, and where
 *     each mole sits.
 * Nothing about looks, skin colour, age or identity is measured or kept.
 */
import { z } from "zod";

const pt = z.tuple([z.number(), z.number()]).transform(([y, x]) => ({ x: clamp(x / 1000), y: clamp(y / 1000) }));
const clamp = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional().catch(null);

export const POINT_KEYS = [
  "hairline", "brow_mid", "nose_base", "chin",
  "brow_l_in", "brow_l_out", "brow_l_top", "brow_r_in", "brow_r_out", "brow_r_top",
  "eye_l_in", "eye_l_out", "eye_l_top", "eye_l_bottom", "eye_r_in", "eye_r_out", "eye_r_top", "eye_r_bottom",
  "nose_tip", "nose_l", "nose_r", "mouth_l", "mouth_r", "lip_top", "lip_bottom",
  "cheek_l", "cheek_r", "jaw_l", "jaw_r", "temple_l", "temple_r",
] as const;
export type PointKey = (typeof POINT_KEYS)[number];

export const FACE_PROBLEMS = ["none", "not_face", "multiple_faces", "side_face", "eyes_closed", "covered", "blurry", "too_dark", "partial", "child"] as const;

export const markSchema = z.object({
  isFace: z.boolean(),
  problem: z.string().max(30).catch("none"),
  points: z.record(z.string(), pt.nullable().catch(null)).catch({}),
  moles: z.array(z.object({ point: pt, note: z.string().max(100).catch("") }).catch(null as never)).max(12).catch([]),
  shape: z.object({
    face: z.enum(["oval", "round", "square", "long", "heart", "diamond", "triangle", "unclear"]).catch("unclear"),
    forehead: opt(z.object({ height: z.enum(["high", "medium", "low"]).catch("medium"), width: z.enum(["broad", "medium", "narrow"]).catch("medium"), lines: z.number().int().min(0).max(8).catch(0) })),
    eyebrows: opt(z.object({ thickness: z.enum(["thick", "medium", "thin"]).catch("medium"), shape: z.enum(["straight", "arched", "curved", "angled"]).catch("curved"), joined: z.boolean().catch(false) })),
    eyes: opt(z.object({ size: z.enum(["large", "medium", "small"]).catch("medium"), shape: z.enum(["almond", "round", "hooded", "deep_set", "upturned", "downturned"]).catch("almond") })),
    nose: opt(z.object({ bridge: z.enum(["straight", "curved", "hooked", "low"]).catch("straight"), tip: z.enum(["round", "pointed", "upturned", "bulbous"]).catch("round") })),
    lips: opt(z.object({ upper: z.enum(["thin", "medium", "full"]).catch("medium"), lower: z.enum(["thin", "medium", "full"]).catch("medium") })),
    chin: opt(z.object({ shape: z.enum(["round", "pointed", "square", "cleft", "receding"]).catch("round") })),
    ears: opt(z.object({ visible: z.boolean().catch(false), size: z.enum(["large", "medium", "small"]).catch("medium"), lobes: z.enum(["attached", "free", "unclear"]).catch("unclear") })),
  }).catch({ face: "unclear" } as never),
}).passthrough();
export type MarkResult = z.infer<typeof markSchema>;

type P = { x: number; y: number };
export interface FaceMarks {
  /** Width / height of the photo, so the app draws on the right shape. */
  aspect: number;
  /** The four zone lines (hairline, brows, nose base, chin) as y, and each zone's share of the face. */
  zones: { hairline: number; brow: number; nose: number; chin: number; upper: number; middle: number; lower: number } | null;
  points: Partial<Record<PointKey, P>>;
  moles: { x: number; y: number; where: string }[];
  /** The face's left and right edge (x), for the zone lines. */
  span: { left: number; right: number } | null;
}

export const MARK_PROMPT = `You are a computer-vision assistant for a Samudrik Shastra (face reading) app. Look at the photo very carefully.
1. Decide if it shows exactly ONE real human face, looking at the camera (front, not turned more than a little), eyes open, the whole face visible from the hairline to the chin, not covered by a mask, sunglasses, hand or hair, sharp and bright enough. If not, set isFace=false and "problem" to one of: not_face, multiple_faces, side_face, eyes_closed, covered, blurry, too_dark, partial. If the person CLEARLY looks like a child or a young teenager, set isFace=false and problem "child". A young adult is fine: the person has confirmed they are 18 or older, so when unsure, treat them as an adult. Otherwise problem="none".
2. If it is a clear face, locate these points. Every coordinate is [y, x] normalised 0-1000 over the WHOLE image. "l" means the left side of the IMAGE, "r" the right side of the IMAGE.
- hairline (top centre of the forehead where the hair begins; if bald or covered, the top of the forehead), brow_mid (between the eyebrows), nose_base (where the nose meets the upper lip), chin (lowest point of the chin)
- brow_l_in, brow_l_out, brow_l_top (highest point of that brow), brow_r_in, brow_r_out, brow_r_top
- eye_l_in, eye_l_out (the two corners), eye_l_top, eye_l_bottom (top and bottom of the opening), the same for eye_r
- nose_tip, nose_l, nose_r (the widest points of the nostrils)
- mouth_l, mouth_r (the corners), lip_top (top edge of the upper lip, centre), lip_bottom (bottom edge of the lower lip, centre)
- cheek_l, cheek_r (the widest points of the face at the cheekbones), jaw_l, jaw_r (the jaw angles), temple_l, temple_r (the edges of the forehead at the temples)
- "moles": every clearly visible mole or birthmark (til) on the face, with its point and a 2-4 word note. Never count acne, freckles, shadows or jewellery. An empty list if none.
- "shape": face (oval, round, square, long, heart, diamond, triangle), forehead height/width and the number of horizontal forehead lines, eyebrows thickness/shape and whether they meet in the middle, eyes size/shape, nose bridge/tip, lips upper/lower fullness, chin shape, ears (visible? size, lobes).
Never guess a point you cannot see (use null). Do not judge looks, skin colour, age or anything else. JSON only:
{"isFace":bool,"problem":str,"points":{"hairline":[y,x],"brow_mid":[y,x],...},"moles":[{"point":[y,x],"note":str}],"shape":{"face":str,"forehead":{"height":str,"width":str,"lines":int},"eyebrows":{"thickness":str,"shape":str,"joined":bool},"eyes":{"size":str,"shape":str},"nose":{"bridge":str,"tip":str},"lips":{"upper":str,"lower":str},"chin":{"shape":str},"ears":{"visible":bool,"size":str,"lobes":str}}}`;

const pick = (m: MarkResult): Partial<Record<PointKey, P>> => {
  const out: Partial<Record<PointKey, P>> = {};
  for (const k of POINT_KEYS) { const v = (m.points as Record<string, P | null>)[k]; if (v) out[k] = v; }
  return out;
};

/** Where a mole is, in Samudrik words, from the points around it. */
function moleWhere(p: P, f: Partial<Record<PointKey, P>>): string {
  const { brow_mid: bm, nose_base: nb, chin: ch, hairline: hl, lip_top: lt, lip_bottom: lb, nose_tip: nt } = f;
  if (!bm || !nb || !ch) return "on the face";
  const midX = (f.nose_tip ?? nb).x;
  const eyeY = f.eye_l_in && f.eye_r_in ? (f.eye_l_in.y + f.eye_r_in.y) / 2 : (bm.y + nb.y) / 2;
  const off = Math.abs(p.x - midX);
  const eyeHalf = f.eye_l_in && f.eye_r_in ? Math.abs(f.eye_r_in.x - f.eye_l_in.x) / 2 : 0.05;
  const centre = off < eyeHalf * 0.8;
  if (hl && p.y < bm.y - (bm.y - hl.y) * 0.15) return centre ? "the centre of the forehead" : "the side of the forehead";
  if (p.y < eyeY - (eyeY - bm.y) * 0.3) return centre ? "between the eyebrows" : "on or near an eyebrow";
  if (p.y < eyeY + (nb.y - eyeY) * 0.25 && !centre) return "near an eye";
  if (centre && p.y < (nt ?? nb).y + 0.01) return "on the nose";
  if (lt && lb && p.y >= nb.y - 0.005 && p.y <= lt.y + 0.01 && off < eyeHalf * 1.4) return "above the upper lip";
  if (lt && lb && p.y > lt.y && p.y < lb.y + 0.005 && off < eyeHalf * 1.4) return "on the lips";
  if (lb && p.y > lb.y + (ch.y - lb.y) * 0.3 && off < eyeHalf * 1.4) return "on the chin";
  if (p.y > nb.y && !centre && lb && p.y > lb.y) return "on the jaw";
  return "on a cheek";
}

export function toMarks(m: MarkResult, aspect: number): FaceMarks {
  const f = pick(m);
  const z = f.hairline && f.brow_mid && f.nose_base && f.chin && f.chin.y > f.hairline.y ? (() => {
    const total = f.chin!.y - f.hairline!.y;
    return { hairline: f.hairline!.y, brow: f.brow_mid!.y, nose: f.nose_base!.y, chin: f.chin!.y, upper: (f.brow_mid!.y - f.hairline!.y) / total, middle: (f.nose_base!.y - f.brow_mid!.y) / total, lower: (f.chin!.y - f.nose_base!.y) / total };
  })() : null;
  const xs = [f.cheek_l, f.cheek_r, f.temple_l, f.temple_r, f.jaw_l, f.jaw_r].filter(Boolean).map((p) => p!.x);
  return {
    aspect, zones: z, points: f,
    moles: (m.moles ?? []).filter(Boolean).map((x) => ({ x: x.point.x, y: x.point.y, where: moleWhere(x.point, f) })),
    span: xs.length >= 2 ? { left: Math.min(...xs), right: Math.max(...xs) } : null,
  };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Facts measured from the points (in real pixels, so a tall photo does not distort them). Each is a plain sentence the reading must use. */
export function measuredFacts(m: MarkResult, w: number, h: number): string[] {
  const f = pick(m);
  const px = (p: P) => ({ x: p.x * w, y: p.y * h });
  const d = (a?: P, b?: P) => (a && b ? Math.hypot(px(a).x - px(b).x, px(a).y - px(b).y) : null);
  const out: string[] = [];
  const total = f.hairline && f.chin ? (f.chin.y - f.hairline.y) * h : null;

  // The three zones (Samudrik: the forehead for the early years and intellect, the middle for the prime working years, the lower face for later life and will).
  if (total && f.brow_mid && f.nose_base && total > 0) {
    const up = ((f.brow_mid.y - f.hairline!.y) * h) / total, mid = ((f.nose_base.y - f.brow_mid.y) * h) / total, low = ((f.chin!.y - f.nose_base.y) * h) / total;
    if (up > 0.15 && mid > 0.15 && low > 0.15) {
      out.push(`The three zones of the face measure: upper (hairline to brows) ${pct(up)}, middle (brows to nose base) ${pct(mid)}, lower (nose base to chin) ${pct(low)}.`);
      const top = [["upper", up], ["middle", mid], ["lower", low]].sort((a, b) => (b[1] as number) - (a[1] as number));
      out.push((top[0][1] as number) - (top[2][1] as number) < 0.05 ? "The three zones are almost equal: a balanced face." : `The ${top[0][0]} zone is the largest and the ${top[2][0]} zone the smallest.`);
    }
  }
  const cheekW = d(f.cheek_l, f.cheek_r);
  if (cheekW && total) {
    const r = cheekW / total;
    out.push(r > 0.86 ? `The face is wide for its length (width to length ${r.toFixed(2)}).` : r < 0.7 ? `The face is long for its width (width to length ${r.toFixed(2)}).` : `Face width and length are in balance (width to length ${r.toFixed(2)}).`);
  }
  const foreW = d(f.temple_l, f.temple_r), jawW = d(f.jaw_l, f.jaw_r);
  if (foreW && cheekW) out.push(foreW / cheekW > 0.93 ? "The forehead is broad, nearly as wide as the cheekbones." : foreW / cheekW < 0.8 ? "The forehead is narrower than the cheekbones." : "The forehead is of medium width.");
  if (jawW && cheekW) out.push(jawW / cheekW > 0.9 ? "The jaw is wide and strong, close to the cheekbone width." : jawW / cheekW < 0.75 ? "The jaw narrows clearly toward the chin." : "The jaw is of medium width.");
  // Eyes
  const eyeL = d(f.eye_l_in, f.eye_l_out), eyeR = d(f.eye_r_in, f.eye_r_out), gap = d(f.eye_l_in, f.eye_r_in);
  const eye = eyeL && eyeR ? (eyeL + eyeR) / 2 : eyeL ?? eyeR;
  if (eye && gap) out.push(gap / eye > 1.15 ? "The eyes are set wide apart (more than one eye-width between them)." : gap / eye < 0.88 ? "The eyes are set close together." : "The space between the eyes is about one eye-width: balanced.");
  const openL = d(f.eye_l_top, f.eye_l_bottom), openR = d(f.eye_r_top, f.eye_r_bottom);
  const open = openL && openR ? (openL + openR) / 2 : openL ?? openR;
  if (open && eye) out.push(open / eye > 0.42 ? "The eyes are wide open and large for the face." : open / eye < 0.3 ? "The eyes are narrow and long." : "The eye opening is of medium size.");
  // Brows above the eyes
  const browGapL = f.brow_l_top && f.eye_l_top ? (f.eye_l_top.y - f.brow_l_top.y) * h : null, browGapR = f.brow_r_top && f.eye_r_top ? (f.eye_r_top.y - f.brow_r_top.y) * h : null;
  const browGap = browGapL && browGapR ? (browGapL + browGapR) / 2 : browGapL ?? browGapR;
  if (browGap && eye) out.push(browGap / eye > 0.75 ? "The eyebrows sit high above the eyes." : browGap / eye < 0.45 ? "The eyebrows sit low, close to the eyes." : "The eyebrows sit at a medium height.");
  const browIn = d(f.brow_l_in, f.brow_r_in);
  if (browIn && eye) out.push(browIn / eye < 0.6 ? "The eyebrows nearly meet in the middle." : browIn / eye > 1.3 ? "There is a wide open space between the eyebrows." : "The space between the eyebrows is clear and medium.");
  // Nose
  const noseW = d(f.nose_l, f.nose_r);
  if (noseW && gap) out.push(noseW / gap > 1.15 ? "The nose is broad at the nostrils (wider than the space between the eyes)." : noseW / gap < 0.88 ? "The nose is narrow at the nostrils." : "The nose width matches the space between the eyes.");
  if (total && f.brow_mid && f.nose_base) { const nl = ((f.nose_base.y - f.brow_mid.y) * h) / total; out.push(nl > 0.37 ? "The nose is long." : nl < 0.29 ? "The nose is short." : "The nose is of medium length."); }
  // Mouth and lips
  const mouthW = d(f.mouth_l, f.mouth_r);
  if (mouthW && noseW) out.push(mouthW / noseW > 1.65 ? "The mouth is wide (much wider than the nose)." : mouthW / noseW < 1.3 ? "The mouth is small compared with the nose." : "The mouth is of medium width.");
  const lipH = d(f.lip_top, f.lip_bottom);
  if (lipH && mouthW) out.push(lipH / mouthW > 0.38 ? "The lips are full." : lipH / mouthW < 0.24 ? "The lips are thin." : "The lips are of medium fullness.");
  // Chin
  if (f.lip_bottom && f.chin && f.nose_base) {
    const lower = (f.chin.y - f.nose_base.y) * h, chin = (f.chin.y - f.lip_bottom.y) * h;
    if (lower > 0) out.push(chin / lower > 0.5 ? "The chin is long and well formed." : chin / lower < 0.36 ? "The chin is short." : "The chin is of medium length.");
  }
  // What the model saw (shapes)
  const s = m.shape;
  if (s?.face && s.face !== "unclear") out.push(`Face shape: ${s.face}.`);
  if (s?.forehead) out.push(`Forehead: ${s.forehead.height} and ${s.forehead.width}, ${s.forehead.lines ? `${s.forehead.lines} horizontal line${s.forehead.lines === 1 ? "" : "s"}` : "no clear lines"}.`);
  if (s?.eyebrows) out.push(`Eyebrows: ${s.eyebrows.thickness}, ${s.eyebrows.shape}${s.eyebrows.joined ? ", meeting in the middle" : ""}.`);
  if (s?.eyes) out.push(`Eyes: ${s.eyes.size}, ${s.eyes.shape.replace("_", " ")}.`);
  if (s?.nose) out.push(`Nose: ${s.nose.bridge} bridge, ${s.nose.tip} tip.`);
  if (s?.lips) out.push(`Lips: upper ${s.lips.upper}, lower ${s.lips.lower}.`);
  if (s?.chin) out.push(`Chin: ${s.chin.shape}.`);
  if (s?.ears?.visible) out.push(`Ears: ${s.ears.size}, lobes ${s.ears.lobes}.`);
  const moles = (m.moles ?? []).filter(Boolean);
  out.push(moles.length ? `Moles (til): ${moles.map((x) => `${moleWhere(x.point, f)}${x.note ? ` (${x.note})` : ""}`).join("; ")}.` : "No clear moles on the face.");
  return out;
}
