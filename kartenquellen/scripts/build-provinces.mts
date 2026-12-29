/**
 * Turns the historical world map into playable provinces.
 *
 * Input:  public/data/world_1800.geojson  (aourednik/historical-basemaps, GPL-3.0)
 * Output: public/data/provinces.json      (checked in; the game only loads this)
 *
 * Run: npm run build:provinces
 *
 * Each map feature is a territory belonging to a sovereign nation (SUBJECTO).
 * Large territories are cut into 2..MAX_PROVINCES cells via Lloyd-relaxed Voronoi,
 * small ones stay whole. Seeded RNG throughout, so the same input always yields
 * the same map.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { geoArea, geoBounds, geoCentroid, geoDistance, geoInterpolate } from "d3-geo";
import { Delaunay } from "d3-delaunay";
import polygonClipping from "polygon-clipping";
import { NATION_NAMES_DE } from "./nation-names-de.mts";
import { appendIslands } from "./append-islands.mts";
import { startHeadcounts } from "../src/data/startPopulation.ts";

const SEED = 18_000_101;
const MAX_PROVINCES = 15;
const MIN_PROVINCES_GREAT_POWER = 3;
/** Area per province in Mkm²: bigger value = fewer, larger provinces. */
const AREA_PER_PROVINCE = 0.15;
/** Territories smaller than this are dropped entirely (rocks, sandbanks). */
const MIN_AREA_KM2 = 300;
const COORD_DECIMALS = 3; // ~110 m — plenty for a world map, keeps the file small
const LLOYD_ITERATIONS = 3;

/** Sovereign ids that are playable; see SPEC "8 spielbare Großmächte". */
const GREAT_POWERS = [
  "UK",
  "France",
  "Prussia",
  "Austrian Empire",
  "Russian Empire",
  "Ottoman Empire",
  "Spain",
  "United States of America",
];

/**
 * Home territory of each great power, by map NAME.
 * Needed because the largest territory is not always the homeland — France's
 * Louisiana dwarfs France itself, and giving Louisiana the "playable minimum"
 * while leaving metropolitan France with two provinces makes no sense.
 */
const GREAT_POWER_CORE: Record<string, string> = {
  UK: "United Kingdom",
  France: "France",
  Prussia: "Prussia",
  "Austrian Empire": "Austrian Empire",
  "Russian Empire": "Russian Empire",
  "Ottoman Empire": "Ottoman Empire",
  Spain: "Spain",
  "United States of America": "United States of America",
};

/** Map data splits the Habsburg realm across two labels; the game treats it as one. */
const SOVEREIGN_ALIASES: Record<string, string> = {
  "Habsburg Austria": "Austrian Empire",
};

const EARTH_KM2 = 6371 * 6371;

type Ring = [number, number][];
type Poly = Ring[];
type MultiPoly = Poly[];

interface Feature {
  properties: {
    NAME: string | null;
    SUBJECTO: string | null;
    PARTOF: string | null;
  };
  geometry: { type: string; coordinates: MultiPoly } | null;
}

// ---------------------------------------------------------------- helpers

/** mulberry32 — same generator the simulation uses, so maps stay reproducible. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = makeRng(SEED);

function km2(geometry: { type: string; coordinates: MultiPoly }): number {
  return geoArea({ type: "Feature", geometry, properties: {} } as never) * EARTH_KM2;
}

function round(n: number): number {
  const f = 10 ** COORD_DECIMALS;
  return Math.round(n * f) / f;
}

function pointInPolygon(p: [number, number], ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** True if the point is inside the multipolygon (outer ring minus its holes). */
function pointInMulti(p: [number, number], multi: MultiPoly): boolean {
  for (const poly of multi) {
    if (!pointInPolygon(p, poly[0])) continue;
    if (poly.slice(1).some((hole) => pointInPolygon(p, hole))) continue;
    return true;
  }
  return false;
}

