import { clamp } from './camera.ts'
import type { Box3, Vector3 } from 'three'

export const walkRange = 56

// Integrate key transitions as well as frames so a short tap between
// frames still moves, without relying on the OS key-repeat frequency.
export function walkingKeys() {
  const held = new Set<string>()
  let tap = false
  let last = 0,
    forward = 0,
    right = 0
  function integrate(now: number) {
    if (held.size) {
      const dt = clamp(now - last, 0, 100) / 1000
      const x = Number(held.has('d')) - Number(held.has('a'))
      const y = Number(held.has('w')) - Number(held.has('s'))
      const step = dt / Math.max(1, Math.hypot(x, y))
      right += x * step
      forward += y * step
    }
    last = now
  }
  return {
    get active() {
      return held.size > 0
    },
    get pending() {
      return !!(held.size || forward || right)
    },
    press(key: string, now: number) {
      if (!/^[wasd]$/.test(key) || held.has(key)) return false
      tap = !held.size
      integrate(now)
      held.add(key)
      return true
    },
    release(key: string, now: number) {
      if (!held.has(key)) return
      // A discrete keystroke can begin and end in the same frame.
      integrate(tap ? Math.max(last + 16, now) : now)
      tap = false
      held.delete(key)
    },
    take(now: number) {
      tap = false
      integrate(now)
      const delta = { forward, right }
      forward = right = 0
      return delta
    },
    clear() {
      held.clear()
      tap = false
      forward = right = 0
    },
  }
}

// Work in the displayed ground plane, even while looking up or down.
// Move the eye and the aim together so neither pitch nor height changes.
export function walkStep(eye: Vector3, aim: Vector3, bounds: Box3, forward: number, right: number) {
  const x = aim.x - eye.x,
    z = aim.z - eye.z
  const length = Math.hypot(x, z)
  if (length < 1e-6) return
  const rate = clamp(eye.distanceTo(aim) * 0.19, 2.5, 6) / length
  // Slide along the wall. A zoomed eye already outside a nominal limit
  // must be allowed to walk back in without snapping to the boundary.
  const dx = clamp(
    (x * forward - z * right) * rate,
    Math.min(0, bounds.min.x - eye.x),
    Math.max(0, bounds.max.x - eye.x),
  )
  const dz = clamp(
    (z * forward + x * right) * rate,
    Math.min(0, bounds.min.z - eye.z),
    Math.max(0, bounds.max.z - eye.z),
  )
  eye.x += dx
  eye.z += dz
  aim.x += dx
  aim.z += dz
}
