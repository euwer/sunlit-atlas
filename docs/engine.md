# Building an atlas

The default build reads [the sample](../sample). To develop another world, keep an independent sibling folder with its own terms. Copy the sample structure as a starting point, retaining attribution for any work you reuse.

```sh
export ATLAS_CONTENT=../my-world
npm run check
npm run build
node scripts/check.ts --site
npm start -- ../my-world/site
```

The other world's generated site lives in its own `site/` directory. Serve only that directory. Use a fresh output directory for a release so removed pages cannot survive. Set `private` to true for drafts. This disables indexing and sitemap generation. Enforce access through the host. A robots directive cannot control access.

## Content contract

[The schema](../src/schema.ts) is authoritative. [world.json](../sample/world.json) controls the title, source link, credits, notices, map framing, labels, sea names and district bookmarks. Each entry in `places/*.json` has a unique lowercase kebab ID. Use a parent's ID in `region`. Nested groups are supported. Add common spellings to `aliases`, cite evidence and use the ISO date of your last check. Document disagreements in `note`.

- `confirmed` means the source establishes the location. Use `inferred` when the placement follows from relationships and `interpretation` for an artist's decision.
- For `unknown` or `non-geographic` locations use `point: null`. Their pages and search results still work.
- Atlas coordinates are schematic. X increases east from −100 to 100 and Y increases north from −55 to 55. Elevation is Z in Blender. Conversion to glTF gives (east, height, −north). Sea level is zero. Districts use their own coordinates in metres.
- To add a visitable district, add a world manifest entry matching a mapped place, put its GLB in `assets/<id>.glb`, credit the artist and supply the editable model or generator. Width and height control the overview framing. Target sets the initial vertical focus. Stops are named camera targets in Blender coordinates. For a coastal model, the optional `water` object extends a flat sea beyond its edges. Set `level` just below your lowest water vertex and `color` to the outer water color in six-digit hex notation.

## Continuous city surveys

For a compact harbor or connected districts, add `survey` to the manifest. Set `meters` to metres per map unit and `range` to the camera distance in metres at the overview. The grid and optional `groves.glb` use map units. Each district and its optional `approach` model use local metres. The district anchor maps to (east × meters, north × meters, base) in Blender. Fit the terrain around those foundations.

One district supplies the shared `canal`. The two pools meet along `divide` in global northing metres. The lower surface is at zero and the upper surface is at `level`. Give the four `spray` entries as [east, north, radius] for the outlets. Use a single world origin for these global values.

A survey loads the shared architecture once, keeps it resident and moves one perspective camera through the region. Use the wheel or pinch on a map marker, then continue zooming. Right-drag to tilt and rotate at any scale. Left-drag to pan. The wheel follows the surface under the pointer. The camera reads a single depth sample from the displayed frame and holds that point through a zoom gesture. If the pointer sees only sky, the camera uses its current focal plane. At street exits and the edge of the map, clearance and world framing take priority. Pull back to see the region. At close range, use the selector for points of interest. For input and continuity checks, serve the survey and run `npm run test:zoom`. The test exercises zoom, layer retention, touch and a failed mesh request. Its timing samples measure input to camera update, not completed GPU frames.

For a wider chart, set `survey.continent` with its own `meters` and an `origin` pair in chart units. The local terrain is centered there. District anchors, labels and places use chart coordinates. Multiply each anchor's offset from the origin by the continental metres per unit to find its position in the local scene. Include `continent.glb`, `continent-detail.glb`, `continent-field.png`, `continent-pigment.webp` and `paint.webp` in the asset directory. The sky occupies the upper half of the paint texture. Stone, roof, metal and grain tiles fill the lower half. Each district may add an `extensions` list of extra model IDs at its anchor. A stop may set `camera` to [distance in metres, downward tilt in radians, bearing in radians]. For a district overview use `overview` with `camera` and an east/north `offset` pair in metres. A stop with `track` set to the model ID of a flying vessel follows the first matching vessel. Pan to release tracking. A stop can also name a `place` ID to offer a direct 3D visit from that entry, even without a separate world pin.

