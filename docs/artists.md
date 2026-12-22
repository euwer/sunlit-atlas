# Build a district

Start with [a district proposal](https://github.com/euwer/sunlit-atlas/issues/new?template=district.yml). Name the city, describe one memorable view and sketch the space you need. A maintainer can handle the pull request.

## Example · Port Serein

![Port Serein with a fishing fleet, a stepped quay and striped lighthouse](port-serein.jpg)

Imagine arriving by boat at this sheltered fishing port. The lighthouse should be easy to pick out above the roofs. Try a simple arrangement of boxes for the quay and houses, then add a cylinder for the tower. Post an overhead view and a view from the water. Agree on the shoreline, street connections and scale before adding detail.

Use [Port Serein](../sample/assets/port-serein.glb) as a scale reference. Import it into a fresh Blender scene and inspect the base and silhouette. Its place ID is `port-serein`. The [coastal place data](../sample/places/coast.json) supplies its location. For a new district, choose a new ID with the maintainer and name your export after it.

## Export checklist

- [ ] Model each district in a separate scene in metres. In Blender, use Z up, put the ground at Z = 0 and centre the footprint on (0, 0, 0). Keep atlas coordinates out of the mesh.
- [ ] Apply rotation and scale. Check face normals and remove hidden geometry. Use simple materials or vertex colours. Textures are unnecessary.
- [ ] Select the district meshes and choose **File → Export → glTF 2.0**. Set **Format** to **glTF Binary (.glb)** and enable **Selected Objects**. Exclude lights, cameras and animation.
- [ ] Keep the standard **+Y Up** conversion for Three.js. Export once without any extra axis rotation. Meshopt compression is optional.
- [ ] Keep each district **under 75,000 triangles** and its GLB **under 3 MiB**. Count triangles after modifiers and triangulation. Check the exported file size.
- [ ] Reimport the GLB in a clean scene. Check scale, ground contact, colours and silhouette from above and at street level.

## Ask for a final review

Update the proposal with both views, triangle count, file size, export settings and a link to the GLB and editable source. List each artist's role and preferred credit. Include only original work you can share under [AGPL-3.0-only](../LICENSE).

For a pull request, put the GLB in `sample/assets/`, include its editable source or generator in `sample/models/` and record credits in [world.json](../sample/world.json). Follow the [contribution checks](../CONTRIBUTING.md#if-you-edit-files). Ask the reviewer to check the model in the atlas and confirm the credit before merging.