/** Rejection-samples n points inside the shape. */
function seedPoints(multi: MultiPoly, n: number, bbox: number[][], random = rng): [number, number][] {
  const [[x0, y0], [x1, y1]] = bbox;
  const pts: [number, number][] = [];
  // ponytail: rejection sampling; a thin country just costs more tries, never fails
  // outright because we fall back to polygon vertices below.
  for (let tries = 0; pts.length < n && tries < n * 3000; tries++) {
    const p: [number, number] = [x0 + random() * (x1 - x0), y0 + random() * (y1 - y0)];
    if (pointInMulti(p, multi)) pts.push(p);
  }
  while (pts.length < n) {
    const ring = multi[0][0];
    pts.push(ring[Math.floor(random() * ring.length)]);
  }
  return pts;
}

const HALF_SPHERE = 2 * Math.PI; // steradians

/**
 * Forces the ring winding d3-geo expects: outer rings enclose their interior,
 * holes enclose their exterior.
 *
 * polygon-clipping returns the opposite convention. d3-geo reads a reversed outer
 * ring as "everything except this shape", which silently turns a province into the
 * whole planet minus the province — areas near 510 Mkm², centroids at the antipode.
 * That poisoned the Lloyd relaxation until we normalised here.
 *
 * Orientation is decided by asking d3-geo itself rather than by a planar shoelace
 * sum: same tool, same answer, no sign conventions to get backwards.
 */
function fixWinding(multi: MultiPoly): MultiPoly {
  return multi.map((poly) =>
    poly.map((ring, i) => {
      const covers = geoArea({ type: "Polygon", coordinates: [ring] } as never) > HALF_SPHERE;
      const wrongWay = i === 0 ? covers : !covers;
      return wrongWay ? [...ring].reverse() : ring;
    }),
  );
}

/** Clips Voronoi cells against the territory and moves seeds to cell centroids. */
function voronoiCells(
  multi: MultiPoly,
  seeds: [number, number][],
  bbox: number[][],
): MultiPoly[] {
  const [[x0, y0], [x1, y1]] = bbox;
  const pad = 1;
  const voronoi = Delaunay.from(seeds).voronoi([x0 - pad, y0 - pad, x1 + pad, y1 + pad]);
  return seeds.map((_, i) => {
    const cell = voronoi.cellPolygon(i);
    if (!cell) return [];
    try {
      return fixWinding(polygonClipping.intersection(multi as never, [cell as never]) as MultiPoly);
    } catch {
      return []; // degenerate geometry — caller drops empty cells
    }
  });
}

function centroidOf(multi: MultiPoly): [number, number] {
  const c = geoCentroid({
    type: "Feature",
    geometry: { type: "MultiPolygon", coordinates: multi },
    properties: {},
  } as never);
  return [c[0], c[1]];
}

/** Cardinal label from a province centroid relative to its territory's centre. */
function directionLabel(p: [number, number], centre: [number, number]): string {
  const dx = p[0] - centre[0];
  const dy = p[1] - centre[1];
  const ns = dy > 0.06 ? "Nord" : dy < -0.06 ? "Süd" : "";
  const ew = dx > 0.06 ? "Ost" : dx < -0.06 ? "West" : "";
  if (ns && ew) return ns + ew.toLowerCase();
  return ns || ew || "Mitte";
}

function roundMulti(multi: MultiPoly): MultiPoly {
  return multi.map((poly) =>
    poly.map((ring) => ring.map(([x, y]) => [round(x), round(y)] as [number, number])),
  );
}

// ---------------------------------------------------------------- build

const world = JSON.parse(
  readFileSync(new URL("../public/data/world_1800.geojson", import.meta.url), "utf8"),
) as { features: Feature[] };

interface Territory {
  sovereign: string | null; // null = unclaimed land (colonisable later)
  displayName: string;
  multi: MultiPoly;
  area: number;
}

const territories: Territory[] = [];
let skippedAntarctic = 0;
let skippedTiny = 0;

