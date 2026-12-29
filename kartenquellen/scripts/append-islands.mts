import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { geoArea, geoCentroid } from "d3-geo";

/** Append after the seeded mainland build: old IDs, geometry and land borders stay stable. */
export function appendIslands(map: {
  nations: { id: string; name: string; area: number; playable: boolean; provinces: number }[];
  provinces: { id: string; name: string; nation: string | null; area: number; centroid: [number, number]; polygons: number[][][][]; history?: string }[];
  coastal: string[];
}) {
  const { features } = JSON.parse(readFileSync(new URL("../public/data/islands_1800.geojson", import.meta.url), "utf8")) as {
    features: { properties: { id: string; name: string; nation: string; nationName: string; history: string; sources: string[] }; geometry: { type: "MultiPolygon"; coordinates: number[][][][] } }[];
  };
  for (const { properties: p, geometry } of features) {
    assert(!map.provinces.some((existing) => existing.id === p.id), `Duplicate province ${p.id}`);
    const area = Math.max(1, Math.round(geoArea(geometry) * 6371 ** 2));
    const centroid = geoCentroid(geometry).map((n) => Math.round(n * 1000) / 1000) as [number, number];
    assert(area < 20000 && centroid.every(Number.isFinite), `Invalid island geometry ${p.id}`);
    map.provinces.push({ id: p.id, name: p.name, nation: p.nation, area, centroid, polygons: geometry.coordinates, history: p.history });
    map.coastal.push(p.id);
    let nation = map.nations.find((n) => n.id === p.nation);
    if (!nation) { nation = { id: p.nation, name: p.nationName, area: 0, playable: false, provinces: 0 }; map.nations.push(nation); }
    nation.area += area;
    nation.provinces++;
  }
  map.nations.sort((a, b) => b.area - a.area);
  return features.map((f) => f.properties.id);
}
