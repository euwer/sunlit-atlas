import test from 'node:test'
import assert from 'node:assert/strict'
import { matches, escape, article } from '../src/content.ts'
import { book, place } from '../src/schema.ts'
import {
  home,
  pan,
  zoomAt,
  minimumPitch,
  passageReach,
  passageAt,
  streetReach,
  roofHeight,
  surveyDensity,
} from '../src/camera.ts'
import { readWorld } from '../scripts/world.ts'

const world = readWorld()
const p = world.places[0]
test('disallow duplicate and broken references', () => {
  assert.throws(() => book.parse({ ...world, places: [...world.places, p] }))
  assert.throws(() =>
    book.parse({ ...world, places: [{ ...p, region: p.id }, ...world.places.slice(1)] }),
  )
  assert.throws(() =>
    book.parse({ ...world, places: [{ ...p, region: 'missing-parent' }, ...world.places.slice(1)] }),
  )
})
test('unlocated entries remain searchable without points', () => {
  const entry = place.parse({ ...p, point: null, placement: 'unknown', aliases: ['Côte-d’Or'] })
  assert.throws(() => place.parse({ ...entry, point: [0, 0] }))
  assert.equal(matches([entry], 'cote dor', '').length, 1)
  assert.match(article(world, entry), /no map pin/)
  assert.equal(escape('<i>"&'), '&lt;i&gt;&quot;&amp;')
})
test('zoom retains the point under the cursor', () => {
  const v = home(world)
  for (const yaw of [0, 0.5, 1.3]) {
    v.yaw = yaw
    const before = { ...v }
    pan(before, -100, 30, v.zoom * 5)
    zoomAt(v, 1.5, 100, -30, 5, 18)
    const after = { ...v }
    pan(after, -100, 30, v.zoom * 5)
    assert(Math.hypot(before.x - after.x, before.y - after.y) < 1e-6)
  }
})

test('survey resolves fine detail on 1x displays and keeps display density within attachment limits', () => {
  assert.equal(surveyDensity(1280, 800, 1, 8192, false, false), 1.75)
  assert.equal(surveyDensity(1280, 800, 1, 8192, true, false), 1.25)
  assert.equal(surveyDensity(390, 844, 3, 8192, false, true), 3)
  assert(surveyDensity(3840, 2160, 1, 8192, false, false) >= 1)
  assert(surveyDensity(1280, 800, 2, 2048, false, false) * 1280 <= 2048)
})
test('a 3D stop can illustrate an entry with no chart location', () => {
  const district = world.districts[0]
  const stop = { name: 'Upper quay', point: [0, 0, 1] as [number, number, number], place: p.id }
  const entry = { ...p, point: null }
  const located = {
    ...world,
    survey: { meters: 10, range: 300 },
    districts: [{ ...district, stops: [stop] }],
  }
  assert.match(article(located, entry), /data-view="upper-quay"/)
  assert.doesNotMatch(article(located, entry, false), /data-view=/)
  const bad = { ...district, stops: [{ ...stop, place: 'missing-harbor' }] }
  assert.throws(() => book.parse({ ...world, districts: [bad] }), /Unknown viewpoint place/)
})

test('a passage can frame the skyline and place steam at surveyed elevations', () => {
  const district = {
    ...world.districts[0],
    hollow: { halfSize: [20, 70], rim: 50 },
    vents: [
      [4, 10, 0.6],
      [-3, 5, 0.7],
    ],
    overview: { offset: [0, -4], camera: [30, -0.07, 0] },
  }
  const result = book.parse({ ...world, districts: [district] })
  assert.deepEqual(result.districts[0].vents, district.vents)
  assert.deepEqual(result.districts[0].overview, district.overview)
  for (const bad of [{ vents: [[2, 4]] }, { overview: { offset: [0, 0], camera: [12, -1.6, 0] } }])
    assert.throws(() => book.parse({ ...world, districts: [{ ...district, ...bad }] }))
})

