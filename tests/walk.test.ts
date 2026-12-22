import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { walkingKeys, walkStep } from '../src/walk.ts'

const space = new Box3(new Vector3(-80, -20, -80), new Vector3(80, 20, 80))
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b)
test('held movement is independent of key repeat, refresh rate and diagonal input', () => {
  for (const step of [10, 25, 50, 100]) {
    const keys = walkingKeys()
    keys.press('w', 0)
    keys.press('d', 0)
    const eye = new Vector3(0, 2, 0),
      aim = new Vector3(0, 2, -20)
    for (let ms = step; ms <= 1000; ms += step) {
      assert.equal(keys.press('w', ms), false)
      const delta = keys.take(ms)
      walkStep(eye, aim, space, delta.forward, delta.right)
    }
    near(eye.x, -eye.z)
    near(Math.hypot(eye.x, eye.z), 3.8)
    near(eye.distanceTo(aim), 20)
  }
})
test('input between frames is consumed exactly once, opposite keys cancel and blur clears motion', () => {
  const keys = walkingKeys()
  assert.equal(keys.press('q', 0), false)
  keys.press('s', 100)
  keys.release('s', 130)
  near(keys.take(150).forward, -0.03)
  near(keys.take(180).forward, 0)
  keys.press('a', 180)
  keys.press('d', 180)
  near(keys.take(240).right, 0)
  keys.release('d', 240)
  near(keys.take(260).right, -0.02)
  keys.clear()
  assert.equal(keys.active, false)
  near(keys.take(360).right, 0)
})
test('a steep pitch and a quarter turn keep forward and right motion level and reversible', () => {
  const eye = new Vector3(2, -6, 3),
    aim = new Vector3(7, 11, 3)
  const before = eye.clone(),
    target = aim.clone()
  walkStep(eye, aim, space, 0.1, 0)
  assert.ok(eye.x > before.x)
  near(eye.y, before.y)
  near(eye.z, before.z)
  walkStep(eye, aim, space, 0, 0.1)
  assert.ok(eye.z > before.z)
  near(aim.y, target.y)
  walkStep(eye, aim, space, -0.1, -0.1)
  near(eye.distanceTo(before), 0)
  near(aim.distanceTo(target), 0)
})
test('the eye slides along passage walls and never jumps back from a corrected wheel position', () => {
  const eye = new Vector3(79.9, 1, 0),
    aim = new Vector3(79.9, 1, -10)
  walkStep(eye, aim, space, 0.1, 0.1)
  near(eye.x, 80)
  assert.ok(eye.z < 0)
  near(eye.distanceTo(aim), 10)
  eye.x = aim.x = 81
  walkStep(eye, aim, space, 0, 0.1)
  near(eye.x, 81)
  walkStep(eye, aim, space, 0, -0.1)
  assert.ok(eye.x < 81 && eye.x > 80)
})

test('a same-frame tap produces just one short step', () => {
  const keys = walkingKeys()
  assert.equal(keys.pending, false)
  keys.press('w', 100)
  keys.release('w', 100)
  assert.equal(keys.active, false)
  assert.equal(keys.pending, true)
  near(keys.take(130).forward, 0.016)
  assert.equal(keys.pending, false)
})
