# Contribute to Sunlit Atlas

A city can start with one sentence about the people who live there. You can take part entirely through GitHub Issues.

| I want to… | Start here |
| --- | --- |
| Put a city on the map | [Propose a city](https://github.com/euwer/sunlit-atlas/issues/new?template=city.yml) |
| Write a story or fix a detail | [Propose lore](https://github.com/euwer/sunlit-atlas/issues/new?template=lore.yml) |
| Model a district | [Offer district art](https://github.com/euwer/sunlit-atlas/issues/new?template=district.yml) · [Artist guide](docs/artists.md) |

Search [open proposals](https://github.com/euwer/sunlit-atlas/issues) first. If someone has started your idea, join the discussion there. If a form is unavailable, open a plain issue with the same details.

## From idea to map

1. Give the city a name, describe the setting and tell us what a visitor would notice. A landmark helps an artist get started. For example, “A sheltered fishing port where crews steer home by the lighthouse on the headland.”
2. A maintainer checks for overlaps and helps pick a spot. If you know the coordinates, map **x** increases east from −100 to 100 and **y** increases north from −55 to 55.
3. Once the idea fits, you or a volunteer can prepare a pull request. The maintainer can handle the files if you prefer. Check the wording, placement and credit in the review thread.

## If you edit files

Fork the repository and work on a branch. Keep each change focused. For the coastal example, follow the existing entries in [coast.json](sample/places/coast.json) and record credits in [world.json](sample/world.json). Choose a unique, stable ID like `port-serein`. Keep world-specific content in `sample/`.

Follow the [README](README.md) to set up the project. Run `npm run check` and `npm run build`. For map changes, open the place, read the entry and check its position against nearby features. Include a preview for visual changes. Link the proposal and report any checks you could not run.

## Permission and credit

Submit your own original work under [AGPL-3.0-only](LICENSE). Include editable sources for art and permission from every co-creator. Keep third-party worlds, copied maps, game files and borrowed artwork out of this public repository, including issues and previews.

Give the public credit you want for each role. You can request anonymous credit in the atlas. GitHub still shows your account on public posts. See [how reviews and decisions work](GOVERNANCE.md).
