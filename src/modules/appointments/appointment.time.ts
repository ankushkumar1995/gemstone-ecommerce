/**
 * Time helpers for appointments. Every astrologer's hours are in IST
 * (Asia/Kolkata, UTC+5:30, no daylight saving). Slots start on a 15-minute grid.
 */
export const BLOCK_MS = 15 * 60_000;
const IST_MS = 330 * 60_000;
export const DAY_MS = 86_400_000;

/** IST calendar date (yyyy-mm-dd) of an instant. */
export const istDate = (t: number | Date) => new Date((typeof t === "number" ? t : t.getTime()) + IST_MS).toISOString().slice(0, 10);
/** The instant of HH:mm IST on an IST date. */
export const istAt = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00+05:30`);
/** Weekday (0 = Sunday) of an IST date. */
export const istWeekday = (date: string) => new Date(`${date}T12:00:00+05:30`).getUTCDay();
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** HH:mm IST of an instant. */
export const istHm = (t: number) => new Date(t + IST_MS).toISOString().slice(11, 16);
export const blockOf = (t: number) => Math.floor(t / BLOCK_MS);
/** 15-minute blocks a booking holds: its minutes plus the buffer, rounded up. */
export const blocksFor = (startMs: number, minutes: number, bufferMin: number): number[] => {
  const n = Math.ceil((minutes + bufferMin) / 15);
  const b0 = blockOf(startMs);
  return Array.from({ length: n }, (_, i) => b0 + i);
};
/** "Sat 7 Dec, 7:30 PM" in IST. */
export const istLabel = (t: number | Date) => new Date(t).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
