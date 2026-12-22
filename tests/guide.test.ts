import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { loadGuide } from '../scripts/guide.ts'
import { firstPanelImages } from '../src/guide-cache.ts'

test('region panels share a versioned strip and preserve original gallery bytes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-guide-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const dest = join(dir, 'output')
  mkdirSync(join(dir, 'champions'))
  mkdirSync(join(dir, 'art'))
  const source = 'https://example.com/'
  const tile = (background: string) =>
    sharp({ create: { width: 128, height: 128, channels: 3, background } })
      .png()
      .toBuffer()
  const portraits = ['red', 'green', 'blue'].map((id) => ({
    id,
    name: id,
    title: id,
    source,
    image: 'champions/' + id + '.png',
  }))
  for (const person of portraits) writeFileSync(join(dir, person.image), await tile(person.id))
  const original = await tile('lavender')
  const cover = 'art/bay.png'
  writeFileSync(join(dir, cover), original)
  const plate = { id: 'bay', title: 'Bay', image: cover, source }
  const bay = {
    ...plate,
    name: 'Bay',
    facts: [],
    champions: portraits,
    sections: [{ ...plate, subtitle: 'The shore', slides: [plate] }],
  }
  writeFileSync(
    join(dir, 'guide.json'),
    JSON.stringify({
      regions: { bay },
      champions: [...portraits].reverse(),
      places: {},
    }),
  )
  const first = (await loadGuide(dir, dest))!
  const { champions, sections } = first.regions.bay
  assert.deepEqual(
    champions.map((c) => c.position),
    [0, 50, 100],
  )
  assert.deepEqual(first.champions, [...champions].reverse())
  assert.equal(new Set(champions.map((c) => c.image)).size, 1)
  const image = champions[0].image
  assert.deepEqual(firstPanelImages(first.regions.bay), [image, first.regions.bay.image])
  assert.match(image, /^champions\/[a-f0-9]{24}\.webp$/)
  const strip = await sharp(join(dest, image)).metadata()
  assert.equal(strip.width, 3 * strip.height!)
  assert.deepEqual(readFileSync(join(dest, sections[0].slides[0].image)), original)
  writeFileSync(join(dir, portraits[1].image), await tile('yellow'))
  const second = (await loadGuide(dir, dest))!
  assert.notEqual(second.champions[0].image, image)
  assert.equal(second.regions.bay.image, first.regions.bay.image)
})