The continental survey stops at the fitted world overview. Right-drag can rotate the map at any distance. At a radius below 70 m you can look up by 9 degrees. The lower limit moves smoothly to the skyline by 185 m, then to about 37 degrees below the horizon at 31.2 km. This limit applies during animated travel, zoom, touch orbit and perspective changes. Panning opens gradually as you zoom closer. Use the 4K control to render a 16∶9 view at 3840 × 2160 during motion and at rest. Other aspect ratios keep their framing, subject to a 12 megapixel budget and device texture limits. Hardware desktop renderers with support for 4096 pixel textures default to this mode. Touch and software renderers start in Auto. The preference is saved locally when available. Auto also keeps a fixed resolution as the camera moves.

Districts that occupy the same point on the world map can have different physical locations within the local survey. Use `siteOffset` as an [east, north] displacement in metres. The shared label stays at its chart location until the district markers separate. The viewpoint menu lists the connected districts and the camera passes over the rooftops when traveling between them.

For a district built below sea level, sculpt the cavity in the local terrain. Supply a `hollow` object with `halfSize` as the two half-widths of the dry opening in metres and `rim` as the height above its local base. Place its edges inside solid rock. This keeps water out of the excavation, frames the central passage and enables lighting from overhead apertures and colored glass. Precompute static occlusion and light reflected from nearby surfaces in the mesh vertex colors. The renderer uses the same baked detail at every camera angle, including while moving.

A sheltered street supports a steeper upward view. Left drag moves across the screen plane at walking height. Reversing the wheel pulls the camera away immediately, including beside walls. Use an optional `vents` list of local `[east, north, height]` triples to place rising steam above outlets. The steam follows the same clock as the water and traffic.

Extend a hollow with optional `passages` for connected gorges. Each passage uses a local `center` and `halfSize` in east and north metres, an interior `clearance` pair for the camera, and a `rim` height. Set `ceiling` to constrain the camera under a low roof. The openings also mask water in both basins. For a warm pool of light, supply `hollow.lamps` as a list of [east, north, elevation, radius] values in local metres.

An optional district `clearance` grid sets minimum camera heights above sea level when orbiting tall buildings. Set `step` in metres, `columns` to the row width and `heights` to a flat array in row order. Use the physical district anchor as the center. Each row runs west to east, starting in the south. The outer five sample intervals ease the camera back to its ordinary orbit. The exact starting view of a stop is preserved until the user turns it.

Two optional WebP data maps extend a continental survey. `assets/finish.webp` is a two-by-two atlas of building surfaces. Use stone and slate across the top and metal and glazed panels across the bottom. Keep the edges clean for mirrored repeats. The older paint sheet remains the fallback. `assets/biomes.webp` covers the chart from west to east with north at the top. Red controls forest cover. Green supplies local light and blue controls warm and cool pigment variation. Green and blue are neutral at 0.5. Both files are loaded as data with mipmaps.

Use a `traffic` array for vessels. Each entry supplies a shared `model` ID, a global `center` in metres including the water level, turn `radius`, `straight` length, `speed` in metres per second, `count`, hull `length`, uniform `scale` and `phase` in laps. Orient bows along local north. The path consists of two straights parallel to north and two semicircles. Zero speed moors the vessel. For a circular airship route, set `flight` to true. Use `angle` for the starting heading in radians and `phase` for lap spacing. Model along the negative X axis for a broadside asset or along positive Blender Y for a lengthwise asset. For a spinning part, store its Blender-space pivot as a three-number `hub` array and its signed speed as `rpm` in the glTF node extras. Rotation is about the east axis. Motion pauses on hidden tabs and follows the operating system's reduced motion preference.

An optional `illustrations` array maps place IDs to equally sized 2:1 panels stacked vertically in `assets/chapters.webp`. Other entries inherit their parent's panel. In a label, `crest` accepts a single SVG path in a centered 40-unit square. Use rights-cleared original artwork only.

## Illustrated guides