for (const f of world.features) {
  if (!f.geometry) continue;
  const bounds = geoBounds({ type: "Feature", geometry: f.geometry, properties: {} } as never);
  // Antarctica: unexplored in 1800 and irrelevant to play.
  if (bounds[1][1] < -60) {
    skippedAntarctic++;
    continue;
  }
  const area = km2(f.geometry);
  if (area < MIN_AREA_KM2) {
    skippedTiny++;
    continue;
  }
  const rawSovereign = f.properties.SUBJECTO || f.properties.NAME || null;
  const sovereign = rawSovereign ? (SOVEREIGN_ALIASES[rawSovereign] ?? rawSovereign) : null;
  territories.push({
    sovereign,
    displayName: f.properties.NAME || "Unbeanspruchtes Gebiet",
    multi: f.geometry.coordinates,
    area,
  });
}

/** Total area per sovereign, so province counts reflect the whole realm. */
const realmArea = new Map<string, number>();
for (const t of territories) {
  if (t.sovereign) realmArea.set(t.sovereign, (realmArea.get(t.sovereign) ?? 0) + t.area);
}

/** The single homeland territory per great power (largest one carrying the core name). */
const coreTerritory = new Map<string, Territory>();
for (const t of territories) {
  if (!t.sovereign || GREAT_POWER_CORE[t.sovereign] !== t.displayName) continue;
  const held = coreTerritory.get(t.sovereign);
  if (!held || t.area > held.area) coreTerritory.set(t.sovereign, t);
}

function provinceCount(t: Territory): number {
  const raw = Math.round(Math.sqrt(t.area / 1e6 / AREA_PER_PROVINCE));
  const n = Math.max(1, Math.min(MAX_PROVINCES, raw));
  // A playable great power needs room to manoeuvre even when territorially small.
  if (t.sovereign && coreTerritory.get(t.sovereign) === t) {
    return Math.max(n, MIN_PROVINCES_GREAT_POWER);
  }
  return n;
}

interface OutProvince {
  id: string;
  name: string;
  nation: string | null;
  area: number;
  centroid: [number, number];
  polygons: MultiPoly;
}

const provinces: OutProvince[] = [];
const usedNames = new Map<string, number>();

function uniqueName(base: string): string {
  const seen = usedNames.get(base) ?? 0;
  usedNames.set(base, seen + 1);
  return seen === 0 ? base : `${base} ${seen + 1}`;
}

function germanName(t: Territory): string {
  if (t.sovereign === null) return "Unbeanspruchtes Gebiet";
  return NATION_NAMES_DE[t.displayName] ?? NATION_NAMES_DE[t.sovereign] ?? t.displayName;
}

for (const t of territories) {
  const n = provinceCount(t);
  const label = germanName(t);

  if (n === 1) {
    provinces.push({
      id: `p${provinces.length + 1}`,
      name: uniqueName(label),
      nation: t.sovereign,
      area: Math.round(t.area),
      centroid: centroidOf(t.multi).map(round) as [number, number],
      polygons: roundMulti(t.multi),
    });
    continue;
  }

  const bbox = geoBounds({
    type: "Feature",
    geometry: { type: "MultiPolygon", coordinates: t.multi },
    properties: {},
  } as never);
  let seeds = seedPoints(t.multi, n, bbox);
  let cells: MultiPoly[] = [];

  // Lloyd relaxation: pull each seed to its cell's centre so provinces come out
  // evenly sized instead of clumped wherever the random points happened to land.
  for (let iter = 0; iter <= LLOYD_ITERATIONS; iter++) {
    cells = voronoiCells(t.multi, seeds, bbox);
    if (iter === LLOYD_ITERATIONS) break;
    seeds = cells.map((cell, i) => (cell.length ? centroidOf(cell) : seeds[i]));
  }

  const centre = centroidOf(t.multi);
  const built = cells
    .filter((cell) => cell.length > 0)
    .map((cell) => ({ cell, centroid: centroidOf(cell), area: km2({ type: "MultiPolygon", coordinates: cell }) }))
    .filter((c) => c.area >= MIN_AREA_KM2);

  for (const c of built) {
    provinces.push({
      id: `p${provinces.length + 1}`,
      name: uniqueName(`${label} (${directionLabel(c.centroid, centre)})`),
      nation: t.sovereign,
      area: Math.round(c.area),
      centroid: c.centroid.map(round) as [number, number],
      polygons: roundMulti(c.cell),
    });
  }
}

