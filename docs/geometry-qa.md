# Geometry audit

The scene generator checks how roads, water, terrain, bridges, tunnels and buildings fit together. Source geometry can omit widths, heights and structural measurements. The audit records those uncertain cases for review.

| Geometry risk | Generation rule | Verification |
| --- | --- | --- |
| Overlapping asphalt or lane markings at junctions | Generate a single same-grade asphalt area and suppress internal markings. | Check junction coverage, the number of intersected surfaces and clearance between markings. |
| Parallel carriageways or ramps extending onto shorelines | Preserve direction and mapped widths. Clip surface roads at water unless the source identifies a crossing. | Check medians, carriageway boundaries, shorelines and road continuity. |
| Flickering surfaces where terrain and water meet | Keep one elevation reference, cut the shoreline and use a logarithmic depth buffer. | Sample road, terrain and water on both sides of the shore. |
| Solid areas blocking a bridge deck | Classify source structures separately from buildings and measure clearance against the road corridor. | Compare bridge profiles with building footprints and tag unresolved conflicts. |
| Bridge rails, supports and deck disagreeing | Derive each bridge component from the same resolved profile. | Check the approach gradient, deck coverage and clearance below the deck. |
| Missing or buried tunnel ramps | Preserve underground topology. Generate an exposed portal only where slope, alignment and free space support it. | Verify connected ends and report unresolved tunnel entrances. |

```mermaid
flowchart LR
  A[Map and elevation data] --> B[Feature classes and corridor topology]
  B --> C[Terrain and shoreline]
  B --> D[Road geometry and structure profiles]
  C --> D
  D --> E[Scene geometry]
  E --> F[Geometry checks]
  F --> G[Preview and export]
  F --> H[Issue reports and regression cases]
```

Run `npm run qa:scene -- bosphorus fuhd xmax` to inspect the construction results. Other inputs include `istanbul`, `seattle`, and custom `west,south,east,north` bounds. The report links local measurements to the WGS84 origin and includes finding codes such as `bridge-clearance-review` and `bridge-approach-grade-review`.