An optional `assets/guide/guide.json` supplies an index of `champions`, a `regions` object keyed by place ID, a `places` object of illustration lists, and a `credit` line. The schema in [scripts/guide.ts](../scripts/guide.ts) specifies each record. Store rights-cleared artwork under `assets/guide/art` and portraits under `assets/guide/champions`. The builder copies only referenced images. Link each item to its HTTPS source. A region can include local facts, portraits, chapters with slides, and shortcuts to the cameras of its district. Use a stop's URL slug as an illustration key for a distinct view, or the place ID to share a cover. Origins and credits stay available in the gallery. An illustration's optional `detail` contains horizontal and vertical focus percentages and a zoom multiplier from 1 to 5. Use `viewpointOnly` to show a camera in the views list, separate from named places. Set `previousSlug` when renaming a stop to keep the previous direct link working.

The build packs portraits into WebP strips and generates compact panel images. The gallery keeps its full-resolution sources. Each guide image has a content-derived filename. When hosting on another server, allow long-lived private caching for these filenames and revalidate the HTML, scripts and `world.json`. The built-in server does this automatically.

On desktop and mobile, the atlas warms regional portraits, covers and chapter cards two at a time after the map opens. Hovering over a region, touching it or focusing its link prioritizes the first images. The background queue pauses in hidden tabs and skips connections reporting data saver or 2G. Opening a region does not require the city meshes. Once the first frame is available, a survey warms one full-resolution mesh at a time. This includes decompression, and the renderer retains the decoded models. Input, high-priority panel imagery, hidden tabs, data saver and slow connections take priority over background work. Visiting a district immediately joins or promotes existing requests. If downloads are still in progress, an early visit can still take time.

After building, `npm run offline` bundles the models, text, interface, fonts and attribution into a single HTML file beside the generated site. Keep review files private when the content requires it. On a browser that restricts local HTML, use the loopback server instead.

## Geometry and tests

The survey build adds a content revision to each GLB request and writes a matching precompressed gzip file. The built-in server gives these responses a private, immutable one-year lifetime. On a static host keep the revision query in the cache key. The offline pack embeds the original GLBs. The detailed land meshes replace the initial terrain once loaded and stay available at every zoom level. Spatial tiles share their geometry and allow the renderer to skip parts outside the camera.

In a standalone atlas, the runtime loads `relief.glb` first. Larger displays request `detail.glb` on zoom. Optional `landmarks.glb` and `groves.glb` layers stream separately. Narrow displays keep the smaller terrain and defer vegetation until closer views. Districts load on visit. Models use vertex colors and Meshopt. A compressed PNG supplies the shoreline and relief lookup. No remote texture or font service is needed.

| File | Triangle limit | File limit |
| --- | ---: | ---: |
| Overview | 350,000 | 5 MiB |
| Full terrain | 1,250,000 | 15 MiB |
| Each detail layer | 190,000 | 5 MiB |
| Standalone district | under 75,000 | under 3 MiB |
| Integrated survey district | 175,000 | 4 MiB |
| Survey extension | 165,000 | 4 MiB |
| Survey approach | 108,000 | 3 MiB |

`npm run check` checks types, tests, references, terrain data, transformed bounds and decoded GLBs. After building, `node scripts/check.ts --site` verifies local page links, modules, static assets and the public sitemap. Check external evidence separately. The repository has no registration or deployment step.

With the server running, run `npm run smoke` in a second terminal. Set `CHROMIUM` if Chromium is outside `/usr/bin/chromium`, and `TEST_URL` to override the default origin without a trailing slash. The smoke suite expects a world with at least one district. It uses software WebGL, checks the initial resource transfer against a 4.5 MB budget, measures a sequence of short pans and tests touch, keyboard, history, basic WCAG rules, no JavaScript and no WebGL. Check longer pans, zoom and orbit on target devices before release. Browser timing varies with hardware.

## Rebuilding the original meshes

Use Blender 5.3 with its bundled NumPy. In a fresh checkout after `npm ci`, run the commands below from the repository root. The helper uses fresh Blender scenes and writes intermediates into ignored `build/`. The field script uses Python with NumPy, SciPy and Pillow. Never run contributed Python without reviewing it.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/export_sample.py
python3 scripts/field.py build/grid.npz sample/assets/field.png
npm run pack-model -- build/terrain.glb sample/assets/relief.glb 0.48
npm run pack-model -- build/terrain.glb sample/assets/detail.glb
npm run pack-model -- build/port.glb sample/assets/port-serein.glb
npm run check
```

For manual district exports see [the Blender checklist](artists.md).