// ---------------------------------------------------------------- dense provinces
//
// Equal-area cells put a third of humanity into nine Qing provinces of 19–47
// million people and European Russia into a single cell of 31 million. Seed-
// matrix regents that took a few of them ended the century with 500–600 million
// subjects. Every province whose 1800 population exceeds DENSE_LIMIT is therefore
// cut again into cells of about DENSE_TARGET people.
//
// This runs after the seeded mainland loop on its own RNG: every other province
// keeps its id and outline. One part of a split province keeps the parent's id
// (the one holding the parent's centroid); the others get fresh ids after the
// last mainland id. Splitting shifts the regional weights, so it repeats until
// nothing is left above the limit.

/** Longest edge, in degrees, left between two points on a split province's outline. */
const DENSIFY_STEP = 0.2;

const pointKey = (p: [number, number]) => `${p[0].toFixed(9)},${p[1].toFixed(9)}`;

/** Adds great-circle points along long edges; records them in `added` for removal after the cut. */
function densify(multi: MultiPoly, added: Set<string>): MultiPoly {
  return multi.map((poly) =>
    poly.map((ring) => {
      const out: Ring = [];
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        out.push(a);
        const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / DENSIFY_STEP);
        const along = geoInterpolate(a, b);
        for (let s = 1; s < steps; s++) {
          const p = along(s / steps) as [number, number];
          added.add(pointKey(p));
          out.push(p);
        }
      }
      out.push(ring[ring.length - 1]);
      return out;
    }),
  );
}

/**
 * Drops the helper points again, keeping the parent's own vertices and the new cut
 * points. A cut point lies on the great circle, so the part's edge still runs along
 * the neighbour's arc; and the outline keeps the vertex spacing that coast and
 * neighbour detection below compare point by point.
 */
function stripAdded(multi: MultiPoly, added: Set<string>): MultiPoly {
  return multi
    .map((poly) =>
      poly
        .map((ring) => {
          const kept = ring.slice(0, -1).filter((p) => !added.has(pointKey(p)));
          return kept.length >= 3 ? [...kept, kept[0]] : [];
        })
        .filter((ring) => ring.length > 0),
    )
    .filter((poly) => poly.length > 0);
}

/**
 * Rounding to 0.001° can turn a sliver of a few hundred metres inside out, and
 * d3-geo then reads it as the whole planet minus the sliver. Re-orient after
 * rounding and drop what is left under a square kilometre.
 */
function settle(multi: MultiPoly): MultiPoly {
  return fixWinding(multi).filter((poly) => km2({ type: "Polygon", coordinates: poly } as never) >= 1);
}

const DENSE_LIMIT = 12e6;
const DENSE_TARGET = 8e6;
const DENSE_SEED = 18_000_202;
const denseRng = makeRng(DENSE_SEED);
let nextProvinceId = provinces.length + 1;
let denseSplits = 0;
const splitIds = new Set<string>();

