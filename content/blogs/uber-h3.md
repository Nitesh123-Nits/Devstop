---
tldr: Uber needed to analyse and optimise a marketplace that is fundamentally geographic — supply, demand and pricing by location. City boundaries and square grids were poor units, so Uber built **H3**, a **hierarchical hexagonal grid** covering the globe at 16 resolutions. Hexagons have uniform neighbour distances, making smoothing, aggregation and movement analysis simpler. Open-sourced in 2018, H3 is now used across mobility, logistics and analytics.
---

## The problem

Dynamic pricing, dispatch and forecasting all need to answer questions like "what's the demand in this area right now?" Choosing the **area** is hard:

- **Administrative areas** (cities, postal codes) vary wildly in size and change over time.
- **Square grids** are simple, but a square has two kinds of neighbours: 4 sharing an edge and 4 sharing only a corner, at different distances. Movement and smoothing calculations become direction-dependent.
- **Latitude/longitude cells** distort heavily near the poles.

## Why hexagons

- Every hexagon has **six neighbours, all at the same distance** from its centre. "Neighbours within k steps" (**k-rings**) approximate circles well.
- Movement between cells is uniform in every direction — useful for modelling how drivers and riders move.
- Hexagons tile the plane with minimal edge effects for gradient and smoothing operations.

```mermaid
flowchart LR
    LL["lat, lng"] -->|"geoToH3(res)"| C["H3 cell index (64-bit)"]
    C --> K["k-ring neighbours<br/>(uniform distance)"]
    C --> P["parent cell (coarser res)"]
    C --> CH["children (finer res)"]
    K & P & CH --> A["Aggregate supply, demand, ETA, surge"]
```

## How H3 works

- The globe is projected onto an **icosahedron** (20 triangular faces), and each face is tiled with hexagons. To close the surface, each resolution includes **12 pentagons** placed at icosahedron vertices (mostly over oceans).
- **16 resolutions** (0–15): from cells around a million square kilometres down to well under a square metre. Each finer resolution subdivides cells with an **aperture of 7** (each cell has about seven children).
- Children don't nest perfectly inside parents (hexagons can't be subdivided exactly into smaller hexagons), but the hierarchy is close enough for aggregation and fast approximate containment.
- Each cell is a **64-bit integer** index — compact, sortable, joinable in databases and good as a key in maps, Kafka topics and caches.

> [!TIP] Turn geometry into keys
> Converting coordinates to discrete cell IDs turns spatial problems into ordinary key-value problems: group by cell, join on cell, cache by cell, partition by cell.

## Uses at Uber

- **Dynamic pricing:** compute supply/demand ratios per cell and smooth across k-rings to avoid sharp price boundaries.
- **Dispatch and ETAs:** find nearby drivers by searching neighbouring cells.
- **Forecasting and analytics:** time series per cell at an appropriate resolution; roll up to parents for city-level views.
- **Visualisation:** hex maps of marketplace health.

## Lessons for your systems

1. **Geospatial indexing options:** H3 (hexagons), **Geohash** (base-32 string prefixes over rectangles), **S2** (Google's hierarchical squares on a cube), quadtrees/R-trees in PostGIS. Choose by query type.
2. **"Find nearby" at scale:** index entities by cell, query the cell plus its k-ring, then filter by exact distance.
3. **Partitioning by location:** cells make good shard/partition keys for location-heavy workloads (beware hot cells in dense downtowns).
4. **Java:** `com.uber:h3` bindings; Redis has GEO commands (geohash-based); PostGIS/H3 extensions for Postgres.

> [!INTERVIEW]
> - *Design "find nearby drivers".* Discretise locations (H3/geohash), index by cell in Redis/memory, search k-rings, update frequently, partition by region.
> - *Why hexagons over squares?* Uniform neighbour distance, better circle approximation, direction-independent movement.
> - *Geohash vs H3 vs S2?* String-prefix rectangles vs hexagons vs hierarchical cube-face squares; trade-offs in distortion and neighbour queries.