test('4K mode preserves aspect ratio and respects texture size and pixel budget', () => {
  for (const [width, height] of [
    [960, 540],
    [1280, 720],
    [1920, 1080],
    [3840, 2160],
    [540, 960],
  ]) {
    const ratio = surveyDensity(width, height, 1, 8192, true, false, true)
    assert.equal(Math.max(width, height) * ratio, 3840)
    assert.equal(Math.min(width, height) * ratio, 2160)
  }
  assert(surveyDensity(1280, 720, 1, 2048, false, true, true) * 1280 <= 2048)
  const square = surveyDensity(1440, 1440, 1, 8192, false, false, true)
  assert((1440 * square) ** 2 <= 12000001)
})

test('pitch limit grows continuously with distance, preserving close skyline views', () => {
  for (const near of [27, 48, 70]) assert.equal(minimumPitch(near), -0.157)
  assert(minimumPitch(120) < 0)
  assert.equal(minimumPitch(185), 0.005)
  for (const horizon of [4600, 7000, 12500, 29600, 47000]) assert(minimumPitch(horizon) > 0.46)
  assert(minimumPitch(28500) > 0.63)
  assert(minimumPitch(28500) < 0.66)
  assert(minimumPitch(6167) > 0.49 && minimumPitch(6167) < 0.51)
  assert(minimumPitch(300) < 0.28)
  assert(minimumPitch(1073) < 0.599)
  for (let r = 25; r < 75000; r *= 1.005) {
    const delta = minimumPitch(r * 1.005) - minimumPitch(r)
    assert(delta >= 0 && delta < 0.003)
  }
})

test('street orbit follows the view ray inside a narrow passage in every direction', () => {
  assert.equal(passageReach(0, 0, 0, -29, 4.35, 34, 24), 1)
  for (let degree = 0; degree < 360; degree++) {
    const a = (degree * Math.PI) / 180
    const dx = Math.cos(a) * 38,
      dy = Math.sin(a) * 38
    const reach = passageReach(-1, 4, dx, dy, 4.35, 34, 24)
    assert(reach > 0 && reach <= 1)
    assert(Math.abs(-1 + dx * reach) <= 4.351)
    assert(4 + dy * reach >= -34.001 && 4 + dy * reach <= 24.001)
  }
})

test('passage selection follows the clear space through a junction and leaves the outer quay free', () => {
  const cut: NonNullable<Parameters<typeof passageAt>[0]> = {
    halfSize: [35, 40],
    rim: 96,
    passages: [
      { center: [0, -60], halfSize: [18, 35], clearance: [3, 30], rim: 87 },
      { center: [0, -60], halfSize: [16, 5], clearance: [12, 2], rim: 87, ceiling: 5 },
    ],
  }
  assert.equal(passageAt(cut, 0, -60), cut.passages![0])
  assert.equal(passageAt(cut, 9, -59), cut.passages![1])
  assert.equal(passageAt(cut, 2, -82), cut.passages![0])
  assert.equal(passageAt(cut, 24, -65), undefined)
  assert.equal(passageAt(undefined, 0, 0), undefined)
})

test('roof clearance follows the physical anchor with a continuous edge', () => {
  const grid = { columns: 15, step: 3, heights: Array.from({ length: 225 }, (_, i) => i) }
  assert.equal(roofHeight(grid, 0, 0), 112)
  assert.equal(roofHeight(grid, 1.5, 1.5), 120)
  assert.equal(roofHeight(grid, 0, -3), 97)
  assert.equal(roofHeight(grid, 21, 0), 0)
  assert.equal(roofHeight(grid, 1200, 0), 0)
  assert(roofHeight(grid, 18, 0) > 0 && roofHeight(grid, 18, 0) < roofHeight(grid, 15, 0))
})

test('wheel input always dollies toward the subject through a constrained orbit', () => {
  for (let angle = 0; angle < 360; angle++) {
    const a = (angle * Math.PI) / 180
    let last = Infinity
    for (let r = 34; r >= 12; r -= 0.5) {
      const d = r * streetReach(0, 0, r * Math.sin(a), r * Math.cos(a), r, 4.35, 34, 24)
      assert(d < last && d > 1.5)
      last = d
    }
  }
})