for (let pass = 0; pass < 8; pass++) {
  const people = startHeadcounts(provinces);
  const dense = provinces.filter((p) => people[p.id] > DENSE_LIMIT);
  if (dense.length === 0) break;
  for (const parent of dense) {
    const n = Math.ceil(people[parent.id] / DENSE_TARGET);
    // The parent's long Voronoi edges are great-circle arcs to d3-geo but straight
    // lines to polygon-clipping. A cut across such an edge would leave a sliver
    // between the new part and the old neighbour, so put the arc's points in first.
    const added = new Set<string>();
    const shape = densify(parent.polygons, added);
    const bbox = geoBounds({ type: "Feature", geometry: { type: "MultiPolygon", coordinates: shape }, properties: {} } as never);
    let seeds = seedPoints(shape, n, bbox, denseRng);
    let cells: MultiPoly[] = [];
    for (let iter = 0; iter <= LLOYD_ITERATIONS; iter++) {
      cells = voronoiCells(shape, seeds, bbox);
      if (iter === LLOYD_ITERATIONS) break;
      seeds = cells.map((cell, i) => (cell.length ? centroidOf(cell) : seeds[i]));
    }
    const parts = cells
      .map((cell) => stripAdded(cell, added))
      .filter((cell) => cell.length > 0)
      .map((cell) => ({ cell, centroid: centroidOf(cell), area: km2({ type: "MultiPolygon", coordinates: cell }) }))
      .filter((c) => c.area >= MIN_AREA_KM2);
    if (parts.length < 2) continue;

    const keep = Math.max(0, parts.findIndex((c) => pointInMulti(parent.centroid, c.cell)));
    // "Qing-Reich (Südwest) 2" → "Qing-Reich (Südwest, Nord)"
    const match = /^(.*?)(?: \((.*)\))?(?: \d+)?$/.exec(parent.name)!;
    const base = match[1];
    const where = match[2];
    const out = parts.map((c, i) => {
      const sub = directionLabel(c.centroid, parent.centroid);
      return {
        id: i === keep ? parent.id : `p${nextProvinceId++}`,
        name: uniqueName(`${base} (${where ? `${where}, ${sub}` : sub})`),
        nation: parent.nation,
        area: Math.round(c.area),
        centroid: c.centroid.map(round) as [number, number],
        polygons: settle(roundMulti(c.cell)),
      };
    });
    provinces.splice(provinces.indexOf(parent), 1, out[keep]);
    provinces.push(...out.filter((_, i) => i !== keep));
    for (const part of out) splitIds.add(part.id);
    denseSplits++;
  }
}
{
  const people = startHeadcounts(provinces);
  const left = provinces.filter((p) => people[p.id] > DENSE_LIMIT);
  console.log(`Dichte Provinzen geteilt: ${denseSplits}, neue Provinzen bis p${nextProvinceId - 1}, über ${DENSE_LIMIT / 1e6} Mio übrig: ${left.length}`);
  console.log(`Schnittpunkte in Nachbargrenzen eingefügt: ${weldCutPoints()}`);
  for (const p of provinces) if (splitIds.has(p.id)) p.polygons = settle(p.polygons);
}

/**
 * A cut ends on the parent's outline, at a point the neighbour across that edge
 * does not have. Both sides describe the same arc, but geoPath resamples a
 * one-segment edge differently from a two-segment one, and the difference opens
 * as a hairline gap once the player zooms in. So every vertex of a split part that
 * lies inside another province's edge is inserted into that edge too.
 */
function weldCutPoints(): number {
  const TOLERANCE = 0.003; // degrees; vertices are rounded to 0.001
  const GRID_STEP = 0.5;
  const grid = new Map<string, [number, number][]>();
  const cellKey = (x: number, y: number) => `${Math.floor(x / GRID_STEP)}|${Math.floor(y / GRID_STEP)}`;
  for (const p of provinces) {
    if (!splitIds.has(p.id)) continue;
    for (const poly of p.polygons) for (const ring of poly) for (const v of ring) {
      const key = cellKey(v[0], v[1]);
      let bucket = grid.get(key);
      if (!bucket) grid.set(key, (bucket = []));
      bucket.push(v);
    }
  }
  let inserted = 0;
  for (const p of provinces) {
    p.polygons = p.polygons.map((poly) =>
      poly.map((ring) => {
        const own = new Set(ring.map((v) => v.join()));
        const out: Ring = [];
        for (let i = 0; i < ring.length - 1; i++) {
          const a = ring[i];
          const b = ring[i + 1];
          out.push(a);
          const length = geoDistance(a, b);
          if (length === 0) continue;
          const arc = geoInterpolate(a, b);
          const found: { t: number; v: [number, number] }[] = [];
          const seen = new Set<string>();
          // The arc bulges poleward of the straight a–b box; its own bounds hold it.
          const [[bx0, by0], [bx1, by1]] = geoBounds({ type: "LineString", coordinates: [a, b] } as never);
          const [gx0, gx1] = [bx0 - TOLERANCE, bx1 + TOLERANCE];
          const [gy0, gy1] = [by0 - TOLERANCE, by1 + TOLERANCE];
          for (let cx = Math.floor(gx0 / GRID_STEP); cx <= Math.floor(gx1 / GRID_STEP); cx++) {
            for (let cy = Math.floor(gy0 / GRID_STEP); cy <= Math.floor(gy1 / GRID_STEP); cy++) {
              for (const v of grid.get(`${cx}|${cy}`) ?? []) {
                const key = v.join();
                if (own.has(key) || seen.has(key)) continue;
                // Position along the arc by distance, then compare with the arc there.
                const t = geoDistance(a, v) / length;
                if (t <= 1e-6 || t >= 1 - 1e-6) continue;
                const onArc = arc(t);
                if (Math.hypot(v[0] - onArc[0], v[1] - onArc[1]) > TOLERANCE) continue;
                seen.add(key);
                found.push({ t, v });
              }
            }
          }
          found.sort((x, y) => x.t - y.t);
          for (const f of found) out.push(f.v);
          inserted += found.length;
        }
        out.push(ring[ring.length - 1]);
        return out;
      }),
    );
  }
  return inserted;
}

