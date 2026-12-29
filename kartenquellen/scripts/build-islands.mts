/** Offline coastline supplement. Political assignments are reviewed separately. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { geoArea, geoDistance } from "d3-geo";

const input = readFileSync(process.argv[2]);
assert.equal(createHash("sha256").update(input).digest("hex"), "239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255", "Use Natural Earth v5.1.2 countries");
type Polygon = number[][][];
const raw = JSON.parse(input.toString()) as { features: { properties: { ADM0_A3: string }; geometry: { type: string; coordinates: Polygon | Polygon[] } }[] };
const manifest = JSON.parse(readFileSync(new URL("./islands-1800.json", import.meta.url), "utf8")) as {
  id: string; name: string; nation: string; nationName: string; city: string; country: string; polygons?: number[]; history: string; sources: string[];
}[];
const places = JSON.parse(readFileSync(new URL("../public/data/ne_50m_populated_places.geojson", import.meta.url), "utf8")).features as {
  properties: { NAME: string; NAME_DE: string }; geometry: { coordinates: [number, number] };
}[];
const features = manifest.map(({ country, polygons, city, ...properties }) => {
  const source = raw.features.find((f) => f.properties.ADM0_A3 === country);
  assert(source, country);
  const all = (source.geometry.type === "Polygon" ? [source.geometry.coordinates] : source.geometry.coordinates) as Polygon[];
  const coordinates = (polygons ? polygons.map((i) => { assert(all[i], `${country}/${i}`); return all[i]; }) : all).map((polygon) => polygon.map((ring, i) => {
    const reversed = geoArea({ type: "Polygon", coordinates: [ring] }) > 2 * Math.PI;
    return (reversed === (i === 0) ? [...ring].reverse() : ring).map((point) => point.map((n) => Math.round(n * 1000) / 1000));
  }));
  const candidates = places.filter((f) => [f.properties.NAME, f.properties.NAME_DE].includes(city));
  const nearest = Math.min(...candidates.map((place) => Math.min(...coordinates.flat(2).map((p) => geoDistance(place.geometry.coordinates, p as [number, number]) * 6371))));
  assert(nearest < 10, `${city}: selected coastline is ${nearest} km away`);
  assert(properties.sources.length, `${city}: missing historical source`);
  assert(coordinates.every((poly) => poly.every((ring) => ring.length >= 4 && ring.every((p) => p.length === 2 && p.every(Number.isFinite)))));
  return { type: "Feature", properties: { ...properties, id: `p-island-${properties.id}` }, geometry: { type: "MultiPolygon", coordinates } };
});
assert.equal(new Set(features.map((f) => f.properties.id)).size, features.length);
const output = { type: "FeatureCollection", source: "Natural Earth v5.1.2 ne_10m_admin_0_countries (public domain); coastlines only, historical ownership from the cited references. Modern generalized coastlines are not a reconstruction of the shore in 1800.", sourceUrl: "https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_10m_admin_0_countries.geojson", features };
writeFileSync(new URL("../public/data/islands_1800.geojson", import.meta.url), JSON.stringify(output));
console.log(`Inselprovinzen mit Quellenbeleg: ${features.length}`);
