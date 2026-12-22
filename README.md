# Sunlit Atlas

An open-source 3D atlas for communities building worlds together. Explore the Bellwater Isles, follow a place into its history or orbit the fishing boats in Port Serein. Every place has a permanent link and a text edition.

![A 3D relief of the Bellwater Isles with marked regions and a place index](docs/bellwater.jpg)

## Run the sample

Use Node.js 24 and npm. The original meshes ship with this repository.

```sh
npm ci
npm run check
npm run build
npm start
```

Open [the map](http://localhost:3000), [Port Serein](http://localhost:3000/places/port-serein/?visit=1) or [the text edition](http://localhost:3000/?read=1). Drag to pan, pinch or scroll to zoom, and press **/** to search. **Home** resets the view. Hold the right mouse button and drag to rotate or tilt at any distance. In a district on a touchscreen, drag to orbit and use two fingers to pan.

## Help build a world

- [Propose an original city](https://github.com/euwer/sunlit-atlas/issues/new?template=city.yml) with a name, location and short story. No code needed.
- [Write a place or contribute art](CONTRIBUTING.md) · [Blender guide](docs/artists.md) · [Review process](GOVERNANCE.md)
- [Build another atlas](docs/engine.md) with its own credits and permissions. Keep other settings and their art outside this repository, including in issues.

## Publish the engine

Set `SITE_URL` to your public origin before building and serve `dist/` at the site root with directory indexes. Point `source` in your world manifest to the corresponding source of your deployed version, including any changes. Verify it from the visible **Source** link.

Our engine, example and editable art sources use [AGPL-3.0-only](LICENSE). Fonts, icons and libraries retain their own licenses. The build supplies their notices at `/credits.txt`.

[Source and development](https://github.com/euwer/sunlit-atlas)
