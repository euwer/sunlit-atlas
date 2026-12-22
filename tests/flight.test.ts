import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { flightPose } from '../src/traffic.ts'
import type { TrafficPath } from '../src/traffic.ts'

const path: TrafficPath = {
  model: 'courier',
  center: [-40, 230, 88],
  radius: 31,
  straight: 0,
  speed: 1.75,
  count: 1,
  length: 27,
  scale: 0.74,
  angle: 0.39,
  phase: 0.37,
  flight: true,
}
for (const across of [true, false]) {
  test(
    'airship travels nose first for a full lap with ' +
      (across ? 'transverse' : 'longitudinal') +
      ' mesh',
    () => {
      const lap = (Math.PI * 2 * path.radius) / path.speed
      const p = new Vector3(),
        q = new Vector3(),
        axis = new Vector3(0, 1, 0)
      for (let i = 0; i <= 720; i++) {
        const t = (lap * i) / 720
        const yaw = flightPose(path, t, path.phase, across, p)
        flightPose(path, t + 0.01, path.phase, across, q)
        const travel = q.sub(p).setY(0)
        assert(Math.abs(travel.length() - 0.01 * path.speed) < 0.00001)
        const bow = (across ? new Vector3(-1, 0, 0) : new Vector3(0, 0, -1)).applyAxisAngle(axis, yaw)
        assert(bow.dot(travel.normalize()) > 0.99999)
      }
      flightPose(path, 0, path.phase, across, p)
      flightPose(path, lap, path.phase, across, q)
      assert(p.distanceTo(q) < 1e-8)
    },
  )
}
