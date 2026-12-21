import test from 'node:test'
import assert from 'node:assert/strict'
import { matches, escape, article } from '../src/content.ts'
import { book, place } from '../src/schema.ts'
import { home, pan, zoomAt } from '../src/camera.ts'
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
