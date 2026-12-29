/**
 * How many people each province holds on 1 January 1800.
 *
 * Shared by the game (`sim/economy/setup.ts`) and the map generator
 * (`scripts/build-provinces.mts`), which uses it to split provinces that would
 * otherwise start with the population of a whole European kingdom. Keep this file
 * free of imports so the generator can load it directly with Node.
 */

interface ProvinceShape {
  id: string;
  area: number;
  centroid: [number, number];
}

/**
 * What each great region of the world carried in 1800, in millions.
 *
 * Area and latitude alone put 37 million people in the Hudson Bay watershed and
 * 70 million in Australia, while the Qing empire — a third of humanity — came out
 * smaller than Spain. Emptiness is not a latitude: a steppe and a rice delta lie
 * in the same band and feed a hundredfold different numbers of people. So the
 * regions carry the totals the historians give them (McEvedy & Jones; China ~323,
 * India ~207, Europe ~190, Africa ~95, the Americas ~25, Oceania ~2), and area
 * and latitude only decide how a region spreads its people over its provinces.
 *
 * Boxes in [lon, lon, lat, lat]; the FIRST match wins, which is how Japan is not
 * China and the Indian subcontinent is not Persia. The seams — Anatolia against
 * the Balkans, Yunnan against Tonkin — are drawn where the two sides are least
 * unlike each other, because no rectangle follows a coastline.
 */
const REGIONS: readonly [string, number, number, number, number, number][] = [
  ["japan", 128, 149, 30, 46, 30],
  ["korea", 124, 131, 33, 43, 7],
  ["südasien", 67, 92, 5, 35, 200],
  ["südostasien", 92, 142, -11, 22, 32],
  ["china", 73, 135, 22, 55, 330],
  ["naher osten", 25, 75, 12, 45, 30],
  ["zentralasien", 46, 90, 35, 56, 10],
  ["sibirien", 55, 190, 50, 78, 3],
  ["russland", 25, 60, 44, 72, 33],
  ["europa", -12, 45, 34, 72, 155],
  ["nordafrika", -18, 35, 15, 38, 15],
  ["afrika", -20, 55, -36, 16, 75],
  ["ostküste", -98, -60, 25, 50, 6],
  ["nordamerika", -172, -50, 25, 84, 1.5],
  ["mittelamerika", -120, -58, 5, 25, 8],
  ["südamerika", -84, -33, -57, 14, 11],
  ["australien", 112, 155, -44, -10, 0.8],
  ["ozeanien", 110, 190, -50, -9, 1.2],
];

/** Islands that fall through every box — the Atlantic, the far Pacific. */
const REST_REGION = 1.5;

function regionOf(province: ProvinceShape): string {
  const [lon, lat] = province.centroid;
  for (const [name, lonMin, lonMax, latMin, latMax] of REGIONS) {
    // Boxes that run past the date line also have to catch negative longitudes.
    const inLon = (lon >= lonMin && lon <= lonMax) || (lonMax > 180 && lon + 360 >= lonMin && lon + 360 <= lonMax);
    if (inLon && lat >= latMin && lat <= latMax) return name;
  }
  return "rest";
}

/** Rough habitability by absolute latitude — the only geography we have. */
function habitability(latitude: number): number {
  const lat = Math.abs(latitude);
  if (lat > 66) return 0.02; // arctic
  if (lat > 58) return 0.18;
  if (lat > 48) return 0.75;
  if (lat > 23) return 1; // temperate belt, most of humanity
  return 0.85; // tropics: fertile but with large uninhabitable stretches
}

/**
 * Area, damped. On this map a dense heartland is cut into many small provinces
 * and a wilderness is one enormous one, so raw area hands the wilderness the
 * people. The exponent bends that back without pretending to know a density.
 */
function popWeight(province: ProvinceShape): number {
  return Math.pow(province.area, 0.72) * habitability(province.centroid[1]);
}

/** Every province's people in 1800: its region's total, shared out by weight. */
export function startHeadcounts(provinces: readonly ProvinceShape[]): Record<string, number> {
  const regionWeight: Record<string, number> = {};
  for (const p of provinces) {
    const region = regionOf(p);
    regionWeight[region] = (regionWeight[region] ?? 0) + popWeight(p);
  }
  const regionTotal: Record<string, number> = { rest: REST_REGION * 1_000_000 };
  for (const [name, , , , , millions] of REGIONS) regionTotal[name] = millions * 1_000_000;

  const headcount: Record<string, number> = {};
  for (const p of provinces) {
    const region = regionOf(p);
    headcount[p.id] = (popWeight(p) / regionWeight[region]) * regionTotal[region];
  }
  return headcount;
}
