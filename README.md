# Kent Atlas — 3D City & Terrain Map Generator

**Draw an area on the world map. Explore it in 3D. Export the scene to GLB.**

[Download ZIP](https://github.com/anil7x/kent-atlas/archive/refs/heads/main.zip) ? [Quick start](#quick-start) · [How to use it](#how-to-use-it) · [Example gallery](#example-gallery) · [Download examples](#download-examples) · [License](#license)

![Kent Atlas cover showing the fictional harbor scene, high-rise buildings and bridges](docs/media/kent-atlas-cover.jpg)

Kent Atlas turns real geographic selections into metre-scale 3D scenes with terrain, buildings, roads, bridges, water, and vegetation. Open a shared selection, build a fictional city from a seed, or bring the exported glTF Binary file into Blender.

**v0.190** · **MapLibre GL JS** · **Three.js** · **Node.js** · **PolyForm Noncommercial 1.0.0**

## Quick start

Requires Node.js 20.19+ or 22.12+ and a WebGL-capable browser. The world map and real-world scene generation fetch tiles over the internet.

```sh
git clone https://github.com/anil7x/kent-atlas.git
cd kent-atlas
npm ci
npm run build
npm start
```

Open [Kent Atlas locally](http://127.0.0.1:4173/). For development, run `npm run dev` in a second terminal while the server is running.

## How to use it

| Task | Steps |
| --- | --- |
| **Select a real place** | Open **Start**, choose **Draw area**, then drag a rectangle or click two corners. The sidebar shows its area in km². **Focus selection** returns to it after panning. |
| **Share a selection** | Select a real-world rectangle and use the link icon in the map controls. The URL restores the coordinates and camera framing. Each visitor uses their own scene settings. |
| **Build and inspect the scene** | Set map detail, resolution, and 3D quality, then select **Create 3D scene**. Orbit and zoom around the model, or switch to top view. Use the Layers menu to show and hide geometry. |
| **Export the scene** | Choose **Download GLB** for geometry and materials, or **Render PNG** for the current view. In Blender, import the GLB through **File → Import → glTF 2.0**. |
| **Design a fictional map** | Open **Random map**, choose an area and landscape type, and generate a city, coastline, mountain region, or forest. |
| **Save and move projects** | Use the bookmark in the workspace to save a map. **My projects** opens saved selections and models, and its backup controls move your library to another browser. |
| **Generate a single model** | Open **Generate a model** from the main menu, describe the object and its size, then create and inspect the model. The beta requires a configured model engine. |

### Model generation beta

The beta calls a JSON-schema-capable chat completions endpoint to generate a model recipe. Configure `ATLAS_PROP_ENGINE` with your endpoint and `ATLAS_PROP_API_KEY` if it requires authentication. The default endpoint is `http://127.0.0.1:4175/v1/chat/completions`. World maps and fictional scenes work independently of the model engine.

The Standard tier supports selections up to **25 km²**. Additional quality options depend on the active area plan. Owner access uses a server-side credential file at `.local/owner.json`.

## Example gallery

### Select a real area in Istanbul

The map selection covers **6.58 km²** around Istanbul’s Historic Peninsula and the Golden Horn. [Open the selection in the local app](http://127.0.0.1:4173/?alan=28.9688%2C41.0045%2C28.9976%2C41.029).

![World map workspace in English with a 6.58 square kilometre selection in Istanbul](docs/media/select-an-area.jpg)

### Model a Bosphorus crossing

A **2.27 km²** scene of the 15 July Martyrs Bridge and its approaches, generated from a real map area. [Open the Bosphorus example in the local app](http://127.0.0.1:4173/?ornek=bogaz).

![Three-dimensional view of the Bosphorus crossing, with approach roads, terrain and water](docs/media/bosphorus.jpg)

### Generate a fictional harbor city

A **5 km²** procedural harbor with waterfront towers, neighborhoods and bridges. [Open the fictional harbor in the local app](http://127.0.0.1:4173/?ornek=korfez).

![Procedurally generated harbor with a dense skyline on both sides of a waterway](docs/media/fictional-harbor.jpg)

### Generate a building with Model Studio

Example apartment model with recessed glazing, balconies and rooftop equipment.

![Model Studio output showing a detailed apartment building with multiple balconies](docs/media/apartment-model.png)

## Download examples

| Example | File | What it contains |
| --- | --- | --- |
| **Fictional harbor city** | [Harbor city GLB](docs/examples/harbor-city.glb) | Buildings, terrain, river crossings and street networks from a generated 5 km² scene. |
| **Apartment building** | [Apartment model GLB](docs/examples/apartment-building.glb) | A single metre-scale model from the generation beta. |

## Map data and export

Kent Atlas reads OpenStreetMap-derived vector tiles through OpenFreeMap and OpenMapTiles and samples Mapzen Terrain Tiles for elevation. Feature geometry and heights depend on source coverage and the selected detail level. Vegetation and some facade, roof, bridge, and tunnel details are modeled estimates.

Real-world GLBs contain the WGS84 bounds and scene origin in metadata. Units are metres, X points east, Y points up, and negative Z points north. The export includes visible scene layers.

- [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright)
- [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
- [Architecture](docs/design.md) · [Geometry audit](docs/geometry-qa.md) · [Changelog](CHANGELOG.md)

## Verification

```sh
npm test
npm run qa:scene -- bosphorus fuhd xmax
```

The geometry audit exercises real-world tiles, and the unit suite checks geographic bounds, road and building geometry, terrain, project backups, and model recipes. A separate browser suite can run against a local server with Chrome, Playwright and an owner test configuration.

## License

Kent Atlas is available under the [PolyForm Noncommercial License 1.0.0](LICENSE). You can download, use, modify and redistribute it for permitted noncommercial purposes. Selling copies or using the project commercially requires separate permission. When distributing a copy or modified version, include the license terms or their URL and retain the [required author credit and repository link](NOTICE) unchanged. Third-party map data and dependencies are governed by their respective terms.

Created by **Anil Cakir** ([anil7x](https://github.com/anil7x)).
