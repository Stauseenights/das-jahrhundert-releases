/**
 * Turns Natural Earth's populated places into the map's city layer.
 *
 * Input:  public/data/ne_50m_populated_places.geojson  (Natural Earth, public domain)
 * Output: public/data/cities.json
 *
 * Run: npm run build:cities
 *
 * HONEST LIMITATION: Natural Earth describes the world of today, not of 1800. The
 * names and coordinates are real — nothing is invented, as the SPEC demands — but
 * the *selection* is weighted by modern importance. Tokyo leads the list on 35
 * million inhabitants it did not have under the Tokugawa.
 *
 * Three corrections are applied: places founded later are dropped, modern names are
 * traded for the ones the century used (both from city-names-1800.mts), and ranking
 * uses Natural Earth's cartographic scalerank rather than modern population, because
 * scalerank reflects "how prominent should this be on a map" instead of "how many
 * people live there now".
 */
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { geoContains } from "d3-geo";
import { FOUNDED_AFTER_1800, RENAMED, UNVERIFIED_1800_TOWNS } from "./city-names-1800.mts";

/** Field names are upper-case in the full Natural Earth file (the "simple" one differs). */
interface Place {
  properties: {
    NAME: string;
    NAME_DE: string;
    NAMEASCII: string;
    ADM0NAME: string;
    SCALERANK: number;
    FEATURECLA: string;
  };
  geometry: { coordinates: [number, number] };
}

interface OutCity {
  /** Name. */
  n: string;
  /** Longitude, latitude. */
  x: number;
  y: number;
  /**
   * Prominence, 0 = most prominent. Straight from Natural Earth's scalerank,
   * which is a cartographer's judgement about when a place earns its dot.
   */
  r: number;
  /** National capital. */
  c?: 1;
  /** Province the place lies in, so clicking a city selects its province. */
  p?: string;
}

// ---------------------------------------------------------------- provinces

/**
 * Which province a place lies in — worked out here, once, rather than in the
 * browser: point-in-polygon against 700 multipolygons is not something the map
 * should do while somebody is clicking on it.
 *
 * A bounding box per province narrows each lookup to a handful of real tests.
 * Ports and river mouths sometimes fall just outside their coastline, so a place
 * without a hit is retried against the nearest province within half a degree.
 */
interface ProvinceGeometry {
  id: string;
  polygons: number[][][][];
}

const provinceFile = new URL("../public/data/provinces.json", import.meta.url);
const { provinces } = JSON.parse(readFileSync(provinceFile, "utf8")) as {
  provinces: ProvinceGeometry[];
};

const boxed = provinces.map((province) => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const polygon of province.polygons) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < x0) x0 = lon;
        if (lon > x1) x1 = lon;
        if (lat < y0) y0 = lat;
        if (lat > y1) y1 = lat;
      }
    }
  }
  return {
    id: province.id,
    polygons: province.polygons,
    box: { x0, y0, x1, y1 },
    feature: { type: "MultiPolygon" as const, coordinates: province.polygons },
  };
});

/** Half a degree — roughly 55 km, the width of a harbour basin plus slack. */
const COAST_SLACK = 0.5;

function provinceAt(lon: number, lat: number): string | undefined {
  for (const p of boxed) {
    if (lon < p.box.x0 || lon > p.box.x1 || lat < p.box.y0 || lat > p.box.y1) continue;
    if (geoContains(p.feature, [lon, lat])) return p.id;
  }

  // Nearest coastline point, not nearest centroid: a harbour belongs to the land
  // it stands on, which can be a province whose middle is hundreds of miles away.
  let best: string | undefined;
  let bestDistance = COAST_SLACK;
  for (const p of boxed) {
    if (
      lon < p.box.x0 - COAST_SLACK ||
      lon > p.box.x1 + COAST_SLACK ||
      lat < p.box.y0 - COAST_SLACK ||
      lat > p.box.y1 + COAST_SLACK
    ) {
      continue;
    }
    for (const polygon of p.polygons ?? []) {
      for (const ring of polygon) {
        for (const [rx, ry] of ring) {
          const distance = Math.hypot(lon - rx, lat - ry);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = p.id;
          }
        }
      }
    }
  }
  return best;
}

const raw = JSON.parse(
  readFileSync(new URL("../public/data/ne_50m_populated_places.geojson", import.meta.url), "utf8"),
) as { features: Place[] };

const cities: OutCity[] = [];
let dropped = 0;
let stations = 0;
let renamed = 0;
let unverified = 0;

/**
 * Which countries each gazetteer entry actually hit. An entry that hits nothing is
 * a typo or a place the source does not carry; an unqualified entry that hits two
 * countries is deleting or renaming a namesake by accident — that is how Birmingham
 * in England went missing behind Birmingham, Alabama.
 */
