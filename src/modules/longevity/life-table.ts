/**
 * India's official life table: SRS Based Abridged Life Tables 2016-20, India,
 * Total (rural + urban). Office of the Registrar General & Census Commissioner,
 * India (2022), Ministry of Home Affairs.
 *
 * For each age interval starting at `x`: `q` = probability of dying within the
 * interval, `e` = expectation of life at exact age x (years still to live).
 * The last row (85+) is open: only `e` is given.
 */
export const LIFE_TABLE_SOURCE = "SRS Based Abridged Life Tables 2016-20 (Registrar General of India, 2022)";

export interface LifeRow { x: number; n: number | null; q: number | null; e: number }
export type Sex = "male" | "female" | "any";

const ROWS: Record<Sex, [number, number | null, number][]> = {
  // [x, q, e]
  any: [
    [0, 0.03515, 70.0], [1, 0.00467, 71.5], [5, 0.0026, 67.8], [10, 0.0026, 63.0], [15, 0.00389, 58.2],
    [20, 0.00559, 53.4], [25, 0.00668, 48.7], [30, 0.00881, 44.0], [35, 0.01178, 39.3], [40, 0.01755, 34.8],
    [45, 0.02466, 30.3], [50, 0.03836, 26.0], [55, 0.06477, 22.0], [60, 0.09017, 18.3], [65, 0.13949, 14.9],
    [70, 0.20678, 11.9], [75, 0.28811, 9.3], [80, 0.4195, 7.0], [85, null, 5.3],
  ],
  male: [
    [0, 0.03426, 68.6], [1, 0.00439, 70.0], [5, 0.00245, 66.3], [10, 0.0026, 61.5], [15, 0.00394, 56.6],
    [20, 0.00618, 51.9], [25, 0.00772, 47.2], [30, 0.01065, 42.5], [35, 0.01485, 37.9], [40, 0.02192, 33.5],
    [45, 0.03041, 29.2], [50, 0.04384, 25.0], [55, 0.07543, 21.0], [60, 0.1028, 17.5], [65, 0.15529, 14.2],
    [70, 0.22645, 11.4], [75, 0.30815, 8.9], [80, 0.43718, 6.8], [85, null, 5.2],
  ],
  female: [
    [0, 0.03616, 71.4], [1, 0.0049, 73.1], [5, 0.00275, 69.5], [10, 0.00265, 64.7], [15, 0.00384, 59.8],
    [20, 0.00494, 55.0], [25, 0.00563, 50.3], [30, 0.00683, 45.6], [35, 0.00857, 40.9], [40, 0.01292, 36.2],
    [45, 0.01854, 31.6], [50, 0.03236, 27.2], [55, 0.05414, 23.0], [60, 0.07696, 19.2], [65, 0.12325, 15.5],
    [70, 0.18746, 12.4], [75, 0.26852, 9.6], [80, 0.40252, 7.2], [85, null, 5.4],
  ],
};

export function lifeTable(sex: Sex): LifeRow[] {
  const r = ROWS[sex];
  return r.map(([x, q, e], i) => ({ x, n: i < r.length - 1 ? r[i + 1][0] - x : null, q, e }));
}