// ---------------------------------------------------------------- nations

const nations = [...realmArea.keys()]
  .map((sovereign) => ({
    id: sovereign,
    name: NATION_NAMES_DE[sovereign] ?? sovereign,
    area: Math.round(realmArea.get(sovereign)!),
    playable: GREAT_POWERS.includes(sovereign),
    provinces: provinces.filter((p) => p.nation === sovereign).length,
  }))
  .filter((n) => n.provinces > 0)
  .sort((a, b) => b.area - a.area);

// ---------------------------------------------------------------- neighbours
//
// Phase 5 needs to know who borders whom. Shared polygon edges only exist
// within one realm's Voronoi split, so adjacency is decided by point proximity:
// two provinces are neighbours when enough of their outline points sit within
// ~15 km of each other. A spatial grid keeps the pass near-linear.

const GRID = 0.5; // degrees per bucket
const NEAR = 0.15; // degrees — outline points closer than this touch
const MIN_TOUCHES = 2; // one close point is a corner; two make a border

function outlinePoints(multi: number[][][][]): [number, number][] {
  const pts: [number, number][] = [];
  for (const poly of multi) for (const ring of poly) for (const p of ring) pts.push(p as [number, number]);
  return pts;
}

const grid = new Map<string, { prov: number; x: number; y: number }[]>();
provinces.forEach((p, i) => {
  for (const [x, y] of outlinePoints(p.polygons)) {
    // A point joins every bucket its NEAR radius touches, so borders running
    // along a bucket line are not missed. Doubles only inflate touch counts.
    for (const gx of new Set([Math.floor((x - NEAR) / GRID), Math.floor((x + NEAR) / GRID)])) {
      for (const gy of new Set([Math.floor((y - NEAR) / GRID), Math.floor((y + NEAR) / GRID)])) {
        const key = `${gx}|${gy}`;
        let bucket = grid.get(key);
        if (!bucket) grid.set(key, (bucket = []));
        bucket.push({ prov: i, x, y });
      }
    }
  }
});

// Outline points with no *foreign* outline point in reach face open water (or
// unowned wilderness — the map is tiled, so in practice: the sea). A province
// whose outline is substantially unshared is coastal; the navy needs to know.
const sharedPoints = new Set<string>();

const touchCount = new Map<string, number>();
for (const bucket of grid.values()) {
  for (let a = 0; a < bucket.length; a++) {
    for (let b = a + 1; b < bucket.length; b++) {
      const A = bucket[a];
      const B = bucket[b];
      if (A.prov === B.prov) continue;
      if (Math.abs(A.x - B.x) > NEAR || Math.abs(A.y - B.y) > NEAR) continue;
      const key = A.prov < B.prov ? `${A.prov}|${B.prov}` : `${B.prov}|${A.prov}`;
      touchCount.set(key, (touchCount.get(key) ?? 0) + 1);
      sharedPoints.add(`${A.prov}|${A.x}|${A.y}`);
      sharedPoints.add(`${B.prov}|${B.x}|${B.y}`);
    }
  }
}

