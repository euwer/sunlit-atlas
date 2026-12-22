import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { layerBounds, rankLayer, refinementQueue } from '../src/refinement.ts'
import { modelStore } from '../src/model-stream.ts'

function bounds(size: number, x = 0) {
  return layerBounds({ preview: 'lod-town', min: [-size, 0, -size], max: [size, 20, size] }, x, 0, 0)
}
test('priority follows the viewed district from skyline to street', () => {
  const block = bounds(80)
  const coast = bounds(470)
  const aim = new Vector3()
  const rank = (layer: typeof block, radius: number, visible = true, own = true) =>
    rankLayer(layer, new Vector3(0, 10, radius), aim, visible, own, radius)
  assert.equal(rank(coast, 2600), Infinity)
  assert.ok(Number.isFinite(rank(coast, 1200)))
  assert.equal(rank(block, 1200), Infinity)
  assert.equal(rank(block, 450, false), Infinity)
  assert.ok(rank(block, 165) < rank(coast, 165))
  assert.ok(rank(block, 100) < rank(bounds(80, 120), 100))
  assert.ok(Number.isFinite(rank(block, 30, false)))
  assert.equal(rank(block, 30, false, false), Infinity)
})

test('district transforms also apply to remote and underground layer bounds', () => {
  const { box } = layerBounds(
    { preview: 'lod-basin', min: [-20, 0, 64], max: [95, 55, 99] },
    85,
    10,
    -37,
  )
  assert.deepEqual(box.min.toArray(), [65, -37, 54])
  assert.deepEqual(box.max.toArray(), [180, 18, 89])
})

test('rapid camera switches replace stale work without duplicating active transfers', async () => {
  const calls: string[] = []
  const completions: ((ok: boolean) => void)[] = []
  const queue = refinementQueue((id) => {
    calls.push(id)
    return new Promise((resolve) => completions.push(resolve))
  })
  queue.update(['port', 'port', 'mill', 'wall'])
  queue.update(['mill', 'port', 'tower', 'island'])
  assert.deepEqual(calls, ['port', 'mill'])
  completions.shift()!(true)
  await Promise.resolve()
  assert.deepEqual(calls, ['port', 'mill', 'tower'])
  queue.update([])
  completions.shift()!(false)
  completions.shift()!(true)
  await Promise.resolve()
  queue.update(['mill'])
  assert.equal(calls.length, 3)
  queue.retry()
  queue.update(['mill'])
  assert.deepEqual(calls, ['port', 'mill', 'tower', 'mill'])
  completions.shift()!(true)
})

test('dropping a retired preview preserves the original mesh cache', async () => {
  const load = modelStore(async (id) => ({ id }))
  const preview = await load('lod-port')
  const original = await load('port')
  load.release('lod-port')
  assert.equal(await load('port'), original)
  assert.notEqual(await load('lod-port'), preview)
})
