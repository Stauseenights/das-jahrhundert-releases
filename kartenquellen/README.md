# Karte von „Das Jahrhundert“

Aus diesen Dateien entsteht die Weltkarte des Spiels.

Die Grenzen um 1800 stammen aus [historical-basemaps](https://github.com/aourednik/historical-basemaps)
von André Ourednik. Herkunft und Änderungen stehen in [NOTICE.txt](public/data/NOTICE.txt).
Alles in diesem Ordner steht unter der [GPL-3.0](public/data/COPYING.txt), ausgenommen die gemeinfreien
Daten von [Natural Earth](https://www.naturalearthdata.com/).

## Karte bauen

Nötig ist Node.js 24.

```
npm ci
npm run build
```

Das schreibt `public/data/provinces.json` und `public/data/cities.json` neu. Der Zufall hat einen festen
Startwert, das Ergebnis ist also jedes Mal gleich.

## Dateien

| Datei | Inhalt |
|---|---|
| `public/data/world_1800.geojson` | Ausgangskarte, unverändert |
| `public/data/islands_1800.geojson` | ergänzte Inseln, Küsten aus Natural Earth |
| `public/data/ne_50m_populated_places.geojson` | Orte aus Natural Earth |
| `public/data/provinces.json`, `cities.json` | die fertigen Dateien, wie sie im Spiel liegen |
| `scripts/build-provinces.mts` | teilt die Gebiete in Provinzen |
| `scripts/build-cities.mts` | ordnet Orte den Provinzen zu |
| `scripts/build-islands.mts` | baut `islands_1800.geojson` aus `ne_10m_admin_0_countries.geojson` (Natural Earth 5.1.2, nicht enthalten, Pfad als Argument) |