const dropHits = new Map<string, Set<string>>();
const renameHits = new Map<string, Set<string>>();

function note(log: Map<string, Set<string>>, entry: string, country: string) {
  const seen = log.get(entry) ?? new Set<string>();
  seen.add(country || "—");
  log.set(entry, seen);
}

for (const f of raw.features) {
  const p = f.properties;
  // Antarctic bases, every one of them a 20th-century arrival.
  if (p.FEATURECLA === "Scientific station") {
    stations++;
    continue;
  }

  // German exonym where one exists (Warschau, Prag, Wien), endonym otherwise.
  const modern = p.NAME_DE || p.NAME || p.NAMEASCII;
  if (!modern) continue;

  const country = p.ADM0NAME ?? "";
  if (UNVERIFIED_1800_TOWNS.has(p.NAME)) { unverified++; continue; }
  // Both spellings are tried, each first with the country attached: "Victoria|Canada"
  // takes the gold-rush town without touching the older Victoria in the Seychelles.
  const gone = [`${p.NAME}|${country}`, `${modern}|${country}`, p.NAME, modern].find((key) =>
    FOUNDED_AFTER_1800.has(key),
  );
  if (gone) {
    note(dropHits, gone, country);
    dropped++;
    continue;
  }

  const oldKey = [`${p.NAME}|${country}`, `${modern}|${country}`, p.NAME, modern].find((key) => RENAMED[key]);
  const name = oldKey ? RENAMED[oldKey] : modern;
  if (oldKey) {
    note(renameHits, oldKey, country);
    renamed++;
  }

  const [lon, lat] = f.geometry.coordinates;
  const city: OutCity = {
    n: name,
    x: Math.round(lon * 1000) / 1000,
    y: Math.round(lat * 1000) / 1000,
    r: p.SCALERANK,
  };
  if ((p.FEATURECLA || "").includes("Admin-0 capital")) city.c = 1;
  // Reviewed coastal omissions only: preserve every already published city ID.
  const coastalFix = p.NAME === "Campeche" && country === "Mexico" ? "p107"
    : p.NAME === "Upernavik" && country === "Greenland" ? "p664" : undefined;
  const province = provinceAt(lon, lat) ?? coastalFix;
  if (province) city.p = province;
  cities.push(city);
}

// Most prominent first, so the renderer can place labels greedily and let the
// important places win any collision.
cities.sort((a, b) => a.r - b.r || a.n.localeCompare(b.n));

const target = new URL("../public/data/cities.json", import.meta.url);
assert(cities.every((city) => city.p && provinces.some((p) => p.id === city.p)), "Unmapped city: review its geography before publishing");
writeFileSync(target, JSON.stringify({ cities }));

const size = (readFileSync(target).length / 1024).toFixed(0);
console.log(`Orte übernommen: ${cities.length}  (nach 1800 gegründet, entfernt: ${dropped})`);
console.log(`Forschungsstationen entfernt: ${stations}`);
console.log(`Historische Namen gesetzt: ${renamed}`);
console.log(`Als Stadt von 1800 nicht belegt: ${unverified}`);
console.log(`Hauptstädte:     ${cities.filter((c) => c.c).length}`);
console.log(`Mit Provinz:     ${cities.filter((c) => c.p).length} von ${cities.length}`);
console.log(`Dateigröße:      ${size} KB`);

const byRank = new Map<number, number>();
for (const c of cities) byRank.set(c.r, (byRank.get(c.r) ?? 0) + 1);
console.log(
  `Verteilung nach Rang: ${[...byRank.entries()].sort((a, b) => a[0] - b[0]).map(([r, n]) => `${r}:${n}`).join("  ")}`,
);

// The gazetteer checks itself: silent entries are dead weight, ambiguous ones hit
// a namesake nobody meant.
const dead = [
  ...[...FOUNDED_AFTER_1800].filter((e) => !dropHits.has(e)).map((e) => `−${e}`),
  ...Object.keys(RENAMED).filter((e) => !renameHits.has(e)).map((e) => `~${e}`),
];
if (dead.length > 0) console.log(`Ohne Wirkung (${dead.length}): ${dead.join(" · ")}`);

for (const [log, sign] of [[dropHits, "−"], [renameHits, "~"]] as const) {
  for (const [entry, countries] of log) {
    if (entry.includes("|") || countries.size < 2) continue;
    console.log(`Mehrdeutig: ${sign}${entry} trifft ${[...countries].join(", ")}`);
  }
}

if (cities.length < 500) {
  console.error("FEHLER: unerwartet wenige Orte — stimmt die Quelldatei?");
  process.exit(1);
}