/** Share of a province's outline that must face open water to count as coast. */
const COASTAL_SHARE = 0.25;
const coastal: string[] = [];
provinces.forEach((p, i) => {
  const pts = outlinePoints(p.polygons);
  if (pts.length === 0) return;
  let open = 0;
  for (const [x, y] of pts) if (!sharedPoints.has(`${i}|${x}|${y}`)) open += 1;
  if (open / pts.length > COASTAL_SHARE) coastal.push(p.id);
});
console.log(`Küsten: ${coastal.length}/${provinces.length} Provinzen mit offenem Wasser`);

const neighbors: Record<string, string[]> = {};
for (const [key, count] of touchCount) {
  if (count < MIN_TOUCHES) continue;
  const [a, b] = key.split("|").map(Number);
  (neighbors[provinces[a].id] ??= []).push(provinces[b].id);
  (neighbors[provinces[b].id] ??= []).push(provinces[a].id);
}
const linked = Object.keys(neighbors).length;
console.log(`Nachbarschaft: ${linked}/${provinces.length} Provinzen verknüpft, ${touchCount.size} Kandidatenpaare`);

const out = { seed: SEED, nations, provinces, neighbors, coastal };
const islandProvinceIds = appendIslands(out);
const target = new URL("../public/data/provinces.json", import.meta.url);
writeFileSync(target, JSON.stringify({ ...out, islandProvinceIds }));

// ---------------------------------------------------------------- report

const sizeMb = (readFileSync(target).length / 1e6).toFixed(2);
console.log(`Territorien:      ${territories.length}  (Antarktis übersprungen: ${skippedAntarctic}, zu klein: ${skippedTiny})`);
console.log(`Nationen:         ${nations.length}  (davon spielbar: ${nations.filter((n) => n.playable).length})`);
console.log(`Provinzen:        ${provinces.length}  (herrenlos: ${provinces.filter((p) => !p.nation).length})`);
console.log(`Dateigröße:       ${sizeMb} MB`);
console.log(`\nGroßmächte:`);
for (const gp of GREAT_POWERS) {
  const n = nations.find((x) => x.id === gp);
  console.log(`  ${(n?.name ?? gp).padEnd(22)} ${String(n?.provinces ?? 0).padStart(3)} Provinzen, ${((n?.area ?? 0) / 1e6).toFixed(2)} Mio km²`);
}
// --- sanity checks: fail loudly rather than shipping a broken map ---
const problems: string[] = [];
const missing = GREAT_POWERS.filter((gp) => !nations.some((n) => n.id === gp));
if (missing.length) problems.push(`Großmacht ohne Provinzen: ${missing.join(", ")}`);

const thin = GREAT_POWERS.filter(
  (gp) => (nations.find((n) => n.id === gp)?.provinces ?? 0) < MIN_PROVINCES_GREAT_POWER,
);
if (thin.length) problems.push(`Großmacht unter ${MIN_PROVINCES_GREAT_POWER} Provinzen: ${thin.join(", ")}`);

// A reversed ring makes d3-geo report "planet minus province"; catch that here.
const giant = provinces.filter((p) => p.area > 25e6 || km2({ type: "MultiPolygon", coordinates: p.polygons }) > 25e6);
if (giant.length) problems.push(`Provinz größer als jedes Reich (Ring-Orientierung?): ${giant.map((p) => `${p.name} ${(p.area / 1e6).toFixed(1)} Mio km²`).join(", ")}`);

const total = provinces.reduce((s, p) => s + p.area, 0) / 1e6;
if (total < 100 || total > 160) problems.push(`Weltlandfläche unplausibel: ${total.toFixed(1)} Mio km² (erwartet 100–160)`);

console.log(`\nWeltlandfläche: ${total.toFixed(1)} Mio km² (ohne Antarktis, real ~134)`);
if (problems.length) {
  console.error(`\nFEHLER:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("Alle Prüfungen bestanden.");
