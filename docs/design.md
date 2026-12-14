# Architecture

Kent Atlas is a browser application with a small Express backend. MapLibre renders the world map and Three.js renders the generated scene. Vite builds the browser bundle.

| Stage | Responsibility |
| --- | --- |
| **Selection** | Normalize the user’s geographic rectangle, compute its spherical area, and enforce the active plan’s bounds. |
| **Source data** | Fetch vector tiles and elevation samples, clip features to the rectangle, and transform them into scene coordinates. |
| **Generation** | Produce terrain, buildings, road networks, bridge profiles, shorelines, water and vegetation. Fictional maps use a seeded generator. |
| **Preview** | Fit the camera to the model, expose layer visibility, and provide perspective and top views. |
| **Export** | Write the visible layers to a GLB or render the current view to PNG. Real-world GLBs include geographic metadata. |
| **Projects** | Save map settings, generated models and portable backups in the user's browser. |

The server verifies owner access independently of the UI. The optional Model Studio endpoint turns model prompts into validated geometry recipes. See the [README](../README.md#model-generation-beta) for configuration.
